/**
 * Cloudflare Workers 入口（無伺服器部署形態）。Node 單進程入口 server.ts 保持不變，兩者共用 server/app.ts。
 *
 * 請求分流：
 * - 靜態前端（dist/）：由 Workers Static Assets 直接回應，SPA 導航回落到 index.html（見 wrangler.jsonc）。
 * - /api/auth/*、/api/devices/*、/api/account/*、/api/sync/*：在邊緣層前置截獲直連亞太區 D1，
 *   不經過美西單例 DO「GeminiEgress」；受 SYNC_ENABLED 總開關控制，關閉時統一返回 503 SYNC_DISABLED。
 * - 其餘 /api、/api/*（含 /api/health、/api/gemini/*）：原樣轉交給單例 Durable Object「GeminiEgress」。
 *   DO 首次建立時帶 locationHint "wnam"（美西），其內掛載與 Node 端相同的 Express app（createApp），
 *   確保對 Gemini 的出站請求固定從美國發出，避開 Gemini 不支持香港地區的限制。
 * - /chtatain-datacent/*：數據上報仍由舊伺服器（8002 服務）處理，按 UPLOAD_ORIGIN 原樣反向代理。
 */
import { handleAsNodeRequest } from "cloudflare:node";
import { createApp } from "../server/app.ts";
import { handleAuthRequest } from "./auth/index.ts";
import type { WorkerEnv } from "./env.ts";
import { handleAccountRequest } from "./sync/account.ts";
import {
    handleCareLinkPublicViewRequest,
    handleCareLinksManageRequest,
} from "./sync/careLinks.ts";
import { handleDevicesRequest } from "./sync/devices.ts";
import { handleSyncRequest } from "./sync/engine.ts";
import {
    isAllowedNativeOrigin,
    isSyncEnabled,
    syncDisabledResponse,
} from "./sync/security.ts";

/**
 * 單例 DO 名稱與位置提示。locationHint 只在該名稱的 DO 第一次建立時生效，之後固定在該地區；
 * 若將來要遷移地區，需同時改名（例如 -v2）。
 */
const GEMINI_EGRESS_NAME = "gemini-egress-v1";
const GEMINI_EGRESS_LOCATION = "wnam";

/** Express 在 Workers 內的虛擬端口（僅作 handleAsNodeRequest 的路由鍵，不是真實網絡端口）。 */
const APP_PORT = 3000;

const UPLOAD_PATH_PREFIX = "/chtatain-datacent/";

let appListening = false;

function ensureAppListening() {
    if (appListening) return;
    createApp().listen(APP_PORT);
    appListening = true;
    console.log(`[gemini-egress] Express app started inside Durable Object (${GEMINI_EGRESS_NAME}).`);
}

/**
 * 只在 DO 內運行 Express。primaryCooldownUntil 等模塊級狀態因此集中在這一個實例裡
 * （Node 端是每進程一份；此處是全局一份，DO 被回收後重置，與進程重啟等價）。
 */
export class GeminiEgress {
    constructor(_state: unknown, _env: WorkerEnv) {}

    async fetch(request: Request): Promise<Response> {
        ensureAppListening();
        return handleAsNodeRequest(APP_PORT, request);
    }
}

/**
 * DO 本身不可達（重置、過載、部署切換等）時，回應與後端既有錯誤同形的 JSON（{ error }，no-store），
 * 前端 services/geminiService.ts 按一般 API 錯誤處理。不自動重試：請求體可能已被讀取。
 */
async function forwardToGeminiEgress(request: Request, env: WorkerEnv): Promise<Response> {
    try {
        const id = env.GEMINI_EGRESS.idFromName(GEMINI_EGRESS_NAME);
        const stub = env.GEMINI_EGRESS.get(id, { locationHint: GEMINI_EGRESS_LOCATION });
        return await stub.fetch(request);
    } catch (error) {
        console.error("[gemini-egress] Durable Object request failed:", error);
        return jsonError(503, "AI 服務暫時無法處理請求，請稍後再試。");
    }
}

function jsonError(status: number, error: string): Response {
    return new Response(JSON.stringify({ error }), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
}

/**
 * 不轉發到舊上報服務的請求頭：逐跳（hop-by-hop）頭、Host，以及 Cloudflare / 代理鏈自帶的頭
 * （cf-*、x-forwarded-*、x-real-ip、forwarded、cdn-loop）。其餘業務頭（fixed-pwd、check-same-md5、
 * content-type、content-length、authorization 等）原樣保留。
 */
const UPLOAD_DROPPED_HEADERS = new Set([
    "host",
    "connection",
    "keep-alive",
    "proxy-connection",
    "proxy-authorization",
    "proxy-authenticate",
    "transfer-encoding",
    "te",
    "trailer",
    "upgrade",
    "forwarded",
    "x-real-ip",
    "cdn-loop",
]);

function buildUploadHeaders(incoming: Headers): Headers {
    const headers = new Headers();
    incoming.forEach((value, key) => {
        const name = key.toLowerCase();
        if (UPLOAD_DROPPED_HEADERS.has(name) || name.startsWith("cf-") || name.startsWith("x-forwarded-")) {
            return;
        }
        headers.set(key, value);
    });
    // 讓舊上報服務仍能看到真實客戶端 IP（與一般反向代理慣例一致）。
    const clientIp = incoming.get("cf-connecting-ip");
    if (clientIp) {
        headers.set("X-Forwarded-For", clientIp);
    }
    return headers;
}

async function proxyUpload(request: Request, env: WorkerEnv, url: URL): Promise<Response> {
    const origin = (env.UPLOAD_ORIGIN || "").trim().replace(/\/+$/, "");
    if (!origin) {
        return jsonError(502, "上報服務源站未配置（UPLOAD_ORIGIN）。");
    }
    let target: URL;
    try {
        target = new URL(url.pathname + url.search, `${origin}/`);
    } catch {
        return jsonError(502, "上報服務源站配置無效（UPLOAD_ORIGIN）。");
    }
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    try {
        return await fetch(target.toString(), {
            method: request.method,
            headers: buildUploadHeaders(request.headers),
            body: hasBody ? request.body : undefined,
            redirect: "manual",
        });
    } catch (error) {
        console.error("[upload-proxy] Upstream fetch failed:", error);
        return jsonError(502, "上報服務暫時無法連接，請稍後再試。");
    }
}

const NATIVE_CORS_ALLOW_METHODS = "GET, POST, PATCH, PUT, DELETE, OPTIONS";
const NATIVE_CORS_ALLOW_HEADERS =
    "Authorization, Content-Type, X-Device-Id, X-Client-Platform, X-App-Version, fixed-pwd, check-same-md5";
const NATIVE_CORS_EXPOSE_HEADERS = "set-auth-token, Retry-After";

function isCorsWrappedPath(pathname: string): boolean {
    return pathname === "/api" || pathname.startsWith("/api/") || pathname.startsWith(UPLOAD_PATH_PREFIX);
}

function buildNativePreflightResponse(origin: string): Response {
    return new Response(null, {
        status: 204,
        headers: {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": NATIVE_CORS_ALLOW_METHODS,
            "Access-Control-Allow-Headers": NATIVE_CORS_ALLOW_HEADERS,
            "Access-Control-Expose-Headers": NATIVE_CORS_EXPOSE_HEADERS,
            "Access-Control-Max-Age": "86400",
            Vary: "Origin",
        },
    });
}

function withNativeCorsHeaders(response: Response, origin: string): Response {
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Expose-Headers", NATIVE_CORS_EXPOSE_HEADERS);
    const vary = headers.get("Vary");
    if (!vary) {
        headers.set("Vary", "Origin");
    } else if (!vary.toLowerCase().includes("origin")) {
        headers.set("Vary", `${vary}, Origin`);
    }
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

function matchesPrefix(pathname: string, prefix: string): boolean {
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

async function routeRequest(request: Request, env: WorkerEnv, url: URL): Promise<Response> {
    const { pathname } = url;

        if (matchesPrefix(pathname, "/api/auth")) {
            if (!isSyncEnabled(env)) return syncDisabledResponse();
            return handleAuthRequest(request, env);
        }
        if (matchesPrefix(pathname, "/api/devices")) {
            if (!isSyncEnabled(env)) return syncDisabledResponse();
            return handleDevicesRequest(request, env, url);
        }
        if (matchesPrefix(pathname, "/api/account")) {
            if (!isSyncEnabled(env)) return syncDisabledResponse();
            return handleAccountRequest(request, env, url);
        }
        if (matchesPrefix(pathname, "/api/sync")) {
            if (!isSyncEnabled(env)) return syncDisabledResponse();
            return handleSyncRequest(request, env, url);
        }
        if (matchesPrefix(pathname, "/api/care-links")) {
            if (!isSyncEnabled(env)) return syncDisabledResponse();
            return handleCareLinksManageRequest(request, env, url);
        }
        if (matchesPrefix(pathname, "/api/care")) {
            if (!isSyncEnabled(env)) return syncDisabledResponse();
            return handleCareLinkPublicViewRequest(request, env, url);
        }
        if (pathname === "/care" || pathname === "/care/") {
            const assetRes = await env.ASSETS.fetch(request);
            const headers = new Headers(assetRes.headers);
            headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
            headers.set("Cache-Control", "no-store, private");
            headers.set("Referrer-Policy", "no-referrer");
            headers.set("X-Content-Type-Options", "nosniff");
            return new Response(assetRes.body, {
                status: assetRes.status,
                statusText: assetRes.statusText,
                headers,
            });
        }

        if (pathname === "/api" || pathname.startsWith("/api/")) {
            return forwardToGeminiEgress(request, env);
        }
        if (pathname.startsWith(UPLOAD_PATH_PREFIX)) {
            return proxyUpload(request, env, url);
        }
    return env.ASSETS.fetch(request);
}

export default {
    async fetch(request: Request, env: WorkerEnv): Promise<Response> {
        const url = new URL(request.url);
        const origin = request.headers.get("origin");
        const wrapNativeCors = isCorsWrappedPath(url.pathname) && isAllowedNativeOrigin(origin);

        if (wrapNativeCors && request.method === "OPTIONS") {
            return buildNativePreflightResponse(origin);
        }

        const response = await routeRequest(request, env, url);
        return wrapNativeCors ? withNativeCorsHeaders(response, origin) : response;
    },
};
