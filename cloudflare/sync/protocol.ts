/**
 * 同步協議共用類型、欄位分類、時鐘鉗位與深度比較工具（前後端語義對齊）。
 */

export const SYNC_MAX_PUSH_BYTES = 512 * 1024; // 512 KB
export const SYNC_MAX_OPS_PER_PUSH = 200;
export const SYNC_DEFAULT_PULL_LIMIT = 500;
export const SYNC_MAX_PULL_LIMIT = 500;
export const SYNC_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000; // 允許客戶端時鐘最多領先 5 分鐘
export const SYNC_APPLIED_OPS_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 天冪等記錄保留期
export const PROFILE_HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 天自動合併快照保留期
export const TOMBSTONE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // 90 天軟刪除墓碑保留期

/** 檔案中的派生欄位：本地即時推導，永不獨立上雲或觸發衝突 */
export const DERIVED_PROFILE_FIELDS = new Set<string>(["bmi"]);

/** 檔案中的集合類欄位：未同步並發時自動去重並集，不彈衝突框 */
export const COLLECTION_PROFILE_FIELDS = new Set<string>([
    "savedDoctorQuestions",
    "nextClinicQuestions",
    "conditions",
    "dietHabits",
    "exerciseTypes",
    "clinicTypes",
    "aiWrittenFields",
]);

export type SyncProfileNamespace = "profile" | "profile_ui";
export type SyncMetaKey = "clinic_status" | "setup";

export type SyncPushOperation =
    | {
          op_id: string;
          kind: "profile_field";
          namespace: SyncProfileNamespace;
          field_key: string;
          value: unknown;
          base_seq: number;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: "glucose_upsert";
          record_id: string;
          payload: Record<string, unknown>;
          measured_at: number;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: "glucose_delete";
          record_id: string;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: "hba1c_upsert";
          record_id: string;
          payload: Record<string, unknown>;
          recorded_at: number;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: "hba1c_delete";
          record_id: string;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: "chat_append";
          message_id: string;
          payload: Record<string, unknown>;
          created_at: number;
      }
    | {
          op_id: string;
          kind: "chat_clear";
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: "meta_set";
          meta_key: SyncMetaKey;
          value: unknown;
          client_updated_at: number;
      };

export interface SyncAppliedResult {
    op_id: string;
    server_seq: number;
    status: "applied" | "converged" | "merged" | "discarded" | "ignored";
    merged_value?: unknown;
}

export interface SyncFieldConflict {
    op_id: string;
    namespace: SyncProfileNamespace;
    field_key: string;
    local_value: unknown;
    remote_value: unknown;
    remote_seq: number;
    remote_updated_at: number;
    remote_device_id: string;
    remote_device_name: string;
}

export function clampClientTimestamp(clientTs: number, serverNow: number): number {
    if (!Number.isFinite(clientTs) || clientTs <= 0) return serverNow;
    const maxAllowed = serverNow + SYNC_FUTURE_CLOCK_SKEW_MS;
    return Math.min(Math.floor(clientTs), maxAllowed);
}

/** 鍵序無關的深度相等比較（用於標量/結構化欄位並發同值靜默收斂）。 */
export function normalizedDeepEqual(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (a == null || b == null || typeof a !== "object" || typeof b !== "object") {
        return false;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) {
            if (!normalizedDeepEqual(a[i], b[i])) return false;
        }
        return true;
    }
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
    const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
        if (!Object.prototype.hasOwnProperty.call(objB, k)) return false;
        if (!normalizedDeepEqual(objA[k], objB[k])) return false;
    }
    return true;
}

/** 集合欄位並發去重並集（保持先遠端後本地的穩定順序）。 */
export function unionCollectionValues(remoteVal: unknown, localVal: unknown): unknown[] {
    const remoteArr = Array.isArray(remoteVal) ? remoteVal : [];
    const localArr = Array.isArray(localVal) ? localVal : [];
    const result: unknown[] = [...remoteArr];
    for (const item of localArr) {
        if (!result.some((existing) => normalizedDeepEqual(existing, item))) {
            result.push(item);
        }
    }
    return result;
}

/**
 * 合併 conditionDetails（按病症子鍵如 DM / HT / OT 獨立合併）。
 * 若同一子鍵在兩端被改為不同值則返回 conflict，否則返回合併結果。
 */
export function mergeConditionDetails(
    remoteVal: unknown,
    localVal: unknown
): { ok: true; merged: Record<string, unknown> } | { ok: false } {
    if (
        !remoteVal ||
        typeof remoteVal !== "object" ||
        Array.isArray(remoteVal) ||
        !localVal ||
        typeof localVal !== "object" ||
        Array.isArray(localVal)
    ) {
        return { ok: false };
    }
    const rObj = remoteVal as Record<string, unknown>;
    const lObj = localVal as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...rObj };
    for (const [subKey, lSubVal] of Object.entries(lObj)) {
        if (!Object.prototype.hasOwnProperty.call(rObj, subKey) || rObj[subKey] == null) {
            merged[subKey] = lSubVal;
        } else if (!normalizedDeepEqual(rObj[subKey], lSubVal)) {
            return { ok: false };
        }
    }
    return { ok: true, merged };
}

/** 服務端二次剝離對話圖片 base64 與 previewUrl，防止敏感大體積數據入庫。 */
export function sanitizeChatPayload(payload: Record<string, unknown>): Record<string, unknown> {
    const img = payload.imageAttachment;
    if (img && typeof img === "object" && !Array.isArray(img)) {
        const imgObj = img as Record<string, unknown>;
        return {
            ...payload,
            imageAttachment: {
                mimeType: typeof imgObj.mimeType === "string" ? imgObj.mimeType : "",
                base64: "",
                previewUrl: "",
                name: typeof imgObj.name === "string" ? imgObj.name : undefined,
            },
        };
    }
    return payload;
}

const SETUP_STATUS_RANK: Record<string, number> = {
    active: 1,
    later: 2,
    complete: 3,
};

/** dia_setup 單調收斂（complete > later > active；同態取較大 step）。 */
export function mergeSetupState(
    remoteVal: unknown,
    localVal: unknown
): { step: number; status: "active" | "later" | "complete" } | null {
    const parse = (v: unknown): { step: number; status: "active" | "later" | "complete" } | null => {
        if (!v || typeof v !== "object" || Array.isArray(v)) return null;
        const obj = v as Record<string, unknown>;
        const status = obj.status;
        if (status !== "active" && status !== "later" && status !== "complete") return null;
        const step = Math.min(4, Math.max(0, Math.floor(Number(obj.step) || 0)));
        return { step, status };
    };
    const r = parse(remoteVal);
    const l = parse(localVal);
    if (!r) return l;
    if (!l) return r;
    const rankR = SETUP_STATUS_RANK[r.status] ?? 0;
    const rankL = SETUP_STATUS_RANK[l.status] ?? 0;
    if (rankL > rankR) return l;
    if (rankR > rankL) return r;
    return { status: r.status, step: Math.max(r.step, l.step) };
}

/**
 * R-02：藥物清單（medicationDetails）智能語義合併。
 * - 不同藥物自動去重並集，絕不互相覆蓋丟失藥物；
 * - 同一藥物（按 id 或歸一化名稱匹配）字段互補；
 * - 僅當同一藥物的劑量/用法/頻次在兩台設備被並發修改為不同非空值時，標記為溫和待確認衝突。
 */
export function mergeMedicationDetails(
    remoteVal: unknown,
    localVal: unknown
): { ok: true; merged: unknown[] } | { ok: false; conflictMedNames: string[] } {
    const remoteArr = Array.isArray(remoteVal) ? remoteVal : [];
    const localArr = Array.isArray(localVal) ? localVal : [];

    const keyOf = (item: unknown): string | null => {
        if (!item || typeof item !== "object") return null;
        const rec = item as Record<string, unknown>;
        if (typeof rec.id === "string" && rec.id.trim()) return "id:" + rec.id.trim();
        if (typeof rec.name === "string" && rec.name.trim()) return "name:" + rec.name.trim().toLowerCase();
        return null;
    };

    const merged: unknown[] = [];
    const byKey = new Map<string, number>();

    for (const item of remoteArr) {
        const k = keyOf(item);
        if (k) byKey.set(k, merged.length);
        merged.push(item);
    }

    const conflictMedNames: string[] = [];
    const DOSAGE_KEYS = ["dosage", "dose", "frequency", "usage", "timing", "amount"];

    for (const item of localArr) {
        const k = keyOf(item);
        if (!k || !byKey.has(k)) {
            if (!merged.some((e) => normalizedDeepEqual(e, item))) {
                if (k) byKey.set(k, merged.length);
                merged.push(item);
            }
            continue;
        }
        const idx = byKey.get(k)!;
        const remoteItem = merged[idx] as Record<string, unknown>;
        const localItem = item as Record<string, unknown>;
        if (normalizedDeepEqual(remoteItem, localItem)) continue;

        let hasDosageConflict = false;
        for (const dk of DOSAGE_KEYS) {
            const rv = typeof remoteItem[dk] === "string" ? (remoteItem[dk] as string).trim() : remoteItem[dk];
            const lv = typeof localItem[dk] === "string" ? (localItem[dk] as string).trim() : localItem[dk];
            if (rv && lv && !normalizedDeepEqual(rv, lv)) {
                hasDosageConflict = true;
                break;
            }
        }
        if (hasDosageConflict) {
            const medName =
                (typeof localItem.name === "string" && localItem.name.trim()) ||
                (typeof remoteItem.name === "string" && remoteItem.name.trim()) ||
                "藥物";
            conflictMedNames.push(medName);
        } else {
            // 非劑量衝突：字段互補合併
            const nextObj: Record<string, unknown> = { ...remoteItem };
            for (const [fk, fv] of Object.entries(localItem)) {
                if (fv !== undefined && fv !== null && fv !== "") {
                    nextObj[fk] = fv;
                }
            }
            merged[idx] = nextObj;
        }
    }

    if (conflictMedNames.length > 0) {
        return { ok: false, conflictMedNames };
    }
    return { ok: true, merged };
}
