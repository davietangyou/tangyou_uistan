import React from 'react';
import {View} from '../../utils/types';
import {confirmThen, Toast, UI_ICON_DEFAULTS, uiIcons} from '../../components/ui';
import type {ConsultViewProps} from './types';
import {useConsultViewModel} from './useConsultViewModel';
import {ChatPanel} from './ChatPanel';
import {QuickMemoModal} from './QuickMemoModal';

export const ConsultView: React.FC<ConsultViewProps> = (props) => {
    const vm = useConsultViewModel(props);
    const {
        loading,
        toastMessage,
        setView,
        chatMessages,
        handleClearChatHistory,
    } = vm;
    const {isLargeFont, setIsLargeFont} = props;

    const ClearChatIcon = uiIcons.trash;
    const LoadingIcon = uiIcons.loading;
    const Chevron = uiIcons.forward;
    const CloseIcon = uiIcons.close;
    const hasConversation = chatMessages.length > 1;

    if (loading) return (
        <div className="ds-root ds-consult ds-consult-busy" role="status" aria-live="polite">
            <LoadingIcon size={48} strokeWidth={1.75} className="ds-consult-spin ds-consult-busy-icon" aria-hidden="true" />
            <p className="t-title">正在為您準備回覆</p>
            <p className="t-body t-ink-2">正在為您整理個人控糖建議，請稍候</p>
        </div>
    );

    return (
        <div className="ds-root ds-consult">
            {/* Screen-reader page heading (the visible page uses the nav tab as its title) */}
            <h2 className="ds-sr-only">AI 控糖問答</h2>

            {/* 浮動提示 Toast (存入問題清單成功反饋) */}
            {toastMessage && (
                <Toast
                    tone="success"
                    className="ds-consult-toast"
                    action={
                        <>
                            <button
                                type="button"
                                onClick={() => {
                                    vm.setToastMessage(null);
                                    try { sessionStorage.setItem('ds:focus-other-saved-questions', '1'); } catch { /* ignore */ }
                                    window.dispatchEvent(new CustomEvent('ds:focus-other-saved-questions'));
                                    setView(View.SavedQuestions);
                                }}
                                className="ds-consult-toast-action ds-control"
                            >
                                <span>查看清單</span>
                                <Chevron size={18} strokeWidth={UI_ICON_DEFAULTS.strokeWidth} aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={() => vm.setToastMessage(null)}
                                className="ds-consult-toast-action ds-consult-toast-close ds-control"
                                aria-label="關閉提示"
                            >
                                <CloseIcon size={18} strokeWidth={UI_ICON_DEFAULTS.strokeWidth} aria-hidden="true" />
                            </button>
                        </>
                    }
                >
                    <span className="t-body-strong">{toastMessage}</span>
                </Toast>
            )}

            {/* Header: two 52px discs like the reference (font on the left so
                放大字 stays reachable here; 開始新對話 on the right). No history
                button. New chat only resets the on-screen thread (existing clear). */}
            <div className="ds-consult-header">
                {setIsLargeFont && (
                    <button
                        type="button"
                        onClick={() => setIsLargeFont(!isLargeFont)}
                        data-verify="font-toggle"
                        aria-pressed={!!isLargeFont}
                        className="ds-consult-header-action ds-consult-font-toggle ds-control"
                        aria-label={isLargeFont ? '切換至標準字' : '切換至放大字'}
                        title={isLargeFont ? '切換至標準字型' : '切換至老友大字'}
                    >
                        <span className="ds-consult-header-aa" aria-hidden="true">
                            Aa {isLargeFont ? '放大' : '標準'}
                        </span>
                    </button>
                )}
                <button
                    type="button"
                    disabled={!hasConversation}
                    onClick={() => {
                        if (!hasConversation) return;
                        confirmThen('清除目前對話？', '目前畫面上的問答會被清空，並重新開始新對話。', '清除對話', handleClearChatHistory);
                    }}
                    data-verify="chat-new"
                    className="ds-consult-header-action ds-consult-newchat ds-control"
                    aria-label="清除對話"
                    title="清除對話"
                >
                    <ClearChatIcon size={17} strokeWidth={UI_ICON_DEFAULTS.strokeWidth} aria-hidden="true" />
                    <span>清除對話</span>
                </button>
            </div>

            <ChatPanel vm={vm} />

            <QuickMemoModal vm={vm} />

        </div>
    );
};
