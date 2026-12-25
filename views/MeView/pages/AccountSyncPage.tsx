/**
 * 賬戶與同步設定頁（第四期可點擊原型 · P-05，對齊 D-02/D-03/D-06/D-07/D-08/D-10/D-11/D-12/D-15/D-16/D-17）。
 * 嚴格沿用既有 PageLayer / SubPageHeader / Button / Field / BottomSheet / appConfirm 設計語言，
 * 繁體中文介面，完整兼容大字體模式。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { acquireNativeSocialCredential, getSupportedAuthMethods } from '../../../platform/auth';
import { isNative } from '../../../platform/runtime';
import { safeReload } from '../../../platform/navigation';
import {
    AlertTriangle,
    CheckCircle2,
    Cloud,
    CloudOff,
    Laptop,
    History,
    LogOut,
    Pencil,
    Mail,
    RefreshCw,
    ShieldCheck,
    Smartphone,
    Trash2,
    UserX,
} from 'lucide-react';
import { appConfirm, BottomSheet, Button, Field, flashToast } from '../../../components/ui';
import { getAgreedPrivacyVersion, localStore, setAgreedPrivacyVersion } from '../../../domain';
import {
    deleteCloudAccount,
    fetchAuthSession,
    fetchDeviceList,
    formatAuthErrorMessage,
    probeAuthSession,
    PRIVACY_CONSENT_VERSION,
    PRIVACY_CONSENT_DISPLAY_VERSION,
    revokeDeviceById,
    updateDeviceAlias,
    sendEmailLoginOtp,
    signInWithEmailOtp,
    signOutAccount,
    startGoogleSignIn,
    signInWithNativeSocialCredential,
    submitPrivacyConsent,
    wipeCloudAccountData,
    type AuthUser,
    type DeviceItem,
} from '../../../services/authApi';
import { fetchProfileHistory, SyncApiError, type ProfileFieldHistoryItem } from '../../../services/syncApi';
import { syncEngine, type SyncEngineStatus } from '../../../services/syncEngine';
import { PageLayer } from './PageLayer';
import { SubPageHeader } from './AboutPage';
import { AccountSwitchSheet } from './AccountSwitchSheet';
import { LocalBackupCard } from './LocalBackupCard';
import { CaregiverLinksCard } from '../components/CaregiverLinksCard';
import { PrivacyConsentSheet } from './PrivacyConsentSheet';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatSyncTime(ms: number | null): string {
    if (!ms) return '尚未同步';
    try {
        return new Date(ms).toLocaleString('zh-HK', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '剛剛';
    }
}

function statusBadgeLabel(status: SyncEngineStatus): { text: string; tone: 'ok' | 'warn' | 'muted' } {
    if (status.state === 'SYNC_PAUSED_BY_FLAG') {
        return { text: '雲端備份暫未開啟', tone: 'muted' };
    }
    if (status.conflicts.length > 0) {
        return { text: `有 ${status.conflicts.length} 項用藥劑量待確認`, tone: 'warn' };
    }
    if (status.isSyncing || status.state === 'MERGING') {
        return { text: '正在備份…', tone: 'muted' };
    }
    if (status.pendingCount > 0) {
        return { text: `有 ${status.pendingCount} 筆新紀錄待連網存好`, tone: 'warn' };
    }
    return { text: '紀錄已安全備份', tone: 'ok' };
}

const HISTORY_FIELD_LABELS: Record<string, string> = {
    name: '稱呼',
    age: '年齡',
    gender: '性別',
    height: '身高',
    weight: '體重',
    diabetesType: '糖尿病類型',
    diagnosisYear: '確診年份',
    targetGlucose: '目標血糖',
    nextClinicDate: '下次覆診日期',
    conditionDetails: '長期疾病詳情',
};

export interface AccountSyncPageProps {
    fromOAuthCallback?: boolean;
    fromRestore?: boolean;
    onClose: () => void;
    onGoHome?: () => void;
    onOpenConflicts: () => void;
}

function hasAnyHealthRecords(): boolean {
    const profile = localStore.loadProfile();
    const hasProfile = Boolean(
        (profile.age || '').trim() ||
            (profile.gender || '').trim() ||
            (profile.name || '').trim() ||
            (profile.medicationDetails && profile.medicationDetails.length > 0) ||
            (profile.conditions && profile.conditions.length > 0)
    );
    return (
        hasProfile ||
        localStore.loadGlucoseRecords().length > 0 ||
        localStore.loadHbA1cRecords().length > 0 ||
        localStore.loadChatMessages([]).length > 0
    );
}

export const AccountSyncPage: React.FC<AccountSyncPageProps> = ({
    fromOAuthCallback = false,
    fromRestore = false,
    onClose,
    onGoHome,
    onOpenConflicts,
}) => {
    const [syncStatus, setSyncStatus] = useState<SyncEngineStatus>(() => syncEngine.getStatus());
    const [user, setUser] = useState<AuthUser | null>(null);
    const [loadingSession, setLoadingSession] = useState(true);
    const [syncDisabledByServer, setSyncDisabledByServer] = useState(false);
    const actionLockRef = useRef(false);

    // 登入表單狀態（I-03：動作觸發一步私隱確認）
    const [privacyAgreed, setPrivacyAgreed] = useState(
        () => getAgreedPrivacyVersion() === PRIVACY_CONSENT_VERSION
    );
    const [pendingConsentAction, setPendingConsentAction] = useState<'google' | 'apple' | 'otp' | null>(null);
    const [privacySheetOpen, setPrivacySheetOpen] = useState(false);
    const [email, setEmail] = useState('');
    const [otpStep, setOtpStep] = useState<'email' | 'otp'>('email');
    const [otpCode, setOtpCode] = useState('');
    const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
    const [otpCooldown, setOtpCooldown] = useState(0);
    const supportedMethods = getSupportedAuthMethods();
    const supportsGoogle = supportedMethods.includes('google');
    const supportsApple = supportedMethods.includes('apple');
    const [authBusy, setAuthBusy] = useState(false);
    const [authError, setAuthError] = useState<string | null>(null);

    // I-06：裝置改名、遺失遠程清除彈層、高危操作郵箱二次核驗 + R-02 歷史快照
    const [editingAliasDev, setEditingAliasDev] = useState<DeviceItem | null>(null);
    const [aliasDraft, setAliasDraft] = useState('');
    const [removingDev, setRemovingDev] = useState<DeviceItem | null>(null);
    const [dangerVerify, setDangerVerify] = useState<'wipe_cloud' | 'delete_account' | null>(null);
    const [dangerEmailInput, setDangerEmailInput] = useState('');
    const [historyItems, setHistoryItems] = useState<ProfileFieldHistoryItem[]>([]);
    const [showHistory, setShowHistory] = useState(false);

    // D-11 首次合併提示、I-02 換機空號預警與 D-16 跨賬號切換狀態
    const [mergeNotice, setMergeNotice] = useState<string | null>(null);
    const [restoreOutcome, setRestoreOutcome] = useState<'none' | 'empty' | 'restored'>('none');
    const [pendingSwitchUser, setPendingSwitchUser] = useState<AuthUser | null>(null);
    const [switchBusy, setSwitchBusy] = useState(false);

    // 已登入裝置與治理操作
    const [devices, setDevices] = useState<DeviceItem[]>([]);
    const [loadingDevices, setLoadingDevices] = useState(false);
    const [govBusy, setGovBusy] = useState(false);

    useEffect(() => syncEngine.subscribe(setSyncStatus), []);

    useEffect(() => {
        if (otpCooldown <= 0) return;
        const timer = setInterval(() => {
            setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => clearInterval(timer);
    }, [otpCooldown]);

    const loadDevices = useCallback(async () => {
        setLoadingDevices(true);
        try {
            const devId = localStore.getDeviceId();
            const [list, hist] = await Promise.all([
                fetchDeviceList(devId),
                fetchProfileHistory(devId).catch(() => ({ retention_days: 30, items: [] })),
            ]);
            setDevices(list);
            setHistoryItems(hist.items || []);
        } catch {
            // 離線或 SYNC_ENABLED 關閉時靜默保留既有列表
        } finally {
            setLoadingDevices(false);
        }
    }, []);

    const finalizeUserSignIn = useCallback(
        async (signedInUser: AuthUser, recordConsentNow: boolean) => {
            const hadLocalData = syncEngine.hasLocalAccountData();
            const isFirstTimeForDevice = syncEngine.getStatus().activeUserId === null && !syncEngine.needsAccountSwitchPrompt(signedInUser.id);

            if (syncEngine.needsAccountSwitchPrompt(signedInUser.id)) {
                setPendingSwitchUser(signedInUser);
                return;
            }

            if (recordConsentNow) {
                try {
                    await submitPrivacyConsent(localStore.getDeviceId(), PRIVACY_CONSENT_VERSION);
                } catch {
                    // 同意留痕失敗不阻斷登入，下次同步可補記
                }
            }

            await syncEngine.onLoggedIn(signedInUser.id);
            setUser(signedInUser);
            setOtpStep('email');
            setOtpCode('');
            if (fromRestore) {
                setRestoreOutcome(hasAnyHealthRecords() ? 'restored' : 'empty');
            } else if (isFirstTimeForDevice && hadLocalData) {
                setMergeNotice('已自動將本機資料合併至你的賬戶，其他裝置登入同一賬戶即可同步。');
            }
            await loadDevices();
        },
        [fromRestore, loadDevices]
    );

    // 監聽會話失效（401 / 裝置被移除）：同步引擎清空 activeUserId 後立即回落至未登入提示，不遺留過期畫面
    useEffect(() => {
        if (!loadingSession && user && !syncStatus.activeUserId && !pendingSwitchUser) {
            setUser(null);
            setDevices([]);
            setAuthError('登入狀態已失效或這台裝置已被移除，本機資料已完整保留，如需繼續同步請重新登入。');
        }
    }, [loadingSession, user, syncStatus.activeUserId, pendingSwitchUser]);

    // 進入「賬戶與同步」子頁時查詢真實會話（匿名用戶未進此頁零請求；並區分 503 SYNC_DISABLED 與網絡異常）
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            setLoadingSession(true);
            try {
                const probed = await probeAuthSession();
                if (cancelled) return;
                if (probed.syncDisabled) {
                    setSyncDisabledByServer(true);
                    setUser(null);
                    return;
                }
                setSyncDisabledByServer(false);
                if (probed.networkError) {
                    setAuthError('無法連線至雲端同步服務，請檢查網絡；本機資料仍可正常離線使用。');
                }
                const session = probed.session;
                if (session?.user) {
                    const currentActive = syncEngine.getStatus().activeUserId;
                    if (currentActive !== session.user.id) {
                        await finalizeUserSignIn(session.user, fromOAuthCallback);
                    } else {
                        setUser(session.user);
                        await loadDevices();
                    }
                } else {
                    setUser(null);
                }
            } finally {
                if (!cancelled) setLoadingSession(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [finalizeUserSignIn, loadDevices, fromOAuthCallback]);

    const handleGoogleLogin = async (bypassConsentCheck = false) => {
        if (actionLockRef.current || authBusy) return;
        setAuthError(null);
        if (!privacyAgreed && !bypassConsentCheck) {
            setPendingConsentAction('google');
            return;
        }
        actionLockRef.current = true;
        setAuthBusy(true);
        try {
            // iOS：原生 SDK → idToken → 已有後端；網頁仍走跳轉，體驗不變。
            if (isNative()) {
                try {
                    const credential = await acquireNativeSocialCredential('google');
                    if (!credential) {
                        setAuthError('Google 原生登入暫時不可用，請改用郵箱驗證碼。');
                        return;
                    }
                    const res = await signInWithNativeSocialCredential(credential);
                    const signedInUser = res.user ?? (await fetchAuthSession())?.user;
                    if (!signedInUser) {
                        throw new Error('登入驗證成功但未能讀取賬戶資訊，請重試。');
                    }
                    await finalizeUserSignIn(signedInUser, true);
                    flashToast('已成功登入');
                } catch (err) {
                    if (err && typeof err === 'object' && (err as { code?: string }).code === 'USER_CANCELLED') {
                        return;
                    }
                    if (err && typeof err === 'object' && (err as { code?: string }).code === 'GOOGLE_IOS_CLIENT_ID_MISSING') {
                        setAuthError('Google 原生登入尚未完成設定，請暫時使用郵箱驗證碼。');
                        return;
                    }
                    setAuthError(formatAuthErrorMessage(err, 'Google 登入暫時不可用，請改用郵箱驗證碼。'));
                }
                return;
            }

            const callbackURL = `${window.location.origin}${window.location.pathname}?auth_callback=1`;
            const res = await startGoogleSignIn(callbackURL);
            if (res.url) {
                window.location.href = res.url;
                return;
            }
            setAuthError('未能取得 Google 登入連結，請稍後再試。');
        } catch (err) {
            setAuthError(formatAuthErrorMessage(err, 'Google 登入暫時不可用，請改用郵箱驗證碼。'));
        } finally {
            actionLockRef.current = false;
            setAuthBusy(false);
        }
    };

    const handleAppleLogin = async (bypassConsentCheck = false) => {
        if (actionLockRef.current || authBusy) return;
        setAuthError(null);
        if (!privacyAgreed && !bypassConsentCheck) {
            setPendingConsentAction('apple');
            return;
        }
        actionLockRef.current = true;
        setAuthBusy(true);
        try {
            const credential = await acquireNativeSocialCredential('apple');
            if (!credential) {
                setAuthError('Apple 登入暫時不可用，請改用郵箱驗證碼。');
                return;
            }
            const res = await signInWithNativeSocialCredential(credential);
            const signedInUser = res.user ?? (await fetchAuthSession())?.user;
            if (!signedInUser) {
                throw new Error('登入驗證成功但未能讀取賬戶資訊，請重試。');
            }
            await finalizeUserSignIn(signedInUser, true);
            flashToast('已成功登入');
        } catch (err) {
            if (err && typeof err === 'object' && (err as { code?: string }).code === 'USER_CANCELLED') {
                return;
            }
            setAuthError(formatAuthErrorMessage(err, 'Apple 登入暫時不可用，請改用郵箱驗證碼。'));
        } finally {
            actionLockRef.current = false;
            setAuthBusy(false);
        }
    };

    const handleSendOtp = async (bypassConsentCheck = false) => {
        if (actionLockRef.current || authBusy) return;
        setAuthError(null);
        const preTrimmed = email.trim();
        if (!EMAIL_RE.test(preTrimmed)) {
            setAuthError('請輸入有效的電郵地址。');
            return;
        }
        if (!privacyAgreed && !bypassConsentCheck) {
            setPendingConsentAction('otp');
            return;
        }
        if (otpCooldown > 0) {
            setAuthError(`驗證碼剛剛已發送，請在 ${otpCooldown} 秒後再試。`);
            return;
        }
        const trimmed = email.trim();
        if (!EMAIL_RE.test(trimmed)) {
            setAuthError('請輸入有效的電郵地址。');
            return;
        }
        actionLockRef.current = true;
        setAuthBusy(true);
        try {
            const res = await sendEmailLoginOtp(trimmed);
            setOtpSentTo(trimmed);
            setOtpStep('otp');
            setOtpCooldown(res.cooldownSeconds);
            flashToast(`驗證碼已發送至 ${trimmed}`);
        } catch (err) {
            if (err instanceof SyncApiError && err.status === 429 && err.retryAfterSeconds) {
                setOtpCooldown(err.retryAfterSeconds);
            }
            setAuthError(formatAuthErrorMessage(err, '發送驗證碼失敗，請稍後再試。'));
        } finally {
            actionLockRef.current = false;
            setAuthBusy(false);
        }
    };

    const handleVerifyOtp = async () => {
        if (actionLockRef.current || authBusy) return;
        setAuthError(null);
        const code = otpCode.replace(/\D/g, '').trim();
        if (code.length !== 6) {
            setAuthError('請輸入完整的 6 位數字驗證碼。');
            return;
        }
        actionLockRef.current = true;
        setAuthBusy(true);
        try {
            const res = await signInWithEmailOtp(email.trim(), code);
            const signedInUser = res.user ?? (await fetchAuthSession())?.user;
            if (!signedInUser) {
                throw new Error('登入驗證成功但未能讀取賬戶資訊，請重試。');
            }
            await finalizeUserSignIn(signedInUser, true);
            flashToast('已成功登入');
        } catch (err) {
            setAuthError(formatAuthErrorMessage(err, '驗證碼無效或已過期，請重新輸入。'));
        } finally {
            actionLockRef.current = false;
            setAuthBusy(false);
        }
    };

    const handleAccountSwitchChoice = async (choice: 'merge' | 'clear' | 'cancel') => {
        if (!pendingSwitchUser || switchBusy) return;
        setSwitchBusy(true);
        try {
            if (choice === 'cancel') {
                await signOutAccount();
                setPendingSwitchUser(null);
                setUser(null);
                flashToast('已取消切換賬戶，本機資料保持不變');
                return;
            }
            try {
                await submitPrivacyConsent(localStore.getDeviceId(), PRIVACY_CONSENT_VERSION);
            } catch {
                // 不阻斷主流程
            }
            await syncEngine.completeAccountSwitch(pendingSwitchUser.id, choice);
            setUser(pendingSwitchUser);
            setPendingSwitchUser(null);
            setMergeNotice(
                choice === 'merge'
                    ? '已將本機原有資料合併至新賬戶並完成同步。'
                    : '已清空本機舊資料並載入新賬戶的雲端資料。'
            );
            await loadDevices();
            flashToast('已切換並同步新賬戶');
        } catch (err) {
            flashToast(err instanceof Error ? err.message : '切換賬戶失敗，請稍後再試');
        } finally {
            setSwitchBusy(false);
        }
    };

    const handleSignOut = async () => {
        if (actionLockRef.current || govBusy) return;
        const pendingNote =
            syncStatus.pendingCount > 0
                ? `目前尚有 ${syncStatus.pendingCount} 項本機變更尚未上傳到雲端；退出登入後這些資料仍會完整保留在本機，下次重新登入同一賬戶時會繼續同步。`
                : '退出登入後，這台裝置上的所有個人檔案、健康紀錄與對話都會完整保留，你仍可離線使用全部功能。';
        const ok = await appConfirm(pendingNote, {
            title: '確認退出登入？',
            confirmLabel: '退出登入',
            cancelLabel: '取消',
        });
        if (!ok) return;
        actionLockRef.current = true;
        setGovBusy(true);
        try {
            await signOutAccount();
            syncEngine.onLoggedOut();
            setUser(null);
            setDevices([]);
            setMergeNotice(null);
            flashToast('已退出登入，本機資料已保留');
        } finally {
            actionLockRef.current = false;
            setGovBusy(false);
        }
    };

    const handleSaveAlias = async () => {
        if (!editingAliasDev || govBusy) return;
        setGovBusy(true);
        try {
            const updated = await updateDeviceAlias(
                localStore.getDeviceId(),
                editingAliasDev.device_id,
                aliasDraft
            );
            setDevices((prev) => prev.map((d) => (d.device_id === updated.device_id ? updated : d)));
            setEditingAliasDev(null);
            setAliasDraft('');
            flashToast('已更新裝置名稱');
        } catch (err) {
            flashToast(err instanceof Error ? err.message : '更新裝置名稱失敗，請稍後再試');
        } finally {
            setGovBusy(false);
        }
    };

    const executeRemoveDevice = async (dev: DeviceItem, wipeLocal: boolean) => {
        setGovBusy(true);
        try {
            await revokeDeviceById(localStore.getDeviceId(), dev.device_id, { wipeLocal });
            setDevices((prev) => prev.filter((d) => d.device_id !== dev.device_id));
            setRemovingDev(null);
            flashToast(
                wipeLocal
                    ? '已標記遺失：該裝置下次連網時會自動清除本機紀錄'
                    : '已斷開該裝置的雲端備份'
            );
        } catch (err) {
            flashToast(err instanceof Error ? err.message : '移除裝置失敗，請稍後再試');
        } finally {
            setGovBusy(false);
        }
    };

    const handleResetLocalOnly = async () => {
        const ok = await appConfirm(
            '只會清除這台裝置上的本機資料並退出登入，不會刪除雲端與其他裝置上的資料。',
            { title: '僅重置本機資料？', confirmLabel: '確認清除本機', cancelLabel: '取消', tone: 'danger' }
        );
        if (!ok) return;
        setGovBusy(true);
        try {
            if (user) {
                await signOutAccount();
                syncEngine.onLoggedOut();
            }
            localStore.clearLocalAccountData();
            await safeReload();
        } finally {
            setGovBusy(false);
        }
    };

    const handleResetAllCloud = () => {
        setDangerEmailInput('');
        setDangerVerify('wipe_cloud');
    };

    const handleDeleteAccount = () => {
        if (actionLockRef.current || govBusy) return;
        setDangerEmailInput('');
        setDangerVerify('delete_account');
    };

    const executeDangerVerifiedAction = async () => {
        if (!dangerVerify || !user || govBusy) return;
        if (dangerEmailInput.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
            flashToast('輸入的電郵地址與目前賬戶不符，請核對後再試');
            return;
        }
        actionLockRef.current = true;
        setGovBusy(true);
        try {
            if (dangerVerify === 'wipe_cloud') {
                const res = await wipeCloudAccountData(localStore.getDeviceId());
                syncEngine.onCloudDataWiped(res.account_wipe_epoch, res.latest_seq);
                setDangerVerify(null);
                flashToast('已清空雲端與本機賬戶資料');
            } else {
                await deleteCloudAccount(localStore.getDeviceId());
                syncEngine.onAccountDeleted();
                setDangerVerify(null);
                setUser(null);
                setDevices([]);
                setHistoryItems([]);
                setMergeNotice(null);
                flashToast('雲端賬戶已註銷，本機資料已保留');
            }
        } catch (err) {
            flashToast(formatAuthErrorMessage(err, '操作失敗，請稍後再試'));
        } finally {
            actionLockRef.current = false;
            setGovBusy(false);
        }
    };

    const badge = statusBadgeLabel(syncStatus);

    return (
        <>
        <PageLayer onClose={onClose} label="賬戶與同步" className="profile-scope acct-page">
            {({ back }) => (
                <div className="ds-ref-page-scroll">
                    <SubPageHeader title="賬戶與同步" onBack={back} />
                    <div className="acct-content" data-verify="account-sync-page">
                        {loadingSession ? (
                            <section className="acct-card">
                                <p className="acct-muted">正在讀取賬戶狀態…</p>
                            </section>
                        ) : syncDisabledByServer ? (
                            <section className="acct-card" data-verify="sync-disabled-card">
                                <div className="acct-intro-head">
                                    <span className="acct-icon-pill acct-tint-sky" aria-hidden="true">
                                        <CloudOff width={24} height={24} />
                                    </span>
                                    <div>
                                        <h2 className="acct-card-title">雲端同步服務目前暫未開啟</h2>
                                        <p className="acct-muted">
                                            你的個人檔案、血糖與糖化紀錄及對話均安全保存在本機，可繼續完整使用全部功能。待雲端服務重新開啟後再回來登入或同步即可。
                                        </p>
                                    </div>
                                </div>
                            </section>
                        ) : !user ? (
                            <>
                                {/* D-10：不登入也可完整使用 */}
                                <section className="acct-card acct-intro-card">
                                    <div className="acct-intro-head">
                                        <span className="acct-icon-pill acct-tint-sky" aria-hidden="true">
                                            <Cloud width={24} height={24} />
                                        </span>
                                        <div>
                                            <h2 className="acct-card-title">跨裝置同步你的健康紀錄</h2>
                                            <p className="acct-muted">
                                                不登入也能使用糖友導航的全部功能。登入後，你的健康檔案、血糖與糖化紀錄會在多台裝置間自動同步，首次登入會自動合併本機資料。
                                            </p>
                                        </div>
                                    </div>
                                </section>

                                {/* I-04：未登入也可一鍵匯出/還原本機備份檔案 */}
                                <LocalBackupCard />

                                {/* D-08：Google 登入 + 郵箱 6 位驗證碼登入 */}
                                <section className="acct-card" aria-label="登入方式">
                                    <h2 className="acct-card-title">選擇登入方式</h2>

                                    {authError && (
                                        <div className="acct-error-box" role="alert" data-verify="auth-error">
                                            {authError}
                                        </div>
                                    )}

                                    {supportsGoogle && (<Button
                                        variant="primary"
                                        fullWidth
                                        disabled={authBusy}
                                        onClick={() => void handleGoogleLogin()}
                                        data-verify="login-google-btn"
                                    >
                                        使用 Google 賬戶登入
                                    </Button>)}

                                    {supportsApple && (<Button
                                        variant="secondary"
                                        fullWidth
                                        disabled={authBusy}
                                        onClick={() => void handleAppleLogin()}
                                        data-verify="login-apple-btn"
                                    >
                                        使用 Apple 登入
                                    </Button>)}

                                    <div className="acct-divider">
                                        <span>或使用郵箱驗證碼登入</span>
                                    </div>

                                    {otpStep === 'email' ? (
                                        <div className="acct-form-stack" data-verify="otp-email-step">
                                            <Field
                                                id="acct-email-input"
                                                label="電郵地址"
                                                type="email"
                                                inputMode="email"
                                                autoComplete="email"
                                                placeholder="例如：name@example.com"
                                                value={email}
                                                onChange={(e) => setEmail(e.target.value)}
                                                data-verify="login-email-input"
                                            />
                                            <Button
                                                variant="secondary"
                                                fullWidth
                                                disabled={authBusy || otpCooldown > 0}
                                                onClick={() => void handleSendOtp()}
                                                data-verify="send-otp-btn"
                                            >
                                                <Mail width={18} height={18} aria-hidden="true" />
                                                <span>
                                                    {authBusy
                                                        ? '正在發送…'
                                                        : otpCooldown > 0
                                                            ? `重新發送（${otpCooldown} 秒）`
                                                            : '發送 6 位驗證碼'}
                                                </span>
                                            </Button>
                                        </div>
                                    ) : (
                                        <div className="acct-form-stack" data-verify="otp-code-step">
                                            <div className="acct-otp-sent-banner" role="status" data-verify="otp-sent-banner">
                                                <CheckCircle2 width={18} height={18} aria-hidden="true" />
                                                <span>驗證碼已發送至 <strong>{otpSentTo || email}</strong>，請查收電郵並輸入 6 位數字。</span>
                                            </div>
                                            <div className="acct-otp-target">
                                                <span>收件郵箱：<strong>{otpSentTo || email}</strong></span>
                                                <button
                                                    type="button"
                                                    className="acct-inline-link"
                                                    onClick={() => {
                                                        setOtpStep('email');
                                                        setOtpCode('');
                                                        setAuthError(null);
                                                    }}
                                                >
                                                    更改郵箱
                                                </button>
                                            </div>
                                            <Field
                                                id="acct-otp-input"
                                                label="6 位數字驗證碼（10 分鐘內有效）"
                                                type="text"
                                                inputMode="numeric"
                                                autoComplete="one-time-code"
                                                maxLength={6}
                                                placeholder="請輸入 6 位數字"
                                                value={otpCode}
                                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                                data-verify="login-otp-input"
                                            />
                                            <Button
                                                variant="primary"
                                                fullWidth
                                                disabled={authBusy}
                                                onClick={() => void handleVerifyOtp()}
                                                data-verify="verify-otp-btn"
                                            >
                                                {authBusy ? '正在驗證…' : '驗證並登入'}
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                fullWidth
                                                disabled={authBusy || otpCooldown > 0}
                                                onClick={() => void handleSendOtp()}
                                                data-verify="resend-otp-btn"
                                            >
                                                {otpCooldown > 0 ? `重新發送（${otpCooldown} 秒）` : '重新發送驗證碼'}
                                            </Button>
                                        </div>
                                    )}
                                </section>
                            </>
                        ) : (
                            <>
                                {/* D-11：首次登入自動合併提示 */}
                                {restoreOutcome === 'empty' && (
                            <div
                                role="status"
                                data-verify="account-empty-restore-warning"
                                style={{
                                    borderRadius: 16,
                                    border: '1px solid #f59e0b',
                                    background: '#fffbeb',
                                    padding: '16px 18px',
                                    display: 'grid',
                                    gap: 10,
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 15, color: '#92400e' }}>
                                    <AlertTriangle width={18} height={18} aria-hidden="true" />
                                    這個賬戶目前未有雲端紀錄
                                </div>
                                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: '#78350f' }}>
                                    如果你是換新手機來取回舊紀錄，會不會是之前用了另一個郵箱或 Google 賬號？你可以立即退出並改用另一個賬戶嘗試。
                                </p>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                    <Button
                                        variant="secondary"
                                       
                                        onClick={async () => {
                                            setRestoreOutcome('none');
                                            try { await signOutAccount(); } catch { /* ignore */ }
                                            syncEngine.onLoggedOut();
                                            setUser(null);
                                            setDevices([]);
                                        }}
                                    >
                                        退出並改用其他賬戶
                                    </Button>
                                    <Button variant="ghost" onClick={() => setRestoreOutcome('none')}>
                                        這是新賬戶，繼續使用
                                    </Button>
                                </div>
                            </div>
                        )}
                        {restoreOutcome === 'restored' && (
                            <div
                                role="status"
                                data-verify="account-restore-success"
                                style={{
                                    borderRadius: 16,
                                    border: '1px solid #10b981',
                                    background: '#ecfdf5',
                                    padding: '16px 18px',
                                    display: 'grid',
                                    gap: 10,
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 15, color: '#065f46' }}>
                                    <CheckCircle2 width={18} height={18} aria-hidden="true" />
                                    已成功取回你的健康紀錄
                                </div>
                                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: '#047857' }}>
                                    你的血糖紀錄、個人資料及藥物清單已同步到這部手機，隨時可以開始使用。
                                </p>
                                {onGoHome && (
                                    <div>
                                        <Button variant="primary" onClick={onGoHome}>
                                            返回首頁查看紀錄
                                        </Button>
                                    </div>
                                )}
                            </div>
                        )}
                        {mergeNotice && (
                                    <section className="acct-notice-card" role="status" data-verify="first-merge-notice">
                                        <CheckCircle2 width={20} height={20} aria-hidden="true" />
                                        <div className="acct-notice-copy">
                                            <p>{mergeNotice}</p>
                                            <button type="button" className="acct-inline-link" onClick={() => setMergeNotice(null)}>
                                                知道了
                                            </button>
                                        </div>
                                    </section>
                                )}

                                {/* D-03：衝突待處理入口 */}
                                {syncStatus.conflicts.length > 0 && (
                                    <section className="acct-conflict-card" data-verify="settings-conflict-banner">
                                        <div className="acct-conflict-card-head">
                                            <AlertTriangle width={22} height={22} aria-hidden="true" />
                                            <div>
                                                <h2 className="acct-card-title">有 {syncStatus.conflicts.length} 項資料衝突待選擇</h2>
                                                <p className="acct-muted">
                                                    同一欄位在兩台裝置上同時修改過，我們未自動覆蓋，請由你決定保留哪一版。
                                                </p>
                                            </div>
                                        </div>
                                        <Button variant="primary" fullWidth onClick={onOpenConflicts} data-verify="settings-open-conflicts">
                                            立即選擇保留版本
                                        </Button>
                                    </section>
                                )}

                                {/* 賬戶資訊與同步狀態 */}
                                <section className="acct-card" aria-label="賬戶資訊與同步狀態">
                                    <div className="acct-user-head">
                                        <span className="acct-avatar" aria-hidden="true">
                                            {(user.email || '糖')[0].toUpperCase()}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <div className="acct-user-email" data-verify="account-email">{user.email}</div>
                                            <div className="acct-status-line">
                                                <span className={`acct-badge acct-badge-${badge.tone}`} data-verify="sync-status-badge">
                                                    {syncStatus.state === 'SYNC_PAUSED_BY_FLAG' ? (
                                                        <CloudOff width={14} height={14} aria-hidden="true" />
                                                    ) : (
                                                        <Cloud width={14} height={14} aria-hidden="true" />
                                                    )}
                                                    <span>{badge.text}</span>
                                                </span>
                                                <span className="acct-sync-time">上次同步：{formatSyncTime(syncStatus.lastSyncAt)}</span>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="acct-btn-row">
                                        <Button
                                            variant="secondary"
                                            fullWidth
                                            disabled={syncStatus.isSyncing || govBusy}
                                            onClick={() => void syncEngine.syncNow({ force: true })}
                                            data-verify="sync-now-btn"
                                        >
                                            <RefreshCw width={18} height={18} aria-hidden="true" />
                                            <span>{syncStatus.isSyncing ? '同步中…' : '立即同步'}</span>
                                        </Button>
                                        <Button
                                            variant="secondary"
                                            fullWidth
                                            disabled={govBusy}
                                            onClick={() => void handleSignOut()}
                                            data-verify="sign-out-btn"
                                        >
                                            <LogOut width={18} height={18} aria-hidden="true" />
                                            <span>退出登入</span>
                                        </Button>
                                    </div>
                                    <p className="acct-footnote">退出登入只斷開雲端同步，本機資料會完整保留。</p>
                                </section>

                                {/* D-12：已登入裝置列表與移除 */}
                                <section className="acct-card" aria-label="已登入裝置" data-verify="devices-section">
                                    <div className="acct-section-head">
                                        <h2 className="acct-card-title">已登入裝置（{devices.length}）</h2>
                                        <button type="button" className="acct-inline-link" onClick={() => void loadDevices()} disabled={loadingDevices}>
                                            {loadingDevices ? '更新中…' : '重新整理'}
                                        </button>
                                    </div>
                                    {devices.length === 0 ? (
                                        <p className="acct-muted">暫無已登記裝置。</p>
                                    ) : (
                                        <div className="acct-device-list">
                                            {devices.map((dev) => (
                                                <div key={dev.device_id} className="acct-device-row" data-verify="device-row">
                                                    <span className="acct-device-icon" aria-hidden="true">
                                                        {/ios|android/i.test(dev.platform) ? (
                                                            <Smartphone width={20} height={20} />
                                                        ) : (
                                                            <Laptop width={20} height={20} />
                                                        )}
                                                    </span>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="acct-device-name">
                                                            <span>{dev.device_alias || dev.device_name}</span>
                                                            {dev.is_current && <span className="acct-current-tag">本機</span>}
                                                        </div>
                                                        <p className="acct-device-meta">
                                                            {dev.platform} · 上次同步：{formatSyncTime(dev.last_sync_at)}
                                                        </p>
                                                    </div>
                                                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                                                        <button
                                                            type="button"
                                                            className="acct-inline-link"
                                                            disabled={govBusy}
                                                            onClick={() => {
                                                                setEditingAliasDev(dev);
                                                                setAliasDraft(dev.device_alias || dev.device_name);
                                                            }}
                                                            data-verify="edit-device-alias-btn"
                                                            aria-label="修改裝置名稱"
                                                        >
                                                            <Pencil width={15} height={15} aria-hidden="true" />
                                                            <span>改名</span>
                                                        </button>
                                                        {!dev.is_current && (
                                                            <button
                                                                type="button"
                                                                className="acct-remove-btn"
                                                                disabled={govBusy}
                                                                onClick={() => setRemovingDev(dev)}
                                                                data-verify="remove-device-btn"
                                                            >
                                                                移除
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    <p className="acct-footnote">移除裝置後，對方會退出登入，但本機資料不會被刪除。</p>
                                </section>

                                {/* 階段 07（V-04 選 B）：限時只讀照護連結 */}
                                <CaregiverLinksCard />

                                {/* I-04：已登入時同樣支援一鍵匯出/還原本機備份檔案 */}
                                <LocalBackupCard />

                                {/* R-02：30 天自動合併歷史快照（按 V-03 先行） */}
                                <section className="acct-card" aria-label="最近自動合併紀錄" data-verify="sync-history-section">
                                    <div className="acct-section-head">
                                        <h2 className="acct-card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                            <History width={18} height={18} aria-hidden="true" />
                                            最近自動合併快照（30 天內）
                                        </h2>
                                        {historyItems.length > 0 && (
                                            <button
                                                type="button"
                                                className="acct-inline-link"
                                                onClick={() => setShowHistory((v) => !v)}
                                                data-verify="toggle-history-btn"
                                            >
                                                {showHistory ? '收起' : `查看（${historyItems.length}）`}
                                            </button>
                                        )}
                                    </div>
                                    {historyItems.length === 0 ? (
                                        <p className="acct-muted">
                                            多台手機同時修改資料時，系統會自動保留最新紀錄並把舊版本存底 30 天；目前沒有自動覆蓋紀錄。
                                        </p>
                                    ) : showHistory ? (
                                        <div style={{ display: 'grid', gap: 10 }}>
                                            {historyItems.map((item) => (
                                                <div
                                                    key={item.id}
                                                    data-verify="sync-history-item"
                                                    style={{
                                                        borderRadius: 12,
                                                        border: '1px solid var(--c-border, #e5e7eb)',
                                                        padding: '10px 12px',
                                                        fontSize: 13,
                                                        lineHeight: 1.5,
                                                        display: 'grid',
                                                        gap: 4,
                                                    }}
                                                >
                                                    <div style={{ fontWeight: 600 }}>
                                                        {HISTORY_FIELD_LABELS[item.field_key] || item.field_key} · {formatSyncTime(item.created_at)}
                                                    </div>
                                                    <div style={{ color: 'var(--c-ink-2, #4b5563)' }}>
                                                        原紀錄：{typeof item.previous_value === 'string' ? item.previous_value : JSON.stringify(item.previous_value)}
                                                    </div>
                                                    <div style={{ color: '#0f766e' }}>
                                                        現保留：{typeof item.next_value === 'string' ? item.next_value : JSON.stringify(item.next_value)}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="acct-muted">
                                            最近 30 天共有 {historyItems.length} 筆自動合併快照，點擊右上角「查看」即可核對舊紀錄。
                                        </p>
                                    )}
                                </section>

                                {/* D-02：私隱與條款 */}
                                <section className="acct-card" aria-label="私隱與同步條款">
                                    <h2 className="acct-card-title">私隱與同步條款</h2>
                                    <p className="acct-muted">
                                        已同意版本：{PRIVACY_CONSENT_DISPLAY_VERSION}（香港 PDPO 合規）
                                    </p>
                                    <button
                                        type="button"
                                        className="acct-link-btn"
                                        onClick={() => setPrivacySheetOpen(true)}
                                    >
                                        <ShieldCheck width={18} height={18} aria-hidden="true" />
                                        <span>查看私隱政策與雲端同步條款</span>
                                    </button>
                                </section>

                                {/* D-07：兩種重置入口 */}
                                <section className="acct-card" aria-label="資料重置" data-verify="reset-options-section">
                                    <h2 className="acct-card-title">資料重置</h2>
                                    <div className="acct-reset-item">
                                        <p className="acct-muted">
                                            <strong>僅重置本機資料</strong>：只清除這台裝置的本地資料並退出登入，雲端與其他裝置不受影響。
                                        </p>
                                        <Button
                                            variant="secondary"
                                            fullWidth
                                            disabled={govBusy}
                                            onClick={() => void handleResetLocalOnly()}
                                            data-verify="reset-local-only-btn"
                                        >
                                            <Trash2 width={18} height={18} aria-hidden="true" />
                                            <span>僅重置本機資料</span>
                                        </Button>
                                    </div>
                                    <div className="acct-reset-item">
                                        <p className="acct-muted">
                                            <strong>重置賬戶所有資料</strong>：永久清空雲端資料，並同步清空所有已登入裝置上的紀錄。
                                        </p>
                                        <Button
                                            variant="danger"
                                            fullWidth
                                            disabled={govBusy}
                                            onClick={() => void handleResetAllCloud()}
                                            data-verify="reset-cloud-all-btn"
                                        >
                                            <Trash2 width={18} height={18} aria-hidden="true" />
                                            <span>重置賬戶所有資料（含雲端）</span>
                                        </Button>
                                    </div>
                                </section>

                                {/* D-17：註銷賬戶（只刪雲端，保留本機） */}
                                <section className="acct-card acct-danger-card" aria-label="註銷賬戶" data-verify="delete-account-section">
                                    <h2 className="acct-card-title">註銷雲端賬戶</h2>
                                    <p className="acct-muted">
                                        註銷後會永久刪除雲端賬戶與所有雲端同步資料，但這台裝置上的本機資料會完整保留。
                                    </p>
                                    <Button
                                        variant="danger"
                                        fullWidth
                                        disabled={govBusy}
                                        onClick={() => void handleDeleteAccount()}
                                        data-verify="delete-account-btn"
                                    >
                                        <UserX width={18} height={18} aria-hidden="true" />
                                        <span>註銷賬戶（僅刪雲端）</span>
                                    </Button>
                                </section>
                            </>
                        )}
                    </div>

                    {/* D-02 私隱條款摘要彈窗（與 public/privacy.html 的條款全文須保持同步修改） */}
                    <BottomSheet
                        open={privacySheetOpen}
                        onClose={() => setPrivacySheetOpen(false)}
                        title="私隱政策與雲端同步條款"
                        hint="版本：v1.3-20261225 · 依循香港《個人資料（私隱）條例》（PDPO）"
                    >
                        <div className="acct-sheet-body acct-privacy-body">
                            <p>1. <strong>自願使用</strong>：你不登入也可完整使用糖友導航；只有在你主動登入後，資料才會上傳至雲端進行跨裝置同步。</p>
                            <p>2. <strong>同步範圍</strong>：個人健康檔案、血糖與糖化紀錄、諮詢對話、覆診狀態與設定進度會跟隨賬戶同步；字體大小等介面偏好僅保存在各台裝置本機。</p>
                            <p>3. <strong>儲存與安全</strong>：雲端資料存放於受存取控制的亞太區雲端資料庫（Cloudflare D1），全程 HTTPS 加密傳輸，嚴格按賬戶隔離。</p>
                            <p>4. <strong>你的控制權與查閱權（PDPO DPP6）</strong>：無論是否登入，你均可隨時在本頁一鍵匯出完整本機備份檔案；登入後可隨時斷開裝置或對遺失手機發出「下次連網自動清除本機紀錄」指令（離線狀態下無法物理攔截），亦可隨時清空雲端或註銷雲端賬戶（本機資料完整保留）。</p>
                    <p>5. <strong>資料保留期限（PDPO DPP2）</strong>：雲端資料僅於賬戶有效期間保存；已刪除的血糖／糖化軟刪除紀錄將於 90 天後自動永久清理，自動合併歷史快照將於 30 天後自動清理；註銷賬戶後所有雲端資料立即永久刪除。</p>
                    <p>6. <strong>限時只讀照護連結（選用）</strong>：登入後你可主動產生限時只讀連結分享給家人（預設 24 小時、最長 7 天自動失效，亦可隨時一鍵撤銷）。該連結僅顯示近 30 天血糖、糖化、用藥、病症與覆診問題摘要，不含賬戶郵箱、裝置清單與 AI 問診對話；服務端僅保存隨機令牌雜湊值及查看次數／最後查看時間。任何持有有效連結的人於有效期內均可只讀查閱，請只傳送予信任的家人。</p>
                            <p>7. <strong>使用 Apple 登入（iOS App）</strong>：iOS App 將提供「使用 Apple 登入」（網頁版不提供）。若你選擇「隱藏我的電子郵件」，Apple 會提供一個私密轉寄電郵地址，我們只會用它來識別你的賬戶及向你發送與服務相關的電郵；註銷賬戶時，我們會向 Apple 申請撤銷此登入授權。</p>
                            <p>8. <strong>第三方 AI 處理（Google Gemini）</strong>：當你使用「問 AI」、語音轉寫或藥盒拍照等 AI 功能時，你輸入的問題文字、相關的個人檔案摘要、血糖紀錄或你上傳的相片／錄音，會經加密傳輸至 Google 的 Gemini AI 服務，用以生成參考回覆或辨識結果。這些內容只用於提供該次 AI 功能，不會用於廣告或跨 App 追蹤，也不會出售。AI 生成的內容僅供參考，不能代替醫生的專業意見。</p>
                            <Button variant="primary" fullWidth onClick={() => setPrivacySheetOpen(false)}>
                                我明白了
                            </Button>
                        </div>
                    </BottomSheet>

                    {/* D-16 跨賬號切換三分支彈窗 */}
                    <AccountSwitchSheet
                        open={pendingSwitchUser !== null}
                        targetEmail={pendingSwitchUser?.email ?? ''}
                        busy={switchBusy}
                        onChoose={(c) => void handleAccountSwitchChoice(c)}
                    />
                </div>
            )}
        </PageLayer>
            {/* I-03：動作觸發一步私隱確認層 */}
            <PrivacyConsentSheet
                open={pendingConsentAction !== null}
                onClose={() => setPendingConsentAction(null)}
                onViewFullPolicy={() => setPrivacySheetOpen(true)}
                onConfirm={() => {
                    const action = pendingConsentAction;
                    setPendingConsentAction(null);
                    setPrivacyAgreed(true);
                    setAgreedPrivacyVersion(PRIVACY_CONSENT_VERSION);
                    if (action === 'google') void handleGoogleLogin(true);
                    if (action === 'apple') void handleAppleLogin(true);
                    if (action === 'otp') void handleSendOtp(true);
                }}
            />

            {/* I-06：裝置起別名彈層 */}
            <BottomSheet
                open={editingAliasDev !== null}
                onClose={() => setEditingAliasDev(null)}
                title="替這部裝置起個易記名稱"
                data-verify="device-alias-sheet"
            >
                <div style={{ display: 'grid', gap: 14, padding: '4px 0 8px' }}>
                    <Field
                        id="device-alias-input"
                        label="裝置名稱（例如：爸爸的 iPhone、女兒的手機）"
                        type="text"
                        maxLength={40}
                        value={aliasDraft}
                        onChange={(e) => setAliasDraft(e.target.value)}
                        data-verify="device-alias-input"
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                        <Button variant="primary" disabled={govBusy} data-verify="device-alias-save" onClick={() => void handleSaveAlias()}>
                            儲存名稱
                        </Button>
                        <Button variant="ghost" onClick={() => setEditingAliasDev(null)}>
                            取消
                        </Button>
                    </div>
                </div>
            </BottomSheet>

            {/* I-06：移除裝置（區分普通斷開與手機遺失遠程清除） */}
            <BottomSheet
                open={removingDev !== null}
                onClose={() => setRemovingDev(null)}
                title={`移除「${removingDev?.device_alias || removingDev?.device_name || ''}」`}
                data-verify="device-remove-sheet"
            >
                {removingDev && (
                    <div style={{ display: 'grid', gap: 14, padding: '4px 0 8px' }}>
                        <div style={{ display: 'grid', gap: 8 }}>
                            <Button
                                variant="secondary"
                                fullWidth
                                disabled={govBusy}
                                data-verify="device-remove-normal"
                                onClick={() => void executeRemoveDevice(removingDev, false)}
                            >
                                普通斷開（保留對方本機紀錄）
                            </Button>
                            <Button
                                variant="danger"
                                fullWidth
                                disabled={govBusy}
                                data-verify="device-remove-wipe"
                                onClick={() => void executeRemoveDevice(removingDev, true)}
                            >
                                手機遺失：下次連網時自動清除本機紀錄
                            </Button>
                        </div>
                        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: 'var(--c-ink-2, #4b5563)' }}>
                            溫馨提示：「自動清除本機紀錄」會在該遺失手機下次連網打開本應用時立即生效；若手機一直處於離線狀態且未設系統鎖屏密碼，網頁應用無法在物理層面攔截離線讀取。
                        </p>
                        <Button variant="ghost" fullWidth onClick={() => setRemovingDev(null)}>
                            取消
                        </Button>
                    </div>
                )}
            </BottomSheet>

            {/* I-06：高危操作（清空雲端／註銷賬戶）輸入電郵二次核驗 */}
            <BottomSheet
                open={dangerVerify !== null}
                onClose={() => setDangerVerify(null)}
                title={dangerVerify === 'wipe_cloud' ? '確認清空雲端與所有裝置資料？' : '確認永久註銷雲端賬戶？'}
                data-verify="danger-email-verify-sheet"
            >
                <div style={{ display: 'grid', gap: 14, padding: '4px 0 8px' }}>
                    <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: 'var(--c-ink-1, #1f2937)' }}>
                        {dangerVerify === 'wipe_cloud'
                            ? '此操作會永久清空雲端上的所有健康檔案、血糖與糖化紀錄及對話，並讓所有已登入裝置同步清空，無法復原。'
                            : '註銷後會永久刪除你的雲端賬戶與所有雲端同步資料，無法復原；這部手機上的本機紀錄會為你保留。'}
                    </p>
                    <Field
                        id="danger-verify-email"
                        label={`為防止誤觸，請輸入你的電郵地址（${user?.email || ''}）以確認`}
                        type="email"
                        placeholder={user?.email || ''}
                        value={dangerEmailInput}
                        onChange={(e) => setDangerEmailInput(e.target.value)}
                        data-verify="danger-verify-email-input"
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                        <Button
                            variant="danger"
                            disabled={govBusy || !dangerEmailInput.trim()}
                            data-verify="danger-verify-confirm-btn"
                            onClick={() => void executeDangerVerifiedAction()}
                        >
                            {govBusy ? '處理中…' : dangerVerify === 'wipe_cloud' ? '確認清空雲端資料' : '永久註銷雲端賬戶'}
                        </Button>
                        <Button variant="ghost" onClick={() => setDangerVerify(null)}>
                            返回取消
                        </Button>
                    </div>
                </div>
            </BottomSheet>
        
        </>
    );
};
