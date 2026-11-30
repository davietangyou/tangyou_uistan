/**
 * 「AI 幫我整理」的結果：參考 app 的 question-summary 版面。
 * 資料來自原有 analyzeSavedQuestions 回應（vm.analysisResult），請求本身不變。
 */
import { useState } from 'react';
import { ChevronDown, LoaderCircle, RotateCcw } from 'lucide-react';
import { SlowWaitNote } from '../../components/ui';
import type { SavedQuestionsViewModel } from './useSavedQuestionsViewModel';

// 參考的離線後備「預設問診問題」（只作畫面內容，不送出任何資料、不寫入清單）。
// 參考同時有一段後備「總結」及分類，但它們描述的是「你的問題」——離線時無從得知，故不採用。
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

export function QuestionSummary({ vm, tagCount, onShowTags }: { vm: SavedQuestionsViewModel; tagCount: number; onShowTags: () => void }) {
    const [expanded, setExpanded] = useState(false);
    const { analysisLoading, analysisError, analysisResult, nextClinicQuestions, savedQuestions } = vm;
    if (analysisLoading) {
        return (
            <div role="status" className="question-summary">
                <p className="question-summary-loading">
                    <LoaderCircle className="question-spinner" size={24} aria-hidden />
                    正在整理關注的主題及選題建議⋯
                </p>
                <SlowWaitNote />
            </div>
        );
    }
    if (analysisError) {
        return (
            <section aria-label="預設建議" className="question-summary">
                <h2 className="hm-cardtitle">預設建議</h2>
                <p className="hm-body mt-2" role="alert">{analysisError}</p>
                <div className="question-summary-list">
                    <p className="t-support font-semibold text-ink">預設問診問題：</p>
                    {FALLBACK_QUESTIONS.map((q, i) => (
                        <p key={q} className="t-support text-ink">{i + 1}. {q}</p>
                    ))}
                </div>
                <button type="button" className="question-secondary" onClick={() => void vm.handleRefreshAnalysis()} disabled={!savedQuestions.length}>
                    <RotateCcw width={22} height={22} strokeWidth={1.8} aria-hidden />
                    <span>重新嘗試 AI 整理</span>
                </button>
            </section>
        );
    }
    if (!analysisResult) return null;
    const summary = plain(analysisResult.summary || '');
    const long = summary.length > 48;
    // AI 推薦而「尚未加入」中沒有的題目：沿用原有「挑選加入」動作（加入下次問診清單）。
    const extra = (analysisResult.recommendedQuestions || []).filter(
        (r) => !savedQuestions.some((q) => q.trim() === r.question.trim()),
    );
    return (
        <section aria-label="AI 總結" className="question-summary">
            <h2 className="hm-cardtitle">AI 總結</h2>
            <p id="question-summary-text" className="hm-body mt-2">
                {expanded || !long ? summary : `${summary.slice(0, 48)}⋯`}
            </p>
            {long || !!analysisResult.categories?.length || extra.length > 0 ? (
                <button
                    type="button"
                    className="question-ai-toggle"
                    aria-expanded={expanded}
                    aria-controls="question-summary-more"
                    onClick={() => setExpanded((v) => !v)}
                >
                    {expanded ? '收起摘要' : '展開摘要'}
                    <ChevronDown width={20} height={20} aria-hidden />
                </button>
            ) : null}
            <div id="question-summary-more" hidden={!expanded}>
                {!!analysisResult.categories?.length && (
                    <div className="question-summary-list">
                        {analysisResult.categories.map((c, i) => (
                            <p key={i} className="t-support text-ink-soft">
                                <strong>{c.categoryName}</strong>{c.frequency ? `（${c.frequency}）` : ''}：{c.description}
                            </p>
                        ))}
                    </div>
                )}
                {extra.length > 0 && (
                    <ul className="question-summary-list">
                        {extra.map((r) => {
                            const picked = nextClinicQuestions.some((n) => n.trim() === r.question.trim());
                            return (
                                <li key={r.question}>
                                    <p className="t-support text-ink">{r.question}</p>
                                    <button type="button" className="question-card-action question-move" aria-pressed={picked} onClick={() => vm.toggleNextClinicQuestion(r.question)}>
                                        <span>{picked ? '已加入本次覆診' : '加入本次覆診'}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
            <p className="t-support mt-3 text-ink-soft" role="status">
                {tagCount ? `${tagCount} 題建議本次討論，由你決定是否加入。` : '暫時沒有其他選題建議。'}
            </p>
            {tagCount > 0 && (
                <button type="button" className="question-ai-toggle question-ai-suggestions" onClick={onShowTags}>
                    查看建議
                </button>
            )}
        </section>
    );
}
