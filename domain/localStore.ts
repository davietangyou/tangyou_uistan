/**
 * Unified local repository layer (Phase 2 pure-local + Phase 3 Outbox & remote-apply hooks).
 *
 * - When logged out (active_user_id === null): records changes into ty_local_delta
 *   (D-18: deletes are local-only and never queued as cloud tombstones).
 * - When logged in (active_user_id !== null): enqueues coalesced operations into
 *   ty_sync_outbox while strictly preserving the earliest base_seq per profile field.
 * - Remote pull writes pass source = 'remote' so they never bounce back into Outbox
 *   and notify mounted React hooks via subscribeRemoteApply().
 */
import type { ChatMessage, GlucoseRecord, HbA1cRecord, UserProfile } from '../utils/types';
import { STORAGE_KEYS } from './storageKeys';
import { listKeys, removeKey, writeJson } from './storage';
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
    LEGACY_AUTO_TRIGGERED_PREFIX,
    clearSyncTrackingKeys,
    ensureDeviceId,
    generateUuidV4,
    loadLocalDelta,
    loadSyncMeta,
    loadSyncOutbox,
    saveLocalDelta,
    saveSyncMeta,
    saveSyncOutbox,
    type SyncOutboxOp,
    type WriteSource,
} from './syncStorage';

/** Derived profile fields that are recomputed locally and never tracked as independent sync fields. */
const DERIVED_PROFILE_FIELDS = new Set<string>(['bmi']);

/** Legacy numeric timestamp id pattern (e.g. Date.now().toString()). */
const NUMERIC_TIMESTAMP_ID_RE = /^\d{10,15}$/;

export type RemoteApplyArea = 'profile' | 'profile_ui' | 'glucose' | 'hba1c' | 'chat' | 'meta';

const localChangeListeners = new Set<() => void>();
const remoteApplyListeners = new Set<(areas: RemoteApplyArea[]) => void>();

function notifyLocalChange(): void {
    for (const fn of localChangeListeners) {
        try {
            fn();
        } catch {
            // Isolate listener errors from local persistence.
        }
    }
}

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

/**
 * Coalesce a new operation into Outbox while strictly preserving the earliest base_seq
 * for repeated edits to the same profile field before push completes.
 */
function enqueueOutboxOps(incoming: SyncOutboxOp[]): void {
    if (incoming.length === 0) return;
    let outbox = loadSyncOutbox();

    for (const op of incoming) {
        if (op.kind === 'profile_field') {
            const idx = outbox.findIndex(
                (o) => o.kind === 'profile_field' && o.namespace === op.namespace && o.field_key === op.field_key
            );
            if (idx >= 0) {
                const prev = outbox[idx];
                const preservedBaseSeq = prev.kind === 'profile_field' ? prev.base_seq : op.base_seq;
                outbox[idx] = { ...op, base_seq: preservedBaseSeq };
            } else {
                outbox.push(op);
            }
        } else if (op.kind === 'glucose_upsert' || op.kind === 'glucose_delete') {
            outbox = outbox.filter(
                (o) => !((o.kind === 'glucose_upsert' || o.kind === 'glucose_delete') && o.record_id === op.record_id)
            );
            outbox.push(op);
        } else if (op.kind === 'hba1c_upsert' || op.kind === 'hba1c_delete') {
            outbox = outbox.filter(
                (o) => !((o.kind === 'hba1c_upsert' || o.kind === 'hba1c_delete') && o.record_id === op.record_id)
            );
            outbox.push(op);
        } else if (op.kind === 'chat_clear') {
            outbox = outbox.filter((o) => o.kind !== 'chat_append' && o.kind !== 'chat_clear');
            outbox.push(op);
        } else if (op.kind === 'chat_append') {
            if (!outbox.some((o) => o.kind === 'chat_append' && o.message_id === op.message_id)) {
                outbox.push(op);
            }
        } else if (op.kind === 'meta_set') {
            outbox = outbox.filter((o) => !(o.kind === 'meta_set' && o.meta_key === op.meta_key));
            outbox.push(op);
        }
    }

    saveSyncOutbox(outbox);
}

export const localStore = {
    subscribeLocalChange(fn: () => void): () => void {
        localChangeListeners.add(fn);
        return () => {
            localChangeListeners.delete(fn);
        };
    },

    subscribeRemoteApply(fn: (areas: RemoteApplyArea[]) => void): () => void {
        remoteApplyListeners.add(fn);
        return () => {
            remoteApplyListeners.delete(fn);
        };
    },

    emitRemoteApply(areas: RemoteApplyArea[]): void {
        if (areas.length === 0) return;
        for (const fn of remoteApplyListeners) {
            try {
                fn(areas);
            } catch {
                // Isolate listener errors.
            }
        }
    },

    /** Called right after applyDataEpoch() on app boot. Ensures ty_device_id exists and records DATA_EPOCH. */
    onDataEpochApplied(wiped: boolean): void {
        ensureDeviceId();
        const meta = loadSyncMeta();
        if (wiped || meta.last_data_epoch !== DATA_EPOCH) {
            const nextMeta = {
                ...meta,
                last_data_epoch: DATA_EPOCH,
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
     * Persist profile only when actual fields changed, and track non-derived changed fields
     * (skipping derived field 'bmi') into Outbox (when logged in) or ty_local_delta (when logged out).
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
                const nextObj = next as unknown as Record<string, unknown>;
                if (meta.active_user_id) {
                    const ops: SyncOutboxOp[] = trackable.map((key) => ({
                        op_id: generateUuidV4(),
                        kind: 'profile_field',
                        namespace: 'profile',
                        field_key: key,
                        value: nextObj[key] ?? null,
                        base_seq: meta.field_base_seqs[`profile:${key}`] ?? 0,
                        client_updated_at: now,
                    }));
                    enqueueOutboxOps(ops);
                } else {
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
                notifyLocalChange();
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
            const mergedObj = merged as unknown as Record<string, unknown>;
            if (meta.active_user_id) {
                const ops: SyncOutboxOp[] = changed.map((key) => ({
                    op_id: generateUuidV4(),
                    kind: 'profile_field',
                    namespace: 'profile_ui',
                    field_key: key,
                    value: mergedObj[key] ?? null,
                    base_seq: meta.field_base_seqs[`profile_ui:${key}`] ?? 0,
                    client_updated_at: now,
                }));
                enqueueOutboxOps(ops);
            } else {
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
            notifyLocalChange();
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
        const meta = loadSyncMeta();

        if (meta.active_user_id) {
            const ops: SyncOutboxOp[] = [];
            for (const [id, rec] of nextMap) {
                const old = prevMap.get(id);
                if (!old || !stableEqual(old, rec)) {
                    ops.push({
                        op_id: generateUuidV4(),
                        kind: 'glucose_upsert',
                        record_id: id,
                        payload: rec as unknown as Record<string, unknown>,
                        measured_at: Number(rec.timestamp) || now,
                        client_updated_at: now,
                    });
                }
            }
            for (const id of prevMap.keys()) {
                if (!nextMap.has(id)) {
                    ops.push({
                        op_id: generateUuidV4(),
                        kind: 'glucose_delete',
                        record_id: id,
                        client_updated_at: now,
                    });
                }
            }
            if (ops.length > 0) {
                enqueueOutboxOps(ops);
                notifyLocalChange();
            }
            return;
        }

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
                    delete delta.created_records.glucose[id];
                    delete delta.updated_records.glucose[id];
                } else {
                    delete delta.updated_records.glucose[id];
                    delta.has_local_only_deletes = true;
                }
                dirty = true;
            }
        }
        if (dirty) {
            saveLocalDelta(delta);
            notifyLocalChange();
        }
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
        const meta = loadSyncMeta();

        if (meta.active_user_id) {
            const ops: SyncOutboxOp[] = [];
            for (const [id, rec] of nextMap) {
                const old = prevMap.get(id);
                if (!old || !stableEqual(old, rec)) {
                    ops.push({
                        op_id: generateUuidV4(),
                        kind: 'hba1c_upsert',
                        record_id: id,
                        payload: rec as unknown as Record<string, unknown>,
                        recorded_at: Number(rec.timestamp) || now,
                        client_updated_at: now,
                    });
                }
            }
            for (const id of prevMap.keys()) {
                if (!nextMap.has(id)) {
                    ops.push({
                        op_id: generateUuidV4(),
                        kind: 'hba1c_delete',
                        record_id: id,
                        client_updated_at: now,
                    });
                }
            }
            if (ops.length > 0) {
                enqueueOutboxOps(ops);
                notifyLocalChange();
            }
            return;
        }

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
        if (dirty) {
            saveLocalDelta(delta);
            notifyLocalChange();
        }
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
        const meta = loadSyncMeta();
        if (meta.active_user_id) {
            const ops: SyncOutboxOp[] = syncable.map((msg) => {
                const sanitized: ChatMessage = msg.imageAttachment
                    ? {
                          ...msg,
                          imageAttachment: {
                              mimeType: msg.imageAttachment.mimeType,
                              base64: '',
                              previewUrl: '',
                              name: msg.imageAttachment.name,
                          },
                      }
                    : msg;
                return {
                    op_id: generateUuidV4(),
                    kind: 'chat_append',
                    message_id: msg.id,
                    payload: sanitized as unknown as Record<string, unknown>,
                    created_at: msg.createdAt ?? now,
                };
            });
            enqueueOutboxOps(ops);
        } else {
            const delta = loadLocalDelta();
            for (const msg of syncable) {
                delta.created_records.chat[msg.id] = msg.createdAt ?? now;
            }
            saveLocalDelta(delta);
        }
        notifyLocalChange();
    },

    clearChat(source: WriteSource = 'local'): void {
        clearChatMessages();
        if (source !== 'local') return;

        const now = Date.now();
        const meta = loadSyncMeta();
        if (meta.active_user_id) {
            enqueueOutboxOps([
                {
                    op_id: generateUuidV4(),
                    kind: 'chat_clear',
                    client_updated_at: now,
                },
            ]);
        } else {
            const delta = loadLocalDelta();
            delta.created_records.chat = {};
            delta.has_local_only_deletes = true;
            saveLocalDelta(delta);
        }
        notifyLocalChange();
    },

    // ---- Account Meta (dia_clinic_status, dia_setup) ----

    loadClinicStatus(nextClinicDate: string): ClinicStatus | undefined {
        return loadClinicStatus(nextClinicDate);
    },

    setClinicStatus(nextClinicDate: string, status: ClinicStatus, source: WriteSource = 'local'): void {
        if (!nextClinicDate) {
            removeKey(STORAGE_KEYS.clinicStatus);
        } else {
            writeJson(STORAGE_KEYS.clinicStatus, { date: nextClinicDate, status });
        }
        if (source === 'local') {
            const now = Date.now();
            const meta = loadSyncMeta();
            if (meta.active_user_id) {
                enqueueOutboxOps([
                    {
                        op_id: generateUuidV4(),
                        kind: 'meta_set',
                        meta_key: 'clinic_status',
                        value: nextClinicDate ? { date: nextClinicDate, status } : null,
                        client_updated_at: now,
                    },
                ]);
            } else {
                const delta = loadLocalDelta();
                delta.meta_keys.clinic_status = { updated_at: now };
                saveLocalDelta(delta);
            }
            notifyLocalChange();
        }
    },

    loadSetupState(): SetupState | null {
        return loadSetupState();
    },

    setSetupState(state: SetupState, source: WriteSource = 'local'): void {
        persistSetupState(state);
        if (source === 'local') {
            const now = Date.now();
            const meta = loadSyncMeta();
            if (meta.active_user_id) {
                enqueueOutboxOps([
                    {
                        op_id: generateUuidV4(),
                        kind: 'meta_set',
                        meta_key: 'setup',
                        value: { step: state.step, status: state.status },
                        client_updated_at: now,
                    },
                ]);
            } else {
                const delta = loadLocalDelta();
                delta.meta_keys.setup = { updated_at: now };
                saveLocalDelta(delta);
            }
            notifyLocalChange();
        }
    },

    // ---- Remote-write helpers for SyncEngine (never enqueue Outbox) ----

    replaceProfileRemote(next: UserProfile): void {
        persistProfile(next);
    },

    replaceProfileUiRemote(next: ProfileUi): void {
        persistProfileUi(next);
    },

    replaceGlucoseRecordsRemote(next: GlucoseRecord[]): void {
        persistGlucoseRecords(sortGlucoseRecords(next));
    },

    replaceHbA1cRecordsRemote(next: HbA1cRecord[]): void {
        persistHbA1cRecords(sortHbA1cRecords(next));
    },

    replaceChatMessagesRemote(next: ChatMessage[]): void {
        if (next.length === 0) {
            clearChatMessages();
        } else {
            persistChatMessages(next);
        }
    },

    // ---- Protected Local Account Reset (replaces MeView clearAllStorage) ----

    clearLocalAccountData(): void {
        for (const key of ACCOUNT_SCOPED_STORAGE_KEYS) {
            try {
                removeKey(key);
            } catch {
                // Keep going so all account keys are cleared.
            }
        }
        try {
            for (const key of listKeys()) {
                if (key.startsWith(LEGACY_AUTO_TRIGGERED_PREFIX)) {
                    try {
                        removeKey(key);
                    } catch {
                        // Keep going so all legacy reminder flags are cleared.
                    }
                }
            }
        } catch {
            // Storage unavailable.
        }
        clearSyncTrackingKeys();
        const meta = loadSyncMeta();
        meta.last_data_epoch = DATA_EPOCH;
        saveSyncMeta(meta);
    },
};
