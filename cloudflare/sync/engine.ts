/**
 * 第三期核心同步接口：
 * - GET  /api/sync/pull  基於 server_seq 游標的分頁增量拉取（支援全量快照與 wipe_epoch 校驗）
 * - POST /api/sync/push  基於 D1 OCC CAS 與 sync_applied_ops 真冪等的欄位級/記錄級原子推送與衝突檢測
 */
import { and, asc, eq, gt, inArray, isNull, lt } from "drizzle-orm";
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
import {
    clampClientTimestamp,
    COLLECTION_PROFILE_FIELDS,
    DERIVED_PROFILE_FIELDS,
    mergeConditionDetails,
    mergeMedicationDetails,
    PROFILE_HISTORY_RETENTION_MS,
    TOMBSTONE_RETENTION_MS,
    mergeSetupState,
    normalizedDeepEqual,
    sanitizeChatPayload,
    SYNC_APPLIED_OPS_RETENTION_MS,
    SYNC_DEFAULT_PULL_LIMIT,
    SYNC_MAX_OPS_PER_PUSH,
    SYNC_MAX_PULL_LIMIT,
    SYNC_MAX_PUSH_BYTES,
    unionCollectionValues,
    type SyncAppliedResult,
    type SyncFieldConflict,
    type SyncPushOperation,
} from "./protocol.ts";

const LAST_PRUNE_BY_USER = new Map<string, number>();
const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** I-09：每賬號每 24 小時最多觸發一次輕量懶清理（90 天軟刪除墓碑、30 天自動合併快照、7 天冪等記錄）。 */
async function maybePruneExpiredSyncData(env: WorkerEnv, userId: string, nowMs: number): Promise<void> {
    const last = LAST_PRUNE_BY_USER.get(userId) || 0;
    if (nowMs - last < PRUNE_INTERVAL_MS) return;
    LAST_PRUNE_BY_USER.set(userId, nowMs);
    if (!env.DB) return;
    const tombstoneCutoff = nowMs - TOMBSTONE_RETENTION_MS;
    const historyCutoff = nowMs - PROFILE_HISTORY_RETENTION_MS;
    const opsCutoff = nowMs - SYNC_APPLIED_OPS_RETENTION_MS;
    try {
        await env.DB.batch([
            env.DB.prepare(
                `DELETE FROM glucose_records WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at < ?`
            ).bind(userId, tombstoneCutoff),
            env.DB.prepare(
                `DELETE FROM hba1c_records WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at < ?`
            ).bind(userId, tombstoneCutoff),
            env.DB.prepare(
                `DELETE FROM profile_field_history WHERE user_id = ? AND created_at < ?`
            ).bind(userId, historyCutoff),
            env.DB.prepare(
                `DELETE FROM sync_applied_ops WHERE user_id = ? AND created_at < ?`
            ).bind(userId, opsCutoff),
        ]);
    } catch {
        // 清理失敗不影響正常同步響應
    }
}

const MAX_OCC_RETRIES = 4;
const OP_ID_PATTERN = /^[a-zA-Z0-9._:-]{4,128}$/;
const ENTITY_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,160}$/;
const FIELD_KEY_PATTERN = /^[a-zA-Z0-9_]{1,64}$/;

interface SyncAccountStateRow {
    userId: string;
    latestSeq: number;
    accountWipeEpoch: number;
    wipeSeq: number | null;
    chatClearEpoch: number;
    chatClearedAt: number | null;
    chatClearSeq: number | null;
    updatedAt: number;
}

async function ensureSyncState(env: WorkerEnv, userId: string, now: number): Promise<SyncAccountStateRow> {
    await env.DB.prepare(
        `INSERT OR IGNORE INTO account_sync_state
         (user_id, latest_seq, account_wipe_epoch, wipe_seq, chat_clear_epoch, chat_cleared_at, chat_clear_seq, updated_at)
         VALUES (?, 0, 0, NULL, 0, NULL, NULL, ?)`
    )
        .bind(userId, now)
        .run();

    const row = await env.DB.prepare(
        `SELECT user_id, latest_seq, account_wipe_epoch, wipe_seq, chat_clear_epoch, chat_cleared_at, chat_clear_seq, updated_at
         FROM account_sync_state WHERE user_id = ?`
    )
        .bind(userId)
        .first<{
            user_id: string;
            latest_seq: number;
            account_wipe_epoch: number;
            wipe_seq: number | null;
            chat_clear_epoch: number;
            chat_cleared_at: number | null;
            chat_clear_seq: number | null;
            updated_at: number;
        }>();

    if (!row) {
        throw new Error("Failed to initialize account_sync_state");
    }
    return {
        userId: row.user_id,
        latestSeq: row.latest_seq,
        accountWipeEpoch: row.account_wipe_epoch,
        wipeSeq: row.wipe_seq,
        chatClearEpoch: row.chat_clear_epoch,
        chatClearedAt: row.chat_cleared_at,
        chatClearSeq: row.chat_clear_seq,
        updatedAt: row.updated_at,
    };
}

async function requireActiveDevice(
    env: WorkerEnv,
    userId: string,
    sessionDeviceId: string | null,
    headerDeviceId: string | null
): Promise<{ deviceId?: string; response?: Response }> {
    if (!headerDeviceId) {
        return {
            response: jsonResponse(400, {
                code: "INVALID_DEVICE_ID",
                error: "缺少或無效的設備標識（X-Device-Id）。",
                protocol_version: PROTOCOL_VERSION,
            }),
        };
    }
    if (!sessionDeviceId || sessionDeviceId !== headerDeviceId) {
        return {
            response: jsonResponse(401, {
                code: "DEVICE_NOT_BOUND",
                error: "當前會話尚未綁定此設備，請重新登入或完成設備登記。",
                protocol_version: PROTOCOL_VERSION,
            }),
        };
    }

    const db = drizzle(env.DB, { schema });
    const [device] = await db
        .select({ status: schema.devices.status })
        .from(schema.devices)
        .where(and(eq(schema.devices.userId, userId), eq(schema.devices.deviceId, headerDeviceId)))
        .limit(1);

    if (!device || device.status !== "active") {
        return {
            response: jsonResponse(401, {
                code: "DEVICE_REVOKED",
                error: "此設備已退出或被移除，本機資料已保留。",
                protocol_version: PROTOCOL_VERSION,
            }),
        };
    }
    return { deviceId: headerDeviceId };
}

function validateOperation(raw: unknown): SyncPushOperation | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const o = raw as Record<string, unknown>;
    if (typeof o.op_id !== "string" || !OP_ID_PATTERN.test(o.op_id)) return null;
    const kind = o.kind;

    if (kind === "profile_field") {
        if (o.namespace !== "profile" && o.namespace !== "profile_ui") return null;
        if (typeof o.field_key !== "string" || !FIELD_KEY_PATTERN.test(o.field_key)) return null;
        const baseSeq = Number(o.base_seq);
        if (!Number.isInteger(baseSeq) || baseSeq < 0) return null;
        return {
            op_id: o.op_id,
            kind,
            namespace: o.namespace,
            field_key: o.field_key,
            value: o.value,
            base_seq: baseSeq,
            client_updated_at: Number(o.client_updated_at) || 0,
        };
    }
    if (kind === "glucose_upsert") {
        if (typeof o.record_id !== "string" || !ENTITY_ID_PATTERN.test(o.record_id)) return null;
        if (!o.payload || typeof o.payload !== "object" || Array.isArray(o.payload)) return null;
        return {
            op_id: o.op_id,
            kind,
            record_id: o.record_id,
            payload: o.payload as Record<string, unknown>,
            measured_at: Number(o.measured_at) || 0,
            client_updated_at: Number(o.client_updated_at) || 0,
        };
    }
    if (kind === "glucose_delete") {
        if (typeof o.record_id !== "string" || !ENTITY_ID_PATTERN.test(o.record_id)) return null;
        return {
            op_id: o.op_id,
            kind,
            record_id: o.record_id,
            client_updated_at: Number(o.client_updated_at) || 0,
        };
    }
    if (kind === "hba1c_upsert") {
        if (typeof o.record_id !== "string" || !ENTITY_ID_PATTERN.test(o.record_id)) return null;
        if (!o.payload || typeof o.payload !== "object" || Array.isArray(o.payload)) return null;
        return {
            op_id: o.op_id,
            kind,
            record_id: o.record_id,
            payload: o.payload as Record<string, unknown>,
            recorded_at: Number(o.recorded_at) || 0,
            client_updated_at: Number(o.client_updated_at) || 0,
        };
    }
    if (kind === "hba1c_delete") {
        if (typeof o.record_id !== "string" || !ENTITY_ID_PATTERN.test(o.record_id)) return null;
        return {
            op_id: o.op_id,
            kind,
            record_id: o.record_id,
            client_updated_at: Number(o.client_updated_at) || 0,
        };
    }
    if (kind === "chat_append") {
        if (typeof o.message_id !== "string" || !ENTITY_ID_PATTERN.test(o.message_id)) return null;
        if (!o.payload || typeof o.payload !== "object" || Array.isArray(o.payload)) return null;
        return {
            op_id: o.op_id,
            kind,
            message_id: o.message_id,
            payload: o.payload as Record<string, unknown>,
            created_at: Number(o.created_at) || 0,
        };
    }
    if (kind === "chat_clear") {
        return {
            op_id: o.op_id,
            kind,
            client_updated_at: Number(o.client_updated_at) || 0,
        };
    }
    if (kind === "meta_set") {
        if (o.meta_key !== "clinic_status" && o.meta_key !== "setup") return null;
        return {
            op_id: o.op_id,
            kind,
            meta_key: o.meta_key,
            value: o.value,
            client_updated_at: Number(o.client_updated_at) || 0,
        };
    }
    return null;
}

async function handlePull(
    request: Request,
    env: WorkerEnv,
    url: URL,
    userId: string,
    deviceId: string
): Promise<Response> {
    const pvParam = url.searchParams.get("protocol_version") ?? request.headers.get("x-protocol-version");
    if (pvParam !== null && Number(pvParam) !== PROTOCOL_VERSION) {
        return jsonResponse(426, {
            code: "PROTOCOL_VERSION_MISMATCH",
            error: "同步協議版本已更新，請重新整理頁面後再試。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const rawCursor = Number(url.searchParams.get("cursor") ?? "0");
    const rawKnownWipe = Number(url.searchParams.get("knownWipeEpoch") ?? "0");
    const rawLimit = Number(url.searchParams.get("limit") ?? String(SYNC_DEFAULT_PULL_LIMIT));

    const cursor = Number.isInteger(rawCursor) && rawCursor >= 0 ? rawCursor : 0;
    const knownWipeEpoch = Number.isInteger(rawKnownWipe) && rawKnownWipe >= 0 ? rawKnownWipe : 0;
    const limit = Math.min(
        SYNC_MAX_PULL_LIMIT,
        Math.max(1, Number.isInteger(rawLimit) ? rawLimit : SYNC_DEFAULT_PULL_LIMIT)
    );

    const serverNow = Date.now();
    const state = await ensureSyncState(env, userId, serverNow);
    const wipedReset = state.accountWipeEpoch > knownWipeEpoch;
    const isFullSnapshot = cursor === 0 || wipedReset;
    const effectiveCursor = isFullSnapshot ? 0 : cursor;
    const fetchLimit = limit + 1;

    const db = drizzle(env.DB, { schema });

    const [pfRows, gRows, hRows, cRows, mRows] = await Promise.all([
        db
            .select()
            .from(schema.profileFields)
            .where(and(eq(schema.profileFields.userId, userId), gt(schema.profileFields.serverSeq, effectiveCursor)))
            .orderBy(asc(schema.profileFields.serverSeq))
            .limit(fetchLimit),
        db
            .select()
            .from(schema.glucoseRecords)
            .where(
                isFullSnapshot
                    ? and(
                          eq(schema.glucoseRecords.userId, userId),
                          gt(schema.glucoseRecords.serverSeq, effectiveCursor),
                          isNull(schema.glucoseRecords.deletedAt)
                      )
                    : and(
                          eq(schema.glucoseRecords.userId, userId),
                          gt(schema.glucoseRecords.serverSeq, effectiveCursor)
                      )
            )
            .orderBy(asc(schema.glucoseRecords.serverSeq))
            .limit(fetchLimit),
        db
            .select()
            .from(schema.hba1cRecords)
            .where(
                isFullSnapshot
                    ? and(
                          eq(schema.hba1cRecords.userId, userId),
                          gt(schema.hba1cRecords.serverSeq, effectiveCursor),
                          isNull(schema.hba1cRecords.deletedAt)
                      )
                    : and(
                          eq(schema.hba1cRecords.userId, userId),
                          gt(schema.hba1cRecords.serverSeq, effectiveCursor)
                      )
            )
            .orderBy(asc(schema.hba1cRecords.serverSeq))
            .limit(fetchLimit),
        db
            .select()
            .from(schema.chatMessages)
            .where(and(eq(schema.chatMessages.userId, userId), gt(schema.chatMessages.serverSeq, effectiveCursor)))
            .orderBy(asc(schema.chatMessages.serverSeq))
            .limit(fetchLimit),
        db
            .select()
            .from(schema.accountMetaKv)
            .where(and(eq(schema.accountMetaKv.userId, userId), gt(schema.accountMetaKv.serverSeq, effectiveCursor)))
            .orderBy(asc(schema.accountMetaKv.serverSeq))
            .limit(fetchLimit),
    ]);

    type TaggedRow =
        | { kind: "pf"; seq: number; row: (typeof pfRows)[number] }
        | { kind: "g"; seq: number; row: (typeof gRows)[number] }
        | { kind: "h"; seq: number; row: (typeof hRows)[number] }
        | { kind: "c"; seq: number; row: (typeof cRows)[number] }
        | { kind: "m"; seq: number; row: (typeof mRows)[number] };

    const all: TaggedRow[] = [
        ...pfRows.map((row) => ({ kind: "pf" as const, seq: row.serverSeq, row })),
        ...gRows.map((row) => ({ kind: "g" as const, seq: row.serverSeq, row })),
        ...hRows.map((row) => ({ kind: "h" as const, seq: row.serverSeq, row })),
        ...cRows.map((row) => ({ kind: "c" as const, seq: row.serverSeq, row })),
        ...mRows.map((row) => ({ kind: "m" as const, seq: row.serverSeq, row })),
    ];
    all.sort((a, b) => a.seq - b.seq);

    const hasMore = all.length > limit;
    const page = hasMore ? all.slice(0, limit) : all;
    const nextCursor = hasMore ? page[page.length - 1].seq : state.latestSeq;

    const safeParse = (raw: string): unknown => {
        try {
            return JSON.parse(raw);
        } catch {
            return null;
        }
    };

    const profile_fields = [];
    const glucose_records = [];
    const hba1c_records = [];
    const chat_messages = [];
    const account_meta_kv = [];

    for (const item of page) {
        if (item.kind === "pf") {
            profile_fields.push({
                namespace: item.row.namespace,
                field_key: item.row.fieldKey,
                value: safeParse(item.row.valueJson),
                field_kind: item.row.fieldKind,
                updated_at: item.row.updatedAt,
                updated_by_device: item.row.updatedByDevice,
                server_seq: item.row.serverSeq,
            });
        } else if (item.kind === "g") {
            glucose_records.push({
                record_id: item.row.recordId,
                payload: safeParse(item.row.payloadJson),
                measured_at: item.row.measuredAt,
                updated_at: item.row.updatedAt,
                deleted_at: item.row.deletedAt,
                updated_by_device: item.row.updatedByDevice,
                server_seq: item.row.serverSeq,
            });
        } else if (item.kind === "h") {
            hba1c_records.push({
                record_id: item.row.recordId,
                payload: safeParse(item.row.payloadJson),
                recorded_at: item.row.recordedAt,
                updated_at: item.row.updatedAt,
                deleted_at: item.row.deletedAt,
                updated_by_device: item.row.updatedByDevice,
                server_seq: item.row.serverSeq,
            });
        } else if (item.kind === "c") {
            chat_messages.push({
                message_id: item.row.messageId,
                payload: safeParse(item.row.payloadJson),
                created_at: item.row.createdAt,
                updated_by_device: item.row.updatedByDevice,
                server_seq: item.row.serverSeq,
            });
        } else if (item.kind === "m") {
            account_meta_kv.push({
                meta_key: item.row.metaKey,
                value: safeParse(item.row.valueJson),
                updated_at: item.row.updatedAt,
                updated_by_device: item.row.updatedByDevice,
                server_seq: item.row.serverSeq,
            });
        }
    }

    await env.DB.prepare(
        `UPDATE devices SET last_sync_at = ?, updated_at = ? WHERE user_id = ? AND device_id = ?`
    )
        .bind(serverNow, serverNow, userId, deviceId)
        .run();

    return jsonResponse(200, {
        ok: true,
        protocol_version: PROTOCOL_VERSION,
        server_now: serverNow,
        latest_seq: state.latestSeq,
        account_wipe_epoch: state.accountWipeEpoch,
        wipe_seq: state.wipeSeq,
        chat_clear_epoch: state.chatClearEpoch,
        chat_cleared_at: state.chatClearedAt,
        chat_clear_seq: state.chatClearSeq,
        reset_cursor: isFullSnapshot,
        wiped_reset: wipedReset,
        has_more: hasMore,
        next_cursor: nextCursor,
        changes: {
            profile_fields,
            glucose_records,
            hba1c_records,
            chat_messages,
            account_meta_kv,
        },
    });
}

async function lookupAppliedOps(
    env: WorkerEnv,
    userId: string,
    opIds: string[]
): Promise<Map<string, SyncAppliedResult>> {
    const found = new Map<string, SyncAppliedResult>();
    if (opIds.length === 0) return found;
    const db = drizzle(env.DB, { schema });

    // 分片查詢，避免超過 D1 單語句 100 綁定參數上限
    for (let i = 0; i < opIds.length; i += 40) {
        const chunk = opIds.slice(i, i + 40);
        const rows = await db
            .select()
            .from(schema.syncAppliedOps)
            .where(and(eq(schema.syncAppliedOps.userId, userId), inArray(schema.syncAppliedOps.opId, chunk)));
        for (const r of rows) {
            try {
                const parsed = JSON.parse(r.resultJson) as SyncAppliedResult;
                found.set(r.opId, parsed);
            } catch {
                found.set(r.opId, { op_id: r.opId, server_seq: r.resultSeq, status: "applied" });
            }
        }
    }
    return found;
}

async function handlePush(
    request: Request,
    env: WorkerEnv,
    userId: string,
    deviceId: string
): Promise<Response> {
    const parsed = await readJsonBody(request, SYNC_MAX_PUSH_BYTES);
    if (parsed.response || !parsed.data) return parsed.response!;

    const body = parsed.data;
    if (Number(body.protocol_version) !== PROTOCOL_VERSION) {
        return jsonResponse(426, {
            code: "PROTOCOL_VERSION_MISMATCH",
            error: "同步協議版本已更新，請重新整理頁面後再試。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const clientWipeEpoch = Number.isInteger(Number(body.client_wipe_epoch))
        ? Math.max(0, Number(body.client_wipe_epoch))
        : 0;
    const clientChatClearEpoch = Number.isInteger(Number(body.client_chat_clear_epoch))
        ? Math.max(0, Number(body.client_chat_clear_epoch))
        : 0;

    if (!Array.isArray(body.operations)) {
        return jsonResponse(400, {
            code: "INVALID_OPERATIONS",
            error: "operations 必須為數組。",
            protocol_version: PROTOCOL_VERSION,
        });
    }
    if (body.operations.length > SYNC_MAX_OPS_PER_PUSH) {
        return jsonResponse(400, {
            code: "TOO_MANY_OPERATIONS",
            error: `單次推送最多支援 ${SYNC_MAX_OPS_PER_PUSH} 條操作。`,
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const operations: SyncPushOperation[] = [];
    const seenInBatch = new Set<string>();
    for (const raw of body.operations) {
        const op = validateOperation(raw);
        if (!op) {
            return jsonResponse(400, {
                code: "INVALID_OPERATION",
                error: "推送包含格式無效的操作項。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        if (!seenInBatch.has(op.op_id)) {
            seenInBatch.add(op.op_id);
            operations.push(op);
        }
    }

    const serverNow = Date.now();
    const db = drizzle(env.DB, { schema });

    // 先查冪等去重表，已處理過的 op_id 原樣返回首次結果
    const alreadyApplied = await lookupAppliedOps(
        env,
        userId,
        operations.map((o) => o.op_id)
    );
    const pendingOps = operations.filter((o) => !alreadyApplied.has(o.op_id));

    if (pendingOps.length === 0) {
        const state = await ensureSyncState(env, userId, serverNow);
        return jsonResponse(200, {
            ok: true,
            protocol_version: PROTOCOL_VERSION,
            server_now: serverNow,
            latest_seq: state.latestSeq,
            account_wipe_epoch: state.accountWipeEpoch,
            chat_clear_epoch: state.chatClearEpoch,
            chat_cleared_at: state.chatClearedAt,
            chat_clear_seq: state.chatClearSeq,
            rejected_by_wipe: false,
            applied: operations.map((o) => alreadyApplied.get(o.op_id)!),
            conflicts: [],
        });
    }

    // 預讀設備名稱映射（供衝突返回展示 remote_device_name）
    const deviceRows = await db
        .select({
            deviceId: schema.devices.deviceId,
            deviceName: schema.devices.deviceName,
            deviceAlias: schema.devices.deviceAlias,
        })
        .from(schema.devices)
        .where(eq(schema.devices.userId, userId));
    const deviceNameMap = new Map<string, string>(
        deviceRows.map((d) => [d.deviceId, d.deviceAlias || d.deviceName])
    );

    let activePendingOps = pendingOps;
    for (let attempt = 0; attempt < MAX_OCC_RETRIES; attempt++) {
        const attemptNow = Date.now();
        if (attempt > 0) {
            const newlyApplied = await lookupAppliedOps(
                env,
                userId,
                activePendingOps.map((o) => o.op_id)
            );
            for (const [k, v] of newlyApplied) alreadyApplied.set(k, v);
            activePendingOps = activePendingOps.filter((o) => !alreadyApplied.has(o.op_id));
            if (activePendingOps.length === 0) {
                const latestState = await ensureSyncState(env, userId, attemptNow);
                return jsonResponse(200, {
                    ok: true,
                    protocol_version: PROTOCOL_VERSION,
                    server_now: attemptNow,
                    latest_seq: latestState.latestSeq,
                    account_wipe_epoch: latestState.accountWipeEpoch,
                    chat_clear_epoch: latestState.chatClearEpoch,
                    chat_cleared_at: latestState.chatClearedAt,
                    chat_clear_seq: latestState.chatClearSeq,
                    rejected_by_wipe: false,
                    applied: operations.map((o) => alreadyApplied.get(o.op_id)!),
                    conflicts: [],
                });
            }
        }
        const state = await ensureSyncState(env, userId, attemptNow);

        if (clientWipeEpoch < state.accountWipeEpoch) {
            return jsonResponse(200, {
                ok: true,
                protocol_version: PROTOCOL_VERSION,
                server_now: attemptNow,
                latest_seq: state.latestSeq,
                account_wipe_epoch: state.accountWipeEpoch,
                chat_clear_epoch: state.chatClearEpoch,
                chat_cleared_at: state.chatClearedAt,
                chat_clear_seq: state.chatClearSeq,
                rejected_by_wipe: true,
                applied: operations
                    .filter((o) => alreadyApplied.has(o.op_id))
                    .map((o) => alreadyApplied.get(o.op_id)!),
                conflicts: [],
            });
        }

        // 讀取本賬號當前相關行，用於衝突與時間戳裁决
        const [pfRows, gRows, hRows, cRows, mRows] = await Promise.all([
            db.select().from(schema.profileFields).where(eq(schema.profileFields.userId, userId)),
            db.select().from(schema.glucoseRecords).where(eq(schema.glucoseRecords.userId, userId)),
            db.select().from(schema.hba1cRecords).where(eq(schema.hba1cRecords.userId, userId)),
            db
                .select({ messageId: schema.chatMessages.messageId, serverSeq: schema.chatMessages.serverSeq })
                .from(schema.chatMessages)
                .where(eq(schema.chatMessages.userId, userId)),
            db.select().from(schema.accountMetaKv).where(eq(schema.accountMetaKv.userId, userId)),
        ]);

        const pfMap = new Map(pfRows.map((r) => [`${r.namespace}:${r.fieldKey}`, r]));
        const gMap = new Map(gRows.map((r) => [r.recordId, r]));
        const hMap = new Map(hRows.map((r) => [r.recordId, r]));
        const cMap = new Map(cRows.map((r) => [r.messageId, r]));
        const mMap = new Map(mRows.map((r) => [r.metaKey, r]));

        let nextSeq = state.latestSeq;
        let nextChatClearEpoch = state.chatClearEpoch;
        let nextChatClearedAt = state.chatClearedAt;
        let nextChatClearSeq = state.chatClearSeq;
        let effectiveClientChatClearEpoch = clientChatClearEpoch;

        const appliedNow: SyncAppliedResult[] = [];
        const conflictsNow: SyncFieldConflict[] = [];
        const writeStmts: D1PreparedStatement[] = [];

        const safeParse = (raw: string): unknown => {
            try {
                return JSON.parse(raw);
            } catch {
                return null;
            }
        };

        for (const op of activePendingOps) {
            if (op.kind === "profile_field") {
                if (DERIVED_PROFILE_FIELDS.has(op.field_key)) {
                    appliedNow.push({ op_id: op.op_id, server_seq: nextSeq, status: "ignored" });
                    continue;
                }
                const key = `${op.namespace}:${op.field_key}`;
                const existing = pfMap.get(key);
                const fieldKind = COLLECTION_PROFILE_FIELDS.has(op.field_key) ? "collection" : "scalar";
                const effAt = clampClientTimestamp(op.client_updated_at, attemptNow);

                if (!existing || existing.serverSeq === op.base_seq) {
                    const seq = ++nextSeq;
                    const valueJson = JSON.stringify(op.value ?? null);
                    writeStmts.push(
                        env.DB.prepare(
                            `INSERT INTO profile_fields
                             (user_id, namespace, field_key, value_json, field_kind, updated_at, updated_by_device, server_seq)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                             ON CONFLICT(user_id, namespace, field_key) DO UPDATE SET
                               value_json = excluded.value_json,
                               field_kind = excluded.field_kind,
                               updated_at = excluded.updated_at,
                               updated_by_device = excluded.updated_by_device,
                               server_seq = excluded.server_seq`
                        ).bind(userId, op.namespace, op.field_key, valueJson, fieldKind, effAt, deviceId, seq)
                    );
                    pfMap.set(key, {
                        userId,
                        namespace: op.namespace,
                        fieldKey: op.field_key,
                        valueJson,
                        fieldKind,
                        updatedAt: effAt,
                        updatedByDevice: deviceId,
                        serverSeq: seq,
                    });
                    appliedNow.push({ op_id: op.op_id, server_seq: seq, status: "applied" });
                } else {
                    // server_seq > base_seq: 未同步並發
                    const remoteValue = safeParse(existing.valueJson);
                    if (normalizedDeepEqual(remoteValue, op.value)) {
                        appliedNow.push({
                            op_id: op.op_id,
                            server_seq: existing.serverSeq,
                            status: "converged",
                        });
                    } else if (fieldKind === "collection") {
                        const merged = unionCollectionValues(remoteValue, op.value);
                        const seq = ++nextSeq;
                        const valueJson = JSON.stringify(merged);
                        writeStmts.push(
                            env.DB.prepare(
                                `UPDATE profile_fields
                                 SET value_json = ?, updated_at = ?, updated_by_device = ?, server_seq = ?
                                 WHERE user_id = ? AND namespace = ? AND field_key = ?`
                            ).bind(valueJson, effAt, deviceId, seq, userId, op.namespace, op.field_key)
                        );
                        pfMap.set(key, { ...existing, valueJson, updatedAt: effAt, updatedByDevice: deviceId, serverSeq: seq });
                        appliedNow.push({
                            op_id: op.op_id,
                            server_seq: seq,
                            status: "merged",
                            merged_value: merged,
                        });
                    } else if (op.field_key === "medicationDetails") {
                        // R-02：藥物清單並集合併；僅在同一藥物劑量/用法並發異值時返回溫和待確認提示
                        const medRes = mergeMedicationDetails(remoteValue, op.value);
                        if (medRes.ok) {
                            const seq = ++nextSeq;
                            const valueJson = JSON.stringify(medRes.merged);
                            writeStmts.push(
                                env.DB.prepare(
                                    `UPDATE profile_fields
                                     SET value_json = ?, updated_at = ?, updated_by_device = ?, server_seq = ?
                                     WHERE user_id = ? AND namespace = ? AND field_key = ?`
                                ).bind(valueJson, effAt, deviceId, seq, userId, op.namespace, op.field_key)
                            );
                            pfMap.set(key, { ...existing, valueJson, updatedAt: effAt, updatedByDevice: deviceId, serverSeq: seq });
                            appliedNow.push({
                                op_id: op.op_id,
                                server_seq: seq,
                                status: "merged",
                                merged_value: medRes.merged,
                            });
                        } else {
                            conflictsNow.push({
                                op_id: op.op_id,
                                namespace: op.namespace,
                                field_key: op.field_key,
                                local_value: op.value,
                                remote_value: remoteValue,
                                remote_seq: existing.serverSeq,
                                remote_updated_at: existing.updatedAt,
                                remote_device_id: existing.updatedByDevice,
                                remote_device_name: deviceNameMap.get(existing.updatedByDevice) || "另一台設備",
                            });
                        }
                    } else if (op.field_key === "conditionDetails") {
                        const mergedRes = mergeConditionDetails(remoteValue, op.value);
                        const winnerValue = mergedRes.ok
                            ? mergedRes.merged
                            : effAt > existing.updatedAt
                              ? op.value
                              : remoteValue;
                        const loserValue = mergedRes.ok
                            ? null
                            : effAt > existing.updatedAt
                              ? remoteValue
                              : op.value;
                        const winnerDevice = mergedRes.ok || effAt > existing.updatedAt ? deviceId : existing.updatedByDevice;
                        const loserDevice = effAt > existing.updatedAt ? existing.updatedByDevice : deviceId;
                        const seq = ++nextSeq;
                        const valueJson = JSON.stringify(winnerValue ?? null);
                        writeStmts.push(
                            env.DB.prepare(
                                `UPDATE profile_fields
                                 SET value_json = ?, updated_at = ?, updated_by_device = ?, server_seq = ?
                                 WHERE user_id = ? AND namespace = ? AND field_key = ?`
                            ).bind(valueJson, Math.max(effAt, existing.updatedAt), winnerDevice, seq, userId, op.namespace, op.field_key)
                        );
                        if (loserValue !== null) {
                            writeStmts.push(
                                env.DB.prepare(
                                    `INSERT INTO profile_field_history
                                     (id, user_id, namespace, field_key, previous_value_json, next_value_json, previous_device_id, next_device_id, created_at)
                                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
                                ).bind(
                                    crypto.randomUUID(),
                                    userId,
                                    op.namespace,
                                    op.field_key,
                                    JSON.stringify(loserValue),
                                    valueJson,
                                    loserDevice,
                                    winnerDevice,
                                    attemptNow
                                )
                            );
                        }
                        pfMap.set(key, { ...existing, valueJson, updatedAt: Math.max(effAt, existing.updatedAt), updatedByDevice: winnerDevice, serverSeq: seq });
                        appliedNow.push({
                            op_id: op.op_id,
                            server_seq: seq,
                            status: "merged",
                            merged_value: winnerValue,
                        });
                    } else {
                        // R-02（按 V-03 先行）：普通標量欄位改為 LWW 自動收斂 + 寫入 30 天歷史快照，徹底取消阻斷式衝突彈窗
                        const localWins = effAt > existing.updatedAt;
                        const winnerValue = localWins ? op.value : remoteValue;
                        const loserValue = localWins ? remoteValue : op.value;
                        const winnerDevice = localWins ? deviceId : existing.updatedByDevice;
                        const loserDevice = localWins ? existing.updatedByDevice : deviceId;
                        const winnerAt = Math.max(effAt, existing.updatedAt);
                        const seq = ++nextSeq;
                        const valueJson = JSON.stringify(winnerValue ?? null);
                        writeStmts.push(
                            env.DB.prepare(
                                `UPDATE profile_fields
                                 SET value_json = ?, updated_at = ?, updated_by_device = ?, server_seq = ?
                                 WHERE user_id = ? AND namespace = ? AND field_key = ?`
                            ).bind(valueJson, winnerAt, winnerDevice, seq, userId, op.namespace, op.field_key)
                        );
                        writeStmts.push(
                            env.DB.prepare(
                                `INSERT INTO profile_field_history
                                 (id, user_id, namespace, field_key, previous_value_json, next_value_json, previous_device_id, next_device_id, created_at)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
                            ).bind(
                                crypto.randomUUID(),
                                userId,
                                op.namespace,
                                op.field_key,
                                JSON.stringify(loserValue ?? null),
                                valueJson,
                                loserDevice,
                                winnerDevice,
                                attemptNow
                            )
                        );
                        pfMap.set(key, { ...existing, valueJson, updatedAt: winnerAt, updatedByDevice: winnerDevice, serverSeq: seq });
                        appliedNow.push({
                            op_id: op.op_id,
                            server_seq: seq,
                            status: "merged",
                            merged_value: winnerValue,
                        });
                    }
                }
            } else if (op.kind === "glucose_upsert") {
                const effAt = clampClientTimestamp(op.client_updated_at, attemptNow);
                const measuredAt = clampClientTimestamp(op.measured_at || effAt, attemptNow);
                const existing = gMap.get(op.record_id);
                const shouldWrite = !existing
                    ? true
                    : existing.deletedAt !== null
                    ? effAt >= existing.deletedAt // 改刪並發時間相同時優先保留醫療記錄
                    : effAt >= existing.updatedAt;

                if (shouldWrite) {
                    const seq = ++nextSeq;
                    const payloadJson = JSON.stringify(op.payload);
                    writeStmts.push(
                        env.DB.prepare(
                            `INSERT INTO glucose_records
                             (user_id, record_id, payload_json, measured_at, updated_at, deleted_at, updated_by_device, server_seq)
                             VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
                             ON CONFLICT(user_id, record_id) DO UPDATE SET
                               payload_json = excluded.payload_json,
                               measured_at = excluded.measured_at,
                               updated_at = excluded.updated_at,
                               deleted_at = NULL,
                               updated_by_device = excluded.updated_by_device,
                               server_seq = excluded.server_seq`
                        ).bind(userId, op.record_id, payloadJson, measuredAt, effAt, deviceId, seq)
                    );
                    gMap.set(op.record_id, {
                        userId,
                        recordId: op.record_id,
                        payloadJson,
                        measuredAt,
                        updatedAt: effAt,
                        deletedAt: null,
                        updatedByDevice: deviceId,
                        serverSeq: seq,
                    });
                    appliedNow.push({ op_id: op.op_id, server_seq: seq, status: "applied" });
                } else {
                    appliedNow.push({ op_id: op.op_id, server_seq: existing!.serverSeq, status: "discarded" });
                }
            } else if (op.kind === "glucose_delete") {
                const effAt = clampClientTimestamp(op.client_updated_at, attemptNow);
                const existing = gMap.get(op.record_id);
                // 嚴格較晚的刪除才勝過編輯（同時間保留記錄）
                const shouldDelete = !existing || effAt > existing.updatedAt;
                if (shouldDelete) {
                    const seq = ++nextSeq;
                    writeStmts.push(
                        env.DB.prepare(
                            `INSERT INTO glucose_records
                             (user_id, record_id, payload_json, measured_at, updated_at, deleted_at, updated_by_device, server_seq)
                             VALUES (?, ?, '{}', ?, ?, ?, ?, ?)
                             ON CONFLICT(user_id, record_id) DO UPDATE SET
                               updated_at = excluded.updated_at,
                               deleted_at = excluded.deleted_at,
                               updated_by_device = excluded.updated_by_device,
                               server_seq = excluded.server_seq`
                        ).bind(userId, op.record_id, existing?.measuredAt ?? effAt, effAt, effAt, deviceId, seq)
                    );
                    gMap.set(op.record_id, {
                        userId,
                        recordId: op.record_id,
                        payloadJson: existing?.payloadJson ?? "{}",
                        measuredAt: existing?.measuredAt ?? effAt,
                        updatedAt: effAt,
                        deletedAt: effAt,
                        updatedByDevice: deviceId,
                        serverSeq: seq,
                    });
                    appliedNow.push({ op_id: op.op_id, server_seq: seq, status: "applied" });
                } else {
                    appliedNow.push({ op_id: op.op_id, server_seq: existing.serverSeq, status: "discarded" });
                }
            } else if (op.kind === "hba1c_upsert") {
                const effAt = clampClientTimestamp(op.client_updated_at, attemptNow);
                const recordedAt = clampClientTimestamp(op.recorded_at || effAt, attemptNow);
                const existing = hMap.get(op.record_id);
                const shouldWrite = !existing
                    ? true
                    : existing.deletedAt !== null
                    ? effAt >= existing.deletedAt
                    : effAt >= existing.updatedAt;

                if (shouldWrite) {
                    const seq = ++nextSeq;
                    const payloadJson = JSON.stringify(op.payload);
                    writeStmts.push(
                        env.DB.prepare(
                            `INSERT INTO hba1c_records
                             (user_id, record_id, payload_json, recorded_at, updated_at, deleted_at, updated_by_device, server_seq)
                             VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
                             ON CONFLICT(user_id, record_id) DO UPDATE SET
                               payload_json = excluded.payload_json,
                               recorded_at = excluded.recorded_at,
                               updated_at = excluded.updated_at,
                               deleted_at = NULL,
                               updated_by_device = excluded.updated_by_device,
                               server_seq = excluded.server_seq`
                        ).bind(userId, op.record_id, payloadJson, recordedAt, effAt, deviceId, seq)
                    );
                    hMap.set(op.record_id, {
                        userId,
                        recordId: op.record_id,
                        payloadJson,
                        recordedAt,
                        updatedAt: effAt,
                        deletedAt: null,
                        updatedByDevice: deviceId,
                        serverSeq: seq,
                    });
                    appliedNow.push({ op_id: op.op_id, server_seq: seq, status: "applied" });
                } else {
                    appliedNow.push({ op_id: op.op_id, server_seq: existing!.serverSeq, status: "discarded" });
                }
            } else if (op.kind === "hba1c_delete") {
                const effAt = clampClientTimestamp(op.client_updated_at, attemptNow);
                const existing = hMap.get(op.record_id);
                const shouldDelete = !existing || effAt > existing.updatedAt;
                if (shouldDelete) {
                    const seq = ++nextSeq;
                    writeStmts.push(
                        env.DB.prepare(
                            `INSERT INTO hba1c_records
                             (user_id, record_id, payload_json, recorded_at, updated_at, deleted_at, updated_by_device, server_seq)
                             VALUES (?, ?, '{}', ?, ?, ?, ?, ?)
                             ON CONFLICT(user_id, record_id) DO UPDATE SET
                               updated_at = excluded.updated_at,
                               deleted_at = excluded.deleted_at,
                               updated_by_device = excluded.updated_by_device,
                               server_seq = excluded.server_seq`
                        ).bind(userId, op.record_id, existing?.recordedAt ?? effAt, effAt, effAt, deviceId, seq)
                    );
                    hMap.set(op.record_id, {
                        userId,
                        recordId: op.record_id,
                        payloadJson: existing?.payloadJson ?? "{}",
                        recordedAt: existing?.recordedAt ?? effAt,
                        updatedAt: effAt,
                        deletedAt: effAt,
                        updatedByDevice: deviceId,
                        serverSeq: seq,
                    });
                    appliedNow.push({ op_id: op.op_id, server_seq: seq, status: "applied" });
                } else {
                    appliedNow.push({ op_id: op.op_id, server_seq: existing.serverSeq, status: "discarded" });
                }
            } else if (op.kind === "chat_append") {
                if (op.payload.isWelcome === true || op.payload.isError === true) {
                    appliedNow.push({ op_id: op.op_id, server_seq: nextSeq, status: "ignored" });
                    continue;
                }
                const createdAt = clampClientTimestamp(op.created_at, attemptNow);
                // 舊 chat_clear_epoch 下的離線舊訊息不得在清空後復活
                if (
                    effectiveClientChatClearEpoch < nextChatClearEpoch &&
                    nextChatClearedAt !== null &&
                    createdAt <= nextChatClearedAt
                ) {
                    appliedNow.push({ op_id: op.op_id, server_seq: nextSeq, status: "discarded" });
                    continue;
                }
                const existing = cMap.get(op.message_id);
                if (existing) {
                    appliedNow.push({ op_id: op.op_id, server_seq: existing.serverSeq, status: "converged" });
                    continue;
                }
                const seq = ++nextSeq;
                const cleanPayload = sanitizeChatPayload(op.payload);
                writeStmts.push(
                    env.DB.prepare(
                        `INSERT OR IGNORE INTO chat_messages
                         (user_id, message_id, payload_json, created_at, updated_by_device, server_seq)
                         VALUES (?, ?, ?, ?, ?, ?)`
                    ).bind(userId, op.message_id, JSON.stringify(cleanPayload), createdAt, deviceId, seq)
                );
                cMap.set(op.message_id, { messageId: op.message_id, serverSeq: seq });
                appliedNow.push({ op_id: op.op_id, server_seq: seq, status: "applied" });
            } else if (op.kind === "chat_clear") {
                const seq = ++nextSeq;
                nextChatClearEpoch += 1;
                effectiveClientChatClearEpoch = nextChatClearEpoch;
                nextChatClearedAt = attemptNow;
                nextChatClearSeq = seq;
                writeStmts.push(
                    env.DB.prepare(`DELETE FROM chat_messages WHERE user_id = ? AND server_seq < ?`).bind(
                        userId,
                        seq
                    )
                );
                cMap.clear();
                appliedNow.push({ op_id: op.op_id, server_seq: seq, status: "applied" });
            } else if (op.kind === "meta_set") {
                const effAt = clampClientTimestamp(op.client_updated_at, attemptNow);
                const existing = mMap.get(op.meta_key);
                if (op.meta_key === "setup") {
                    const remoteVal = existing ? safeParse(existing.valueJson) : null;
                    const merged = mergeSetupState(remoteVal, op.value);
                    if (!merged) {
                        appliedNow.push({ op_id: op.op_id, server_seq: nextSeq, status: "ignored" });
                        continue;
                    }
                    if (existing && normalizedDeepEqual(remoteVal, merged)) {
                        appliedNow.push({ op_id: op.op_id, server_seq: existing.serverSeq, status: "converged" });
                        continue;
                    }
                    const seq = ++nextSeq;
                    const valueJson = JSON.stringify(merged);
                    writeStmts.push(
                        env.DB.prepare(
                            `INSERT INTO account_meta_kv
                             (user_id, meta_key, value_json, updated_at, updated_by_device, server_seq)
                             VALUES (?, 'setup', ?, ?, ?, ?)
                             ON CONFLICT(user_id, meta_key) DO UPDATE SET
                               value_json = excluded.value_json,
                               updated_at = excluded.updated_at,
                               updated_by_device = excluded.updated_by_device,
                               server_seq = excluded.server_seq`
                        ).bind(userId, valueJson, effAt, deviceId, seq)
                    );
                    mMap.set("setup", {
                        userId,
                        metaKey: "setup",
                        valueJson,
                        updatedAt: effAt,
                        updatedByDevice: deviceId,
                        serverSeq: seq,
                    });
                    appliedNow.push({ op_id: op.op_id, server_seq: seq, status: "applied", merged_value: merged });
                } else {
                    // clinic_status: 最新時間戳勝出（顯式存 { date, status }，含 'scheduled'）
                    const shouldWrite = !existing || effAt >= existing.updatedAt;
                    if (shouldWrite) {
                        const seq = ++nextSeq;
                        const valueJson = JSON.stringify(op.value ?? null);
                        writeStmts.push(
                            env.DB.prepare(
                                `INSERT INTO account_meta_kv
                                 (user_id, meta_key, value_json, updated_at, updated_by_device, server_seq)
                                 VALUES (?, 'clinic_status', ?, ?, ?, ?)
                                 ON CONFLICT(user_id, meta_key) DO UPDATE SET
                                   value_json = excluded.value_json,
                                   updated_at = excluded.updated_at,
                                   updated_by_device = excluded.updated_by_device,
                                   server_seq = excluded.server_seq`
                            ).bind(userId, valueJson, effAt, deviceId, seq)
                        );
                        mMap.set("clinic_status", {
                            userId,
                            metaKey: "clinic_status",
                            valueJson,
                            updatedAt: effAt,
                            updatedByDevice: deviceId,
                            serverSeq: seq,
                        });
                        appliedNow.push({ op_id: op.op_id, server_seq: seq, status: "applied" });
                    } else {
                        appliedNow.push({ op_id: op.op_id, server_seq: existing.serverSeq, status: "discarded" });
                    }
                }
            }
        }

        // 若有序號遞增，先執行原子 OCC CAS 預留連續序段 (state.latestSeq .. nextSeq]
        if (nextSeq > state.latestSeq) {
            const cas = await env.DB.prepare(
                `UPDATE account_sync_state
                 SET latest_seq = ?, chat_clear_epoch = ?, chat_cleared_at = ?, chat_clear_seq = ?, updated_at = ?
                 WHERE user_id = ? AND latest_seq = ? AND account_wipe_epoch = ?`
            )
                .bind(
                    nextSeq,
                    nextChatClearEpoch,
                    nextChatClearedAt,
                    nextChatClearSeq,
                    attemptNow,
                    userId,
                    state.latestSeq,
                    state.accountWipeEpoch
                )
                .run();

            if (!cas.meta?.changes || cas.meta.changes !== 1) {
                // 併發寫入競爭，重試 OCC 循環
                continue;
            }
        }

        // 寫入冪等去重記錄（僅針對已應用/收斂/丟棄/忽略的 op_id；衝突項不入冪等表以便用戶拍板後重推）
        for (const res of appliedNow) {
            writeStmts.push(
                env.DB.prepare(
                    `INSERT OR IGNORE INTO sync_applied_ops (user_id, op_id, result_seq, result_json, created_at)
                     VALUES (?, ?, ?, ?, ?)`
                ).bind(userId, res.op_id, res.server_seq, JSON.stringify(res), attemptNow)
            );
        }

        // 更新本設備 last_sync_at + 順手清理 7 天前過期冪等記錄
        writeStmts.push(
            env.DB.prepare(
                `UPDATE devices SET last_sync_at = ?, updated_at = ? WHERE user_id = ? AND device_id = ?`
            ).bind(attemptNow, attemptNow, userId, deviceId)
        );
        writeStmts.push(
            env.DB.prepare(`DELETE FROM sync_applied_ops WHERE user_id = ? AND created_at < ?`).bind(
                userId,
                attemptNow - SYNC_APPLIED_OPS_RETENTION_MS
            )
        );

        if (writeStmts.length > 0) {
            await env.DB.batch(writeStmts);
        }

        const appliedById = new Map<string, SyncAppliedResult>([
            ...alreadyApplied.entries(),
            ...appliedNow.map((a) => [a.op_id, a] as const),
        ]);
        const orderedApplied: SyncAppliedResult[] = [];
        for (const op of operations) {
            const hit = appliedById.get(op.op_id);
            if (hit) orderedApplied.push(hit);
        }

        return jsonResponse(200, {
            ok: true,
            protocol_version: PROTOCOL_VERSION,
            server_now: attemptNow,
            latest_seq: nextSeq,
            account_wipe_epoch: state.accountWipeEpoch,
            chat_clear_epoch: nextChatClearEpoch,
            chat_cleared_at: nextChatClearedAt,
            chat_clear_seq: nextChatClearSeq,
            rejected_by_wipe: false,
            applied: orderedApplied,
            conflicts: conflictsNow,
        });
    }

    return jsonResponse(409, {
        code: "SYNC_CONCURRENCY_CONFLICT",
        error: "同時寫入衝突較多，請稍後自動重試。",
        protocol_version: PROTOCOL_VERSION,
    });
}

export async function handleSyncRequest(
    request: Request,
    env: WorkerEnv,
    url: URL
): Promise<Response> {
    const originError = validateWriteOrigin(request, env);
    if (originError) return originError;

    const authResult = await requireSession(request, env);
    if (authResult.response || !authResult.ctx) return authResult.response!;
    const { userId, sessionDeviceId } = authResult.ctx;

    if (!env.DB) {
        return jsonResponse(503, {
            code: "DB_NOT_CONFIGURED",
            error: "數據庫服務暫不可用。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const headerDeviceId = parseDeviceId(request.headers.get("x-device-id"));
    const devCheck = await requireActiveDevice(env, userId, sessionDeviceId, headerDeviceId);
    if (devCheck.response || !devCheck.deviceId) return devCheck.response!;

    const method = request.method.toUpperCase();
    const pathname = url.pathname.replace(/\/+$/, "");

    if (pathname === "/api/sync/history") {
        if (method !== "GET") {
            return jsonResponse(405, {
                code: "METHOD_NOT_ALLOWED",
                error: "僅支持 GET 請求。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        const cutoff = Date.now() - PROFILE_HISTORY_RETENTION_MS;
        try {
            const { results } = await env.DB.prepare(
                `SELECT id, namespace, field_key, previous_value_json, next_value_json, previous_device_id, next_device_id, created_at
                 FROM profile_field_history
                 WHERE user_id = ? AND created_at >= ?
                 ORDER BY created_at DESC
                 LIMIT 30`
            )
                .bind(userId, cutoff)
                .all<{
                    id: string;
                    namespace: string;
                    field_key: string;
                    previous_value_json: string;
                    next_value_json: string;
                    previous_device_id: string | null;
                    next_device_id: string;
                    created_at: number;
                }>();
            const items = (results || []).map((row) => ({
                id: row.id,
                namespace: row.namespace,
                field_key: row.field_key,
                previous_value: (() => { try { return JSON.parse(row.previous_value_json); } catch { return null; } })(),
                next_value: (() => { try { return JSON.parse(row.next_value_json); } catch { return null; } })(),
                previous_device_id: row.previous_device_id,
                next_device_id: row.next_device_id,
                created_at: row.created_at,
            }));
            return jsonResponse(200, {
                ok: true,
                protocol_version: PROTOCOL_VERSION,
                retention_days: 30,
                items,
            });
        } catch {
            return jsonResponse(200, {
                ok: true,
                protocol_version: PROTOCOL_VERSION,
                retention_days: 30,
                items: [],
            });
        }
    }

    if (pathname === "/api/sync/pull") {
        if (method !== "GET") {
            return jsonResponse(405, {
                code: "METHOD_NOT_ALLOWED",
                error: "僅支持 GET 方法。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        return handlePull(request, env, url, userId, devCheck.deviceId);
    }

    if (pathname === "/api/sync/push") {
        void maybePruneExpiredSyncData(env, userId, Date.now());
        if (method !== "POST") {
            return jsonResponse(405, {
                code: "METHOD_NOT_ALLOWED",
                error: "僅支持 POST 方法。",
                protocol_version: PROTOCOL_VERSION,
            });
        }
        return handlePush(request, env, userId, devCheck.deviceId);
    }

    return jsonResponse(404, {
        code: "NOT_FOUND",
        error: "未知的同步接口路徑。",
        protocol_version: PROTOCOL_VERSION,
    });
}
