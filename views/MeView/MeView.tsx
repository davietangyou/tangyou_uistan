/**
 * 我的 — the reference MeView: identity card with completion (已完成 n / 5, 已齊全 / 進行中), five section rows that
 * open the shared profile editors (each saves on its own 儲存, toast 已成功保存修改 and the 已儲存 mark), 我的藥物,
 * 關於糖友導航, the 繼續首次資料設定 card while setup was left for later, and 重置本機資料.
 * The old 保存修改 bar is gone: every section saves itself.
 */
import React, { useContext, useEffect, useState } from 'react';
import { safeReload } from '../../platform/navigation';
import { AlertTriangle, Check, ChevronRight, Cloud, Info, Pill, Trash2, User, UserRound, Users, Utensils } from 'lucide-react';
import type { UserProfile } from '../../utils/types';
import { View } from '../../utils/types';
import { localStore, type ProfileUi } from '../../domain';
import { appConfirm, flashToast } from '../../components/ui';
import { ViewActiveContext } from '../../components/shell/viewPane';
import { RxLargeFont } from '../GlucoseView/parts/DeviceModal';
import { BasicInfoEditor, CareEditor, ConditionsEditor, DiabetesEditor, DietExerciseEditor } from '../ProfileEditors';
import type { MeViewProps } from './types';
import { isComplete, sectionSummary, type SectionId } from './profileOverview';
import { MedicationPage } from './pages/MedicationPage';
import { AboutPage } from './pages/AboutPage';
import { AccountSyncPage } from './pages/AccountSyncPage';
import { ConflictResolutionSheet } from './pages/ConflictResolutionSheet';
import { consumePendingAccountSyncOpen, syncEngine, type SyncEngineStatus } from '../../services/syncEngine';
import { isFrontendSyncEnabled } from '../../services/syncFeatureFlag';
import { signOutAccount } from '../../services/authApi';

const SECTIONS: { id: SectionId; title: string; icon: typeof User; tint: string; verify: string }[] = [
    { id: 'basic', title: '基本資料', icon: UserRound, tint: 'profile-tint-green', verify: 'me-open-personal' },
    { id: 'diabetes', title: '糖尿病相關', icon: Pill, tint: 'profile-tint-blue', verify: 'me-open-diabetes' },
    { id: 'conditions', title: '長期疾病', icon: AlertTriangle, tint: 'profile-tint-yellow', verify: 'me-open-conditions' },
    { id: 'care', title: '家庭照顧支持', icon: Users, tint: 'profile-tint-purple', verify: 'me-open-caregiver' },
    { id: 'diet', title: '飲食與運動', icon: Utensils, tint: 'profile-tint-green', verify: 'me-open-lifestyle' },
];
const EDITORS = { basic: BasicInfoEditor, diabetes: DiabetesEditor, conditions: ConditionsEditor, care: CareEditor, diet: DietExerciseEditor };

function SavedFeedback() {
    return <span role="status" className="saved-feedback" data-status="saved"><Check width={18} height={18} aria-hidden="true" />已儲存</span>;
}

export const MeView: React.FC<MeViewProps> = ({ profile, setProfile, setView, isLargeFont = false }) => {
    const active = useContext(ViewActiveContext);
    const [editing, setEditing] = useState<SectionId | null>(null);
    const [savedSection, setSavedSection] = useState<SectionId | null>(null);
    const [page, setPage] = useState<'medication' | 'about' | 'account' | null>(null);
    const [syncStatus, setSyncStatus] = useState<SyncEngineStatus>(() => syncEngine.getStatus());
    const [conflictSheetOpen, setConflictSheetOpen] = useState(false);
    const [oauthReturn, setOauthReturn] = useState(false);
    const [fromRestore, setFromRestore] = useState(false);
    const syncUiEnabled = isFrontendSyncEnabled();

    useEffect(() => {
        if (!syncUiEnabled) return;
        return syncEngine.subscribe(setSyncStatus);
    }, [syncUiEnabled]);
    // R-02：取消主動彈出的阻斷式衝突彈窗；極罕見的同藥劑量並發修改僅在「備份紀錄與賬戶」溫和提示
    useEffect(() => {
        if (!syncUiEnabled) return;
        const applyIntent = (detail?: { fromOAuth?: boolean; fromRestore?: boolean } | null) => {
            if (!detail) return;
            setOauthReturn(Boolean(detail.fromOAuth));
            setFromRestore(Boolean(detail.fromRestore));
            setPage('account');
        };
        // 消費掛載前已到達的跳轉意圖（避免懶加載 MeView chunk 慢於 50ms 丟失事件）
        applyIntent(consumePendingAccountSyncOpen());
        const onOpen = (e: Event) => {
            consumePendingAccountSyncOpen();
            applyIntent((e as CustomEvent<{ fromOAuth?: boolean; fromRestore?: boolean }>).detail || {});
        };
        window.addEventListener('ty:open-account-sync', onOpen);
        return () => window.removeEventListener('ty:open-account-sync', onOpen);
    }, [syncUiEnabled]);
    const [ui, setUi] = useState<ProfileUi>(() => localStore.loadProfileUi());
    const [setupLater, setSetupLater] = useState(() => localStore.loadSetupState()?.status === 'later');

    // Kept-alive tab: re-read the UI-only keys each time 我的 is shown (首次設定 may have written them meanwhile).
    useEffect(() => {
        if (!active) return;
        setUi(localStore.loadProfileUi());
        setSetupLater(localStore.loadSetupState()?.status === 'later');
    }, [active]);

    const doneCount = SECTIONS.filter((s) => isComplete(profile, ui, s.id)).length;
    const allDone = doneCount === SECTIONS.length;

    const save = (next: UserProfile, uiPatch?: Partial<ProfileUi>) => {
        setProfile(next);
        if (uiPatch) { const merged = localStore.patchProfileUiFields(uiPatch, ui); setUi(merged); }
        setSavedSection(editing);
        setEditing(null);
        flashToast('已成功儲存修改');
    };
    const Editor = editing ? EDITORS[editing] : null;

    const resumeSetup = () => {
        const s = localStore.loadSetupState();
        localStore.setSetupState({ step: s?.step ?? 0, status: 'active' });
        setView(View.Onboarding);
    };
    const reset = () => {
        const loggedIn = syncUiEnabled && Boolean(syncStatus.activeUserId);
        const msg = loggedIn
            ? '此操作會清除這部手機上的所有個人檔案、健康紀錄及對話紀錄，並退出目前賬戶登入。你的雲端備份紀錄不受影響，日後重新登入即可取回。'
            : '此操作會清除所有個人檔案、健康紀錄及對話紀錄，無法復原。';
        const title = loggedIn ? '重置本機資料並退出登入？' : '重置系統所有資料？';
        void appConfirm(msg, { title, confirmLabel: '確認重置', tone: 'danger' }).then(async (ok) => {
            if (!ok) return;
            if (loggedIn) {
                try { await signOutAccount(); } catch { /* 離線時仍繼續清理本機 */ }
            }
            localStore.clearLocalAccountData();
            await safeReload();
        });
    };

    return (
        <RxLargeFont.Provider value={isLargeFont}>
            <div className={`rx${isLargeFont ? ' rx-lf' : ''} ds-root ds-me profile-scope profile-overview`}>
                <div className="profile-overview-content">
                    <div className="profile-first-screen">
                        <h1 className="sr-only">我的資料</h1>
                        <section className="profile-identity" aria-label="個人資料摘要">
                            <div className="profile-person">
                                <span className="profile-avatar" aria-hidden="true"><User width={34} height={34} strokeWidth={1.8} /></span>
                                <div className="min-w-0">
                                    <div className="profile-name" data-empty={!(profile.name || '').trim() || undefined}>{(profile.name || '').trim() || '未填寫稱呼'}</div>
                                    <p className="profile-help">已完成 {doneCount} / {SECTIONS.length}</p>
                                </div>
                            </div>
                            <span className="profile-completion-status" data-verify="me-completion">{allDone ? '已齊全' : '進行中'}</span>
                            <div className="profile-progress-track" role="progressbar" aria-label="個人檔案完成度" aria-valuenow={doneCount} aria-valuemin={0} aria-valuemax={SECTIONS.length}>
                                <div style={{ width: `${(doneCount / SECTIONS.length) * 100}%` }} />
                            </div>
                        </section>
                        <div className="profile-directory profile-primary-directory" aria-label="健康資料">
                            {SECTIONS.map(({ id, title, icon: Icon, tint, verify }) => { const summary = sectionSummary(profile, ui, id); return (
                                <button key={id} type="button" data-verify={verify} onClick={() => { setSavedSection(null); setEditing(id); }}
                                    className={`profile-directory-row${savedSection === id ? ' ui-local-update' : ''}`}>
                                    <span className={`profile-directory-icon ${tint}`} aria-hidden="true"><Icon width={28} height={28} /></span>
                                    <span className="profile-directory-copy">
                                        <span className="profile-label">{title}</span>
                                        <span className="profile-help">{summary}</span>
                                    </span>
                                    <span className="profile-directory-end">
                                        {/* 「已儲存」只跟著有內容的摘要出現；摘要仍是「待填寫」時不並排顯示，儲存結果由「已成功儲存修改」提示交代。 */}
                                        {savedSection === id && summary !== '待填寫' && <SavedFeedback />}
                                        <ChevronRight width={22} height={22} aria-hidden="true" />
                                    </span>
                                </button>
                            ); })}
                            <button type="button" className="profile-directory-row" data-verify="me-open-medication" onClick={() => setPage('medication')}>
                                <span className="profile-directory-icon profile-tint-purple" aria-hidden="true"><Pill width={28} height={28} strokeWidth={1.8} /></span>
                                <span className="profile-directory-copy">
                                    <span className="profile-label">我的藥物</span>
                                    <span className="profile-help">
                                        {(() => {
                                            const count = profile.medicationDetails?.length
                                                || (profile.medications ? profile.medications.split(/[、,，;；]/).map((s) => s.trim()).filter(Boolean).length : 0);
                                            return count > 0 ? `已記錄 ${count} 種藥物` : '尚未記錄';
                                        })()}
                                    </span>
                                </span>
                                <span className="profile-directory-end"><ChevronRight width={22} height={22} aria-hidden="true" /></span>
                            </button>
                        </div>
                    </div>
                    <div className="profile-more-content">
                        <div className="profile-directory" aria-label="賬戶與應用程式資訊">
                            {syncUiEnabled && (
                            <button type="button" className="profile-directory-row" data-verify="me-open-account" onClick={() => { setOauthReturn(false); setPage('account'); }}>
                                <span className="profile-directory-icon profile-tint-blue" aria-hidden="true"><Cloud width={28} height={28} strokeWidth={1.8} /></span>
                                <span className="profile-directory-copy">
                                    <span className="profile-label">備份紀錄與賬戶</span>
                                    <span className="profile-help">
                                        {syncStatus.activeUserId
                                            ? (syncStatus.conflicts.length > 0
                                                ? `有 ${syncStatus.conflicts.length} 項用藥劑量待確認`
                                                : syncStatus.state === 'SYNC_PAUSED_BY_FLAG'
                                                    ? '已登入 · 雲端備份暫停'
                                                    : syncStatus.pendingCount > 0
                                                        ? `有 ${syncStatus.pendingCount} 筆新紀錄待連網備份`
                                                        : '紀錄已安全備份到雲端')
                                            : '未開啟雲端備份 · 亦可匯出本機檔案'}
                                    </span>
                                </span>
                                <span className="profile-directory-end"><ChevronRight width={22} height={22} aria-hidden="true" /></span>
                            </button>
                            )}
                            {syncUiEnabled && syncStatus.conflicts.length > 0 && (
                                <button type="button" className="profile-directory-row" data-verify="me-open-conflicts" onClick={() => setConflictSheetOpen(true)}>
                                    <span className="profile-directory-icon profile-tint-yellow" aria-hidden="true"><AlertTriangle width={28} height={28} strokeWidth={1.8} /></span>
                                    <span className="profile-directory-copy">
                                        <span className="profile-label">處理資料衝突</span>
                                        <span className="profile-help">有 {syncStatus.conflicts.length} 項欄位需要選擇保留版本</span>
                                    </span>
                                    <span className="profile-directory-end"><ChevronRight width={22} height={22} aria-hidden="true" /></span>
                                </button>
                            )}
                            <button type="button" className="profile-directory-row" data-verify="me-open-about" onClick={() => setPage('about')}>
                                <span className="profile-directory-icon profile-tint-blue" aria-hidden="true"><Info width={28} height={28} strokeWidth={1.8} /></span>
                                <span className="profile-directory-copy"><span className="profile-label">關於糖友導航</span></span>
                                <span className="profile-directory-end"><ChevronRight width={22} height={22} aria-hidden="true" /></span>
                            </button>
                        </div>
                        {setupLater && (
                            <section className="profile-section profile-resume-card">
                                <h2 className="profile-section-title">首次資料設定未完成</h2>
                                <button type="button" onClick={resumeSetup} className="profile-setup-later" data-verify="me-resume-setup">繼續首次資料設定</button>
                            </section>
                        )}
                        <section className="profile-danger-zone" aria-label="資料管理與重置">
                            <p className="profile-danger-note">
                                資料管理 · 重置會永久清除本機所有個人檔案、健康紀錄及對話，無法復原。
                            </p>
                            <button type="button" className="ds-ref-danger" onClick={reset} data-verify="me-reset">
                                <Trash2 width={22} height={22} aria-hidden="true" />
                                <span>重置本機資料</span>
                            </button>
                        </section>
                    </div>
                </div>
                {Editor && <Editor key={editing} profile={profile} ui={ui} onBack={() => setEditing(null)} onSave={(next, uiPatch) => save(next, uiPatch)} onUpdateProfile={setProfile} />}
                {page === 'medication' && <MedicationPage profile={profile} setProfile={setProfile} large={isLargeFont} onClose={() => setPage(null)} />}
                {page === 'about' && <AboutPage onClose={() => setPage(null)} />}
                {syncUiEnabled && page === 'account' && <AccountSyncPage fromOAuthCallback={oauthReturn} onClose={() => { setPage(null); setOauthReturn(false); }} onOpenConflicts={() => setConflictSheetOpen(true)} />}
                {syncUiEnabled && <ConflictResolutionSheet open={conflictSheetOpen} conflicts={syncStatus.conflicts} onClose={() => setConflictSheetOpen(false)} />}
            </div>
        </RxLargeFont.Provider>
    );
};
