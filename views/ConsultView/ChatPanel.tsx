import React from 'react';
import {ErrorRetry} from './ErrorRetry';
import type {ConsultViewModel} from './useConsultViewModel';
import type {ChatMessage, ChatOptionComparison} from '../../utils/types';
import {SimpleMarkdown} from './SimpleMarkdown';
import {Icon, SlowWaitNote} from '../../components/ui';
import {AnswerDetails} from './AnswerDetails';
import {Composer} from './Composer';
import {FollowUps} from './FollowUps';
import {PreferenceCard} from './PreferenceCard';
import {Shortcuts} from './Shortcuts';
import {UserBubble} from './UserBubble';
import {useChatAnchor} from './useChatAnchor';

/** Consult thread and composer. Most message cards, the follow-ups, composer and
 * shortcuts live in their own files next to this one (pure moves, Stage 11).
 * SafetyCard and AnswerSummary stay in this file: their locked copy is pinned
 * to ChatPanel.tsx by the verify locked-copy contract. */
const MemoMarkdown = SimpleMarkdown;

const ChatThread = React.memo(
    function ChatThread({vm, isWelcomeOnly}: {vm: ConsultViewModel; isWelcomeOnly: boolean}) {
        const {chatLoading, chatMessages} = vm;
        return (
            <>
                {/* 歡迎與對話歷史 */}
                <div className={`ds-consult-thread${isWelcomeOnly ? ' is-welcome' : ''}`} data-verify="chat-thread">
                    {chatMessages.map((msg, index) => {
                        const isUser = msg.role === 'user';
                        // The welcome bubble stays in the thread (locked copy / isWelcome
                        // contract). On the topic-card screen it is kept for assistive
                        // tech only; the visible guide lives in Shortcuts.
                        if (msg.isWelcome && chatMessages.length <= 1) {
                            return (
                                <div key={msg.id || index} className="ds-sr-only">
                                    {msg.content}
                                </div>
                            );
                        }

                        return (
                            <div key={msg.id || index} className={`ds-consult-msg ${isUser ? 'is-user' : 'is-ai'}`}>
                                {isUser ? (
                                    <div className="ds-consult-sender ds-sr-only">
                                        <span>您</span>
                                    </div>
                                ) : (
                                    <div className="ds-consult-sender t-caption">
                                        <span className="ds-consult-sender-mark"><Icon name="askAi" size={12} /></span>
                                        <span>AI小助手</span>
                                    </div>
                                )}

                                {/* 對話氣泡 / 訊息卡片 */}
                                {isUser ? (
                                    <UserBubble msg={msg} />
                                ) : (
                                    /* AI 整合式回應卡片 (Integrated Layout) */
                                    <div className="ds-consult-card">
                                        
                                        <SafetyCard msg={msg} />

                                        {/* 1. 溫暖同理開頭與親切點題 (Empathetic Opening) */}
                                        {msg.content && (
                                            <div className="ds-consult-sec ds-consult-md t-body">
                                                <MemoMarkdown content={msg.content} />
                                            </div>
                                        )}

                                        <PreferenceCard vm={vm} msg={msg} index={index} />

                                        <AnswerSummary vm={vm} msg={msg} />

                                        <AnswerDetails vm={vm} msg={msg} index={index} />

                                        <ErrorRetry vm={vm} msg={msg} index={index} />
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {/* AI 正在推理中 */}
                    {chatLoading && (
                        <div className="ds-consult-loading" role="status" aria-live="polite">
                            <p className="t-body-strong ds-consult-loading-text">
                                <Icon name="loading" className="ds-consult-spin" />
                                <span>正在為您整理個人控糖建議，請稍候</span>
                            </p>
                            <div className="ds-consult-skeleton" aria-hidden="true">
                                <span></span>
                                <span></span>
                            </div>
                            <SlowWaitNote />
                        </div>
                    )}
                </div>

                <FollowUps vm={vm} />

                <Shortcuts vm={vm} />

                {/* Quiet locked disclaimer, after the topic cards so the first
                    screen can hold the matrix and the capsule. */}
                <p className="ds-consult-disclaimer t-caption">
                    <Icon name="privacy" size={18} />
                    <span>專業聲明：建議主要圍繞糖尿病及相關日常管理，參考香港官方醫療相關機構公開指引，僅供覆診前備忘及與醫生商討參考，不作個別醫療診斷或治療依據。</span>
                </p>

            </>
        );
    },
    (prev, next) => {
        const a = prev.vm;
        const b = next.vm;
        if (prev.isWelcomeOnly !== next.isWelcomeOnly) return false;
        if (a.chatMessages !== b.chatMessages) return false;
        if (a.chatLoading !== b.chatLoading) return false;
        const aHasDraft = Boolean(a.chatInput.trim() || a.attachedImage);
        const bHasDraft = Boolean(b.chatInput.trim() || b.attachedImage);
        if (aHasDraft !== bHasDraft) return false;
        if (a.chatSavedQs !== b.chatSavedQs) return false;
        if (a.expandedDetailedSections !== b.expandedDetailedSections) return false;
        if (a.expandedDiscussionPoints !== b.expandedDiscussionPoints) return false;
        if (a.isOtherSelected !== b.isOtherSelected) return false;
        if (a.otherCustomText !== b.otherCustomText) return false;
        if (a.selectedPreferenceOptions !== b.selectedPreferenceOptions) return false;
        return true;
    },
);

export function ChatPanel({vm}: {vm: ConsultViewModel}) {
    const {chatLoading, chatMessages} = vm;
    const panelRef = useChatAnchor(chatMessages, chatLoading);

    const isWelcomeOnly = chatMessages.length <= 1 && !chatLoading;

    return (
            <div ref={panelRef} className={`ds-consult-panel${isWelcomeOnly ? ' is-welcome' : ''}`}>
                <ChatThread vm={vm} isWelcomeOnly={isWelcomeOnly} />

                {/* S4b: composer last, sticky above the bottom bar (chat-app layout). */}
                <Composer vm={vm} />

            </div>
    );
}

/** Node 1 safety card (text-only contacts, no dial links), shown when the safety gate triggered. */
function SafetyCard({msg}: {msg: ChatMessage}) {
    return (
        <>
            {/* Node 1: 分級分類安全防護卡片（純文字聯絡資訊，不設一鍵撥號避免誤觸） */}
            {(msg.safety?.triggered || msg.safety?.isEmergency) && (() => {
                const safety = msg.safety;
                const isMental = safety.category === 'mental_health';
                const severity = safety.severity || (safety.isEmergency ? 'EMERGENCY' : 'CAUTION');

                // S4b: levels drawn from design tokens (consult.css .ds-consult-safety.is-*);
                // four distinguishable levels, emoji + badge text unchanged (G13).
                const theme = isMental
                    ? {
                          wrapper: 'is-mental',
                          box: '',
                          heading: '',
                          badge: '',
                          contactBg: '',
                          icon: '💛',
                          tag: '暖心支援'
                      }
                    : severity === 'EMERGENCY'
                    ? {
                          wrapper: 'is-emergency',
                          box: '',
                          heading: '',
                          badge: '',
                          contactBg: '',
                          icon: '🚨',
                          tag: '緊急安全警示'
                      }
                    : severity === 'URGENT'
                    ? {
                          wrapper: 'is-urgent',
                          box: '',
                          heading: '',
                          badge: '',
                          contactBg: '',
                          icon: '⚠️',
                          tag: '儘快求醫提醒'
                      }
                    : {
                          wrapper: 'is-caution',
                          box: '',
                          heading: '',
                          badge: '',
                          contactBg: '',
                          icon: '🛡️',
                          tag: '安全處理速查'
                      };

                const steps: string[] = Array.isArray(safety.actionSteps) ? safety.actionSteps : [];
                const contacts: { label: string; number: string; note?: string }[] = Array.isArray(safety.contacts) ? safety.contacts : [];

                return (
                    <div className={`ds-consult-safety ${theme.wrapper}`}>
                        <div className="ds-consult-safety-head">
                            <div className="ds-consult-safety-title">
                                <span className="ds-consult-safety-icon" aria-hidden="true">{theme.icon}</span>
                                <h4 className="t-title">
                                    {safety.title || '安全提醒'}
                                </h4>
                            </div>
                            <span className={`ds-consult-safety-badge t-caption ${theme.badge}`}>
                                {theme.tag}
                            </span>
                        </div>

                        {safety.message && (
                            <p className="t-body-strong">
                                {safety.message}
                            </p>
                        )}

                        {steps.length > 0 && (
                            <div className={`ds-consult-safety-steps ${theme.box}`}>
                                <p className={`t-body-strong ${theme.heading}`}>
                                    建議處理步驟：
                                </p>
                                <ol className="t-body">
                                    {steps.map((step, sIdx) => (
                                        <li key={sIdx}>{step}</li>
                                    ))}
                                </ol>
                            </div>
                        )}

                        {contacts.length > 0 && (
                            <div className="ds-consult-safety-contacts">
                                <div className="ds-consult-safety-grid">
                                    {contacts.map((c, cIdx) => (
                                        <div key={cIdx} className={`ds-consult-safety-contact ${theme.contactBg}`}>
                                            <span className="t-caption ds-consult-safety-contact-label">
                                                {c.label}
                                            </span>
                                            <span className="t-h2 ds-consult-safety-number">
                                                {c.number}
                                            </span>
                                            {c.note && (
                                                <span className="t-caption">
                                                    {c.note}
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <p className="t-caption ds-consult-safety-misdial">
                                    ℹ️ 為避免誤觸撥號，以上號碼僅作清晰展示；如情況危急，請立即請身邊家人協助或自行使用電話致電。
                                </p>
                            </div>
                        )}
                    </div>
                );
            })()}
        </>
    );
}

/** Structured comparison card and key takeaways of an AI answer. */
function AnswerSummary({vm, msg}: {vm: ConsultViewModel; msg: ChatMessage}) {
    const {renderBulletPoints} = vm;
    return (
        <>
            {/* 2. 重點速覽 (Key Takeaways / Brief Version) - 優先呈現核心重點，減少下拉距離 */}
            {msg.activeNode !== 3 && msg.activeNode !== 1 && !msg.safety?.blockLLM && msg.briefVersion?.takeHomeMessages && msg.briefVersion.takeHomeMessages.length > 0 && (
                <div className="ds-consult-sec ds-consult-brief">
                    <h4 className="ds-consult-sec-title t-label">
                        <Icon name="insight" size={18} />
                        <span>重點速覽</span>
                    </h4>

                    <ul className="ds-consult-brief-list">
                        {msg.briefVersion.takeHomeMessages.map((item: string, iIdx: number) => {
                            const normalizedItem = item.replace(/\\n/g, '\n');
                            return (
                                <li key={iIdx}>
                                    <span className="ds-consult-num t-caption">
                                        {iIdx + 1}
                                    </span>
                                    <span className="t-body ds-consult-brief-text">
                                        {normalizedItem.split(/\*\*(.*?)\*\*/g).map((part: string, pIdx: number) => {
                                            if (pIdx % 2 === 1) {
                                                return (
                                                    <strong key={pIdx}>
                                                        {part}
                                                    </strong>
                                                );
                                            }
                                            return part;
                                        })}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}

            {/* 3. 結構化重點對比卡片 (直接展示，緊湊排版減少捲動) */}
            {(() => {
                const comparisonItems = msg.detailedVersion?.optionComparison?.length
                    ? msg.detailedVersion.optionComparison
                    : (msg.optionsComparison || []);
                if (msg.activeNode === 3 || msg.activeNode === 1 || msg.safety?.blockLLM || comparisonItems.length === 0) {
                    return null;
                }
                const isKnowledgeComparison = msg.comparisonKind === 'knowledge';
                return (
                    <div className="ds-consult-sec ds-consult-compare">
                        <p className="ds-consult-sec-title t-label">
                            <Icon name="compare" size={18} />
                            <span>
                                {isKnowledgeComparison
                                    ? '重點對比一覽'
                                    : '方案利弊考量（覆診參考）'}
                            </span>
                        </p>
                        <div className="ds-consult-compare-list">
                            {comparisonItems.map((opt: ChatOptionComparison, optIdx: number) => (
                                <div key={optIdx} className="ds-consult-compare-item">
                                    <div className="ds-consult-compare-name">
                                        <span className="ds-consult-num t-caption">
                                            {optIdx + 1}
                                        </span>
                                        <span className="t-label">
                                            {opt.option}
                                        </span>
                                    </div>
                                    <div className="ds-consult-compare-cols">
                                        <div className="ds-consult-pros">
                                            <p className="t-body-strong">
                                                {isKnowledgeComparison ? '👍 主要優勢／特點' : '👍 優勢效益'}
                                            </p>
                                            {renderBulletPoints(opt.pros, true)}
                                        </div>
                                        <div className="ds-consult-cons">
                                            <p className="t-body-strong">
                                                {isKnowledgeComparison ? '⚠️ 注意事項／限制' : '⚠️ 顧慮隱憂'}
                                            </p>
                                            {renderBulletPoints(opt.cons, false)}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                );
            })()}
        </>
    );
}
