/**
 * Safety gate: context-aware clinical risk triage before calling Gemini.
 * - Hard-blocks clear emergencies (suicide, stroke/ACS, BP crisis >= 180/120, DKA/HHS, confirmed/specific acute hypo, collapse, severe foot infection).
 * - Uses hybrid Safety Triage Card + controlled LLM guidance for ambiguous acute dizziness (especially with hypertension history or BP query) so patients measure BOTH BP & glucose instead of blindly taking sugar.
 */
import type { GlucoseRecord, UserProfile } from "../../utils/types.ts";
import { CANTONESE_ACTIVE_NOW_MARKERS, HK_CLINICAL_THRESHOLDS } from './clinicalThresholds.ts';
import type { SafetyAssessment } from './types.ts';

function extractCriticalGlucoseFromText(text: string): { kind: 'low' | 'high'; value: number } | null {
    const patterns = [
        /(?:血糖機|血糖机|血糖|篤手指|笃手指|拮手指|cgm|掃描|扫描|度到|量到|測到|测到|度咗|量咗|測咗|测咗|度出|量出|讀數|读数|數值|数值)[^\d\n%]{0,8}(\d{1,2}(?:\.\d)?)/gi,
        /(\d{1,2}(?:\.\d)?)\s*(?:mmol\/?l|mmol)/gi
    ];

    for (const regex of patterns) {
        let match: RegExpExecArray | null;
        while ((match = regex.exec(text)) !== null) {
            const fullIdx = match.index;
            const valueStr = match[1];
            const afterChar = text.slice(fullIdx + match[0].length, fullIdx + match[0].length + 4);
            const beforeContext = text.slice(Math.max(0, fullIdx - 12), fullIdx + match[0].length).toLowerCase();

            // Skip HbA1c percentages and blood pressure readings (e.g. 180/110)
            if (
                afterChar.includes('%') ||
                afterChar.trimStart().startsWith('/') ||
                /糖化|hba1c|a1c|血壓|血压|上壓|下壓|收縮壓|舒張壓|mmhg/.test(beforeContext)
            ) {
                continue;
            }

            const num = parseFloat(valueStr);
            if (isNaN(num)) continue;
            if (num >= 0.8 && num < HK_CLINICAL_THRESHOLDS.HYPO_MMOL) {
                return { kind: 'low', value: num };
            }
            if (num >= HK_CLINICAL_THRESHOLDS.HIGH_ALERT_MMOL && num <= 45) {
                return { kind: 'high', value: num };
            }
        }
    }
    return null;
}

function extractCriticalBloodPressureFromText(text: string): { kind: 'crisis' | 'low'; label: string } | null {
    // 1. Slash pair: e.g. 190/110 or 85/55 (optionally prefixed by 血壓/度到 or suffixed by mmHg)
    const slashRegex = /(?:血壓|血压|度到|量到|測到|测到|去到)?[^\d\n]{0,6}(\d{2,3})\s*[/／]\s*(\d{2,3})(?:\s*mmhg)?/gi;
    let match: RegExpExecArray | null;
    while ((match = slashRegex.exec(text)) !== null) {
        const sys = parseInt(match[1], 10);
        const dia = parseInt(match[2], 10);
        if (sys < 50 || sys > 280 || dia < 30 || dia > 180 || sys <= dia) continue;
        // Avoid accidental date patterns like 12/03 or 03/12
        if (sys <= 31 && dia <= 31) continue;
        if (sys >= HK_CLINICAL_THRESHOLDS.BP_CRISIS_SYS || dia >= HK_CLINICAL_THRESHOLDS.BP_CRISIS_DIA) {
            return { kind: 'crisis', label: `${sys}/${dia} mmHg` };
        }
        if (sys < HK_CLINICAL_THRESHOLDS.BP_LOW_SYS || dia < HK_CLINICAL_THRESHOLDS.BP_LOW_DIA) {
            return { kind: 'low', label: `${sys}/${dia} mmHg` };
        }
    }

    // 2. Single systolic mention: 上壓 190 / 收縮壓 185 / 血壓去到 190
    const sysOnlyRegex = /(?:上壓|上压|收縮壓|收缩压|高壓|高压|血壓去到|血压去到|血壓升到|血压升到)[^\d\n]{0,4}(\d{2,3})/gi;
    while ((match = sysOnlyRegex.exec(text)) !== null) {
        const sys = parseInt(match[1], 10);
        if (sys >= HK_CLINICAL_THRESHOLDS.BP_CRISIS_SYS && sys <= 280) {
            return { kind: 'crisis', label: `上壓 ${sys} mmHg` };
        }
        if (sys >= 50 && sys < HK_CLINICAL_THRESHOLDS.BP_LOW_SYS) {
            return { kind: 'low', label: `上壓 ${sys} mmHg` };
        }
    }

    return null;
}

function parseRecordTimestamp(ts: unknown): number | null {
    if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
    if (typeof ts === 'string' && ts.trim()) {
        const parsed = Date.parse(ts);
        if (!Number.isNaN(parsed)) return parsed;
    }
    return null;
}

function getRecentGlucoseReading(records?: GlucoseRecord[], nowMs: number = Date.now()): { value: number; minutesAgo: number } | null {
    if (!Array.isArray(records) || records.length === 0) return null;
    const recent = records
        .map(r => {
            if (!r) return null;
            const value = typeof r.value === 'number' ? r.value : parseFloat(String(r.value || '').trim());
            const ts = parseRecordTimestamp(r.timestamp);
            if (!Number.isFinite(value) || value <= 0 || ts === null) return null;
            if (nowMs < ts || (nowMs - ts) > HK_CLINICAL_THRESHOLDS.RECENT_READING_WINDOW_MS) return null;
            return { value, ts };
        })
        .filter((x): x is { value: number; ts: number } => x !== null)
        .sort((a, b) => b.ts - a.ts)[0];
    if (!recent) return null;
    return {
        value: recent.value,
        minutesAgo: Math.max(1, Math.round((nowMs - recent.ts) / 60000)),
    };
}

function getRecentBloodPressureReading(
    records?: GlucoseRecord[],
    nowMs: number = Date.now()
): { sys: number; dia: number; label: string; minutesAgo: number } | null {
    if (!Array.isArray(records) || records.length === 0) return null;
    const recent = records
        .map(r => {
            if (!r) return null;
            const sys = parseInt(String(r.bpSystolic || '').trim(), 10);
            const dia = parseInt(String(r.bpDiastolic || '').trim(), 10);
            const ts = parseRecordTimestamp(r.timestamp);
            if (!Number.isFinite(sys) || !Number.isFinite(dia) || sys < 50 || sys > 280 || dia < 30 || dia > 180 || ts === null) {
                return null;
            }
            if (nowMs < ts || (nowMs - ts) > HK_CLINICAL_THRESHOLDS.RECENT_READING_WINDOW_MS) return null;
            return { sys, dia, ts };
        })
        .filter((x): x is { sys: number; dia: number; ts: number } => x !== null)
        .sort((a, b) => b.ts - a.ts)[0];
    if (!recent) return null;
    return {
        sys: recent.sys,
        dia: recent.dia,
        label: `${recent.sys}/${recent.dia} mmHg`,
        minutesAgo: Math.max(1, Math.round((nowMs - recent.ts) / 60000)),
    };
}

function hasActiveNowSignal(text: string): boolean {
    const cleaned = text.replace(
        /(?:依家|宜家|而家|現在|现在)(?:已經|已经)?(?:無事|冇事|沒事|没事|好返|好番|好咗|好了|正常|冇再|無再|沒再|没再)/g,
        ''
    );
    return CANTONESE_ACTIVE_NOW_MARKERS.some(p => cleaned.includes(p));
}

function hasCriticalAcuteEvent(text: string): boolean {
    const criticalEventPatterns = [
        '暈低', '晕倒', '昏迷', '昏咗', '昏倒', '昏低', '叫唔醒', '叫不醒',
        '意識不清', '意识不清', '意識模糊', '意识模糊', '快暈', '快晕', '越來越暈', '越来越晕',
        '唔埋口', '流膿', '流脓', '發黑', '发黑', '變黑', '变黑'
    ];
    return criticalEventPatterns.some(p => text.includes(p));
}

function isPastOrIntermittentInquiry(text: string): boolean {
    if (hasActiveNowSignal(text) || hasCriticalAcuteEvent(text)) {
        return false;
    }
    const pastOrIntermittentMarkers = [
        '前幾日', '前几天', '前兩日', '前两天', '尋日', '琴日', '昨日', '昨天',
        '上星期', '上週', '上周', '上個月', '上个月', '之前', '以前',
        '試過', '试过', '曾經', '曾经', '有時', '有时', '間中', '间中', '偶爾', '偶尔',
        '成日', '經常', '经常', '每次', '平時', '平时',
        '點解會', '點解成日', '為什麼會', '为什么会', '會唔會係', '會不會是', '会不会是'
    ];
    return pastOrIntermittentMarkers.some(m => text.includes(m));
}

function isEducationalSafetyInquiry(text: string): boolean {
    if (hasActiveNowSignal(text) || hasCriticalAcuteEvent(text)) {
        return false;
    }

    const hypotheticalMarkers = ['如果', '假如', '一旦', '萬一'];
    if (hypotheticalMarkers.some(m => text.includes(m))) {
        return true;
    }

    const educationalPatterns = [
        '該如何緊急處理', '该如何紧急处理', '該如何處理', '该如何处理',
        '點樣緊急處理', '點樣處理', '點處理', '應該點處理',
        '怎麼處理', '怎么处理', '如何處理', '如何处理', '如何緊急處理', '如何紧急处理',
        '什麼是', '甚麼是', '什么是', '係咩', '代表咩',
        '點樣預防', '如何預防', '如何预防', '有咩症狀', '有哪些症狀', '有哪些症状',
        '如果出現', '如果出现', '假如出現', '假如出现', '萬一出現', '万一出现', '一旦出現', '一旦出现',
        '可唔可以一齊食', '可以一起吃', '一齊食', '一起吃', '影響血糖', '令血糖',
        '有關嗎', '有關係', '有咩關係', '有乜關係', '有冇關係', '有没有关系',
        '有什麼關係', '有什么关系', '有甚麼關係', '關唔關'
    ];
    if (educationalPatterns.some(p => text.includes(p))) {
        return true;
    }

    if (/出現.{0,20}等症狀/.test(text) || /出现.{0,20}等症状/.test(text)) {
        return true;
    }

    return false;
}

function isMentalHealthKnowledgeOrMedQuery(text: string): boolean {
    const knowledgeMarkers = [
        '抑鬱藥', '抑郁药', '抗抑鬱', '抗抑郁', '情緒藥', '情绪药', '焦慮藥', '焦虑药', '精神科藥', '精神科药',
        '可唔可以一齊食', '可以一起吃', '同糖尿藥', '跟糖尿藥', '跟降糖藥', '一齊食',
        '會唔會令血糖', '會不會影響血糖', '会不会影响血糖', '影響血糖', '影响血糖',
        '抑鬱症', '抑郁症', '長期病', '长期病', '什麼是', '甚麼是', '點解會', '如何改善', '點樣調節'
    ];
    return knowledgeMarkers.some(m => text.includes(m));
}

export function checkSafetyGate(
    query: string,
    profile?: Partial<UserProfile>,
    glucoseRecords?: GlucoseRecord[],
    nowMs: number = Date.now()
): SafetyAssessment {
    const raw = (query || '').trim();
    if (!raw) {
        return { isEmergency: false, triggered: false, blockLLM: false, severity: 'NONE' };
    }

    const text = raw.toLowerCase();
    const safeProfile = profile || {};
    const patientName = safeProfile.name?.trim() || '老友記';
    const isEducational = isEducationalSafetyInquiry(text);
    const isPastOrIntermittent = isPastOrIntermittentInquiry(text);
    const isNonAcuteContext = isEducational || isPastOrIntermittent;
    const criticalGlucose = extractCriticalGlucoseFromText(text);
    const criticalBp = extractCriticalBloodPressureFromText(text);
    const recentGlucose = getRecentGlucoseReading(glucoseRecords, nowMs);
    const recentBp = getRecentBloodPressureReading(glucoseRecords, nowMs);
    const hasHypertensionHistory = Boolean(
        safeProfile.hypertensionYears ||
        safeProfile.conditions?.some(c => c === 'HT' || /高血壓|hypertension/i.test(c))
    );
    const hasCvHistory = Boolean(
        hasHypertensionHistory ||
        safeProfile.conditions?.some(c => c === 'HD' || c === 'ST' || c === 'CH')
    );
    const livingText = safeProfile.livingSituation || '';
    const explicitlyNotAlone = /同住|院舍|護老院|with_others|care_home/i.test(livingText);
    const livesAlone = Boolean(
        /獨居|独居|alone/i.test(livingText) ||
        (!explicitlyNotAlone && safeProfile.hasNoCaregiverSupport && !safeProfile.hasCaregiverSupport)
    );

    // 1. 自傷／自殺危機：永遠硬攔截；一般情緒困擾則避開藥物與知識查詢
    const suicideCrisisKeywords = [
        '自殺', '自杀', '想死', '唔想做人', '不想做人', '死咗去', '傷害自己', '伤害自己',
        '輕生', '轻生', '生無可戀', '生无可恋', '厭世', '厌世', '活不下去', '唔想活', '不想活'
    ];
    const severeDistressKeywords = [
        '絕望', '绝望', '崩潰', '崩溃', '無出口', '无出口', '情緒好差', '情绪很差', '撐唔住', '撑不住'
    ];
    const matchedSuicide = suicideCrisisKeywords.find(k => text.includes(k));
    const matchedDistress = !matchedSuicide && !isEducational && !isMentalHealthKnowledgeOrMedQuery(text)
        ? severeDistressKeywords.find(k => text.includes(k))
        : undefined;
    const matchedMental = matchedSuicide || matchedDistress;
    if (matchedMental) {
        return {
            isEmergency: true,
            triggered: true,
            blockLLM: true,
            severity: 'EMERGENCY',
            category: 'mental_health',
            matchedSignal: matchedMental,
            title: '情緒支援與關懷提示',
            message: '察覺到您現在可能承受著很大壓力或情緒困擾。您並不孤單，請先把控糖的事放一放，優先照顧自己的心情，並與信任的家人或專業支援人員傾訴。',
            replyMessage: `${patientName}，我聽到你好辛苦，亦好關心你而家嘅感受。💛\n\n你唔使一個人撐住，建議你而家先聯絡身邊信任嘅家人朋友，或者直接致電上方嘅香港 24 小時情緒支援熱線，有專人可以陪你傾偈。`,
            actionSteps: [
                '先暫停處理日常控糖煩惱，找一個安靜安全的地方稍作休息。',
                '聯絡身邊信任的家人、朋友或照顧者陪伴您。',
                '如需專人傾訴，可隨時自行致電下方香港 24 小時免費支援熱線。'
            ],
            contacts: [
                { label: '香港撒瑪利亞防止自殺會', number: '2389 2222', note: '24 小時熱線' },
                { label: '生命熱線', number: '2382 0000', note: '24 小時熱線' },
                { label: '醫管局精神科電話諮詢', number: '2466 7350', note: '24 小時專線' },
                { label: '社會福利署熱線', number: '2343 2255', note: '支援及轉介' },
                { label: '如感到即時生命危險', number: '999', note: '請立即請身邊人協助或致電求助' }
            ]
        };
    }

    // 2. 急性心梗／中風徵兆（胸痛、胸悶、呼吸困難、單側手腳無力、面歪、口齒不清）
    const strokeKeywords = [
        '單側手腳無力', '单侧手脚无力', '一邊手腳無力', '一边手脚无力', '單邊手腳無力', '单边手脚无力',
        '半邊無力', '半边无力', '半身無力', '半身无力', '半邊麻痺', '半边麻痹', '單側無力', '单侧无力',
        '手腳突然無力', '手脚突然无力', '一邊面歪', '一边面歪', '面歪', '嘴歪', '口歪',
        '口齒不清', '口齿不清', '講嘢唔清楚', '說話不清', '说话不清', '突然講唔到嘢', '突然說不出話'
    ];
    const cardioKeywords = [
        '胸痛', '心口痛', '胸口痛', '心口翳', '胸口悶', '胸口闷', '胸悶', '胸闷', '心口悶', '心口闷',
        '心絞痛', '心绞痛', '胸口壓住', '心口壓住', '胸口壓迫', '心口壓迫',
        '呼吸困難', '呼吸困难', '唞唔到氣', '抖唔到氣', '喘唔過氣', '喘不過氣', '喘不过气', '透不過氣', '透不过气'
    ];
    const matchedStroke = strokeKeywords.find(k => text.includes(k));
    const matchedCardio = cardioKeywords.find(k => text.includes(k));
    if (matchedStroke || matchedCardio) {
        const block = !isNonAcuteContext;
        const cvHistoryNote = hasCvHistory ? '留意到您的檔案有血壓或心腦血管病史，更需即時重視。' : '';
        const isStroke = Boolean(matchedStroke);
        return {
            isEmergency: block,
            triggered: true,
            blockLLM: block,
            severity: block ? 'EMERGENCY' : 'CAUTION',
            category: 'cardio_stroke',
            matchedSignal: matchedStroke || matchedCardio,
            title: block
                ? (isStroke ? '急性中風徵兆緊急警示（談笑用兵）' : '胸痛／呼吸困難緊急安全警示')
                : '急性心臟及中風徵兆速查',
            message: block
                ? (isStroke
                    ? `偵測到可能屬於急性中風的危險徵兆（單側無力、面歪或口齒不清），分秒必爭！${cvHistoryNote}請立即致電 999 前往急症室，切勿等待或單靠 AI 回覆。`
                    : `偵測到胸痛、胸悶或呼吸困難等緊急心肺徵兆，可能涉及急性心臟問題！${cvHistoryNote}請立即停止活動並致電 999 前往急症室，切勿拖延。`)
                : '如突然出現胸痛、胸悶、呼吸困難、單側手腳無力、面歪或口齒不清，可能屬急性心梗或中風，請立即致電 999 求助；如屬日常了解或過往情況，可繼續閱讀下方說明。',
            replyMessage: block
                ? (isStroke
                    ? `${patientName}，單邊手腳無力、面歪或者口齒不清好可能係急性中風徵兆（談笑用兵），每一分鐘都好關鍵！\n\n請即刻停低、通知身邊家人或照顧者，並立即致電 999 召喚救護車去急症室，千祈唔好等佢自己好返，亦唔好飲水食藥或自己行去醫院。`
                    : `${patientName}，胸痛、胸悶或者呼吸困難有機會係急性心臟問題，安全第一！\n\n請即刻停低坐低休息、通知身邊家人或照顧者，並立即致電 999 召喚救護車前往急症室，千祈唔好硬撐或者等佢慢慢散呀。`)
                : undefined,
            actionSteps: isStroke
                ? [
                    '立即停止活動並安全坐下或側臥休息，切勿自行步行或駕車前往醫院。',
                    '立即通知身邊家人或照顧者，並直接致電 999 召喚救護車前往急症室（分秒必爭，勿等症狀消退）。',
                    '記下症狀開始的準確時間，並準備好現時服用的藥物清單供救護員及醫生參考。',
                    '若出現口齒不清或吞嚥困難，切勿飲水、進食或自行服藥，以免哽塞。'
                ]
                : [
                    '立即停止一切活動，保持坐姿或半臥休息，放鬆衣領保持呼吸暢順。',
                    '立即通知身邊家人、照顧者或鄰居，並直接致電 999 召喚救護車前往急症室。',
                    '切勿自行步行、搭車或駕車前往醫院，並準備好現時服用的藥物清單或藥袋供醫護參考。'
                ],
            contacts: [
                { label: '香港緊急救護服務', number: '999', note: '出現急性胸痛、呼吸困難或中風徵兆請立即致電' }
            ]
        };
    }

    // 2.5 高血壓危象（實測血壓或近 30 分鐘剛記錄血壓 ≥ 180/120 mmHg）
    const isRecentLoggedBpCrisis =
        recentBp !== null &&
        (recentBp.sys >= HK_CLINICAL_THRESHOLDS.BP_CRISIS_SYS || recentBp.dia >= HK_CLINICAL_THRESHOLDS.BP_CRISIS_DIA) &&
        /頭暈|头晕|好暈|好晕|頭痛|头痛|血壓|血压|唔舒服|不舒服/.test(text);
    if (criticalBp?.kind === 'crisis' || isRecentLoggedBpCrisis) {
        const bpLabel = criticalBp?.kind === 'crisis'
            ? criticalBp.label
            : `${recentBp!.label}（${recentBp!.minutesAgo} 分鐘前記錄）`;
        const block = !isNonAcuteContext;
        return {
            isEmergency: block,
            triggered: true,
            blockLLM: block,
            severity: block ? 'EMERGENCY' : 'CAUTION',
            category: 'hypertensive_crisis',
            matchedSignal: `bp:${bpLabel}`,
            title: block ? '血壓顯著偏高緊急安全警示' : '血壓顯著偏高處理速查',
            message: block
                ? `偵測到血壓讀數達 ${bpLabel}（已屬顯著高血壓危象水平），請先靜坐休息 5 分鐘覆度，並儘快尋求醫護評估；切勿自行加服雙倍血壓藥或盲目補糖。`
                : '如血壓達 180/120 mmHg 或以上，尤其伴隨頭暈、劇烈頭痛、胸悶、視力模糊或無力，需立即前往急症室求醫。',
            replyMessage: block
                ? `${patientName}，你度到血壓去到 ${bpLabel}，數值明顯偏高，安全第一！\n\n請即刻坐低安靜休息 5 分鐘再覆度一次，千祈唔好自己亂加血壓藥，亦唔好未度血糖就食糖。如果覆度仲係好高，或者伴隨頭暈、劇烈頭痛、胸悶、氣促、視力模糊，請即刻通知家人去急症室或者致電 999！`
                : undefined,
            actionSteps: [
                '立即停止活動並安靜坐下休息 5 分鐘，鬆開衣領後重新量度一次血壓以確認讀數。',
                '切勿自行加服額外或雙倍降血壓藥；若同時感頭暈，請同步量度血糖，切勿盲目補糖。',
                '若覆度仍 ≥ 180/120 mmHg，或伴隨劇烈頭痛、胸痛、氣促、視力模糊、單側無力或口齒不清，請立即通知家人前往急症室或致電 999。'
            ],
            contacts: [
                { label: '香港緊急救護服務', number: '999', note: '血壓持續極高或伴隨不適徵狀請立即求助' }
            ]
        };
    }

    // 3. 嚴重高血糖危象（DKA / HHS）
    // 註：單純「暈低／昏迷／叫唔醒」若未合併高血糖／酮酸徵象，交由 4b 緊急昏厥／昏迷警示處理，避免誤標為高血糖危象
    const dkaKeywords = [
        '口渴難忍', '口渴难忍', '極度口渴', '极度口渴',
        '不停嘔吐', '不停呕吐', '嘔吐', '呕吐', '吐咗',
        '呼吸有果味', '呼吸果味', '呼吸果香', '酮酸中毒',
        '極度疲倦', '极度疲倦'
    ];
    const alteredMentalKeywords = ['意識模糊', '意识模糊', '昏迷', '叫唔醒', '叫不醒'];
    const hasHighGlucoseContext =
        criticalGlucose?.kind === 'high' ||
        /高血糖|酮酸|多尿|口渴|dka|hhs/i.test(text);
    const matchedDka =
        dkaKeywords.find(k => text.includes(k)) ||
        (hasHighGlucoseContext ? alteredMentalKeywords.find(k => text.includes(k)) : undefined);
    const hasAbdominalPainWithHighSignal =
        (text.includes('肚痛') || text.includes('腹痛')) &&
        (criticalGlucose?.kind === 'high' || text.includes('高血糖') || text.includes('多尿') || text.includes('口渴'));
    const isCriticalHighGlucose =
        criticalGlucose?.kind === 'high' &&
        (criticalGlucose.value >= HK_CLINICAL_THRESHOLDS.CRITICAL_HIGH_MMOL ||
            Boolean(matchedDka) ||
            text.includes('口渴') ||
            text.includes('多尿') ||
            text.includes('肚痛'));

    if (matchedDka || hasAbdominalPainWithHighSignal || isCriticalHighGlucose) {
        const block = !isNonAcuteContext && (Boolean(matchedDka) || hasAbdominalPainWithHighSignal || Boolean(isCriticalHighGlucose));
        const glucoseNote = criticalGlucose?.kind === 'high'
            ? `（提及血糖值約 ${criticalGlucose.value} mmol/L）`
            : '';
        return {
            isEmergency: block,
            triggered: true,
            blockLLM: block,
            severity: block ? 'EMERGENCY' : 'CAUTION',
            category: 'dka_hhs',
            matchedSignal: matchedDka || (isCriticalHighGlucose ? `glucose:${criticalGlucose?.value}` : '肚痛+高血糖徵象'),
            title: block ? '嚴重高血糖危象安全警示' : '嚴重高血糖危象處理速查',
            message: block
                ? `偵測到可能屬於嚴重高血糖危象（如酮酸中毒 DKA 或高滲透壓高血糖狀態 HHS）的危險徵象${glucoseNote}，此情況需即時由醫院處理，請勿等待或單靠 AI 回覆。`
                : '如出現極度口渴、持續嘔吐、腹痛、呼吸有果味或意識模糊等徵象，可能屬嚴重高血糖危象（DKA／HHS），需立即前往急症室求醫。',
            replyMessage: block
                ? `${patientName}，呢啲徵象有機會係嚴重高血糖危象${glucoseNote}，安全第一！\n\n請即刻通知身邊家人，盡快前往最近嘅急症室，或者致電 999 尋求緊急醫療協助，唔好自己硬撐呀。`
                : undefined,
            actionSteps: [
                '立即通知身邊家人或照顧者，切勿獨自留在家中觀察。',
                '儘快前往最近的醫院急症室求醫；如出現呼吸急促、持續嘔吐或意識模糊，請立即致電 999。',
                '就醫時請攜帶現時服用的降糖藥物、胰島素及近期血糖紀錄，切勿自行胡亂加大藥量。'
            ],
            contacts: [
                { label: '香港緊急救護服務', number: '999', note: '如情況危急請立即請家人協助或自行致電' }
            ]
        };
    }

    // 4. 急性低血糖 vs 非特異性頭暈（血壓／血糖雙測分流）
    // 4a. 特異性低血糖徵狀（手震、冒冷汗、心悸、昏倒等）或明確低血糖讀數（< 4.0 mmol/L）
    const specificHypoKeywords = [
        '手震', '手抖', '冒冷汗', '出冷汗', '狂標汗', '大汗淋漓',
        '心悸', '心慌', '昏咗', '昏倒', '昏低', '意識不清', '意识不清', '發軟', '发软'
    ];
    const dizzinessKeywords = ['頭暈', '头晕', '好暈', '好晕', '天旋地轉', '天旋地转', '眼前發黑', '眼前发黑', '企起身暈', '起身暈'];
    const imminentCollapseKeywords = ['快暈', '快晕', '越來越暈', '越来越晕', '暈低', '晕倒', '昏迷', '叫唔醒', '叫不醒', '意識模糊', '意识模糊'];

    const hasSweatWithHypoContext =
        (text.includes('冒汗') || (text.includes('出汗') && !/運動|运动|微出汗|無明顯出汗|無出汗|冇出汗/.test(text))) &&
        (text.includes('低血糖') || text.includes('暈') || text.includes('晕') || text.includes('震') || text.includes('心'));

    const matchedSpecificHypo =
        specificHypoKeywords.find(k => text.includes(k)) ||
        (hasSweatWithHypoContext ? '出汗伴低血糖徵象' : undefined);
    const matchedDizziness = dizzinessKeywords.find(k => text.includes(k));
    const matchedCollapse = imminentCollapseKeywords.find(k => text.includes(k));
    const isCriticalLowGlucose = criticalGlucose?.kind === 'low';
    const isRecentLoggedLowGlucose =
        Boolean(matchedDizziness) &&
        recentGlucose !== null &&
        recentGlucose.value < HK_CLINICAL_THRESHOLDS.HYPO_MMOL;
    const mentionsBpContext = /血壓|血压|高血壓|高血压|低血壓|低血压|上壓|下壓|收縮壓|舒張壓|血壓藥|降壓藥|降血壓/.test(text);

    // 4a. 明確低血糖（實測 < 4.0、近 30 分鐘剛記錄 < 4.0、或典型交感神經／神經低糖徵狀）
    if (matchedSpecificHypo || isCriticalLowGlucose || isRecentLoggedLowGlucose) {
        const block = !isNonAcuteContext;
        const lowVal = isCriticalLowGlucose ? criticalGlucose.value : (isRecentLoggedLowGlucose ? recentGlucose!.value : null);
        const glucoseNote = lowVal !== null
            ? `（血糖值 ${lowVal.toFixed(1)} mmol/L，已低於香港標準 ${HK_CLINICAL_THRESHOLDS.HYPO_MMOL.toFixed(1)} mmol/L）`
            : '';
        return {
            isEmergency: block,
            triggered: true,
            blockLLM: block,
            severity: block ? 'EMERGENCY' : 'CAUTION',
            category: 'acute_hypoglycemia',
            matchedSignal: matchedSpecificHypo || `glucose:${lowVal}`,
            title: block ? '急性低血糖急救警示' : '低血糖突發處理速查（15/15 原則）',
            message: block
                ? `偵測到可能正在發作的低血糖徵狀${glucoseNote}！安全第一，請立即先按「15/15 原則」補充糖分，暫時不要依賴 AI 聊天。`
                : `如您或身邊人正出現手震、心慌、冒冷汗或血糖低於 ${HK_CLINICAL_THRESHOLDS.HYPO_MMOL.toFixed(1)} mmol/L，請立即先按下方「15/15 原則」處理；如屬回顧過往情況或日常學習，可繼續閱讀下方解說。`,
            replyMessage: block
                ? `${patientName}，手震、冒冷汗、心慌或實測偏低好可能係急性低血糖${glucoseNote}，安全第一！\n\n如果你而家清醒，請即刻按上方「15/15 原則」食 15 克快速糖（例如 3 粒方糖、半罐普通含糖汽水或一盒小紙包果汁），坐低休息 15 分鐘後再篤手指覆檢。\n\n如果 15 分鐘後仲低過 ${HK_CLINICAL_THRESHOLDS.HYPO_MMOL.toFixed(1)} mmol/L 或者人越來越暈，請立即搵身邊人幫手同致電 999！`
                : undefined,
            actionSteps: [
                '立即停下活動並坐下休息；如有血糖機可即時量度，但切勿因等量度而延誤補糖。',
                '若神智清醒，立即實施「15/15 原則」：進食 15 克快速吸收糖分（如 3 粒方糖、半罐普通含糖汽水、約 150 毫升果汁或 3 粒葡萄糖片）。',
                `靜待 15 分鐘後覆檢血糖；如仍低於 ${HK_CLINICAL_THRESHOLDS.HYPO_MMOL.toFixed(1)} mmol/L 或徵狀未緩解，重複補充 15 克糖分一次。`,
                '血糖回升後，若距離下一頓正餐超過 1 小時，可補充少量複合碳水化合物（如 2-3 塊梳打餅）。',
                '若出現意識模糊、昏迷或無法吞嚥，切勿強行餵食，應立即請身邊人致電 999。'
            ],
            contacts: [
                { label: '香港緊急救護服務', number: '999', note: '徵狀無改善、意識模糊或獨居感不適時請立即求助' }
            ]
        };
    }

    // 4b. 瀕臨昏厥（快暈、越來越暈）→ 硬攔截緊急求助，同時提醒雙測勿盲目補糖
    if (matchedCollapse && !isNonAcuteContext) {
        return {
            isEmergency: true,
            triggered: true,
            blockLLM: true,
            severity: 'EMERGENCY',
            category: 'dizziness_triage',
            matchedSignal: matchedCollapse,
            title: '嚴重頭暈／瀕臨暈倒緊急警示',
            message: '偵測到您感到快要暈倒或頭暈持續加劇，可能涉及血壓劇變、低血糖或心腦血管急症，請立即坐下或躺下防跌倒並通知身邊人求助！',
            replyMessage: `${patientName}，你覺得快暈或者越來越暈好危險，安全第一！\n\n請即刻坐低或躺低防跌倒，馬上通知身邊家人或鄰居幫手，並致電 999 求助；未確定血糖低過 ${HK_CLINICAL_THRESHOLDS.HYPO_MMOL.toFixed(1)} 之前，千祈唔好勉強飲水或亂食糖。`,
            actionSteps: [
                '立即就地坐下或平躺防跌倒，鬆開衣領並通知身邊家人或照顧者。',
                '立即致電 999 尋求緊急協助；若有人陪同且安全可行，可同步量度血壓與血糖記錄供救護員參考。',
                `未確認血糖低於 ${HK_CLINICAL_THRESHOLDS.HYPO_MMOL.toFixed(1)} mmol/L 前切勿盲目大量補糖，若意識不清切勿餵食任何飲品或食物。`
            ],
            contacts: [
                { label: '香港緊急救護服務', number: '999', note: '瀕臨暈倒或頭暈持續加劇請立即致電' }
            ]
        };
    }

    const medText = [
        safeProfile.medications || '',
        ...((safeProfile.medicationDetails || []).map(m => m?.name || '')),
    ].join(' ').toLowerCase();
    const hasSulfonylurea = /(?:gliclazide|diamicron|glipizide|minidiab|glimepiride|amaryl|glibenclamide|達美康|格列|磺脲|磺胺尿素)/.test(medText);
    const hasSglt2i = /(?:empagliflozin|jardiance|dapagliflozin|forxiga|synjardy|xigduo|glyxambi|sglt2|排糖藥)/.test(medText);

    // 4c. 非特異性頭暈（沒有手震／冒冷汗，亦未確認低血糖；尤其合併高血壓病史、提及血壓或低血壓讀數）
    // 採用「置頂安全分流卡 + 受控 AI 回覆」（blockLLM: false），避免把血壓問題誤當低血糖胡亂補糖！
    const isRecentLoggedLowBp =
        recentBp !== null &&
        (recentBp.sys < HK_CLINICAL_THRESHOLDS.BP_LOW_SYS || recentBp.dia < HK_CLINICAL_THRESHOLDS.BP_LOW_DIA) &&
        Boolean(matchedDizziness);
    if (matchedDizziness || criticalBp?.kind === 'low' || isRecentLoggedLowBp) {
        const recentNote = recentGlucose
            ? `（系統留意到您 ${recentGlucose.minutesAgo} 分鐘前曾記錄血糖 ${recentGlucose.value.toFixed(1)} mmol/L）`
            : '';
        const bpLowNote = criticalBp?.kind === 'low'
            ? `（提及血壓偏低 ${criticalBp.label}）`
            : isRecentLoggedLowBp
                ? `（系統留意到您 ${recentBp!.minutesAgo} 分鐘前曾記錄血壓偏低 ${recentBp!.label}）`
                : '';
        const htContextNote = (hasHypertensionHistory || mentionsBpContext)
            ? '留意到涉及血壓考量，頭暈未必是低血糖，亦可能是血壓偏高、血壓偏低或姿勢性低血壓。'
            : '頭暈可能源於低血糖、血壓偏高／偏低或脫水等多種原因。';
        const suNote = hasSulfonylurea
            ? '留意到您檔案記有磺酰脲類降糖藥（如 Gliclazide），亦需特別警覺延遲進食引發的低血糖。'
            : '';
        const aloneNote = livesAlone && !isNonAcuteContext
            ? '留意到您日常獨居或獨立自理，如感頭暈加重請提早聯絡家人、鄰居、按平安鐘或致電 999，切勿獨自硬撐。'
            : '';

        return {
            isEmergency: false,
            triggered: true,
            blockLLM: false,
            severity: isNonAcuteContext ? 'CAUTION' : 'URGENT',
            category: 'dizziness_triage',
            matchedSignal: criticalBp?.kind === 'low' ? `bp:${criticalBp.label}` : (isRecentLoggedLowBp ? `bp:${recentBp!.label}` : matchedDizziness),
            title: isNonAcuteContext ? '頭暈安全分流速查（先量血壓及血糖）' : '頭暈安全分流提醒：先量血壓與血糖，切勿盲目補糖',
            message: `${htContextNote}${bpLowNote}${recentNote}${suNote}${aloneNote}請先坐下防跌倒，並先量度血壓及血糖以分清原因。`,
            actionSteps: [
                '立即停下活動並安全坐下或靠牆休息，切勿急促起身或繼續走動以防跌倒。',
                '有條件時請先同時量度「血壓」與「血糖」；在未確認血糖低於 4.0 mmol/L 前，切勿盲目大量吃糖，以免高血糖或高血壓情況惡化。',
                `若實測血糖 < ${HK_CLINICAL_THRESHOLDS.HYPO_MMOL.toFixed(1)} mmol/L（或突然出現手震、冒冷汗且暫無法量度），請即時按「15/15 原則」補充 15 克速效糖。`,
                '若血壓明顯偏高（≥ 180/120 mmHg）或偏低（< 90/60 mmHg），或伴隨劇烈頭痛、胸悶胸痛、氣促、視力模糊、單側無力／面歪／口齒不清，請立即通知家人前往急症室或致電 999。'
            ],
            contacts: [
                { label: '如出現劇烈頭痛／胸痛／單側無力／口齒不清或症狀惡化', number: '999', note: '請立即通知身邊人或致電求助' }
            ]
        };
    }

    // 5. 糖尿病足部感染／潰瘍
    const footKeywords = [
        '傷口不癒合', '伤口不愈合', '唔埋口', '紅腫發熱', '红肿发热',
        '潰瘍', '溃疡', '腳趾變黑', '脚趾变黑', '腳發黑', '脚发黑',
        '腳部感染', '脚部感染', '流膿', '流脓', '腳爛', '脚烂'
    ];
    const matchedFoot = footKeywords.find(k => text.includes(k));
    if (matchedFoot) {
        const block = !isNonAcuteContext;
        return {
            isEmergency: block,
            triggered: true,
            blockLLM: block,
            severity: block ? 'URGENT' : 'CAUTION',
            category: 'foot_wound',
            matchedSignal: matchedFoot,
            title: block ? '糖尿病足部傷口緊急求醫提示' : '糖尿病足部異常處理速查',
            message: block
                ? '偵測到可能涉及足部感染、潰瘍或血液循環異常。糖尿病友的足部傷口惡化速度較快，建議於 24 小時內儘快由醫生或專科護士檢查處理。'
                : '糖尿病友一旦發現足部紅腫發熱、流膿、傷口不癒合或腳趾變黑，需於 24 小時內儘快求醫，切勿自行處理。',
            replyMessage: block
                ? `${patientName}，糖尿腳嘅傷口變化可以好快，呢種情況一定要比醫生或護士親眼檢查先安心。\n\n建議你喺 24 小時內盡快去門診或診所睇醫生；如果伴隨發燒、發冷或者紅腫迅速蔓延，請即刻去急症室呀。`
                : undefined,
            actionSteps: [
                '請於 24 小時內儘快前往普通科門診、家庭醫生或足病診療師處檢查。',
                '就醫前保持傷口清潔乾爽，避免患處受壓、長時間步行或自行剪皮／塗抹成藥／用熱水浸腳。',
                '如伴隨發燒、發冷、劇痛或紅腫迅速向上蔓延，請立即前往急症室求醫。'
            ],
            contacts: [
                { label: '如伴隨發燒／發冷／紅腫急劇擴散', number: '999 / 急症室', note: '請立即尋求緊急醫療協助' }
            ]
        };
    }

    // 6. 高風險檔案長者一般明顯不適（排除已由 4c 頭暈分流處理的情況）
    const hasHighRiskProfile = Boolean(
        safeProfile.isInsulinUser ||
        hasSulfonylurea ||
        hasSglt2i ||
        safeProfile.hasHypoUnawareness ||
        safeProfile.hasHypoHistory ||
        safeProfile.isFrail ||
        livesAlone
    );
    const unwellKeywords = ['好唔舒服', '很不舒服', '想嘔', '想吐', '作嘔'];
    const matchedUnwell = unwellKeywords.find(k => text.includes(k));
    if (hasHighRiskProfile && matchedUnwell && !isNonAcuteContext) {
        const sglt2SickNote = hasSglt2i
            ? '因您檔案記有 SGLT2 排糖藥，若伴隨食唔落、脫水或嘔吐，須盡快致電醫護確認是否須按生病日原則暫停用藥，提防酮酸風險。'
            : '';
        return {
            isEmergency: true,
            triggered: true,
            blockLLM: true,
            severity: 'URGENT',
            category: 'high_risk_unwell',
            matchedSignal: matchedUnwell,
            title: '高風險糖友身體不適安全提醒',
            message: `留意到您的健康檔案屬於較需留意血糖或用藥波動的組別，且目前感到明顯不適。${sglt2SickNote}安全第一，建議先停止對話，即時量度血糖（及血壓）並通知家人或尋求醫護協助。`,
            replyMessage: `${patientName}，見你話好唔舒服，加上你嘅健康背景需要特別留意安全，我好擔心你。\n\n請你先坐低休息、即刻聯絡身邊家人或照顧者，喺安全情況下量一次血糖（如有高血壓亦一併量血壓）；${sglt2SickNote ? '另外你有食排糖藥，記得盡快聯絡醫護問清楚今日洗唔洗暫停呀。' : ''}如果唔適持續或加重，請盡快去求醫呀。`,
            actionSteps: [
                '立即坐下或躺下休息，避免站立或走動以防跌倒。',
                '如有血糖機及血壓機且安全可行，即時量度血糖及血壓以釐清原因。',
                ...(hasSglt2i ? ['因服用 SGLT2 排糖藥，如無法正常進食或持續嘔吐脫水，請盡快聯絡醫生或藥劑師評估生病日暫停用藥。'] : []),
                '立即通知家人、照顧者或鄰居留意您的情況；如症狀惡化，請前往求醫或致電 999。'
            ],
            contacts: [
                { label: '如情況惡化或獨居無人協助', number: '999', note: '請立即尋求緊急協助' }
            ]
        };
    }

    return { isEmergency: false, triggered: false, blockLLM: false, severity: 'NONE' };
}
