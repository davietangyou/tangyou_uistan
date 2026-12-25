/**
 * 自定義認證後接口（/api/devices/*、/api/account/*、/api/sync/*）共用的安全與協議工具。
 *
 * 覆蓋：
 * - SYNC_ENABLED 總開關門控（關閉時統一返回 503 { code: "SYNC_DISABLED" }）
 * - 寫請求 Origin 精確校驗 + Sec-Fetch-Site 縱深校驗（防 CSRF）
 * - Better Auth 會話鑑權（絕不信任客戶端傳入的 user_id）
 * - X-Device-Id 合法性校驗與純 JSON 響應頭（Cache-Control: no-store）
 */
import { AuthConfigError, createAuth } from "../auth/index.ts";
import type { WorkerEnv } from "../env.ts";

export const PROTOCOL_VERSION = 1;

/** 白名單原生 App WebView Origin（僅 Capacitor iOS/Android，絕不使用通配符 *）。 */
export const NATIVE_APP_ORIGINS: readonly string[] = [
    "capacitor://localhost",
    "https://localhost",
];

export function isAllowedNativeOrigin(origin: string | null | undefined): origin is string {
    return typeof origin === "string" && NATIVE_APP_ORIGINS.includes(origin);
}

export function hasBearerAuthorization(request: Request): boolean {
    const authz = request.headers.get("authorization");
    if (typeof authz !== "string") return false;
    const trimmed = authz.trim();
    return trimmed.length > 7 && trimmed.slice(0, 7).toLowerCase() === "bearer ";
}

const DEVICE_ID_PATTERN = /^[a-zA-Z0-9._:-]{4,128}$/;

export function isSyncEnabled(env: WorkerEnv): boolean {
    return (env.SYNC_ENABLED || "").trim().toLowerCase() === "true";
}

export function jsonResponse(status: number, body: Record<string, unknown>): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
        },
    });
}

export function syncDisabledResponse(): Response {
    return jsonResponse(503, {
        code: "SYNC_DISABLED",
        error: "雲端登入與同步功能暫未開啟，您可繼續在本地使用。",
        protocol_version: PROTOCOL_VERSION,
    });
}

export function isMutatingMethod(method: string): boolean {
    const upper = method.toUpperCase();
    return upper === "POST" || upper === "PATCH" || upper === "PUT" || upper === "DELETE";
}

/**
 * 校驗自定義寫請求（POST/PATCH/PUT/DELETE）的 Origin 與 Sec-Fetch-Site。
 * Origin 必須與 BETTER_AUTH_URL 的 origin 精確一致；若攜帶 Sec-Fetch-Site，必須為 "same-origin"。
 */
export function validateWriteOrigin(request: Request, env: WorkerEnv): Response | null {
    if (!isMutatingMethod(request.method)) {
        return null;
    }

    const baseURL = (env.BETTER_AUTH_URL || "").trim();
    if (!baseURL) {
        return jsonResponse(503, {
            code: "AUTH_NOT_CONFIGURED",
            error: "服務來源配置缺失，暫時無法處理寫請求。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    let expectedOrigin: string;
    try {
        expectedOrigin = new URL(baseURL).origin;
    } catch {
        return jsonResponse(503, {
            code: "AUTH_NOT_CONFIGURED",
            error: "服務來源配置無效，暫時無法處理寫請求。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const origin = request.headers.get("origin");

    // 雙軌校驗（U5a）：原生 App 使用 Bearer Token（無瀏覽器 Cookie 自動攜帶風險），
    // 僅允許白名單原生 Origin（capacitor://localhost / https://localhost）或無 Origin 的原生客戶端通過，
    // 實際 Token 仍由後續 requireSession() 透過 Better Auth 嚴格鑑權。
    if (hasBearerAuthorization(request)) {
        if (origin && origin !== expectedOrigin && !isAllowedNativeOrigin(origin)) {
            return jsonResponse(403, {
                code: "INVALID_ORIGIN",
                error: "請求來源不受信任。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        return null;
    }

    // 軌道 A（Web Cookie）：維持原樣嚴格同源 + Sec-Fetch-Site 縱深校驗，防 CSRF。
    if (!origin || origin !== expectedOrigin) {
        return jsonResponse(403, {
            code: "INVALID_ORIGIN",
            error: "請求來源不受信任。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const secFetchSite = request.headers.get("sec-fetch-site");
    if (secFetchSite && secFetchSite !== "same-origin") {
        return jsonResponse(403, {
            code: "INVALID_FETCH_SITE",
            error: "跨站請求已被攔截。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    return null;
}

export interface AuthenticatedContext {
    userId: string;
    sessionId: string;
    sessionDeviceId: string | null;
}

export async function requireSession(
    request: Request,
    env: WorkerEnv
): Promise<{ ctx?: AuthenticatedContext; response?: Response }> {
    try {
        const auth = createAuth(env);
        const result = await auth.api.getSession({ headers: request.headers });
        if (!result?.session || !result?.user) {
            // I-06：若該設備已被標記遺失且尚未確認清除，返回無 PII 的 DEVICE_REMOTE_WIPE 信號
            const headerDeviceId = parseDeviceId(request.headers.get("x-device-id"));
            if (headerDeviceId && env.DB) {
                try {
                    const wipeRow = await env.DB.prepare(
                        `SELECT wipe_requested_at FROM devices
                         WHERE device_id = ? AND status = 'revoked'
                           AND wipe_requested_at IS NOT NULL AND wipe_acked_at IS NULL
                         LIMIT 1`
                    )
                        .bind(headerDeviceId)
                        .first<{ wipe_requested_at: number }>();
                    if (wipeRow && typeof wipeRow.wipe_requested_at === "number") {
                        return {
                            response: jsonResponse(403, {
                                code: "DEVICE_REMOTE_WIPE",
                                wipe_requested_at: wipeRow.wipe_requested_at,
                                error: "此設備已被設為遺失，本機紀錄將自動清除。",
                                protocol_version: PROTOCOL_VERSION,
                            }),
                        };
                    }
                } catch {
                    // 查詢失敗不阻斷正常 401 回落（如尚未執行 0002 遷移）
                }
            }
            return { response: jsonResponse(401, {
                    code: "SESSION_INVALID",
                    error: "請先登入後再操作。",
                    protocol_version: PROTOCOL_VERSION,
                }),
            };
        }
        const sessionObj = result.session as {
            id: string;
            userId: string;
            deviceId?: string | null;
        };
        return { ctx: {
                userId: result.user.id,
                sessionId: sessionObj.id,
                sessionDeviceId:
                    typeof sessionObj.deviceId === "string" && sessionObj.deviceId.trim()
                        ? sessionObj.deviceId.trim()
                        : null,
            },
        };
    } catch (error) {
        if (error instanceof AuthConfigError) {
            return { response: jsonResponse(503, {
                    code: "AUTH_NOT_CONFIGURED",
                    error: "認證服務配置尚未完成，請稍後再試。",
                    protocol_version: PROTOCOL_VERSION,
                }),
            };
        }
        return { response: jsonResponse(500, {
                code: "AUTH_INTERNAL_ERROR",
                error: "會話校驗失敗，請稍後再試。",
                protocol_version: PROTOCOL_VERSION,
            }),
        };
    }
}

export function parseDeviceId(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!DEVICE_ID_PATTERN.test(trimmed)) return null;
    return trimmed;
}

export async function readJsonBody(
    request: Request,
    maxBytes = 16 * 1024
): Promise<{ data?: Record<string, unknown>; response?: Response }> {
    const contentLength = request.headers.get("content-length");
    if (contentLength && Number(contentLength) > maxBytes) {
        return { response: jsonResponse(413, {
                code: "PAYLOAD_TOO_LARGE",
                error: "請求內容過大。",
                protocol_version: PROTOCOL_VERSION,
            }),
        };
    }
    let text: string;
    try {
        text = await request.text();
    } catch {
        return { response: jsonResponse(400, {
                code: "INVALID_JSON",
                error: "無法讀取請求體。",
                protocol_version: PROTOCOL_VERSION,
            }),
        };
    }
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
        return { response: jsonResponse(413, {
                code: "PAYLOAD_TOO_LARGE",
                error: "請求內容過大。",
                protocol_version: PROTOCOL_VERSION,
            }),
        };
    }
    try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return { response: jsonResponse(400, {
                    code: "INVALID_JSON",
                    error: "請求體必須為 JSON 對象。",
                    protocol_version: PROTOCOL_VERSION,
                }),
            };
        }
        return { data: parsed as Record<string, unknown> };
    } catch {
        return { response: jsonResponse(400, {
                code: "INVALID_JSON",
                error: "請求體不是有效的 JSON。",
                protocol_version: PROTOCOL_VERSION,
            }),
        };
    }
}
