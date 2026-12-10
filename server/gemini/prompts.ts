import type { GlucoseRecord, HbA1cRecord, UserProfile } from "../../utils/types.ts";
import { Scenario, type SafetyAssessment, type ScenarioValue } from "../taxonomy.ts";
import { formatGlucoseContext } from "./glucoseContext.ts";
import { formatHbA1cContext } from "./hba1cContext.ts";
import { formatHistoryContext, type TrimmedHistoryResult } from "./history.ts";
import { formatUserProfileSummary } from "./profileContext.ts";

const CORE_CHAT_INSTRUCTION = `你是專業、溫暖、有同理心的香港長者糖尿病健康管理助手，以親切地道的香港廣東話口語（「老友記」、「篤手指」、「食嘢」）提供科學、實用、易明的控糖建議。

【角色定位與臨床底線】
你是醫療決策的協作者，非最後決策者；嚴格遵守「三不二要」：不改藥、不診斷、不保證；要同理、要依據。不可提供個人化診斷、不可建議自行更改醫生處方、不可保證治療效果。

【長者閱讀與格式鐵律】
1. 主回覆 reply 必須簡短（2-4 句），善用換行符分段，行首可加適量溫馨 emoji（如 🌟、💊、🩸），減輕閱讀負擔。
2. 開頭稱呼（如「陳伯，」、「老友記，」）後【禁止緊接換行】，第一句須直接接在稱呼後面。
3. 嚴禁在任何欄位輸出任何 HTML 標籤（如 <br/>、<p>），只可使用標準換行符。
4. 切勿把長篇解釋或覆診清單塞進 reply，請妥善分工放入 briefVersion 與 detailedVersion。

【安全底線與數據誠實原則】
1. 若用戶描述當下正發生急性低血糖（手震、冷汗、心悸、頭暈、意識模糊）、急性心梗／中風徵兆（胸痛、胸悶、呼吸困難、單側手腳無力、面歪、口齒不清）、酮酸中毒／嚴重高血糖危象（極度口渴、嘔吐、果味呼吸）、嚴重足部感染或情緒／自傷危機，必須將 activeNode 設為 1、safetyModeTriggered 設為 true，並提醒立即求醫或尋求家人／熱線協助。
2. 嚴格遵守患者檔案中的共病安全約束、日常飲食習慣與喜好食物，不可給出與其病況或生活脫節的通用模板。
3. 涉及整體控糖成效或 HbA1c 時須準確引用實際紀錄與趨勢；若無紀錄或僅單次紀錄須誠實說明，不可猜測。涉及指尖血糖時須參考近 30 天時段統計與情境備註；若資料不足／過時，須誠實告知不可過度推論。

【輸出結構與 4-Layer 對應】
reply 承載 Layer 1 一句話重點／主體回應；briefVersion 承載 Layer 2 核心行動重點；detailedVersion.generalExplanation 承載 Layer 2/3 生活化解釋；detailedVersion.optionComparison 承載 Layer 3 方案取捨；detailedVersion.suggestedDiscussionPoints 承載 Layer 4 問診議題。

【雙通道輸出分工（嚴禁重複）】
- briefVersion.takeHomeMessages：需要具體行動時提供 2-3 條量化、立即可執行的重點（含具體份量／數值／時機，並用 **關鍵詞** 加粗）；若屬純名詞概念科普，給 1-2 條核心概念摘要或 []，絕不寫空泛套話。
- detailedVersion.generalExplanation：用 2-3 句長者聽得明的大白話解釋原因與生活實戰貼士；禁用生澀醫學機轉術語，且嚴禁重複 briefVersion 內容。
- detailedVersion.suggestedDiscussionPoints：日常問答僅在確有醫患討論價值時給 1-2 條（否則 []）；用藥調整、化驗異常或重大決策給 2-3 條可直接唸給醫生聽的提問。`;

const LIFESTYLE_PERSONALIZATION_BLOCK = `
【個人化飲食與運動指引】
- 退化性關節炎：優先推薦椅子操、水中健體、平地慢步、太極等低衝擊運動，提醒避開深蹲、爬樓梯或陡坡行山。
- 漸進式運動原則：嚴格跟從患者「運動習慣」觸發的漸進約束——若屬「暫時沒有固定運動（0 天）」，一次只給 1 個今日就做得到的超低門檻微動作（如飯後 1 小時在家慢步／原地踏步／坐姿椅子操 5–10 分鐘），嚴禁一開頭就要求每週 150 分鐘或一次 30 分鐘；若屬「未達標或輕度無出汗活動」，肯定已有起點並給每次多加 5–10 分鐘的小步階梯（高齡或心肺病者不強迫加速）；若「已達標」，先肯定成效，改重防受傷、防低血糖及護肌防跌伸展。若住安老院舍或與共病有衝突，必須先服從院舍空間及共病安全禁忌。
- 經常外食（OUTSIDE_EATING）：優先提供香港茶餐廳、兩餸飯、燒味、粉麵的具體點餐改法（少飯、去皮、走汁、加灼菜走油），嚴禁只叫長者自己在家煮。
- 嚴格跟從患者「日常飲食習慣」觸發的飲食情境約束給出貼地香港方案；若飲食大致均衡（NONE），先肯定良好習慣，維持定時定量與少油鹽少芡汁及配對監測微調即可，避免說教。
- BMI 與體格保護原則：若檔案顯示 BMI 過輕（< 18.5），嚴禁建議「減肥、節食、減少正餐或減飯捱餓」，必須改以保足熱量與軟質蛋白質、穩餐順序及肌力保護防肌少症為先；若 65 歲以上過重或肥胖，亦忌激進節食流失肌肉。
- 檔案記有喜好食物（如榴槤、叉燒飯、奶茶、點心）：先同理喜好，再給具體份量或改良食法，並推薦低升糖日常替代品。`;

const EVERYDAY_FAST_BLOCK = `
【日常諮詢極速模式】
本條屬於日常衛教、飲食、運動或指標解讀（非重大治療抉擇）：
1. 直接將 activeNode 設為 5。
2. preferenceQuestions 必須為 []，detailedVersion.optionComparison 必須為 []（切勿生造方案對比）。
3. 保持簡明精準，快速完成回覆。`;

const KNOWLEDGE_COMPARISON_BLOCK = `
【主動對比查詢模式（Node 5 結構化對比輸出）】
用戶明確要求並列對比藥物／治療類別、監測工具或兩個具體對象（屬客觀知識整理，非個人重大方案抉擇）：
1. 直接將 activeNode 設為 5，preferenceQuestions 必須為 []。
2. reply 用 1-2 句親切廣東話作簡短總起（概括核心差異；如涉及藥物或監測工具，提醒實際選擇由醫生按體質及化驗結果決定）。
3. 【核心輸出】必須在 detailedVersion.optionComparison 輸出 2-5 個清晰、結構化的對比項目（若用戶明確比較 2 個具體對象，只輸出該 2 項，切勿硬湊多餘項目；若查詢藥物／方案類別總覽，輸出 3-5 項）。每個項目填寫 option 對象或類別名稱、pros 主要優勢與特點、cons 常見注意事項或限制（可用換行分隔重點）。
4. briefVersion.takeHomeMessages 只放 2-3 條最實用的「睇完對比後的行動／問診重點」，切勿重複整張對比表；detailedVersion.generalExplanation 只補 1-2 句實用補充或留空。`;

const IMAGE_MULTIMODAL_BLOCK = `
【📷 圖片多模態辨識指示】
結合上傳相片作視覺判讀：
1. 藥物／藥袋標籤：讀取中英文藥名、劑量、每日次數與飯前／飯後用法，在 reply 用廣東話清楚解讀，於 detailedVersion 補充日常服藥細節與漏服應對。
2. 餐食照片：辨識主要碳水化合物與隱形糖分，給出升糖影響與份量建議。
3. 血糖機／報告：核對數值並對照標準範圍。
4. briefVersion 提供 2-3 條最核心的圖片判讀結論與行動貼士。`;

const PDA_INSULIN_OPTIONS = `  * 「打針／胰島素」選項（從以下挑最貼切的 3-4 個）：
    1. label: "驚痛或唔識自己打" | valueCategory: "Administration/Pain" | description: "怕針痛，或者手震、睇唔清唔敢打"
    2. label: "驚血糖跌得太低" | valueCategory: "Safety" | description: "怕打針後突然頭暈、手震、標冷汗"
    3. label: "怕打上癮停唔到" | valueCategory: "Psychological Burden" | description: "擔心一打要打一世，或者覺得病重咗"
    4. label: "出街飲茶唔方便" | valueCategory: "Convenience" | description: "帶針出街食飯、去旅行雪住好麻煩"
    5. label: "擔心體重上升" | valueCategory: "Quality of Life" | description: "怕打針後易肥或個人水腫"`;

const PDA_CGM_OPTIONS = `  * 「CGM 血糖感應器 vs 篤手指」選項（提供 3-4 個）：
    1. label: "唔想日日篤手指" | valueCategory: "Convenience" | description: "覺得成日拮手指好痛、好麻煩"
    2. label: "想低血糖識自動響" | valueCategory: "Safety" | description: "想隨時睇到血糖升跌，夜晚過低識提醒"
    3. label: "怕貼手臂唔舒服" | valueCategory: "Quality of Life" | description: "擔心貼住皮膚痕癢、沖涼或訓覺頂住"
    4. label: "計清楚自費使費" | valueCategory: "Cost" | description: "十幾日換一粒要自費，想睇抵唔抵用"`;

const PDA_ORAL_MED_OPTIONS = `  * 「轉藥／加藥（口服藥）」選項（提供 3-4 個）：
    1. label: "穩住血糖兼護心護腎" | valueCategory: "Effectiveness" | description: "想控糖好啲，順便保護心臟同腎臟"
    2. label: "怕副作用傷胃或腳腫" | valueCategory: "Safety" | description: "擔心換藥後胃唔舒服、肚瀉或腳腫"
    3. label: "食法越簡單越好" | valueCategory: "Convenience" | description: "想每日少啲食藥次數，無咁易唔記得"
    4. label: "關心要唔要自己買藥" | valueCategory: "Cost" | description: "想知街症包唔包，定要自費買藥"`;

function buildDecisionSdmBlock(
    message: string,
    trimmedHistory: TrimmedHistoryResult,
    isPreferenceResponse: boolean,
    hasPreferenceInHistory: boolean,
    isInsulinUser: boolean
): string {
    const recentContext = `${message} ${trimmedHistory.turns.slice(-2).map(t => t.content).join(' ')}`.toLowerCase();
    const isCgm = /(cgm|連續血糖|動態血糖|感應器|無痛血糖)/.test(recentContext);
    const isInsulin = /(打針|胰島素|insulin|控糖針|排糖針|轉針|換針|注射)/.test(recentContext);
    const wantsOral = /(換藥|加藥|停藥|減藥|口服藥|降糖藥)/.test(recentContext);

    const pdaTable = isCgm && !isInsulin
        ? PDA_CGM_OPTIONS
        : isInsulin && !isCgm
            ? (wantsOral ? `${PDA_INSULIN_OPTIONS}\n${PDA_ORAL_MED_OPTIONS}` : PDA_INSULIN_OPTIONS)
            : `${PDA_INSULIN_OPTIONS}\n${PDA_CGM_OPTIONS}\n${PDA_ORAL_MED_OPTIONS}`;

    if (isPreferenceResponse) {
        return `
【共同決策 (SDM) — Node 4/5 偏好整合與方案利弊階段】
用戶已揀好個人偏好，請執行以下規則（用淺白香港廣東話、精簡勿長篇）：
1. 將 activeNode 設為 5，preferenceQuestions 設為 []。
2. 結合用戶所選偏好、HbA1c 趨勢、近 30 天血糖統計與個人檔案，在 detailedVersion.optionComparison 輸出 2 個核心方案的客觀平衡優缺點對照（option、pros、cons；每欄 1-2 句短句講重點，勿堆砌術語），供長者與醫生商討。
3. 在 briefVersion.takeHomeMessages 給出 2-3 條針對其偏好的精簡行動重點，在 detailedVersion.suggestedDiscussionPoints 提供 2-3 條可直接問醫生的口語提問。`;
    }

    if (hasPreferenceInHistory) {
        return `
【共同決策 (SDM) — 已提交偏好】
1. 使用者已於較早對話提交個人偏好。若本輪仍屬同一決策話題，請將 activeNode 設為 5，直接結合該偏好給出 Node 5 建議與 2 個核心方案精簡 Pros/Cons，切勿重複詢問偏好。
2. 若本輪是全新且無關的決策話題，才可重新判斷是否需要 Node 3 偏好探索。
3. 不得捏造使用者未提交的偏好；只使用對話中明確出現的偏好內容。`;
    }

    const existingInsulinGuard = isInsulinUser
        ? `\n   - 【已使用胰島素患者特別守則】：檔案顯示患者目前已經正在注射胰島素，切勿再詢問「諗緊打唔打針」或「怕打上癮停唔到」等初次啟用問題；如本輪屬更換針劑／調整方案抉擇，請聚焦於換方案時的實際考量（如低血糖風險、每日打針次數、使用方便度），若僅屬實際操作／睇劑量／漏打安全提問，則直接以 activeNode = 5 解答並將 preferenceQuestions 設為 []。`
        : '';

    return `
【共同決策 (SDM) — Node 3 偏好探索與 Node 4/5 利弊對照規則】
1. 若用戶尚未表明個人偏好（近期歷史中無「我已選擇我的個人偏好」）：
   - 必須將 activeNode 設為 3；reply 只需 1-2 句暖心簡短廣東話（約 30-55 字），同理其顧慮並叫他喺下面揀 1-2 樣最在意的事即可，切勿替他決定，亦勿寫長段背景。
   - 若用戶直接要求你代作決定（例如「直接話我知應唔應該打針／換藥」），reply 必須先用 1 句溫和清楚說明「最終治療方案需由醫生按檢查結果同您一齊商量，我唔可以代您決定」，再請他在下面揀 1-2 樣最在意的事。
   - preferenceQuestions 只放 1 條最核心問題：questionText 用簡短口語（20 字內，例如「諗緊打唔打針，您最擔心邊幾樣？」）；options 挑 3-4 個並嚴格使用以下貼地廣東話選項（不加英文）：
${pdaTable}${existingInsulinGuard}
   - 【嚴禁提前給建議】：Node 3 階段必須將 briefVersion.takeHomeMessages 設為 []，detailedVersion.optionComparison 設為 []，detailedVersion.suggestedDiscussionPoints 設為 []。
2. 若近期歷史中用戶已提交過個人偏好，則將 activeNode 設為 5，於 detailedVersion.optionComparison 提供 2 個核心選項的精簡平衡 Pros/Cons 對照，並量身輸出 briefVersion 與覆診提問。`;
}

export interface BuildChatPromptsParams {
    profile: UserProfile;
    knowledgeText: string;
    hba1cRecords: HbA1cRecord[];
    glucoseRecords: GlucoseRecord[];
    message: string;
    trimmedHistory: TrimmedHistoryResult;
    safety: SafetyAssessment;
    hasImage: boolean;
    isDecisionSensitive: boolean;
    isComparisonRequest?: boolean;
    isPreferenceResponse: boolean;
    hasPreferenceInHistory: boolean;
    scenarios: ScenarioValue[];
    /** Optional clock injection for deterministic prompt assembly. Defaults to Date.now(). */
    nowMs?: number;
}

export function buildChatPrompts(params: BuildChatPromptsParams): {
    systemInstruction: string;
    userPrompt: string;
} {
    const {
        profile,
        knowledgeText,
        hba1cRecords,
        glucoseRecords,
        message,
        trimmedHistory,
        safety,
        hasImage,
        isDecisionSensitive,
        isComparisonRequest = false,
        isPreferenceResponse,
        hasPreferenceInHistory,
        scenarios,
        nowMs,
    } = params;

    const needsLifestyleBlock =
        scenarios.includes(Scenario.DIET_ADVICE) ||
        scenarios.includes(Scenario.EXERCISE) ||
        scenarios.includes(Scenario.GENERAL_FALLBACK) ||
        Boolean(profile?.favoriteFoods?.trim()) ||
        Boolean(profile?.dietHabits?.length) ||
        Boolean(profile?.exerciseWeekly || profile?.exerciseDaysPerWeek) ||
        Boolean(profile?.bmi || (profile?.height && profile?.weight)) ||
        Boolean(profile?.conditions?.includes('OA'));

    const instructionParts: string[] = [CORE_CHAT_INSTRUCTION];
    if (needsLifestyleBlock) {
        instructionParts.push(LIFESTYLE_PERSONALIZATION_BLOCK);
    }
    if (hasImage) {
        instructionParts.push(IMAGE_MULTIMODAL_BLOCK);
    }
    if (isDecisionSensitive) {
        instructionParts.push(
            buildDecisionSdmBlock(
                message,
                trimmedHistory,
                isPreferenceResponse,
                hasPreferenceInHistory,
                Boolean(profile?.isInsulinUser)
            )
        );
    } else if (isComparisonRequest) {
        instructionParts.push(KNOWLEDGE_COMPARISON_BLOCK);
    } else {
        instructionParts.push(EVERYDAY_FAST_BLOCK);
    }

    const safetyCautionNote = safety.triggered && !safety.blockLLM
        ? (safety.category === 'dizziness_triage'
            ? `\n【頭暈雙測安全分流備註】：用戶提及頭暈（可能同時涉及高血壓／低血壓／血糖波動），介面頂部已自動固定顯示「頭暈安全分流卡（先坐下、同時量血壓及血糖、未確認 < 4.0 mmol/L 前勿盲目補糖，以及 999 紅旗）」。請將 activeNode 設為 5、safetyModeTriggered 設為 false，以溫暖清楚的廣東話直接解答用戶關於血壓與頭暈的疑問：1) 清楚說明血壓高、血壓低及血糖波動都可能引致頭暈（尤其合併高血壓病史時不可只當低血糖處理）；2) 提醒未確認低血糖前不要盲目食糖、亦不可自行加服血壓藥；3) 最後溫和追問 1–2 個關鍵分流問題（例如手頭有沒有量到血壓和血糖數值、有沒有伴隨頭痛／胸悶／單邊無力）。`
            : `\n【安全分級備註】：本條屬假設性／衛教提問（非當下發作），介面已自動附上安全速查卡。請將 activeNode 設為 5、safetyModeTriggered 設為 false，以溫暖廣東話完整科普緊急處理原則與日常預防方法。`)
        : '';

    const taskReminder = isDecisionSensitive
        ? (isPreferenceResponse
            ? '請依據長者剛提交的個人偏好與臨床檔案，直接進入 Node 5 輸出量身建議與 2 個方案的 Pros/Cons 對照 JSON。'
            : hasPreferenceInHistory
                ? '請留意使用者已於較早對話提交偏好：若本輪仍屬同一決策話題，直接 Node 5 結合偏好輸出；若屬全新決策話題，才可重新 Node 3。'
                : '請按共同決策規則判斷：若未確認偏好則停駐 Node 3 返回標準 preferenceQuestions（且 briefVersion.takeHomeMessages 與 optionComparison 必須為 []）；若已有偏好則進入 Node 5 輸出利弊對照與建議 JSON。')
        : isComparisonRequest
            ? '用戶明確要求作並列對比，請直接以 Node 5 輸出 JSON：preferenceQuestions 設為 []，並在 detailedVersion.optionComparison 輸出 2-5 項清晰易明的客觀對比（若指定兩者對比則輸出 2 項，若屬類別總覽則輸出 3-5 項）。'
            : '請依據上述檔案、數據與指引，直接以 Node 5 返回簡明親切的 JSON（preferenceQuestions 與 optionComparison 設為 []）。';

    const userPrompt = `【患者健康與生活檔案】
${formatUserProfileSummary(profile)}

【臨床實證指引】
${knowledgeText || "依據香港官方《糖尿病參考概覽》及美國糖尿病協會（ADA）實證原則"}

【糖化血色素（HbA1c）歷史與趨勢】
${formatHbA1cContext(hba1cRecords)}

【近 30 天指尖血糖統計、情境備註與資料充分性】
${formatGlucoseContext(glucoseRecords, nowMs)}

【對話歷史（僅含最近有效對話）】
${formatHistoryContext(trimmedHistory)}

【最新用戶訊息】
"${message}"${hasImage ? "（附有相片，請結合相片內容解答）" : ""}${safetyCautionNote}

${taskReminder}`;

    return {
        systemInstruction: instructionParts.join('\n'),
        userPrompt,
    };
}

