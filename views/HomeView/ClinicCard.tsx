import {View} from '../../utils/types';
import {BottomSheet, Button, Field} from '../../components/ui';
import type {HomeViewModel} from './useHomeViewModel';

/** zh-HK long date, as the reference appointmentDateLabel: 2026年9月18日星期五. */
function appointmentDateLabel(date: string): string {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    const d = new Date(`${date}T12:00:00`);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('zh-HK', {year: 'numeric', month: 'long', day: 'numeric', weekday: 'long'}).format(d);
}

/**
 * 覆診安排 — the reference AppointmentCard (summary variant) on our stored
 * fields (nextClinicDate / Time / Location). The reference's 標記完成 / 取消覆診
 * need a new stored status field, so they are not shown (stored shape kept).
 */
export function ClinicCard({vm}: {vm: HomeViewModel}) {
    const {
        setView,
        nextClinicDate, nextClinicTime, nextClinicLocation,
        tempTime, setTempTime, tempLocation, setTempLocation,
        isEditingDate, setIsEditingDate,
        tempDate, setTempDate,
        dateReminderStatus,
        handleSaveDate,
    } = vm;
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

    return (
        <section className="care-card care-lilac appointment-card appointment-summary" aria-label="下次覆診">
            <div className="appointment-heading-and-date">
                <div className="appointment-heading">
                    <p className="care-eyebrow">覆診安排</p>
                    <h2>下次覆診</h2>
                </div>
                <p className="appointment-date">
                    {label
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
            {label && dateReminderStatus === 'PAST' && <p className="care-warning">這個覆診日期已過，請更新下次安排。</p>}
            {label && dateReminderStatus === 'TODAY' && <p className="appointment-status">今天覆診</p>}
            <div className="appointment-actions">
                <button
                    type="button"
                    className="care-secondary"
                    data-verify="home-clinic-edit"
                    onClick={openEditor}
                    aria-label={label ? '修改覆診資料' : undefined}
                >
                    {label ? '修改覆診資料' : '新增覆診資料'}
                </button>
                <button type="button" className="care-secondary" onClick={() => setView(View.SavedQuestions)}>
                    查看覆診清單
                </button>
            </div>

            <BottomSheet
                open={isEditingDate}
                onClose={cancelEdit}
                title="覆診資料"
                hideClose
                footer={
                    <>
                        <Button variant="secondary" onClick={cancelEdit}>取消</Button>
                        <Button data-verify="home-clinic-save" onClick={handleSaveDate}>保存</Button>
                    </>
                }
            >
                <div className="ds-home-clinic-edit">
                    <Field
                        label="覆診日期"
                        type="date"
                        data-verify="home-clinic-date"
                        value={tempDate}
                        onChange={(e) => setTempDate(e.target.value)}
                    />
                    <Field
                        label="時間（選填）"
                        type="time"
                        data-verify="home-clinic-time"
                        value={tempTime}
                        onChange={(e) => setTempTime(e.target.value)}
                    />
                    <Field
                        label="地點（選填）"
                        type="text"
                        data-verify="home-clinic-location"
                        value={tempLocation}
                        placeholder="例如：葵涌普通科門診"
                        maxLength={80}
                        onChange={(e) => setTempLocation(e.target.value)}
                    />
                </div>
            </BottomSheet>
        </section>
    );
}
