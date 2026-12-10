import { Type } from "@google/genai";
import type { GlucoseRecord, HbA1cRecord, UserProfile } from "../../utils/types.ts";
import { conditionsList } from "../../utils/constants.ts";
import { getTextModel } from "./env.ts";
import { generateContentWithRetry } from "./errors.ts";
import { formatGlucoseContext } from "./glucoseContext.ts";
import { formatHbA1cContext } from "./hba1cContext.ts";

const CONDITION_LABEL_MAP: Record<string, string> = {
    NONE: '無其他已知長期疾病',
    RD: '氣管／肺病',
    ...Object.fromEntries(conditionsList.map(c => [c.id, c.label])),
};

const DIABETES_TYPE_LABEL_MAP: Record<string, string> = {
    TYPE_1: '一型糖尿病',
    TYPE_2: '二型糖尿病',
    GESTATIONAL: '妊娠糖尿病',
    PRE_DIABETES: '糖尿病前期',
    UNKNOWN: '未確定類型',
    OTHER: '其他類型',
};

function buildConciseClinicalBrief(
    profile?: Partial<UserProfile>,
    glucoseRecords?: GlucoseRecord[],
    hba1cRecords?: HbA1cRecord[],
): string {
    const safe = profile || {};
    const hasAnyContext =
        Boolean(profile) ||
        Boolean(glucoseRecords && glucoseRecords.length > 0) ||
        Boolean(hba1cRecords && hba1cRecords.length > 0);
    if (!hasAnyContext) return '';

    const dmType = safe.diabetesType ? (DIABETES_TYPE_LABEL_MAP[safe.diabetesType] || safe.diabetesType) : '未填寫';
    const dmYears = safe.yearsWithDiabetes || safe.conditionDetails?.DM?.years;
    const dmPart = dmYears ? `${dmType}（約 ${dmYears} 年）` : dmType;

    const insulinPart = safe.isInsulinUser
        ? '有使用胰島素'
        : safe.insulinStatus === 'unknown'
            ? '不清楚是否使用胰島素（需覆診核對藥袋）'
            : safe.insulinStatus === 'no'
                ? '無使用胰島素'
                : '未註明是否使用胰島素';

    const oralPart = safe.usesDiabetesMeds === 'yes'
        ? '有服用口服糖尿藥'
        : safe.usesDiabetesMeds === 'unknown'
            ? '不清楚是否有口服糖尿藥（需覆診核對）'
            : safe.usesDiabetesMeds === 'no'
                ? '無服用口服糖尿藥'
                : '未註明口服糖尿藥';

    const medNames = Array.isArray(safe.medicationDetails) && safe.medicationDetails.length > 0
        ? safe.medicationDetails.map(m => m?.name?.trim()).filter(Boolean)
        : (safe.medications ? safe.medications.split(/[、,，;；]/).map(s => s.trim()).filter(Boolean) : []);
    const medsText = medNames.length > 0 ? medNames.join('、') : '未記錄具體藥名';

    const condLabels = (safe.conditions || [])
        .filter(id => id !== 'DM' && id !== 'NONE')
        .map(id => {
            if (id === 'OT') {
                const note = (safe.otherConditions || safe.conditionDetails?.OT?.specificName || '').trim();
                return note ? `其他（${note}）` : '其他長期疾病';
            }
            if (id === 'DM_OTHER') {
                const note = (safe.conditionDetails?.DM_OTHER?.specificName || '').trim();
                return note ? `其他併發症（${note}）` : '其他糖尿併發症';
            }
            const label = CONDITION_LABEL_MAP[id] || id;
            const note = (safe.conditionDetails?.[id]?.specificName || '').trim();
            return note ? `${label}（${note}）` : label;
        });

    const compPart = safe.diabetesComplicationsStatus === 'unknown'
        ? '不清楚是否有糖尿併發症（可提醒覆診查詢 RAMP-DM 眼底／尿蛋白／足部檢查）'
        : safe.diabetesComplicationsStatus === 'no'
            ? '無已知糖尿併發症'
            : condLabels.length > 0
                ? condLabels.join('、')
                : (safe.diabetesComplicationsStatus === 'yes' ? '表示有糖尿併發症（未細選部位）' : '未填寫共病');

    const livingPart = [
        safe.livingSituation?.trim() || '',
        safe.hasCaregiverSupport ? '日常需要照顧者協助' : (safe.hasNoCaregiverSupport ? '日常可自理' : ''),
    ].filter(Boolean).join('；');

    const directBmi = parseFloat(String(safe.bmi || '').trim());
    let bmiNum: number | null = !Number.isNaN(directBmi) && directBmi >= 8 && directBmi <= 80 ? directBmi : null;
    if (bmiNum === null) {
        const h = parseFloat(String(safe.height || '').trim());
        const w = parseFloat(String(safe.weight || '').trim());
        if (!Number.isNaN(h) && h > 40 && !Number.isNaN(w) && w > 10) {
            const wKg = safe.weightUnit === 'lb' ? w * 0.45359237 : w;
            const c = wKg / Math.pow(h / 100, 2);
            if (Number.isFinite(c) && c >= 8 && c <= 80) bmiNum = c;
        }
    }
    const bmiText = bmiNum !== null
        ? `，BMI ${bmiNum.toFixed(1)}${bmiNum < 18.5 ? '（偏瘦過輕，覆診須留意營養及肌少風險）' : bmiNum >= 25 ? '（肥胖）' : bmiNum >= 23 ? '（過重）' : '（適中）'}`
        : '';

    const riskExtras = [
        safe.isFrail ? '高齡體弱（忌過度戒口，覆診宜檢視是否需簡化／減藥）' : '',
        safe.hasHypoHistory ? '曾有低血糖病史' : '',
        safe.hasHypoUnawareness ? '曾有無感低血糖風險' : '',
    ].filter(Boolean).join('；');

    const profileLines = [
        `- 糖尿病與年齡：${safe.age ? `${safe.age} 歲，` : ''}${dmPart}${bmiText}`,
        `- 用藥與胰島素：${insulinPart}；${oralPart}；已登記藥物：${medsText}`,
        `- 共病與併發症：${compPart}`,
        riskExtras ? `- 特別臨床風險：${riskExtras}` : '',
        livingPart ? `- 居住與照顧：${livingPart}` : '',
    ].filter(Boolean).join('\n');

    return `
【患者精簡臨床背景（僅作讓問題更具體或補充關鍵盲點之用，絕不可蓋過患者原問題）】
${profileLines}

【糖化血色素（HbA1c）摘要】
${formatHbA1cContext(hba1cRecords)}

【近 30 天指尖血糖及血壓摘要】
${formatGlucoseContext(glucoseRecords)}`;
}

export async function analyzeSavedQuestionsServer(
    questions: string[],
    context?: {
        profile?: Partial<UserProfile>;
        glucoseRecords?: GlucoseRecord[];
        hba1cRecords?: HbA1cRecord[];
    },
): Promise<{
    summary: string;
    categories?: {
        categoryName: string;
        description: string;
        frequency: string;
    }[];
    recommendedQuestions: {
        question: string;
        categoryTag?: string;
    }[];
    suggestedDoctorPrep?: string[];
}> {
    if (!questions || questions.length === 0) {
        return {
            summary: "老友記，您暫時未有儲存任何問題。在問診或與 AI 對話時，如果見到想問醫生的問題，可以點擊「儲存」，AI 會在這裡幫您按經常問的 3-5 個類別整理總結！",
            recommendedQuestions: []
        };
    }

    const clinicalBrief = buildConciseClinicalBrief(
        context?.profile,
        context?.glucoseRecords,
        context?.hba1cRecords,
    );

    const prompt = `
    請分析以下由糖尿病長者（老友記）儲存的問題清單：
    ${JSON.stringify(questions)}
    ${clinicalBrief}

    請進行精簡、一眼看清的整理（字數要少，方便長者無需長捲動就能看完）：
    1. 【重點摘要 (summary)】：用親切的香港廣東話口語，寫 1 句精簡重點概述（約 20-35 字），必須以長者儲低的問題為核心。
    2. 【關注主題 (categories)】：歸納出最常出現的 3-4 個核心主題，按頻率排序。每項的 categoryName 控制在 4-8 字、description 控制在 10-16 字內（例如：「關心胃脹及是否需要調藥」）。
    3. 【建議覆診問題 (recommendedQuestions)】：根據長者問題為主軸、配合上述精簡臨床與血糖／HbA1c 摘要（如資料為空或不足絕不可捏造數字！），提煉 3-4 條可直接問醫生的簡短廣東話問題（每句約 15-30 字，並附 categoryTag）。若發現近 30 天有低血糖、患者屬高齡體弱／院舍／BMI 過輕（<18.5），可在這 3-4 條中順手補最多 1 條關鍵安全題（例如詢問醫生需否簡化用藥方案或調輕劑量以免低血糖）；若見 HbA1c 上升、血壓偏高，或對用藥／胰島素／併發症選了「不清楚」，亦可在這 3-4 條中補最多 1 條最關鍵的安全確認題。

    請嚴格使用以下 JSON 結構返回：
    - summary: 1 句簡短整體概述（繁體中文廣東話口語）
    - categories: 3-4 個類別列表，每項包含：
       - categoryName: 簡短類別名稱（4-8 字，例如：「用藥與副作用」）
       - description: 1 句精簡重點（10-16 字，例如：「關心胃脹不適及能否調藥」）
       - frequency: 精簡頻率標籤（例如：「最常問」或「高頻」）
    - recommendedQuestions: 建議就診提問列表（3-4 個），每項包含：
       - question: 精簡廣東話提問（例如：「醫生，我近排空腹偏高又食緊呢隻藥，需唔需要調較？」）
       - categoryTag: 所屬類別標籤
    `;

    const response = await generateContentWithRetry({
        model: getTextModel(),
        contents: prompt,
        config: {
            systemInstruction: "你是一位香港糖尿病就診溝通助理。你的任務是用極精簡、地道香港廣東話口語整理長者問題：1 句總結、3-4 個短標籤主題、3-4 條短問句，絕不長篇大論。必須尊重長者原本儲低的問題為主軸，僅用臨床與血糖摘要令提問更具體或補 1 條重要盲點；無紀錄的數字絕不可猜測或虛構。",
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.OBJECT,
                properties: {
                    summary: { type: Type.STRING },
                    categories: {
                        type: Type.ARRAY,
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                categoryName: { type: Type.STRING },
                                description: { type: Type.STRING },
                                frequency: { type: Type.STRING }
                            },
                            required: ["categoryName", "description"]
                        }
                    },
                    recommendedQuestions: {
                        type: Type.ARRAY,
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                question: { type: Type.STRING },
                                categoryTag: { type: Type.STRING }
                            },
                            required: ["question"]
                        }
                    }
                },
                required: ["summary", "categories", "recommendedQuestions"]
            }
        }
    });

    const text = response.text || "{}";
    const parsed = JSON.parse(text.trim());
    const list = (parsed.recommendedQuestions || []).slice(0, 4);
    return {
        summary: parsed.summary || "老友記，已為您整理今次覆診最值得問的重點：",
        categories: (parsed.categories || []).slice(0, 4),
        recommendedQuestions: list
    };
}

