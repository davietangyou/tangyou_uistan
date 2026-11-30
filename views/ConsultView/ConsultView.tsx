import React from 'react';
import {Bookmark} from 'lucide-react';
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
        setIsQuickMemoOpen,
        profile,
        chatMessages,
        handleClearChatHistory,
    } = vm;
    const {isLargeFont, setIsLargeFont} = props;

    const NewChatIcon = uiIcons.newChat;
    const LoadingIcon = uiIcons.loading;
    const Chevron = uiIcons.forward;

    if (loading) return (
        <div className="ds-root ds-consult ds-consult-busy" role="status" aria-live="polite">
            <LoadingIcon size={48} strokeWidth={1.75} className="ds-consult-spin ds-consult-busy-icon" aria-hidden="true" />
            <p className="t-title">正在為您細心整理資料...</p>
            <p className="t-body t-ink-2">請稍候，多智能體糖尿病健康建議即將送達</p>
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
                        <button
                            type="button"
                            onClick={() => setView(View.SavedQuestions)}
                            className="ds-consult-toast-action ds-control"
                        >
                            <span>查看清單</span>
                            <Chevron size={18} strokeWidth={UI_ICON_DEFAULTS.strokeWidth} aria-hidden="true" />
                        </button>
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
                        className="ds-consult-header-action ds-control"
                        aria-label={isLargeFont ? '切換至標準字' : '切換至放大字'}
                        title={isLargeFont ? '切換至標準字型' : '切換至老友大字'}
                    >
                        <span className="ds-consult-header-aa" aria-hidden="true">Aa</span>
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => {
                        if (chatMessages.length <= 1) return;
                        confirmThen('開始新對話？', '目前畫面上的問答會被清空，無法恢復。', '開始新對話', handleClearChatHistory);
                    }}
                    data-verify="chat-new"
                    className="ds-consult-header-action ds-consult-newchat ds-control"
                    aria-label="開始新對話"
                    title="開始新對話"
                >
                    <NewChatIcon size={22} strokeWidth={UI_ICON_DEFAULTS.strokeWidth} aria-hidden="true" />
                </button>
            </div>

            <div className="ds-consult-bar">
                <button
                    type="button"
                    onClick={() => setIsQuickMemoOpen(true)}
                    className="ds-consult-memo ds-control"
                    title="聊天時隨手記下想問醫生的問題"
                >
                    <Bookmark size={22} strokeWidth={1.8} aria-hidden="true" />
                    <span>隨手記覆診問題</span>
                    <span className="ds-consult-memo-count t-caption">
                        {(profile.savedDoctorQuestions || []).length}
                    </span>
                </button>
            </div>

            <ChatPanel vm={vm} />

            <QuickMemoModal vm={vm} />

        </div>
    );
};
