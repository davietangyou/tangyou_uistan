/**
 * Profile defaults, storage migration, and pure profile updates.
 * UI hooks should call these instead of inlining the same rules.
 */
import type { UserProfile } from '../utils/types';
import { STORAGE_KEYS } from './storageKeys';
import { readString, writeJson } from './storage';
import { calculateBmi } from './bmi';
import { loadProfileUi, type LivingArrangement } from './uiState';

const LIVING_LABELS: Record<LivingArrangement, string> = {
    with_others: '與家人/其他人同住',
    care_home: '居於安老院舍／護老院',
    alone: '獨居',
};

export function emptyProfile(): UserProfile {
    return {
        age: '',
        gender: '',
        bmi: '',
        height: '',
        weight: '',
        weightUnit: 'kg',
        lifestyle: '',
        diabetesType: 'UNKNOWN',
        otherDiabetesType: '',
        yearsWithDiabetes: '',
        hypertensionYears: '',
        livingSituation: '',
        medications: '',
        otherConditions: '',
        conditions: [],
        conditionDetails: {},
        hypoExperience: '',
        glucoseMonitoring: '',
        dietHabits: [],
        dietHabitsOther: '',
        exerciseWeekly: '',
        exerciseDaysPerWeek: '',
        exerciseMinutesPerSession: '',
        exerciseTypes: [],
        sleepQuality: '',
        stressMood: '',
        clinicType: undefined,
        clinicTypes: [],
        clinicTypeOther: '',
        isInsulinUser: false,
        hasCaregiverSupport: false,
        hasNoCaregiverSupport: false,
        savedDoctorQuestions: [],
        nextClinicDate: '',
        nextClinicQuestions: []
    };
}

/** Load and migrate the stored profile, or return the empty default profile. */
export function loadProfileFromStorage(): UserProfile {
    const saved = readString(STORAGE_KEYS.profile);
    if (saved) {
        const parsed = JSON.parse(saved);
        const conditionDetails = parsed.conditionDetails || {};
        const dmYears = parsed.yearsWithDiabetes || conditionDetails?.DM?.years || '';
        if (dmYears) {
            conditionDetails.DM = { ...(conditionDetails.DM || {}), years: dmYears };
        }
        const ui = loadProfileUi();
        const livingSituation = parsed.livingSituation
            || (ui.livingArrangement ? LIVING_LABELS[ui.livingArrangement] : '');
        const usesDiabetesMeds = parsed.usesDiabetesMeds || ui.usesDiabetesMeds;
        const insulinStatus = parsed.insulinStatus
            || (parsed.isInsulinUser ? 'yes' : ui.insulinUnknown ? 'unknown' : undefined);
        const diabetesComplicationsStatus = parsed.diabetesComplicationsStatus || ui.diabetesComplicationsStatus;

        // 賦予預設值以防舊數據缺失新欄位
        return {
            diabetesType: parsed.diabetesType || 'UNKNOWN',
            isInsulinUser: parsed.isInsulinUser || false,
            hasCaregiverSupport: parsed.hasCaregiverSupport || false,
            hasNoCaregiverSupport: parsed.hasNoCaregiverSupport || false,
            savedDoctorQuestions: parsed.savedDoctorQuestions || [],
            nextClinicDate: parsed.nextClinicDate || '',
            nextClinicQuestions: parsed.nextClinicQuestions || [],
            bmi: parsed.bmi || '',
            ...parsed,
            livingSituation,
            ...(usesDiabetesMeds ? { usesDiabetesMeds } : {}),
            ...(insulinStatus ? { insulinStatus } : {}),
            ...(diabetesComplicationsStatus ? { diabetesComplicationsStatus } : {}),
            yearsWithDiabetes: dmYears,
            conditionDetails: conditionDetails,
            clinicTypes: parsed.clinicTypes || (parsed.clinicType ? [parsed.clinicType] : []),
            dietHabits: Array.isArray(parsed.dietHabits)
                ? parsed.dietHabits.filter((id: string) => id !== 'HOME_COOK')
                : []
        };
    }
    return emptyProfile();
}

export function persistProfile(profile: UserProfile): void {
    writeJson(STORAGE_KEYS.profile, profile);
}

export function toggleConditionOnProfile(profile: UserProfile, cond: string): UserProfile {
    const current = profile.conditions || [];
    if (cond === 'NONE') {
        return {...profile, conditions: ['NONE']};
    }
    let next = current.filter(c => c !== 'NONE');
    if (next.includes(cond)) {
        next = next.filter(c => c !== cond);
    } else {
        next = [...next, cond];
    }
    return {...profile, conditions: next};
}

export function mergeSavedDoctorQuestions(profile: UserProfile, questions: string[]): UserProfile {
    if (!questions.length) return profile;
    const current = profile.savedDoctorQuestions || [];
    // 合併並去重，保持最新
    const updated = [...new Set([...questions, ...current])];
    return {...profile, savedDoctorQuestions: updated};
}

export function profileWithHeight(profile: UserProfile, height: string): UserProfile {
    return {
        ...profile,
        height,
        bmi: calculateBmi(height, profile.weight || '', profile.weightUnit || 'kg')
    };
}

export function profileWithWeight(profile: UserProfile, weight: string): UserProfile {
    return {
        ...profile,
        weight,
        bmi: calculateBmi(profile.height || '', weight, profile.weightUnit || 'kg')
    };
}

export function profileWithWeightUnit(profile: UserProfile, unit: 'kg' | 'lb'): UserProfile {
    return {
        ...profile,
        weightUnit: unit,
        bmi: calculateBmi(profile.height || '', profile.weight || '', unit)
    };
}

export function updateConditionDetail(profile: UserProfile, conditionId: string, field: 'years' | 'specificName', value: string): UserProfile {
    const prevDetails = profile.conditionDetails || {};
    const currentDetail = prevDetails[conditionId] || {};
    const nextDetails = {
        ...prevDetails,
        [conditionId]: {
            ...currentDetail,
            [field]: value
        }
    };

    const updates: Partial<UserProfile> = { conditionDetails: nextDetails };
    if (conditionId === 'DM' && field === 'years') {
        updates.yearsWithDiabetes = value;
    }
    if (conditionId === 'HT' && field === 'years') {
        updates.hypertensionYears = value;
    }
    if (conditionId === 'OT' && field === 'specificName') {
        updates.otherConditions = value;
    }

    return {
        ...profile,
        ...updates
    };
}
