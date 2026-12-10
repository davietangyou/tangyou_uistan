import { ThinkingLevel } from "@google/genai";
import type { ChatTurn, UserProfile } from "../../utils/types.ts";
import { Scenario, classifyScenario, type ScenarioValue } from "../taxonomy.ts";
import { analyzeComorbidityComplexity } from "./comorbidityGuard.ts";
import { getFastModel, getTextModel, getVisionModel } from "./env.ts";

export const MAJOR_DECISION_PATTERNS = [
    '開始打針', '開始打胰島素', '轉打針', '轉打胰島素', '控糖針', '排糖針', '轉針', '換針', '停針', '減針',
    'cgm', '連續血糖儀', '動態血糖', '無痛血糖', '感應器',
    '換藥', '加藥', '停藥', '減藥', '調整劑量', '加劑量', '減劑量',
    '要不要打', '應唔應該打', '要唔要打', '打唔打針', '打唔打胰島素', '唔想打針', '不想打針', '驚打針', '怕打針',
    '利弊', '方案比較', '點揀好', '點決定', '加藥定打針', '換藥定打針', '篤手指定cgm'
];

const BARE_INJECTION_THERAPY_NOUNS = [
    '打針', '打针', '打胰島素', '打胰岛素', '胰島素', '胰岛素', 'insulin', '注射'
];

const PRACTICAL_MED_OPERATION_PATTERNS = [
    // Missed / late / duplicate dosing
    '漏打', '漏咗打', '漏了打', '補打', '补打', '忘記打', '忘记打', '唔記得打', '打重覆', '重複打', '打多咗', '打多了',
    '漏食', '漏咗食', '漏服', '補服', '补服', '補食', '食多一粒', '食多粒', '忘記食藥', '唔記得食藥',
    // Vision / dose-reading / pen operation safety
    '睇錯', '看錯', '看错', '睇唔清', '看不清', '視力', '视力', '老花', '度數', '度数', '刻度', '點睇劑量', '調劑量', '擰幾多',
    // Injection technique, site care & storage
    '針頭', '针头', '針嘴', '针嘴', '筆針', '笔针', '硬塊', '硬块', '輪換', '轮换',
    '打邊度', '打哪裡', '打哪里', '點打', '怎麼打', '怎么打', '雪櫃', '冰箱', '保存', '開封', '开封', '過期', '过期', '漏液', '滲血', '瘀青'
];

const EXPLICIT_THERAPY_CHOICE_OR_SWITCH_PATTERNS = [
    '要不要打', '要唔要打', '應唔應該打', '應不應該打', '打唔打針', '打唔打胰島素',
    '開始打針', '開始打胰島素', '轉打針', '轉打胰島素', '轉針', '換針', '停針', '減針',
    '換藥', '加藥', '停藥', '減藥', '加藥定打針', '換藥定打針', '篤手指定cgm',
    '點揀好', '點選擇', '點決定', '方案比較', '應唔應該換', '應唔應該轉', '要不要換', '要不要轉'
];

export const PREFERENCE_CONTINUATION_PATTERNS = [
    '點揀', '點選', '點算', '點做好', '點決定', '應該點', '咁我', '即係', '下一步'
];

const PERSONAL_DECISION_INTENT_PATTERNS = [
    '要不要', '要唔要', '應唔應該', '應不應該', '应不应该', '該不該', '该不该',
    '唔知要唔要', '唔知要不要', '唔知點揀', '不知道怎麼選', '不知道怎么选',
    '唔想打針', '不想打針', '不想打针', '驚打針', '怕打針', '怕打针', '怕痛',
    '打唔打針', '打不打針', '打不打针', '好矛盾', '點揀好', '點選擇', '點決定',
    '怎麼選', '怎么选', '如何選擇', '如何选择', '適唔適合我', '適合我嗎', '适合我吗',
    '醫生叫我', '医生叫我', '醫生建議我', '医生建议我', '醫生話要', '医生说要',
    '應唔應該換', '應唔應該轉', '想停藥', '想減藥', '想換藥', '想轉針', '買唔買', '買不買', '买不买'
];

export function hasPersonalDecisionIntent(message: string): boolean {
    const text = (message || '').toLowerCase();
    return PERSONAL_DECISION_INTENT_PATTERNS.some(kw => text.includes(kw));
}

/**
 * Detects practical medication/insulin administration, dosing accuracy, vision/reading,
 * missed-dose, storage, or injection-technique questions that require direct Node 5
 * clinical safety guidance rather than Node 3 therapy-initiation SDM questionnaires.
 */
export function isPracticalMedOperationQuery(message: string): boolean {
    const text = (message || '').toLowerCase();
    if (!text) return false;
    if (!PRACTICAL_MED_OPERATION_PATTERNS.some(kw => text.includes(kw))) {
        return false;
    }
    // If the user explicitly asks to switch/start/choose between therapies at the same time,
    // allow therapy decision handling instead of treating it as purely operational.
    return !EXPLICIT_THERAPY_CHOICE_OR_SWITCH_PATTERNS.some(kw => text.includes(kw));
}

const DOCTOR_COMMUNICATION_PREP_PATTERNS = [
    '點樣同醫生傾', '點同醫生傾', '點樣同醫生講', '點同醫生講',
    '怎麼跟醫生說', '怎么跟医生说', '怎麼和醫生說', '怎么和医生说',
    '怎麼同醫生溝通', '怎麼和醫生溝通', '怎么和医生沟通',
    '點問醫生', '怎麼問醫生', '怎么问医生', '覆診點問', '覆診時可以問',
    '問醫生嘅問題', '問醫生的問題', '问医生的问题', '覆診問題清單'
];

const SELF_MED_MODIFICATION_BOUNDARY_REGEX =
    /(?:(?:可唔可以|可以|能不能|能否|可否|係咪可以|是不是可以|得唔得)\s*(?:自己|自行)[^，。！？?]{0,14}(?:停|減|加|改|轉|換|繼續食舊藥|繼續食原有|唔食|不吃|唔打|不打))|(?:(?:自己|自行)\s*(?:停藥|停药|減藥|减药|加藥|加药|調藥|调药|改藥|改药|停針|停针|繼續食舊藥|继续吃旧药|停類固醇|停西藥))/;

/**
 * Detects requests explicitly asking how to talk to a doctor or prepare consultation questions.
 * These should go directly to Node 5 with concrete suggestedDiscussionPoints instead of stopping at Node 3.
 */
export function isDoctorCommunicationPrepQuery(message: string): boolean {
    const text = (message || '').trim().toLowerCase();
    if (!text) return false;
    return (
        DOCTOR_COMMUNICATION_PREP_PATTERNS.some(kw => text.includes(kw)) ||
        /(?:幫我整理|帮我整理|準備|准备).{0,8}(?:覆診|复诊|問醫生|问医生).{0,6}(?:問題|问题)/.test(text)
    );
}

/**
 * Detects medication adherence / self-modification safety boundary questions
 * (e.g., asking whether one can unilaterally stop/adjust meds or just keep old meds without review).
 * These require an immediate Node 5 clinical safety response rather than being silenced at Node 3.
 */
export function isSelfMedModificationBoundaryQuery(message: string): boolean {
    const text = (message || '').trim().toLowerCase();
    if (!text) return false;
    return SELF_MED_MODIFICATION_BOUNDARY_REGEX.test(text);
}

export function bypassesNode3Decision(message: string): boolean {
    return (
        isPracticalMedOperationQuery(message) ||
        isSelfMedModificationBoundaryQuery(message) ||
        isDoctorCommunicationPrepQuery(message)
    );
}

export function hasMajorDecisionTrigger(
    message: string,
    scenarios: ScenarioValue[],
    profile?: Partial<UserProfile>
): boolean {
    const text = (message || '').toLowerCase();
    if (!text) return false;
    if (bypassesNode3Decision(message)) {
        return false;
    }

    if (
        scenarios.includes(Scenario.DECISION_SUPPORT_PREFERENCE) ||
        MAJOR_DECISION_PATTERNS.some(kw => text.includes(kw))
    ) {
        return true;
    }

    // Bare insulin/injection mentions only indicate a major initiation decision when the user
    // is NOT already on insulin and expresses personal decision/hesitation intent.
    const mentionsInjection = BARE_INJECTION_THERAPY_NOUNS.some(kw => text.includes(kw));
    if (mentionsInjection && !profile?.isInsulinUser && hasPersonalDecisionIntent(message)) {
        return true;
    }

    return false;
}

const PREF_PROMPT_ASSISTANT_REGEX = /(?:揀\s*1|揀一兩樣|最在意|最擔心邊幾樣|最重視邊幾樣|個人偏好|偏好選項)/;
const NATURAL_PREFERENCE_EXPRESSION_PATTERNS = [
    '最重視', '最在意', '最關心', '最想', '最怕', '最擔心', '我重視', '我在意',
    '唔想成日', '不想天天', '好擔心低血糖', '擔心低血糖', '怕低血糖', '怕副作用', '怕痛', '方便', '費用', '價錢'
];

/** A fresh question (not a preference statement) — 2026-12-10 hotfix M-S4. */
const NEW_QUESTION_REGEX = /[？?]|點樣|點算|點做|幾多|係咪|可唔可以|應唔應該|會唔會|咩|嗎/;

/**
 * Detects when an elder answers a prior Node 3 preference-exploration prompt using
 * natural Cantonese/Chinese text (or voice input) rather than tapping the UI card.
 *
 * 2026-12-10 hotfix (M-S4, zero difference on the 50 locked v1.2 review runs): only counts when
 * the previous assistant turn actually asked the Node 3 preference question (a decision word in
 * the previous user turn is no longer enough), never swallows a sick-day message (so sick-day /
 * dizziness soft triage stays on), and a new question is not treated as a preference statement.
 */
export function isNaturalLanguagePreferenceReply(message: string, trimmedHistory: ChatTurn[]): boolean {
    const text = (message || '').trim().toLowerCase();
    if (!text || trimmedHistory.length === 0) return false;
    if (isPracticalMedOperationQuery(message)) return false;

    const lastAssistant = [...trimmedHistory].reverse().find(t => t.role === 'assistant');
    const priorAskedPreference = Boolean(lastAssistant && PREF_PROMPT_ASSISTANT_REGEX.test(lastAssistant.content || ''));
    if (!priorAskedPreference) return false;
    if (!NATURAL_PREFERENCE_EXPRESSION_PATTERNS.some(kw => text.includes(kw))) return false;
    if (classifyScenario(message).includes(Scenario.SICK_DAY)) return false;
    if (NEW_QUESTION_REGEX.test(message)) return false;
    return true;
}

const MED_THERAPY_DOMAIN_KEYWORDS = [
    '糖尿藥', '糖尿药', '降糖藥', '降糖药', '糖尿病藥', '糖尿病药', '口服藥', '口服药',
    '降糖針', '降糖针', '控糖針', '控糖针', '排糖針', '排糖针', '排糖藥', '排糖药',
    '胰島素', '胰岛素', 'insulin', '打針', '打针', '注射',
    '二甲雙胍', '二甲双胍', '美福明', 'metformin', 'sglt2', 'glp-1', 'glp1', 'dpp-4', 'dpp4',
    '磺胺尿素', '磺脲', '格列', '治療方案', '治疗方案', '常用藥', '常用药', '常見藥物', '常见药物'
];

const MONITORING_TOOL_KEYWORDS = [
    '篤手指', '笃手指', '指尖採血', '指尖采血', '血糖機', '血糖机', '血糖儀', '血糖仪',
    'cgm', '連續血糖', '连续血糖', '動態血糖', '动态血糖', '無痛血糖', '无痛血糖',
    '感應器', '感应器', '血糖監測', '血糖监测', '監測工具', '监测工具'
];

const FINGERSTICK_TOOL_KEYWORDS = ['篤手指', '笃手指', '指尖採血', '指尖采血', '傳統血糖', '传统血糖', '血糖機', '血糖机'];
const CGM_TOOL_KEYWORDS = ['cgm', '連續血糖', '连续血糖', '動態血糖', '动态血糖', '無痛血糖', '无痛血糖', '感應器', '感应器'];

const CLASS_OVERVIEW_OR_COMPARE_CUES = [
    '有邊幾種', '有哪幾種', '有哪几种', '邊幾種', '哪幾種', '哪几种', '有咩種類', '有哪些種類', '有哪些种类',
    '各類', '各类', '各種', '各种', '常見藥物', '常见药物', '常用糖尿病藥', '常用糖尿病药', '常見糖尿藥', '常见糖尿药',
    '對比', '对比', '區別', '区别', '分別', '分别', '不同之處', '不同之处',
    '有咩唔同', '有乜唔同', '有什麼不同', '有什么不同', '優缺點', '优缺点', '利弊', '方案比較', '方案比较',
    '作比較', '作比较', '做比較', '做比较', '比較一下', '比较一下', '比較下', 'vs'
];

const INVALID_LEFT_SUFFIX = /(?:我|你|佢|他|她|大家|家人|屋企人|朋友|老伴|醫生|医生|護士|护士|咩|乜|邊|哪|什麼|甚麼|什么|點|怎)$/;
const INVALID_RIGHT_PREFIX = /^(?:我|你|佢|他|她|大家|家人|屋企人|朋友|老伴|醫生|医生|護士|护士|咩|乜|邊|哪|什麼|甚麼|什么|點|怎)/;

function isValidPairTargets(leftRaw: string, rightRaw: string): boolean {
    const left = leftRaw.trim();
    const right = rightRaw.trim();
    if (!left || !right) return false;
    if (INVALID_LEFT_SUFFIX.test(left) || INVALID_RIGHT_PREFIX.test(right)) return false;
    if (/[咩乜邊哪點怎]/.test(right)) return false;
    return true;
}

function hasExplicitPairComparison(text: string): boolean {
    // 1. Explicit "A vs B" or "A 對比 B"
    if (/[a-z0-9\u4e00-\u9fa5]{1,12}\s*(?:vs\.?|versus|對比|对比)\s*[a-z0-9\u4e00-\u9fa5]{1,12}/i.test(text)) {
        return true;
    }

    // 2. Prefix "對比／比較一下 A 同／跟／與／和 B"
    const prefixPairRegex = /(?:對比|对比|比較一下|比较一下|比較下)\s*([a-z0-9\u4e00-\u9fa5]{1,8}?)\s*(?:同埋|同|跟|與|与|和)\s*([a-z0-9\u4e00-\u9fa5]{1,8})/gi;
    let match: RegExpExecArray | null;
    while ((match = prefixPairRegex.exec(text)) !== null) {
        if (isValidPairTargets(match[1], match[2])) return true;
    }

    // 3. "A 同/跟/與/和/定/還是 B" + explicit difference / comparison / pros-cons tail
    const explicitTailRegex =
        /([a-z0-9\u4e00-\u9fa5]{1,8})\s*(?:同埋|同|跟|與|与|和|定係|定系|定|還是|还是)\s*([a-z0-9\u4e00-\u9fa5]{1,8}?)\s*(?:嘅|的)?\s*(?:(?:有咩|有乜|有什麼|有什么)?(?:分別|分别|區別|区别|唔同|不同|不同之處|不同之处|差異|差异)|對比|对比|優缺點|优缺点|利弊|作比較|作比较|做比較|做比较|比較一下|比较一下|比較下|邊個好|邊隻好|邊種好|哪個好|哪个好|哪種好|哪种好|邊個較|哪個較|哪个较)/gi;
    while ((match = explicitTailRegex.exec(text)) !== null) {
        if (isValidPairTargets(match[1], match[2])) return true;
    }

    // 4. Explicit A-or-B choice comparison: "A 定／還是 B 比較好／比較穩／好啲"
    const choicePairRegex =
        /([a-z0-9\u4e00-\u9fa5]{1,8})\s*(?:定係|定系|定|還是|还是)\s*([a-z0-9\u4e00-\u9fa5]{1,8}?)\s*(?:會唔會|會不會|会不会|係咪|是不是)?\s*(?:比較好|比较好|比較穩|比较稳|比較適合|比较适合|好啲|好一點|好一点|邊個|哪個|哪个)/gi;
    while ((match = choicePairRegex.exec(text)) !== null) {
        if (isValidPairTargets(match[1], match[2])) return true;
    }

    return false;
}

/**
 * Only trigger structured comparison cards for genuine side-by-side comparison scenarios:
 * 1. Diabetes medication / therapy class comparison
 * 2. Glucose monitoring tool comparison (e.g. fingerstick vs CGM)
 * 3. Explicit two-object comparison (e.g. 白飯同糙米有咩分別 / A 同 B 對比／優缺點)
 * Bare adverbial 「比較」(e.g. 「食咩生果比較好」「朝早血糖比較高」) must NOT trigger.
 */
export function isExplicitComparisonQuery(message: string): boolean {
    const text = (message || '').trim().toLowerCase();
    if (!text) return false;

    const hasMedDomain = MED_THERAPY_DOMAIN_KEYWORDS.some(kw => text.includes(kw));
    const hasMonitoringDomain = MONITORING_TOOL_KEYWORDS.some(kw => text.includes(kw));
    const hasCompareOrClassCue = CLASS_OVERVIEW_OR_COMPARE_CUES.some(kw => text.includes(kw));

    // 1. Medication / therapy class overview or comparison
    if (hasMedDomain && hasCompareOrClassCue) {
        return true;
    }

    // 2. Glucose monitoring tool comparison (either both tools mentioned or tool + comparison cue)
    const hasBothMonitoringTools =
        FINGERSTICK_TOOL_KEYWORDS.some(kw => text.includes(kw)) &&
        CGM_TOOL_KEYWORDS.some(kw => text.includes(kw));
    if (hasBothMonitoringTools || (hasMonitoringDomain && hasCompareOrClassCue)) {
        return true;
    }

    // 3. Explicit A vs B comparison
    if (hasExplicitPairComparison(text)) {
        return true;
    }

    return false;
}

export interface ChatModelRoute {
    model: string;
    thinkingLevel: ThinkingLevel;
    tier: 'fast' | 'deep';
    reason: string;
}

export function selectChatModelRoute(params: {
    message: string;
    scenarios: ScenarioValue[];
    isPreferenceResponse: boolean;
    preferenceContinuation?: boolean;
    hasImage: boolean;
    trimmedHistory: ChatTurn[];
    safetyCategory?: string;
    profile?: Partial<UserProfile>;
}): ChatModelRoute {
    const { message, scenarios, isPreferenceResponse, preferenceContinuation, hasImage, trimmedHistory, safetyCategory, profile } = params;
    const text = (message || '').toLowerCase();

    if (hasImage) {
        return {
            model: getVisionModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'multimodal_image',
        };
    }

    if (preferenceContinuation) {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'preference_continuation',
        };
    }

    if (isPreferenceResponse) {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'preference_decision_synthesis',
        };
    }

    if (safetyCategory === 'dizziness_triage') {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'dizziness_clinical_triage',
        };
    }

    if (scenarios.includes(Scenario.SICK_DAY)) {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'sick_day_clinical_guidance',
        };
    }

    if (isPracticalMedOperationQuery(message)) {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'medication_operation_safety',
        };
    }

    if (isSelfMedModificationBoundaryQuery(message)) {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'medication_adherence_safety',
        };
    }

    if (isDoctorCommunicationPrepQuery(message)) {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'doctor_communication_prep',
        };
    }

    if (hasMajorDecisionTrigger(message, scenarios, profile)) {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'major_decision_support',
        };
    }

    const lastTurn = trimmedHistory[trimmedHistory.length - 1];
    if (
        lastTurn &&
        (lastTurn.content.includes('我已選擇我的個人偏好') ||
            MAJOR_DECISION_PATTERNS.some(kw => lastTurn.content.toLowerCase().includes(kw)))
    ) {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'major_decision_followup',
        };
    }

    // Complex / high-risk multimorbidity queries (e.g. CKD, heart disease, stroke, liver/cancer, or >= 2 high-impact comorbidities)
    // upgrade to deep reasoning model so conflicting clinical constraints are synthesized reliably.
    const cx = analyzeComorbidityComplexity(profile);
    const isClinicalGuidanceScenario =
        scenarios.includes(Scenario.DIET_ADVICE) ||
        scenarios.includes(Scenario.MEDICATION_ADHERENCE) ||
        scenarios.includes(Scenario.EXERCISE) ||
        scenarios.includes(Scenario.CARDIO_BP) ||
        scenarios.includes(Scenario.HYPOGLYCEMIA) ||
        scenarios.includes(Scenario.GLUCOSE_INTERPRETATION);
    if (cx.requiresDeepModel && isClinicalGuidanceScenario) {
        return {
            model: getTextModel(),
            thinkingLevel: ThinkingLevel.LOW,
            tier: 'deep',
            reason: 'complex_comorbidity_safety',
        };
    }

    return {
        model: getFastModel(),
        thinkingLevel: ThinkingLevel.MINIMAL,
        tier: 'fast',
        reason: 'everyday_education_fast_path',
    };
}

