import { ackDeviceRemoteWipe } from './authApi';
import { safeReload } from '../platform/navigation';
import { getDeviceInfo } from '../platform/runtime';
/**
 * 前端無頭同步引擎（第三期核心交付；零可見 UI 改動，為第四期衝突彈窗與登入介面預留完整狀態與回調接口）。
 *
 * 觸發時機：登入後、前台恢復（visibilitychange）、本地寫入後防抖（1.5s）、網絡恢復（online）、
 * 以及低頻前台輪詢（60s）。
 * 鐵律：
 * - 未登入（active_user_id === null）時完全不發任何網絡請求；
 * - 後端 SYNC_ENABLED 關閉（503 SYNC_DISABLED）時進入 SYNC_PAUSED_BY_FLAG，不登出、不丟 Outbox；
 * - 先 Pull 再 Push，Pull 回灌期間嚴格保護 Outbox 中待發欄位與原始 base_seq 不被遠端覆蓋；
 * - 失敗指數退避（2s -> 5s -> 15s -> 60s），遇 401 立刻停止重試並將未送達的新增/修改轉入 ty_local_delta（D-18）。
 */
import type { ChatMessage, GlucoseRecord, HbA1cRecord, UserProfile } from '../utils/types';
import {
    calculateBmi,
    emptyProfile,
    generateUuidV4,
    isUuidV4,
    loadLocalDelta,
    loadSyncMeta,
    loadSyncOutbox,
    localStore,
    saveLocalDelta,
    saveSyncMeta,
    saveSyncOutbox,
    setRemoteWipeNotice,
    type ClinicStatus,
    type ProfileUi,
    type RemoteApplyArea,
    type SetupState,
    type SyncMeta,
    type SyncOutboxOp,
    type SyncStateKind,
} from '../domain';
import { isFrontendSyncEnabled } from './syncFeatureFlag';
import {
    calibratedNow,
    fetchSyncPull,
    postSyncPush,
    registerDevice,
    SyncApiError,
    type SyncFieldConflict,
    type SyncPullResponse,
} from './syncApi';

const DEBOUNCE_PUSH_MS = 1500;
const FOREGROUND_POLL_MS = 60_000;
const PUSH_BATCH_SIZE = 100;
const BACKOFF_SCHEDULE_MS = [2000, 5000, 15000, 60000];
const DERIVED_PROFILE_FIELDS = new Set<string>(['bmi']);

export interface SyncEngineStatus {
    state: SyncStateKind;
    activeUserId: string | null;
    pendingCount: number;
    conflicts: SyncFieldConflict[];
    lastSyncAt: number | null;
    lastError: string | null;
    isSyncing: boolean;
}

type StatusListener = (status: SyncEngineStatus) => void;
type ConflictListener = (conflicts: SyncFieldConflict[]) => void;

function detectPlatformLabel(): { deviceName: string; platform: string } {
    const info = getDeviceInfo();
    if (info.isNative) {
        if (info.platform === 'ios-app') return { deviceName: 'iOS App', platform: 'ios-app' };
        if (info.platform === 'android-app') return { deviceName: 'Android App', platform: 'android-app' };
        return { deviceName: 'Mobile App', platform: info.platform };
    }
    if (typeof navigator === 'undefined') {
        return { deviceName: 'Web Browser', platform: 'web' };
    }
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return { deviceName: 'iOS Safari', platform: 'ios-web' };
    if (/Android/i.test(ua)) return { deviceName: 'Android Browser', platform: 'android-web' };
    if (/Macintosh|Mac OS X/i.test(ua)) return { deviceName: 'Mac Browser', platform: 'mac-web' };
    if (/Windows/i.test(ua)) return { deviceName: 'Windows Browser', platform: 'win-web' };
    return { deviceName: 'Web Browser', platform: 'web' };
}

function isNonEmptyProfileValue(value: unknown): boolean {
    if (value === undefined || value === null || value === '' || value === false) return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length > 0;
    return true;
}

function conflictKey(namespace: string, fieldKey: string): string {
    return `${namespace}:${fieldKey}`;
}

class SyncEngine {
    private started = false;
    private isSyncing = false;
    private queuedSync = false;
    private inFlightPromise: Promise<SyncEngineStatus> | null = null;
    private pausedByFlag = false;
    private retryAttempt = 0;
    private lastSyncAt: number | null = null;
    private lastError: string | null = null;
    private conflicts = new Map<string, SyncFieldConflict>();

    private debounceTimer: ReturnType<typeof setTimeout> | null = null;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;
    private pollTimer: ReturnType<typeof setInterval> | null = null;
    private unsubLocalChange: (() => void) | null = null;

    private statusListeners = new Set<StatusListener>();
    private conflictListeners = new Set<ConflictListener>();

    private readonly handleVisibilityChange = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
            if (loadSyncMeta().active_user_id && !this.pausedByFlag) {
                void this.syncNow();
            }
        }
    };

    private readonly handleOnline = () => {
        if (loadSyncMeta().active_user_id && !this.pausedByFlag) {
            this.retryAttempt = 0;
            void this.syncNow();
        }
    };

    start(): void {
        if (this.started || typeof window === 'undefined') return;
        if (!isFrontendSyncEnabled()) return;
        this.started = true;

        this.unsubLocalChange = localStore.subscribeLocalChange(() => {
            if (!loadSyncMeta().active_user_id || this.pausedByFlag) return;
            this.scheduleDebouncedSync();
        });

        document.addEventListener('visibilitychange', this.handleVisibilityChange);
        window.addEventListener('online', this.handleOnline);

        this.pollTimer = setInterval(() => {
            if (
                document.visibilityState === 'visible' &&
                navigator.onLine !== false &&
                loadSyncMeta().active_user_id &&
                !this.pausedByFlag
            ) {
                void this.syncNow();
            }
        }, FOREGROUND_POLL_MS);

        // 僅在已有活躍登入態時才啟動首次同步；未登入零請求
        if (loadSyncMeta().active_user_id) {
            void this.syncNow();
        }
        this.emitStatus();
    }

    stop(): void {
        if (!this.started) return;
        this.started = false;
        this.clearTimers();
        if (this.unsubLocalChange) {
            this.unsubLocalChange();
            this.unsubLocalChange = null;
        }
        if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this.handleVisibilityChange);
        }
        if (typeof window !== 'undefined') {
            window.removeEventListener('online', this.handleOnline);
        }
    }

    getStatus(): SyncEngineStatus {
        const meta = loadSyncMeta();
        let state: SyncStateKind = 'ANON_CLEAN';
        if (this.pausedByFlag) {
            state = 'SYNC_PAUSED_BY_FLAG';
        } else if (meta.active_user_id) {
            state = meta.migration_state === 'merging' ? 'MERGING' : 'SYNCED';
        } else if (meta.origin_account_id) {
            state = 'ANON_WITH_ORIGIN';
        }
        return {
            state,
            activeUserId: meta.active_user_id,
            pendingCount: loadSyncOutbox().length,
            conflicts: [...this.conflicts.values()],
            lastSyncAt: this.lastSyncAt,
            lastError: this.lastError,
            isSyncing: this.isSyncing,
        };
    }

    getConflicts(): SyncFieldConflict[] {
        return [...this.conflicts.values()];
    }

    subscribe(listener: StatusListener): () => void {
        this.statusListeners.add(listener);
        listener(this.getStatus());
        return () => {
            this.statusListeners.delete(listener);
        };
    }

    onConflict(listener: ConflictListener): () => void {
        this.conflictListeners.add(listener);
        if (this.conflicts.size > 0) {
            listener(this.getConflicts());
        }
        return () => {
            this.conflictListeners.delete(listener);
        };
    }

    /** 判斷本機是否存在任何賬戶域健康資料（供 D-16 跨賬號切換判斷使用）。 */
    hasLocalAccountData(): boolean {
        const profile = localStore.loadProfile();
        const hasProfile = Object.entries(profile).some(
            ([k, v]) => !DERIVED_PROFILE_FIELDS.has(k) && isNonEmptyProfileValue(v)
        );
        if (hasProfile) return true;
        const ui = localStore.loadProfileUi();
        if (Object.values(ui).some((v) => isNonEmptyProfileValue(v))) return true;
        if (localStore.loadGlucoseRecords().length > 0) return true;
        if (localStore.loadHbA1cRecords().length > 0) return true;
        if (localStore.loadChatMessages([]).length > 0) return true;
        if (localStore.loadClinicStatus(profile.nextClinicDate || '') !== undefined) return true;
        if (localStore.loadSetupState() !== null) return true;
        return false;
    }

    /** D-16：檢測登入的新賬戶與本機既有來源賬戶不同且本機留有資料時，需要彈出三分支選擇框。 */
    needsAccountSwitchPrompt(newUserId: string): boolean {
        const meta = loadSyncMeta();
        return (
            meta.origin_account_id !== null &&
            meta.origin_account_id !== newUserId &&
            this.hasLocalAccountData()
        );
    }

    /**
     * D-16：執行跨賬號切換選擇（merge = 合併本機資料到新賬戶；clear = 清空本機資料後拉取新賬戶）。
     */
    async completeAccountSwitch(
        newUserId: string,
        mode: 'merge' | 'clear',
        options?: { deviceName?: string; platform?: string }
    ): Promise<SyncEngineStatus> {
        this.clearTimers();
        this.conflicts.clear();
        this.emitConflicts();

        if (mode === 'clear') {
            localStore.clearLocalAccountData();
            localStore.emitRemoteApply(['profile', 'profile_ui', 'glucose', 'hba1c', 'chat', 'meta']);
        }

        saveSyncOutbox([]);
        saveLocalDelta({
            created_records: { glucose: {}, hba1c: {}, chat: {} },
            updated_records: { glucose: {}, hba1c: {} },
            profile_fields: {},
            profile_ui_fields: {},
            meta_keys: {},
            has_local_only_deletes: false,
        });
        saveSyncMeta({
            ...loadSyncMeta(),
            origin_account_id: null,
            origin_account_deleted: false,
            active_user_id: null,
            last_pulled_seq: 0,
            known_wipe_epoch: 0,
            known_chat_clear_epoch: 0,
            chat_cleared_at: null,
            field_base_seqs: {},
            migration_state: 'idle',
        });

        return this.onLoggedIn(newUserId, options);
    }

    /** D-06 / D-15：主動退出登入，完整保留本機資料與 origin_account_id，停止同步並將未送達寫入轉入 ty_local_delta。 */
    onLoggedOut(): SyncEngineStatus {
        this.clearTimers();
        this.pausedByFlag = false;
        this.retryAttempt = 0;
        this.lastError = null;
        this.conflicts.clear();
        this.emitConflicts();
        const meta = loadSyncMeta();
        const outbox = loadSyncOutbox();
        const delta = loadLocalDelta();
        for (const op of outbox) {
            if (op.kind === 'profile_field') {
                const target = op.namespace === 'profile' ? delta.profile_fields : delta.profile_ui_fields;
                if (!target[op.field_key]) {
                    target[op.field_key] = { updated_at: op.client_updated_at, base_seq: op.base_seq };
                } else {
                    target[op.field_key].updated_at = Math.max(target[op.field_key].updated_at, op.client_updated_at);
                }
            } else if (op.kind === 'glucose_upsert') {
                delta.updated_records.glucose[op.record_id] = op.client_updated_at;
            } else if (op.kind === 'hba1c_upsert') {
                delta.updated_records.hba1c[op.record_id] = op.client_updated_at;
            } else if (op.kind === 'chat_append') {
                delta.created_records.chat[op.message_id] = op.created_at;
            } else if (op.kind === 'meta_set') {
                delta.meta_keys[op.meta_key] = { updated_at: op.client_updated_at };
            }
        }
        saveLocalDelta(delta);
        saveSyncOutbox([]);
        saveSyncMeta({
            ...meta,
            active_user_id: null,
            migration_state: 'idle',
        });
        this.emitStatus();
        return this.getStatus();
    }

    /** D-07：雲端賬戶資料清空成功後，同步清空本機賬戶資料並更新 wipe_epoch 與游標（保持登入態）。 */
    onCloudDataWiped(newWipeEpoch: number, newLatestSeq: number): SyncEngineStatus {
        this.clearTimers();
        this.conflicts.clear();
        this.emitConflicts();
        const prevMeta = loadSyncMeta();
        localStore.clearLocalAccountData();
        saveSyncOutbox([]);
        saveSyncMeta({
            ...prevMeta,
            last_pulled_seq: newLatestSeq,
            known_wipe_epoch: newWipeEpoch,
            field_base_seqs: {},
        });
        localStore.emitRemoteApply(['profile', 'profile_ui', 'glucose', 'hba1c', 'chat', 'meta']);
        this.emitStatus();
        return this.getStatus();
    }

    /** D-17：雲端註銷賬戶成功後，完整保留本機資料，僅清除雲端同步元數據與隊列。 */
    onAccountDeleted(): SyncEngineStatus {
        this.clearTimers();
        this.pausedByFlag = false;
        this.retryAttempt = 0;
        this.lastError = null;
        this.conflicts.clear();
        this.emitConflicts();
        saveSyncOutbox([]);
        saveLocalDelta({
            created_records: { glucose: {}, hba1c: {}, chat: {} },
            updated_records: { glucose: {}, hba1c: {} },
            profile_fields: {},
            profile_ui_fields: {},
            meta_keys: {},
            has_local_only_deletes: false,
        });
        const meta = loadSyncMeta();
        saveSyncMeta({
            ...meta,
            origin_account_id: null,
            origin_account_deleted: true,
            active_user_id: null,
            last_pulled_seq: 0,
            known_wipe_epoch: 0,
            known_chat_clear_epoch: 0,
            chat_cleared_at: null,
            field_base_seqs: {},
            migration_state: 'idle',
        });
        this.emitStatus();
        return this.getStatus();
    }

    /**
     * 登入成功後呼叫：登記設備並按 D-11（首次自動合併）或 D-15/D-18（同號重登）完成初始化同步。
     * 注意：跨賬號 A -> B 的 D-16 三分支彈窗在第四期接入，本方法默認用於 ANON_CLEAN 或同號重登。
     */
    async onLoggedIn(
        userId: string,
        options?: { deviceName?: string; platform?: string; privacyConsentVersion?: string }
    ): Promise<SyncEngineStatus> {
        const deviceId = localStore.getDeviceId();
        const detected = detectPlatformLabel();
        this.pausedByFlag = false;
        this.retryAttempt = 0;

        await registerDevice({
            deviceId,
            deviceName: options?.deviceName || detected.deviceName,
            platform: options?.platform || detected.platform,
            privacyConsentVersion: options?.privacyConsentVersion,
        });

        const meta = loadSyncMeta();
        const isSameOriginReLogin = meta.origin_account_id !== null && meta.origin_account_id === userId;
        const isFirstCleanLogin = meta.origin_account_id === null;

        // 1. 冪等遷移老用戶舊格式 ID（非 UUIDv4 且未帶 <device_id>: 前綴）
        this.migrateLegacyRecordIds(deviceId);

        // 2. 進入 MERGING 過渡態，並將本地待合併資料先入隊 Outbox（使後續 pull(cursor=0) 嚴格保護本地變更）
        const nextMeta: SyncMeta = {
            ...meta,
            active_user_id: userId,
            migration_state: 'merging',
            // 首次登入或同號重登（含 D-18 本機刪除恢復）均強制從 cursor=0 拉取
            last_pulled_seq: 0,
        };
        saveSyncMeta(nextMeta);

        if (isFirstCleanLogin) {
            this.enqueueAllLocalDataForFirstMerge();
        } else if (isSameOriginReLogin) {
            this.enqueueLocalDeltaForReLogin();
        }

        this.emitStatus();
        await this.syncNow({ force: true });

        const latestMeta = loadSyncMeta();
        if (latestMeta.active_user_id === userId && !this.pausedByFlag) {
            saveSyncMeta({
                ...latestMeta,
                origin_account_id: userId,
                origin_account_deleted: false,
                migration_state: 'done',
            });
            // 清空已轉入 Outbox 的 ty_local_delta
            saveLocalDelta({
                created_records: { glucose: {}, hba1c: {}, chat: {} },
                updated_records: { glucose: {}, hba1c: {} },
                profile_fields: {},
                profile_ui_fields: {},
                meta_keys: {},
                has_local_only_deletes: false,
            });
        }
        this.emitStatus();
        return this.getStatus();
    }

    /**
     * 裁決單個 D-03 欄位衝突（供第四期衝突對比彈窗與黑盒驗證呼叫）。
     * - choice === 'remote': 丟棄本地待發操作，採用遠端值並更新 field_base_seqs = remote_seq。
     * - choice === 'local':  以新 op_id 與 base_seq = remote_seq 重推本地值，觸發立即同步。
     */
    async resolveConflict(
        namespace: 'profile' | 'profile_ui',
        fieldKey: string,
        choice: 'local' | 'remote'
    ): Promise<void> {
        const key = conflictKey(namespace, fieldKey);
        const conflict = this.conflicts.get(key);
        if (!conflict) return;

        const outbox = loadSyncOutbox();
        const meta = loadSyncMeta();

        if (choice === 'remote') {
            const remaining = outbox.filter(
                (o) => !(o.kind === 'profile_field' && o.namespace === namespace && o.field_key === fieldKey)
            );
            saveSyncOutbox(remaining);
            meta.field_base_seqs[key] = conflict.remote_seq;
            saveSyncMeta(meta);

            if (namespace === 'profile') {
                const current = localStore.loadProfile();
                const updated = this.applyProfileFieldValue(current, fieldKey, conflict.remote_value);
                localStore.replaceProfileRemote(updated);
                localStore.emitRemoteApply(['profile']);
            } else {
                const currentUi = localStore.loadProfileUi();
                const updatedUi: ProfileUi = { ...currentUi, [fieldKey]: conflict.remote_value };
                localStore.replaceProfileUiRemote(updatedUi);
                localStore.emitRemoteApply(['profile_ui']);
            }

            this.conflicts.delete(key);
            this.emitConflicts();
            this.emitStatus();
            return;
        }

        // choice === 'local': 更新待發操作的 base_seq = remote_seq 並生成新 op_id 後立即重推
        let updatedExisting = false;
        const nextOutbox: SyncOutboxOp[] = outbox.map((o) => {
            if (o.kind === 'profile_field' && o.namespace === namespace && o.field_key === fieldKey) {
                updatedExisting = true;
                return {
                    ...o,
                    op_id: generateUuidV4(),
                    base_seq: conflict.remote_seq,
                    client_updated_at: calibratedNow(),
                };
            }
            return o;
        });
        if (!updatedExisting) {
            nextOutbox.push({
                op_id: generateUuidV4(),
                kind: 'profile_field',
                namespace,
                field_key: fieldKey,
                value: conflict.local_value,
                base_seq: conflict.remote_seq,
                client_updated_at: calibratedNow(),
            });
        }
        saveSyncOutbox(nextOutbox);
        this.conflicts.delete(key);
        this.emitConflicts();
        this.emitStatus();
        await this.syncNow({ force: true });
    }

    /** 執行一輪完整的「先 Pull 再 Push」同步；並發呼叫自動合併串行化。 */
    async syncNow(options?: { force?: boolean }): Promise<SyncEngineStatus> {
        const meta = loadSyncMeta();
        if (!meta.active_user_id) {
            return this.getStatus();
        }
        if (this.pausedByFlag && !options?.force) {
            return this.getStatus();
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            return this.getStatus();
        }
        if (this.isSyncing && this.inFlightPromise) {
            this.queuedSync = true;
            await this.inFlightPromise;
            return this.getStatus();
        }

        const runLoop = async (): Promise<SyncEngineStatus> => {
            this.isSyncing = true;
            try {
                do {
                    this.queuedSync = false;
                    this.lastError = null;
                    this.emitStatus();

                    const deviceId = localStore.getDeviceId();
                    await this.pullAllPages(deviceId);

                    const needsRepull = await this.pushAllOutbox(deviceId);
                    if (needsRepull) {
                        await this.pullAllPages(deviceId);
                    }

                    this.pausedByFlag = false;
                    this.retryAttempt = 0;
                    this.lastSyncAt = Date.now();
                    this.lastError = null;
                } while (this.queuedSync && !this.pausedByFlag && Boolean(loadSyncMeta().active_user_id));
            } catch (err) {
                this.handleSyncError(err);
            } finally {
                this.isSyncing = false;
                this.queuedSync = false;
                this.inFlightPromise = null;
                this.emitStatus();
            }
            return this.getStatus();
        };

        this.inFlightPromise = runLoop();
        return this.inFlightPromise;
    }

    // ---- 內部實現 ----

    private clearTimers(): void {
        if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
        }
        if (this.retryTimer) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    private scheduleDebouncedSync(): void {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
            this.debounceTimer = null;
            void this.syncNow();
        }, DEBOUNCE_PUSH_MS);
    }

    private scheduleRetry(): void {
        if (this.retryTimer) clearTimeout(this.retryTimer);
        const idx = Math.min(this.retryAttempt, BACKOFF_SCHEDULE_MS.length - 1);
        const delay = BACKOFF_SCHEDULE_MS[idx];
        this.retryAttempt += 1;
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            if (loadSyncMeta().active_user_id && !this.pausedByFlag) {
                void this.syncNow();
            }
        }, delay);
    }

    private handleSyncError(err: unknown): void {
        if (err instanceof SyncApiError) {
            if (err.status === 503 && err.code === 'SYNC_DISABLED') {
                // 嚴格區分 503 與 401：不登出、不清空 Outbox 與 ty_sync_meta
                this.pausedByFlag = true;
                this.lastError = err.code;
                if (this.retryTimer) {
                    clearTimeout(this.retryTimer);
                    this.retryTimer = null;
                }
                return;
            }
            if (err.status === 403 && err.code === 'DEVICE_REMOTE_WIPE') {
                // I-06：本機已被其他設備標記遺失，立即清除本機賬戶域資料（保留字號/設備ID）並重載退回歡迎頁
                this.clearTimers();
                const devId = localStore.getDeviceId();
                localStore.clearLocalAccountData();
                setRemoteWipeNotice();
                this.lastError = err.code;
                void ackDeviceRemoteWipe(devId).finally(() => {
                    if (typeof window !== 'undefined') void safeReload();
                });
                return;
            }
            if (err.status === 401) {
                // 會話失效或遠端移除本設備：立刻停止重試，把未傳新增/修改安全轉入 ty_local_delta（D-12 / D-18）
                this.gracefulDegradeToLoggedOut();
                this.lastError = err.code;
                return;
            }
            this.lastError = err.code;
            if (err.status === 426) {
                // 協議版本不兼容，不再盲目重試
                return;
            }
            this.scheduleRetry();
            return;
        }
        this.lastError = err instanceof Error ? err.message : 'SYNC_ERROR';
        this.scheduleRetry();
    }

    /** 401 時平滑退回 ANON_WITH_ORIGIN：保留本機全部業務資料，將未上傳新增/修改轉回 ty_local_delta。 */
    private gracefulDegradeToLoggedOut(): void {
        if (this.retryTimer) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }
        const meta = loadSyncMeta();
        const outbox = loadSyncOutbox();
        const delta = loadLocalDelta();

        for (const op of outbox) {
            if (op.kind === 'profile_field') {
                if (op.namespace === 'profile') {
                    delta.profile_fields[op.field_key] = {
                        updated_at: op.client_updated_at,
                        base_seq: op.base_seq,
                    };
                } else {
                    delta.profile_ui_fields[op.field_key] = {
                        updated_at: op.client_updated_at,
                        base_seq: op.base_seq,
                    };
                }
            } else if (op.kind === 'glucose_upsert') {
                delta.updated_records.glucose[op.record_id] = op.client_updated_at;
            } else if (op.kind === 'hba1c_upsert') {
                delta.updated_records.hba1c[op.record_id] = op.client_updated_at;
            } else if (op.kind === 'chat_append') {
                delta.created_records.chat[op.message_id] = op.created_at;
            } else if (op.kind === 'meta_set') {
                delta.meta_keys[op.meta_key] = { updated_at: op.client_updated_at };
            } else if (op.kind === 'glucose_delete' || op.kind === 'hba1c_delete' || op.kind === 'chat_clear') {
                // D-18：未送達的刪除不推雲端，標記本機刪除待同號重登 pull(cursor=0) 恢復
                delta.has_local_only_deletes = true;
            }
        }

        saveLocalDelta(delta);
        saveSyncOutbox([]);
        saveSyncMeta({
            ...meta,
            origin_account_id: meta.origin_account_id ?? meta.active_user_id,
            active_user_id: null,
            migration_state: 'idle',
        });
        this.conflicts.clear();
        this.emitConflicts();
    }

    /** 冪等將老用戶非 UUIDv4 且未帶前綴的本地記錄 ID 轉為 <device_id>:<old_id>。 */
    private migrateLegacyRecordIds(deviceId: string): void {
        const prefix = `${deviceId}:`;
        const needsMigrate = (id: string) => Boolean(id) && !isUuidV4(id) && !id.startsWith(prefix);

        const gList = localStore.loadGlucoseRecords();
        let gChanged = false;
        const gNext = gList.map((r) => {
            if (needsMigrate(r.id)) {
                gChanged = true;
                return { ...r, id: `${prefix}${r.id}` };
            }
            return r;
        });
        if (gChanged) localStore.replaceGlucoseRecordsRemote(gNext);

        const hList = localStore.loadHbA1cRecords();
        let hChanged = false;
        const hNext = hList.map((r) => {
            if (needsMigrate(r.id)) {
                hChanged = true;
                return { ...r, id: `${prefix}${r.id}` };
            }
            return r;
        });
        if (hChanged) localStore.replaceHbA1cRecordsRemote(hNext);

        const cList = localStore.loadChatMessages([]);
        let cChanged = false;
        const cNext = cList.map((m) => {
            if (!m.isWelcome && !m.isError && needsMigrate(m.id)) {
                cChanged = true;
                return { ...m, id: `${prefix}${m.id}` };
            }
            return m;
        });
        if (cChanged) localStore.replaceChatMessagesRemote(cNext);
    }

    /** D-11：純匿名首次登入，將本機既有非空業務資料入隊 Outbox（base_seq = 0）。 */
    private enqueueAllLocalDataForFirstMerge(): void {
        const now = calibratedNow();
        const ops: SyncOutboxOp[] = [];
        const existingOutbox = loadSyncOutbox();

        const profile = localStore.loadProfile();
        const defaults = emptyProfile() as unknown as Record<string, unknown>;
        for (const [key, val] of Object.entries(profile as unknown as Record<string, unknown>)) {
            if (DERIVED_PROFILE_FIELDS.has(key)) continue;
            if (!isNonEmptyProfileValue(val)) continue;
            // 與空默認值相同者（例如 weightUnit='kg'、diabetesType='UNKNOWN'）不主動覆蓋雲端
            if (JSON.stringify(val) === JSON.stringify(defaults[key])) continue;
            ops.push({
                op_id: generateUuidV4(),
                kind: 'profile_field',
                namespace: 'profile',
                field_key: key,
                value: val,
                base_seq: 0,
                client_updated_at: now,
            });
        }

        const ui = localStore.loadProfileUi();
        for (const [key, val] of Object.entries(ui as unknown as Record<string, unknown>)) {
            if (!isNonEmptyProfileValue(val)) continue;
            ops.push({
                op_id: generateUuidV4(),
                kind: 'profile_field',
                namespace: 'profile_ui',
                field_key: key,
                value: val,
                base_seq: 0,
                client_updated_at: now,
            });
        }

        for (const rec of localStore.loadGlucoseRecords()) {
            ops.push({
                op_id: generateUuidV4(),
                kind: 'glucose_upsert',
                record_id: rec.id,
                payload: rec as unknown as Record<string, unknown>,
                measured_at: Number(rec.timestamp) || now,
                client_updated_at: now,
            });
        }

        for (const rec of localStore.loadHbA1cRecords()) {
            ops.push({
                op_id: generateUuidV4(),
                kind: 'hba1c_upsert',
                record_id: rec.id,
                payload: rec as unknown as Record<string, unknown>,
                recorded_at: Number(rec.timestamp) || now,
                client_updated_at: now,
            });
        }

        for (const msg of localStore.loadChatMessages([])) {
            if (msg.isWelcome || msg.isError) continue;
            ops.push({
                op_id: generateUuidV4(),
                kind: 'chat_append',
                message_id: msg.id,
                payload: msg as unknown as Record<string, unknown>,
                created_at: msg.createdAt ?? now,
            });
        }

        if (profile.nextClinicDate) {
            const cs = localStore.loadClinicStatus(profile.nextClinicDate);
            if (cs) {
                ops.push({
                    op_id: generateUuidV4(),
                    kind: 'meta_set',
                    meta_key: 'clinic_status',
                    value: { date: profile.nextClinicDate, status: cs },
                    client_updated_at: now,
                });
            }
        }

        const setup = localStore.loadSetupState();
        if (setup) {
            ops.push({
                op_id: generateUuidV4(),
                kind: 'meta_set',
                meta_key: 'setup',
                value: setup,
                client_updated_at: now,
            });
        }

        saveSyncOutbox([...existingOutbox, ...ops]);
    }

    /** D-15 / D-18：同號重登，只將未登入期間的新增與修改入隊（不推刪除墓碑）。 */
    private enqueueLocalDeltaForReLogin(): void {
        const delta = loadLocalDelta();
        const existingOutbox = loadSyncOutbox();
        const ops: SyncOutboxOp[] = [];
        const profile = localStore.loadProfile() as unknown as Record<string, unknown>;
        const ui = localStore.loadProfileUi() as unknown as Record<string, unknown>;

        for (const [key, info] of Object.entries(delta.profile_fields)) {
            if (DERIVED_PROFILE_FIELDS.has(key)) continue;
            ops.push({
                op_id: generateUuidV4(),
                kind: 'profile_field',
                namespace: 'profile',
                field_key: key,
                value: profile[key] ?? null,
                base_seq: info.base_seq,
                client_updated_at: info.updated_at,
            });
        }
        for (const [key, info] of Object.entries(delta.profile_ui_fields)) {
            ops.push({
                op_id: generateUuidV4(),
                kind: 'profile_field',
                namespace: 'profile_ui',
                field_key: key,
                value: ui[key] ?? null,
                base_seq: info.base_seq,
                client_updated_at: info.updated_at,
            });
        }

        const gMap = new Map(localStore.loadGlucoseRecords().map((r) => [r.id, r]));
        const gIds = new Set([...Object.keys(delta.created_records.glucose), ...Object.keys(delta.updated_records.glucose)]);
        for (const id of gIds) {
            const rec = gMap.get(id);
            if (!rec) continue;
            ops.push({
                op_id: generateUuidV4(),
                kind: 'glucose_upsert',
                record_id: rec.id,
                payload: rec as unknown as Record<string, unknown>,
                measured_at: Number(rec.timestamp) || calibratedNow(),
                client_updated_at: delta.updated_records.glucose[id] ?? delta.created_records.glucose[id] ?? calibratedNow(),
            });
        }

        const hMap = new Map(localStore.loadHbA1cRecords().map((r) => [r.id, r]));
        const hIds = new Set([...Object.keys(delta.created_records.hba1c), ...Object.keys(delta.updated_records.hba1c)]);
        for (const id of hIds) {
            const rec = hMap.get(id);
            if (!rec) continue;
            ops.push({
                op_id: generateUuidV4(),
                kind: 'hba1c_upsert',
                record_id: rec.id,
                payload: rec as unknown as Record<string, unknown>,
                recorded_at: Number(rec.timestamp) || calibratedNow(),
                client_updated_at: delta.updated_records.hba1c[id] ?? delta.created_records.hba1c[id] ?? calibratedNow(),
            });
        }

        const cMap = new Map(localStore.loadChatMessages([]).map((m) => [m.id, m]));
        for (const [id, ts] of Object.entries(delta.created_records.chat)) {
            const msg = cMap.get(id);
            if (!msg || msg.isWelcome || msg.isError) continue;
            ops.push({
                op_id: generateUuidV4(),
                kind: 'chat_append',
                message_id: msg.id,
                payload: msg as unknown as Record<string, unknown>,
                created_at: msg.createdAt ?? ts,
            });
        }

        if (delta.meta_keys.clinic_status) {
            const nextDate = typeof profile.nextClinicDate === 'string' ? profile.nextClinicDate : '';
            const status = nextDate ? localStore.loadClinicStatus(nextDate) : undefined;
            ops.push({
                op_id: generateUuidV4(),
                kind: 'meta_set',
                meta_key: 'clinic_status',
                value: nextDate && status ? { date: nextDate, status } : null,
                client_updated_at: delta.meta_keys.clinic_status.updated_at,
            });
        }
        if (delta.meta_keys.setup) {
            const setup = localStore.loadSetupState();
            if (setup) {
                ops.push({
                    op_id: generateUuidV4(),
                    kind: 'meta_set',
                    meta_key: 'setup',
                    value: setup,
                    client_updated_at: delta.meta_keys.setup.updated_at,
                });
            }
        }

        if (ops.length > 0) {
            saveSyncOutbox([...existingOutbox, ...ops]);
        }
    }

    private async pullAllPages(deviceId: string): Promise<void> {
        let safetyPages = 0;
        while (safetyPages < 50) {
            safetyPages += 1;
            const meta = loadSyncMeta();
            const resp = await fetchSyncPull({
                deviceId,
                cursor: meta.last_pulled_seq,
                knownWipeEpoch: meta.known_wipe_epoch,
            });
            this.applyPullResponse(resp);
            if (!resp.has_more) break;
        }
    }

    private applyProfileFieldValue(profile: UserProfile, fieldKey: string, value: unknown): UserProfile {
        const next: UserProfile = {
            ...profile,
            [fieldKey]: value,
        };
        if (fieldKey === 'height' || fieldKey === 'weight' || fieldKey === 'weightUnit') {
            next.bmi = calculateBmi(next.height, next.weight, next.weightUnit);
        }
        if (fieldKey === 'conditionDetails' && value && typeof value === 'object') {
            const details = value as Record<string, { years?: string; specificName?: string }>;
            if (details.DM?.years !== undefined) next.yearsWithDiabetes = details.DM.years;
            if (details.HT?.years !== undefined) next.hypertensionYears = details.HT.years;
            if (details.OT?.specificName !== undefined) next.otherConditions = details.OT.specificName;
        }
        return next;
    }

    private applyPullResponse(resp: SyncPullResponse): void {
        const meta = loadSyncMeta();
        const outbox = loadSyncOutbox();

        // 保護鐵律：凡是 Outbox 中仍有待發操作的欄位或記錄，Pull 絕不覆蓋本地值，也不篡改其 base_seq
        const pendingProfileKeys = new Set<string>();
        const pendingGlucoseIds = new Set<string>();
        const pendingHbA1cIds = new Set<string>();
        const pendingChatIds = new Set<string>();
        const pendingMetaKeys = new Set<string>();
        let hasPendingChatClear = false;

        for (const op of outbox) {
            if (op.kind === 'profile_field') pendingProfileKeys.add(conflictKey(op.namespace, op.field_key));
            else if (op.kind === 'glucose_upsert' || op.kind === 'glucose_delete') pendingGlucoseIds.add(op.record_id);
            else if (op.kind === 'hba1c_upsert' || op.kind === 'hba1c_delete') pendingHbA1cIds.add(op.record_id);
            else if (op.kind === 'chat_append') pendingChatIds.add(op.message_id);
            else if (op.kind === 'chat_clear') hasPendingChatClear = true;
            else if (op.kind === 'meta_set') pendingMetaKeys.add(op.meta_key);
        }

        const changedAreas = new Set<RemoteApplyArea>();

        if (resp.wiped_reset) {
            localStore.replaceProfileRemote(emptyProfile());
            localStore.replaceProfileUiRemote({});
            localStore.replaceGlucoseRecordsRemote([]);
            localStore.replaceHbA1cRecordsRemote([]);
            localStore.replaceChatMessagesRemote([]);
            localStore.setClinicStatus('', 'scheduled', 'remote');
            meta.field_base_seqs = {};
            changedAreas.add('profile');
            changedAreas.add('profile_ui');
            changedAreas.add('glucose');
            changedAreas.add('hba1c');
            changedAreas.add('chat');
            changedAreas.add('meta');
        }

        // 1. Profile & Profile UI fields
        if (resp.changes.profile_fields.length > 0) {
            let profile = localStore.loadProfile();
            let profileUi = localStore.loadProfileUi();
            let profileDirty = false;
            let uiDirty = false;

            for (const pf of resp.changes.profile_fields) {
                if (DERIVED_PROFILE_FIELDS.has(pf.field_key)) continue;
                const key = conflictKey(pf.namespace, pf.field_key);
                if (pendingProfileKeys.has(key)) {
                    // 保持本地值與原始 base_seq，留給接下來的 Push 精準判定 D-03 衝突
                    continue;
                }
                meta.field_base_seqs[key] = pf.server_seq;
                if (pf.namespace === 'profile') {
                    profile = this.applyProfileFieldValue(profile, pf.field_key, pf.value);
                    profileDirty = true;
                } else {
                    profileUi = { ...profileUi, [pf.field_key]: pf.value };
                    uiDirty = true;
                }
            }
            if (profileDirty) {
                localStore.replaceProfileRemote(profile);
                changedAreas.add('profile');
            }
            if (uiDirty) {
                localStore.replaceProfileUiRemote(profileUi);
                changedAreas.add('profile_ui');
            }
        }

        // 2. Glucose records
        if (resp.changes.glucose_records.length > 0) {
            const map = new Map(localStore.loadGlucoseRecords().map((r) => [r.id, r]));
            let dirty = false;
            for (const row of resp.changes.glucose_records) {
                if (pendingGlucoseIds.has(row.record_id)) continue;
                if (row.deleted_at !== null) {
                    if (map.delete(row.record_id)) dirty = true;
                } else if (row.payload) {
                    map.set(row.record_id, { ...(row.payload as unknown as GlucoseRecord), id: row.record_id });
                    dirty = true;
                }
            }
            if (dirty) {
                localStore.replaceGlucoseRecordsRemote([...map.values()]);
                changedAreas.add('glucose');
            }
        }

        // 3. HbA1c records
        if (resp.changes.hba1c_records.length > 0) {
            const map = new Map(localStore.loadHbA1cRecords().map((r) => [r.id, r]));
            let dirty = false;
            for (const row of resp.changes.hba1c_records) {
                if (pendingHbA1cIds.has(row.record_id)) continue;
                if (row.deleted_at !== null) {
                    if (map.delete(row.record_id)) dirty = true;
                } else if (row.payload) {
                    map.set(row.record_id, { ...(row.payload as unknown as HbA1cRecord), id: row.record_id });
                    dirty = true;
                }
            }
            if (dirty) {
                localStore.replaceHbA1cRecordsRemote([...map.values()]);
                changedAreas.add('hba1c');
            }
        }

        // 4. Chat clear epoch & Chat messages (D-04)
        const remoteCleared = resp.chat_clear_epoch > meta.known_chat_clear_epoch;
        if (remoteCleared || (resp.changes.chat_messages.length > 0 && !hasPendingChatClear)) {
            let existing = localStore.loadChatMessages([]);
            let dirty = false;

            if (remoteCleared) {
                // 遠端已清空對話：截斷舊訊息，僅保留尚在 Outbox 等待發送的新訊息
                existing = existing.filter((m) => pendingChatIds.has(m.id));
                dirty = true;
            }

            if (!hasPendingChatClear && resp.changes.chat_messages.length > 0) {
                const map = new Map(existing.map((m) => [m.id, m]));
                for (const row of resp.changes.chat_messages) {
                    if (!row.payload) continue;
                    const msg = {
                        ...(row.payload as unknown as ChatMessage),
                        id: row.message_id,
                        createdAt: row.created_at,
                    };
                    if (!msg.isWelcome && !msg.isError) {
                        map.set(row.message_id, msg);
                        dirty = true;
                    }
                }
                existing = [...map.values()].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
            }

            if (dirty) {
                localStore.replaceChatMessagesRemote(existing);
                changedAreas.add('chat');
            }
        }

        // 5. Account Meta KV (clinic_status, setup)
        if (resp.changes.account_meta_kv.length > 0) {
            for (const row of resp.changes.account_meta_kv) {
                if (pendingMetaKeys.has(row.meta_key)) continue;
                if (row.meta_key === 'clinic_status') {
                    const v = row.value as { date?: string; status?: ClinicStatus } | null;
                    if (v && typeof v.date === 'string' && v.status) {
                        localStore.setClinicStatus(v.date, v.status, 'remote');
                        changedAreas.add('meta');
                    }
                } else if (row.meta_key === 'setup') {
                    const v = row.value as SetupState | null;
                    if (v && typeof v.step === 'number' && v.status) {
                        localStore.setSetupState(v, 'remote');
                        changedAreas.add('meta');
                    }
                }
            }
        }

        meta.last_pulled_seq = resp.next_cursor;
        meta.known_wipe_epoch = resp.account_wipe_epoch;
        meta.known_chat_clear_epoch = resp.chat_clear_epoch;
        meta.chat_cleared_at = resp.chat_cleared_at;
        saveSyncMeta(meta);

        if (changedAreas.size > 0) {
            localStore.emitRemoteApply([...changedAreas]);
        }
    }

    private async pushAllOutbox(deviceId: string): Promise<boolean> {
        let needsRepull = false;
        let safetyBatches = 0;

        while (safetyBatches < 30) {
            safetyBatches += 1;
            const outbox = loadSyncOutbox();
            // 跳過已處於待用戶裁決衝突的欄位操作，避免無意義重複推送
            const sendable = outbox.filter((op) => {
                if (op.kind === 'profile_field' && this.conflicts.has(conflictKey(op.namespace, op.field_key))) {
                    return false;
                }
                return true;
            });
            if (sendable.length === 0) break;

            const batch = sendable.slice(0, PUSH_BATCH_SIZE);
            const meta = loadSyncMeta();
            const resp = await postSyncPush({
                deviceId,
                clientWipeEpoch: meta.known_wipe_epoch,
                clientChatClearEpoch: meta.known_chat_clear_epoch,
                operations: batch,
            });

            if (resp.rejected_by_wipe) {
                meta.known_wipe_epoch = resp.account_wipe_epoch;
                meta.last_pulled_seq = 0;
                saveSyncMeta(meta);
                needsRepull = true;
                break;
            }

            const appliedMap = new Map(resp.applied.map((a) => [a.op_id, a]));
            const batchById = new Map(batch.map((o) => [o.op_id, o]));
            const changedAreas = new Set<RemoteApplyArea>();

            // 更新已成功操作的 field_base_seqs，並回灌服務端合併後的集合欄位 / setup 值
            let profile = localStore.loadProfile();
            let profileUi = localStore.loadProfileUi();
            let profileDirty = false;
            let uiDirty = false;

            for (const [opId, res] of appliedMap) {
                const orig = batchById.get(opId);
                if (!orig) continue;
                if (orig.kind === 'profile_field') {
                    const key = conflictKey(orig.namespace, orig.field_key);
                    meta.field_base_seqs[key] = res.server_seq;
                    if (res.status === 'merged' && res.merged_value !== undefined) {
                        if (orig.namespace === 'profile') {
                            profile = this.applyProfileFieldValue(profile, orig.field_key, res.merged_value);
                            profileDirty = true;
                        } else {
                            profileUi = { ...profileUi, [orig.field_key]: res.merged_value };
                            uiDirty = true;
                        }
                    }
                } else if (orig.kind === 'meta_set' && orig.meta_key === 'setup' && res.merged_value) {
                    localStore.setSetupState(res.merged_value as SetupState, 'remote');
                    changedAreas.add('meta');
                }
            }

            if (profileDirty) {
                localStore.replaceProfileRemote(profile);
                changedAreas.add('profile');
            }
            if (uiDirty) {
                localStore.replaceProfileUiRemote(profileUi);
                changedAreas.add('profile_ui');
            }

            // 從 Outbox 移除已處理完成的 op_id（衝突項保留在 Outbox 中等待用戶拍板）
            const currentOutbox = loadSyncOutbox();
            const remaining = currentOutbox.filter((o) => !appliedMap.has(o.op_id));
            saveSyncOutbox(remaining);

            // 記錄新產出的 D-03 衝突
            if (resp.conflicts.length > 0) {
                for (const c of resp.conflicts) {
                    this.conflicts.set(conflictKey(c.namespace, c.field_key), c);
                }
                this.emitConflicts();
            }

            meta.known_chat_clear_epoch = resp.chat_clear_epoch;
            meta.chat_cleared_at = resp.chat_cleared_at;
            const newlyAssignedCount = resp.applied.filter((a) => a.status === 'applied' || a.status === 'merged').length;
            if (
                remaining.length === 0 &&
                resp.conflicts.length === 0 &&
                newlyAssignedCount > 0 &&
                resp.latest_seq === meta.last_pulled_seq + newlyAssignedCount
            ) {
                meta.last_pulled_seq = resp.latest_seq;
            } else if (resp.latest_seq > meta.last_pulled_seq + newlyAssignedCount) {
                // 另一台設備在 Pull 與 Push 之間插入了新寫入：絕不跳號，補拉一輪
                needsRepull = true;
            }
            saveSyncMeta(meta);

            if (changedAreas.size > 0) {
                localStore.emitRemoteApply([...changedAreas]);
            }

            if (appliedMap.size === 0) break;
        }

        return needsRepull;
    }

    private emitStatus(): void {
        const snapshot = this.getStatus();
        for (const fn of this.statusListeners) {
            try {
                fn(snapshot);
            } catch {
                // Isolate listener errors.
            }
        }
    }

    private emitConflicts(): void {
        const list = this.getConflicts();
        for (const fn of this.conflictListeners) {
            try {
                fn(list);
            } catch {
                // Isolate listener errors.
            }
        }
    }
}

export const syncEngine = new SyncEngine();

// 暴露唯讀引用，供第四期開發除錯與端到端黑盒驗證驅動（零可見 UI 改動）
if (typeof globalThis !== 'undefined') {
    (globalThis as Record<string, unknown>).__tySyncEngine = syncEngine;
}

export interface PendingAccountSyncIntent {
    fromOAuth?: boolean;
    fromRestore?: boolean;
}
let pendingAccountSyncIntent: PendingAccountSyncIntent | null = null;
export function requestOpenAccountSync(intent: PendingAccountSyncIntent = {}): void {
    pendingAccountSyncIntent = intent;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ty:open-account-sync', { detail: intent }));
    }
}
export function consumePendingAccountSyncOpen(): PendingAccountSyncIntent | null {
    const next = pendingAccountSyncIntent;
    pendingAccountSyncIntent = null;
    return next;
}
