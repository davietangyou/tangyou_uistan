/**
 * 問題（覆診問題）視圖：
 * 1. 下次覆診日期卡（給醫生看 與 修改 上下排列）。
 * 2. 「平時儲低的問題」大框（預設收合列表 · N 題，框內正下方放置「＋ 新增問題」）。
 * 3. 「AI 整理覆診重點」（點擊後顯示主題總結、可勾選覆診想問的問題，亦可自己新增問題）。
 * 4. 「覆診問題清單 · N 題 ▾」（預設收合、標題居中；展開為直式編號清單，刪除已隔離至編輯頁）。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Plus, Sparkles } from 'lucide-react';
import type { SavedQuestionsViewProps } from './types';
import { useSavedQuestionsViewModel, type SavedQuestionsViewModel } from './useSavedQuestionsViewModel';
import { useViewActive } from '../../components/shell/viewPane';
import { ClinicCard } from '../HomeView/ClinicCard';
import { useClinicCardModel } from '../HomeView/useClinicCardModel';
import { ClinicQuestionCard, OtherQuestionCard } from './QuestionCards';
import { QuestionEditorSheet } from './QuestionEditorSheet';
import { QuestionSummary } from './QuestionSummary';
import { DoctorView } from './DoctorView';
import { confirmThen } from '../../components/ui';
import { completeClinicVisitQuestions, deleteQuestionByText, localStore, type ClinicStatus } from '../../domain';
import { scrollRoot } from '../../components/shell/scrollRoot';

const same = (a: string, b: string) => a.trim() === b.trim();

export const SavedQuestionsView: React.FC<SavedQuestionsViewProps> = (props) => {
    const vm = useSavedQuestionsViewModel(props);
    const clinicModel = useClinicCardModel({ profile: props.profile, setProfile: props.setProfile, setView: props.setView });
    const [doctorView, setDoctorView] = useState(false);
    const [clinicOpen, setClinicOpen] = useState(false);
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
        dismissClearUndo();
    }, [isActive, consumeFocusOtherIntent]); // eslint-disable-line react-hooks/exhaustive-deps

    // 從「問 AI」點擊「查看清單」跳轉過來時，自動展開並捲動到「平時儲低的問題」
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

    // 覆診完成一鍵清除後 8 秒「復原」快照
    interface ClearSnapshot {
        savedDoctorQuestions: string[];
        nextClinicQuestions: string[];
        nextClinicDate: string;
        clinicStatus: ClinicStatus | undefined;
        analysisResult: SavedQuestionsViewModel['analysisResult'];
        analysisError: string | null;
        kind: 'visit' | 'other';
    }
    const [pendingClearSnapshot, setPendingClearSnapshot] = useState<ClearSnapshot | null>(null);
    const clearUndoTimer = useRef<number | null>(null);

    const dismissClearUndo = useCallback(() => {
        if (clearUndoTimer.current) {
            window.clearTimeout(clearUndoTimer.current);
            clearUndoTimer.current = null;
        }
        setPendingClearSnapshot(null);
    }, []);

    const commitDelete = useCallback((leaving = false) => {
        if (undoTimer.current) { window.clearTimeout(undoTimer.current); undoTimer.current = null; }
        const text = pendingRef.current;
        pendingRef.current = null;
        if (text === null) return;
        setPendingDelete(null);
        if (leaving) localStore.saveProfileDiff(latestProfile.current, deleteQuestionByText(latestProfile.current, text));
        latest.current.handleDeleteQuestionByText(text);
    }, []);

    const undoDelete = () => {
        if (undoTimer.current) { window.clearTimeout(undoTimer.current); undoTimer.current = null; }
        pendingRef.current = null;
        setPendingDelete(null);
    };

    const requestDelete = (text: string) => {
        dismissClearUndo();
        commitDelete();
        pendingRef.current = text;
        setPendingDelete(text);
        undoTimer.current = window.setTimeout(() => commitDelete(), 8000);
    };

    const handleOneTapPostVisitClear = () => {
        commitDelete();
        dismissClearUndo();
        const currentProfile = latestProfile.current;
        const snapshot: ClearSnapshot = {
            savedDoctorQuestions: [...(currentProfile.savedDoctorQuestions || [])],
            nextClinicQuestions: [...(currentProfile.nextClinicQuestions || [])],
            nextClinicDate: clinicModel.nextClinicDate,
            clinicStatus: clinicModel.clinicStatus,
            analysisResult: vm.analysisResult,
            analysisError: vm.analysisError,
            kind: 'visit',
        };
        const updatedProfile = completeClinicVisitQuestions(currentProfile, { clearAllSaved: false });
        props.setProfile(updatedProfile);
        vm.setAnalysisResult(null);
        vm.setAnalysisError(null);
        if (clinicModel.nextClinicDate && clinicModel.clinicStatus !== 'completed') {
            clinicModel.setClinicStatus('completed');
        }
        setPendingClearSnapshot(snapshot);
        clearUndoTimer.current = window.setTimeout(() => {
            clearUndoTimer.current = null;
            setPendingClearSnapshot(null);
        }, 8000);
    };

    const handleClearOtherSavedQuestions = () => {
        commitDelete();
        dismissClearUndo();
        const currentProfile = latestProfile.current;
        const snapshot: ClearSnapshot = {
            savedDoctorQuestions: [...(currentProfile.savedDoctorQuestions || [])],
            nextClinicQuestions: [...(currentProfile.nextClinicQuestions || [])],
            nextClinicDate: clinicModel.nextClinicDate,
            clinicStatus: clinicModel.clinicStatus,
            analysisResult: vm.analysisResult,
            analysisError: vm.analysisError,
            kind: 'other',
        };
        props.setProfile({
            ...currentProfile,
            savedDoctorQuestions: [...(currentProfile.nextClinicQuestions || [])],
        });
        setPendingClearSnapshot(snapshot);
        clearUndoTimer.current = window.setTimeout(() => {
            clearUndoTimer.current = null;
            setPendingClearSnapshot(null);
        }, 8000);
    };

    const undoPostVisitClear = () => {
        const snap = pendingClearSnapshot;
        if (!snap) return;
        dismissClearUndo();
        props.setProfile({
            ...latestProfile.current,
            savedDoctorQuestions: snap.savedDoctorQuestions,
            nextClinicQuestions: snap.nextClinicQuestions,
        });
        if (snap.kind === 'visit') {
            vm.setAnalysisResult(snap.analysisResult);
            vm.setAnalysisError(snap.analysisError);
            if (snap.nextClinicDate && snap.clinicStatus) {
                clinicModel.setClinicStatus(snap.clinicStatus);
            }
        }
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
            dismissClearUndo();
        };
    }, [commitDelete, dismissClearUndo]);

    useEffect(() => {
        if (!aiAfterCommit || pendingDelete !== null) return;
        setAiAfterCommit(false);
        void vm.handleRefreshAnalysis();
    }, [aiAfterCommit, pendingDelete, vm.savedQuestions, vm.nextClinicQuestions]); // eslint-disable-line react-hooks/exhaustive-deps

    const runAi = () => {
        dismissClearUndo();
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

    const hasSummary = Boolean(vm.analysisResult || vm.analysisError);
    const hasClearableVisitData = nextClinicQuestions.length > 0 || hasSummary;
    const isVisitDueOrPast = Boolean(
        clinicModel.nextClinicDate &&
        clinicModel.clinicStatus !== 'completed' &&
        (clinicModel.dateReminderStatus === 'TODAY' || clinicModel.dateReminderStatus === 'PAST')
    );

    return (
        <div className={`rx${vm.isLargeFont ? ' rx-lf' : ''} questions-scope question-page`} data-empty={empty}>
            <h1 className="sr-only">問題</h1>
            <div className="question-page-content">
                {/* 1. 下次覆診日期卡（給醫生看 與 修改 上下排列） */}
                <ClinicCard
                    vm={clinicModel}
                    variant="questions"
                    isLargeFont={vm.isLargeFont}
                    onOpenDoctorView={() => setDoctorView(true)}
                />

                {isVisitDueOrPast && hasClearableVisitData && (
                    <div className="question-postvisit-banner" role="region" aria-label="覆診完成整理">
                        <div className="question-postvisit-banner-text">
                            <strong>
                                {clinicModel.dateReminderStatus === 'TODAY' ? '今日覆診完畢？' : '覆診日期已過，睇完醫生？'}
                            </strong>
                            <span>按一下即清空今次覆診清單與 AI 摘要（平時儲低的問題會保留）。</span>
                        </div>
                        <button
                            type="button"
                            className="question-postvisit-banner-btn"
                            data-verify="q-postvisit-clear-banner"
                            onClick={handleOneTapPostVisitClear}
                        >
                            <CheckCircle2 width={16} height={16} strokeWidth={2.2} aria-hidden />
                            <span>一鍵清空今次紀錄</span>
                        </button>
                    </div>
                )}

                {/* 2. 雙欄粉彩卡（仿「問 AI」節奏）：平時儲低的問題 ｜ 新增問題 */}
                <section ref={otherSectionRef} className="question-section question-bento-section" aria-label="平時儲低的問題與新增">
                    <div className="question-bento-grid">
                        <button
                            type="button"
                            className={`question-bento-card is-sage${otherOpen ? ' is-open' : ''}`}
                            aria-expanded={otherOpen}
                            aria-controls="other-saved-questions-list"
                            onClick={() => setOtherOpen((v) => !v)}
                        >
                            <span className="question-bento-mark" aria-hidden>
                                <Bookmark width={21} height={21} strokeWidth={1.9} />
                            </span>
                            <span className="question-bento-go" aria-hidden>
                                <ChevronDown
                                    width={18}
                                    height={18}
                                    className={`question-other-chevron${otherOpen ? ' is-open' : ''}`}
                                />
                            </span>
                            <span className="question-bento-title">平時儲低的問題</span>
                            <span className="question-bento-desc">
                                共 {otherSavedQuestions.length} 題 · {otherOpen ? '收合' : '點此查看'}
                            </span>
                        </button>
                        <button
                            type="button"
                            className="question-bento-card is-sky"
                            data-verify="q-add-open"
                            onClick={() => {
                                vm.setNewQuestionText('');
                                vm.setAddDirectlyToClinic(false);
                                vm.setIsAdding(true);
                            }}
                        >
                            <span className="question-bento-mark" aria-hidden>
                                <Plus width={22} height={22} strokeWidth={2.1} />
                            </span>
                            <span className="question-bento-go" aria-hidden>
                                <ChevronRight width={18} height={18} />
                            </span>
                            <span className="question-bento-title">新增問題</span>
                            <span className="question-bento-desc">輸入或語音記低</span>
                        </button>
                    </div>
                    {otherOpen && (
                        <div className="question-saved-drawer">
                            {otherSavedQuestions.length > 0 ? (
                                <>
                                    <ul id="other-saved-questions-list" className="question-vertical-list question-saved-box-list">
                                        {otherSavedQuestions.map(({ q, index }) => (
                                            <OtherQuestionCard
                                                key={`${index}-${q}`}
                                                question={q}
                                                verifyId={String(index)}
                                                onAddToClinic={() => {
                                                    dismissClearUndo();
                                                    setClinicOpen(true);
                                                    vm.toggleNextClinicQuestion(q);
                                                }}
                                                onEdit={() => vm.startEditingText(q)}
                                            />
                                        ))}
                                    </ul>
                                    <button
                                        type="button"
                                        className="question-other-clear-all-btn"
                                        data-verify="q-other-clear-all"
                                        onClick={() => {
                                            confirmThen(
                                                '清空平時儲低的問題？',
                                                `將會清空以上 ${otherSavedQuestions.length} 條備用問題，清空後 8 秒內可按「復原」。`,
                                                '確認清空',
                                                handleClearOtherSavedQuestions,
                                            );
                                        }}
                                    >
                                        清空以上 {otherSavedQuestions.length} 條備用問題
                                    </button>
                                </>
                            ) : (
                                <p id="other-saved-questions-list" className="question-saved-empty">
                                    暫時未有平時儲低的問題，可按右邊「新增問題」或在「問 AI」時儲存問題。
                                </p>
                            )}
                        </div>
                    )}
                </section>

                {/* 3. AI 整理覆診重點：全頁唯一深色主按鈕，集中視覺焦點 */}
                <div className="question-action-stack">
                    <section className="question-ai-card" aria-label="AI 整理覆診重點">
                        <div className="question-ai-card-info">
                            <span className="question-ai-card-icon" aria-hidden>
                                <Sparkles width={23} height={23} strokeWidth={2} />
                            </span>
                            <div className="question-ai-card-copy">
                                <strong>AI 整理覆診重點</strong>
                                <span>
                                    {empty
                                        ? '先新增或儲起 1 條問題，即可幫你濃縮成精簡問診建議。'
                                        : `已收集 ${visibleTotal} 條問題，幫你濃縮成精簡問診建議。`}
                                </span>
                            </div>
                        </div>
                        <button
                            type="button"
                            className="question-ai-btn"
                            data-verify="q-ai"
                            disabled={empty || vm.analysisLoading}
                            onClick={runAi}
                        >
                            <Sparkles width={18} height={18} strokeWidth={2.1} aria-hidden />
                            <span>
                                {vm.analysisLoading
                                    ? '正在整理覆診重點⋯'
                                    : vm.analysisResult
                                        ? '重新整理重點'
                                        : '幫我整理重點'}
                            </span>
                        </button>
                    </section>

                    <QuestionSummary
                        vm={vm}
                        onAddCustomQuestion={() => {
                            vm.setNewQuestionText('');
                            vm.setAddDirectlyToClinic(true);
                            vm.setIsAdding(true);
                        }}
                    />
                </div>

                <h2 className="question-clinic-eyebrow">準備帶去覆診</h2>

                {/* 4. 覆診問題清單 · N 題 ▾（無邊框純白底卡，靠底色與字級層次分層） */}
                <section ref={clinicSectionRef} className="question-section question-clinic-section" aria-label="覆診問題清單">
                    <button
                        type="button"
                        className="question-other-toggle question-clinic-toggle"
                        aria-expanded={clinicOpen}
                        aria-controls="clinic-questions-list"
                        onClick={() => setClinicOpen((v) => !v)}
                    >
                        <span className="question-toggle-heading-group">
                            <span className="question-clinic-mark" aria-hidden>
                                <ClipboardList width={21} height={21} strokeWidth={1.9} />
                            </span>
                            <span className="question-clinic-heading-stack">
                                <span className="question-other-toggle-title">
                                    覆診問題清單
                                    <span className="question-other-toggle-count">· {nextClinicQuestions.length} 題</span>
                                </span>
                                {!clinicOpen && nextClinicQuestions.length > 0 && (
                                    <span className="question-clinic-preview">
                                        1. {nextClinicQuestions[0]}
                                    </span>
                                )}
                            </span>
                        </span>
                        <ChevronDown
                            width={20}
                            height={20}
                            className={`question-other-chevron${clinicOpen ? ' is-open' : ''}`}
                            aria-hidden
                        />
                    </button>
                    {clinicOpen && (
                        nextClinicQuestions.length > 0 ? (
                            <ol id="clinic-questions-list" className="question-vertical-list question-other-list">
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
                            <div id="clinic-questions-list" className="question-empty question-other-list">
                                <span className="question-empty-emblem" aria-hidden>
                                    <ClipboardList size={22} strokeWidth={2} />
                                </span>
                                <strong>「覆診問題清單」暫時未有題目</strong>
                                <p>
                                    {otherSavedQuestions.length > 0
                                        ? '可按上方「AI 整理覆診重點」挑選或自己新增問題，亦可從「平時儲低的問題」加入。'
                                        : '可按上方「新增問題」，或按「AI 整理覆診重點」挑選覆診問題。'}
                                </p>
                            </div>
                        )
                    )}
                </section>

                {hasClearableVisitData && !isVisitDueOrPast && (
                    <button
                        type="button"
                        className="question-postvisit-quiet-btn"
                        data-verify="q-postvisit-clear"
                        onClick={handleOneTapPostVisitClear}
                    >
                        <CheckCircle2 width={16} height={16} strokeWidth={2} aria-hidden />
                        <span>睇完醫生？一鍵清空今次清單及摘要</span>
                    </button>
                )}
            </div>

            {pendingDelete !== null ? (
                <div className="question-undo-dock">
                    <div role="status" className="question-undo">
                        <span>已刪除問題</span>
                        <button type="button" data-verify="q-undo" onClick={undoDelete}>復原</button>
                    </div>
                </div>
            ) : pendingClearSnapshot !== null && (
                <div className="question-undo-dock">
                    <div role="status" className="question-undo">
                        <span>
                            {pendingClearSnapshot.kind === 'other'
                                ? '已清空平時儲低的問題'
                                : '已清空今次清單及摘要'}
                        </span>
                        <button type="button" data-verify="q-postvisit-undo" onClick={undoPostVisitClear}>按錯了？復原</button>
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
                title="新增想問的問題"
                placeholder="輸入或用語音說出想問醫生的問題"
                value={vm.newQuestionText}
                onChange={vm.setNewQuestionText}
                submitLabel="儲存"
                verify={{ input: 'q-input', submit: 'q-add-confirm' }}
                onSubmit={() => {
                    dismissClearUndo();
                    if (vm.addDirectlyToClinic) setClinicOpen(true);
                    else setOtherOpen(true);
                    vm.handleAddQuestion();
                }}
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
