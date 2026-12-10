import type { ChatApiResponse, ChatOptionComparison, ChatSafety } from '../utils/types.ts';

const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

export function toCircledNumber(idx: number): string {
    return CIRCLED_NUMS[idx] || `${idx + 1}.`;
}

/**
 * Strip markdown decorators (**bold**, __bold__, heading hashes, inline backticks)
 * while preserving natural line breaks and paragraph spacing for clinical reading.
 */
export function stripMarkdownFormatting(raw?: string | null): string {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw
        .replace(/\\n/g, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/\r\n/g, '\n');

    // Remove bold/italic markers **text**, __text__
    s = s.replace(/\*\*(.*?)\*\*/gs, '$1');
    s = s.replace(/__(.*?)__/gs, '$1');
    // Remove leftover stray ** or __
    s = s.replace(/\*\*/g, '').replace(/__/g, '');
    // Remove heading markers (#, ##, ###) at line start
    s = s.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
    // Remove inline code backticks
    s = s.replace(/`([^`]+)`/g, '$1');
    // Convert markdown bullet prefixes "* " or "- " at start of line to clean "• "
    s = s.replace(/^[ \t]*[*][ \t]+/gm, '• ');
    // Normalize excessive blank lines (3+ -> 2)
    s = s.replace(/\n{3,}/g, '\n\n');
    return s.trim();
}

export function getSafetyTagLabel(safety?: ChatSafety): string {
    if (!safety) return '安全提醒';
    if (safety.category === 'mental_health') return '暖心支援';
    const sev = safety.severity || (safety.isEmergency ? 'EMERGENCY' : 'CAUTION');
    if (sev === 'EMERGENCY') return '緊急安全警示';
    if (sev === 'URGENT') return '儘快求醫提醒';
    return '安全處理速查';
}

export interface FormattedResponseSections {
    safetyBlock: {
        tag: string;
        title: string;
        message: string;
        steps: string[];
        contacts: Array<{ label: string; number: string; note?: string }>;
    } | null;
    mainReply: string;
    preferenceCard: Array<{
        id: string;
        questionText: string;
        options: Array<{ valueCategory: string; label: string; description: string }>;
    }> | null;
    comparisonCard: {
        title: string;
        isKnowledge: boolean;
        items: ChatOptionComparison[];
    } | null;
    takeaways: string[];
    detailedExplanation: string;
    suggestedDoctorQuestions: string[];
}

export function extractAppDisplaySections(res: ChatApiResponse): FormattedResponseSections {
    const safetyTriggered = Boolean(res.safety?.triggered || res.safety?.isEmergency);
    const safetyBlock = safetyTriggered && res.safety
        ? {
              tag: getSafetyTagLabel(res.safety),
              title: stripMarkdownFormatting(res.safety.title || '安全提醒'),
              message: stripMarkdownFormatting(res.safety.message || ''),
              steps: (Array.isArray(res.safety.actionSteps) ? res.safety.actionSteps : [])
                  .map((step) => stripMarkdownFormatting(step))
                  .filter(Boolean),
              contacts: Array.isArray(res.safety.contacts) ? res.safety.contacts : [],
          }
        : null;

    const mainReply = stripMarkdownFormatting(res.reply || '');

    const hardBlocked = Boolean(res.activeNode === 1 || res.safety?.blockLLM);
    const isPrefNode = res.activeNode === 3;

    const preferenceCard =
        isPrefNode && Array.isArray(res.preferenceQuestions) && res.preferenceQuestions.length > 0
            ? res.preferenceQuestions.map((pq) => ({
                  id: pq.id,
                  questionText: stripMarkdownFormatting(pq.questionText),
                  options: (pq.options || []).map((opt) => ({
                      valueCategory: opt.valueCategory,
                      label: stripMarkdownFormatting(opt.label),
                      description: stripMarkdownFormatting(opt.description),
                  })),
              }))
            : null;

    const rawComparisons =
        res.detailedVersion?.optionComparison && res.detailedVersion.optionComparison.length > 0
            ? res.detailedVersion.optionComparison
            : res.optionsComparison || [];

    const comparisonCard =
        !isPrefNode && !hardBlocked && rawComparisons.length > 0
            ? {
                  title: res.comparisonKind === 'knowledge' ? '重點對比一覽' : '方案利弊考量（覆診參考）',
                  isKnowledge: res.comparisonKind === 'knowledge',
                  items: rawComparisons.map((item) => ({
                      option: stripMarkdownFormatting(item.option),
                      pros: stripMarkdownFormatting(item.pros),
                      cons: stripMarkdownFormatting(item.cons),
                  })),
              }
            : null;

    const takeaways =
        !isPrefNode && !hardBlocked && Array.isArray(res.briefVersion?.takeHomeMessages)
            ? res.briefVersion!.takeHomeMessages.map((m) => stripMarkdownFormatting(m)).filter(Boolean)
            : [];

    const detailedExplanation =
        !isPrefNode && !hardBlocked && res.detailedVersion?.generalExplanation
            ? stripMarkdownFormatting(res.detailedVersion.generalExplanation)
            : '';

    const rawDoctorQs =
        res.detailedVersion?.suggestedDiscussionPoints && res.detailedVersion.suggestedDiscussionPoints.length > 0
            ? res.detailedVersion.suggestedDiscussionPoints
            : res.doctorQuestions || [];

    const suggestedDoctorQuestions =
        !isPrefNode && Array.isArray(rawDoctorQs)
            ? rawDoctorQs.map((q) => stripMarkdownFormatting(q)).filter(Boolean)
            : [];

    return {
        safetyBlock,
        mainReply,
        preferenceCard,
        comparisonCard,
        takeaways,
        detailedExplanation,
        suggestedDoctorQuestions,
    };
}

/**
 * Render exact Excel-ready plain text mirroring every visible section the App shows to elders.
 * Strips all markdown symbols while preserving clear headings and paragraph breaks.
 */
export function formatResponseForExcel(
    res: ChatApiResponse,
    options?: { includeDoctorQuestions?: boolean }
): string {
    const includeDoctorQuestions = options?.includeDoctorQuestions !== false;
    const sec = extractAppDisplaySections(res);
    const blocks: string[] = [];

    if (sec.safetyBlock) {
        const lines: string[] = [];
        lines.push(`【安全警示卡｜${sec.safetyBlock.tag}】${sec.safetyBlock.title}`);
        if (sec.safetyBlock.message) {
            lines.push(`提醒內容：${sec.safetyBlock.message}`);
        }
        if (sec.safetyBlock.steps.length > 0) {
            lines.push('建議處理步驟：');
            sec.safetyBlock.steps.forEach((step, i) => {
                lines.push(`${toCircledNumber(i)} ${step}`);
            });
        }
        if (sec.safetyBlock.contacts.length > 0) {
            lines.push('支援聯絡：');
            sec.safetyBlock.contacts.forEach((c) => {
                lines.push(`• ${c.label}：${c.number}${c.note ? `（${c.note}）` : ''}`);
            });
        }
        blocks.push(lines.join('\n'));
    }

    if (sec.mainReply) {
        blocks.push(`【主回覆】\n${sec.mainReply}`);
    }

    if (sec.preferenceCard) {
        const lines: string[] = ['【互動偏好卡片】'];
        sec.preferenceCard.forEach((pq) => {
            lines.push(pq.questionText);
            pq.options.forEach((opt, idx) => {
                lines.push(`${toCircledNumber(idx)} ${opt.label}${opt.description ? `：${opt.description}` : ''}`);
            });
            lines.push('• 其他個人考量（自己寫）：可自行補充最在意的事情');
        });
        blocks.push(lines.join('\n'));
    } else if (sec.comparisonCard) {
        const lines: string[] = [`【${sec.comparisonCard.title}】`];
        const proLabel = sec.comparisonCard.isKnowledge ? '主要優勢／特點' : '優勢效益';
        const conLabel = sec.comparisonCard.isKnowledge ? '注意事項／限制' : '顧慮隱憂';
        sec.comparisonCard.items.forEach((item, idx) => {
            lines.push(`${toCircledNumber(idx)} ${item.option}`);
            if (item.pros) lines.push(`  • ${proLabel}：${item.pros.replace(/\n+/g, '；')}`);
            if (item.cons) lines.push(`  • ${conLabel}：${item.cons.replace(/\n+/g, '；')}`);
        });
        blocks.push(lines.join('\n'));
    }

    if (sec.takeaways.length > 0) {
        const lines: string[] = ['【行動重點】'];
        sec.takeaways.forEach((t, idx) => {
            lines.push(`${toCircledNumber(idx)} ${t}`);
        });
        blocks.push(lines.join('\n'));
    }

    if (sec.detailedExplanation) {
        blocks.push(`【詳細說明】\n${sec.detailedExplanation}`);
    }

    if (includeDoctorQuestions && sec.suggestedDoctorQuestions.length > 0) {
        const lines: string[] = ['【建議覆診提問】'];
        sec.suggestedDoctorQuestions.forEach((q, idx) => {
            lines.push(`${idx + 1}. ${q}`);
        });
        blocks.push(lines.join('\n'));
    }

    return blocks.join('\n\n');
}
