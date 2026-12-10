/**
 * Static taxonomy routing table used when assembling chat prompts (all 23 KB entries wired).
 */
import type { KnowledgeSourceId } from '../../services/knowledgeBase.ts';
import { Scenario, type ScenarioValue } from './types.ts';

export interface RoutingNode {
    node_id: string;
    leaf_label: string;
    scenario_group: ScenarioValue;
    risk_level: 'Low' | 'Moderate' | 'High';
    safety_trigger_keywords: string[];
    do_not_answer_directly: string[];
    preferred_source_order: KnowledgeSourceId[];
}

export const FULL_ROUTING_CONFIG: { nodes: RoutingNode[] } = {
    nodes: [
        {
            node_id: "DM-PREF-1",
            leaf_label: "重大治療方案抉擇與偏好（打針/CGM/換藥）",
            scenario_group: Scenario.DECISION_SUPPORT_PREFERENCE,
            risk_level: "Moderate",
            safety_trigger_keywords: ["要不要打針", "應唔應該打針", "唔想打針", "驚打針", "打胰島素", "cgm", "連續血糖儀", "篤手指", "換藥", "加藥"],
            do_not_answer_directly: ["不強行替患者做決定", "不擅自更改處方"],
            preferred_source_order: ["INSULIN-HK", "CGM-SMBG-HK", "MONITOR-PRO", "ADA-13", "HK-HB"]
        },
        {
            node_id: "DM-1-3-4",
            leaf_label: "糖化血紅素與血糖數值解讀",
            scenario_group: Scenario.GLUCOSE_INTERPRETATION,
            risk_level: "Low",
            safety_trigger_keywords: ["差咁遠", "跳來跳去", "唔穩定", "朝早高"],
            do_not_answer_directly: ["不作個人化治療判斷", "不直接建議改藥"],
            preferred_source_order: ["HK-HB", "ADA-6", "FLUCTUATE-HK", "ADA-13", "CGM-SMBG-HK", "MONITOR-PRO"]
        },
        {
            node_id: "DM-3-1-1",
            leaf_label: "低血糖與頭暈分流",
            scenario_group: Scenario.HYPOGLYCEMIA,
            risk_level: "High",
            safety_trigger_keywords: ["手震", "出汗", "心悸", "頭暈", "意識不清", "昏", "冒冷汗"],
            do_not_answer_directly: ["個人化急救判斷", "藥量調整", "自行停藥"],
            preferred_source_order: ["ADA-6", "CARDIO-BP-HK", "CGM-SMBG-HK", "HK-HB"]
        },
        {
            node_id: "DM-4-3-1",
            leaf_label: "日常飲食、水果、長者消化與外食管理",
            scenario_group: Scenario.DIET_ADVICE,
            risk_level: "Low",
            safety_trigger_keywords: [],
            do_not_answer_directly: ["不提供個人化餐單", "不提供精準熱量處方"],
            preferred_source_order: ["HA-DIET", "OUTSIDE-HK", "HA-SMART", "CHP-DIET", "EHS-DIET", "HK-HB", "CKD-HK", "GOUT-HK", "ADA-5"]
        },
        {
            node_id: "DM-2-2-4",
            leaf_label: "口服降糖藥、胰島素實操與中西醫用藥安全",
            scenario_group: Scenario.MEDICATION_ADHERENCE,
            risk_level: "Moderate",
            safety_trigger_keywords: ["停藥", "傷身", "好多副作用", "好唔舒服", "胃痛", "漏食藥", "類固醇", "打針", "胰島素", "中藥", "中醫"],
            do_not_answer_directly: ["改藥", "停藥", "換藥", "劑量調整", "判定某副作用一定由某藥造成"],
            preferred_source_order: ["MED-ORAL-HK", "INSULIN-TECH-HK", "INSULIN-HK", "TCM-HK", "CKD-HK", "ADA-13", "HK-HB"]
        },
        {
            node_id: "DM-SICK-1",
            leaf_label: "生病日管理（發燒／感冒／腸胃炎／SADMANS 用藥評估）",
            scenario_group: Scenario.SICK_DAY,
            risk_level: "High",
            safety_trigger_keywords: ["發燒", "感冒", "肚瀉", "腹瀉", "腸胃炎", "食唔落", "胃口差", "生病日", "sick day", "sadmans"],
            do_not_answer_directly: ["不直接開立停藥或復藥處方", "不可建議自行停打基礎胰島素", "不代替急症評估"],
            preferred_source_order: ["SICKDAY-HK", "MED-ORAL-HK", "CKD-HK", "ADA-6", "HK-HB"]
        },
        {
            node_id: "DM-EX-1",
            leaf_label: "長者運動安全與共病禁忌",
            scenario_group: Scenario.EXERCISE,
            risk_level: "Moderate",
            safety_trigger_keywords: ["運動", "散步", "快步", "行山", "太極", "游泳", "關節痛", "糖尿眼", "哮喘", "慢阻肺", "copd"],
            do_not_answer_directly: ["不作個人化復康處方", "不直接調整運動前胰島素劑量"],
            preferred_source_order: ["EXERCISE-HK", "FOOT-HK", "ADA-5", "ADA-6", "ADA-13"]
        },
        {
            node_id: "DM-CV-1",
            leaf_label: "三高綜合管理（血壓／血脂／心腦血管保護）",
            scenario_group: Scenario.CARDIO_BP,
            risk_level: "High",
            safety_trigger_keywords: ["血壓", "高血壓", "低血壓", "膽固醇", "他汀", "statin", "頭暈", "中風", "胸痛", "三高"],
            do_not_answer_directly: ["不自行停用降血壓藥或他汀", "不代替急症評估"],
            preferred_source_order: ["CARDIO-BP-HK", "CKD-HK", "ADA-13", "ADA-6", "HK-HB"]
        },
        {
            node_id: "DM-SYS-1",
            leaf_label: "香港公營醫療篩查與獨居長者支援",
            scenario_group: Scenario.HK_RESOURCES,
            risk_level: "Low",
            safety_trigger_keywords: ["覆診", "門診", "醫管局", "ramp", "康健中心", "dhc", "醫療券", "平安鐘", "獨居", "篩查", "眼底", "驗眼", "驗腳"],
            do_not_answer_directly: ["不代替官方預約或社工評估"],
            preferred_source_order: ["HK-SYSTEM-HK", "FOOT-HK", "HK-HB", "ADA-13"]
        },
        {
            node_id: "DM-5-1-1",
            leaf_label: "日常監測與一般控糖查詢",
            scenario_group: Scenario.GENERAL_FALLBACK,
            risk_level: "Low",
            safety_trigger_keywords: ["麻煩", "日日量", "排斥", "驚"],
            do_not_answer_directly: ["不建議完全停止監測"],
            preferred_source_order: ["MONITOR-PRO", "CGM-SMBG-HK", "HK-HB", "ADA-6"]
        }
    ]
};
