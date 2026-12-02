/**
 * 「AI 幫我整理覆診問題」的結果卡：
 * 點擊後直接顯示 3–5 個主題總結 ＋ 3–5 題精選問診建議，每題可直接勾選加入「覆診要問」。
 */
import { useEffect, useState } from 'react';
import { Check, ChevronDown, LoaderCircle, RotateCcw } from 'lucide-react';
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

export function QuestionSummary({ vm }: { vm: SavedQuestionsViewModel }) {
    const [expanded, setExpanded] = useState(true);
    const { analysisLoading, analysisError, analysisResult, nextClinicQuestions, allUniqueQuestions } = vm;

    // 每次重新整理完成時自動展開結果
    useEffect(() => {
        if (analysisResult) setExpanded(true);
    }, [analysisResult]);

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
                <h2 className="hm-cardtitle">暫未能連接 AI 整理</h2>
                <p className="hm-body" role="alert">{analysisError}</p>
                <div className="question-summary-block">
                    <p className="question-summary-subhead">參考問診建議（可直接勾選加入「覆診問題清單」）</p>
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
                                        onClick={() => vm.toggleNextClinicQuestion(q)}
                                    >
                                        <span className="question-checkbox-box" aria-hidden>
                                            {picked && <Check size={16} strokeWidth={2.5} />}
                                        </span>
                                        <span className="question-ai-pick-body">
                                            <span className="question-ai-pick-text">{q}</span>
                                            <span className="question-ai-pick-state">
                                                {picked ? '已加入「覆診問題清單」' : '點擊勾選加入「覆診問題清單」'}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </div>
                <button
                    type="button"
                    className="question-secondary"
                    onClick={() => void vm.handleRefreshAnalysis()}
                    disabled={!allUniqueQuestions.length}
                >
                    <RotateCcw width={20} height={20} strokeWidth={1.8} aria-hidden />
                    <span>重新嘗試 AI 整理</span>
                </button>
            </section>
        );
    }

    if (!analysisResult) return null;

    const summary = plain(analysisResult.summary || '');
    const categories = (analysisResult.categories || []).slice(0, 5);
    const recommendations = (analysisResult.recommendedQuestions || []).slice(0, 5);

    return (
        <section aria-label="AI 覆診問題整理" className="question-summary">
            <div className="question-summary-header">
                <h2 className="hm-cardtitle">AI 覆診問題整理</h2>
                <button
                    type="button"
                    className="question-summary-fold-btn"
                    aria-expanded={expanded}
                    aria-controls="question-summary-content"
                    onClick={() => setExpanded((v) => !v)}
                >
                    <span>{expanded ? '收起' : '展開'}</span>
                    <ChevronDown width={18} height={18} className={expanded ? 'is-rotated' : undefined} aria-hidden />
                </button>
            </div>

            {summary && <p className="hm-body">{summary}</p>}

            <div id="question-summary-content" className="question-summary-body" hidden={!expanded}>
                {categories.length > 0 && (
                    <div className="question-summary-block">
                        <h3 className="question-summary-subhead">關注主題總結（{categories.length} 項）</h3>
                        <ul className="question-theme-list">
                            {categories.map((c, i) => (
                                <li key={`${c.categoryName}-${i}`} className="question-theme-item">
                                    <div className="question-theme-title-row">
                                        <strong>{c.categoryName}</strong>
                                        {c.frequency && <span className="question-theme-freq">· {c.frequency}</span>}
                                    </div>
                                    <p>{c.description}</p>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {recommendations.length > 0 && (
                    <div className="question-summary-block">
                        <h3 className="question-summary-subhead">精選問診建議（勾選加入「覆診問題清單」）</h3>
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
                                            onClick={() => vm.toggleNextClinicQuestion(qText)}
                                        >
                                            <span className="question-checkbox-box" aria-hidden>
                                                {picked && <Check size={16} strokeWidth={2.5} />}
                                            </span>
                                            <span className="question-ai-pick-body">
                                                {r.categoryTag && (
                                                    <span className="question-ai-pick-tag">{r.categoryTag}</span>
                                                )}
                                                <span className="question-ai-pick-text">{qText}</span>
                                                <span className="question-ai-pick-state">
                                                    {picked ? '已加入「覆診問題清單」' : '點擊勾選加入「覆診問題清單」'}
                                                </span>
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                )}
            </div>
        </section>
    );
}
