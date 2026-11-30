/**
 * Full-screen profile editor, as the reference app's components/profile/EditorShell.tsx:
 * progress (first-run setup only), round back button, title, own scroll, pinned save bar.
 * In setup the bar reads 下一步 / 完成，進入糖友導航 and 稍後填寫; in 我的 it reads 儲存.
 */
import React, { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {overlayRoot} from '../../components/shell/overlayRoot';
import { ChevronLeft } from 'lucide-react';
import { RxLargeFont } from '../GlucoseView/parts/DeviceModal';
import { backFromSubPage, dropSubPage, pushSubPage } from '../../components/shell/subPageHistory';
import { ViewPaneContext } from '../../components/shell/viewPane';
import { useLeaveGhost } from '../../components/shell/leaveGhost';

export type EditorIntent = 'save' | 'next' | 'back' | 'exit';
export interface SetupChromeValue { step: number; total: number; error: string; go: (intent: EditorIntent, submit: (intent: EditorIntent) => void) => void }
export const SetupChrome = createContext<SetupChromeValue | null>(null);

export interface EditorShellProps {
    title: string;
    onBack: () => void;
    onSave: (intent: EditorIntent) => void;
    saveLabel?: string;
    children?: React.ReactNode;
}

export function EditorShell({ title, onBack, onSave, saveLabel = '儲存', children }: EditorShellProps) {
    const setup = useContext(SetupChrome);
    const large = useContext(RxLargeFont);
    const pane = useContext(ViewPaneContext);
    const [saveError, setSaveError] = useState('');
    const id = useId();
    const heading = useRef<HTMLHeadingElement>(null);
    const scroll = useRef<HTMLDivElement>(null);
    const onBackRef = useRef(onBack);
    // 我的 editors slide out (reference exit); setup steps re-key per step, so they keep their enter only.
    const ghost = useLeaveGhost<HTMLDivElement>(!setup);
    onBackRef.current = onBack;

    const perform = (action: EditorIntent) => {
        setSaveError('');
        try {
            if (setup && action !== 'save') setup.go(action, onSave);
            else if (action === 'back') { if (setup) onBack(); else backFromSubPage(id, () => onBackRef.current()); }
            else onSave('save');
        } catch {
            setSaveError('未能儲存資料，輸入內容已保留，請再試一次。');
        }
    };

    useLayoutEffect(() => {
        scroll.current?.scrollTo({ top: 0 });
        heading.current?.focus({ preventScroll: true });
    }, [title]);

    // 我的: system back closes the editor without saving, like the back button.
    useEffect(() => {
        if (setup) return;
        pushSubPage(id, () => onBackRef.current());
        pane?.setSubPageOpen(id, true);
        return () => {
            dropSubPage(id);
            pane?.setSubPageOpen(id, false);
        };
    }, [id, setup]); // eslint-disable-line react-hooks/exhaustive-deps

    const error = saveError || setup?.error;
    const last = setup ? setup.step === setup.total - 1 : false;
    return createPortal(
        <div ref={ghost} className={`rx${large ? ' rx-lf' : ''} profile-scope profile-editor ds-profile-editor-layer`} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`}>
            <header className="profile-editor-header">
                {setup && (
                    <div className="profile-setup-progress">
                        <div className="profile-progress-title">
                            <span className="profile-help">初次見面，認識一下您</span>
                            <span className="profile-help tnum">{setup.step + 1} / {setup.total}</span>
                        </div>
                        <div className="profile-progress-track" role="progressbar" aria-label="首次資料設定進度" aria-valuenow={setup.step + 1} aria-valuemin={1} aria-valuemax={setup.total}>
                            <div style={{ width: `${((setup.step + 1) / setup.total) * 100}%` }} />
                        </div>
                    </div>
                )}
                <div className="profile-header-row">
                    <button type="button" disabled={!!setup && setup.step === 0} onClick={() => perform('back')} aria-label={setup ? '返回上一步' : '返回'} className="profile-back" data-verify="pf-back">
                        <ChevronLeft width={24} height={24} aria-hidden="true" />
                    </button>
                    <h1 ref={heading} id={`${id}-t`} tabIndex={-1} className="profile-editor-title">{title}</h1>
                </div>
            </header>
            <div ref={scroll} className="profile-editor-scroll">
                <div className="profile-editor-content">{children}</div>
                <footer className="profile-save-bar" data-voice-avoid>
                    {error && <p className="profile-field-error" role="alert">{error}</p>}
                    <button type="button" onClick={() => perform(setup ? 'next' : 'save')} className="profile-save" data-verify={setup ? (last ? 'ob-finish' : 'ob-next') : 'pf-save'}>
                        {setup ? (last ? '完成，進入糖友導航' : '下一步') : saveLabel}
                    </button>
                    {setup && (
                        <button type="button" className="profile-setup-later" onClick={() => perform('exit')} data-verify="ob-later">稍後填寫</button>
                    )}
                </footer>
            </div>
        </div>,
        pane?.layer ?? overlayRoot(),
    );
}
