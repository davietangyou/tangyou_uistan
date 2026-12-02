/**
 * 長期疾病 — reference ConditionsEditor layout (除糖尿病以外). Same stored values as before:
 * condition ids in conditions ('NONE' for 沒有長期疾病; 'DM' is kept and edited on 糖尿病相關),
 * otherConditions for 其他, and years / details in conditionDetails (HT years also in hypertensionYears).
 */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { COMMON_CONDITIONS, DIABETES_COMPLICATION_IDS, OTHER_CONDITIONS } from '../../utils/constants';
import { updateConditionDetail } from '../../domain';
import { EditorShell, type EditorIntent } from './EditorShell';
import { ChipMultiSelect, Field, FormSectionCard, TextInput } from './controls';
import type { EditorProps } from './types';

const LEGACY_CONDITION_LABELS: Record<string, string> = { RD: '氣管／肺病' };
const label = (id: string) => [...COMMON_CONDITIONS, ...OTHER_CONDITIONS].find((c) => c.id === id)?.label || LEGACY_CONDITION_LABELS[id] || id;
const isDiabetesOwnId = (id: string) => id === 'DM' || DIABETES_COMPLICATION_IDS.includes(id);

export function ConditionsEditor({ profile, ui, onBack, onSave }: EditorProps) {
    const stored = profile.conditions || [];
    const keepDiabetes = stored.filter(isDiabetesOwnId);
    const storedNonDiabetes = stored.filter((c) => c !== 'NONE' && !isDiabetesOwnId(c));
    // 「沒有長期疾病」 with 糖尿病 / 併發症 kept stores them unchanged; the tick itself lives in dia_profile_ui.
    const [none, setNone] = useState(stored.includes('NONE') || (storedNonDiabetes.length === 0 && !!ui.noOtherConditions));
    const [conds, setConds] = useState(storedNonDiabetes);
    const [details, setDetails] = useState<Record<string, { years?: string; specificName?: string }>>(() => ({
        ...(profile.conditionDetails || {}),
        ...(profile.hypertensionYears ? { HT: { ...(profile.conditionDetails?.HT || {}), years: profile.conditionDetails?.HT?.years || profile.hypertensionYears } } : {}),
    }));
    const [otherNote, setOtherNote] = useState(profile.otherConditions || '');

    const toggleNone = () => setNone((v) => { if (!v) setConds([]); return !v; });
    const toggle = (id: string) => { setNone(false); setConds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };
    const setDetail = (id: string, field: 'years' | 'specificName', value: string) =>
        setDetails((p) => ({ ...p, [id]: { ...p[id], [field]: value } }));

    const save = (intent: EditorIntent = 'save') => {
        const chosen = none ? [] : conds;
        let next = {
            ...profile,
            conditions: none ? (keepDiabetes.length ? keepDiabetes : ['NONE']) : [...keepDiabetes, ...chosen],
        };
        // Write only changed details, through the existing function (it also keeps hypertensionYears / otherConditions in step).
        for (const id of chosen) {
            for (const f of ['years', 'specificName'] as const) {
                const v = (details[id]?.[f] || '').trim();
                if (v !== (profile.conditionDetails?.[id]?.[f] || '')) next = updateConditionDetail(next, id, f, v);
            }
        }
        if (chosen.includes('OT') && otherNote.trim() !== (profile.otherConditions || '')) next = updateConditionDetail(next, 'OT', 'specificName', otherNote.trim());
        onSave(next, { noOtherConditions: none }, intent);
    };

    const opts = (list: { id: string; label: string }[]) => list.filter((c) => c.id !== 'DM').map((c) => ({ id: c.id, label: c.label, verify: `pf-cond-${c.id}` }));
    const otherOptions = [
        ...opts(OTHER_CONDITIONS),
        ...(conds.includes('RD') ? [{ id: 'RD', label: '氣管／肺病（舊選項，可取消）', verify: 'pf-cond-RD' }] : []),
    ];
    return (
        <EditorShell title="長期疾病" onBack={onBack} onSave={save}>
            <p className="profile-help">除糖尿病以外，您是否有其他需長期覆診／服藥，或持續 6 個月以上的疾病？（可多選）</p>
            <ChipMultiSelect ariaLabel="沒有長期疾病" options={[{ id: 'NONE', label: '沒有長期疾病', verify: 'pf-cond-NONE' }]} selected={none ? ['NONE'] : []} onToggle={toggleNone} />
            <FormSectionCard>
                <Field label="三高及心腦血管疾病">
                    <ChipMultiSelect ariaLabel="三高及心腦血管疾病" options={opts(COMMON_CONDITIONS)} selected={conds} onToggle={toggle} />
                </Field>
                <Field label="其他長期疾病">
                    <ChipMultiSelect ariaLabel="其他長期疾病" options={otherOptions} selected={conds} onToggle={toggle} />
                </Field>
                {conds.includes('OT') && (
                    <Field label="其他名稱" hint="如上面沒有列出，可自行填寫。">
                        <TextInput value={otherNote} onChange={(e) => setOtherNote(e.target.value)} placeholder="例如：骨質疏鬆、前列腺增生" />
                    </Field>
                )}
            </FormSectionCard>
            {!none && conds.length > 0 && (
                <FormSectionCard title="已選疾病詳情">
                    <p className="t-support text-ink-soft">病齡及補充資料均可稍後填寫。</p>
                    {conds.map((id, index) => (
                        <details key={id} open={index === 0} className="profile-condition-details">
                            <summary className="profile-condition-summary">
                                <span>{id === 'OT' && otherNote.trim() ? `其他（${otherNote.trim()}）` : label(id)}</span>
                                <ChevronDown width={20} height={20} aria-hidden="true" />
                            </summary>
                            <div className="profile-condition-fields">
                                <Field label="患病年數" accessibleLabel={`${label(id)}患病年數`} hint="未滿一年可填小數，例如 0.5。">
                                    <TextInput inputMode="decimal" placeholder="例如 5 年" value={details[id]?.years || ''} onChange={(e) => setDetail(id, 'years', e.target.value.replace(/[^0-9.]/g, ''))} />
                                </Field>
                                {id !== 'OT' && (
                                    <Field label="補充資料" accessibleLabel={`${label(id)}補充詳情`}>
                                        <TextInput placeholder="例如疾病名稱、目前情況（選填）" value={details[id]?.specificName || ''} onChange={(e) => setDetail(id, 'specificName', e.target.value)} />
                                    </Field>
                                )}
                            </div>
                        </details>
                    ))}
                </FormSectionCard>
            )}
        </EditorShell>
    );
}
