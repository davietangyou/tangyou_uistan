/**
 * 問題（覆診問題）視圖：
 * 1. 下次覆診日期卡（只有「修改」選項）。
 * 2. 「AI 幫我整理覆診問題」（點擊後顯示 3–5 個主題總結＋3–5 題精選問診建議，每題可直接勾選加入「覆診要問」）。
 * 3. 「＋ 添加想問的問題」（手動／語音輸入，可選直接加入「覆診要問」）。
 * 4. 「覆診要問」（直式清晰清單，附「給醫生查看」，每題可直接編輯、移出或刪除）。
 * 5. 「其他已保存問題 · N 題 ▾」（預設收合的下拉區，展開可查看／挑選加入或刪除；0 題時自動隱藏）。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ClipboardList, Plus, Sparkles } from 'lucide-react';
import type { SavedQuestionsViewProps } from './types';
import { useSavedQuestionsViewModel } from './useSavedQuestionsViewModel';
import { useViewActive } from '../../components/shell/viewPane';
import { ClinicCard } from '../HomeView/ClinicCard';
import { useClinicCardModel } from '../HomeView/useClinicCardModel';
import { ClinicQuestionCard, OtherQuestionCard, QuestionSectionHeading } from './QuestionCards';
import { QuestionEditorSheet } from './QuestionEditorSheet';
import { QuestionSummary } from './QuestionSummary';
import { DoctorView } from './DoctorView';
import { confirmThen } from '../../components/ui';
import { deleteQuestionByText, persistProfile } from '../../domain';
import { scrollRoot } from '../../components/shell/scrollRoot';

const same = (a: string, b: string) => a.trim() === b.trim();

export const SavedQuestionsView: React.FC<SavedQuestionsViewProps> = (props) => {
    const vm = useSavedQuestionsViewModel(props);
    const clinicModel = useClinicCardModel({ profile: props.profile, setProfile: props.setProfile, setView: props.setView });
    const [doctorView, setDoctorView] = useState(false);
    const [otherOpen, setOtherOpen] = useState(false);
    const [pendingFocusOther, setPendingFocusOther] = useState(false);
    const clinicSectionRef = useRef<HTMLElement>(null);
    const otherSectionRef = useRef<HTMLElement>(null);

    // 離場時保持掛載（保留 AI 整理結果），只收起編輯彈窗與立即寫入待刪除項目。
    const isActive = useViewActive();
    const consumeFocusOtherIntent = useCallback(() => {
        let shouldFocus = false;
        try {
            if (sessionStorage.getItem('ds:focus-other-saved-questions') === '1') {
                sessionStorage.removeItem('ds:focus-other-saved-questions');
                shouldFocus = true;
            }
        } catch { /* ignore */ }
        if (shouldFocus) {
            setDoctorView(false);
            setOtherOpen(true);
            setPendingFocusOther(true);
        }
    }, []);

    useEffect(() => {
        const onFocusOther = () => {
            if (isActive) consumeFocusOtherIntent();
        };
        window.addEventListener('ds:focus-other-saved-questions', onFocusOther);
        return () => window.removeEventListener('ds:focus-other-saved-questions', onFocusOther);
    }, [isActive, consumeFocusOtherIntent]);

    useEffect(() => {
        if (isActive) {
            consumeFocusOtherIntent();
            return;
        }
        vm.cancelEditing();
        vm.setIsAdding(false);
        vm.setIsEditingDate(false);
        vm.setTempClinicDate(vm.nextClinicDate);
        clinicModel.setIsEditingDate(false);
        setDoctorView(false);
        commitDelete();
    }, [isActive, consumeFocusOtherIntent]); // eslint-disable-line react-hooks/exhaustive-deps

    // 從「問 AI」點擊「查看清單」跳轉過來時，自動展開並捲動到「其他已儲存問題」
    useEffect(() => {
        if (!pendingFocusOther || !isActive) return;
        const timer = window.setTimeout(() => {
            setPendingFocusOther(false);
            const target = otherSectionRef.current ?? clinicSectionRef.current;
            if (!target) return;
            const scroller = scrollRoot();
            const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 16;
            const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            scroller.scrollTo({ top: Math.max(0, Math.round(top)), behavior: reduce ? 'auto' : 'smooth' });
        }, 80);
        return () => window.clearTimeout(timer);
    }, [pendingFocusOther, isActive]);

    // 刪除後 8 秒「復原」提示
    const [pendingDelete, setPendingDelete] = useState<string | null>(null);
    const [aiAfterCommit, setAiAfterCommit] = useState(false);
    const undoTimer = useRef<number | null>(null);
    const latest = useRef(vm);
    latest.current = vm;
    const latestProfile = useRef(props.profile);
    latestProfile.current = props.profile;
    const pendingRef = useRef<string | null>(null);

    const commitDelete = useCallback((leaving = false) => {
        if (undoTimer.current) { window.clearTimeout(undoTimer.current); undoTimer.current = null; }
        const text = pendingRef.current;
        pendingRef.current = null;
        if (text === null) return;
        setPendingDelete(null);
        if (leaving) persistProfile(deleteQuestionByText(latestProfile.current, text));
        latest.current.handleDeleteQuestionByText(text);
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
    }, [aiAfterCommit, pendingDelete, vm.savedQuestions, vm.nextClinicQuestions]); // eslint-disable-line react-hooks/exhaustive-deps

    const runAi = () => {
        if (pendingDelete !== null) {
            commitDelete();
            setAiAfterCommit(true);
            return;
        }
        void vm.handleRefreshAnalysis();
    };

    const hidden = (q: string) => pendingDelete !== null && same(q, pendingDelete);

    const nextClinicQuestions = useMemo(
        () => vm.nextClinicQuestions.filter((q) => !hidden(q)),
        [vm.nextClinicQuestions, pendingDelete], // eslint-disable-line react-hooks/exhaustive-deps
    );

    const otherSavedQuestions = useMemo(
        () => vm.savedQuestions
            .map((q, index) => ({ q, index }))
            .filter(({ q }) => !hidden(q) && !vm.nextClinicQuestions.some((n) => same(n, q))),
        [vm.savedQuestions, vm.nextClinicQuestions, pendingDelete], // eslint-disable-line react-hooks/exhaustive-deps
    );

    const visibleTotal = useMemo(
        () => vm.allUniqueQuestions.filter((q) => !hidden(q)).length,
        [vm.allUniqueQuestions, pendingDelete], // eslint-disable-line react-hooks/exhaustive-deps
    );
    const empty = visibleTotal === 0;

    return (
        <div className={`rx${vm.isLargeFont ? ' rx-lf' : ''} questions-scope question-page`} data-empty={empty}>
            <h1 className="sr-only">問題</h1>
            <div className="question-page-content">
                {/* 1. 下次覆診日期卡（右上角小「修改」＋ 底部主按鈕「給醫生查看（摘要與清單）」） */}
                <ClinicCard
                    vm={clinicModel}
                    variant="questions"
                    isLargeFont={vm.isLargeFont}
                    onOpenDoctorView={() => setDoctorView(true)}
                />

                {/* 2. 整理與補充：上下排列，突出「AI 整理覆診問題」主按鈕 */}
                <div className="question-action-stack">
                    <button
                        type="button"
                        className="question-ai-btn"
                        data-verify="q-ai"
                        disabled={empty || vm.analysisLoading}
                        onClick={runAi}
                    >
                        <Sparkles width={20} height={20} strokeWidth={2.2} aria-hidden />
                        <span>{vm.analysisLoading ? '正在整理覆診問題⋯' : 'AI 整理覆診問題'}</span>
                    </button>
                    <button
                        type="button"
                        className="question-add-btn"
                        data-verify="q-add-open"
                        onClick={() => {
                            vm.setNewQuestionText('');
                            vm.setAddDirectlyToClinic(true);
                            vm.setIsAdding(true);
                        }}
                    >
                        <Plus width={18} height={18} strokeWidth={2.2} aria-hidden />
                        <span>添加其他覆診問題</span>
                    </button>

                    {/* AI 整理結果（3–5 個主題總結＋3–5 題精選問診建議，可直接勾選加入「覆診問題清單」） */}
                    <QuestionSummary vm={vm} />
                </div>

                {/* 3. 覆診問題清單（直式清晰編號清單；刪除已隔離至編輯頁內以防誤觸） */}
                <section ref={clinicSectionRef} className="question-section" aria-label="覆診問題清單">
                    <div className="question-section-header">
                        <QuestionSectionHeading title="覆診問題清單" count={nextClinicQuestions.length} />
                    </div>
                    {nextClinicQuestions.length > 0 ? (
                        <ol className="question-vertical-list">
                            {nextClinicQuestions.map((q, index) => (
                                <ClinicQuestionCard
                                    key={q}
                                    index={index}
                                    question={q}
                                    onEdit={() => vm.startEditingText(q)}
                                    onMoveOut={() => vm.toggleNextClinicQuestion(q)}
                                />
                            ))}
                        </ol>
                    ) : (
                        <div className="question-empty">
                            <ClipboardList size={24} aria-hidden />
                            <strong>覆診問題清單暫時未有題目</strong>
                            <p>
                                {otherSavedQuestions.length > 0
                                    ? '可按上方「AI 整理覆診問題」勾選建議，或在下方「已儲存問題」挑選加入。'
                                    : '按上方「＋ 添加其他覆診問題」手動或語音輸入，亦可從「問 AI」儲存問題。'}
                            </p>
                        </div>
                    )}
                </section>

                {/* 5. 已儲存問題 · N 題 ▾（預設收合；0 題時自動隱藏） */}
                {otherSavedQuestions.length > 0 && (
                    <section ref={otherSectionRef} className="question-section question-other-section" aria-label="已儲存問題">
                        <button
                            type="button"
                            className="question-other-toggle"
                            aria-expanded={otherOpen}
                            aria-controls="other-saved-questions-list"
                            onClick={() => setOtherOpen((v) => !v)}
                        >
                            <span className="question-other-toggle-title">
                                已儲存問題
                                <span className="question-other-toggle-count">· {otherSavedQuestions.length} 題</span>
                            </span>
                            <ChevronDown
                                width={20}
                                height={20}
                                className={`question-other-chevron${otherOpen ? ' is-open' : ''}`}
                                aria-hidden
                            />
                        </button>
                        {otherOpen && (
                            <ul id="other-saved-questions-list" className="question-vertical-list question-other-list">
                                {otherSavedQuestions.map(({ q, index }) => (
                                    <OtherQuestionCard
                                        key={`${index}-${q}`}
                                        question={q}
                                        verifyId={String(index)}
                                        onAddToClinic={() => vm.toggleNextClinicQuestion(q)}
                                        onEdit={() => vm.startEditingText(q)}
                                    />
                                ))}
                            </ul>
                        )}
                    </section>
                )}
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
                <DoctorView
                    questions={nextClinicQuestions}
                    glucoseRecords={props.glucoseRecords}
                    hba1cRecords={props.hba1cRecords}
                    isLargeFont={vm.isLargeFont}
                    onBack={() => setDoctorView(false)}
                />
            )}
            <QuestionEditorSheet
                isLargeFont={vm.isLargeFont}
                open={vm.isAdding}
                title="添加其他覆診問題"
                placeholder="輸入或用語音說出想問醫生的問題"
                value={vm.newQuestionText}
                onChange={vm.setNewQuestionText}
                submitLabel="儲存"
                verify={{ input: 'q-input', submit: 'q-add-confirm' }}
                onSubmit={vm.handleAddQuestion}
                onCancel={() => { vm.setIsAdding(false); vm.setNewQuestionText(''); }}
                addToClinicOption={{
                    checked: vm.addDirectlyToClinic,
                    onChange: vm.setAddDirectlyToClinic,
                }}
            />
            <QuestionEditorSheet
                isLargeFont={vm.isLargeFont}
                open={vm.editingOriginalText !== null || vm.editingIndex !== null}
                title="編輯問題"
                placeholder="輸入或用語音修改問題內容"
                value={vm.editingText}
                onChange={vm.setEditingText}
                submitLabel="儲存修改"
                verify={{ input: 'q-edit-input', submit: 'q-edit-save' }}
                onSubmit={vm.handleSaveEdit}
                onCancel={vm.cancelEditing}
                onDelete={() => {
                    const target = vm.editingOriginalText
                        ?? (vm.editingIndex !== null ? vm.savedQuestions[vm.editingIndex] ?? null : null);
                    if (!target) return;
                    confirmThen(
                        '刪除這條問題？',
                        '刪除後可在底部提示中選擇復原。',
                        '確認刪除',
                        () => {
                            vm.cancelEditing();
                            requestDelete(target);
                        },
                    );
                }}
            />
        </div>
    );
};
