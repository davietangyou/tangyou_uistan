/**
 * Sign in with Apple 服務端輔助（U5b 後端部分）。
 *
 * - 以 Apple .p8 私鑰（PKCS#8 PEM）簽發 ES256 client secret JWT。
 * - 用原生授權返回的一次性 authorizationCode 向 Apple 換取 refresh_token。
 * - 註銷賬戶時向 Apple 撤銷 refresh_token。
 *
 * 任何配置缺失或 Apple 請求失敗都只返回 null / false，不拋出，確保不影響現有登入與刪號。
 * 不記錄、不輸出任何密鑰或令牌內容。
 */
import type { WorkerEnv } from "../env.ts";

export const APPLE_BUNDLE_ID = "hk.billincon.tangyou";
const APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token";
const APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke";
const APPLE_TIMEOUT_MS = 8000;

export interface AppleServerConfig {
    teamId: string;
    keyId: string;
    privateKeyPem: string;
    clientId: string;
}

export function getAppleServerConfig(env: WorkerEnv): AppleServerConfig | null {
    const teamId = (env.APPLE_TEAM_ID || "").trim();
    const keyId = (env.APPLE_KEY_ID || "").trim();
    const privateKeyPem = (env.APPLE_PRIVATE_KEY || "").trim();
    if (!teamId || !keyId || !privateKeyPem) return null;
    const clientId = (env.APPLE_CLIENT_ID || "").trim() || APPLE_BUNDLE_ID;
    return { teamId, keyId, privateKeyPem, clientId };
}

function base64Url(bytes: Uint8Array): string {
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToPkcs8(pem: string): ArrayBuffer {
    const body = pem
        .replace(/-----BEGIN [^-]+-----/g, "")
        .replace(/-----END [^-]+-----/g, "")
        .replace(/\s+/g, "");
    const bin = atob(body);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
}

/** 簽發 Apple client secret（ES256）。失敗返回 null。 */
export async function createAppleClientSecret(cfg: AppleServerConfig): Promise<string | null> {
    try {
        const enc = new TextEncoder();
        const now = Math.floor(Date.now() / 1000);
        const header = { alg: "ES256", kid: cfg.keyId };
        const payload = {
            iss: cfg.teamId,
            iat: now,
            exp: now + 60 * 30,
            aud: "https://appleid.apple.com",
            sub: cfg.clientId,
        };
        const signingInput = `${base64Url(enc.encode(JSON.stringify(header)))}.${base64Url(enc.encode(JSON.stringify(payload)))}`;
        const key = await crypto.subtle.importKey(
            "pkcs8",
            pemToPkcs8(cfg.privateKeyPem),
            { name: "ECDSA", namedCurve: "P-256" },
            false,
            ["sign"]
        );
        // WebCrypto ECDSA 輸出即為 JOSE 所需的 r||s 格式。
        const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(signingInput));
        return `${signingInput}.${base64Url(new Uint8Array(sig))}`;
    } catch {
        console.error(JSON.stringify({ event: "apple_client_secret_failed" }));
        return null;
    }
}

async function postForm(url: string, params: Record<string, string>): Promise<Response | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), APPLE_TIMEOUT_MS);
    try {
        return await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams(params).toString(),
            signal: controller.signal,
        });
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/** authorizationCode 換取 refresh_token；失敗返回 null。 */
export async function exchangeAppleAuthorizationCode(
    env: WorkerEnv,
    authorizationCode: string
): Promise<string | null> {
    const cfg = getAppleServerConfig(env);
    if (!cfg || !authorizationCode) return null;
    const secret = await createAppleClientSecret(cfg);
    if (!secret) return null;
    const res = await postForm(APPLE_TOKEN_URL, {
        client_id: cfg.clientId,
        client_secret: secret,
        code: authorizationCode,
        grant_type: "authorization_code",
    });
    if (!res || !res.ok) {
        console.error(JSON.stringify({ event: "apple_code_exchange_failed", status: res?.status ?? 0 }));
        return null;
    }
    try {
        const data = (await res.json()) as { refresh_token?: unknown };
        return typeof data.refresh_token === "string" && data.refresh_token ? data.refresh_token : null;
    } catch {
        return null;
    }
}

/** 撤銷 Apple refresh_token；成功返回 true。任何失敗返回 false，不拋出。 */
export async function revokeAppleRefreshToken(env: WorkerEnv, refreshToken: string): Promise<boolean> {
    const cfg = getAppleServerConfig(env);
    if (!cfg || !refreshToken) return false;
    const secret = await createAppleClientSecret(cfg);
    if (!secret) return false;
    const res = await postForm(APPLE_REVOKE_URL, {
        client_id: cfg.clientId,
        client_secret: secret,
        token: refreshToken,
        token_type_hint: "refresh_token",
    });
    const ok = Boolean(res && res.ok);
    if (!ok) {
        console.error(JSON.stringify({ event: "apple_revoke_failed", status: res?.status ?? 0 }));
    }
    return ok;
}
