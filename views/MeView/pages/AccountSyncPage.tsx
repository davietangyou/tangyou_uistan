/**
 * 賬戶與同步設定頁（第四期可點擊原型 · P-05，對齊 D-02/D-03/D-06/D-07/D-08/D-10/D-11/D-12/D-15/D-16/D-17）。
 * 嚴格沿用既有 PageLayer / SubPageHeader / Button / Field / BottomSheet / appConfirm 設計語言，
 * 繁體中文介面，完整兼容大字體模式。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    Cloud,
    CloudOff,
    Laptop,
    LogOut,
    Mail,
    RefreshCw,
    ShieldCheck,
    Smartphone,
    Trash2,
    UserX,
} from 'lucide-react';
import { appConfirm, BottomSheet, Button, Field, flashToast } from '../../../components/ui';
import { localStore } from '../../../domain';
import {
    deleteCloudAccount,
    fetchAuthSession,
    fetchDeviceList,
    formatAuthErrorMessage,
    probeAuthSession,
    PRIVACY_CONSENT_VERSION,
    revokeDeviceById,
    sendEmailLoginOtp,
    signInWithEmailOtp,
    signOutAccount,
    startGoogleSignIn,
    submitPrivacyConsent,
    wipeCloudAccountData,
    type AuthUser,
    type DeviceItem,
} from '../../../services/authApi';
import { SyncApiError } from '../../../services/syncApi';
import { syncEngine, type SyncEngineStatus } from '../../../services/syncEngine';
import { PageLayer } from './PageLayer';
import { SubPageHeader } from './AboutPage';
import { AccountSwitchSheet } from './AccountSwitchSheet';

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
        return { text: '雲端同步暫未開啟', tone: 'muted' };
    }
    if (status.conflicts.length > 0) {
        return { text: `有 ${status.conflicts.length} 項衝突待選擇`, tone: 'warn' };
    }
    if (status.isSyncing || status.state === 'MERGING') {
        return { text: '正在同步…', tone: 'muted' };
    }
    if (status.pendingCount > 0) {
        return { text: `待同步 ${status.pendingCount} 項`, tone: 'warn' };
    }
    return { text: '已同步', tone: 'ok' };
}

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

    // 登入表單狀態
    const [privacyAgreed, setPrivacyAgreed] = useState(false);
    const [privacyHighlight, setPrivacyHighlight] = useState(false);
    const [privacySheetOpen, setPrivacySheetOpen] = useState(false);
    const privacyCardRef = useRef<HTMLElement | null>(null);
    const privacyCheckboxRef = useRef<HTMLInputElement | null>(null);
    const [email, setEmail] = useState('');
    const [otpStep, setOtpStep] = useState<'email' | 'otp'>('email');
    const [otpCode, setOtpCode] = useState('');
    const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
    const [otpCooldown, setOtpCooldown] = useState(0);
    const [authBusy, setAuthBusy] = useState(false);
    const [authError, setAuthError] = useState<string | null>(null);

    const promptPrivacyConsent = () => {
        setAuthError('請先勾選上方「私隱政策與雲端同步條款」再繼續。');
        setPrivacyHighlight(true);
        privacyCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        privacyCheckboxRef.current?.focus({ preventScroll: true });
    };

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
            const list = await fetchDeviceList(localStore.getDeviceId());
            setDevices(list);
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

    const handleGoogleLogin = async () => {
        if (actionLockRef.current || authBusy) return;
        setAuthError(null);
        if (!privacyAgreed) {
            promptPrivacyConsent();
            return;
        }
        actionLockRef.current = true;
        setAuthBusy(true);
        try {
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

    const handleSendOtp = async () => {
        if (actionLockRef.current || authBusy) return;
        setAuthError(null);
        if (!privacyAgreed) {
            promptPrivacyConsent();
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

    const handleRemoveDevice = async (dev: DeviceItem) => {
        const ok = await appConfirm(
            `移除「${dev.device_alias || dev.device_name}」後，該裝置會立即退出登入並停止同步，但其本機資料會完整保留。`,
            { title: '移除這台裝置？', confirmLabel: '確認移除', cancelLabel: '取消', tone: 'danger' }
        );
        if (!ok) return;
        setGovBusy(true);
        try {
            await revokeDeviceById(localStore.getDeviceId(), dev.device_id);
            setDevices((prev) => prev.filter((d) => d.device_id !== dev.device_id));
            flashToast('已移除該裝置');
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
            window.location.reload();
        } finally {
            setGovBusy(false);
        }
    };

    const handleResetAllCloud = async () => {
        const ok = await appConfirm(
            '此操作會永久清空雲端上的所有健康檔案、血糖與糖化紀錄及對話，並讓所有已登入裝置同步清空，無法復原。',
            { title: '重置賬戶所有資料？', confirmLabel: '確認清空雲端與所有裝置', cancelLabel: '取消', tone: 'danger' }
        );
        if (!ok) return;
        setGovBusy(true);
        try {
            const res = await wipeCloudAccountData(localStore.getDeviceId());
            syncEngine.onCloudDataWiped(res.account_wipe_epoch, res.latest_seq);
            flashToast('已清空雲端與本機賬戶資料');
        } catch (err) {
            flashToast(err instanceof Error ? err.message : '重置賬戶資料失敗，請稍後再試');
        } finally {
            setGovBusy(false);
        }
    };

    const handleDeleteAccount = async () => {
        if (actionLockRef.current || govBusy) return;
        const step1 = await appConfirm(
            `註銷賬戶（${user?.email || ''}）後會永久刪除你的雲端賬戶與所有雲端同步資料，但這台裝置上的本機資料會完整保留，你仍可繼續以未登入模式使用。`,
            { title: '確認註銷雲端賬戶？', confirmLabel: '下一步：最終確認', cancelLabel: '取消', tone: 'danger' }
        );
        if (!step1) return;
        const step2 = await appConfirm(
            '此操作無法復原，所有雲端健康資料與裝置綁定將立即永久清除（本機資料仍保留）。確定要繼續註銷嗎？',
            { title: '最終確認註銷賬戶', confirmLabel: '永久註銷雲端賬戶', cancelLabel: '返回取消', tone: 'danger' }
        );
        if (!step2) return;
        actionLockRef.current = true;
        setGovBusy(true);
        try {
            await deleteCloudAccount(localStore.getDeviceId());
            syncEngine.onAccountDeleted();
            setUser(null);
            setDevices([]);
            setMergeNotice(null);
            flashToast('雲端賬戶已註銷，本機資料已保留');
        } catch (err) {
            flashToast(formatAuthErrorMessage(err, '註銷賬戶失敗，請稍後再試'));
        } finally {
            actionLockRef.current = false;
            setGovBusy(false);
        }
    };

    const badge = statusBadgeLabel(syncStatus);

    return (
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

                                {/* D-02：私隱政策與雲端同步條款同意入口 */}
                                <section
                                    ref={privacyCardRef}
                                    className={`acct-card${privacyHighlight ? ' acct-consent-highlight' : ''}`}
                                    aria-label="私隱同意"
                                    data-verify="privacy-consent-card"
                                >
                                    <label className="acct-consent-row" data-verify="privacy-consent-label">
                                        <input
                                            ref={privacyCheckboxRef}
                                            type="checkbox"
                                            className="acct-checkbox"
                                            checked={privacyAgreed}
                                            onChange={(e) => {
                                                setPrivacyAgreed(e.target.checked);
                                                if (e.target.checked) {
                                                    setPrivacyHighlight(false);
                                                    setAuthError(null);
                                                }
                                            }}
                                            data-verify="privacy-consent-checkbox"
                                        />
                                        <span className="acct-consent-text">
                                            我已閱讀並同意《私隱政策與雲端同步條款（香港 PDPO）》，授權將我的健康資料加密同步至雲端。
                                        </span>
                                    </label>
                                    <button
                                        type="button"
                                        className="acct-link-btn"
                                        onClick={() => setPrivacySheetOpen(true)}
                                        data-verify="open-privacy-sheet"
                                    >
                                        <ShieldCheck width={18} height={18} aria-hidden="true" />
                                        <span>查看私隱政策與同步條款摘要</span>
                                    </button>
                                </section>

                                {/* D-08：Google 登入 + 郵箱 6 位驗證碼登入 */}
                                <section className="acct-card" aria-label="登入方式">
                                    <h2 className="acct-card-title">選擇登入方式</h2>

                                    {authError && (
                                        <div className="acct-error-box" role="alert" data-verify="auth-error">
                                            {authError}
                                        </div>
                                    )}

                                    <Button
                                        variant="primary"
                                        fullWidth
                                        disabled={authBusy}
                                        onClick={() => void handleGoogleLogin()}
                                        data-verify="login-google-btn"
                                    >
                                        使用 Google 賬戶登入
                                    </Button>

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
                                                    {!dev.is_current && (
                                                        <button
                                                            type="button"
                                                            className="acct-remove-btn"
                                                            disabled={govBusy}
                                                            onClick={() => void handleRemoveDevice(dev)}
                                                            data-verify="remove-device-btn"
                                                        >
                                                            移除
                                                        </button>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    <p className="acct-footnote">移除裝置後，對方會退出登入，但本機資料不會被刪除。</p>
                                </section>

                                {/* D-02：私隱與條款 */}
                                <section className="acct-card" aria-label="私隱與同步條款">
                                    <h2 className="acct-card-title">私隱與同步條款</h2>
                                    <p className="acct-muted">
                                        已同意版本：{user.privacyConsentVersion || PRIVACY_CONSENT_VERSION}（香港 PDPO 合規）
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
                        hint={`版本：${PRIVACY_CONSENT_VERSION} · 依循香港《個人資料（私隱）條例》（PDPO）`}
                    >
                        <div className="acct-sheet-body acct-privacy-body">
                            <p>1. <strong>自願使用</strong>：你不登入也可完整使用糖友導航；只有在你主動登入後，資料才會上傳至雲端進行跨裝置同步。</p>
                            <p>2. <strong>同步範圍</strong>：個人健康檔案、血糖與糖化紀錄、諮詢對話、覆診狀態與設定進度會跟隨賬戶同步；字體大小等介面偏好僅保存在各台裝置本機。</p>
                            <p>3. <strong>儲存與安全</strong>：雲端資料存放於受存取控制的亞太區雲端資料庫（Cloudflare D1），全程 HTTPS 加密傳輸，嚴格按賬戶隔離。</p>
                            <p>4. <strong>你的控制權</strong>：你可隨時移除已登入裝置、清空雲端所有資料，或註銷雲端賬戶（註銷時僅刪除雲端，本機資料完整保留）。</p>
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
    );
};
