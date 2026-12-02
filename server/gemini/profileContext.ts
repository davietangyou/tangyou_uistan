import type { UserProfile } from "../../utils/types.ts";
import { conditionsList } from "../../utils/constants.ts";

const CONDITION_LABEL_MAP: Record<string, string> = {
    NONE: '無其他已知長期疾病',
    RD: '氣管／肺病（如哮喘、慢性阻塞性肺病）',
    ...Object.fromEntries(conditionsList.map(c => [c.id, c.label]))
};

const DIET_HABIT_LABEL_MAP: Record<string, string> = {
    OUTSIDE_EATING: '經常在外吃飯（外食為主）',
    REFINED_CARB: '常吃白飯、粉麵或麵包（精製澱粉偏多）',
    SUGARY_DRINK: '常喝奶茶、汽水等甜飲品',
    MIDNIGHT_SNACK: '習慣吃宵夜或睡前小食',
    HOME_COOK: '多數在家煮（僅表示在家烹調為主，不代表三餐必然定時定量或份量均衡）'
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

function buildProfileConstraints(profile?: Partial<UserProfile>): string[] {
    const safeProfile = profile || {};
    const constraints: string[] = [];
    const conditions = safeProfile.conditions || [];
    const dietHabits = safeProfile.dietHabits || [];

    if (conditions.includes('OA')) {
        constraints.push(
            '【運動安全約束（退化性關節炎）】：患者患有退化性關節炎。提供任何運動建議時，必須優先推薦低衝擊、保護關節的運動（如平地慢步、水中健體、坐姿椅子操、太極或溫和伸展），並明確提醒避開深蹲、跑跳、頻繁爬樓梯或陡坡行山等增加膝／髖關節負荷的動作。'
        );
    }
    if (conditions.includes('HD') || conditions.includes('ST') || safeProfile.isFrail) {
        constraints.push(
            '【運動安全約束（心腦血管／體弱風險）】：患者有心臟病、中風病史或屬高齡體弱情況。建議運動須循序漸進、以輕至中等負荷為主，並提醒若出現胸悶、氣喘或頭暈應立即停止休息。'
        );
    }
    if (conditions.includes('RD') || conditions.includes('ASTHMA') || conditions.includes('COPD')) {
        constraints.push(
            '【運動安全約束（呼吸系統疾病）】：患者有哮喘、慢性阻塞性肺病或其他呼吸系統疾病，建議運動時須注意調節呼吸節奏、避免過於劇烈或引發喘促的活動。'
        );
    }
    if (conditions.includes('CT')) {
        constraints.push(
            '【日常安全提示（白內障）】：患者有白內障，戶外運動或查看藥物標籤／血糖機數值時需提醒注意光線充足與防跌倒。'
        );
    }
    if (conditions.includes('DM_KIDNEY')) {
        constraints.push(
            '【飲食與用藥安全約束（慢性腎病／糖尿腎）】：患者有慢性腎病／糖尿腎。提供飲食建議時須留意適量優質蛋白、少鹽（低鈉）及高鉀食物風險，不可隨意建議高蛋白餐單或中草藥／保健品；用藥調整須按腎功能與醫生商討。'
        );
    }
    if (conditions.includes('DM_EYE')) {
        constraints.push(
            '【運動安全約束（糖尿上眼／視網膜病變）】：患者有糖尿上眼。提供運動建議時應避免憋氣用力（如重度負重）、劇烈頭部震動或高衝擊動作，並提醒定期作眼科檢查。'
        );
    }
    if (conditions.includes('DM_NEURO') || conditions.includes('DM_FOOT')) {
        constraints.push(
            '【足部與運動安全約束（周邊神經病變／糖尿腳）】：患者有手腳麻痺或糖尿腳病史。運動須優先推薦低衝擊或坐姿／上肢活動，避免赤腳、長時間高摩擦行走或跑跳，並提醒每日檢查雙腳皮膚及穿合腳保護鞋襪；如見紅腫、破皮或潰瘍應儘快求醫。'
        );
    }
    if (conditions.includes('GT')) {
        constraints.push(
            '【飲食安全約束（痛風）】：患者有痛風病史。飲食建議須提醒避開高嘌呤食物（如動物內臟、濃肉湯／老火湯、部分貝殼海產及酒精），並留意適量飲水。'
        );
    }
    if (conditions.includes('MH')) {
        constraints.push(
            '【溝通與心理支持（抑鬱／焦慮）】：患者有抑鬱或焦慮情況。回覆語氣須格外溫和、同理、不指責，控糖建議拆成容易達成的小步驟以減輕心理壓力，必要時溫和鼓勵向醫生、社工或家人傾訴。'
        );
    }

    if (dietHabits.includes('OUTSIDE_EATING')) {
        constraints.push(
            '【飲食情境約束（外食為主）】：患者日常以外食為主。提供控糖飲食建議時，不可只建議「自己在家煮」，必須優先提供香港常見外食場景（茶餐廳、燒味飯、兩餸飯、粉麵店、飲茶點心）的具體點餐與改良技巧（如少飯／半碗飯、燒味去皮去肥、走汁或醬汁另上、加點灼菜走油、飲品走甜）。'
        );
    }
    if (dietHabits.includes('REFINED_CARB')) {
        constraints.push(
            '【飲食情境約束（偏好精製澱粉）】：患者主食偏好白飯、麵包、河粉或粥，建議時須提供易於執行的份量控制與替換技巧（如先菜肉後吃飯、白粥減量並配瘦肉蔬菜、半碗飯配高纖蔬菜）。'
        );
    }
    if (dietHabits.includes('SUGARY_DRINK')) {
        constraints.push(
            '【飲食情境約束（含糖飲品習慣）】：患者習慣飲用含糖飲品（如奶茶、凍檸茶、汽水），飲食建議須針對性提醒「走甜／少甜／轉無糖熱茶或檸檬水」等實際替代方案。'
        );
    }
    if (dietHabits.includes('MIDNIGHT_SNACK')) {
        constraints.push(
            '【飲食情境約束（宵夜習慣）】：患者有宵夜或睡前點心習慣，須針對性提醒減少高糖高澱粉宵夜，如因肚餓或防夜間低血糖需加餐，應建議低負擔選擇（如無糖豆漿、少量全麥梳打餅）並配合睡前血糖監測。'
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

    return constraints;
}


export function formatUserProfileSummary(profileInput?: Partial<UserProfile>): string {
    const profile = (profileInput || {}) as UserProfile;
    const riskFlags: string[] = [];
    if (profile.isInsulinUser) riskFlags.push("正在使用胰島素 (高風險)");
    if (profile.hasHypoHistory) riskFlags.push("有低血糖病史");
    if (profile.isFrail) riskFlags.push("高齡/體弱個體 (需放寬目標)");
    if (profile.hasHypoUnawareness) riskFlags.push("無感低血糖 (極高風險)");
    if (profile.hasNoCaregiverSupport) riskFlags.push("日常生活可自理（不需要他人日常照顧；建議步驟保持清晰易操作）");
    if (profile.hasCaregiverSupport) riskFlags.push("日常生活需要家人或照顧者協助");
    const readableConditions = (profile.conditions || []).map(condId => {
        if (condId === 'OT') {
            const customName = (profile.otherConditions || profile.conditionDetails?.OT?.specificName || '').trim();
            const years = profile.conditionDetails?.OT?.years;
            const base = customName ? `其他（${customName}）` : '其他長期疾病';
            return years ? `${base}（${years}年）` : base;
        }
        const label = CONDITION_LABEL_MAP[condId] || condId;
        const years = condId === 'HT'
            ? (profile.hypertensionYears || profile.conditionDetails?.HT?.years)
            : (condId === 'DM' ? (profile.yearsWithDiabetes || profile.conditionDetails?.DM?.years) : profile.conditionDetails?.[condId]?.years);
        return years ? `${label}（${years}年）` : label;
    });
    if (readableConditions.length > 0) {
        riskFlags.push(`已知合併症/慢性病：${readableConditions.join('、')}`);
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
        if (t === 'WALK') return '散步/快步走';
        if (t === 'RESISTANCE') return '深蹲/俯臥撐/彈力帶/啞鈴抗阻肌力訓練';
        if (t === 'TAICHI') return '太極/八段錦/氣功';
        if (t === 'SWIM') return '游泳/水中健體';
        if (t === 'CYCLE') return '健身單車/慢跑';
        if (t === 'STRETCH') return '晨運拉筋/椅子操/提踵踮腳';
        if (t === 'HIKE') return '郊遊遠足';
        if (t === 'OTHER') return profile.exerciseTypesOther ? `其他(${profile.exerciseTypesOther})` : '其他運動';
        return t;
    });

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
    if (profile.dietHabits && profile.dietHabits.length > 0) {
        const readableDietHabits = profile.dietHabits.map(id => DIET_HABIT_LABEL_MAP[id] || id);
        dietParts.push(`日常飲食習慣：${readableDietHabits.join('、')}${profile.dietHabitsOther ? ` (其他備註: ${profile.dietHabitsOther})` : ''}`);
    }
    if (profile.favoriteFoods && profile.favoriteFoods.trim()) {
        dietParts.push(`【⭐ 患者平時最喜愛的食物 / 偏好】：${profile.favoriteFoods.trim()}`);
    }
    const dietSummary = dietParts.length > 0 ? dietParts.join('；\n  ') : '常規飲食（未特別填寫偏好食物）';

    const physicalMetrics = [
        profile.height ? `身高: ${profile.height} cm` : '',
        profile.weight ? `體重: ${profile.weight} ${profile.weightUnit || 'kg'}` : '',
        profile.bmi ? `BMI: ${profile.bmi}` : ''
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

    return `- 患者稱呼/姓名: 「${profile.name || '用戶'}」（【極重要】：你在對話、回覆、建議中稱呼或提及病人時，必須且只能使用這個稱呼，例如「${profile.name || '用戶'}」，絕對不要使用其他虛構名字）
- 基本資料: 年齡 ${profile.age || '未填寫'} 歲，性別 ${profile.gender || '未填寫'}，糖尿病病齡 ${profile.yearsWithDiabetes || '未填寫'} 年
- 體格與檢驗指標: ${physicalMetrics || '未特別記錄'}
- 糖尿病類型與用藥背景: 診斷 ${readableDiabetesType}${profile.otherDiabetesType ? ` (${profile.otherDiabetesType})` : ''}；現有藥物處方（含劑量與服藥時機）: ${medicationSummary}
- 臨床風險標誌與共病: ${riskFlags.length > 0 ? riskFlags.join('；') : '無特殊風險標誌'}
- 定期覆診醫療機構: ${userClinics}
- 運動習慣: ${exerciseSummary}
- 飲食習慣與喜愛食物:
  ${dietSummary}
- 識字與溝通偏好: ${profile.literacyLevel || '一般'} (如為低識字，請使用更簡短、生活化、口語化且親切的語言)${constraintsBlock}`;
}

