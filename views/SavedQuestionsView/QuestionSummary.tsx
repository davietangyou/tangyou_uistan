/**
 * 「AI 幫我整理覆診問題」的結果卡：
 * 點擊後直接顯示 3–5 個主題總結 ＋ 3–5 題精選問診建議，每題可直接勾選加入「覆診要問」。
 */
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, LoaderCircle, Plus, RotateCcw } from 'lucide-react';
import { SlowWaitNote } from '../../components/ui';
import type { SavedQuestionsViewModel } from './useSavedQuestionsViewModel';

const FALLBACK_QUESTIONS = [
    '醫生，我食完降糖藥之後有時覺得胃部唔適，想問下係咪正常反應？需唔需要調整？',
    '醫生，我食某些食物（例如生果或澱粉類）之後血糖升得較急，份量應該點控制？',
    '醫生，呢度係我最近記錄嘅血糖數值，想問下我目前嘅血糖波動算唔算理想？',
];

const plain = (s: string) => s
    .replace(/\\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/^#+\s*/gm, '')
    .trim();

export function QuestionSummary({
    vm,
    onAddCustomQuestion,
}: {
    vm: SavedQuestionsViewModel;
    onAddCustomQuestion?: () => void;
}) {
    const [expanded, setExpanded] = useState(true);
    const [activeTab, setActiveTab] = useState<'pick' | 'themes'>('pick');
    const [actionFeedback, setActionFeedback] = useState<'added' | 'removed' | null>(null);
    const awaitingCustomAddRef = useRef<number | null>(null);
    const { analysisLoading, analysisError, analysisResult, nextClinicQuestions, allUniqueQuestions } = vm;

    const handleCustomAdd = () => {
        awaitingCustomAddRef.current = nextClinicQuestions.length;
        if (onAddCustomQuestion) {
            onAddCustomQuestion();
            return;
        }
        vm.setNewQuestionText('');
        vm.setAddDirectlyToClinic(true);
        vm.setIsAdding(true);
    };

    const handleToggleSuggestion = (qText: string, currentlyPicked: boolean) => {
        vm.toggleNextClinicQuestion(qText);
        setActionFeedback(currentlyPicked ? 'removed' : 'added');
    };

    // 透過「也可以自己新增問題」成功存入時顯示確認提示
    useEffect(() => {
        if (!vm.isAdding && awaitingCustomAddRef.current !== null) {
            if (nextClinicQuestions.length > awaitingCustomAddRef.current) {
                setActionFeedback('added');
            }
            awaitingCustomAddRef.current = null;
        }
    }, [vm.isAdding, nextClinicQuestions.length]);

    // 每次重新整理完成時自動展開結果並切換回「挑選覆診問題」
    useEffect(() => {
        if (analysisResult || analysisError) {
            setExpanded(true);
            setActiveTab('pick');
            setActionFeedback(null);
        }
    }, [analysisResult, analysisError]);

    const statusText = actionFeedback === 'added'
        ? `✓ 已存入下方「覆診問題清單」（現共 ${nextClinicQuestions.length} 題）`
        : actionFeedback === 'removed'
            ? `已從「覆診問題清單」移出該題（現共 ${nextClinicQuestions.length} 題）`
            : nextClinicQuestions.length > 0
                ? `點選上方問題或自己新增，即可加入下方「覆診問題清單」（目前 ${nextClinicQuestions.length} 題）`
                : '點選上方問題或自己新增，即可加入下方「覆診問題清單」';

    if (analysisLoading) {
        return (
            <div role="status" className="question-summary">
                <p className="question-summary-loading">
                    <LoaderCircle className="question-spinner" size={24} aria-hidden />
                    正在整理主題總結及精選問診建議⋯
                </p>
                <SlowWaitNote />
            </div>
        );
    }

    if (analysisError) {
        return (
            <section aria-label="預設問診建議" className="question-summary">
                <div className="question-summary-header">
                    <h2 className="question-summary-title">暫未能連接 AI 整理</h2>
                    <button
                        type="button"
                        className="question-summary-retry-inline"
                        onClick={() => void vm.handleRefreshAnalysis()}
                        disabled={!allUniqueQuestions.length}
                    >
                        <RotateCcw width={15} height={15} strokeWidth={2} aria-hidden />
                        <span>重試</span>
                    </button>
                </div>
                <p className="question-summary-lead" role="alert">{analysisError}</p>
                <div className="question-summary-block">
                    <p className="question-summary-subhead">點選即自動存入下方「覆診問題清單」：</p>
                    <ul className="question-ai-pick-list">
                        {FALLBACK_QUESTIONS.map((q) => {
                            const picked = nextClinicQuestions.some((n) => n.trim() === q.trim());
                            return (
                                <li key={q}>
                                    <button
                                        type="button"
                                        role="checkbox"
                                        aria-checked={picked}
                                        className={`question-ai-pick-item${picked ? ' is-checked' : ''}`}
                                        onClick={() => handleToggleSuggestion(q, picked)}
                                    >
                                        <span className="question-checkbox-box" aria-hidden>
                                            {picked && <Check size={15} strokeWidth={2.6} />}
                                        </span>
                                        <span className="question-ai-pick-body">
                                            <span className="question-ai-pick-text">{q}</span>
                                        </span>
                                        {picked && <span className="question-ai-pick-badge">✓ 已入清單</span>}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                    <button
                        type="button"
                        className="question-ai-custom-add-btn"
                        onClick={handleCustomAdd}
                    >
                        <Plus width={17} height={17} strokeWidth={2.2} aria-hidden />
                        <span>也可以自己新增問題</span>
                    </button>
                </div>
                <div className="question-summary-footer">
                    <p role="status" aria-live="polite" className={`question-summary-saved-status${actionFeedback === 'added' ? ' is-active' : ''}`}>
                        {statusText}
                    </p>
                </div>
            </section>
        );
    }

    if (!analysisResult) return null;

    const summary = plain(analysisResult.summary || '');
    const categories = (analysisResult.categories || []).slice(0, 4);
    const recommendations = (analysisResult.recommendedQuestions || []).slice(0, 4);

    return (
        <section aria-label="AI 整理覆診重點" className="question-summary">
            <div className="question-summary-header">
                <h2 className="question-summary-title">覆診重點摘要</h2>
                <button
                    type="button"
                    className="question-summary-fold-btn"
                    aria-expanded={expanded}
                    aria-controls="question-summary-content"
                    onClick={() => setExpanded((v) => !v)}
                >
                    <span>{expanded ? '收起' : '展開'}</span>
                    <ChevronDown width={16} height={16} className={expanded ? 'is-rotated' : undefined} aria-hidden />
                </button>
            </div>

            {summary && <p className="question-summary-lead">{summary}</p>}

            <div id="question-summary-content" className="question-summary-body" hidden={!expanded}>
                {categories.length > 0 && (
                    <div
                        className="question-summary-tabs"
                        role="tablist"
                        aria-label="AI 整理內容切換"
                        onKeyDown={(e) => {
                            // N3: arrow / Home / End keys move between the two tabs (WAI-ARIA tabs pattern).
                            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
                            e.preventDefault();
                            const next = e.key === 'Home' ? 'pick' : e.key === 'End' ? 'themes' : activeTab === 'pick' ? 'themes' : 'pick';
                            setActiveTab(next);
                            document.getElementById(`question-summary-tab-${next}`)?.focus();
                        }}
                    >
                        <button
                            type="button"
                            role="tab"
                            id="question-summary-tab-pick"
                            aria-selected={activeTab === 'pick'}
                            aria-controls="question-summary-panel-pick"
                            tabIndex={activeTab === 'pick' ? 0 : -1}
                            className={`question-summary-tab${activeTab === 'pick' ? ' is-active' : ''}`}
                            onClick={() => setActiveTab('pick')}
                        >
                            挑選覆診問題（{recommendations.length}）
                        </button>
                        <button
                            type="button"
                            role="tab"
                            id="question-summary-tab-themes"
                            aria-selected={activeTab === 'themes'}
                            aria-controls="question-summary-panel-themes"
                            tabIndex={activeTab === 'themes' ? 0 : -1}
                            className={`question-summary-tab${activeTab === 'themes' ? ' is-active' : ''}`}
                            onClick={() => setActiveTab('themes')}
                        >
                            關注主題總結（{categories.length}）
                        </button>
                    </div>
                )}

                {activeTab === 'themes' && categories.length > 0 ? (
                    <div className="question-summary-block" role="tabpanel" id="question-summary-panel-themes" aria-labelledby="question-summary-tab-themes">
                        <ul className="question-theme-list">
                            {categories.map((c, i) => (
                                <li key={`${c.categoryName}-${i}`} className="question-theme-item">
                                    <div className="question-theme-title-row">
                                        <strong>{c.categoryName}</strong>
                                        {c.frequency && <span className="question-theme-freq">{c.frequency}</span>}
                                    </div>
                                    <p>{c.description}</p>
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : (
                    <div
                        className="question-summary-block"
                        {...(categories.length > 0 ? { role: 'tabpanel', id: 'question-summary-panel-pick', 'aria-labelledby': 'question-summary-tab-pick' } : {})}
                    >
                        <h3 className="question-summary-subhead">點選即存入下方「覆診問題清單」</h3>
                        {recommendations.length > 0 && (
                            <ul className="question-ai-pick-list">
                                {recommendations.map((r, i) => {
                                    const qText = plain(r.question);
                                    const picked = nextClinicQuestions.some((n) => n.trim() === qText);
                                    return (
                                        <li key={`${qText}-${i}`}>
                                            <button
                                                type="button"
                                                role="checkbox"
                                                aria-checked={picked}
                                                className={`question-ai-pick-item${picked ? ' is-checked' : ''}`}
                                                onClick={() => handleToggleSuggestion(qText, picked)}
                                            >
                                                <span className="question-checkbox-box" aria-hidden>
                                                    {picked && <Check size={15} strokeWidth={2.6} />}
                                                </span>
                                                <span className="question-ai-pick-body">
                                                    {r.categoryTag && (
                                                        <span className="question-ai-pick-tag">{r.categoryTag}</span>
                                                    )}
                                                    <span className="question-ai-pick-text">{qText}</span>
                                                </span>
                                                {picked && <span className="question-ai-pick-badge">✓ 已入清單</span>}
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        <button
                            type="button"
                            className="question-ai-custom-add-btn"
                            onClick={handleCustomAdd}
                        >
                            <Plus width={17} height={17} strokeWidth={2.2} aria-hidden />
                            <span>也可以自己新增問題</span>
                        </button>
                    </div>
                )}

                <div className="question-summary-footer">
                    <p
                        role="status"
                        aria-live="polite"
                        className={`question-summary-saved-status${actionFeedback === 'added' ? ' is-active' : ''}`}
                    >
                        {statusText}
                    </p>
                    <button
                        type="button"
                        className="question-summary-collapse-bottom"
                        onClick={() => setExpanded(false)}
                    >
                        <ChevronUp width={16} height={16} strokeWidth={2.2} aria-hidden />
                        <span>收起 AI 整理重點</span>
                    </button>
                </div>
            </div>
        </section>
    );
}
