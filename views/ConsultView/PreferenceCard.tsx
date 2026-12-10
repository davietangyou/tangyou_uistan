import type {ConsultViewModel} from './useConsultViewModel';
import type {ChatMessage, PreferenceQuestion, PreferenceOption} from '../../utils/types';
import {Icon, type UiIconName} from '../../components/ui';
import {buildPreferenceSubmitMessage, countPreferenceAnswers, PREFERENCE_SUBMITTED_MARKER} from './consultText';

/** Display-only line icon for a preference value category. */
const VALUE_CATEGORY_ICONS: Record<string, UiIconName> = {
    Effectiveness: 'effectiveness',
    Safety: 'privacy',
    "Administration/Pain": 'injection',
    Cost: 'cost',
    Convenience: 'convenience',
    "Quality of Life": 'qualityOfLife',
    Autonomy: 'autonomy',
    "Psychological Burden": 'support'
};

/** Node 3 value-preference cards with the "other" field and the submit row. */
export function PreferenceCard({vm, msg, index}: {vm: ConsultViewModel; msg: ChatMessage; index: number}) {
    const {chatMessages, handleSendChatMessage, isOtherSelected, otherCustomText, selectedPreferenceOptions, setIsOtherSelected, setOtherCustomText, setSelectedPreferenceOptions} = vm;
    // 之後已轉問別的問題：這份問卷只供查看，免得把舊偏好送進新話題（提交偏好後的回覆、失敗後重新提交不受影響）。
    const isStale = chatMessages.slice(index + 1).some((m) => m.role === 'user' && !(m.content || '').includes(PREFERENCE_SUBMITTED_MARKER));
    return (
        <>
            {/* Node 3: 偏好釐清卡片 (Value Preference Cards - 基於文獻與 PDA 標準維度) */}
            {msg.activeNode === 3 && msg.preferenceQuestions && msg.preferenceQuestions.length > 0 && (
                <div className={`ds-consult-sec ds-consult-pref${isStale ? ' is-stale' : ''}`}>
                    {msg.preferenceQuestions.map((pq: PreferenceQuestion) => {
                        const msgId = msg.id || index.toString();
                        const pqSelections = selectedPreferenceOptions[msgId]?.[pq.id] || {};
                        const otherActive = isOtherSelected[msgId]?.[pq.id] || false;

                        const hasSelection = Object.keys(pqSelections).length > 0 || (otherActive && (otherCustomText[msgId]?.[pq.id] || "").trim().length > 0);

                        return (
                            <div key={pq.id} className="ds-consult-pref-q">
                                <div className="ds-consult-pref-q-head">
                                    <p className="t-label ds-consult-pref-q-text">{pq.questionText}</p>
                                    {!isStale && (
                                        <p className="t-caption ds-consult-pref-hint">
                                            揀 1–2 樣您最在意嘅事（可多選）
                                        </p>
                                    )}
                                    {hasSelection && (
                                        <span className="ds-consult-pref-count t-caption">
                                            <Icon name="check" size={16} />
                                            已選 {Object.keys(pqSelections).length + (otherActive && (otherCustomText[msgId]?.[pq.id] || "").trim().length > 0 ? 1 : 0)} 項
                                        </span>
                                    )}
                                </div>
                                <div className="ds-consult-pref-opts">
                                    {pq.options.map((opt: PreferenceOption, optIdx: number) => {
                                        const iconName = VALUE_CATEGORY_ICONS[opt.valueCategory] || 'insight';
                                        const isSelected = !!pqSelections[opt.label];
                                        return (
                                            <button
                                                type="button"
                                                key={optIdx}
                                                aria-pressed={isSelected}
                                                disabled={isStale}
                                                data-verify="pref-option"
                                                data-verify-id={opt.valueCategory}
                                                onClick={() => {
                                                    setSelectedPreferenceOptions(prev => {
                                                        const next = { ...prev };
                                                        const currentMsg = next[msgId] || {};
                                                        const currentPq = { ...(currentMsg[pq.id] || {}) };
                                                        if (isSelected) {
                                                            delete currentPq[opt.label];
                                                        } else {
                                                            currentPq[opt.label] = {
                                                                questionText: pq.questionText,
                                                                label: opt.label,
                                                                valueCategory: opt.valueCategory
                                                            };
                                                        }
                                                        next[msgId] = {
                                                            ...currentMsg,
                                                            [pq.id]: currentPq
                                                        };
                                                        return next;
                                                    });
                                                }}
                                                className="ds-consult-opt ds-control"
                                            >
                                                <span className="ds-consult-opt-icon"><Icon name={iconName} /></span>
                                                <span className="ds-consult-opt-text">
                                                    <span className="t-label">{opt.label}</span>
                                                    {opt.description && (
                                                        <span className="t-caption ds-consult-opt-desc">{opt.description}</span>
                                                    )}
                                                </span>
                                                <span className="ds-consult-opt-check"><Icon name="check" size={16} /></span>
                                            </button>
                                        );
                                    })}

                                    {/* "Other" Card */}
                                    <button
                                        type="button"
                                        aria-pressed={otherActive}
                                        disabled={isStale}
                                        onClick={() => {
                                            setIsOtherSelected(prev => ({
                                                ...prev,
                                                [msgId]: {
                                                    ...(prev[msgId] || {}),
                                                    [pq.id]: !otherActive
                                                }
                                            }));
                                        }}
                                        className="ds-consult-opt ds-control"
                                    >
                                        <span className="ds-consult-opt-icon"><Icon name="note" /></span>
                                        <span className="ds-consult-opt-text">
                                            <span className="t-label">其他個人考量（自己寫）</span>
                                            <span className="t-caption ds-consult-opt-desc">上面無寫到嘅顧慮，可以自己補充</span>
                                        </span>
                                        <span className="ds-consult-opt-check"><Icon name="check" size={16} /></span>
                                    </button>
                                </div>

                                {/* Custom text area displayed when "Other" is active */}
                                {otherActive && (
                                    <div className="ds-consult-pref-other">
                                        <label className="t-body-strong" htmlFor={`pref-other-${msgId}-${pq.id}`}>
                                            寫低您最擔心嘅事：
                                        </label>
                                        <textarea
                                            id={`pref-other-${msgId}-${pq.id}`}
                                            value={otherCustomText[msgId]?.[pq.id] || ""}
                                            onChange={(e) => {
                                                setOtherCustomText(prev => ({
                                                    ...prev,
                                                    [msgId]: {
                                                        ...(prev[msgId] || {}),
                                                        [pq.id]: e.target.value
                                                    }
                                                }));
                                            }}
                                            rows={2}
                                            disabled={isStale}
                                            placeholder="例如：獨居驚半夜唔舒服、怕同血壓藥撞、成日去飲茶..."
                                            className="ds-consult-field t-body ds-control"
                                        />
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {/* Submit Button Container */}
                    <div className="ds-consult-pref-submit-row">
                        <p className="t-caption ds-consult-pref-hint">
                            {isStale
                                ? '話題已轉換，這份選項只供查看。'
                                : '揀好之後按下面確認，AI 會按您嘅情況分析利弊。'}
                        </p>
                        <button
                            type="button"
                            data-verify="pref-submit"
                            onClick={() => {
                                const msgId = msg.id || index.toString();
                                const combinedMessage = buildPreferenceSubmitMessage(
                                    msg.preferenceQuestions,
                                    selectedPreferenceOptions[msgId] || {},
                                    isOtherSelected[msgId] || {},
                                    otherCustomText[msgId] || {}
                                );
                                if (combinedMessage === null) return;
                                handleSendChatMessage(combinedMessage);
                            }}
                            disabled={isStale || (() => {
                                const msgId = msg.id || index.toString();
                                return countPreferenceAnswers(
                                    msg.preferenceQuestions,
                                    selectedPreferenceOptions[msgId] || {},
                                    isOtherSelected[msgId] || {},
                                    otherCustomText[msgId] || {}
                                ) === 0;
                            })()}
                            className="ds-consult-primary ds-control"
                        >
                            <Icon name="check" />
                            <span>揀好啦，幫我分析</span>
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}
