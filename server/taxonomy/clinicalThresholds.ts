/**
 * Single source of truth for Hong Kong clinical safety thresholds & Cantonese acute-now markers.
 * Shared across safetyGate, routing, and context formatting to prevent threshold drift.
 */
export const HK_CLINICAL_THRESHOLDS = {
    HYPO_MMOL: 4.0,
    FASTING_HIGH_MMOL: 7.0,
    POSTMEAL_HIGH_MMOL: 10.0,
    HIGH_ALERT_MMOL: 16.7,
    CRITICAL_HIGH_MMOL: 20.0,
    BP_CRISIS_SYS: 180,
    BP_CRISIS_DIA: 120,
    BP_LOW_SYS: 90,
    BP_LOW_DIA: 60,
    RECENT_READING_WINDOW_MS: 30 * 60 * 1000,
} as const;

export const CANTONESE_ACTIVE_NOW_MARKERS = [
    '依家', '宜家', '而家', '現在', '现在', '啱啱', '剛才', '刚才', '剛剛', '刚刚', '頭先', '头先',
    '正在', '不停', '一直', '突然', '即刻', '開始好', '开始好',
    '越來越暈', '越来越晕', '越來越痛', '越来越痛', '快暈', '快晕',
    '我好暈', '我好晕', '我好震', '我手震', '我手抖', '我冒冷汗', '我出冷汗',
    '我頭暈', '我头晕', '我依家頭暈', '我而家頭暈', '我心悸', '我心慌',
    '我嘔', '我呕', '我吐', '我肚痛', '我腹痛',
    '我胸痛', '我胸悶', '我胸闷', '我心口痛', '我唞唔到氣', '我抖唔到氣',
    '我隻腳', '我只脚', '我腳', '我脚', '我個傷口', '我个伤口',
    '血糖得', '血糖只有', '血壓度到', '血压测到', '血壓去到', '上壓去到'
] as const;
