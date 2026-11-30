import {useEffect, useState} from 'react';
import {CalendarDays, Check, X} from 'lucide-react';
import {View} from '../../utils/types';
import {appConfirm, BottomSheet, Toast} from '../../components/ui';
import type {ClinicCardModel} from './useClinicCardModel';

/** zh-HK long date, as the reference appointmentDateLabel: 2026年9月18日星期五. */
export function appointmentDateLabel(date: string): string {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    const d = new Date(`${date}T12:00:00`);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('zh-HK', {year: 'numeric', month: 'long', day: 'numeric', weekday: 'long'}).format(d);
}

/**
 * 覆診安排 — the reference AppointmentCard (summary variant) on our stored
 * fields (nextClinicDate / Time / Location). 標記完成 / 取消覆診 are stored in
 * the UI-only key dia_clinic_status (domain/uiState.ts), never in dia_profile,
 * so they cannot reach a 問 AI request.
 */
/** 2026/09/18（五）, as the reference questions variant. */
function compactDateLabel(date: string): string {
    const d = new Date(`${date}T12:00:00`);
    const wd = new Intl.DateTimeFormat('zh-HK', {weekday: 'narrow'}).format(d);
    return `${date.replaceAll('-', '/')}（${wd}）`;
}

export function ClinicCard({vm, variant = 'summary', isLargeFont = false}: {vm: ClinicCardModel; variant?: 'summary' | 'questions'; isLargeFont?: boolean}) {
    const compact = variant === 'questions';
    const hook = (name: string) => (compact ? `q-clinic-${name}` : `home-clinic-${name}`);
    const {
        setView,
        nextClinicDate, nextClinicTime, nextClinicLocation,
        tempTime, setTempTime, tempLocation, setTempLocation,
        isEditingDate, setIsEditingDate,
        tempDate, setTempDate,
        dateReminderStatus,
        handleSaveDate,
        clinicStatus, setClinicStatus,
    } = vm;
    const [toast, setToast] = useState<string | null>(null);
    useEffect(() => {
        if (!toast) return;
        const t = window.setTimeout(() => setToast(null), 3200);
        return () => window.clearTimeout(t);
    }, [toast]);
    const cancelEdit = () => {
        setTempDate(nextClinicDate);
        setTempTime(nextClinicTime);
        setTempLocation(nextClinicLocation);
        setIsEditingDate(false);
    };
    const openEditor = () => {
        setTempDate(nextClinicDate || new Date().toISOString().split('T')[0]);
        setTempTime(nextClinicTime);
        setTempLocation(nextClinicLocation);
        setIsEditingDate(true);
    };
    const label = appointmentDateLabel(nextClinicDate);
    const status = label ? clinicStatus : undefined;
    const active = status === 'scheduled';
    const changeStatus = (next: 'completed' | 'cancelled') => {
        const done = next === 'completed';
        void appConfirm(done ? '完成後將停止顯示這次覆診的提醒。' : '取消後將停止顯示這次覆診的提醒。', {
            title: done ? '標記這次覆診為完成？' : '取消這次覆診？',
            confirmLabel: done ? '確認完成' : '確認取消',
        }).then((ok) => {
            if (!ok) return;
            setClinicStatus(next);
            setToast(done ? '已標記覆診為完成。' : '已取消這次覆診。');
        });
    };

    return (
        <section className={`care-card care-lilac appointment-card ${compact ? 'appointment-compact' : 'appointment-summary'}`} aria-label="下次覆診">
            <div className="appointment-heading-and-date">
                <div className="appointment-heading">
                    {!compact && <p className="care-eyebrow">覆診安排</p>}
                    <h2>
                        {compact && <CalendarDays size={20} aria-hidden />}
                        {active || !status ? '下次覆診' : '最近覆診'}
                    </h2>
                </div>
                <p className="appointment-date">
                    {label && compact ? (
                        <time dateTime={nextClinicDate} aria-label={label}>{compactDateLabel(nextClinicDate)}</time>
                    ) : label
                        ? label.split(/(?=星期)/).map((part) => <span key={part} className="appointment-date-part">{part}</span>)
                        : '尚未設定覆診日期'}
                </p>
            </div>
            {label && (nextClinicTime || nextClinicLocation) && (
                <div className="appointment-meta">
                    {nextClinicTime && <p>時間：{nextClinicTime}</p>}
                    {nextClinicLocation && <p>地點：{nextClinicLocation}</p>}
                </div>
            )}
            {active && dateReminderStatus === 'PAST' && <p className="care-warning">這個覆診日期已過，請更新下次安排。</p>}
            {active && dateReminderStatus === 'TODAY' && <p className="appointment-status">今天覆診</p>}
            <div className="appointment-actions">
                <button
                    type="button"
                    className="care-secondary"
                    data-verify={hook('edit')}
                    onClick={openEditor}
                    aria-label={active && label ? (compact ? '修改資料' : '修改覆診資料') : undefined}
                >
                    {active && label ? (compact ? '修改資料' : '修改覆診資料') : label ? '設定新覆診' : '新增覆診資料'}
                </button>
                {!compact && (
                    <button type="button" className="care-secondary" onClick={() => setView(View.SavedQuestions)}>
                        查看覆診清單
                    </button>
                )}
            </div>
            {active && label && (
                <div className="appointment-actions appointment-status-actions">
                    <button type="button" className="care-secondary" data-verify={hook('done')} onClick={() => changeStatus('completed')}>
                        <Check size={18} aria-hidden />
                        標記完成
                    </button>
                    <button type="button" className="care-secondary" data-verify={hook('cancel')} onClick={() => changeStatus('cancelled')}>
                        <X size={18} aria-hidden />
                        取消覆診
                    </button>
                </div>
            )}
            {toast && <Toast tone="success" className="ds-shell-toast">{toast}</Toast>}

            {/* 覆診資料: the reference appointment editor — a centred card on 首頁, an inset bottom card on 問題.
                Same fields and the same save as before (no new validation: what is stored is unchanged). */}
            <BottomSheet open={isEditingDate} onClose={cancelEdit} hideClose card={compact ? 'bottom' : 'center'} className="clinic-editor-sheet">
                <div className={`rx${isLargeFont ? ' rx-lf' : ''} appointment-editor${compact ? ' question-appointment-panel' : ''}`}>
                    <form className="care-card med-editor" noValidate aria-labelledby={`${hook('editor')}-t`} onSubmit={(e) => { e.preventDefault(); handleSaveDate(); }}>
                        <div className="appointment-editor-heading">
                            <h2 id={`${hook('editor')}-t`}>覆診資料</h2>
                        </div>
                        <label className="care-field">
                            覆診日期
                            <input type="date" data-verify={hook('date')} value={tempDate} onChange={(e) => setTempDate(e.target.value)} />
                        </label>
                        <label className="care-field">
                            覆診時間（選填）
                            <input type="time" data-verify={hook('time')} value={tempTime} onChange={(e) => setTempTime(e.target.value)} />
                        </label>
                        <label className="care-field">
                            診所／地點（選填）
                            <input
                                type="text"
                                data-verify={hook('location')}
                                value={tempLocation}
                                placeholder={compact ? '請填寫診所或地點' : undefined}
                                maxLength={80}
                                onChange={(e) => setTempLocation(e.target.value)}
                            />
                        </label>
                        <div className="care-actions">
                            <button type="submit" className="care-primary" data-verify={hook('save')}>儲存覆診資料</button>
                            <button type="button" className="care-secondary" onClick={cancelEdit}>取消</button>
                        </div>
                    </form>
                </div>
            </BottomSheet>
        </section>
    );
}
