import type { UserProfile } from "../../utils/types.ts";
import { conditionsList } from "../../utils/constants.ts";
import { analyzeComorbidityComplexity, buildComorbidityConflictOverrides } from "./comorbidityGuard.ts";

const CONDITION_LABEL_MAP: Record<string, string> = {
    NONE: '無其他已知長期疾病',
    RD: '氣管／肺病（如哮喘、慢性阻塞性肺病）',
    ...Object.fromEntries(conditionsList.map(c => [c.id, c.label]))
};

const DIET_HABIT_LABEL_MAP: Record<string, string> = {
    OUTSIDE_EATING: '經常在外吃飯',
    REFINED_CARB: '常吃白飯、粉麵或麵包（精製澱粉偏多）',
    SUGARY_DRINK: '常喝奶茶、汽水等甜飲品',
    MIDNIGHT_SNACK: '習慣吃宵夜或睡前小食',
    LOW_VEG: '平時較少吃蔬菜',
    HIGH_FAT_MEAT: '常吃肥肉、燒味或餐肉（高脂高鈉加工肉類偏多）',
    LOW_PROTEIN: '平時較少吃魚、肉、蛋或豆腐（優質蛋白攝取偏低）',
    NONE: '以上都沒有，飲食大致均衡',
};

const DIABETES_TYPE_LABEL_MAP: Record<string, string> = {
    TYPE_1: '一型糖尿病',
    TYPE_2: '二型糖尿病',
    GESTATIONAL: '妊娠糖尿病',
    PRE_DIABETES: '糖尿病前期',
    UNKNOWN: '未確定／不清楚',
    OTHER: '其他類型'
};

const EXERCISE_MINUTES_LABEL_MAP: Record<string, string> = {
    '15': '少於 20 分鐘',
    '30': '約 30 分鐘',
    '45': '約 45 分鐘',
    '60+': '60 分鐘以上'
};

const EXERCISE_INTENSITY_LABEL_MAP: Record<string, string> = {
    LIGHT: '輕度活動（輕鬆無明顯出汗）',
    MODERATE: '中等強度（微出汗、可說話但不能唱歌）',
    VIGOROUS: '高強度（明顯氣喘）'
};

function resolveNumericBmi(profile?: Partial<UserProfile>): number | null {
    if (!profile) return null;
    const direct = parseFloat(String(profile.bmi || '').trim());
    if (!Number.isNaN(direct) && direct >= 8 && direct <= 80) {
        return Math.round(direct * 10) / 10;
    }
    const h = parseFloat(String(profile.height || '').trim());
    const w = parseFloat(String(profile.weight || '').trim());
    if (!Number.isNaN(h) && h > 40 && !Number.isNaN(w) && w > 10) {
        const wKg = profile.weightUnit === 'lb' ? w * 0.45359237 : w;
        const computed = wKg / Math.pow(h / 100, 2);
        if (Number.isFinite(computed) && computed >= 8 && computed <= 80) {
            return Math.round(computed * 10) / 10;
        }
    }
    return null;
}

function getBmiCategoryTag(bmiNum: number): string {
    if (bmiNum < 18.5) return '過輕 (< 18.5)';
    if (bmiNum <= 22.9) return '適中 (18.5–22.9)';
    if (bmiNum <= 24.9) return '過重 (23.0–24.9)';
    return '肥胖 (≥ 25.0)';
}

function buildProfileConstraints(profile?: Partial<UserProfile>): string[] {
    const safeProfile = profile || {};
    const constraints: string[] = [];
    const conditions = safeProfile.conditions || [];
    const dietHabits = safeProfile.dietHabits || [];
    const cx = analyzeComorbidityComplexity(safeProfile);

    // 1. 高血壓／心臟病／中風（HT / HD / ST）
    if (cx.hasHypertension || cx.hasHeartDisease || cx.hasStroke) {
        constraints.push(
            '【三高與心腦血管安全約束（高血壓／心臟病／中風）】：患者有高血壓、心臟病或中風病史。(1) 感頭暈時嚴禁盲目補糖，必先提醒坐下防跌、同時量度血壓與血糖，並牢記中風「談笑用兵」及胸痛即打 999；(2) 飲食須嚴格減鹽低鈉（外食走汁、避老火濃湯／滷水／加工醃製食物）；(3) 血壓藥及他汀切勿自行停服或加倍劑量；(4) 運動須輕至中等、循序漸進，如出現胸悶、氣喘或頭暈應立即停止休息。'
        );
    } else if (safeProfile.isFrail) {
        constraints.push(
            '【運動與防過度治療約束（高齡／體弱風險｜HKGS×HKSEMR）】：「防低血糖、防跌倒與保肌力」優先於嚴格控糖。飲食切忌過度嚴苛戒口以免營養不良，運動須循序漸進、以輕至中等負荷為主（感胸悶氣喘或頭暈即停）；如曾出現偏低血糖或胃口變差，提醒覆診可問醫生是否需簡化或調低藥量（De-intensification）。'
        );
    }

    // 2. 慢性腎病／糖尿腎（DM_KIDNEY）
    if (cx.hasCkd) {
        constraints.push(
            '【飲食與用藥安全約束（慢性腎病／糖尿腎）】：患者有慢性腎病／糖尿腎。飲食必提減鹽控鈉、適量優質蛋白（切勿建議高蛋白餐單）、留意高鉀與高磷風險（嚴禁楊桃、避開老火濃湯及濃肉汁、切勿盲目轉食高磷糙米／五穀／大量堅果，蔬菜宜切細焯水去鉀）；降糖藥（如 Metformin／SGLT2i）須按最新腎功能（eGFR）與醫生商討，嚴禁自行購買 NSAIDs 消炎止痛藥、來歷不明中草藥或成藥偏方。'
        );
    }

    // 3. 痛風（GT）——含腎病／心臟病飲水衝突聯動
    if (cx.hasGout) {
        const waterGuidance = cx.hasRenalGoutWaterConflict
            ? '【注意飲水衝突】：因同時合併腎病／心臟病，飲水量必須嚴格遵照醫生指示控制，切勿自行大量飲水'
            : '平日可適量多飲清水助排尿酸';
        constraints.push(
            `【飲食與用藥安全約束（痛風）】：患者有痛風病史。須同時兼顧控糖與低嘌呤，提醒避開老火濃湯／打邊爐湯底、動物內臟、貝殼類海產、酒精（尤忌啤酒）及高果糖飲品／鮮榨果汁；${waterGuidance}；痛風發作時如獲醫生處方短期類固醇須留意餐後升糖、切勿自行加糖尿藥或亂服傷腎止痛藥。`
        );
    }

    // 4. 周邊神經病變／糖尿腳（DM_NEURO / DM_FOOT）
    if (cx.hasNeuroOrFoot) {
        constraints.push(
            '【足部與運動安全約束（周邊神經病變／糖尿腳）】：患者有手腳麻痺或糖尿腳病史。運動須優先推薦低足部衝擊或坐姿／上肢活動；必須穿合腳寬頭密頭鞋與吸汗透氣襪；嚴禁赤腳行走、嚴禁熱水浸腳或用暖水袋／暖爐直接烘腳、嚴禁自行剪厚繭雞眼；提醒每日檢查雙腳，如見水泡、紅腫發熱或破皮須於 24 小時內求醫。'
        );
    }

    // 5. 糖尿上眼（DM_EYE）
    if (cx.hasDiabeticEye) {
        constraints.push(
            '【運動安全約束（糖尿上眼／視網膜病變）】：患者有糖尿上眼。提供運動建議時必須避免憋氣舉重／重度負重、劇烈跑跳、頭部震動或頭低腳高／倒立動作，並提醒定期作眼底檢查。'
        );
    }

    // 6. 白內障（CT）
    if (conditions.includes('CT')) {
        constraints.push(
            '【日常安全提示（白內障）】：患者有白內障，查看藥袋標籤／血糖機數值及戶外活動時須提醒確保光線充足與防跌倒。'
        );
    }

    // 7. 退化性關節炎（OA）
    if (conditions.includes('OA')) {
        constraints.push(
            '【運動安全約束（退化性關節炎）】：患者患有退化性關節炎。提供任何運動建議時，必須優先推薦低衝擊、保護關節的運動（如平路慢走、水中健體、坐姿椅子操、太極或溫和伸展），並明確提醒避開深蹲、跑跳、頻繁爬樓梯或陡坡行山等增加膝／髖關節負荷的動作。'
        );
    }

    // 8. 哮喘／慢性阻塞性肺病（ASTHMA / COPD / RD）
    if (conditions.includes('RD') || conditions.includes('ASTHMA') || conditions.includes('COPD')) {
        constraints.push(
            '【運動安全約束（哮喘／慢阻肺）】：患者有哮喘、慢性阻塞性肺病或其他呼吸系統疾病。建議運動時須調節呼吸節奏、避開寒冷或空氣質素差時段作劇烈運動，並提醒隨身帶備急救氣管舒張吸入劑。'
        );
    }

    // 9. 抑鬱／焦慮（MH）
    if (conditions.includes('MH')) {
        constraints.push(
            '【溝通與心理支持（抑鬱／焦慮）】：患者有抑鬱或焦慮情況。回覆語氣須特別溫和、同理、不製造血糖數字壓力或責備感，將控糖建議拆成容易達成的小步可行行動，必要時溫和鼓勵向醫生、社工或家人傾訴。'
        );
    }

    // 10. 居住模式與照顧支持（獨居 / 安老院舍 / 與家人同住 × 需要／不需要照顧）
    if (cx.isCareHome) {
        constraints.push(
            '【居住與照護情境約束（居於安老院舍／護老院｜HKGS×HKSEMR）】：患者居於安老院舍／護老院，日常膳食及派藥多由院舍統一安排。(1) 飲食禁止叫長者「自己買餸煮飯」，且依 HKGS×HKSEMR 指引切忌要求過度嚴苛戒口以免營養不良或肌少症，改給在院舍餐膳中可執行的揀食技巧（少汁少湯、酌量吃飯、先菜肉後飯）；(2) 不適時即時通知院舍姑娘／職員並帶備院舍藥單覆診；若近期常低血糖或胃口欠佳，提醒覆診可由醫生評估簡化用藥方案（De-intensification）。'
        );
    }
    if (cx.livesAlone) {
        constraints.push(
            safeProfile.hasCaregiverSupport
                ? '【居住與自理安全約束（獨居但部分時段有照顧者協助）】：患者雖有家人或照顧者協助，但日常屬獨居居住。建議須保持步驟清晰、可單人安全操作；仍須提醒床頭及隨身常備速效糖防低血糖、留意平安鐘／鄰里聯絡，一旦獨處時感明顯不適或發燒脫水應提早通知家人或求醫切勿硬撐。'
                : '【居住與自理安全約束（獨居／無日常照顧者）】：患者屬獨居或日常獨立自理。建議必須保持步驟清晰、可單人安全操作；提醒床頭及隨身常備速效糖防低血糖、留意平安鐘／鄰里聯絡，一旦感明顯不適或發燒脫水應提早求醫切勿獨自硬撐。'
        );
    } else if (!cx.isCareHome && safeProfile.hasNoCaregiverSupport) {
        constraints.push(
            '【自理與操作簡明提示（日常可自理）】：患者雖與家人／其他人同住，但日常生活不需他人照顧。建議仍須保持步驟清晰、長者能自行安全操作。'
        );
    }
    if (safeProfile.hasCaregiverSupport && !cx.isCareHome) {
        constraints.push(
            '【照護協作提示（有家人／照顧者協助）】：患者日常有家人或照顧者協助。除給長者簡明要點外，適時補充家人／外傭在備餐（少鹽少芡、控份量）、協助量度血壓血糖及處理低血糖上的實用協作建議。'
        );
    }

    // 11. 確定性多重共病衝突覆寫（Fail-Safe Default）
    constraints.push(...buildComorbidityConflictOverrides(safeProfile));

    if (dietHabits.includes('OUTSIDE_EATING')) {
        constraints.push(
            '【飲食情境約束（經常在外吃飯）】：患者經常在外吃飯。禁止只叫長者「自己在家煮」，必須給香港茶餐廳、兩餸飯、燒味、粉麵的具體點餐改法（例如少飯／半碗飯、去皮、走汁或汁另上、加灼菜走油、飲品走甜）。'
        );
    }
    const bmiNum = resolveNumericBmi(safeProfile);
    const ageNum = parseInt(String(safeProfile.age || ''), 10) || 0;
    const isElderly = ageNum >= 65;
    const isLowBmi = bmiNum !== null && bmiNum < 18.5;

    if (dietHabits.includes('REFINED_CARB')) {
        constraints.push(
            isLowBmi
                ? '【飲食情境約束（常吃白飯／粉麵／麵包｜配合體重過輕保護）】：患者雖常吃精製澱粉但同時體重過輕（BMI < 18.5），切勿叫他刻意大幅減飯或捱餓降糖；應教他「先吃足蔬菜與魚／肉／蛋／豆腐蛋白質，再吃正常適量飯麵」來平穩餐後升糖並保住熱量。'
                : cx.hasCkd
                    ? '【飲食情境約束（常吃白飯／粉麵／麵包｜合併腎病調整）】：患者常吃白飯、粉麵或麵包，但因合併慢性腎病須限磷，切勿盲目轉食高磷紅米或糙米；必須給易執行的份量與順序技巧（先菜肉後吃飯、半碗至大半碗飯、白粥減量配適量瘦肉與焯水蔬菜）。'
                    : '【飲食情境約束（常吃白飯／粉麵／麵包）】：患者常吃白飯、粉麵或麵包。必須給易執行的份量與順序技巧（先菜肉後吃飯、半碗至大半碗飯、白米溝紅米／糙米、白粥減量配瘦肉蔬菜）。'
        );
    }
    if (dietHabits.includes('SUGARY_DRINK')) {
        constraints.push(
            '【飲食情境約束（常喝奶茶／汽水等甜飲品）】：患者常喝奶茶、汽水等甜飲品。必須給實際無糖／少甜替代方案（如走甜、轉熱茶或無糖檸檬水），並提醒提防三合一飲品、盒裝飲品與果汁陷阱。'
        );
    }
    if (dietHabits.includes('MIDNIGHT_SNACK')) {
        constraints.push(
            '【飲食情境約束（習慣吃宵夜或睡前小食）】：患者習慣吃宵夜或睡前小食。須提醒減少高糖高澱粉宵夜以免朝早空腹偏高；如為防夜間低血糖或肚餓需加餐，改給低負擔小食（如無糖豆漿、少量全麥餅）配睡前測糖。'
        );
    }
    if (dietHabits.includes('LOW_VEG')) {
        const renalVegNote = cx.hasCkd
            ? '；因合併慢性腎病，須同步提醒留意高鉀蔬菜切細焯水再煮。'
            : '（如有腎病須同步提醒留意高鉀蔬菜焯水）。';
        constraints.push(
            `【飲食情境約束（平時較少吃蔬菜）】：患者平時較少吃蔬菜。主動建議每餐先吃蔬菜延緩升糖，並給簡單加菜方法（外食加灼菜走油、在家選煮軟瓜菜／切碎葉菜）${renalVegNote}`
        );
    }
    if (dietHabits.includes('HIGH_FAT_MEAT')) {
        constraints.push(
            '【飲食情境約束（常吃肥肉／燒味／餐肉）】：患者常吃肥肉、燒味或餐肉。須提醒肥肉、燒味肥位與餐肉高飽和脂肪及高鈉（傷血管、升血壓膽固醇，亦影響血糖）；並給香港替換方案（改選瘦叉燒／去皮白切雞、鮮牛瘦肉通粉取代餐蛋麵、多選蒸魚豆腐）。'
        );
    }
    if (dietHabits.includes('LOW_PROTEIN')) {
        constraints.push(
            cx.hasCkd
                ? '【飲食情境約束（平時較少吃魚／肉／蛋／豆腐｜合併慢性腎病調整）】：患者平時較少吃魚、肉、蛋或豆腐，且同時合併慢性腎病。切忌只吃粥粉菜而完全缺蛋白，但因有腎病，必須提醒須按最新腎功能及醫生／營養師指示適量攝取易咬軟質蛋白（如少量蒸魚、蒸水蛋、嫩豆腐），不可自行大幅加量。'
                : '【飲食情境約束（平時較少吃魚／肉／蛋／豆腐）】：患者平時較少吃魚、肉、蛋或豆腐。須提醒長者切忌只吃粥粉菜而缺蛋白質（防肌少症與餐後升糖更快），並推薦易咬軟質蛋白（蒸魚、蒸水蛋、嫩豆腐）。'
        );
    }
    if (dietHabits.includes('NONE') && dietHabits.length === 1) {
        constraints.push(
            '【飲食情境約束（以上都沒有，飲食大致均衡）】：患者已標示日常飲食大致均衡、無上述不良飲食習慣。回覆時須肯定長者飲食習慣良好，以維持定時定量、家常少油鹽少芡汁及配對監測微調為主，避免說教口吻。'
        );
    }

    // 12. 漸進式運動約束（0 運動／未達標／輕度活動／已達標 × 共病與院舍環境對齊）
    const exDays = safeProfile.exerciseDaysPerWeek || '';
    const exMins = safeProfile.exerciseMinutesPerSession || '';
    const exIntensity = safeProfile.exerciseIntensity;
    const exTier: 'NONE' | 'UNDER_150' | 'MET_150' | 'UNSPECIFIED' = (() => {
        if (exDays === '0' || safeProfile.exerciseWeekly === 'NONE') return 'NONE';
        if (safeProfile.exerciseWeekly === 'UNDER_150' || exIntensity === 'LIGHT') return 'UNDER_150';
        if (safeProfile.exerciseWeekly === 'MET_150') return 'MET_150';
        if (exDays === '1-2') return 'UNDER_150';
        if (exDays === '3-4' || exDays === '5+') {
            if (exMins === '15') return 'UNDER_150';
            if (exDays === '3-4' && exMins === '30') return 'UNDER_150';
            if (exMins === '45' || exMins === '60+' || (exDays === '5+' && exMins === '30')) return 'MET_150';
        }
        return 'UNSPECIFIED';
    })();

    const hasCardioOrRespiratoryOrFrail = Boolean(
        cx.hasHeartDisease ||
        cx.hasStroke ||
        cx.hasHypertension ||
        safeProfile.isFrail ||
        conditions.includes('RD') ||
        conditions.includes('ASTHMA') ||
        conditions.includes('COPD')
    );

    if (exTier === 'NONE') {
        const chairOrGentleFocus =
            cx.isCareHome ||
            safeProfile.isFrail ||
            conditions.includes('OA') ||
            cx.hasNeuroOrFoot ||
            cx.hasHeartDisease ||
            cx.hasStroke;
        constraints.push(
            chairOrGentleFocus
                ? '【運動漸進約束（完全無固定運動 × 零起步保護）】：患者現時沒有固定運動習慣（每週 0 天），且有高齡／共病／院舍等安全考量。嚴禁一開頭就要求「每週 150 分鐘」或「一次做 30 分鐘」，亦勿開立整週課表！必須先肯定任何小起步都有效，一次只建議 1 個今日做得到的微習慣：例如「晚飯後 1 小時安坐穩固椅子做坐姿抬腿／伸展 5–10 分鐘」或「扶穩家具／走廊慢步 5 分鐘」，先以每週 2–3 天為目標，舒服無氣喘先慢慢加。'
                : '【運動漸進約束（完全無固定運動 × 零起步階梯）】：患者現時沒有固定運動習慣（每週 0 天）。嚴禁一開頭就要求「每週 150 分鐘」或「一次做 30 分鐘」，亦勿列出複雜週計劃！必須先鼓勵起步，一次只推薦 1 個今日就做到的小動作：例如「飯後 1 小時在屋企（或樓下平路）慢行／原地踏步 5–10 分鐘」，或「看電視時做坐姿椅子操 5 分鐘」，先建立每週 2–3 天規律，適應後才每週加 5 分鐘。'
        );
    } else if (exTier === 'UNDER_150') {
        if (exIntensity === 'LIGHT') {
            constraints.push(
                hasCardioOrRespiratoryOrFrail
                    ? '【運動漸進約束（運動量未達標／目前屬輕度無出汗活動 × 安全為先）】：患者已有活動習慣（屬於輕度輕鬆活動），必須先大力肯定「有郁動已經比久坐好很多」。因患者兼有心肺血壓或高齡體弱考量，切勿強迫加快或出大汗，建議維持輕鬆舒適節奏，把重點放在每天固定時段（如飯後散步或伸展多加 5 分鐘），感胸悶氣喘或頭暈即停。'
                    : '【運動漸進約束（運動量未達標／目前屬輕度無出汗活動）】：患者已有固定活動習慣（屬於輕鬆無明顯出汗），須先肯定「有動總比久坐好」，再溫和解釋若想進一步幫肌肉吸收血糖，可試在現有散步或活動中抽出 5–10 分鐘微微加快少少節奏，達「微微暖身、微出汗、能傾偈但唱唔到歌」即可，切勿一步到位強求劇烈運動。'
            );
        } else {
            constraints.push(
                '【運動漸進約束（運動量未達標 ＜150 分鐘／週）】：患者已有一定運動基礎但每週總量未足 150 分鐘。回覆時先肯定其已有良好起步、保留他原本常做的活動，再給小步升級階梯（例如每次多加 5–10 分鐘，或每週多加 1 天飯後慢行），並可順帶推薦 1 個安全家居防跌小練習（如扶穩椅背踮腳尖、坐站起身或輕握小水樽），勿用責備語氣。'
            );
        }
    } else if (exTier === 'MET_150') {
        constraints.push(
            '【運動維持約束（運動量已達標 ≥150 分鐘／週）】：患者每週運動量已達健康建議水平。回覆時須先肯定成績、避免再用「要多做運動」的說教語氣；改為提醒預防關節勞損、運動前後留意血糖防低血糖（如有用藥／胰島素），並適量配搭溫和肌力及平衡伸展以防肌少症與跌倒。'
        );
    }

    if (cx.isCareHome) {
        constraints.push(
            '【院舍運動環境約束（居於安老院舍／護老院）】：患者居於院舍，戶外及器械條件有限。談及運動時須以院舍內可安全執行的活動為主（如飯後沿院舍走廊慢步 5–10 分鐘、坐姿椅子操／抬腿、參與院舍早操或物理治療師指導的伸展），切勿建議自行外出遠足或去健身室。'
        );
    }

    const activityTextForConflict = [
        ...(safeProfile.exerciseTypes || []),
        safeProfile.exerciseTypesOther || '',
    ].join(' ');
    if (exTier !== 'NONE' && activityTextForConflict.trim()) {
        const conflictNotes: string[] = [];
        if (conditions.includes('OA') && /HIKE|行山|遠足|慢跑|跑|深蹲|RESISTANCE|爬樓梯/i.test(activityTextForConflict)) {
            conflictNotes.push('退化性關節炎不宜陡坡行山、跑步或深蹲');
        }
        if (cx.hasNeuroOrFoot && /HIKE|行山|遠足|慢跑|跑|赤腳/i.test(activityTextForConflict)) {
            conflictNotes.push('糖尿腳／神經病變不宜長途行山或高足部衝擊跑步');
        }
        if (cx.hasDiabeticEye && /RESISTANCE|舉重|重訓|深蹲|VIGOROUS|劇烈/i.test(activityTextForConflict)) {
            conflictNotes.push('糖尿上眼不宜憋氣舉重或高強度負重');
        }
        if ((cx.hasHeartDisease || cx.hasStroke) && /HIKE|行山|慢跑|跑|VIGOROUS|劇烈/i.test(activityTextForConflict)) {
            conflictNotes.push('心臟病／中風病史不宜劇烈跑跳或陡坡行山');
        }
        if (conflictNotes.length > 0) {
            constraints.push(
                `【運動項目與共病衝突提醒】：患者檔案記有平時活動「${activityTextForConflict.trim()}」，但同時存在「${conflictNotes.join('；')}」風險。談及運動時須主動溫和提醒把高負荷或高衝擊動作改為平路慢走、水中健體或坐姿椅子操，避免盲目維持高風險項目。`
            );
        }
    }

    // 13. BMI 體格與營養保護約束（特別針對體重過輕長者防肌少症與誤導減食）
    if (isLowBmi && bmiNum !== null) {
        constraints.push(
            cx.hasCkd
                ? `【體格與營養保護約束（BMI ${bmiNum.toFixed(1)} 過輕｜合併慢性腎病）】：患者屬體重過輕，嚴禁建議節食、減肥或靠少吃捱餓來控糖，以免加重肌少症與虛弱；須靠「穩定三餐份量＋進食順序」穩糖。同時因合併慢性腎病，蛋白質仍須按最新腎功能與醫護指示適量分配，切勿自行大增高蛋白；運動以輕度或坐姿肌力維持為主，並提醒覆診評估消瘦原因及是否需簡化／調輕降糖藥（De-intensification）。`
                : `【體格與營養保護約束（BMI ${bmiNum.toFixed(1)} 過輕${isElderly ? '｜長者防肌少症' : ''}）】：患者屬體重過輕！嚴禁建議「減肥、節食、減少正餐食量或只吃清淡少肉」；控糖應改以「確保足夠熱量與優質軟質蛋白質（蒸魚、蒸水蛋、嫩豆腐）、先菜肉後吃飯穩住餐後血糖、必要時少量多餐或低糖高蛋白加餐」為主。運動切忌高耗能帶氧減磅，改推溫和抗阻或坐姿肌力練習保肌肉，並建議覆診時告知醫生體重偏輕（排查是否藥物過強或營養吸收問題，評估是否可簡化／減低藥量）。`
        );
    } else if (bmiNum !== null && bmiNum >= 25.0) {
        constraints.push(
            isElderly || safeProfile.isFrail
                ? `【體格與體重安全約束（BMI ${bmiNum.toFixed(1)} 肥胖｜長者溫和減脂保肌）】：患者屬肥胖水平但因高齡／體弱忌激進節食導致肌肉流失或低血糖；調整方向應聚焦「減隱形油糖（走汁、去皮、戒甜飲宵夜）＋保夠優質蛋白＋關節友善安全活動」，並可與醫生／營養師商討溫和目標。`
                : `【體格與體重管理約束（BMI ${bmiNum.toFixed(1)} 肥胖）】：患者屬肥胖水平，易加劇胰島素阻抗。建議在維持足夠蛋白質下減少精製糖、高脂油膩及過量主食，搭配規律帶氧與肌力活動逐步改善體態。`
        );
    } else if (bmiNum !== null && bmiNum >= 23.0) {
        constraints.push(
            isElderly || safeProfile.isFrail
                ? `【體格與體重安全約束（BMI ${bmiNum.toFixed(1)} 過重｜長者防流失肌肉）】：長者體重略高，切勿要求嚴苛節食或快速減肥以免流失肌肉與增跌倒風險；建議以走甜、少油鹽芡汁及規律散步溫和維持活力即可。`
                : `【體格與體重管理提示（BMI ${bmiNum.toFixed(1)} 過重）】：體重略高於華人適中上限，建議從減甜飲、少油膩及保持規律活動逐步微調。`
        );
    }

    const medNamesLower = [
        safeProfile.medications || '',
        ...((safeProfile.medicationDetails || []).map(m => m?.name || '')),
    ].join(' ').toLowerCase();
    if (/(?:gliclazide|diamicron|glipizide|minidiab|glimepiride|amaryl|glibenclamide|達美康|格列|磺脲|磺胺尿素)/.test(medNamesLower)) {
        constraints.push(
            '【高危低血糖口服藥約束（磺酰脲類如 Gliclazide）】：患者檔案記有磺酰脲類促胰島素分泌藥物，屬長者較易引致低血糖的藥類。涉及飲食份量減少、延遲開飯、運動或頭暈時，務必提醒按餐服藥不可空腹硬等、隨身備糖防低血糖，且高齡體弱者可於覆診詢問醫生是否有更低低血糖風險的調整空間。'
        );
    }
    if (/(?:empagliflozin|jardiance|dapagliflozin|forxiga|synjardy|xigduo|glyxambi|sglt2|排糖藥)/.test(medNamesLower)) {
        constraints.push(
            '【排糖藥安全約束（SGLT2 抑制劑）】：患者檔案記有 SGLT2 抑制劑，須提醒日常適量飲水（合併腎病／心衰須遵醫囑限水）及注意下體清潔防尿道或念珠菌感染；遇發燒、嘔吐腹瀉或食慾極差等生病日，必須主動提醒聯絡醫生或藥劑師評估暫停該藥（SADMANS 原則），預防脫水及正常血糖酮酸中毒。'
        );
    }

    const hasMedTimingOrDosage = (safeProfile.medicationDetails || []).some(
        (m) => Boolean(m?.dosage?.trim() || m?.usage?.trim())
    );
    if (hasMedTimingOrDosage) {
        constraints.push(
            '【用藥劑量與服藥時機解讀指引】：患者已在檔案中記錄具體藥物劑量或服用頻率／時機（如餐前、餐後、隨餐、睡前）。解讀血糖變化、低血糖風險或腸胃不適時，請主動結合其已登記的藥名、劑量與服藥時機作針對性說明（例如 Gliclazide 等磺脲類須留意餐前服藥與延遲進食引起的低血糖風險；Metformin 餐後或隨餐服用有助減少胃部不適；晚上／睡前注射基礎胰島素與翌日空腹血糖的關聯）。切勿指示患者自行加減藥量，任何劑量調整均須提醒於覆診時與醫生商討。'
        );
    }

    const hasRecordedMeds = Boolean(
        (safeProfile.medicationDetails || []).some((m) => Boolean(m?.name?.trim())) ||
        safeProfile.medications?.trim()
    );
    const insulinUncertain = !safeProfile.isInsulinUser && safeProfile.insulinStatus === 'unknown';
    const oralMedsUncertain = safeProfile.usesDiabetesMeds === 'unknown';
    const oralMedsMissingNames = safeProfile.usesDiabetesMeds === 'yes' && !hasRecordedMeds;

    if (insulinUncertain || oralMedsUncertain || oralMedsMissingNames) {
        const medNotes: string[] = [];
        if (insulinUncertain) medNotes.push('不清楚自己是否使用胰島素');
        if (oralMedsUncertain) medNotes.push('不清楚自己是否有服用口服糖尿藥');
        if (oralMedsMissingNames) medNotes.push('表示有服用口服糖尿藥但尚未記錄具體藥名');
        constraints.push(
            `【用藥背景核實提醒（${medNotes.join('、')}）】：患者目前${medNotes.join('且')}。當話題涉及低血糖風險、生病日用藥安全或藥物副作用時，切勿直接假設其沒有用藥或沒有打針，應溫和提醒覆診或請家人／藥劑師協助核對藥袋與注射筆包裝以確保安全。`
        );
    }

    const hasSpecificComplications = (safeProfile.conditions || []).some((c) => c.startsWith('DM_') && c !== 'DM');
    if (
        safeProfile.diabetesComplicationsStatus === 'unknown' ||
        (safeProfile.diabetesComplicationsStatus === 'yes' && !hasSpecificComplications)
    ) {
        constraints.push(
            safeProfile.diabetesComplicationsStatus === 'unknown'
                ? '【併發症篩查提示（不清楚是否有併發症）】：患者標示「不清楚」是否有糖尿病併發症。如談及日常護足、護眼、腎功能或覆診準備，可溫和提醒於覆診或普通科門診 RAMP-DM 查詢年度眼底、驗尿蛋白及足部檢查結果。'
                : '【併發症留意提示（表示有併發症但未細選項目）】：患者表示有糖尿病相關併發症但未具體勾選部位。建議適時提醒保護眼、腎、神經及雙腳，並於覆診時向醫護確認最新併發症跟進重點。'
        );
    }

    return constraints;
}


export function formatUserProfileSummary(profileInput?: Partial<UserProfile>): string {
    const profile = (profileInput || {}) as UserProfile;
    const riskFlags: string[] = [];
    if (profile.isInsulinUser) riskFlags.push("正在使用胰島素 (高風險)");
    else if (profile.insulinStatus === 'unknown') riskFlags.push("不清楚是否使用胰島素（須核實藥袋）");
    if (profile.usesDiabetesMeds === 'yes') riskFlags.push("有服用口服糖尿藥");
    else if (profile.usesDiabetesMeds === 'no') riskFlags.push("沒有服用口服糖尿藥");
    else if (profile.usesDiabetesMeds === 'unknown') riskFlags.push("不清楚是否有服用口服糖尿藥");
    if (profile.diabetesComplicationsStatus === 'unknown') riskFlags.push("不清楚是否有糖尿病併發症");
    else if (profile.diabetesComplicationsStatus === 'no') riskFlags.push("已確認無已知糖尿病併發症");
    if (profile.hasHypoHistory) riskFlags.push("有低血糖病史");
    if (profile.isFrail) riskFlags.push("高齡/體弱個體 (需放寬目標)");
    if (profile.hasHypoUnawareness) riskFlags.push("無感低血糖 (極高風險)");
    if (profile.livingSituation?.trim()) riskFlags.push(`居住情況：${profile.livingSituation.trim()}`);
    if (profile.hasNoCaregiverSupport) riskFlags.push("日常生活可自理（不需要他人日常照顧；建議步驟保持清晰易操作）");
    if (profile.hasCaregiverSupport) riskFlags.push("日常生活需要家人或照顧者協助");
    const readableConditions = (profile.conditions || []).map(condId => {
        if (condId === 'OT') {
            const customName = (profile.otherConditions || profile.conditionDetails?.OT?.specificName || '').trim();
            const years = profile.conditionDetails?.OT?.years;
            const base = customName ? `其他（${customName}）` : '其他長期疾病';
            return years ? `${base}（${years}年）` : base;
        }
        if (condId === 'DM_OTHER') {
            const customName = (profile.conditionDetails?.DM_OTHER?.specificName || '').trim();
            return customName ? `其他糖尿病相關併發症（${customName}）` : '其他糖尿病相關併發症';
        }
        const label = CONDITION_LABEL_MAP[condId] || condId;
        const years = condId === 'HT'
            ? (profile.hypertensionYears || profile.conditionDetails?.HT?.years)
            : (condId === 'DM' ? (profile.yearsWithDiabetes || profile.conditionDetails?.DM?.years) : profile.conditionDetails?.[condId]?.years);
        const detailNote = (profile.conditionDetails?.[condId]?.specificName || '').trim();
        const meta = [years ? `${years}年` : '', detailNote ? `補充：${detailNote}` : ''].filter(Boolean);
        return meta.length > 0 ? `${label}（${meta.join('；')}）` : label;
    });
    if (readableConditions.length > 0) {
        riskFlags.push(`已知合併症/慢性病：${readableConditions.join('、')}`);
    } else if (profile.diabetesComplicationsStatus === 'yes') {
        riskFlags.push('表示有糖尿病相關併發症（尚未具體勾選項目）');
    }

    const clinicLabels: Record<string, string> = {
        'GOPC': '醫管局家庭醫學門診/普通科門診',
        'SOPC': '醫管局專科門診',
        'DHC': '地區康健中心 / 康健站',
        'PRIVATE': '私家診所 / 家庭醫生',
        'OTHER': '其他醫療機構',
        'NONE': '暫無定期覆診習慣'
    };
    const userClinics = profile.clinicTypes && profile.clinicTypes.length > 0
        ? profile.clinicTypes.map(c => clinicLabels[c] || c).join('、')
        : (profile.clinicType ? (clinicLabels[profile.clinicType] || profile.clinicType) : '未填寫');

    const exerciseTypesList = (profile.exerciseTypes || []).map(t => {
        if (t === 'WALK') return '散步/快步行';
        if (t === 'RESISTANCE') return '肌力/抗阻訓練(深蹲/彈力帶/舉輕物)';
        if (t === 'TAICHI') return '太極/拉筋/椅子操(低衝擊平衡)';
        if (t === 'SWIM') return '游泳/水中健體/健身單車(無負重有氧)';
        if (t === 'CYCLE') return '健身單車/慢跑';
        if (t === 'STRETCH') return '晨運拉筋/椅子操/提踵踮腳';
        if (t === 'HIKE') return '行山/慢跑(較高衝擊活動)';
        if (t === 'OTHER') return profile.exerciseTypesOther?.trim() || '其他運動';
        return t;
    }).filter(Boolean);
    if (exerciseTypesList.length === 0 && profile.exerciseTypesOther?.trim()) {
        exerciseTypesList.push(profile.exerciseTypesOther.trim());
    }

    const durationText = profile.exerciseMinutesPerSession
        ? (EXERCISE_MINUTES_LABEL_MAP[profile.exerciseMinutesPerSession] || `${profile.exerciseMinutesPerSession}分鐘`)
        : '';
    const freqDetail = profile.exerciseDaysPerWeek
        ? `，約每週${profile.exerciseDaysPerWeek === '5+' ? '5天或以上' : `${profile.exerciseDaysPerWeek}天`}${durationText ? `，每次${durationText}` : ''}`
        : '';

    const exerciseSummary = [
        profile.exerciseWeekly === 'MET_150'
            ? `每週運動達標 (≥150分鐘/週${freqDetail})`
            : profile.exerciseWeekly === 'UNDER_150'
            ? `每週運動不足 (<150分鐘/週${freqDetail})`
            : profile.exerciseWeekly === 'NONE'
            ? '暫時沒有固定運動習慣'
            : '未特別註明',
        profile.exerciseIntensity ? `運動強度：${EXERCISE_INTENSITY_LABEL_MAP[profile.exerciseIntensity] || profile.exerciseIntensity}` : '',
        exerciseTypesList.length > 0 ? `平時常做運動項目：${exerciseTypesList.join('、')}` : ''
    ].filter(Boolean).join('；');

    const dietParts: string[] = [];
    const activeDietHabits = (profile.dietHabits || []).filter(id => id !== 'HOME_COOK');
    if (activeDietHabits.length > 0) {
        const readableDietHabits = activeDietHabits.map(id => DIET_HABIT_LABEL_MAP[id] || id);
        dietParts.push(`日常飲食習慣：${readableDietHabits.join('、')}${profile.dietHabitsOther ? ` (其他備註: ${profile.dietHabitsOther})` : ''}`);
    }
    if (profile.favoriteFoods && profile.favoriteFoods.trim()) {
        dietParts.push(`【⭐ 患者平時最喜愛的食物 / 偏好】：${profile.favoriteFoods.trim()}`);
    }
    const dietSummary = dietParts.length > 0 ? dietParts.join('；\n  ') : '常規飲食（未特別填寫偏好食物）';

    const resolvedBmi = resolveNumericBmi(profile);
    const physicalMetrics = [
        profile.height ? `身高: ${profile.height} cm` : '',
        profile.weight ? `體重: ${profile.weight} ${profile.weightUnit || 'kg'}` : '',
        resolvedBmi !== null ? `BMI: ${resolvedBmi.toFixed(1)}（香港華人標準：${getBmiCategoryTag(resolvedBmi)}）` : ''
    ].filter(Boolean).join('，');

    const profileConstraints = buildProfileConstraints(profile);
    const constraintsBlock = profileConstraints.length > 0
        ? `\n- 【❗個人檔案觸發之臨床與生活約束（回覆飲食、運動與用藥時必須嚴格遵守）】:\n  ${profileConstraints.join('\n  ')}`
        : '';

    const readableDiabetesType = profile.diabetesType
        ? (DIABETES_TYPE_LABEL_MAP[profile.diabetesType] || profile.diabetesType)
        : '二型糖尿病';

    const detailedMeds = (Array.isArray(profile.medicationDetails) ? profile.medicationDetails : [])
        .filter((m) => m && typeof m.name === 'string' && m.name.trim())
        .map((m) => {
            const name = m.name.trim();
            const extras = [
                m.dosage?.trim() ? `劑量 ${m.dosage.trim()}` : '',
                m.usage?.trim() ? `用法 ${m.usage.trim()}` : '',
            ].filter(Boolean);
            return extras.length > 0 ? `${name}（${extras.join('；')}）` : name;
        });
    const medicationSummary = detailedMeds.length > 0
        ? detailedMeds.join('、')
        : (profile.medications?.trim() || '無特別藥物記錄');

    const insulinSummary = profile.isInsulinUser
        ? '使用胰島素'
        : profile.insulinStatus === 'unknown'
            ? '不清楚是否使用胰島素'
            : profile.insulinStatus === 'no'
                ? '沒有使用胰島素'
                : '未特別註明是否使用胰島素';
    const oralMedsSummary = profile.usesDiabetesMeds === 'yes'
        ? '有服用口服糖尿藥'
        : profile.usesDiabetesMeds === 'no'
            ? '沒有服用口服糖尿藥'
            : profile.usesDiabetesMeds === 'unknown'
                ? '不清楚是否服用口服糖尿藥'
                : '';

    return `- 患者稱呼/姓名: 「${profile.name || '用戶'}」（【極重要】：你在對話、回覆、建議中稱呼或提及病人時，必須且只能使用這個稱呼，例如「${profile.name || '用戶'}」，絕對不要使用其他虛構名字）
- 基本資料: 年齡 ${profile.age || '未填寫'} 歲，性別 ${profile.gender || '未填寫'}，糖尿病病齡 ${profile.yearsWithDiabetes || '未填寫'} 年
- 體格與檢驗指標: ${physicalMetrics || '未特別記錄'}
- 糖尿病類型與用藥背景: 診斷 ${readableDiabetesType}${profile.otherDiabetesType ? ` (${profile.otherDiabetesType})` : ''}；胰島素：${insulinSummary}${oralMedsSummary ? `；口服藥：${oralMedsSummary}` : ''}；已記錄藥物: ${medicationSummary}
- 臨床風險標誌與共病: ${riskFlags.length > 0 ? riskFlags.join('；') : '無特殊風險標誌'}
- 定期覆診醫療機構: ${userClinics}
- 運動習慣: ${exerciseSummary}
- 飲食習慣與喜愛食物:
  ${dietSummary}
- 識字與溝通偏好: ${profile.literacyLevel || '一般'} (如為低識字，請使用更簡短、生活化、口語化且親切的語言)${constraintsBlock}`;
}

