/**
 * Unified pure-local repository layer (Phase 2: zero network sync).
 *
 * Centralizes all business persistence, field-level dirty tracking (ty_local_delta),
 * UUIDv4 generation for new records, legacy chat createdAt backfilling, explicit
 * clinicStatus='scheduled' persistence, and protected local account reset that
 * preserves device-only preferences, dia_epoch, and ty_device_id.
 */
import type { ChatMessage, GlucoseRecord, HbA1cRecord, UserProfile } from '../utils/types';
import { STORAGE_KEYS } from './storageKeys';
import { removeKey, writeJson } from './storage';
import { DATA_EPOCH } from './dataEpoch';
import { loadProfileFromStorage, persistProfile } from './profile';
import { loadGlucoseRecords, persistGlucoseRecords, sortGlucoseRecords } from './glucose';
import { loadHbA1cRecords, persistHbA1cRecords, sortHbA1cRecords } from './hba1c';
import { clearChatMessages, loadChatMessages, persistChatMessages } from './chatMessages';
import {
    loadClinicStatus,
    loadProfileUi,
    loadSetupState,
    persistProfileUi,
    persistSetupState,
    type ClinicStatus,
    type ProfileUi,
    type SetupState,
} from './uiState';
import {
    ACCOUNT_SCOPED_STORAGE_KEYS,
    clearSyncTrackingKeys,
    ensureDeviceId,
    generateUuidV4,
    loadLocalDelta,
    loadSyncMeta,
    saveLocalDelta,
    saveSyncMeta,
    type WriteSource,
} from './syncStorage';

/** Derived profile fields that are recomputed locally and never tracked as independent sync fields. */
const DERIVED_PROFILE_FIELDS = new Set<string>(['bmi']);

/** Legacy numeric timestamp id pattern (e.g. Date.now().toString()). */
const NUMERIC_TIMESTAMP_ID_RE = /^\d{10,15}$/;

function stableEqual(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) {
            if (!stableEqual(a[i], b[i])) return false;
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
        if (!stableEqual(objA[k], objB[k])) return false;
    }
    return true;
}

function diffChangedKeys(prev: Record<string, unknown>, next: Record<string, unknown>, exclude?: Set<string>): string[] {
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    const changed: string[] = [];
    for (const key of keys) {
        if (exclude?.has(key)) continue;
        if (!stableEqual(prev[key], next[key])) {
            changed.push(key);
        }
    }
    return changed;
}

function inferLegacyMessageCreatedAt(msg: ChatMessage): number | undefined {
    if (typeof msg.createdAt === 'number' && Number.isFinite(msg.createdAt)) {
        return msg.createdAt;
    }
    if (msg.isWelcome) return undefined;
    if (typeof msg.id === 'string' && NUMERIC_TIMESTAMP_ID_RE.test(msg.id)) {
        const parsed = Number(msg.id);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return undefined;
}

export const localStore = {
    /** Called right after applyDataEpoch() on app boot. Ensures ty_device_id exists and records DATA_EPOCH. */
    onDataEpochApplied(wiped: boolean): void {
        ensureDeviceId();
        const meta = loadSyncMeta();
        if (wiped || meta.last_data_epoch !== DATA_EPOCH) {
            const nextMeta = {
                ...meta,
                last_data_epoch: DATA_EPOCH,
                // If an active logged-in session existed when DATA_EPOCH wiped dia_*,
                // Phase 3 SyncEngine will pull(cursor=0) instead of treating wipe as deletes.
                ...(wiped && meta.active_user_id ? { last_pulled_seq: 0 } : {}),
            };
            saveSyncMeta(nextMeta);
        }
    },

    getDeviceId(): string {
        return ensureDeviceId();
    },

    createRecordId(): string {
        return generateUuidV4();
    },

    // ---- Profile (dia_profile) ----

    loadProfile(): UserProfile {
        return loadProfileFromStorage();
    },

    /**
     * Persist profile only when actual fields changed, and record changed non-derived
     * fields in ty_local_delta (skipping derived field 'bmi').
     */
    saveProfileDiff(prev: UserProfile, next: UserProfile, source: WriteSource = 'local'): UserProfile {
        if (prev === next) return next;
        const allChanged = diffChangedKeys(
            prev as unknown as Record<string, unknown>,
            next as unknown as Record<string, unknown>
        );
        if (allChanged.length === 0) return next;

        persistProfile(next);

        if (source === 'local') {
            const trackable = allChanged.filter((k) => !DERIVED_PROFILE_FIELDS.has(k));
            if (trackable.length > 0) {
                const now = Date.now();
                const meta = loadSyncMeta();
                const delta = loadLocalDelta();
                for (const key of trackable) {
                    const existing = delta.profile_fields[key];
                    delta.profile_fields[key] = {
                        updated_at: now,
                        base_seq: existing ? existing.base_seq : (meta.field_base_seqs[`profile:${key}`] ?? 0),
                    };
                }
                saveLocalDelta(delta);
            }
        }
        return next;
    },

    patchProfileFields(patch: Partial<UserProfile>, current?: UserProfile, source: WriteSource = 'local'): UserProfile {
        const base = current ?? loadProfileFromStorage();
        const next: UserProfile = { ...base, ...patch };
        return this.saveProfileDiff(base, next, source);
    },

    // ---- Profile UI (dia_profile_ui) ----

    loadProfileUi(): ProfileUi {
        return loadProfileUi();
    },

    patchProfileUiFields(patch: Partial<ProfileUi>, current?: ProfileUi, source: WriteSource = 'local'): ProfileUi {
        const base = current ?? loadProfileUi();
        const merged: ProfileUi = { ...base, ...patch };
        const changed = diffChangedKeys(
            base as unknown as Record<string, unknown>,
            merged as unknown as Record<string, unknown>
        );
        if (changed.length === 0) return merged;

        persistProfileUi(merged);

        if (source === 'local') {
            const now = Date.now();
            const meta = loadSyncMeta();
            const delta = loadLocalDelta();
            for (const key of changed) {
                const existing = delta.profile_ui_fields[key];
                delta.profile_ui_fields[key] = {
                    updated_at: now,
                    base_seq: existing ? existing.base_seq : (meta.field_base_seqs[`profile_ui:${key}`] ?? 0),
                };
            }
            saveLocalDelta(delta);
        }
        return merged;
    },

    // ---- Glucose Records (dia_glucose) ----

    loadGlucoseRecords(): GlucoseRecord[] {
        return loadGlucoseRecords();
    },

    reconcileGlucoseRecords(prev: GlucoseRecord[], next: GlucoseRecord[], source: WriteSource = 'local'): void {
        if (prev === next) return;
        persistGlucoseRecords(next);
        if (source !== 'local') return;

        const prevMap = new Map(prev.map((r) => [r.id, r]));
        const nextMap = new Map(next.map((r) => [r.id, r]));
        const now = Date.now();
        const delta = loadLocalDelta();
        let dirty = false;

        for (const [id, rec] of nextMap) {
            const old = prevMap.get(id);
            if (!old) {
                delta.created_records.glucose[id] = now;
                delete delta.updated_records.glucose[id];
                dirty = true;
            } else if (!stableEqual(old, rec)) {
                if (delta.created_records.glucose[id] === undefined) {
                    delta.updated_records.glucose[id] = now;
                } else {
                    delta.created_records.glucose[id] = now;
                }
                dirty = true;
            }
        }

        for (const id of prevMap.keys()) {
            if (!nextMap.has(id)) {
                if (delta.created_records.glucose[id] !== undefined) {
                    // Created & deleted while logged out: remove from created_records so it never resurrects.
                    delete delta.created_records.glucose[id];
                    delete delta.updated_records.glucose[id];
                } else {
                    // D-18: logged-out delete of an existing record is local-only, never queued as cloud tombstone.
                    delete delta.updated_records.glucose[id];
                    delta.has_local_only_deletes = true;
                }
                dirty = true;
            }
        }

        if (dirty) saveLocalDelta(delta);
    },

    upsertGlucose(record: GlucoseRecord, source: WriteSource = 'local'): GlucoseRecord[] {
        const prev = loadGlucoseRecords();
        const exists = prev.some((r) => r.id === record.id);
        const next = sortGlucoseRecords(
            exists ? prev.map((r) => (r.id === record.id ? record : r)) : [record, ...prev]
        );
        this.reconcileGlucoseRecords(prev, next, source);
        return next;
    },

    deleteGlucose(id: string, source: WriteSource = 'local'): GlucoseRecord[] {
        const prev = loadGlucoseRecords();
        const next = prev.filter((r) => r.id !== id);
        this.reconcileGlucoseRecords(prev, next, source);
        return next;
    },

    // ---- HbA1c Records (dia_hba1c) ----

    loadHbA1cRecords(): HbA1cRecord[] {
        return loadHbA1cRecords();
    },

    reconcileHbA1cRecords(prev: HbA1cRecord[], next: HbA1cRecord[], source: WriteSource = 'local'): void {
        if (prev === next) return;
        persistHbA1cRecords(next);
        if (source !== 'local') return;

        const prevMap = new Map(prev.map((r) => [r.id, r]));
        const nextMap = new Map(next.map((r) => [r.id, r]));
        const now = Date.now();
        const delta = loadLocalDelta();
        let dirty = false;

        for (const [id, rec] of nextMap) {
            const old = prevMap.get(id);
            if (!old) {
                delta.created_records.hba1c[id] = now;
                delete delta.updated_records.hba1c[id];
                dirty = true;
            } else if (!stableEqual(old, rec)) {
                if (delta.created_records.hba1c[id] === undefined) {
                    delta.updated_records.hba1c[id] = now;
                } else {
                    delta.created_records.hba1c[id] = now;
                }
                dirty = true;
            }
        }

        for (const id of prevMap.keys()) {
            if (!nextMap.has(id)) {
                if (delta.created_records.hba1c[id] !== undefined) {
                    delete delta.created_records.hba1c[id];
                    delete delta.updated_records.hba1c[id];
                } else {
                    delete delta.updated_records.hba1c[id];
                    delta.has_local_only_deletes = true;
                }
                dirty = true;
            }
        }

        if (dirty) saveLocalDelta(delta);
    },

    upsertHbA1c(record: HbA1cRecord, source: WriteSource = 'local'): HbA1cRecord[] {
        const prev = loadHbA1cRecords();
        const exists = prev.some((r) => r.id === record.id);
        const next = sortHbA1cRecords(
            exists ? prev.map((r) => (r.id === record.id ? record : r)) : [record, ...prev]
        );
        this.reconcileHbA1cRecords(prev, next, source);
        return next;
    },

    deleteHbA1c(id: string, source: WriteSource = 'local'): HbA1cRecord[] {
        const prev = loadHbA1cRecords();
        const next = prev.filter((r) => r.id !== id);
        this.reconcileHbA1cRecords(prev, next, source);
        return next;
    },

    // ---- Chat Messages (dia_chat_messages) ----

    loadChatMessages(fallback: ChatMessage[]): ChatMessage[] {
        const loaded = loadChatMessages<ChatMessage>(fallback);
        return loaded.map((msg) => {
            if (msg.createdAt !== undefined || msg.isWelcome) return msg;
            const inferred = inferLegacyMessageCreatedAt(msg);
            return inferred !== undefined ? { ...msg, createdAt: inferred } : msg;
        });
    },

    appendChatMessages(allMessages: ChatMessage[], added: ChatMessage[], source: WriteSource = 'local'): void {
        persistChatMessages(allMessages);
        if (source !== 'local') return;

        const syncable = added.filter((m) => !m.isWelcome && !m.isError);
        if (syncable.length === 0) return;

        const now = Date.now();
        const delta = loadLocalDelta();
        for (const msg of syncable) {
            delta.created_records.chat[msg.id] = msg.createdAt ?? now;
        }
        saveLocalDelta(delta);
    },

    clearChat(source: WriteSource = 'local'): void {
        clearChatMessages();
        if (source !== 'local') return;

        const delta = loadLocalDelta();
        delta.created_records.chat = {};
        delta.has_local_only_deletes = true;
        saveLocalDelta(delta);
    },

    // ---- Account Meta (dia_clinic_status, dia_setup) ----

    loadClinicStatus(nextClinicDate: string): ClinicStatus | undefined {
        return loadClinicStatus(nextClinicDate);
    },

    /**
     * Explicitly persist clinic status including 'scheduled' when nextClinicDate is non-empty,
     * so future cloud sync never loses a transition back to 'scheduled'.
     */
    setClinicStatus(nextClinicDate: string, status: ClinicStatus, source: WriteSource = 'local'): void {
        if (!nextClinicDate) {
            removeKey(STORAGE_KEYS.clinicStatus);
        } else {
            writeJson(STORAGE_KEYS.clinicStatus, { date: nextClinicDate, status });
        }
        if (source === 'local') {
            const delta = loadLocalDelta();
            delta.meta_keys.clinic_status = { updated_at: Date.now() };
            saveLocalDelta(delta);
        }
    },

    loadSetupState(): SetupState | null {
        return loadSetupState();
    },

    setSetupState(state: SetupState, source: WriteSource = 'local'): void {
        persistSetupState(state);
        if (source === 'local') {
            const delta = loadLocalDelta();
            delta.meta_keys.setup = { updated_at: Date.now() };
            saveLocalDelta(delta);
        }
    },

    // ---- Protected Local Account Reset (replaces MeView clearAllStorage) ----

    /**
     * Remove only account-scoped dia_* keys and sync tracking metadata.
     * Strictly preserves protected device keys: dia_large_font, dia_font_v2,
     * dia_mic_position, dia_epoch, and ty_device_id.
     */
    clearLocalAccountData(): void {
        for (const key of ACCOUNT_SCOPED_STORAGE_KEYS) {
            try {
                removeKey(key);
            } catch {
                // Keep going so all account keys are cleared.
            }
        }
        clearSyncTrackingKeys();
        // Keep last_data_epoch aligned so reload does not confuse this reset with an epoch wipe.
        const meta = loadSyncMeta();
        meta.last_data_epoch = DATA_EPOCH;
        saveSyncMeta(meta);
    },
};
