/**
 * 糖尿病相關 — reference DiabetesEditor layout. Stored as before: diabetesType, the 糖尿病 condition
 * ('DM' in conditions, its years in conditionDetails.DM / yearsWithDiabetes via updateConditionDetail)
 * and isInsulinUser. 「口服糖尿藥物」 and an insulin answer of 不清楚 are kept in the UI-only key
 * dia_profile_ui, so nothing new reaches a 問 AI request.
 * Not shown (unlike the reference): 「其他類型」 free text and the 進階風險評估 questions — they would
 * start sending new information to 問 AI.
 */
import { useId, useState } from 'react';
import type { DiabetesType } from '../../utils/types';
import { updateConditionDetail } from '../../domain';
import { EditorShell, type EditorIntent } from './EditorShell';
import { BigSelect, ChoiceRows, Field, FormSectionCard, TextInput } from './controls';
import type { EditorProps } from './types';
import { DIABETES_TYPE_SHORT, YES_NO_UNKNOWN } from './labels';

export function DiabetesEditor({ profile, ui, onBack, onSave }: EditorProps) {
    const durationId = useId();
    const hasDm = (profile.conditions || []).includes('DM');
    const [type, setType] = useState<string>(hasDm || profile.diabetesType !== 'UNKNOWN' ? profile.diabetesType : '');
    const [duration, setDuration] = useState(profile.conditionDetails?.DM?.years || profile.yearsWithDiabetes || '');
    const [durationError, setDurationError] = useState('');
    const [usesMeds, setUsesMeds] = useState<string>(ui.usesDiabetesMeds || 'unknown');
    const [insulin, setInsulin] = useState<string>(profile.isInsulinUser ? 'yes' : (ui.insulinUnknown || !hasDm) ? 'unknown' : 'no');

    const save = (intent: EditorIntent = 'save') => {
        const years = duration.trim() === '' ? null : Number(duration);
        const invalid = years !== null && (!Number.isFinite(years) || years < 0 || years > 120);
        if (invalid && (intent === 'save' || intent === 'next')) {
            setDurationError('請填寫 0–120 年的有效數字，或留空。');
            document.getElementById(durationId)?.focus({ preventScroll: true });
            return;
        }
        setDurationError('');
        let next = { ...profile, isInsulinUser: insulin === 'yes' };
        if (type) {
            next.diabetesType = type as DiabetesType;
            const conds = (next.conditions || []).filter((c) => c !== 'NONE');
            next.conditions = conds.includes('DM') ? conds : ['DM', ...conds];
        }
        if (!invalid && (type || hasDm) && duration.trim() !== (profile.conditionDetails?.DM?.years || '')) {
            next = updateConditionDetail(next, 'DM', 'years', duration.trim());
        }
        onSave(next, { usesDiabetesMeds: usesMeds as 'yes' | 'no' | 'unknown', insulinUnknown: insulin === 'unknown' }, intent);
    };

    return (
        <EditorShell title="糖尿病相關" onBack={onBack} onSave={save}>
            <FormSectionCard>
                <Field label="糖尿病類型">
                    <BigSelect verify="pf-dm-type" value={type} onChange={setType} options={DIABETES_TYPE_SHORT} />
                </Field>
                <Field label="糖尿病年期（選填）" accessibleLabel="糖尿病年期" hint="不清楚可留空。">
                    <TextInput id={durationId} inputMode="decimal" unit="年" value={duration}
                        onChange={(e) => { setDuration(e.target.value.replace(/[^0-9.]/g, '')); setDurationError(''); }}
                        placeholder="例如 10" aria-invalid={!!durationError || undefined} aria-describedby={durationError ? `${durationId}-error` : undefined} />
                    {durationError && <p id={`${durationId}-error`} role="alert" className="profile-field-error">{durationError}</p>}
                </Field>
                <Field label="口服糖尿藥物">
                    <ChoiceRows ariaLabel="口服糖尿藥物" layout="segments" options={YES_NO_UNKNOWN} value={usesMeds} onChange={setUsesMeds} />
                </Field>
                <Field label="注射糖尿治療">
                    <ChoiceRows ariaLabel="注射糖尿治療" layout="segments" options={YES_NO_UNKNOWN} value={insulin} onChange={setInsulin} />
                </Field>
            </FormSectionCard>
        </EditorShell>
    );
}
