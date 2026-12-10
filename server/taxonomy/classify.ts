/**
 * Keyword-based scenario classification and value-clarification checks.
 */
import { Scenario, type ScenarioValue } from './types.ts';

export function classifyScenario(concern: string): ScenarioValue[] {
    const text = concern.toLowerCase();
    const scores: { scenario: ScenarioValue; score: number }[] = [];

    const configs: { scenario: ScenarioValue; keywords: string[] }[] = [
        {
            scenario: Scenario.DECISION_SUPPORT_PREFERENCE,
            keywords: [
                '要不要打針', '應唔應該打針', '唔知要唔要打針', '唔知要不要打針', '唔想打針', '驚打針', '怕打針', '怕痛', '打唔打針',
                '開始打針', '開始打胰島素', '轉打針', '轉打胰島素', '要不要打胰島素', '要唔要打胰島素', '應唔應該打胰島素', '打唔打胰島素',
                '控糖針', '排糖針', '轉針', '換針',
                'cgm', '連續血糖儀', '動態血糖', '無痛血糖', '要唔要買cgm', '要不要選cgm', '篤手指定cgm', '感應器',
                '要不要換藥', '應唔應該換藥', '加藥定打針', '換藥定打針', '點揀好', '點選擇', '點決定', '好矛盾', '唔知點揀'
            ]
        },
        {
            scenario: Scenario.SICK_DAY,
            keywords: [
                '生病日', '病咗', '病了', '生病', '感冒', '傷風', '伤风', '發燒', '发烧', '發冷', '发冷',
                '肚瀉', '腹瀉', '腹泻', '拉肚子', '瀉肚', '腸胃炎', '肠胃炎', '發炎', '感染',
                '食唔落', '吃不下', '胃口差', '冇胃口', '沒胃口', '没胃口', '脫水', '脱水',
                'sick day', 'sick-day', 'sadmans'
            ]
        },
        {
            scenario: Scenario.EXERCISE,
            keywords: [
                '運動', '运动', '做運動', '做运动', '冇運動', '沒運動', '沒做運動', '唔想郁', '郁動',
                '散步', '快步', '行路', '行多啲', '行山', '遠足', '远足', '太極', '太极', '八段錦',
                '游泳', '游水', '單車', '单车', '慢跑', '拉筋', '伸展', '椅子操', '原地踏步', '抬腳',
                '肌力', '深蹲', '舉重', '彈力帶', '關節痛', '关节痛', '膝頭哥', '膝蓋痛', '退化',
                '哮喘', '慢阻肺', 'copd', '飯後行', '餐後運動'
            ]
        },
        {
            scenario: Scenario.CARDIO_BP,
            keywords: [
                '血壓', '血压', '高血壓', '高血压', '低血壓', '低血压', '三高',
                '膽固醇', '胆固醇', '血脂', '他汀', 'statin', '肌肉痠痛', '肌肉痛',
                '中風', '中风', '談笑用兵', '心臟', '心脏', '胸痛', '血壓藥', '血压药', '降壓藥'
            ]
        },
        {
            scenario: Scenario.HK_RESOURCES,
            keywords: [
                '覆診', '复诊', '普通科門診', '專科門診', '醫管局', '医管局', 'ramp', 'ramp-dm',
                '康健中心', '康健站', 'dhc', '醫療券', '医疗券', '平安鐘', '平安钟', '獨居', '独居',
                '眼底檢查', '糖尿眼篩查', '驗眼', '驗腳', '足部檢查', '年檢', '年度檢查', '社區支援', '社工'
            ]
        },
        {
            scenario: Scenario.GLUCOSE_INTERPRETATION,
            keywords: [
                '糖化', 'hba1c', '指標', '報告', '數值', 'a1c', '血糖值', '空腹血糖', '餐後血糖',
                '量血糖', '篤手指', '笃手指', '配對監測', 'cgm', '動態血糖', '連續血糖', '感應器',
                '波動', '跳來跳去', '朝早高', '黎明現象'
            ]
        },
        {
            scenario: Scenario.HYPOGLYCEMIA,
            keywords: ['低血糖', '血糖太低', '頭暈', '头晕', '冒汗', '冷汗', '手震', '心悸', '出汗', '補糖', '15:15']
        },
        {
            scenario: Scenario.DIET_ADVICE,
            keywords: [
                '水果', '生果', '果汁', '份量', '主食', '飲茶', '茶樓', '酒樓', '出街食飯', '餐廳', '茶餐廳', '外賣',
                '兩餸飯', '两餸饭', '燒味', '烧味', '叉燒', '燒鴨', '打邊爐', '打边炉', '火鍋', '火锅', '芡汁', '醬料',
                '食乜', '飯', '粥', '麵', '麵包', '糙米', '紅米', '燕麥', '高纖', '戒口', '戒甜', '零食',
                '少食多餐', '牙齒', '吞嚥', '便秘', '消化', '定時定量', '飲食', '饮食'
            ]
        },
        {
            scenario: Scenario.MEDICATION_ADHERENCE,
            keywords: [
                '藥', '药', '丸', '針', '针', '打針', '打针', '注射', '食藥', '吃药', '停藥', '停药', '減藥', '加藥',
                '忘記食藥', '漏食', '漏服', '唔記得食藥', '補服', '漏打', '漏咗打', '補打', '唔記得打針', '忘記打針',
                '劑量', '睇錯', '看錯', '度數', '副作用', '傷身', '麻煩', '依從性',
                '二甲雙胍', '美福明', 'metformin', 'gliclazide', '格列', 'sglt2', '排糖藥', '達格列淨', '恩格列淨', '安達唐',
                '胰島素', '打胰島素', 'insulin', '筆針', '針頭', '針嘴', '硬塊', '輪換', '雪櫃', '保存', '開封',
                '類固醇', '类固醇', '苦瓜素', '保健品', '補充劑', '中藥', '中醫', '利拉魯肽', '司美格魯肽', '捷諾維'
            ]
        }
    ];

    configs.forEach(c => {
        let score = 0;
        c.keywords.forEach(k => { if (text.includes(k)) score += 1; });
        if (score > 0) scores.push({ scenario: c.scenario, score });
    });

    if (scores.length === 0) return [Scenario.GENERAL_FALLBACK];

    return scores.sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map(s => s.scenario);
}

export function needsValueClarification(scenario: ScenarioValue, query: string): boolean {
    if (scenario === Scenario.DECISION_SUPPORT_PREFERENCE) {
        return true;
    }

    const preferenceSignals = [
        "要唔要打針", "要不要打針", "應唔應該打針", "唔知打唔打", "唔想打針", "驚打針", "怕痛",
        "要不要打胰島素", "應唔應該打胰島素", "cgm", "連續血糖儀", "篤手指定", "換藥定打針", "點揀好", "應唔應該換"
    ];
    if (preferenceSignals.some(sig => query.toLowerCase().includes(sig))) {
        return true;
    }

    if (
        scenario === Scenario.GLUCOSE_INTERPRETATION ||
        scenario === Scenario.HYPOGLYCEMIA ||
        scenario === Scenario.SICK_DAY ||
        scenario === Scenario.EXERCISE ||
        scenario === Scenario.CARDIO_BP ||
        scenario === Scenario.HK_RESOURCES
    ) {
        return false;
    }

    if (scenario === Scenario.DIET_ADVICE) {
        const tradeOffKeywords = ["但係", "好難", "唔想", "點算", "又想又怕", "唔想掃興", "煩", "想食", "矛盾", "戒唔到", "控制唔到", "好難揀", "唔好意思", "朋友", "家人", "飲茶", "方便", "平衡", "點揀", "邊個好", "驚血糖高", "又想", "又唔想", "取捨"];
        return tradeOffKeywords.some(k => query.includes(k));
    }

    if (scenario === Scenario.MEDICATION_ADHERENCE) {
        return true;
    }

    return false;
}