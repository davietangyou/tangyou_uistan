import { useRef } from 'react';

export const DOSAGE_UNITS = ['mg', '粒', '半粒', '單位', 'ml'] as const;
export const USAGE_FREQ_TAGS = ['每日一次', '每日兩次', '每日三次', '需要時'] as const;
export const USAGE_TIMING_TAGS = ['餐前', '餐後', '隨餐', '睡前'] as const;

type DosageUnit = (typeof DOSAGE_UNITS)[number];

function escapeRegExp(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseUsageParts(usage: string): {
    freq: string;
    timing: string;
    extra: string;
} {
    let remaining = usage.trim();
    const freq = USAGE_FREQ_TAGS.find((tag) => remaining.includes(tag)) || '';
    if (freq) remaining = remaining.replace(new RegExp(escapeRegExp(freq), 'g'), '');

    const timing = USAGE_TIMING_TAGS.find((tag) => remaining.includes(tag)) || '';
    if (timing) remaining = remaining.replace(new RegExp(escapeRegExp(timing), 'g'), '');

    const extra = remaining
        .replace(/^[・·、,，\s]+|[・·、,，\s]+$/g, '')
        .replace(/[・·]{2,}/g, '・')
        .trim();

    return { freq, timing, extra };
}

function composeUsage(freq: string, timing: string, extra: string): string {
    return [freq, timing, extra].filter(Boolean).join('・');
}

/** A dosage that is only a unit (e.g. 「mg」 left after tapping a unit key): the number was never typed. 「半粒」 is a whole value. */
export function isUnitOnlyDosage(dosage: string): boolean {
    return /^(mg|粒|單位|ml)$/i.test(dosage.trim());
}

/**
 * Fill-in merge for re-adding a medication already on the list: the parts the user picked this time
 * (frequency, timing, free text) replace those parts only; the parts left empty keep the stored ones.
 * Returns null when the stored text is not in the tag-composed shape (free text, e.g. from a photo
 * scan), so it is never split and rejoined silently; the caller then keeps it as it is.
 */
export function mergeUsage(stored: string, next: string): string | null {
    const prev = stored.trim();
    const incoming = next.trim();
    if (!prev) return incoming;
    if (!incoming) return prev;
    const old = parseUsageParts(prev);
    const normalizedPrev = prev.replace(/[・·、,，\s]+/g, '・').replace(/^・+|・+$/g, '');
    if (composeUsage(old.freq, old.timing, old.extra) !== normalizedPrev) return null;
    const add = parseUsageParts(incoming);
    return composeUsage(add.freq || old.freq, add.timing || old.timing, add.extra || old.extra);
}

export interface MedDosageUsageFieldsProps {
    dosage: string;
    onDosageChange: (value: string) => void;
    usage: string;
    onUsageChange: (value: string) => void;
    idPrefix: string;
    /** Shown under the dosage keys (e.g. a unit without its number). */
    dosageError?: string;
}

/**
 * Tap-first optional dosage & usage/frequency fields shared by
 * 「新增藥物」and「藥物詳情（編輯）」.
 */
export function MedDosageUsageFields({
    dosage,
    onDosageChange,
    usage,
    onUsageChange,
    idPrefix,
    dosageError,
}: MedDosageUsageFieldsProps) {
    const dosageInputRef = useRef<HTMLInputElement>(null);
    const { freq: selectedFreq, timing: selectedTiming, extra: usageExtra } = parseUsageParts(usage);

    const handleUnitTap = (unit: DosageUnit) => {
        const trimmed = dosage.trim();

        if (unit === '半粒') {
            onDosageChange(trimmed === '半粒' ? '' : '半粒');
            return;
        }

        if (!trimmed) {
            onDosageChange(unit);
            requestAnimationFrame(() => {
                const el = dosageInputRef.current;
                if (el) {
                    el.focus();
                    el.setSelectionRange(0, 0);
                }
            });
            return;
        }

        const numWithUnit = trimmed.match(/^(\d+(?:\.\d+)?)\s*(mg|粒|半粒|單位|ml)?$/i);
        if (numWithUnit) {
            const num = numWithUnit[1];
            const existingUnit = numWithUnit[2] || '';
            if (existingUnit.toLowerCase() === unit.toLowerCase()) {
                onDosageChange(num);
            } else {
                onDosageChange(`${num}${unit}`);
            }
            return;
        }

        const trailingUnit = trimmed.match(/^(.*?)(mg|粒|半粒|單位|ml)$/i);
        if (trailingUnit) {
            const base = trailingUnit[1].trimEnd();
            const existingUnit = trailingUnit[2];
            if (existingUnit.toLowerCase() === unit.toLowerCase()) {
                onDosageChange(base);
            } else {
                onDosageChange(`${base}${unit}`);
            }
            return;
        }

        onDosageChange(`${trimmed}${unit}`);
    };

    const isUnitActive = (unit: DosageUnit) => {
        const trimmed = dosage.trim();
        if (!trimmed) return false;
        if (unit === '半粒') return trimmed === '半粒';
        return new RegExp(`${escapeRegExp(unit)}$`, 'i').test(trimmed);
    };

    const toggleFreq = (tag: string) => {
        const nextFreq = selectedFreq === tag ? '' : tag;
        onUsageChange(composeUsage(nextFreq, selectedTiming, usageExtra));
    };

    const toggleTiming = (tag: string) => {
        const nextTiming = selectedTiming === tag ? '' : tag;
        onUsageChange(composeUsage(selectedFreq, nextTiming, usageExtra));
    };

    return (
        <>
            {/* 劑量（選填） */}
            <div className="care-field ds-med-opt-field">
                <label className="ds-med-field-label" htmlFor={`${idPrefix}-dosage`}>
                    <span>劑量</span>
                    <span className="ds-med-optional-tag">選填</span>
                </label>
                <input
                    ref={dosageInputRef}
                    id={`${idPrefix}-dosage`}
                    type="text"
                    className="ds-med-text-input"
                    value={dosage}
                    maxLength={40}
                    autoComplete="off"
                    placeholder="例：500mg、1粒、10單位"
                    data-verify="med-dosage-input"
                    aria-invalid={dosageError ? true : undefined}
                    aria-describedby={dosageError ? `${idPrefix}-dosage-err` : undefined}
                    onChange={(e) => onDosageChange(e.target.value)}
                />
                <div className="ds-med-chip-row" role="group" aria-label="常用劑量單位快速鍵">
                    {DOSAGE_UNITS.map((unit) => {
                        const active = isUnitActive(unit);
                        return (
                            <button
                                key={unit}
                                type="button"
                                aria-pressed={active}
                                className={`ds-med-chip ds-med-unit-chip${active ? ' is-selected' : ''}`}
                                data-verify={`med-unit-${unit}`}
                                onClick={() => handleUnitTap(unit)}
                            >
                                {unit}
                            </button>
                        );
                    })}
                </div>
                {dosageError && <p role="alert" id={`${idPrefix}-dosage-err`} className="med-name-error">{dosageError}</p>}
            </div>

            {/* 服用方式／頻率（選填） */}
            <div className="care-field ds-med-opt-field">
                <label className="ds-med-field-label" htmlFor={`${idPrefix}-usage`}>
                    <span>服用方式／頻率</span>
                    <span className="ds-med-optional-tag">選填</span>
                </label>
                <div className="ds-med-chip-groups">
                    <div className="ds-med-chip-group">
                        <span className="ds-med-chip-group-label">頻率</span>
                        <div className="ds-med-chip-row" role="group" aria-label="服用頻率">
                            {USAGE_FREQ_TAGS.map((tag) => {
                                const active = selectedFreq === tag;
                                return (
                                    <button
                                        key={tag}
                                        type="button"
                                        aria-pressed={active}
                                        className={`ds-med-chip${active ? ' is-selected' : ''}`}
                                        data-verify={`med-freq-${tag}`}
                                        onClick={() => toggleFreq(tag)}
                                    >
                                        {tag}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div className="ds-med-chip-group">
                        <span className="ds-med-chip-group-label">時間</span>
                        <div className="ds-med-chip-row" role="group" aria-label="服藥時間">
                            {USAGE_TIMING_TAGS.map((tag) => {
                                const active = selectedTiming === tag;
                                return (
                                    <button
                                        key={tag}
                                        type="button"
                                        aria-pressed={active}
                                        className={`ds-med-chip${active ? ' is-selected' : ''}`}
                                        data-verify={`med-timing-${tag}`}
                                        onClick={() => toggleTiming(tag)}
                                    >
                                        {tag}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
                <input
                    id={`${idPrefix}-usage`}
                    type="text"
                    className="ds-med-text-input"
                    value={usage}
                    maxLength={80}
                    autoComplete="off"
                    placeholder="點選上方標籤自動組合，或自由補充"
                    data-verify="med-usage-input"
                    onChange={(e) => onUsageChange(e.target.value)}
                />
            </div>
        </>
    );
}
