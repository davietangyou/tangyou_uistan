import { useMemo, useState } from 'react';
import { personalGreeting, loadReminders } from '../../domain';
import { useClinicCardModel } from './useClinicCardModel';
import type { MedicationReminder } from '../../utils/types';
import type { HomeViewProps } from './types';

export function useHomeViewModel({glucoseRecords, setGlucoseRecords, setView, setConsultStep, profile, setProfile, isLargeFont, setIsLargeFont}: HomeViewProps) {
    const hour = new Date().getHours();
    const greeting = personalGreeting(profile?.name, hour);

    // 檢查生活檔案是否已完善
    const isProfileEnriched = !!(profile.clinicType || (profile.dietHabits && profile.dietHabits.length > 0));

    const clinic = useClinicCardModel({ profile, setProfile, setView });

    // 今日服藥（唯讀）：只讀取檔案用藥與 dia_reminders_v2，不寫入、不改提醒規則
    const medicationReminders = useMemo(
        () => loadReminders<MedicationReminder>([])
            .filter((r) => r && typeof r.time === 'string' && typeof r.name === 'string')
            .slice()
            .sort((a, b) => a.time.localeCompare(b.time)),
        []
    );
    const medications = (profile.medicationDetails || []).filter((m) => m && m.name);

    return {
        glucoseRecords,
        setGlucoseRecords,
        setView,
        setConsultStep,
        profile,
        setProfile,
        isLargeFont,
        setIsLargeFont,
        greeting,
        isProfileEnriched,
        ...clinic,
        medicationReminders,
        medications,
    };
}

export type HomeViewModel = ReturnType<typeof useHomeViewModel>;
