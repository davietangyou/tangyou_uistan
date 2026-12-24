import {Disclaimer} from '../../components/Layout';
import {isFrontendSyncEnabled} from '../../services/syncFeatureFlag';

/** Quiet first screen: brand, title, one line of purpose, then 開始使用 (plus low-key restore entry when sync is enabled). */
export function WelcomeHeader({onStart, onRestore}: {onStart: () => void; onRestore?: () => void}) {
    const showRestore = isFrontendSyncEnabled() && Boolean(onRestore);
    return (
        <div className="ds-root ds-onboarding is-welcome">
            <main className="ds-ob-welcome" aria-labelledby="welcome-title">
                <p className="ds-ob-welcome-brand">DiaGuide HK</p>
                <h2 id="welcome-title" className="ds-ob-welcome-title">
                    歡迎使用
                    <br />
                    <span>糖友導航</span>
                </h2>
                <p className="ds-ob-welcome-desc">
                    記錄日常健康，
                    <br />
                    輕鬆準備覆診。
                </p>
                <button
                    type="button"
                    onClick={onStart}
                    data-verify="ob-welcome-start"
                    className="ds-ob-welcome-start ds-control"
                >
                    開始使用
                </button>
                {showRestore && (
                    <button
                        type="button"
                        onClick={onRestore}
                        data-verify="ob-welcome-restore"
                        className="ds-ob-welcome-restore ds-control"
                    >
                        已有備份？取回紀錄
                    </button>
                )}
                {/* O3: the locked disclaimer stays visible on the first screen (the shell footer is hidden). */}
                <Disclaimer className="ds-ob-welcome-disclaimer" />
            </main>
        </div>
    );
}
