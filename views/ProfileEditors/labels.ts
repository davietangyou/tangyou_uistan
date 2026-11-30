/**
 * Display labels in the reference app's wording. UI only: the stored ids / values
 * (domain/options.ts, utils/constants.ts) are unchanged and still pinned by verify.
 */
import type { Option } from './controls';

export const DIABETES_TYPE_SHORT: Option[] = [
    { id: 'TYPE_1', label: '一型糖尿病' },
    { id: 'TYPE_2', label: '二型糖尿病' },
    { id: 'GESTATIONAL', label: '妊娠糖尿病' },
    { id: 'PRE_DIABETES', label: '糖尿病前期' },
    { id: 'UNKNOWN', label: '未確定 / 不清楚' },
    { id: 'OTHER', label: '其他類型' },
];

export const YES_NO_UNKNOWN: Option[] = [
    { id: 'yes', label: '是' },
    { id: 'no', label: '否' },
    { id: 'unknown', label: '不清楚' },
];

/** dietHabits ids are the same in both apps; these are the reference's shorter labels. */
export const DIET_HABIT_LABELS: Option[] = [
    { id: 'OUTSIDE_EATING', label: '經常在外吃飯' },
    { id: 'REFINED_CARB', label: '常吃白飯、粉麵或麵包' },
    { id: 'SUGARY_DRINK', label: '常喝奶茶、汽水等甜飲品' },
    { id: 'MIDNIGHT_SNACK', label: '習慣吃宵夜或睡前小食' },
    { id: 'HOME_COOK', label: '多在家煮，三餐定時定量' },
];

/** exerciseTypes ids are the same in both apps. */
export const EXERCISE_TYPE_LABELS: Option[] = [
    { id: 'WALK', label: '散步／快步行' },
    { id: 'RESISTANCE', label: '深蹲／掌上壓等肌力活動' },
    { id: 'TAICHI', label: '太極／八段錦／氣功' },
    { id: 'SWIM', label: '游泳／水中健體' },
    { id: 'CYCLE', label: '健身單車／慢跑' },
    { id: 'STRETCH', label: '拉筋／椅子操' },
    { id: 'HIKE', label: '郊遊遠足／行山' },
    { id: 'OTHER', label: '其他活動／沒有固定項目' },
];

export const EXERCISE_DAYS: Option[] = [
    { id: '0', label: '暫時沒有' },
    { id: '1-2', label: '1–2 天' },
    { id: '3-4', label: '3–4 天' },
    { id: '5+', label: '5 天或以上' },
];

/** exerciseMinutesPerSession ids ('15' | '30' | '45' | '60+') unchanged. */
export const EXERCISE_MINUTES: Option[] = [
    { id: '15', label: '少於 20 分鐘' },
    { id: '30', label: '約 30 分鐘' },
    { id: '45', label: '約 45 分鐘' },
    { id: '60+', label: '60 分鐘以上' },
];

export const EXERCISE_INTENSITY: Option[] = [
    { id: 'LIGHT', label: '輕度' },
    { id: 'MODERATE', label: '中等' },
    { id: 'VIGOROUS', label: '高強度' },
];
