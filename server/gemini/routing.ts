import { ThinkingLevel } from "@google/genai";
import type { ChatTurn } from "../../utils/types.ts";
import { Scenario, type ScenarioValue } from "../taxonomy.ts";
import { getFastModel, getTextModel, getVisionModel } from "./env.ts";

export const MAJOR_DECISION_PATTERNS = [
    '打針', '打胰島素', '胰島素', 'insulin', '控糖針', '排糖針', '轉針', '換針', '注射',
    'cgm', '連續血糖儀', '動態血糖', '無痛血糖', '感應器',
    '換藥', '加藥', '停藥', '減藥', '調整劑量', '加劑量', '減劑量',
    '要不要打', '應唔應該打', '要唔要打', '唔想打針', '驚打針',
    '利弊', '方案比較', '點揀好', '點決定', '加藥定打針', '換藥定打針', '篤手指定cgm'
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
}): ChatModelRoute {
    const { message, scenarios, isPreferenceResponse, preferenceContinuation, hasImage, trimmedHistory } = params;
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

    if (
        scenarios.includes(Scenario.DECISION_SUPPORT_PREFERENCE) ||
        MAJOR_DECISION_PATTERNS.some(kw => text.includes(kw))
    ) {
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

    return {
        model: getFastModel(),
        thinkingLevel: ThinkingLevel.MINIMAL,
        tier: 'fast',
        reason: 'everyday_education_fast_path',
    };
}

