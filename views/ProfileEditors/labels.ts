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

/** 8 unified HK-tailored diet habits (HOME_COOK removed; NONE at bottom is mutually exclusive). */
export const DIET_HABIT_LABELS: Option[] = [
    { id: 'OUTSIDE_EATING', label: '經常在外吃飯' },
    { id: 'REFINED_CARB', label: '常吃白飯、粉麵或麵包' },
    { id: 'SUGARY_DRINK', label: '常喝奶茶、汽水等甜飲品' },
    { id: 'MIDNIGHT_SNACK', label: '習慣吃宵夜或睡前小食' },
    { id: 'LOW_VEG', label: '平時較少吃蔬菜' },
    { id: 'HIGH_FAT_MEAT', label: '常吃肥肉、燒味或餐肉' },
    { id: 'LOW_PROTEIN', label: '平時較少吃魚、肉、蛋或豆腐' },
    { id: 'NONE', label: '以上都沒有，飲食大致均衡' },
];

/** Streamlined clinical exercise categories, stored as structured exerciseTypes ids (the backend exercise-conflict checks read them); CYCLE / STRETCH are retired from the picker but still shown if a profile has them. */
export const EXERCISE_TYPE_LABELS: Option[] = [
    { id: 'WALK', label: '散步／快步行' },
    { id: 'RESISTANCE', label: '肌力／抗阻訓練（深蹲、彈力帶、舉輕物）' },
    { id: 'TAICHI', label: '太極／拉筋／椅子操（低衝擊平衡）' },
    { id: 'SWIM', label: '游泳／水中健體／健身單車（無負重）' },
    { id: 'HIKE', label: '行山／慢跑（較高衝擊活動）' },
    { id: 'OTHER', label: '其他活動' },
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
    {
        id: 'LIGHT',
        label: '輕度',
        description: '呼吸平穩、不太流汗，可輕鬆聊天及唱歌（如慢步、拉筋）',
    },
    {
        id: 'MODERATE',
        label: '中等',
        description: '呼吸和心跳比平常快一些、會微微流汗，持續 10 分鐘以上還能順暢聊天但無法唱歌（如快步走、太極）',
    },
    {
        id: 'VIGOROUS',
        label: '高強度',
        description: '呼吸急促、出汗較多，難以完整說出一句話（如慢跑、急步上坡）',
    },
];
