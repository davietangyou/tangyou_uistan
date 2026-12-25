/**
 * 賬戶合規與治理接口入口（/api/account/*）。
 *
 * 提供：
 * - POST /api/account/consent：記錄用戶對香港 PDPO 隱私政策與上雲同步條款的同意版本號並寫入審計留痕（D-02）。
 * - POST /api/account/wipe-data：清空賬戶雲端全部健康資料並推進 account_wipe_epoch，令其他已登入裝置同步清空（D-07）。
 * - POST /api/account/delete：級聯刪除雲端賬戶與全部雲端同步資料，僅保留匿名合規審計事件；本機資料由前端保留（D-09 / D-17）。
 */
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema.ts";
import { revokeAppleRefreshToken } from "../auth/apple.ts";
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

    if (!env.DB) {
        return jsonResponse(503, {
            code: "DB_NOT_CONFIGURED",
            error: "數據庫服務暫不可用。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const db = drizzle(env.DB, { schema });
    const deviceId = parseDeviceId(request.headers.get("x-device-id")) ?? sessionDeviceId;

    // POST /api/account/consent
    if (pathname === "/api/account/consent") {
        if (method !== "POST") {
            return jsonResponse(405, {
                code: "METHOD_NOT_ALLOWED",
                error: "僅支持 POST 方法。",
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

        const nowMs = Date.now();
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

    // POST /api/account/wipe-data (D-07: 清空雲端與所有已登入裝置的賬戶資料)
    if (pathname === "/api/account/wipe-data") {
        if (method !== "POST") {
            return jsonResponse(405, {
                code: "METHOD_NOT_ALLOWED",
                error: "僅支持 POST 方法。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        const nowMs = Date.now();
        const existingRows = await db
            .select()
            .from(schema.accountSyncState)
            .where(eq(schema.accountSyncState.userId, userId))
            .limit(1);

        const prev = existingRows[0];
        const nextSeq = (prev?.latestSeq ?? 0) + 1;
        const nextWipeEpoch = (prev?.accountWipeEpoch ?? 0) + 1;
        const nextChatEpoch = (prev?.chatClearEpoch ?? 0) + 1;

        await db.batch([
            db.delete(schema.profileFields).where(eq(schema.profileFields.userId, userId)),
            db.delete(schema.glucoseRecords).where(eq(schema.glucoseRecords.userId, userId)),
            db.delete(schema.hba1cRecords).where(eq(schema.hba1cRecords.userId, userId)),
            db.delete(schema.chatMessages).where(eq(schema.chatMessages.userId, userId)),
            db.delete(schema.accountMetaKv).where(eq(schema.accountMetaKv.userId, userId)),
            db.delete(schema.syncAppliedOps).where(eq(schema.syncAppliedOps.userId, userId)),
            db
                .update(schema.caregiverShareLinks)
                .set({ revokedAt: nowMs })
                .where(
                    and(
                        eq(schema.caregiverShareLinks.userId, userId),
                        isNull(schema.caregiverShareLinks.revokedAt)
                    )
                ),
            prev
                ? db
                      .update(schema.accountSyncState)
                      .set({
                          latestSeq: nextSeq,
                          accountWipeEpoch: nextWipeEpoch,
                          wipeSeq: nextSeq,
                          chatClearEpoch: nextChatEpoch,
                          chatClearedAt: nowMs,
                          chatClearSeq: nextSeq,
                          updatedAt: nowMs,
                      })
                      .where(eq(schema.accountSyncState.userId, userId))
                : db.insert(schema.accountSyncState).values({
                      userId,
                      latestSeq: nextSeq,
                      accountWipeEpoch: nextWipeEpoch,
                      wipeSeq: nextSeq,
                      chatClearEpoch: nextChatEpoch,
                      chatClearedAt: nowMs,
                      chatClearSeq: nextSeq,
                      updatedAt: nowMs,
                  }),
            db.insert(schema.auditEvents).values({
                id: crypto.randomUUID(),
                userId,
                deviceId,
                eventType: "account_data_wiped",
                createdAt: nowMs,
                metaJson: JSON.stringify({ account_wipe_epoch: nextWipeEpoch, wipe_seq: nextSeq }),
            }),
        ]);

        return jsonResponse(200, {
            protocol_version: PROTOCOL_VERSION,
            account_wipe_epoch: nextWipeEpoch,
            latest_seq: nextSeq,
            wiped_at: nowMs,
        });
    }

    // POST /api/account/delete (D-09 / D-17: 級聯刪除雲端賬戶與雲端資料，保留匿名審計；本機由前端保留)
    if (pathname === "/api/account/delete") {
        if (method !== "POST") {
            return jsonResponse(405, {
                code: "METHOD_NOT_ALLOWED",
                error: "僅支持 POST 方法。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        // U5b：若該賬戶綁定了 Apple 且保存了 refresh_token，先向 Apple 撤銷授權。
        // 撤銷失敗或 Apple 配置缺失都不阻止刪號。沒有 Apple 賬戶的用戶（網頁端 Google / 郵箱驗證碼）不會觸發任何外部請求。
        try {
            const appleRows = await db
                .select({ refreshToken: schema.account.refreshToken })
                .from(schema.account)
                .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, "apple")))
                .limit(1);
            const appleRefreshToken = appleRows[0]?.refreshToken;
            if (appleRefreshToken) {
                await revokeAppleRefreshToken(env, appleRefreshToken);
            }
        } catch {
            console.error(JSON.stringify({ event: "apple_revoke_skipped" }));
        }

        const nowMs = Date.now();
        // 先寫入審計事件，再刪除 user（audit_events.user_id 為 ON DELETE SET NULL，匿名留痕得以保留）
        await db.batch([
            db.insert(schema.auditEvents).values({
                id: crypto.randomUUID(),
                userId,
                deviceId,
                eventType: "account_deleted",
                createdAt: nowMs,
                metaJson: JSON.stringify({ scope: "cloud_only" }),
            }),
            db.delete(schema.user).where(eq(schema.user.id, userId)),
        ]);

        const headers = new Headers({
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
        });
        headers.append(
            "Set-Cookie",
            "better-auth.session_token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax"
        );
        headers.append(
            "Set-Cookie",
            "__Secure-better-auth.session_token=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax"
        );

        return new Response(
            JSON.stringify({
                protocol_version: PROTOCOL_VERSION,
                deleted: true,
                deleted_at: nowMs,
            }),
            { status: 200, headers }
        );
    }

    return jsonResponse(501, {
        code: "NOT_IMPLEMENTED",
        error: "該賬戶接口未啟用。",
        protocol_version: PROTOCOL_VERSION,
    });
}
