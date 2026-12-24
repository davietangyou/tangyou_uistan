/**
 * Better Auth 工廠與認證請求處理入口（Cloudflare Workers + D1）。
 *
 * 關鍵設計（對照階段 03 02_身份认证与设备管理.md）：
 * - 按請求注入 env，不做依賴 env 的模塊級單例。
 * - Drizzle + D1 adapter，表與字段映射嚴格對齊 cloudflare/db/schema.ts。
 * - Google OAuth：trustedProviders 留空，並在 mapProfileToUser 與 databaseHooks 雙層強校驗 email_verified === true。
 * - 6 位郵箱 OTP：10 分鐘有效、最多錯 5 次、storeOTP: "hashed"、重發輪換、IP 維度落地 D1 + 顯式按郵箱 D1 限流（前置於 OTP 輪換之前，避免被限流請求誤作廢已發出的有效驗證碼）。
 * - 30 天滑動續期會話（expiresIn 30d、updateAge 24h），同時開啟 Bearer 插件預留未來原生 App 通道。
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { bearer } from "better-auth/plugins/bearer";
import { emailOTP } from "better-auth/plugins/email-otp";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema.ts";
import type { WorkerEnv } from "../env.ts";
import { CloudflareEmailSender, EmailSendError } from "./emailSender.ts";
import {
    checkAndRecordEmailOtpRateLimit,
    EmailOtpRateLimitError,
    normalizeEmail,
} from "./otpRateLimit.ts";

const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;
const ONE_DAY_SECONDS = 60 * 60 * 24;
const OTP_EXPIRES_IN_SECONDS = 600;
const OTP_EXPIRES_IN_MINUTES = 10;

const authSchema = {
    user: schema.user,
    session: schema.session,
    account: schema.account,
    verification: schema.verification,
    rateLimit: schema.rateLimit,
};

export class AuthConfigError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "AuthConfigError";
    }
}

export function createAuth(env: WorkerEnv) {
    if (!env.DB) {
        throw new AuthConfigError("D1 database binding (DB) is not configured.");
    }
    const baseURL = (env.BETTER_AUTH_URL || "").trim().replace(/\/+$/, "");
    if (!baseURL) {
        throw new AuthConfigError("BETTER_AUTH_URL is not configured.");
    }
    const secret = (env.BETTER_AUTH_SECRET || "").trim();
    if (!secret) {
        throw new AuthConfigError("BETTER_AUTH_SECRET is not configured.");
    }

    let trustedOrigin: string;
    try {
        trustedOrigin = new URL(baseURL).origin;
    } catch {
        throw new AuthConfigError("BETTER_AUTH_URL is not a valid URL.");
    }

    const isHttps = baseURL.startsWith("https://");
    const db = drizzle(env.DB, { schema });
    // Better Auth 1.7.32 的 runInBackgroundOrAwait 會吞掉 sendVerificationOTP 拋出的異常並回 200。
    // 用每次請求獨立的閉包變量接住發信失敗，並在 hooks.after 轉為 503，確保前端拿到可讀錯誤而非誤報成功。
    let pendingOtpSendError: EmailSendError | null = null;

    const emailSender = new CloudflareEmailSender({
        binding: env.EMAIL,
        fromAddress: env.EMAIL_FROM,
        subjectPrefix: env.EMAIL_SUBJECT_PREFIX,
    });

    const hasGoogleOAuth = Boolean(
        env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
    );

    return betterAuth({
        appName: "糖友",
        baseURL,
        basePath: "/api/auth",
        secret,
        trustedOrigins: [trustedOrigin],
        database: drizzleAdapter(db, {
            provider: "sqlite",
            schema: authSchema,
        }),
        user: {
            changeEmail: { enabled: false },
            deleteUser: { enabled: false },
            additionalFields: {
                privacyConsentVersion: {
                    type: "string",
                    required: false,
                    input: false,
                },
                privacyConsentedAt: {
                    type: "number",
                    required: false,
                    input: false,
                },
            },
        },
        session: {
            expiresIn: THIRTY_DAYS_SECONDS,
            updateAge: ONE_DAY_SECONDS,
            additionalFields: {
                deviceId: {
                    type: "string",
                    required: false,
                    input: false,
                },
            },
        },
        account: {
            accountLinking: {
                enabled: true,
                trustedProviders: [],
            },
        },
        socialProviders: hasGoogleOAuth
            ? {
                  google: {
                      clientId: env.GOOGLE_CLIENT_ID!.trim(),
                      clientSecret: env.GOOGLE_CLIENT_SECRET!.trim(),
                      mapProfileToUser: (profile) => {
                          if (profile.email_verified !== true) {
                              throw new APIError("FORBIDDEN", {
                                  code: "GOOGLE_EMAIL_NOT_VERIFIED",
                                  message:
                                      "該 Google 賬號的郵箱尚未完成驗證，請改用郵箱驗證碼登入。",
                              });
                          }
                          const normalized = normalizeEmail(profile.email);
                          return {
                              email: normalized,
                              emailVerified: true,
                              name: profile.name?.trim() || normalized.split("@")[0] || "糖友",
                              image: profile.picture,
                          };
                      },
                  },
              }
            : undefined,
        databaseHooks: {
            user: {
                create: {
                    before: async (user) => {
                        if (user.emailVerified !== true) {
                            throw new APIError("FORBIDDEN", {
                                code: "EMAIL_NOT_VERIFIED",
                                message: "僅允許已驗證郵箱的賬號登入，請改用郵箱驗證碼。",
                            });
                        }
                        return {
                            data: {
                                ...user,
                                email: normalizeEmail(user.email),
                            },
                        };
                    },
                },
            },
        },
        hooks: {
            before: createAuthMiddleware(async (ctx) => {
                let normalizedEmail: string | null = null;
                if (
                    ctx.body &&
                    typeof ctx.body === "object" &&
                    "email" in ctx.body &&
                    typeof (ctx.body as { email?: unknown }).email === "string"
                ) {
                    normalizedEmail = normalizeEmail((ctx.body as { email: string }).email);
                    (ctx.body as { email: string }).email = normalizedEmail;
                }

                // 在 Better Auth 輪換舊驗證碼之前執行按郵箱維度 D1 限流，避免超頻請求作廢已發出的有效 OTP
                if (
                    ctx.path === "/email-otp/send-verification-otp" &&
                    normalizedEmail &&
                    normalizedEmail.includes("@")
                ) {
                    try {
                        await checkAndRecordEmailOtpRateLimit(db, normalizedEmail);
                    } catch (err) {
                        if (err instanceof EmailOtpRateLimitError) {
                            throw new APIError("TOO_MANY_REQUESTS", {
                                code: "EMAIL_OTP_RATE_LIMITED",
                                message: err.userMessage,
                            });
                        }
                        throw err;
                    }
                }
            }),
            after: createAuthMiddleware(async (ctx) => {
                if (ctx.path === "/email-otp/send-verification-otp" && pendingOtpSendError) {
                    const err = pendingOtpSendError;
                    pendingOtpSendError = null;
                    throw new APIError("SERVICE_UNAVAILABLE", {
                        code: err.code,
                        message: err.userMessage,
                    });
                }
            }),
        },
        rateLimit: {
            enabled: true,
            storage: "database",
            window: 60,
            max: 60,
            customRules: {
                "/email-otp/send-verification-otp": {
                    window: 3600,
                    max: 20,
                },
            },
        },
        advanced: {
            ipAddress: {
                ipAddressHeaders: ["cf-connecting-ip"],
            },
            useSecureCookies: isHttps,
            defaultCookieAttributes: {
                httpOnly: true,
                sameSite: "lax",
                secure: isHttps,
            },
        },
        plugins: [
            bearer(),
            emailOTP({
                otpLength: 6,
                expiresIn: OTP_EXPIRES_IN_SECONDS,
                allowedAttempts: 5,
                disableSignUp: false,
                storeOTP: "hashed",
                resendStrategy: "rotate",
                changeEmail: { enabled: false },
                rateLimit: {
                    window: 3600,
                    max: 20,
                },
                sendVerificationOTP: async ({ email, otp, type }) => {
                    const normalized = normalizeEmail(email);
                    try {
                        await emailSender.sendOtp({
                            to: normalized,
                            otp,
                            expiresInMinutes: OTP_EXPIRES_IN_MINUTES,
                            type,
                        });
                    } catch (err) {
                        if (err instanceof EmailSendError) {
                            pendingOtpSendError = err;
                        } else {
                            pendingOtpSendError = new EmailSendError(
                                "EMAIL_SEND_FAILED",
                                "驗證碼發送服務暫時繁忙，請稍後再試或改用 Google 登入。"
                            );
                        }
                    }
                },
            }),
        ],
    });
}

export async function handleAuthRequest(request: Request, env: WorkerEnv): Promise<Response> {
    try {
        const auth = createAuth(env);
        return await auth.handler(request);
    } catch (error) {
        if (error instanceof AuthConfigError) {
            console.error(
                JSON.stringify({
                    event: "auth_config_error",
                    reason: error.message,
                })
            );
            return new Response(
                JSON.stringify({
                    code: "AUTH_NOT_CONFIGURED",
                    error: "認證服務配置尚未完成，請稍後再試。",
                }),
                {
                    status: 503,
                    headers: {
                        "Content-Type": "application/json; charset=utf-8",
                        "Cache-Control": "no-store",
                    },
                }
            );
        }
        console.error(
            JSON.stringify({
                event: "auth_handler_unexpected_error",
                name: error instanceof Error ? error.name : "UnknownError",
            })
        );
        return new Response(
            JSON.stringify({
                code: "AUTH_INTERNAL_ERROR",
                error: "認證服務暫時不可用，請稍後再試。",
            }),
            {
                status: 500,
                headers: {
                    "Content-Type": "application/json; charset=utf-8",
                    "Cache-Control": "no-store",
                },
            }
        );
    }
}
