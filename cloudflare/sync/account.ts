/**
 * 賬戶合規與治理接口入口（/api/account/*）。
 *
 * 第一期提供：
 * - POST /api/account/consent：記錄用戶對香港 PDPO 隱私政策與上雲同步條款的同意版本號並寫入審計留痕。
 * 其餘 /api/account/* 路由（如第四期 /api/account/delete）在此攔截，不落入 GeminiEgress DO。
 */
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema.ts";
import type { WorkerEnv } from "../env.ts";
import {
    jsonResponse,
    parseDeviceId,
    PROTOCOL_VERSION,
    readJsonBody,
    requireSession,
    validateWriteOrigin,
} from "./security.ts";

const MAX_CONSENT_VERSION_LEN = 40;

export async function handleAccountRequest(
    request: Request,
    env: WorkerEnv,
    url: URL
): Promise<Response> {
    const originError = validateWriteOrigin(request, env);
    if (originError) return originError;

    const authResult = await requireSession(request, env);
    if (authResult.response || !authResult.ctx) return authResult.response!;
    const { userId, sessionDeviceId } = authResult.ctx;

    const method = request.method.toUpperCase();
    const pathname = url.pathname.replace(/\/+$/, "");

    if (pathname === "/api/account/consent") {
        if (method !== "POST") {
            return jsonResponse(405, {
                code: "METHOD_NOT_ALLOWED",
                error: "僅支持 POST 方法。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        if (!env.DB) {
            return jsonResponse(503, {
                code: "DB_NOT_CONFIGURED",
                error: "數據庫服務暫不可用。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        const parsed = await readJsonBody(request);
        if (parsed.response || !parsed.data) return parsed.response!;

        const version =
            typeof parsed.data.privacy_consent_version === "string"
                ? parsed.data.privacy_consent_version.trim()
                : "";
        if (!version || version.length > MAX_CONSENT_VERSION_LEN) {
            return jsonResponse(400, {
                code: "INVALID_CONSENT_VERSION",
                error: "隱私同意版本號不能為空且不超過 40 個字符。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        const db = drizzle(env.DB, { schema });
        const nowMs = Date.now();
        const deviceId = parseDeviceId(request.headers.get("x-device-id")) ?? sessionDeviceId;

        await db.batch([
            db
                .update(schema.user)
                .set({
                    privacyConsentVersion: version,
                    privacyConsentedAt: nowMs,
                    updatedAt: new Date(nowMs),
                })
                .where(eq(schema.user.id, userId)),
            db.insert(schema.auditEvents).values({
                id: crypto.randomUUID(),
                userId,
                deviceId,
                eventType: "privacy_consented",
                createdAt: nowMs,
                metaJson: JSON.stringify({ version }),
            }),
        ]);

        return jsonResponse(200, {
            protocol_version: PROTOCOL_VERSION,
            privacy_consent_version: version,
            privacy_consented_at: nowMs,
        });
    }

    return jsonResponse(501, {
        code: "NOT_IMPLEMENTED",
        error: "該賬戶接口將在後續分期啟用。",
        protocol_version: PROTOCOL_VERSION,
    });
}
