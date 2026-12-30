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
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema.ts";
import type { WorkerEnv } from "../env.ts";
import { NATIVE_APP_ORIGINS } from "../sync/security.ts";
import { CloudflareEmailSender, EmailSendError } from "./emailSender.ts";
import {
    APPLE_BUNDLE_ID,
    exchangeAppleAuthorizationCode,
    getAppleServerConfig,
} from "./apple.ts";
import {
    assertEmailOtpNotRateLimited,
    EmailOtpRateLimitError,
    normalizeEmail,
    OTP_COOLDOWN_SECONDS,
    recordEmailOtpSendSuccess,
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
    // 用每次請求獨立的閉包狀態追蹤真實發信結果：只有 send_email 成功才標記 otpSentConfirmed = true 並記錄 30 秒冷卻。
    let pendingOtpSendError: EmailSendError | null = null;
    let otpSentConfirmed = false;

    const emailSender = new CloudflareEmailSender({
        binding: env.EMAIL,
        fromAddress: env.EMAIL_FROM,
        subjectPrefix: env.EMAIL_SUBJECT_PREFIX,
    });

    const hasGoogleOAuth = Boolean(
        env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
    );
    // U5b：配置了 iOS 客戶端 ID 時，Google idToken 的 audience 同時接受網頁與 iOS 客戶端；未配置時保持原字符串不變。
    const googleIosClientId = env.GOOGLE_IOS_CLIENT_ID?.trim() || "";
    const webGoogleClientId = (env.GOOGLE_CLIENT_ID || "").trim();
    const googleClientId: string | string[] = googleIosClientId
        ? [webGoogleClientId, googleIosClientId]
        : webGoogleClientId;
    // U5b：Apple 原生 idToken 登入只需校驗 Apple 公鑰與 audience（Bundle ID），不需要 client secret。
    // client secret 僅在網頁跳轉授權與 authorizationCode 換取 refresh_token 時使用；此處不配置，
    // 網頁端的 Apple 跳轉授權因此不可用（網頁端本就不提供 Apple 登入入口），
    // 而原生 idToken 登入、Worker 啟動與現有 Google / 郵箱驗證碼登入均不受影響。

    return betterAuth({
        appName: "糖友",
        baseURL,
        basePath: "/api/auth",
        secret,
        trustedOrigins: [trustedOrigin, ...NATIVE_APP_ORIGINS],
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
        socialProviders: {
            ...(hasGoogleOAuth
                ? {
                      google: {
                          clientId: googleClientId,
                          clientSecret: env.GOOGLE_CLIENT_SECRET!.trim(),
                          mapProfileToUser: (profile: { email_verified?: boolean; email: string; name?: string; picture?: string }) => {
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
                : {}),
            apple: {
                clientId: APPLE_BUNDLE_ID,
                appBundleIdentifier: APPLE_BUNDLE_ID,
                mapProfileToUser: (profile: { email_verified?: unknown; email?: string }) => {
                    const verified = profile.email_verified === true || profile.email_verified === "true";
                    if (!verified) {
                        throw new APIError("FORBIDDEN", {
                            code: "APPLE_EMAIL_NOT_VERIFIED",
                            message: "該 Apple 賬號的郵箱尚未完成驗證，請改用郵箱驗證碼登入。",
                        });
                    }
                    return { emailVerified: true };
                },
            },
        },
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

                // 限流校驗已在 handleAuthRequest 前置執行（返回精確 429 + retry_after_seconds），此處只規範化郵箱。
            }),
            after: createAuthMiddleware(async (ctx) => {
                if (ctx.path === "/email-otp/send-verification-otp") {
                    if (pendingOtpSendError) {
                        const err = pendingOtpSendError;
                        pendingOtpSendError = null;
                        throw new APIError("SERVICE_UNAVAILABLE", {
                            code: err.code,
                            message: err.userMessage,
                        });
                    }
                    if (!otpSentConfirmed) {
                        throw new APIError("SERVICE_UNAVAILABLE", {
                            code: "EMAIL_SEND_FAILED",
                            message: "驗證碼未能確認發送成功，請稍後重試或改用 Google 登入。",
                        });
                    }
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
                        // 僅在 send_email 真實發送成功後才記錄 30 秒冷卻與 1 小時計數
                        await recordEmailOtpSendSuccess(db, normalized);
                        otpSentConfirmed = true;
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

/**
 * Apple 登入成功後，用 authorizationCode 換取 refresh_token 並寫入該用戶 apple 賬戶行的 refresh_token 列。
 * 任何失敗都不影響已完成的登入。
 */
async function storeAppleRefreshToken(
    env: WorkerEnv,
    response: Response,
    authorizationCode: string
): Promise<void> {
    try {
        const data = (await response.clone().json()) as { user?: { id?: unknown } };
        const userId = typeof data?.user?.id === "string" ? data.user.id : "";
        if (!userId) return;
        const refreshToken = await exchangeAppleAuthorizationCode(env, authorizationCode);
        if (!refreshToken) return;
        const db = drizzle(env.DB, { schema });
        await db
            .update(schema.account)
            .set({ refreshToken, updatedAt: new Date() })
            .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, "apple")));
    } catch {
        console.error(JSON.stringify({ event: "apple_refresh_token_store_failed" }));
    }
}

/**
 * 原生 App（CapacitorHttp 走 iOS URLSession）發出的 /api/auth/* 請求不帶 Origin，
 * 但 URLSession 會自動附帶先前響應寫入的 Cookie。Better Auth 見到 Cookie 就要求 Origin，
 * 於是原生登入被 403「Missing or null Origin」擋下。
 *
 * 僅在同時滿足以下條件時，補上該平台已在白名單中的原生 Origin，再交給 Better Auth：
 * - 完全沒有 Origin 頭（瀏覽器的 POST 一定帶 Origin）；
 * - 沒有任何 Sec-Fetch-* 頭（瀏覽器發出的請求會帶）；
 * - X-Client-Platform 為原生殼自己加上的 ios-app / android-app。
 * 其餘請求原樣傳遞，網頁端的 Origin / CSRF 校驗不變。
 */
const NATIVE_PLATFORM_ORIGINS: Readonly<Record<string, string>> = {
    "ios-app": "capacitor://localhost",
    "android-app": "https://localhost",
};

function withNativeOriginIfMissing(request: Request): Request {
    const headers = request.headers;
    if (headers.has("origin")) return request;
    if (headers.has("sec-fetch-site") || headers.has("sec-fetch-mode") || headers.has("sec-fetch-dest")) {
        return request;
    }
    const platform = (headers.get("x-client-platform") || "").trim().toLowerCase();
    const nativeOrigin = NATIVE_PLATFORM_ORIGINS[platform];
    if (!nativeOrigin || !NATIVE_APP_ORIGINS.includes(nativeOrigin)) return request;
    const patched = new Headers(headers);
    patched.set("origin", nativeOrigin);
    return new Request(request, { headers: patched });
}

export async function handleAuthRequest(originalRequest: Request, env: WorkerEnv): Promise<Response> {
    const request = withNativeOriginIfMissing(originalRequest);
    try {
        const url = new URL(request.url);
        const isSendOtpPath =
            request.method.toUpperCase() === "POST" &&
            url.pathname.replace(/\/+$/, "") === "/api/auth/email-otp/send-verification-otp";

        if (isSendOtpPath && env.DB) {
            try {
                const cloned = request.clone();
                const body = (await cloned.json()) as { email?: unknown };
                if (typeof body?.email === "string" && body.email.includes("@")) {
                    const db = drizzle(env.DB, { schema });
                    await assertEmailOtpNotRateLimited(db, body.email);
                }
            } catch (err) {
                if (err instanceof EmailOtpRateLimitError) {
                    return new Response(
                        JSON.stringify({
                            code: "EMAIL_OTP_RATE_LIMITED",
                            error: err.userMessage,
                            message: err.userMessage,
                            retry_after_seconds: err.retryAfterSeconds,
                        }),
                        {
                            status: 429,
                            headers: {
                                "Content-Type": "application/json; charset=utf-8",
                                "Cache-Control": "no-store",
                                "Retry-After": String(err.retryAfterSeconds),
                            },
                        }
                    );
                }
                // JSON 解析失敗交給 Better Auth 返回標準 400
            }
        }

        // U5b：原生 Apple 登入可附帶一次性 authorizationCode（頂層 authorizationCode 字段）。
        // Better Auth 不處理該字段，這裡先讀出，登入成功後再向 Apple 換取 refresh_token。
        const isSocialSignIn =
            request.method.toUpperCase() === "POST" &&
            url.pathname.replace(/\/+$/, "") === "/api/auth/sign-in/social";
        let appleAuthorizationCode: string | null = null;
        if (isSocialSignIn && env.DB && getAppleServerConfig(env)) {
            try {
                const body = (await request.clone().json()) as {
                    provider?: unknown;
                    authorizationCode?: unknown;
                };
                if (
                    body?.provider === "apple" &&
                    typeof body.authorizationCode === "string" &&
                    body.authorizationCode.length > 0 &&
                    body.authorizationCode.length <= 2048
                ) {
                    appleAuthorizationCode = body.authorizationCode;
                }
            } catch {
                // 解析失敗交給 Better Auth 返回標準錯誤
            }
        }

        const auth = createAuth(env);
        const response = await auth.handler(request);

        if (appleAuthorizationCode && response.ok) {
            await storeAppleRefreshToken(env, response, appleAuthorizationCode);
        }

        // 僅當 send_email 真正發送成功（hooks.after 未拋 503）且回 200 時，回傳明確的發送成功標記與 30 秒冷卻時長
        if (isSendOtpPath && response.status === 200) {
            const headers = new Headers(response.headers);
            headers.set("Content-Type", "application/json; charset=utf-8");
            headers.set("Cache-Control", "no-store");
            return new Response(
                JSON.stringify({
                    success: true,
                    sent: true,
                    cooldown_seconds: OTP_COOLDOWN_SECONDS,
                    message: "驗證碼已發送",
                }),
                { status: 200, headers }
            );
        }

        return response;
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
