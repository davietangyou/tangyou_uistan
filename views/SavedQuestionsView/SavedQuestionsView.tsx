/**
 * 問題（覆診問題）視圖：版面對齊參考 app 的 QuestionsView。
 *
 * 1. 覆診卡（與首頁共用 ClinicCard，questions 版式）。
 * 2. 「新增問題」、「AI 幫我整理」（沿用原有 analyzeSavedQuestions 請求，內容與觸發方式不變）。
 * 3. 「本次覆診要問」與「尚未加入」兩組可左右滑動的問題卡；資料仍是 dia_profile 的
 *    nextClinicQuestions / savedDoctorQuestions，所有改動經原有 domain 函數。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, MessageCirclePlus, Plus, Sun } from 'lucide-react';
import type { SavedQuestionsViewProps } from './types';
import { useSavedQuestionsViewModel } from './useSavedQuestionsViewModel';
import { useViewActive } from '../../components/shell/viewPane';
import { ClinicCard } from '../HomeView/ClinicCard';
import { useClinicCardModel } from '../HomeView/useClinicCardModel';
import { QuestionCard, QuestionCarousel, QuestionSectionHeading } from './QuestionCards';
import { QuestionEditorSheet } from './QuestionEditorSheet';
import { QuestionSummary } from './QuestionSummary';
import { DoctorView } from './DoctorView';
import { confirmThen } from '../../components/ui';
import { deleteSavedDoctorQuestion, persistProfile } from '../../domain';

const same = (a: string, b: string) => a.trim() === b.trim();

export const SavedQuestionsView: React.FC<SavedQuestionsViewProps> = (props) => {
    const vm = useSavedQuestionsViewModel(props);
    const clinicModel = useClinicCardModel({ profile: props.profile, setProfile: props.setProfile, setView: props.setView });
    const [doctorView, setDoctorView] = useState(false);
    const [showTags, setShowTags] = useState(false);

    // 階段 S2：此頁離場後保持掛載（AI 總結不會因切頁而丟失）。離場時只收起「按位置編輯」的編輯態，
    // 讓它們與從前離場即卸載時一樣從頭開始——問 AI 會把新問題插到清單最前面，舊的位置索引回來後可能指向另一題。
    const isActive = useViewActive();
    useEffect(() => {
        if (isActive) return;
        vm.setEditingIndex(null);
        vm.setEditingText('');
        vm.setIsEditingDate(false);
        vm.setTempClinicDate(vm.nextClinicDate);
        clinicModel.setIsEditingDate(false);
        setDoctorView(false);
        commitDelete();
    }, [isActive]); // eslint-disable-line react-hooks/exhaustive-deps

    // 刪除後「復原」（如參考的 8 秒提示）：純 UI —— 刪除先在畫面上隱藏，提示消失（或離開此頁、
    // App 轉到背景、開始 AI 整理）時才呼叫原有的 handleDeleteQuestion；按「復原」則甚麼都不寫入。
    const [pendingDelete, setPendingDelete] = useState<string | null>(null);
    const [aiAfterCommit, setAiAfterCommit] = useState(false);
    const undoTimer = useRef<number | null>(null);
    const latest = useRef(vm);
    latest.current = vm;
    const latestProfile = useRef(props.profile);
    latestProfile.current = props.profile;
    const pendingRef = useRef<string | null>(null);
    // leaving = 頁面即將關閉／重新載入／轉到背景：React 的保存 effect 未必來得及執行，
    // 所以同時用原有的 deleteSavedDoctorQuestion + persistProfile 即時寫入（結果與 effect 寫入的相同）。
    const commitDelete = useCallback((leaving = false) => {
        if (undoTimer.current) { window.clearTimeout(undoTimer.current); undoTimer.current = null; }
        const text = pendingRef.current;
        pendingRef.current = null;
        if (text === null) return;
        setPendingDelete(null);
        const idx = latest.current.savedQuestions.findIndex((q) => q === text);
        if (idx < 0) return;
        if (leaving) persistProfile(deleteSavedDoctorQuestion(latestProfile.current, idx));
        latest.current.handleDeleteQuestion(idx);
    }, []);
    const undoDelete = () => {
        if (undoTimer.current) { window.clearTimeout(undoTimer.current); undoTimer.current = null; }
        pendingRef.current = null;
        setPendingDelete(null);
    };
    const requestDelete = (text: string) => {
        commitDelete();
        pendingRef.current = text;
        setPendingDelete(text);
        undoTimer.current = window.setTimeout(() => commitDelete(), 8000);
    };
    // 已確認的刪除不會因離開而失效：切頁（上面的 isActive effect）、重新整理／關閉（beforeunload、pagehide）、
    // App 轉到背景（visibilitychange hidden）都會立即寫入。
    useEffect(() => {
        const leave = () => commitDelete(true);
        const flush = () => { if (document.visibilityState === 'hidden') commitDelete(true); };
        window.addEventListener('beforeunload', leave);
        window.addEventListener('pagehide', leave);
        document.addEventListener('visibilitychange', flush);
        return () => {
            window.removeEventListener('beforeunload', leave);
            window.removeEventListener('pagehide', leave);
            document.removeEventListener('visibilitychange', flush);
            commitDelete(true);
        };
    }, [commitDelete]);
    useEffect(() => {
        if (!aiAfterCommit || pendingDelete !== null) return;
        setAiAfterCommit(false);
        void vm.handleRefreshAnalysis();
    }, [aiAfterCommit, pendingDelete, vm.savedQuestions]); // eslint-disable-line react-hooks/exhaustive-deps
    const runAi = () => {
        setShowTags(false);
        if (pendingDelete !== null) { commitDelete(); setAiAfterCommit(true); return; }
        void vm.handleRefreshAnalysis();
    };

    const savedQuestions = vm.savedQuestions;
    const hidden = (q: string) => pendingDelete !== null && same(q, pendingDelete);
    const nextClinicQuestions = useMemo(() => vm.nextClinicQuestions.filter((q) => !hidden(q)), [vm.nextClinicQuestions, pendingDelete]); // eslint-disable-line react-hooks/exhaustive-deps
    const pending = useMemo(
        () => savedQuestions.map((q, index) => ({ q, index }))
            .filter(({ q }) => !hidden(q) && !vm.nextClinicQuestions.some((n) => same(n, q))),
        [savedQuestions, vm.nextClinicQuestions, pendingDelete], // eslint-disable-line react-hooks/exhaustive-deps
    );
    const savedIndex = (q: string) => savedQuestions.findIndex((s) => same(s, q));
    // 參考的「建議本次討論」：AI 推薦題目與「尚未加入」中相同的題目。
    const tags = useMemo(() => {
        const m = new Map<string, string>();
        if (!vm.analysisResult) return m;
        for (const r of vm.analysisResult.recommendedQuestions || []) {
            const hit = pending.find(({ q }) => same(q, r.question));
            if (hit) m.set(hit.q, r.categoryTag || 'AI 建議');
        }
        return m;
    }, [vm.analysisResult, pending]);


    const empty = savedQuestions.filter((q) => !hidden(q)).length === 0;
    return (
        <div className={`rx${vm.isLargeFont ? ' rx-lf' : ''} questions-scope question-page`} data-empty={empty}>
            <h1 className="sr-only">問題</h1>
            <div className="question-page-content">
                <ClinicCard vm={clinicModel} variant="questions" isLargeFont={vm.isLargeFont} />
                <div className="question-backlog-tools">
                    <button type="button" className="question-primary" data-verify="q-add-open" onClick={() => { vm.setNewQuestionText(''); vm.setIsAdding(true); }}>
                        <Plus width={22} height={22} strokeWidth={2} aria-hidden />
                        <span>新增問題</span>
                    </button>
                    <button
                        type="button"
                        className="question-secondary"
                        data-verify="q-ai"
                        disabled={empty || vm.analysisLoading}
                        onClick={runAi}
                    >
                        <Sun width={22} height={22} strokeWidth={1.8} aria-hidden />
                        <span>{vm.analysisLoading ? '正在整理⋯' : 'AI 幫我整理'}</span>
                    </button>
                </div>

                <QuestionSummary vm={vm} tagCount={tags.size} onShowTags={() => setShowTags(true)} />

                <section className="question-section" aria-label="本次覆診要問">
                    <div className="question-section-header">
                        <QuestionSectionHeading title="本次覆診要問" count={nextClinicQuestions.length} />
                        {nextClinicQuestions.length > 0 && (
                            <button type="button" className="question-doctor-link" aria-label={`給醫生查看全部 ${nextClinicQuestions.length} 題`} onClick={() => setDoctorView(true)}>
                                給醫生查看
                            </button>
                        )}
                    </div>
                    {nextClinicQuestions.length ? (
                        <QuestionCarousel id="clinic-questions" label="本次覆診要問">
                            {nextClinicQuestions.map((q) => {
                                const idx = savedIndex(q);
                                return (
                                    <QuestionCard
                                        key={q}
                                        question={q}
                                        selected
                                        onMove={() => vm.toggleNextClinicQuestion(q)}
                                        onEdit={idx >= 0 ? () => vm.startEditing(idx, savedQuestions[idx]) : undefined}
                                    />
                                );
                            })}
                        </QuestionCarousel>
                    ) : (
                        <div className="question-empty">
                            <ClipboardList size={24} aria-hidden />
                            <strong>尚未選擇覆診問題</strong>
                            <p>{empty ? '新增後，可加入本次覆診。' : '從「尚未加入」選擇想問的問題。'}</p>
                        </div>
                    )}
                </section>

                <section className="question-section" aria-label="尚未加入">
                    <QuestionSectionHeading title="尚未加入" count={pending.length} />
                    {pending.length ? (
                        <QuestionCarousel id="pending-questions" label="尚未加入" focusFirstTagged={showTags}>
                            {pending.map(({ q, index }) => (
                                <div key={`${index}-${q}`} tabIndex={-1} className="question-source" data-tagged={tags.has(q) || undefined}
                                    aria-label={tags.has(q) ? `建議本次討論：${q}` : q}>
                                    <QuestionCard
                                        question={q}
                                        verifyId={String(index)}
                                        categoryTag={tags.get(q)}
                                        onMove={() => vm.toggleNextClinicQuestion(q)}
                                        onEdit={() => vm.startEditing(index, q)}
                                        onDelete={() => confirmThen('刪除這條問題？', '刪除後可在提示中選擇復原。', '確認刪除', () => requestDelete(q))}
                                    />
                                </div>
                            ))}
                        </QuestionCarousel>
                    ) : (
                        <div className="question-empty">
                            <MessageCirclePlus size={24} aria-hidden />
                            <strong>{empty ? '暫時未有問題' : '全部已加入覆診'}</strong>
                            <p>{empty ? '想到想問的，隨時新增。' : '可隨時新增想問的問題。'}</p>
                        </div>
                    )}
                </section>
            </div>

            {pendingDelete !== null && (
                <div className="question-undo-dock">
                    <div role="status" className="question-undo">
                        <span>已刪除問題</span>
                        <button type="button" data-verify="q-undo" onClick={undoDelete}>復原</button>
                    </div>
                </div>
            )}
            {doctorView && (
                <DoctorView date={vm.nextClinicDate} questions={nextClinicQuestions} isLargeFont={vm.isLargeFont} onBack={() => setDoctorView(false)} />
            )}
            <QuestionEditorSheet
                isLargeFont={vm.isLargeFont}
                open={vm.isAdding}
                title="新增問題"
                placeholder="輸入想問醫生的問題"
                value={vm.newQuestionText}
                onChange={vm.setNewQuestionText}
                submitLabel="儲存"
                verify={{ input: 'q-input', submit: 'q-add-confirm' }}
                onSubmit={vm.handleAddQuestion}
                onCancel={() => { vm.setIsAdding(false); vm.setNewQuestionText(''); }}
            />
            <QuestionEditorSheet
                isLargeFont={vm.isLargeFont}
                open={vm.editingIndex !== null}
                title="編輯問題"
                placeholder="輸入問題內容"
                value={vm.editingText}
                onChange={vm.setEditingText}
                submitLabel="保存修改"
                verify={{ input: 'q-edit-input', submit: 'q-edit-save' }}
                onSubmit={vm.handleSaveEdit}
                onCancel={() => { vm.setEditingIndex(null); vm.setEditingText(''); }}
            />
        </div>
    );
};
