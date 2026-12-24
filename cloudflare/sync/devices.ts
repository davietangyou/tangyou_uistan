/**
 * 設備管理接口（第一期交付）：
 * - POST   /api/devices/register     登入後顯式綁定當前 session 與本機 ty_device_id，並 upsert 設備為 active
 * - GET    /api/devices              列出當前賬號所有活躍且關聯有效 session 的設備
 * - PATCH  /api/devices/:deviceId    修改設備自定義備註名（device_alias）
 * - DELETE /api/devices/:deviceId    移除其他設備（原子標記 revoked + 吊銷該設備全部 session + 審計留痕，不動健康數據）
 */
import { and, desc, eq, gt } from "drizzle-orm";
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

const MAX_DEVICE_NAME_LEN = 80;
const MAX_PLATFORM_LEN = 40;
const MAX_DEVICE_ALIAS_LEN = 40;

function formatDeviceRow(row: typeof schema.devices.$inferSelect, currentDeviceId: string | null) {
    return {
        device_id: row.deviceId,
        device_name: row.deviceName,
        device_alias: row.deviceAlias,
        platform: row.platform,
        status: row.status,
        last_sync_at: row.lastSyncAt,
        created_at: row.createdAt,
        updated_at: row.updatedAt,
        is_current: currentDeviceId !== null && row.deviceId === currentDeviceId,
    };
}

export async function handleDevicesRequest(
    request: Request,
    env: WorkerEnv,
    url: URL
): Promise<Response> {
    const originError = validateWriteOrigin(request, env);
    if (originError) return originError;

    const preMethod = request.method.toUpperCase();
    const prePathname = url.pathname.replace(/\/+$/, "");
    if (prePathname === "/api/devices/wipe-ack" && preMethod === "POST") {
        const ackDeviceId = parseDeviceId(request.headers.get("x-device-id"));
        if (!ackDeviceId) {
            return jsonResponse(400, {
                code: "INVALID_DEVICE_ID",
                error: "無效的設備標識。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        if (env.DB) {
            try {
                await env.DB.prepare(
                    `UPDATE devices SET wipe_acked_at = ?, updated_at = ?
                     WHERE device_id = ? AND status = 'revoked' AND wipe_requested_at IS NOT NULL`
                )
                    .bind(Date.now(), Date.now(), ackDeviceId)
                    .run();
            } catch {
                // 冪等確認失敗不阻塞前端清理
            }
        }
        return jsonResponse(200, { protocol_version: PROTOCOL_VERSION, acked: true });
    }

    const authResult = await requireSession(request, env);
    if (authResult.response || !authResult.ctx) return authResult.response!;
    const { userId, sessionId, sessionDeviceId } = authResult.ctx;

    if (!env.DB) {
        return jsonResponse(503, {
            code: "DB_NOT_CONFIGURED",
            error: "數據庫服務暫不可用。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const db = drizzle(env.DB, { schema });
    const method = request.method.toUpperCase();
    const pathname = url.pathname.replace(/\/+$/, "");
    const headerDeviceId = parseDeviceId(request.headers.get("x-device-id"));

    // POST /api/devices/register
    if (pathname === "/api/devices/register") {
        if (method !== "POST") {
            return jsonResponse(405, {
                code: "METHOD_NOT_ALLOWED",
                error: "僅支持 POST 方法。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        const parsed = await readJsonBody(request);
        if (parsed.response || !parsed.data) return parsed.response!;

        const bodyDeviceId =
            typeof parsed.data.device_id === "string"
                ? parseDeviceId(parsed.data.device_id)
                : null;
        if (headerDeviceId && bodyDeviceId && headerDeviceId !== bodyDeviceId) {
            return jsonResponse(400, {
                code: "DEVICE_ID_MISMATCH",
                error: "請求頭與請求體中的設備標識不一致。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        const deviceId = headerDeviceId ?? bodyDeviceId;
        if (!deviceId) {
            return jsonResponse(400, {
                code: "INVALID_DEVICE_ID",
                error: "缺少或無效的設備標識（X-Device-Id）。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        const rawName =
            typeof parsed.data.device_name === "string" ? parsed.data.device_name.trim() : "";
        const rawPlatform =
            typeof parsed.data.platform === "string" ? parsed.data.platform.trim() : "";
        if (!rawName || rawName.length > MAX_DEVICE_NAME_LEN) {
            return jsonResponse(400, {
                code: "INVALID_DEVICE_NAME",
                error: "設備名稱不能為空且不超過 80 個字符。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        if (!rawPlatform || rawPlatform.length > MAX_PLATFORM_LEN) {
            return jsonResponse(400, {
                code: "INVALID_PLATFORM",
                error: "設備平台標識不能為空且不超過 40 個字符。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        let explicitAlias: string | null | undefined = undefined;
        if ("device_alias" in parsed.data) {
            if (parsed.data.device_alias === null) {
                explicitAlias = null;
            } else if (typeof parsed.data.device_alias === "string") {
                const trimmed = parsed.data.device_alias.trim();
                if (trimmed.length > MAX_DEVICE_ALIAS_LEN) {
                    return jsonResponse(400, {
                        code: "INVALID_DEVICE_ALIAS",
                        error: "設備備註名不能超過 40 個字符。",
                        protocol_version: PROTOCOL_VERSION,
                    });
                }
                explicitAlias = trimmed.length > 0 ? trimmed : null;
            } else {
                return jsonResponse(400, {
                    code: "INVALID_DEVICE_ALIAS",
                    error: "設備備註名格式無效。",
                    protocol_version: PROTOCOL_VERSION,
                });
            }
        }

        const nowMs = Date.now();
        const updateSet: Partial<typeof schema.devices.$inferInsert> = {
            deviceName: rawName,
            platform: rawPlatform,
            status: "active",
            updatedAt: nowMs,
        };
        if (explicitAlias !== undefined) {
            updateSet.deviceAlias = explicitAlias;
        }

        await db.batch([
            db
                .insert(schema.devices)
                .values({
                    userId,
                    deviceId,
                    deviceName: rawName,
                    deviceAlias: explicitAlias ?? null,
                    platform: rawPlatform,
                    status: "active",
                    lastSyncAt: null,
                    createdAt: nowMs,
                    updatedAt: nowMs,
                })
                .onConflictDoUpdate({
                    target: [schema.devices.userId, schema.devices.deviceId],
                    set: updateSet,
                }),
            db
                .update(schema.session)
                .set({
                    deviceId,
                    updatedAt: new Date(nowMs),
                })
                .where(and(eq(schema.session.id, sessionId), eq(schema.session.userId, userId))),
        ]);

        const [saved] = await db
            .select()
            .from(schema.devices)
            .where(and(eq(schema.devices.userId, userId), eq(schema.devices.deviceId, deviceId)))
            .limit(1);

        return jsonResponse(200, {
            protocol_version: PROTOCOL_VERSION,
            device: saved ? formatDeviceRow(saved, deviceId) : null,
        });
    }

    // GET /api/devices
    if (pathname === "/api/devices") {
        if (method !== "GET") {
            return jsonResponse(405, {
                code: "METHOD_NOT_ALLOWED",
                error: "僅支持 GET 方法。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        const nowDate = new Date();
        const activeSessions = await db
            .select({ deviceId: schema.session.deviceId })
            .from(schema.session)
            .where(and(eq(schema.session.userId, userId), gt(schema.session.expiresAt, nowDate)));

        const activeSessionDeviceIds = new Set<string>();
        for (const s of activeSessions) {
            if (s.deviceId) activeSessionDeviceIds.add(s.deviceId);
        }

        const rows = await db
            .select()
            .from(schema.devices)
            .where(and(eq(schema.devices.userId, userId), eq(schema.devices.status, "active")))
            .orderBy(desc(schema.devices.updatedAt));

        const currentDeviceId = headerDeviceId ?? sessionDeviceId;
        const visible = rows
            .filter((row) => activeSessionDeviceIds.has(row.deviceId))
            .map((row) => formatDeviceRow(row, currentDeviceId));

        return jsonResponse(200, {
            protocol_version: PROTOCOL_VERSION,
            devices: visible,
        });
    }

    // /api/devices/:deviceId (PATCH / DELETE)
    if (pathname.startsWith("/api/devices/")) {
        const rawSegment = pathname.slice("/api/devices/".length);
        if (!rawSegment || rawSegment.includes("/")) {
            return jsonResponse(404, {
                code: "NOT_FOUND",
                error: "未找到該接口。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        let targetDeviceId: string | null = null;
        try {
            targetDeviceId = parseDeviceId(decodeURIComponent(rawSegment));
        } catch {
            targetDeviceId = null;
        }
        if (!targetDeviceId) {
            return jsonResponse(400, {
                code: "INVALID_DEVICE_ID",
                error: "無效的設備標識。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        if (method === "PATCH") {
            const parsed = await readJsonBody(request);
            if (parsed.response || !parsed.data) return parsed.response!;

            if (!("device_alias" in parsed.data)) {
                return jsonResponse(400, {
                    code: "INVALID_DEVICE_ALIAS",
                    error: "請提供 device_alias 字段。",
                    protocol_version: PROTOCOL_VERSION,
                });
            }

            let nextAlias: string | null;
            if (parsed.data.device_alias === null) {
                nextAlias = null;
            } else if (typeof parsed.data.device_alias === "string") {
                const trimmed = parsed.data.device_alias.trim();
                if (trimmed.length > MAX_DEVICE_ALIAS_LEN) {
                    return jsonResponse(400, {
                        code: "INVALID_DEVICE_ALIAS",
                        error: "設備備註名不能超過 40 個字符。",
                        protocol_version: PROTOCOL_VERSION,
                    });
                }
                nextAlias = trimmed.length > 0 ? trimmed : null;
            } else {
                return jsonResponse(400, {
                    code: "INVALID_DEVICE_ALIAS",
                    error: "設備備註名格式無效。",
                    protocol_version: PROTOCOL_VERSION,
                });
            }

            const nowMs = Date.now();
            const updated = await db
                .update(schema.devices)
                .set({
                    deviceAlias: nextAlias,
                    updatedAt: nowMs,
                })
                .where(
                    and(
                        eq(schema.devices.userId, userId),
                        eq(schema.devices.deviceId, targetDeviceId),
                        eq(schema.devices.status, "active")
                    )
                )
                .returning();

            if (updated.length === 0) {
                return jsonResponse(404, {
                    code: "DEVICE_NOT_FOUND",
                    error: "未找到該活躍設備。",
                    protocol_version: PROTOCOL_VERSION,
                });
            }

            const currentDeviceId = headerDeviceId ?? sessionDeviceId;
            return jsonResponse(200, {
                protocol_version: PROTOCOL_VERSION,
                device: formatDeviceRow(updated[0], currentDeviceId),
            });
        }

        if (method === "DELETE") {
            if (
                (headerDeviceId && targetDeviceId === headerDeviceId) ||
                (sessionDeviceId && targetDeviceId === sessionDeviceId)
            ) {
                return jsonResponse(400, {
                    code: "CANNOT_REVOKE_CURRENT_DEVICE",
                    error: "當前設備請使用退出登入，不能在此移除。",
                    protocol_version: PROTOCOL_VERSION,
                });
            }

            const existing = await db
                .select({ deviceId: schema.devices.deviceId })
                .from(schema.devices)
                .where(
                    and(
                        eq(schema.devices.userId, userId),
                        eq(schema.devices.deviceId, targetDeviceId)
                    )
                )
                .limit(1);

            if (existing.length === 0) {
                return jsonResponse(404, {
                    code: "DEVICE_NOT_FOUND",
                    error: "未找到該設備。",
                    protocol_version: PROTOCOL_VERSION,
                });
            }

            let wipeLocal = false;
            try {
                const rawText = await request.text();
                if (rawText.trim()) {
                    const parsed = JSON.parse(rawText) as { wipe_local?: unknown };
                    wipeLocal = parsed?.wipe_local === true;
                }
            } catch {
                // DELETE 無 body 或非 JSON 時視為普通斷開
            }

            const nowMs = Date.now();
            await db.batch([
                db
                    .update(schema.devices)
                    .set({
                        status: "revoked",
                        wipeRequestedAt: wipeLocal ? nowMs : null,
                        wipeAckedAt: null,
                        updatedAt: nowMs,
                    })
                    .where(
                        and(
                            eq(schema.devices.userId, userId),
                            eq(schema.devices.deviceId, targetDeviceId)
                        )
                    ),
                db
                    .delete(schema.session)
                    .where(
                        and(
                            eq(schema.session.userId, userId),
                            eq(schema.session.deviceId, targetDeviceId)
                        )
                    ),
                db.insert(schema.auditEvents).values({
                    id: crypto.randomUUID(),
                    userId,
                    deviceId: targetDeviceId,
                    eventType: wipeLocal ? "device_remote_wipe_requested" : "device_revoked",
                    createdAt: nowMs,
                    metaJson: JSON.stringify({
                        actor_device_id: headerDeviceId ?? sessionDeviceId ?? null,
                        wipe_local: wipeLocal,
                    }),
                }),
            ]);

            return jsonResponse(200, {
                protocol_version: PROTOCOL_VERSION,
                revoked: true,
                wipe_local: wipeLocal,
                device_id: targetDeviceId,
            });
        }

        return jsonResponse(405, {
            code: "METHOD_NOT_ALLOWED",
            error: "不支持的請求方法。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    return jsonResponse(404, {
        code: "NOT_FOUND",
        error: "未找到該接口。",
        protocol_version: PROTOCOL_VERSION,
    });
}
