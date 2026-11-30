/**
 * 我的 overview, the reference MeView's completion rules and row summaries mapped onto our fields.
 * Display only: nothing here is stored or sent anywhere.
 */
import type { UserProfile } from '../../utils/types';
import type { ProfileUi } from '../../domain';
import { COMMON_CONDITIONS, OTHER_CONDITIONS } from '../../utils/constants';
import { DIABETES_TYPE_SHORT, lifestyleComplete } from '../ProfileEditors';

export type SectionId = 'basic' | 'diabetes' | 'conditions' | 'care' | 'diet';
const ALL_CONDITIONS = [...COMMON_CONDITIONS, ...OTHER_CONDITIONS];

export function hasDiabetesType(p: UserProfile) {
    return (p.conditions || []).includes('DM') || (!!p.diabetesType && p.diabetesType !== 'UNKNOWN');
}
function otherConditions(p: UserProfile) {
    return (p.conditions || []).filter((c) => c !== 'DM' && c !== 'NONE');
}

export function isComplete(p: UserProfile, ui: ProfileUi, id: SectionId): boolean {
    switch (id) {
        case 'basic': return !!(p.name || '').trim() && !!p.age && !!p.gender && !!p.height && !!p.weight;
        case 'diabetes': return hasDiabetesType(p) && !!ui.usesDiabetesMeds && ui.usesDiabetesMeds !== 'unknown';
        case 'conditions': return !!ui.noOtherConditions || (p.conditions || []).includes('NONE') || otherConditions(p).length > 0;
        case 'care': return !!p.hasCaregiverSupport || !!p.hasNoCaregiverSupport;
        case 'diet': return lifestyleComplete(p);
    }
}

export function sectionSummary(p: UserProfile, ui: ProfileUi, id: SectionId): string {
    switch (id) {
        case 'basic':
            return [p.age ? `${p.age} 歲` : null, p.gender || null, p.height ? `身高 ${p.height} cm` : null].filter(Boolean).join('・') || '待填寫';
        case 'diabetes': {
            const years = p.conditionDetails?.DM?.years || p.yearsWithDiabetes;
            const type = hasDiabetesType(p) ? DIABETES_TYPE_SHORT.find((o) => o.id === (p.diabetesType || 'UNKNOWN'))?.label : null;
            return [type, years ? `年期 ${years} 年` : null].filter(Boolean).join('・') || '待填寫';
        }
        case 'conditions': {
            const list = otherConditions(p);
            if (!list.length) return ui.noOtherConditions || (p.conditions || []).includes('NONE') ? '沒有長期疾病' : '待填寫';
            return list.map((id) => (id === 'OT' && p.otherConditions ? p.otherConditions : ALL_CONDITIONS.find((c) => c.id === id)?.label || id)).join('、');
        }
        case 'care':
            return p.hasCaregiverSupport ? '有家人 / 照顧者協助' : p.hasNoCaregiverSupport ? '獨自照顧自己' : '待填寫';
        case 'diet':
            return lifestyleComplete(p) ? '已記錄飲食與活動習慣' : '待填寫';
    }
}
