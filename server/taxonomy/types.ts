/**
 * Scenario identifiers and safety-gate types.
 */
export const Scenario = {
    GLUCOSE_INTERPRETATION: 'hba1c_interpretation',
    HYPOGLYCEMIA: 'hypoglycemia',
    DIET_ADVICE: 'diet_management_questions',
    MEDICATION_ADHERENCE: 'medication_side_effect_adherence',
    DECISION_SUPPORT_PREFERENCE: 'decision_support_preference',
    SICK_DAY: 'sick_day_management',
    EXERCISE: 'exercise_safety',
    CARDIO_BP: 'cardio_bp_management',
    HK_RESOURCES: 'hk_healthcare_resources',
    GENERAL_FALLBACK: 'general_fallback',
    EMERGENCY_DKA_HHS_FOOT: 'dka_hhs_foot_escalation'
} as const;

export type ScenarioValue = typeof Scenario[keyof typeof Scenario];

export type SafetyCategory =
    | 'acute_hypoglycemia'
    | 'cardio_stroke'
    | 'hypertensive_crisis'
    | 'dizziness_triage'
    | 'dka_hhs'
    | 'foot_wound'
    | 'mental_health'
    | 'high_risk_unwell'
    | 'comorbidity_guard';

export type SafetySeverity = 'NONE' | 'CAUTION' | 'URGENT' | 'EMERGENCY';

export interface SafetyContact {
    label: string;
    number: string;
    note?: string;
}

export interface SafetyAssessment {
    isEmergency: boolean;
    triggered: boolean;
    blockLLM: boolean;
    severity: SafetySeverity;
    category?: SafetyCategory;
    title?: string;
    message?: string;
    replyMessage?: string;
    actionSteps?: string[];
    contacts?: SafetyContact[];
    matchedSignal?: string;
}
