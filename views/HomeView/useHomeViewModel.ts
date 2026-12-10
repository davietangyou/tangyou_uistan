import { personalGreeting } from '../../domain';
import { useClinicCardModel } from './useClinicCardModel';
import type { HomeViewProps } from './types';

export function useHomeViewModel({glucoseRecords, hba1cRecords = [], setGlucoseRecords, setView, setConsultStep, profile, setProfile, isLargeFont, setIsLargeFont}: HomeViewProps) {
    const hour = new Date().getHours();
    const greeting = personalGreeting(profile?.name, hour);

    // 檢查生活檔案是否已完善
    const isProfileEnriched = !!(profile.clinicType || (profile.dietHabits && profile.dietHabits.length > 0));

    const clinic = useClinicCardModel({ profile, setProfile, setView });

    return {
        glucoseRecords,
        hba1cRecords,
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
    };
}

export type HomeViewModel = ReturnType<typeof useHomeViewModel>;
