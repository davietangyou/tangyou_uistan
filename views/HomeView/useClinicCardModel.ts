import { useEffect, useMemo, useState } from 'react';
import { clinicDateReminder, saveNextClinicDetails, loadClinicStatus, persistClinicStatus } from '../../domain';
import type { ClinicStatus } from '../../domain';
import type { UserProfile } from '../../utils/types';
import { View } from '../../utils/types';

/**
 * 覆診安排卡的狀態（首頁與「問題」頁共用，如參考的 AppointmentCard）。
 * 只讀寫 dia_profile 的 nextClinicDate / Time / Location（不變）與 UI 專用鍵 dia_clinic_status。
 */
const CLINIC_STATUS_EVENT = 'dia-clinic-status';

export function useClinicCardModel({ profile, setProfile, setView }: {
    profile: UserProfile;
    setProfile: (p: UserProfile) => void;
    setView: (v: View) => void;
}) {
    // 下次問診相關狀態
    const nextClinicDate = profile.nextClinicDate || '';
    const nextClinicQuestions = profile.nextClinicQuestions || [];
    const nextClinicTime = profile.nextClinicTime || '';
    const nextClinicLocation = profile.nextClinicLocation || '';

    // 日期提醒計算 (檢查是否為當日或即將到來)
    const [isEditingDate, setIsEditingDate] = useState(false);
    const [tempDate, setTempDate] = useState(nextClinicDate);
    const [tempTime, setTempTime] = useState(nextClinicTime);
    const [tempLocation, setTempLocation] = useState(nextClinicLocation);

    // 計算就診提醒狀態
    const reminder = clinicDateReminder(nextClinicDate);
    const dateReminderStatus = reminder.status;
    const daysDiff = reminder.daysDiff;

    // 覆診狀態（標記完成／取消覆診）：UI 專用鍵 dia_clinic_status，不在 dia_profile，不會送 AI
    // 首頁與「問題」頁可同時掛載：任一處改狀態，兩張卡都即時更新。
    const [statusTick, setStatusTick] = useState(0);
    useEffect(() => {
        const bump = () => setStatusTick((n) => n + 1);
        window.addEventListener(CLINIC_STATUS_EVENT, bump);
        return () => window.removeEventListener(CLINIC_STATUS_EVENT, bump);
    }, []);
    const clinicStatus = useMemo(() => loadClinicStatus(nextClinicDate), [nextClinicDate, statusTick]);
    const setClinicStatus = (status: ClinicStatus) => {
        persistClinicStatus(nextClinicDate, status);
        window.dispatchEvent(new Event(CLINIC_STATUS_EVENT));
    };

    // 儲存修改的問診日期（如參考：儲存即回到「已安排」）
    const handleSaveDate = () => {
        const next = saveNextClinicDetails(profile, { date: tempDate, time: tempTime, location: tempLocation });
        persistClinicStatus(next.nextClinicDate || '', 'scheduled');
        window.dispatchEvent(new Event(CLINIC_STATUS_EVENT));
        setProfile(next);
        setIsEditingDate(false);
    };


    return {
        setView,
        nextClinicDate,
        nextClinicQuestions,
        nextClinicTime,
        nextClinicLocation,
        tempTime, setTempTime,
        tempLocation, setTempLocation,
        isEditingDate, setIsEditingDate,
        tempDate, setTempDate,
        dateReminderStatus,
        daysDiff,
        handleSaveDate,
        clinicStatus,
        setClinicStatus,
    };
}

export type ClinicCardModel = ReturnType<typeof useClinicCardModel>;
