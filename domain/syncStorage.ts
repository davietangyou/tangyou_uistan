/**
 * Sync & device metadata storage (ty_* keys), strictly isolated from dia_* business keys.
 * All storage access flows through domain/storage.ts to preserve source hygiene.
 */
import { STORAGE_KEYS } from './storageKeys';
import { autoTriggeredStorageKey } from './reminders';
import { readJsonSafe, readString, removeKey, writeJson, writeString } from './storage';

export const SYNC_STORAGE_KEYS = {
    deviceId: 'ty_device_id',
    syncMeta: 'ty_sync_meta',
    syncOutbox: 'ty_sync_outbox',
    localDelta: 'ty_local_delta',
    backupNudgeDismissed: 'ty_backup_nudge_dismissed',
    privacyAgreedVersion: 'ty_privacy_agreed_version',
    remoteWipeNotice: 'ty_remote_wipe_notice',
} as const;

export type SyncStorageKey = typeof SYNC_STORAGE_KEYS[keyof typeof SYNC_STORAGE_KEYS];

/** Account-scoped dia_* keys cleared on local account reset / account switch / wipe (includes legacy unwired reminder keys). */
export const ACCOUNT_SCOPED_STORAGE_KEYS = [
    STORAGE_KEYS.profile,
    STORAGE_KEYS.profileUi,
    STORAGE_KEYS.glucose,
    STORAGE_KEYS.hba1c,
    STORAGE_KEYS.chatMessages,
    STORAGE_KEYS.clinicStatus,
    STORAGE_KEYS.setup,
    STORAGE_KEYS.reminders,
    STORAGE_KEYS.takenLogs,
] as const;

/** Dynamic prefix of legacy medication reminder daily auto-popup flags (see domain/reminders.ts). */
export const LEGACY_AUTO_TRIGGERED_PREFIX = autoTriggeredStorageKey('', '').slice(0, -1);

/** Device-only keys strictly protected from local reset, account switch, wipe, or sync. */
export const PROTECTED_DEVICE_KEYS = [
    STORAGE_KEYS.largeFont,
    STORAGE_KEYS.fontChoice,
    STORAGE_KEYS.micPosition,
    STORAGE_KEYS.dataEpoch,
    SYNC_STORAGE_KEYS.deviceId,
    SYNC_STORAGE_KEYS.backupNudgeDismissed,
    SYNC_STORAGE_KEYS.privacyAgreedVersion,
    SYNC_STORAGE_KEYS.remoteWipeNotice,
] as const;

export type WriteSource = 'local' | 'remote';

export type SyncStateKind =
    | 'ANON_CLEAN'
    | 'ANON_WITH_ORIGIN'
    | 'MERGING'
    | 'SYNCED'
    | 'PENDING_ACCOUNT_SWITCH'
    | 'SYNC_PAUSED_BY_FLAG';

export interface SyncMeta {
    origin_account_id: string | null;
    origin_account_deleted: boolean;
    active_user_id: string | null;
    last_pulled_seq: number;
    known_wipe_epoch: number;
    known_chat_clear_epoch: number;
    chat_cleared_at: number | null;
    field_base_seqs: Record<string, number>;
    migration_state: 'idle' | 'merging' | 'done';
    last_data_epoch: string | null;
}

export type SyncOutboxOp =
    | {
          op_id: string;
          kind: 'profile_field';
          namespace: 'profile' | 'profile_ui';
          field_key: string;
          value: unknown;
          base_seq: number;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: 'glucose_upsert';
          record_id: string;
          payload: Record<string, unknown>;
          measured_at: number;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: 'glucose_delete';
          record_id: string;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: 'hba1c_upsert';
          record_id: string;
          payload: Record<string, unknown>;
          recorded_at: number;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: 'hba1c_delete';
          record_id: string;
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: 'chat_append';
          message_id: string;
          payload: Record<string, unknown>;
          created_at: number;
      }
    | {
          op_id: string;
          kind: 'chat_clear';
          client_updated_at: number;
      }
    | {
          op_id: string;
          kind: 'meta_set';
          meta_key: 'clinic_status' | 'setup';
          value: unknown;
          client_updated_at: number;
      };

export interface LocalFieldDelta {
    updated_at: number;
    base_seq: number;
}

export interface LocalDelta {
    created_records: {
        glucose: Record<string, number>;
        hba1c: Record<string, number>;
        chat: Record<string, number>;
    };
    updated_records: {
        glucose: Record<string, number>;
        hba1c: Record<string, number>;
    };
    profile_fields: Record<string, LocalFieldDelta>;
    profile_ui_fields: Record<string, LocalFieldDelta>;
    meta_keys: Record<string, { updated_at: number }>;
    has_local_only_deletes: boolean;
}

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuidV4(value: string): boolean {
    return UUID_V4_RE.test(value);
}

/** Generate a RFC 4122 UUIDv4 string using Web Crypto when available. */
export function generateUuidV4(): string {
    const g = globalThis as typeof globalThis & { crypto?: Crypto };
    if (g.crypto?.randomUUID) {
        return g.crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    if (g.crypto?.getRandomValues) {
        g.crypto.getRandomValues(bytes);
    } else {
        for (let i = 0; i < 16; i++) {
            bytes[i] = Math.floor(Math.random() * 256);
        }
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function emptySyncMeta(): SyncMeta {
    return {
        origin_account_id: null,
        origin_account_deleted: false,
        active_user_id: null,
        last_pulled_seq: 0,
        known_wipe_epoch: 0,
        known_chat_clear_epoch: 0,
        chat_cleared_at: null,
        field_base_seqs: {},
        migration_state: 'idle',
        last_data_epoch: null,
    };
}

export function emptyLocalDelta(): LocalDelta {
    return {
        created_records: { glucose: {}, hba1c: {}, chat: {} },
        updated_records: { glucose: {}, hba1c: {} },
        profile_fields: {},
        profile_ui_fields: {},
        meta_keys: {},
        has_local_only_deletes: false,
    };
}

export function ensureDeviceId(): string {
    try {
        const existing = readString(SYNC_STORAGE_KEYS.deviceId);
        if (existing && isUuidV4(existing)) return existing;
        const fresh = generateUuidV4();
        writeString(SYNC_STORAGE_KEYS.deviceId, fresh);
        return fresh;
    } catch {
        return generateUuidV4();
    }
}

export function loadSyncMeta(): SyncMeta {
    const base = emptySyncMeta();
    try {
        const stored = readJsonSafe<Partial<SyncMeta> | null>(SYNC_STORAGE_KEYS.syncMeta, null);
        if (!stored || typeof stored !== 'object') return base;
        return {
            ...base,
            ...stored,
            field_base_seqs: stored.field_base_seqs && typeof stored.field_base_seqs === 'object'
                ? stored.field_base_seqs
                : {},
        };
    } catch {
        return base;
    }
}

export function saveSyncMeta(meta: SyncMeta): void {
    try {
        writeJson(SYNC_STORAGE_KEYS.syncMeta, meta);
    } catch {
        // Storage unavailable or quota exceeded; local business writes still proceed.
    }
}

export function loadSyncOutbox(): SyncOutboxOp[] {
    try {
        const stored = readJsonSafe<SyncOutboxOp[] | null>(SYNC_STORAGE_KEYS.syncOutbox, null);
        return Array.isArray(stored) ? stored : [];
    } catch {
        return [];
    }
}

export function saveSyncOutbox(ops: SyncOutboxOp[]): void {
    try {
        writeJson(SYNC_STORAGE_KEYS.syncOutbox, ops);
    } catch {
        // Storage unavailable or quota exceeded.
    }
}

export function loadLocalDelta(): LocalDelta {
    const base = emptyLocalDelta();
    try {
        const stored = readJsonSafe<Partial<LocalDelta> | null>(SYNC_STORAGE_KEYS.localDelta, null);
        if (!stored || typeof stored !== 'object') return base;
        return {
            created_records: {
                glucose: stored.created_records?.glucose ?? {},
                hba1c: stored.created_records?.hba1c ?? {},
                chat: stored.created_records?.chat ?? {},
            },
            updated_records: {
                glucose: stored.updated_records?.glucose ?? {},
                hba1c: stored.updated_records?.hba1c ?? {},
            },
            profile_fields: stored.profile_fields ?? {},
            profile_ui_fields: stored.profile_ui_fields ?? {},
            meta_keys: stored.meta_keys ?? {},
            has_local_only_deletes: Boolean(stored.has_local_only_deletes),
        };
    } catch {
        return base;
    }
}

export function saveLocalDelta(delta: LocalDelta): void {
    try {
        writeJson(SYNC_STORAGE_KEYS.localDelta, delta);
    } catch {
        // Storage unavailable or quota exceeded.
    }
}

export function clearSyncTrackingKeys(): void {
    try {
        removeKey(SYNC_STORAGE_KEYS.syncMeta);
        removeKey(SYNC_STORAGE_KEYS.syncOutbox);
        removeKey(SYNC_STORAGE_KEYS.localDelta);
    } catch {
        // Storage unavailable.
    }
}

export function isBackupNudgeDismissed(): boolean {
    return readString(SYNC_STORAGE_KEYS.backupNudgeDismissed) === '1';
}

export function dismissBackupNudge(): void {
    writeString(SYNC_STORAGE_KEYS.backupNudgeDismissed, '1');
}

export function getAgreedPrivacyVersion(): string | null {
    return readString(SYNC_STORAGE_KEYS.privacyAgreedVersion);
}

export function setAgreedPrivacyVersion(version: string): void {
    writeString(SYNC_STORAGE_KEYS.privacyAgreedVersion, version);
}

export function setRemoteWipeNotice(): void {
    writeString(SYNC_STORAGE_KEYS.remoteWipeNotice, '1');
}

export function consumeRemoteWipeNotice(): boolean {
    const flag = readString(SYNC_STORAGE_KEYS.remoteWipeNotice) === '1';
    if (flag) removeKey(SYNC_STORAGE_KEYS.remoteWipeNotice);
    return flag;
}
