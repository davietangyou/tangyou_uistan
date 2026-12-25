import React, { Suspense, useEffect, useState } from 'react';
import {Layout} from './components/Layout';
import {View} from './utils/types';
import {useAppLogic} from './hooks/useAppLogic';
import {requestOpenAccountSync, syncEngine} from './services/syncEngine';
import {isFrontendSyncEnabled} from './services/syncFeatureFlag';
import {consumeRemoteWipeNotice} from './domain';
import {flashToast} from './components/ui';

// === Components / 全局組件 ===
import {Navigation} from './components/Navigation';
import {ViewRouter} from './components/ViewRouter';
import {AppDialogHost, FlashToastHost} from './components/ui';
import {useTabScrollMemory} from './components/useTabScrollMemory';
import {forgetAllSubPages} from './components/shell/subPageHistory';

const LazyReviewPacketPage = React.lazy(() => import('./review/ReviewPacketPage'));
const LazyCaregiverReadonlyPage = React.lazy(() => import('./views/CaregiverView/CaregiverReadonlyPage'));

function isCaregiverLinkRoute(): boolean {
    if (typeof window === 'undefined' || !isFrontendSyncEnabled()) return false;
    const p = window.location.pathname.replace(/\/+$/, '');
    return p === '/care';
}

type ReviewPacketMode = 'E1' | 'E2' | 'E3' | 'E4' | 'E5' | 'ALL';

function normalizePacketMode(raw: string | null): ReviewPacketMode | null {
    if (!raw) return null;
    const upper = raw.trim().toUpperCase();
    if (upper === 'ALL' || upper === 'E1' || upper === 'E2' || upper === 'E3' || upper === 'E4' || upper === 'E5') {
        return upper;
    }
    return null;
}

function getReviewPacketMode(): ReviewPacketMode | null {
    if (typeof window === 'undefined') return null;
    const fromSearch = normalizePacketMode(new URLSearchParams(window.location.search).get('review_packet'));
    if (fromSearch) return fromSearch;
    const hash = window.location.hash.replace(/^#/, '');
    if (hash) {
        const fromHash = normalizePacketMode(new URLSearchParams(hash).get('review_packet'));
        if (fromHash) return fromHash;
    }
    return null;
}

// 依賴說明：lucide-react 自階段三起由外殼（components/ui/icons.ts）使用。motion 原只被未掛載的 MedicationReminders 使用，該組件已於階段十一刪除；依賴仍列在 package.json（未改動）。

const NormalApp: React.FC = () => {
    // 1. 獲取所有應用狀態和方法
    // useAppLogic 內部整合了 Profile, Glucose, Consult 等所有邏輯
    const logic = useAppLogic();

    // 解構部分需要在 App 層直接使用的狀態
    const {
        view,
        setView,
    } = logic;

    // 每個分頁記住自己的捲動位置（階段十二，原生分頁手感）
    useTabScrollMemory(view);

    // 掛載無頭同步引擎（開關關閉或未登入時零網絡請求，零可見 UI 改動）
    useEffect(() => {
        syncEngine.start();
        if (consumeRemoteWipeNotice()) {
            flashToast('這部手機已被設為遺失，本機健康紀錄已自動安全清除。');
        }
        return () => syncEngine.stop();
    }, []);

    // 支援其他頁面（如一次性備份輕提示）一鍵跳轉至「備份紀錄與賬戶」
    useEffect(() => {
        if (!isFrontendSyncEnabled()) return;
        const onNav = () => {
            setView(View.Me);
            requestOpenAccountSync({});
        };
        window.addEventListener('ty:navigate-account-sync', onNav);
        return () => window.removeEventListener('ty:navigate-account-sync', onNav);
    }, [setView]);

    // Google OAuth 回調恢復：僅當開關開啟且 URL 明確帶 ?auth_callback=1 時，自動導向「賬戶與同步」完成設備登記與 D-11/D-16 合併
    useEffect(() => {
        if (!isFrontendSyncEnabled() || typeof window === 'undefined') return;
        const url = new URL(window.location.href);
        if (url.searchParams.get('auth_callback') !== '1') return;
        const fromRestore = url.searchParams.get('from_restore') === '1';
        url.searchParams.delete('auth_callback');
        url.searchParams.delete('from_restore');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        setView(View.Me);
        requestOpenAccountSync({ fromOAuth: true, fromRestore });
    }, [setView]);

    return (
        <Layout
            isLargeFont={logic.isLargeFont}
            setIsLargeFont={logic.setIsLargeFont}
            view={view}
        >
            <div className="ds-view-stage">
                {/* 2. 視圖路由渲染 */}
                {/* 將 logic 對象作為 props 展開傳遞，讓各個視圖按需獲取其需要的狀態和方法 */}

                <ViewRouter logic={logic} />
            </div>

            {/* 3. 全局組件區域 */}

            {/* 應用內提示 / 確認底部彈層（取代瀏覽器 alert / confirm，文案不變） */}
            <AppDialogHost />
            <FlashToastHost view={view} />

            {/* 底部導航欄 (在引導頁不顯示) */}
            {view !== View.Onboarding && (
                <Navigation
                    view={view}
                    setView={setView}
                    setConsultStep={logic.setConsultStep}
                />
            )}
        </Layout>
    );
};

/**
 * App Component
 *
 * 應用程式的主入口點。
 * 若 URL 帶有隱藏參數 ?review_packet=E1..E5|ALL，則僅載入對應臨床評審頁面，完全不影響正常 App 使用。
 */
const App: React.FC = () => {
    const [reviewPacketMode, setReviewPacketMode] = useState<ReviewPacketMode | null>(() => getReviewPacketMode());

    useEffect(() => {
        const syncFromUrl = () => setReviewPacketMode(getReviewPacketMode());
        const onHiddenOpen = (e: Event) => {
            const detail = (e as CustomEvent<string | null>).detail;
            if (detail === null) {
                const url = new URL(window.location.href);
                url.searchParams.delete('review_packet');
                url.hash = '';
                window.history.replaceState(null, '', url.pathname + url.search);
                setReviewPacketMode(null);
                return;
            }
            const next = normalizePacketMode(detail || 'ALL');
            if (next) {
                // Open sub-pages unmount with the normal app; don't let their quiet history.back() undo the push below.
                forgetAllSubPages();
                const url = new URL(window.location.href);
                url.searchParams.set('review_packet', next);
                window.history.pushState(null, '', url.pathname + url.search);
                setReviewPacketMode(next);
            }
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
                e.preventDefault();
                window.dispatchEvent(new CustomEvent('open-review-packet', { detail: 'ALL' }));
            }
        };

        window.addEventListener('popstate', syncFromUrl);
        window.addEventListener('hashchange', syncFromUrl);
        window.addEventListener('open-review-packet', onHiddenOpen);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('popstate', syncFromUrl);
            window.removeEventListener('hashchange', syncFromUrl);
            window.removeEventListener('open-review-packet', onHiddenOpen);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, []);

    if (isCaregiverLinkRoute()) {
        return (
            <Suspense fallback={<div style={{ padding: 24, fontFamily: 'sans-serif', fontSize: 18 }}>正在載入家人健康摘要…</div>}>
                <LazyCaregiverReadonlyPage />
            </Suspense>
        );
    }

    if (reviewPacketMode) {
        return (
            <Suspense fallback={<div style={{ padding: 24, fontFamily: 'sans-serif' }}>載入評審手冊中…</div>}>
                <LazyReviewPacketPage mode={reviewPacketMode} />
            </Suspense>
        );
    }

    return <NormalApp />;
};

export default App;
