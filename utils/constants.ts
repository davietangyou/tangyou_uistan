export const DIABETES_COMPLICATIONS = [
    {id: 'DM_EYE', label: '糖尿上眼（視網膜病變）'},
    {id: 'DM_KIDNEY', label: '慢性腎病（如糖尿腎）'},
    {id: 'DM_NEURO', label: '周邊神經病變（如手腳麻痺）'},
    {id: 'DM_FOOT', label: '糖尿腳（足部潰瘍）'},
    {id: 'DM_OTHER', label: '其他'},
];

export const DIABETES_COMPLICATION_IDS: readonly string[] = DIABETES_COMPLICATIONS.map((c) => c.id);

export const COMMON_CONDITIONS = [
    {id: 'HT', label: '高血壓'},
    {id: 'DM', label: '糖尿病'},
    {id: 'CH', label: '高膽固醇'},
    {id: 'HD', label: '心臟病'},
    {id: 'ST', label: '中風'},
];

export const OTHER_CONDITIONS = [
    {id: 'GT', label: '痛風'},
    {id: 'CT', label: '白內障'},
    {id: 'OA', label: '退化性關節炎'},
    {id: 'ASTHMA', label: '哮喘'},
    {id: 'COPD', label: '慢性阻塞性肺病'},
    {id: 'GD', label: '腸胃疾病'},
    {id: 'LD', label: '肝病'},
    {id: 'TD', label: '甲狀腺疾病'},
    {id: 'CA', label: '癌症'},
    {id: 'MH', label: '抑鬱／焦慮'},
    {id: 'OT', label: '其他'},
];

export const conditionsList = [
    ...COMMON_CONDITIONS,
    ...DIABETES_COMPLICATIONS,
    ...OTHER_CONDITIONS
];

export interface HkDiabetesMedication {
    name: string;
    label: string;
    class: string;
    classZh: string;
}

export const HK_HA_MEDICATION_GROUPS = [
    {
        category: 'Biguanides',
        meds: [
            { name: 'Metformin (Glucophage)', label: 'Metformin (Glucophage)', class: 'Biguanides', classZh: '雙胍類' },
            { name: 'Metformin XR (Glucophage XR)', label: 'Metformin XR (Glucophage XR)', class: 'Biguanides', classZh: '雙胍類' },
        ]
    },
    {
        category: 'Sulfonylureas',
        meds: [
            { name: 'Gliclazide (Diamicron)', label: 'Gliclazide (Diamicron)', class: 'Sulfonylureas', classZh: '磺酰脲類' },
            { name: 'Gliclazide MR (Diamicron MR)', label: 'Gliclazide MR (Diamicron MR)', class: 'Sulfonylureas', classZh: '磺酰脲類' },
            { name: 'Glipizide (Minidiab)', label: 'Glipizide (Minidiab)', class: 'Sulfonylureas', classZh: '磺酰脲類' },
            { name: 'Glimepiride (Amaryl)', label: 'Glimepiride (Amaryl)', class: 'Sulfonylureas', classZh: '磺酰脲類' },
            { name: 'Glibenclamide', label: 'Glibenclamide', class: 'Sulfonylureas', classZh: '磺酰脲類' },
        ]
    },
    {
        category: 'DPP-4 Inhibitors',
        meds: [
            { name: 'Sitagliptin (Januvia)', label: 'Sitagliptin (Januvia)', class: 'DPP-4 Inhibitors', classZh: 'DPP-4 抑制劑' },
            { name: 'Linagliptin (Trajenta)', label: 'Linagliptin (Trajenta)', class: 'DPP-4 Inhibitors', classZh: 'DPP-4 抑制劑' },
            { name: 'Vildagliptin (Galvus)', label: 'Vildagliptin (Galvus)', class: 'DPP-4 Inhibitors', classZh: 'DPP-4 抑制劑' },
            { name: 'Alogliptin (Nesina)', label: 'Alogliptin (Nesina)', class: 'DPP-4 Inhibitors', classZh: 'DPP-4 抑制劑' },
            { name: 'Saxagliptin (Onglyza)', label: 'Saxagliptin (Onglyza)', class: 'DPP-4 Inhibitors', classZh: 'DPP-4 抑制劑' },
        ]
    },
    {
        category: 'SGLT-2 Inhibitors',
        meds: [
            { name: 'Empagliflozin (Jardiance)', label: 'Empagliflozin (Jardiance)', class: 'SGLT-2 Inhibitors', classZh: 'SGLT-2 抑制劑' },
            { name: 'Dapagliflozin (Forxiga)', label: 'Dapagliflozin (Forxiga)', class: 'SGLT-2 Inhibitors', classZh: 'SGLT-2 抑制劑' },
        ]
    },
    {
        category: 'GLP-1 & Dual GIP/GLP-1 Receptor Agonists',
        meds: [
            { name: 'Semaglutide (Ozempic)', label: 'Semaglutide (Ozempic)', class: 'GLP-1 RA', classZh: 'GLP-1 激動劑' },
            { name: 'Semaglutide Oral (Rybelsus)', label: 'Semaglutide Oral (Rybelsus)', class: 'GLP-1 RA', classZh: 'GLP-1 激動劑' },
            { name: 'Dulaglutide (Trulicity)', label: 'Dulaglutide (Trulicity)', class: 'GLP-1 RA', classZh: 'GLP-1 激動劑' },
            { name: 'Liraglutide (Victoza)', label: 'Liraglutide (Victoza)', class: 'GLP-1 RA', classZh: 'GLP-1 激動劑' },
            { name: 'Tirzepatide (Mounjaro)', label: 'Tirzepatide (Mounjaro)', class: 'GIP/GLP-1 RA', classZh: '雙重腸泌素激動劑' },
        ]
    },
    {
        category: 'Oral Combination Drugs',
        meds: [
            { name: 'Janumet (Metformin + Sitagliptin)', label: 'Janumet (Metformin + Sitagliptin)', class: 'Combinations', classZh: '口服複方' },
            { name: 'Janumet XR (Metformin XR + Sitagliptin)', label: 'Janumet XR (Metformin XR + Sitagliptin)', class: 'Combinations', classZh: '口服複方' },
            { name: 'Galvus Met (Metformin + Vildagliptin)', label: 'Galvus Met (Metformin + Vildagliptin)', class: 'Combinations', classZh: '口服複方' },
            { name: 'Trajenta Duo (Metformin + Linagliptin)', label: 'Trajenta Duo (Metformin + Linagliptin)', class: 'Combinations', classZh: '口服複方' },
            { name: 'Synjardy (Metformin + Empagliflozin)', label: 'Synjardy (Metformin + Empagliflozin)', class: 'Combinations', classZh: '口服複方' },
            { name: 'Xigduo XR (Metformin XR + Dapagliflozin)', label: 'Xigduo XR (Metformin XR + Dapagliflozin)', class: 'Combinations', classZh: '口服複方' },
            { name: 'Glyxambi (Empagliflozin + Linagliptin)', label: 'Glyxambi (Empagliflozin + Linagliptin)', class: 'Combinations', classZh: '口服複方' },
        ]
    },
    {
        category: 'Thiazolidinediones & Alpha-Glucosidase Inhibitors',
        meds: [
            { name: 'Pioglitazone (Actos)', label: 'Pioglitazone (Actos)', class: 'TZDs', classZh: '胰島素增敏劑' },
            { name: 'Acarbose (Glucobay)', label: 'Acarbose (Glucobay)', class: 'Alpha-glucosidase', classZh: '葡萄糖苷酶抑制劑' },
        ]
    },
    {
        category: 'Insulins — Short & Rapid-Acting',
        meds: [
            { name: 'Insulin Neutral Human (Actrapid / Humulin R)', label: 'Insulin Neutral Human (Actrapid / Humulin R)', class: 'Insulins', classZh: '短效胰島素' },
            { name: 'Insulin Aspart (NovoRapid)', label: 'Insulin Aspart (NovoRapid)', class: 'Insulins', classZh: '速效胰島素' },
            { name: 'Insulin Lispro (Humalog)', label: 'Insulin Lispro (Humalog)', class: 'Insulins', classZh: '速效胰島素' },
            { name: 'Insulin Glulisine (Apidra)', label: 'Insulin Glulisine (Apidra)', class: 'Insulins', classZh: '速效胰島素' },
        ]
    },
    {
        category: 'Insulins — Intermediate, Long & Ultra-Long-Acting',
        meds: [
            { name: 'Insulin Isophane Human (Protaphane / Insulatard / Humulin N)', label: 'Insulin Isophane Human (Protaphane / Insulatard / Humulin N)', class: 'Insulins', classZh: '中效胰島素' },
            { name: 'Insulin Glargine (Lantus / Toujeo / Basaglar)', label: 'Insulin Glargine (Lantus / Toujeo / Basaglar)', class: 'Insulins', classZh: '長效基礎胰島素' },
            { name: 'Insulin Degludec (Tresiba)', label: 'Insulin Degludec (Tresiba)', class: 'Insulins', classZh: '超長效基礎胰島素' },
        ]
    },
    {
        category: 'Insulins — Premixed & Co-Formulation',
        meds: [
            { name: 'Mixtard 30 / Humulin 70/30 (Biphasic Isophane)', label: 'Mixtard 30 / Humulin 70/30 (Biphasic Isophane)', class: 'Insulins', classZh: '預混人胰島素' },
            { name: 'NovoMix 30 (Biphasic Insulin Aspart 30)', label: 'NovoMix 30 (Biphasic Insulin Aspart 30)', class: 'Insulins', classZh: '預混速效胰島素' },
            { name: 'Humalog Mix 25 (Biphasic Insulin Lispro 25)', label: 'Humalog Mix 25 (Biphasic Insulin Lispro 25)', class: 'Insulins', classZh: '預混速效胰島素' },
            { name: 'Humalog Mix 50 (Biphasic Insulin Lispro 50)', label: 'Humalog Mix 50 (Biphasic Insulin Lispro 50)', class: 'Insulins', classZh: '預混速效胰島素' },
            { name: 'Ryzodeg 70/30 (Insulin Degludec + Aspart)', label: 'Ryzodeg 70/30 (Insulin Degludec + Aspart)', class: 'Insulins', classZh: '雙相基礎速效胰島素' },
        ]
    },
    {
        category: 'Hypoglycaemia Emergency',
        meds: [
            { name: 'Glucagon (GlucaGen)', label: 'Glucagon (GlucaGen)', class: 'Hypoglycaemia', classZh: '嚴重低血糖急救針' },
        ]
    }
];

export const HK_DIABETES_MEDICATIONS = HK_HA_MEDICATION_GROUPS.flatMap(g => g.meds);

export interface BmiEvaluation {
    bmi: number;
    category: string;
    isElderly: boolean;
    colorClass: string;
    badgeBg: string;
    description: string;
    guidelineNote: string;
}

export const BMI_REFERENCE_SOURCE = '參考香港衞生署華人成人標準（過輕 < 18.5、適中 18.5–22.9、過重 23.0–24.9、肥胖 ≥ 25.0）';
export const BMI_ELDERLY_NOTE = '長者忌過瘦或刻意節食，需兼顧肌肉量';

/**
 * 統一採用香港衞生署華人成人標準評估 BMI：
 * - 過輕 < 18.5、適中 18.5–22.9、過重 23.0–24.9、肥胖 ≥ 25.0
 * - 65 歲或以上長者維持同一分類標準，但採用較溫和、重視維持肌肉量與避免過度節食的建議措辭
 */
export function getBmiEvaluation(bmi: string | number, ageVal?: string | number): BmiEvaluation | null {
    const bmiNum = typeof bmi === 'string' ? parseFloat(bmi) : bmi;
    if (isNaN(bmiNum) || bmiNum <= 0) return null;

    const ageNum = typeof ageVal === 'string' ? parseInt(ageVal, 10) : (typeof ageVal === 'number' ? ageVal : NaN);
    const isElderly = !isNaN(ageNum) && ageNum >= 65;

    if (bmiNum < 18.5) {
        return {
            bmi: bmiNum,
            category: '過輕 (< 18.5)',
            isElderly,
            colorClass: 'text-sky-600',
            badgeBg: 'bg-sky-50 text-sky-700 border border-sky-200',
            description: isElderly
                ? '體重偏輕可能影響抵抗力與肌力，建議均衡攝取蛋白質及足夠熱量，切忌刻意節食。'
                : '體重過輕，建議注意均衡營養與熱量攝取。',
            guidelineNote: BMI_REFERENCE_SOURCE
        };
    } else if (bmiNum <= 22.9) {
        return {
            bmi: bmiNum,
            category: '適中 (18.5–22.9)',
            isElderly,
            colorClass: 'text-emerald-600',
            badgeBg: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
            description: isElderly
                ? '體重屬適中範圍，建議繼續保持均衡飲食與日常活動，維持肌肉量與活力。'
                : '體重屬適中範圍，請繼續保持均衡飲食與規律運動。',
            guidelineNote: BMI_REFERENCE_SOURCE
        };
    } else if (bmiNum <= 24.9) {
        return {
            bmi: bmiNum,
            category: '過重 (23.0–24.9)',
            isElderly,
            colorClass: 'text-amber-600',
            badgeBg: 'bg-amber-50 text-amber-700 border border-amber-200',
            description: isElderly
                ? '體重略高，對長者而言無須過度嚴苛節食，建議以規律散步及均衡飲食維持肌力與活力。'
                : '略高於華人成人適中上限，建議適度控制飲食及增加運動量。',
            guidelineNote: BMI_REFERENCE_SOURCE
        };
    } else {
        return {
            bmi: bmiNum,
            category: '肥胖 (≥ 25.0)',
            isElderly,
            colorClass: 'text-rose-600',
            badgeBg: 'bg-rose-50 text-rose-700 border border-rose-200',
            description: isElderly
                ? '體重偏高或增加關節與代謝負擔，建議與醫生或營養師商討溫和調整方案，避免因急劇減重而流失肌肉。'
                : '肥胖會增加胰島素阻抗，建議逐步調整飲食與運動改善體態。',
            guidelineNote: BMI_REFERENCE_SOURCE
        };
    }
}
