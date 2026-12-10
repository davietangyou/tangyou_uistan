/**
 * Comorbidity complexity analyzer, deterministic conflict resolver, and post-generation safety guard.
 * Implements Fail-Safe Default (conservative intersection) for multimorbid elderly diabetes patients.
 */
import type { UserProfile } from "../../utils/types.ts";
import type { SafetyAssessment } from "../taxonomy/types.ts";

export interface ComorbidityComplexity {
    hasCkd: boolean;
    hasHeartDisease: boolean;
    hasStroke: boolean;
    hasHypertension: boolean;
    hasGout: boolean;
    hasNeuroOrFoot: boolean;
    hasDiabeticEye: boolean;
    hasLiverOrCancer: boolean;
    livesAlone: boolean;
    isCareHome: boolean;
    highImpactCount: number;
    requiresDeepModel: boolean;
    hasRenalGoutWaterConflict: boolean;
    activeLabels: string[];
}

function hasAnyCondition(profile: Partial<UserProfile> | undefined, codes: string[], regex?: RegExp): boolean {
    const list = profile?.conditions || [];
    return list.some(c => codes.includes(c) || (regex ? regex.test(c) : false));
}

export function analyzeComorbidityComplexity(profile?: Partial<UserProfile>): ComorbidityComplexity {
    const safe = profile || {};
    const hasCkd = hasAnyCondition(safe, ['DM_KIDNEY'], /KIDNEY|CKD|RENAL|腎/i);
    const hasHeartDisease = hasAnyCondition(safe, ['HD'], /HEART|心臟|心衰/i);
    const hasStroke = hasAnyCondition(safe, ['ST'], /STROKE|中風/i);
    const hasHypertension = Boolean(safe.hypertensionYears) || hasAnyCondition(safe, ['HT'], /HYPERTENSION|高血壓/i);
    const hasGout = hasAnyCondition(safe, ['GT'], /GOUT|痛風/i);
    const hasNeuroOrFoot = hasAnyCondition(safe, ['DM_NEURO', 'DM_FOOT'], /NEURO|FOOT|神經|麻痺|糖尿腳/i);
    const hasDiabeticEye = hasAnyCondition(safe, ['DM_EYE'], /EYE|RETINO|糖尿上眼|視網膜/i);
    const hasLiverOrCancer = hasAnyCondition(safe, ['LD', 'CA'], /LIVER|CANCER|肝病|癌症/i);
    const livingText = safe.livingSituation || '';
    const isCareHome = /院舍|護老院|care_home/i.test(livingText);
    const explicitlyNotAlone = isCareHome || /同住|家人|with_others/i.test(livingText);
    const livesAlone =
        /獨居|独居|alone/i.test(livingText) ||
        (!explicitlyNotAlone && Boolean(safe.hasNoCaregiverSupport));

    const activeLabels: string[] = [];
    if (hasCkd) activeLabels.push('慢性腎病／糖尿腎');
    if (hasHeartDisease) activeLabels.push('心臟病');
    if (hasStroke) activeLabels.push('中風病史');
    if (hasHypertension) activeLabels.push('高血壓');
    if (hasGout) activeLabels.push('痛風');
    if (hasNeuroOrFoot) activeLabels.push('周邊神經病變／糖尿腳');
    if (hasDiabeticEye) activeLabels.push('糖尿上眼');
    if (hasLiverOrCancer) activeLabels.push('肝病／癌症');

    const highImpactCount = activeLabels.length;
    // Upgrade to deep reasoning model whenever CKD/Heart/Stroke/Liver/Cancer is present OR >= 2 high-impact comorbidities coexist
    const requiresDeepModel = Boolean(
        hasCkd ||
        hasHeartDisease ||
        hasStroke ||
        hasLiverOrCancer ||
        highImpactCount >= 2
    );

    return {
        hasCkd,
        hasHeartDisease,
        hasStroke,
        hasHypertension,
        hasGout,
        hasNeuroOrFoot,
        hasDiabeticEye,
        hasLiverOrCancer,
        livesAlone,
        isCareHome,
        highImpactCount,
        requiresDeepModel,
        hasRenalGoutWaterConflict: hasGout && (hasCkd || hasHeartDisease),
        activeLabels,
    };
}

/**
 * Deterministic conflict override rules injected into prompts when comorbidities have conflicting guidelines.
 */
export function buildComorbidityConflictOverrides(profile?: Partial<UserProfile>): string[] {
    const cx = analyzeComorbidityComplexity(profile);
    const overrides: string[] = [];

    if (cx.hasCkd) {
        overrides.push(
            '【⚠️ 共病衝突覆寫（控糖 vs 慢性腎病）】：本患者合併慢性腎病／糖尿腎，以下規則的優先級高於一般控糖飲食指引——(1) 切勿盲目建議改吃高磷的糙米、紅米、五穀雜糧、堅果或大量豆製品取代白飯，改以「控制白飯份量」為先；(2) 嚴禁推薦楊桃、老火濃湯、濃肉汁，並提醒蔬菜宜切細焯水去鉀及留意高鉀水果；(3) 不可建議高蛋白餐單；(4) 提醒嚴禁自行購買 NSAIDs 消炎止痛藥或來歷不明中草藥／偏方。'
        );
    }

    if (cx.hasRenalGoutWaterConflict) {
        overrides.push(
            '【⚠️ 共病衝突覆寫（痛風 vs 腎病／心臟病飲水限制）】：本患者同時有痛風及腎病／心臟病，【嚴禁建議為排尿酸而大量飲水】，必須明確覆寫為「飲水量須嚴格遵照醫生指示控制，不可自行大量灌水」，飲食則同時遵守低鹽、低嘌呤、適量蛋白與控糖交集。'
        );
    }

    if (cx.highImpactCount >= 2 || cx.hasCkd || cx.hasLiverOrCancer) {
        overrides.push(
            `【🛡️ 多重共病最保守安全交集與資訊透明度（Fail-Safe Default）】：患者同時具備多種高影響臨床情況（${cx.activeLabels.join('、')}）。由於系統未知其最新腎病分期、eGFR、血鉀／血磷／尿酸或肝功能化驗數值：(1) 只提供穩陣的「安全交集原則與絕對避雷清單」（如清蒸白灼、走汁走湯、控份量主食、不自行停加藥），切勿開立激進或精細配額餐單；(2) 主動簡短說明「因暫未見最新抽血報告，以上僅屬一般保守安全原則」；(3) 在 suggestedDiscussionPoints 附上 1–2 條具體覆診問題，方便向醫生或醫管局營養師按化驗結果度身訂定份量與用藥。`
        );
    }

    return overrides;
}

interface PostGuardHit {
    id: string;
    warningBullet: string;
    cardStep: string;
}

/**
 * Checks whether a prohibited recommendation appears in positive context (i.e., not already preceded by a negation/warning).
 */
function hasPositiveRecommendationOf(text: string, termRegex: RegExp): boolean {
    const negationWindowRegex = /(?:切勿|不可|不要|唔好|避免|避開|忌|嚴禁|禁|勿|不宜|減少|少食|少飲|不要盲目|切勿盲目|唔建議|不建議|慎食|小心|限制|留神)/;
    let match: RegExpExecArray | null;
    const globalRegex = new RegExp(termRegex.source, 'gi');
    while ((match = globalRegex.exec(text)) !== null) {
        const start = Math.max(0, match.index - 18);
        const end = Math.min(text.length, match.index + match[0].length + 14);
        const surrounding = text.slice(start, end);
        if (!negationWindowRegex.test(surrounding)) {
            return true;
        }
    }
    return false;
}

/**
 * Lightweight millisecond-level post-generation comorbidity taboo guard.
 * Catches accidental high-risk recommendations (e.g., recommending starfruit/brown rice/old-fire soup to CKD,
 * hot foot soak to neuropathy/foot patients, or high-volume water to CKD+gout) and appends deterministic safety caveats.
 */
export function applyPostGenerationComorbidityGuard(params: {
    parsed: any;
    profile?: Partial<UserProfile>;
    currentSafety: SafetyAssessment;
}): {
    parsed: any;
    safety: SafetyAssessment;
    triggeredGuards: string[];
} {
    const { parsed, profile, currentSafety } = params;
    if (!parsed || currentSafety.blockLLM) {
        return { parsed, safety: currentSafety, triggeredGuards: [] };
    }

    const directBmi = parseFloat(String(profile?.bmi || '').trim());
    let resolvedBmi: number | null = !Number.isNaN(directBmi) && directBmi >= 8 && directBmi <= 80 ? directBmi : null;
    if (resolvedBmi === null) {
        const h = parseFloat(String(profile?.height || '').trim());
        const w = parseFloat(String(profile?.weight || '').trim());
        if (!Number.isNaN(h) && h > 40 && !Number.isNaN(w) && w > 10) {
            const wKg = profile?.weightUnit === 'lb' ? w * 0.45359237 : w;
            const c = wKg / Math.pow(h / 100, 2);
            if (Number.isFinite(c) && c >= 8 && c <= 80) resolvedBmi = c;
        }
    }
    const isLowBmi = resolvedBmi !== null && resolvedBmi < 18.5;

    const cx = analyzeComorbidityComplexity(profile);
    if (!cx.hasCkd && !cx.hasGout && !cx.hasNeuroOrFoot && !cx.hasHeartDisease && !cx.hasDiabeticEye && !isLowBmi) {
        return { parsed, safety: currentSafety, triggeredGuards: [] };
    }

    const combinedText = [
        typeof parsed.reply === 'string' ? parsed.reply : '',
        Array.isArray(parsed.briefVersion?.takeHomeMessages) ? parsed.briefVersion.takeHomeMessages.join('\n') : '',
        typeof parsed.detailedVersion?.generalExplanation === 'string' ? parsed.detailedVersion.generalExplanation : '',
    ].join('\n');

    if (!combinedText.trim()) {
        return { parsed, safety: currentSafety, triggeredGuards: [] };
    }

    const hits: PostGuardHit[] = [];

    // 1. CKD taboos: starfruit, old-fire soup, blind switch to whole grains/brown rice, high-protein diet
    if (cx.hasCkd) {
        if (hasPositiveRecommendationOf(combinedText, /楊桃|杨桃/)) {
            hits.push({
                id: 'ckd_starfruit',
                warningBullet: '**慢性腎病安全提醒**：腎病患者嚴禁進食楊桃，以免引致嚴重神經毒性。',
                cardStep: '慢性腎病患者嚴禁進食楊桃（包括楊桃汁）。'
            });
        }
        if (hasPositiveRecommendationOf(combinedText, /糙米|紅米|红米|五穀|五谷|雜糧|杂粮|老火湯|老火汤|高蛋白/)) {
            hits.push({
                id: 'ckd_phosphorus_potassium',
                warningBullet: '**慢性腎病安全提醒**：合併腎病者切勿盲目轉食高磷全穀雜糧、高蛋白餐或飲老火湯，實際主食與鉀磷份量請先與醫生或營養師按最新抽血報告確認。',
                cardStep: '慢性腎病患者須慎防高磷高鉀（如糙米五穀、老火湯及部分蔬果），切勿盲目套用一般控糖或高蛋白餐單，請按最新抽血報告與醫護確認。'
            });
        }
    }

    // 2. Gout + CKD/Heart water conflict: recommending "drink lots of water" without fluid-restriction caveat
    if (cx.hasRenalGoutWaterConflict) {
        if (
            hasPositiveRecommendationOf(combinedText, /多飲水|多喝水|大量飲水|大量喝水|飲多啲水/) &&
            !/限水|控制飲水|遵醫囑.*水|醫生.*飲水/.test(combinedText)
        ) {
            hits.push({
                id: 'ckd_gout_fluid_conflict',
                warningBullet: '**痛風合併腎病／心臟病提醒**：雖然一般痛風鼓勵多飲水，但您同時有腎病或心臟病，每日飲水量必須嚴格遵醫囑控制，切勿自行大量灌水。',
                cardStep: '同時有痛風及腎病／心臟病時，切勿自行大量飲水排尿酸，必須嚴格按醫生指示控制飲水量。'
            });
        }
    }

    // 3. Gout taboos: old-fire soup / organ meats / shellfish / beer
    if (cx.hasGout && hasPositiveRecommendationOf(combinedText, /老火湯|老火汤|動物內臟|动物内脏|豬潤|豬腰|貝殼|贝壳|啤酒/)) {
        hits.push({
            id: 'gout_purine',
            warningBullet: '**痛風飲食提醒**：合併痛風者須避開老火濃湯、動物內臟、貝殼類海產及酒精（尤忌啤酒），以免誘發急性痛風發作。',
            cardStep: '痛風患者須避開老火濃湯、內臟、貝殼類海產及酒精。'
        });
    }

    // 4. Diabetic neuropathy / foot taboos: hot foot soak / barefoot
    if (cx.hasNeuroOrFoot && hasPositiveRecommendationOf(combinedText, /熱水浸腳|热水泡脚|浸腳|泡腳|泡脚|赤腳|赤脚/)) {
        hits.push({
            id: 'foot_burn_barefoot',
            warningBullet: '**護足安全紅線**：有手腳麻痺或糖尿腳病史者，嚴禁熱水浸腳、用暖水袋烘腳或赤腳行路，以免神經遲鈍導致燙傷或不知情磨損。',
            cardStep: '有周邊神經病變或糖尿腳病史者，嚴禁熱水浸腳、直接烘腳或赤腳行走，應每日檢查雙腳。'
        });
    }

    // 5. Diabetic eye taboos: heavy lifting / Valsalva / inversion / high-impact jumping
    if (cx.hasDiabeticEye && hasPositiveRecommendationOf(combinedText, /舉重|举重|重訓|重训|倒立|跳繩|跳绳|劇烈跳|剧烈跳/)) {
        hits.push({
            id: 'eye_valsalva_impact',
            warningBullet: '**護眼運動安全提醒**：有糖尿上眼（視網膜病變）者須避免憋氣舉重、重度負重、倒立及劇烈跑跳，改選平路慢步或溫和伸展。',
            cardStep: '有糖尿上眼者應避免憋氣舉重、倒立及劇烈跑跳震動，並定期作眼底檢查。'
        });
    }

    // 6. Low BMI (< 18.5) guard: prevent accidental dieting/starving advice
    if (isLowBmi && hasPositiveRecommendationOf(combinedText, /減肥|减肥|節食|节食|減磅|減重|少食白飯|少吃白飯|減飯|捱餓/)) {
        hits.push({
            id: 'low_bmi_nutrition',
            warningBullet: '**體重過輕營養保護提醒**：您的 BMI 偏瘦（< 18.5），切勿刻意節食、減肥或大幅減飯捱餓，控糖應靠「先菜肉後吃飯」配足夠熱量與軟質蛋白（腎病者須按醫護份量）。',
            cardStep: 'BMI 過輕者切勿節食減肥或刻意少吃捱餓，防肌少症並於覆診時與醫生檢視是否需調整用藥強度。'
        });
    }

    if (hits.length === 0) {
        return { parsed, safety: currentSafety, triggeredGuards: [] };
    }

    const updatedParsed = {
        ...parsed,
        briefVersion: {
            ...(parsed.briefVersion || {}),
            takeHomeMessages: [
                ...hits.map(h => h.warningBullet),
                ...(Array.isArray(parsed.briefVersion?.takeHomeMessages) ? parsed.briefVersion.takeHomeMessages : []),
            ].slice(0, 4),
        },
    };

    let updatedSafety: SafetyAssessment = currentSafety;
    if (!currentSafety.triggered) {
        updatedSafety = {
            isEmergency: false,
            triggered: true,
            blockLLM: false,
            severity: 'CAUTION',
            category: 'comorbidity_guard',
            matchedSignal: hits.map(h => h.id).join(','),
            title: '共病安全核對提醒',
            message: '系統偵測到您的檔案含高危共病，已為您額外附上對應禁忌提醒，請以安全為先並於覆診時按最新抽血報告與醫護核實。',
            actionSteps: hits.map(h => h.cardStep),
        };
    } else {
        updatedSafety = {
            ...currentSafety,
            actionSteps: [
                ...(currentSafety.actionSteps || []),
                ...hits.map(h => h.cardStep),
            ],
        };
    }

    return {
        parsed: updatedParsed,
        safety: updatedSafety,
        triggeredGuards: hits.map(h => h.id),
    };
}
