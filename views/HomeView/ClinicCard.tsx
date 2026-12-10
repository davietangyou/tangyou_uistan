import {CalendarDays, ChevronRight, FileText} from 'lucide-react';
import {View} from '../../utils/types';
import {BottomSheet} from '../../components/ui';
import {localTodayYmd, normalizeClinicDateYmd} from '../../domain/clinicDate';
import type {ClinicCardModel} from './useClinicCardModel';

/** zh-HK long date, as the reference appointmentDateLabel: 2026年9月18日星期五. */
export function appointmentDateLabel(date: string): string {
    const normalized = normalizeClinicDateYmd(date);
    if (!normalized) return '';
    const d = new Date(`${normalized}T12:00:00`);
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
    const normalized = normalizeClinicDateYmd(date);
    if (!normalized) return '';
    const d = new Date(`${normalized}T12:00:00`);
    const wd = new Intl.DateTimeFormat('zh-HK', {weekday: 'narrow'}).format(d);
    return `${normalized.replaceAll('-', '/')}（${wd}）`;
}

function summaryDateLabel(date: string): string {
    const normalized = normalizeClinicDateYmd(date);
    if (!normalized) return '';
    const d = new Date(`${normalized}T12:00:00`);
    if (Number.isNaN(d.getTime())) return '';
    const md = new Intl.DateTimeFormat('zh-HK', {year: 'numeric', month: 'long', day: 'numeric'}).format(d);
    const wd = new Intl.DateTimeFormat('zh-HK', {weekday: 'narrow'}).format(d);
    return `${md}（${wd}）`;
}

function calendarParts(date: string): { month: string; day: string; weekday: string } | null {
    const normalized = normalizeClinicDateYmd(date);
    if (!normalized) return null;
    const d = new Date(`${normalized}T12:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    return {
        month: `${d.getMonth() + 1}月`,
        day: String(d.getDate()),
        weekday: new Intl.DateTimeFormat('zh-HK', { weekday: 'short' }).format(d),
    };
}

export function ClinicCard({
    vm,
    variant = 'summary',
    isLargeFont = false,
    onOpenDoctorView,
}: {
    vm: ClinicCardModel;
    variant?: 'summary' | 'questions';
    isLargeFont?: boolean;
    onOpenDoctorView?: () => void;
}) {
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
        clinicStatus,
    } = vm;
    const cancelEdit = () => {
        setTempDate(nextClinicDate);
        setTempTime(nextClinicTime);
        setTempLocation(nextClinicLocation);
        setIsEditingDate(false);
    };
    const label = appointmentDateLabel(nextClinicDate);
    const cal = calendarParts(nextClinicDate);
    const status = label ? clinicStatus : undefined;
    const active = status === 'scheduled';
    const completed = status === 'completed';
    const isVisitToday = Boolean(label && active && dateReminderStatus === 'TODAY');

    const openEditor = () => {
        const normalized = normalizeClinicDateYmd(nextClinicDate);
        setTempDate(completed ? '' : (normalized || localTodayYmd()));
        setTempTime(completed ? '' : nextClinicTime);
        setTempLocation(nextClinicLocation);
        setIsEditingDate(true);
    };

    const metaParts = [nextClinicTime, nextClinicLocation].filter(Boolean);

    return (
        <section className={compact ? 'appointment-card appointment-compact' : 'care-card care-lilac appointment-card appointment-summary'} aria-label="下次覆診">
            {compact ? (
                <div className="appointment-compact-row">
                    <button
                        type="button"
                        className="appointment-compact-info-btn"
                        data-verify={hook('edit')}
                        onClick={openEditor}
                        aria-label={completed ? '設定下次覆診日期' : '修改下次覆診日期'}
                    >
                        <span className={`appointment-cal-badge${!cal ? ' is-empty' : ''}${completed ? ' is-completed' : ''}`} aria-hidden>
                            {cal ? (
                                <>
                                    <span className="appointment-cal-month">{cal.month}</span>
                                    <span className="appointment-cal-day">{cal.day}</span>
                                </>
                            ) : (
                                <CalendarDays size={20} strokeWidth={1.85} />
                            )}
                        </span>
                        <span className="appointment-compact-main">
                            <span className="appointment-compact-label">
                                <span>{completed ? '最近覆診（已完成）' : '下次覆診'}</span>
                                <span className="appointment-compact-edit-hint" aria-hidden>
                                    · {completed ? '設新日期' : label ? '修改' : '設定'}
                                </span>
                            </span>
                            <span className="appointment-date appointment-compact-date">
                                {label ? (
                                    <time dateTime={nextClinicDate} aria-label={label}>{compactDateLabel(nextClinicDate)}</time>
                                ) : (
                                    '尚未設定日期'
                                )}
                            </span>
                            {label && metaParts.length > 0 && (
                                <span className="appointment-compact-meta">{metaParts.join(' · ')}</span>
                            )}
                            {label && completed && (
                                <span className="appointment-status is-completed">已完成今次覆診</span>
                            )}
                            {label && !completed && dateReminderStatus === 'PAST' && (
                                <span className="care-warning">覆診日期已過，輕觸可更新</span>
                            )}
                            {label && !completed && dateReminderStatus === 'TODAY' && (
                                <span className="appointment-status">今天覆診</span>
                            )}
                        </span>
                    </button>
                    {onOpenDoctorView && (
                        <button
                            type="button"
                            className="appointment-doctor-cta"
                            aria-label="給醫生看"
                            onClick={onOpenDoctorView}
                        >
                            <FileText size={15} strokeWidth={2} aria-hidden />
                            <span>給醫生看</span>
                        </button>
                    )}
                </div>
            ) : (
                <>
                    <div className="appointment-heading-and-date">
                        <div className="appointment-heading">
                            <h2>
                                {active || !status ? '下次覆診' : '最近覆診'}
                                {active && dateReminderStatus === 'TODAY' && (
                                    <span className="appointment-inline-status" data-tone="today">今天覆診</span>
                                )}
                                {active && dateReminderStatus === 'PAST' && (
                                    <span className="appointment-inline-status" data-tone="past">日期已過</span>
                                )}
                            </h2>
                        </div>
                        <p className="appointment-date">
                            {label ? (
                                <time dateTime={nextClinicDate} aria-label={label}>{summaryDateLabel(nextClinicDate)}</time>
                            ) : (
                                '尚未設定覆診日期'
                            )}
                        </p>
                    </div>
                    {label && metaParts.length > 0 && <p className="appointment-meta-line">{metaParts.join(' · ')}</p>}
                    {isVisitToday && onOpenDoctorView && (
                        <button
                            type="button"
                            className="appointment-home-doctor-cta"
                            data-verify="home-clinic-doctor-view"
                            onClick={onOpenDoctorView}
                        >
                            <FileText size={18} strokeWidth={2} aria-hidden />
                            <span>給醫生看</span>
                            <ChevronRight size={18} strokeWidth={2} aria-hidden />
                        </button>
                    )}
                    <div className="appointment-actions">
                        <button
                            type="button"
                            className="care-secondary"
                            data-verify={hook('edit')}
                            onClick={openEditor}
                            aria-label={active && label ? '修改覆診資料' : undefined}
                        >
                            {active && label ? '修改資料' : label ? '設定新覆診' : '新增覆診'}
                        </button>
                        <button type="button" className="care-secondary" onClick={() => setView(View.SavedQuestions)}>
                            覆診問題清單
                        </button>
                    </div>
                </>
            )}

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
