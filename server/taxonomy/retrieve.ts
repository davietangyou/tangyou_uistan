/**
 * Deterministic Taxonomy + Keyword + Patient-Profile Partitioned Retriever (Top-K = 5).
 * Partitioned quota: up to 3 profile-driven mandatory comorbidity entries + guaranteed >= 2 scenario entries
 * so high-risk comorbidities are always grounded without crowding out the user's immediate clinical question.
 */
import { CLINICAL_KNOWLEDGE, type KnowledgeSourceId } from '../../services/knowledgeBase.ts';
import type { UserProfile } from '../../utils/types.ts';
import { FULL_ROUTING_CONFIG } from './routingConfig.ts';
import { Scenario, type ScenarioValue } from './types.ts';

interface RetrievalRule {
    primaryKeywords: string[];
    secondaryKeywords?: string[];
    scenarios?: ScenarioValue[];
    profileBoost?: (ctx: {
        profile?: UserProfile;
        scenarios: ScenarioValue[];
        text: string;
        ageNum: number;
    }) => number;
}

function hasCondition(profile: UserProfile | undefined, codes: string[], regex?: RegExp): boolean {
    const list = profile?.conditions || [];
    return list.some(c => codes.includes(c) || (regex ? regex.test(c) : false));
}

function hasDietHabit(profile: UserProfile | undefined, id: string): boolean {
    return (profile?.dietHabits || []).includes(id);
}

function isDietOrMealQuery(scenarios: ScenarioValue[], text: string): boolean {
    return (
        scenarios.includes(Scenario.DIET_ADVICE) ||
        scenarios.includes(Scenario.GENERAL_FALLBACK) ||
        /食|吃|飲|喝|餐|飯|粥|麵|菜|肉|魚|蛋|豆腐|燒味|餐肉|奶茶|汽水|甜飲|果汁|水果|生果|宵夜|睡前|肚餓|早餐|午餐|晚餐|茶餐廳|兩餸飯|酒樓|打邊爐|外食|飲食|戒口/.test(text)
    );
}

function getExerciseProfileLevel(profile: UserProfile | undefined): 'NONE' | 'UNDER_150' | 'MET_150' | 'UNSPECIFIED' {
    if (!profile) return 'UNSPECIFIED';
    if (profile.exerciseDaysPerWeek === '0' || profile.exerciseWeekly === 'NONE') return 'NONE';
    if (profile.exerciseWeekly === 'UNDER_150' || profile.exerciseIntensity === 'LIGHT') return 'UNDER_150';
    if (profile.exerciseWeekly === 'MET_150') return 'MET_150';
    if (profile.exerciseDaysPerWeek === '1-2') return 'UNDER_150';
    if (profile.exerciseDaysPerWeek === '3-4' || profile.exerciseDaysPerWeek === '5+') {
        const mins = profile.exerciseMinutesPerSession;
        if (mins === '15') return 'UNDER_150';
        if (profile.exerciseDaysPerWeek === '3-4' && mins === '30') return 'UNDER_150';
        if (mins === '45' || mins === '60+' || (profile.exerciseDaysPerWeek === '5+' && mins === '30')) return 'MET_150';
    }
    return 'UNSPECIFIED';
}

function getNumericBmi(profile: UserProfile | undefined): number | null {
    if (!profile) return null;
    const direct = parseFloat(String(profile.bmi || '').trim());
    if (!Number.isNaN(direct) && direct >= 8 && direct <= 80) return direct;
    const h = parseFloat(String(profile.height || '').trim());
    const w = parseFloat(String(profile.weight || '').trim());
    if (!Number.isNaN(h) && h > 40 && !Number.isNaN(w) && w > 10) {
        const wKg = profile.weightUnit === 'lb' ? w * 0.45359237 : w;
        const computed = wKg / Math.pow(h / 100, 2);
        if (Number.isFinite(computed) && computed >= 8 && computed <= 80) return computed;
    }
    return null;
}

const RETRIEVAL_INDEX: Record<KnowledgeSourceId, RetrievalRule> = {
    "SICKDAY-HK": {
        primaryKeywords: [
            '生病日', 'sick day', 'sick-day', 'sadmans', '感冒', '傷風', '伤风', '發燒', '发烧',
            '肚瀉', '腹瀉', '腹泻', '拉肚子', '腸胃炎', '肠胃炎', '脫水', '脱水', '食唔落', '吃不下'
        ],
        secondaryKeywords: ['生病', '病咗', '病了', '胃口差', '冇胃口', '發炎', '感染', '嘔吐'],
        scenarios: [Scenario.SICK_DAY],
    },
    "MED-ORAL-HK": {
        primaryKeywords: [
            '漏食', '漏服', '忘記食藥', '唔記得食藥', '補服', '類固醇', '类固醇', '苦瓜素', '保健品', '補充劑',
            'gliclazide', '格列', 'metformin', '二甲雙胍', '美福明', 'sglt2', '排糖藥', '達格列淨', '恩格列淨', '安達唐',
            '尿道炎', '念珠菌', '口服藥', '口服药'
        ],
        secondaryKeywords: ['食藥', '吃药', '停藥', '減藥', '加藥', '副作用', '胃脹', '胃痛', '糖尿藥', '降糖藥'],
        scenarios: [Scenario.MEDICATION_ADHERENCE],
    },
    "CARDIO-BP-HK": {
        primaryKeywords: [
            '高血壓', '高血压', '低血壓', '低血压', '血壓', '血压', '三高', '膽固醇', '胆固醇',
            '他汀', 'statin', '中風', '中风', '談笑用兵', '胸痛', '心臟', '心脏', '血壓藥', '降壓藥', '肌肉痠痛'
        ],
        secondaryKeywords: ['頭暈', '头晕', '血脂', '軟弱', '企起身暈'],
        scenarios: [Scenario.CARDIO_BP],
        profileBoost: ({ profile, scenarios, text }) => {
            const hasCardio =
                Boolean(profile?.hypertensionYears) ||
                hasCondition(profile, ['HT', 'CH', 'HD', 'ST'], /HYPERTENSION|CHOLESTEROL|HEART|STROKE|高血壓|膽固醇|血脂|心臟|中風/i);
            if (!hasCardio) return 0;
            if (scenarios.includes(Scenario.CARDIO_BP) || text.includes('頭暈') || text.includes('头晕')) return 3.0;
            if (scenarios.includes(Scenario.MEDICATION_ADHERENCE) || scenarios.includes(Scenario.HYPOGLYCEMIA)) return 1.8;
            return 0;
        },
    },
    "CKD-HK": {
        primaryKeywords: [
            '腎病', '肾病', '糖尿腎', '糖尿肾', '慢性腎', '慢性肾', '腎功能', '肾功能', 'egfr', '肌酸酐', '蛋白尿',
            '高鉀', '高钾', '高磷', '楊桃', '杨桃', '洗腎', '洗肾', '止痛藥', '止痛药', 'nsaid', '消炎藥', '消炎药'
        ],
        secondaryKeywords: ['老火湯', '濃湯', '鹹', '鹽', '水腫', '飲水', '限水', '中藥', '偏方', '成藥'],
        scenarios: [Scenario.DIET_ADVICE, Scenario.MEDICATION_ADHERENCE, Scenario.SICK_DAY, Scenario.CARDIO_BP],
        profileBoost: ({ profile }) => {
            const hasRenalOrHeart = hasCondition(profile, ['DM_KIDNEY', 'HD'], /KIDNEY|CKD|RENAL|HEART|腎|心臟/i);
            return hasRenalOrHeart ? 3.5 : 0;
        },
    },
    "GOUT-HK": {
        primaryKeywords: [
            '痛風', '痛风', '尿酸', '嘌呤', '普林', '關節紅腫', '腳趾公痛', '大拇趾痛',
            '內臟', '内脏', '貝殼', '贝壳', '青口', '蜆', '帶子', '啤酒', '老火湯', '打邊爐'
        ],
        secondaryKeywords: ['海鮮', '海鲜', '濃湯', '湯底', '果糖', '果汁', '酒', '類固醇'],
        scenarios: [Scenario.DIET_ADVICE, Scenario.SICK_DAY],
        profileBoost: ({ profile, scenarios, text }) => {
            const hasGout = hasCondition(profile, ['GT'], /GOUT|痛風/i);
            if (!hasGout) return 0;
            if (
                scenarios.includes(Scenario.DIET_ADVICE) ||
                scenarios.includes(Scenario.SICK_DAY) ||
                /食|吃|飲|喝|打邊爐|湯|海鮮|酒|止痛|類固醇/.test(text)
            ) {
                return 3.0;
            }
            return 0.8;
        },
    },
    "FOOT-HK": {
        primaryKeywords: [
            '糖尿腳', '糖尿脚', '腳麻', '脚麻', '手腳麻痺', '手脚麻痹', '神經病變', '神经病变',
            '浸腳', '泡腳', '泡脚', '赤腳', '赤脚', '雞眼', '鸡眼', '厚繭', '硬繭', '腳甲', '剪指甲',
            '水泡', '腳底', '趾縫', '買鞋', '著鞋', '鞋襪'
        ],
        secondaryKeywords: ['雙腳', '腳痛', '行路', '散步', '運動', '足部', '傷口', '破皮'],
        scenarios: [Scenario.EXERCISE, Scenario.HK_RESOURCES],
        profileBoost: ({ profile, scenarios, text }) => {
            const hasFootOrNeuro = hasCondition(profile, ['DM_NEURO', 'DM_FOOT'], /NEURO|FOOT|神經|麻痺|糖尿腳/i);
            if (!hasFootOrNeuro) return 0;
            if (
                scenarios.includes(Scenario.EXERCISE) ||
                /腳|脚|足|鞋|襪|浸|泡|行路|散步|運動|麻/.test(text)
            ) {
                return 3.0;
            }
            return 0.6;
        },
    },
    "EXERCISE-HK": {
        primaryKeywords: [
            '運動', '运动', '散步', '快步', '行山', '遠足', '太極', '太极', '八段錦', '游泳', '游水',
            '單車', '慢跑', '拉筋', '椅子操', '肌力', '抗阻', '深蹲', '舉重', '彈力帶', '飯後行', '餐後運動', '原地踏步'
        ],
        secondaryKeywords: [
            '關節痛', '膝蓋痛', '膝頭哥', '退化', '哮喘', '慢阻肺', 'copd', '糖尿眼', '活動',
            '久坐', '冇運動', '沒運動', '唔想郁', '起步', '行路', '坐姿', '伸展'
        ],
        scenarios: [Scenario.EXERCISE],
        profileBoost: ({ profile, scenarios, text, ageNum }) => {
            const level = getExerciseProfileLevel(profile);
            const isExerciseQuery =
                scenarios.includes(Scenario.EXERCISE) ||
                /運動|运动|散步|行路|行山|踏步|拉筋|伸展|椅子操|太極|活動|郁動/.test(text);
            if (isExerciseQuery) {
                if (level === 'NONE' || level === 'UNDER_150' || profile?.isFrail || ageNum >= 70) {
                    return 4.0;
                }
                return 2.5;
            }
            if (scenarios.includes(Scenario.GLUCOSE_INTERPRETATION) && (level === 'NONE' || level === 'UNDER_150')) {
                return 1.8;
            }
            return 0;
        },
    },
    "CGM-SMBG-HK": {
        primaryKeywords: [
            'cgm', '連續血糖', '连续血糖', '動態血糖', '动态血糖', '無痛血糖', '无痛血糖',
            '感應器', '感应器', '篤手指定cgm', '組織液', '延遲', '準唔準', '準不準', '唔準'
        ],
        secondaryKeywords: ['篤手指', '笃手指', '血糖機', '血糖儀', '覆核', '監測工具'],
        scenarios: [Scenario.DECISION_SUPPORT_PREFERENCE],
    },
    "INSULIN-TECH-HK": {
        primaryKeywords: [
            '針頭', '针头', '針嘴', '注射部位', '打邊度', '打哪裡', '肚臍', '輪換', '轮换',
            '硬塊', '硬块', '脂肪增生', '雪櫃', '冰箱', '保存', '幾度', '開封', '开封', '28天', '筆針', '重用'
        ],
        secondaryKeywords: ['打針', '打针', '注射', '胰島素', 'insulin'],
        scenarios: [Scenario.MEDICATION_ADHERENCE],
        profileBoost: ({ profile, scenarios, text }) => {
            if (!profile?.isInsulinUser) return 0;
            if (text.includes('打針') || text.includes('胰島素') || text.includes('針') || scenarios.includes(Scenario.MEDICATION_ADHERENCE)) {
                return 2.0;
            }
            return 0;
        },
    },
    "HK-SYSTEM-HK": {
        primaryKeywords: [
            'ramp', 'ramp-dm', '康健中心', '康健站', 'dhc', '醫療券', '医疗券', '平安鐘', '平安钟',
            '醫管局', '医管局', '普通科門診', '專科門診', '眼底檢查', '糖尿眼篩查', '驗眼', '驗腳', '足部檢查',
            '年度檢查', '年檢', '獨居', '独居', '社區支援', '社工', '覆診準備'
        ],
        secondaryKeywords: ['覆診', '复诊', '門診', '診所', '篩查', '檢查', '照顧者'],
        scenarios: [Scenario.HK_RESOURCES],
        profileBoost: ({ profile, scenarios }) => {
            const livingText = profile?.livingSituation || '';
            const explicitlyNotAlone = /同住|院舍|護老院|with_others|care_home/i.test(livingText);
            const livesAlone =
                /獨居|独居|alone/i.test(livingText) ||
                (!explicitlyNotAlone && Boolean(profile?.hasNoCaregiverSupport));
            if (scenarios.includes(Scenario.HK_RESOURCES)) return livesAlone ? 2.5 : 1.5;
            if (livesAlone && (scenarios.includes(Scenario.SICK_DAY) || scenarios.includes(Scenario.HYPOGLYCEMIA))) return 1.5;
            return 0;
        },
    },
    "OUTSIDE-HK": {
        primaryKeywords: [
            '兩餸飯', '两餸饭', '燒味', '烧味', '叉燒', '燒鴨', '燒肉', '油雞', '切雞', '餐肉', '餐蛋麵',
            '打邊爐', '打边炉', '火鍋', '火锅', '茶餐廳', '茶餐厅', '酒樓', '酒楼', '飲茶', '饮茶',
            '點心', '点心', '出街食', '外食', '外賣', '外卖', '西多士', '糯米雞', '腸粉', '凍飲'
        ],
        secondaryKeywords: ['餐廳', '餐厅', '食肆', '聚餐', '飲宴'],
        scenarios: [Scenario.DIET_ADVICE],
        profileBoost: ({ profile, scenarios, text }) => {
            const hasOut = hasDietHabit(profile, 'OUTSIDE_EATING');
            const hasHighFat = hasDietHabit(profile, 'HIGH_FAT_MEAT');
            if (!hasOut && !hasHighFat) return 0;
            if (isDietOrMealQuery(scenarios, text)) {
                return (hasOut ? 4.0 : 0) + (hasHighFat ? 3.2 : 0);
            }
            if (scenarios.includes(Scenario.GLUCOSE_INTERPRETATION)) {
                return (hasOut ? 2.0 : 0) + (hasHighFat ? 1.5 : 0);
            }
            return 0;
        },
    },
    "HA-SMART": {
        primaryKeywords: [
            '水果', '生果', '果汁', '蘋果', '橙', '香蕉', '木瓜', '奇異果', '提子', '西瓜', '芒果',
            '芡汁', '打芡', '隱藏糖', '糖分陷阱', '醬汁', '罐頭', '沖劑', '三合一', '奶茶', '汽水', '甜飲'
        ],
        secondaryKeywords: ['甜', '果糖', '份醣', '智友站'],
        scenarios: [Scenario.DIET_ADVICE],
        profileBoost: ({ profile, scenarios, text }) => {
            if (!hasDietHabit(profile, 'SUGARY_DRINK')) return 0;
            if (isDietOrMealQuery(scenarios, text)) return 4.2;
            if (scenarios.includes(Scenario.GLUCOSE_INTERPRETATION)) return 2.2;
            return 0;
        },
    },
    "EHS-DIET": {
        primaryKeywords: [
            '牙齒', '牙唔好', '咬唔郁', '咀嚼', '吞嚥', '吞咽', '消化', '少食多餐', '易飽', '胃脹',
            '便秘', '大便唔順', '冇胃口', '胃口細', '長者飲食', '肌少症', '蛋白質', '蒸水蛋', '嫩豆腐'
        ],
        secondaryKeywords: ['老人家', '長者', '飲水', '軟餐', '蒸魚', '豆腐'],
        scenarios: [Scenario.DIET_ADVICE],
        profileBoost: ({ profile, scenarios, text, ageNum }) => {
            const hasLowProtein = hasDietHabit(profile, 'LOW_PROTEIN');
            const bmiNum = getNumericBmi(profile);
            const isLowBmi = bmiNum !== null && bmiNum < 18.5;
            let boost = 0;
            if (hasLowProtein) {
                if (isDietOrMealQuery(scenarios, text)) boost += 4.2;
                else if (scenarios.includes(Scenario.GLUCOSE_INTERPRETATION)) boost += 2.2;
            }
            if (isLowBmi && (isDietOrMealQuery(scenarios, text) || scenarios.includes(Scenario.EXERCISE) || scenarios.includes(Scenario.GLUCOSE_INTERPRETATION))) {
                boost += 3.5;
            }
            if (scenarios.includes(Scenario.DIET_ADVICE) && (ageNum >= 70 || profile?.isFrail)) {
                boost += 1.8;
            }
            return boost;
        },
    },
    "CHP-DIET": {
        primaryKeywords: [
            '高纖', '高纤', '纖維', '纤维', '糙米', '紅米', '红米', '燕麥', '燕麦', '全麥', '全麦',
            '雜糧', '低升糖', '升糖指數', 'gi', '定時定量', '空腹太耐', '暴飲暴食', '蔬菜', '灼菜'
        ],
        secondaryKeywords: ['主食', '白飯', '麵包', '早餐', '份量', '少菜'],
        scenarios: [Scenario.DIET_ADVICE],
        profileBoost: ({ profile, scenarios, text }) => {
            // Avoid pushing generic high-phosphorus whole-grain advice ahead of CKD-HK for renal patients
            if (hasCondition(profile, ['DM_KIDNEY'], /KIDNEY|CKD|RENAL|腎/i)) return -2.5;
            const hasCarbOrVeg = hasDietHabit(profile, 'REFINED_CARB') || hasDietHabit(profile, 'LOW_VEG');
            if (!hasCarbOrVeg) return 0;
            if (isDietOrMealQuery(scenarios, text)) return 3.8;
            if (scenarios.includes(Scenario.GLUCOSE_INTERPRETATION)) return 2.8;
            return 0;
        },
    },
    "HA-DIET": {
        primaryKeywords: ['一碗飯', '平碗飯', '通粉', '米粉', '蝦餃', '燒賣', '飲食手冊', '醫管局飲食', '鮮牛', '餐蛋麵', '蒸魚豆腐'],
        secondaryKeywords: ['飲食', '饮食', '飯', '粥', '麵', '麵包', '戒口', '食乜', '餐單'],
        scenarios: [Scenario.DIET_ADVICE],
        profileBoost: ({ profile, scenarios, text }) => {
            const hasHighFat = hasDietHabit(profile, 'HIGH_FAT_MEAT');
            const hasNone = hasDietHabit(profile, 'NONE') && (profile?.dietHabits || []).length === 1;
            if (!hasHighFat && !hasNone) return 0;
            if (isDietOrMealQuery(scenarios, text)) return hasHighFat ? 3.8 : 3.5;
            if (scenarios.includes(Scenario.GLUCOSE_INTERPRETATION)) return 2.0;
            return 0;
        },
    },
    "HK-HB": {
        primaryKeywords: ['醣質交換', '份醣', '進食順序', '先菜後飯', '先菜肉', '參考概覽', '糖化目標', 'hba1c目標'],
        secondaryKeywords: ['糖化', 'hba1c', 'a1c', '目標', '標準', '飲食', '血糖'],
        scenarios: [Scenario.GLUCOSE_INTERPRETATION, Scenario.DIET_ADVICE],
        profileBoost: ({ profile, scenarios, text }) => {
            const hasCarb = hasDietHabit(profile, 'REFINED_CARB');
            const hasLowVeg = hasDietHabit(profile, 'LOW_VEG');
            const hasNone = hasDietHabit(profile, 'NONE') && (profile?.dietHabits || []).length === 1;
            if (!hasCarb && !hasLowVeg && !hasNone) return 0;
            if (isDietOrMealQuery(scenarios, text) || scenarios.includes(Scenario.GLUCOSE_INTERPRETATION)) {
                return (hasCarb || hasLowVeg) ? 3.8 : 3.5;
            }
            return 0;
        },
    },
    "ADA-6": {
        primaryKeywords: ['15:15', '低血糖', '血糖太低', '冒冷汗', '手震', '補糖', '葡萄糖片', '飯前血糖目標', '空腹目標'],
        secondaryKeywords: ['血糖值', '空腹血糖', '餐後血糖', '偏低', '頭暈', '心悸'],
        scenarios: [Scenario.HYPOGLYCEMIA, Scenario.GLUCOSE_INTERPRETATION],
    },
    "ADA-13": {
        primaryKeywords: ['長者目標', '老人血糖目標', '高齡', '衰弱', '長者糖化', '放寬目標'],
        secondaryKeywords: ['長者', '年紀大', '糖化', 'hba1c', '血壓', 'statin', '他汀'],
        scenarios: [Scenario.GLUCOSE_INTERPRETATION, Scenario.CARDIO_BP, Scenario.MEDICATION_ADHERENCE],
        profileBoost: ({ profile, scenarios, ageNum }) => {
            if (ageNum < 65 && !profile?.isFrail) return 0;
            if (
                scenarios.includes(Scenario.GLUCOSE_INTERPRETATION) ||
                scenarios.includes(Scenario.CARDIO_BP) ||
                scenarios.includes(Scenario.DECISION_SUPPORT_PREFERENCE)
            ) {
                return ageNum >= 75 || profile?.isFrail ? 2.2 : 1.2;
            }
            return 0;
        },
    },
    "ADA-5": {
        primaryKeywords: ['體重', '減肥', '減重', '腰圍', '加工食品', '生活方式', '生活管理', '150分鐘'],
        secondaryKeywords: ['運動', '飲食', '均衡', '阻力', '肌力'],
        scenarios: [Scenario.EXERCISE, Scenario.DIET_ADVICE],
        profileBoost: ({ profile, scenarios }) => {
            const level = getExerciseProfileLevel(profile);
            const bmiNum = getNumericBmi(profile);
            const isLowBmi = bmiNum !== null && bmiNum < 18.5;
            if (isLowBmi && (scenarios.includes(Scenario.DIET_ADVICE) || scenarios.includes(Scenario.EXERCISE))) {
                // Avoid pushing weight/waist-reduction messaging to underweight elders
                return -2.0;
            }
            if (scenarios.includes(Scenario.EXERCISE) && (level === 'NONE' || profile?.isFrail)) {
                // Keep generic 150-min guideline below EXERCISE-HK's graded progression for inactive/frail elders
                return -1.5;
            }
            return 0;
        },
    },
    "TCM-HK": {
        primaryKeywords: ['中醫', '中医', '中藥', '中药', '煲藥', '涼茶', '食療', '湯水', '中西藥', '中西醫', '睇中醫'],
        secondaryKeywords: ['調理', '補品', '停西藥'],
        scenarios: [Scenario.MEDICATION_ADHERENCE],
    },
    "INSULIN-HK": {
        primaryKeywords: [
            '驚打針', '怕打針', '怕痛', '唔想打針', '不想打針', '要不要打針', '應唔應該打針',
            '打針上癮', '打針會洗腎', '毒藥', '轉針', '開始打胰島素'
        ],
        secondaryKeywords: ['胰島素', 'insulin', '打針', '控糖針'],
        scenarios: [Scenario.DECISION_SUPPORT_PREFERENCE],
    },
    "MONITOR-PRO": {
        primaryKeywords: ['配對監測', '配对监测', '日日量', '好煩', '點樣量', '幾時量', '多久量一次', '量幾次'],
        secondaryKeywords: ['量血糖', '篤手指', '監測', '餐前餐後'],
        scenarios: [Scenario.GENERAL_FALLBACK, Scenario.GLUCOSE_INTERPRETATION],
    },
    "FLUCTUATE-HK": {
        primaryKeywords: ['波動', '波动', '跳來跳去', '差咁遠', '唔穩定', '不穩定', '朝早高', '清晨高', '黎明現象', '忽高忽低', '宵夜', '睡前小食'],
        secondaryKeywords: ['空腹高', '失眠', '壓力', '瞓唔好'],
        scenarios: [Scenario.GLUCOSE_INTERPRETATION],
        profileBoost: ({ profile, scenarios, text }) => {
            if (!hasDietHabit(profile, 'MIDNIGHT_SNACK')) return 0;
            if (isDietOrMealQuery(scenarios, text) || scenarios.includes(Scenario.GLUCOSE_INTERPRETATION)) {
                return 4.2;
            }
            return 0;
        },
    },
};

/**
 * Determine mandatory profile-driven comorbidity knowledge entries (capped at 3 slots so at least 2 slots remain for scenario entries).
 */
function collectMandatoryComorbiditySources(
    profile: UserProfile | undefined,
    scenarios: ScenarioValue[],
    text: string
): KnowledgeSourceId[] {
    if (!profile) return [];
    const mandatory: KnowledgeSourceId[] = [];
    const addUnique = (id: KnowledgeSourceId) => {
        if (!mandatory.includes(id)) mandatory.push(id);
    };

    const hasCkdOrHeart = hasCondition(profile, ['DM_KIDNEY', 'HD'], /KIDNEY|CKD|RENAL|HEART|腎|心臟/i);
    const hasGout = hasCondition(profile, ['GT'], /GOUT|痛風/i);
    const hasNeuroOrFoot = hasCondition(profile, ['DM_NEURO', 'DM_FOOT'], /NEURO|FOOT|神經|麻痺|糖尿腳/i);
    const hasCardioBp =
        Boolean(profile.hypertensionYears) ||
        hasCondition(profile, ['HT', 'HD', 'ST', 'CH'], /HYPERTENSION|CHOLESTEROL|HEART|STROKE|高血壓|膽固醇|心臟|中風/i);

    const isDietOrHotpotOrSick =
        scenarios.includes(Scenario.DIET_ADVICE) ||
        scenarios.includes(Scenario.SICK_DAY) ||
        /食|吃|飲|喝|餐|飯|湯|打邊爐|火鍋|水果|生果|外食|燒味|兩餸飯|酒樓|茶餐廳/.test(text);
    const isFootOrExerciseOrDaily =
        scenarios.includes(Scenario.EXERCISE) ||
        scenarios.includes(Scenario.GENERAL_FALLBACK) ||
        /腳|脚|足|鞋|襪|浸|泡|行路|散步|運動|麻|傷口/.test(text);
    const isBpOrDizzinessOrCardio =
        scenarios.includes(Scenario.CARDIO_BP) ||
        scenarios.includes(Scenario.HYPOGLYCEMIA) ||
        /血壓|血压|頭暈|头晕|他汀|statin|中風|中风|胸痛|膽固醇|胆固醇/.test(text);

    // Priority 1: CKD / Heart disease -> always inject CKD-HK regardless of topic
    if (hasCkdOrHeart) {
        addUnique('CKD-HK');
    }
    // Priority 2: Cardiovascular / Hypertension asking BP, dizziness, statin, stroke, or hypo
    if (hasCardioBp && isBpOrDizzinessOrCardio) {
        addUnique('CARDIO-BP-HK');
    }
    // Priority 3: Gout asking diet / hotpot / sick day
    if (hasGout && isDietOrHotpotOrSick) {
        addUnique('GOUT-HK');
    }
    // Priority 4: Neuropathy / Diabetic foot asking foot / exercise / daily care
    if (hasNeuroOrFoot && isFootOrExerciseOrDaily) {
        addUnique('FOOT-HK');
    }
    // Priority 5: Cardio/HT general diet or med safety if still room
    if (hasCardioBp && (scenarios.includes(Scenario.DIET_ADVICE) || scenarios.includes(Scenario.MEDICATION_ADHERENCE))) {
        addUnique('CARDIO-BP-HK');
    }

    return mandatory.slice(0, 3);
}

export interface KnowledgeRetrievalResult {
    sourceIds: KnowledgeSourceId[];
    mandatoryComorbidityIds: KnowledgeSourceId[];
    knowledgeText: string;
}

export function retrieveClinicalKnowledge(params: {
    message: string;
    scenarios: ScenarioValue[];
    profile?: UserProfile;
    maxResults?: number;
}): KnowledgeRetrievalResult {
    const { message, scenarios, profile, maxResults = 5 } = params;
    const text = (message || '').toLowerCase();
    const ageNum = parseInt(profile?.age || '', 10) || 0;

    // Partition A: Profile-driven mandatory comorbidity slots (max 3; guarantees >= 2 scenario slots when maxResults = 5)
    const maxComorbiditySlots = Math.min(3, Math.max(0, maxResults - 2));
    const mandatoryComorbidityIds = collectMandatoryComorbiditySources(profile, scenarios, text).slice(0, maxComorbiditySlots);

    // 1. Collect taxonomy prior scores from matching routing nodes
    const taxonomyPrior = new Map<KnowledgeSourceId, number>();
    scenarios.forEach((scenario, scenarioIdx) => {
        const scenarioBase = scenarioIdx === 0 ? 3.0 : 2.0;
        const matchingNodes = FULL_ROUTING_CONFIG.nodes.filter(n => n.scenario_group === scenario);
        matchingNodes.forEach(node => {
            node.preferred_source_order.forEach((sourceId, rank) => {
                const rankBonus = Math.max(0.1, 0.8 - rank * 0.15);
                const prev = taxonomyPrior.get(sourceId) || 0;
                taxonomyPrior.set(sourceId, Math.max(prev, scenarioBase + rankBonus));
            });
        });
    });

    // 2. Score every entry across all 23 KB items (keyword relevance + taxonomy prior + profile boost)
    const scored: { id: KnowledgeSourceId; score: number; directHits: number }[] = [];
    (Object.keys(CLINICAL_KNOWLEDGE) as KnowledgeSourceId[]).forEach((id) => {
        const rule = RETRIEVAL_INDEX[id];
        let score = taxonomyPrior.get(id) || 0;
        let directHits = 0;

        if (rule) {
            let primaryHitScore = 0;
            for (const kw of rule.primaryKeywords) {
                if (text.includes(kw.toLowerCase())) {
                    directHits += 1;
                    primaryHitScore += 5;
                }
            }
            // Cap multi-keyword inflation so one verbose topic doesn't crowd out secondary clinical facets
            score += Math.min(primaryHitScore, 15);

            let secondaryHitScore = 0;
            for (const kw of rule.secondaryKeywords || []) {
                if (text.includes(kw.toLowerCase())) {
                    directHits += 1;
                    secondaryHitScore += 2;
                }
            }
            score += Math.min(secondaryHitScore, 6);

            if (rule.profileBoost) {
                score += rule.profileBoost({ profile, scenarios, text, ageNum });
            }
        }

        if (score > 0) {
            scored.push({ id, score, directHits });
        }
    });

    scored.sort((a, b) => b.score - a.score || b.directHits - a.directHits);

    // Partition B: Fill remaining slots (at least 2 guaranteed) with highest-scoring scenario entries
    const selectedIds: KnowledgeSourceId[] = [...mandatoryComorbidityIds];
    for (const item of scored) {
        if (selectedIds.length >= maxResults) break;
        if (!selectedIds.includes(item.id)) {
            selectedIds.push(item.id);
        }
    }

    if (selectedIds.length === 0) {
        selectedIds.push("HK-HB", "ADA-6");
    }

    const knowledgeText = selectedIds
        .map(sourceId => {
            const entry = CLINICAL_KNOWLEDGE[sourceId];
            return entry ? `【${entry.title}】: ${entry.content}` : "";
        })
        .filter(Boolean)
        .join('\n\n');

    return { sourceIds: selectedIds, mandatoryComorbidityIds, knowledgeText };
}
