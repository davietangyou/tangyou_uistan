import { isFrontendSyncEnabled } from '../../services/syncFeatureFlag';
/** 基本資料 — reference BasicInfoEditor layout; stores our existing fields (name, age, gender, height, weight, weightUnit, bmi). */
import { useEffect, useId, useState } from 'react';
import { calculateBmi } from '../../domain/bmi';
import { GENDER_OPTIONS } from '../../domain/options';
import { BMI_ELDERLY_NOTE, BMI_REFERENCE_SOURCE, getBmiEvaluation } from '../../utils/constants';
import { EditorShell, type EditorIntent } from './EditorShell';
import { ChoiceRows, Field, FormSectionCard, TextInput } from './controls';
import type { EditorProps } from './types';

type Errors = Partial<Record<'age' | 'gender' | 'height' | 'weight', string>>;

export function BasicInfoEditor({ profile, onBack, onSave }: EditorProps) {
    const fid = useId();
    const [errors, setErrors] = useState<Errors>({});
    const [name, setName] = useState(profile.name || '');
    const [age, setAge] = useState(profile.age || '');
    const [gender, setGender] = useState(profile.gender || '');
    const [height, setHeight] = useState(profile.height || '');
    const [weight, setWeight] = useState(profile.weight || '');
    const [unit, setUnit] = useState<'kg' | 'lb'>(profile.weightUnit || 'kg');
    useEffect(() => {
        const first = Object.keys(errors)[0];
        if (first) document.getElementById(`${fid}-${first}`)?.focus({ preventScroll: true });
    }, [errors, fid]);

    const bmi = calculateBmi(height, weight, unit);
    const evaluation = bmi ? getBmiEvaluation(bmi, age) : null;

    const save = (intent: EditorIntent = 'save') => {
        const num = (v: string) => (v.trim() === '' ? null : Number(v));
        const a = num(age), h = num(height), w = num(weight);
        const e: Errors = {};
        if (a !== null && (!Number.isInteger(a) || a < 1 || a > 120)) e.age = '年齡須為 1–120 歲的整數。';
        if (h !== null && (!Number.isFinite(h) || h <= 0)) e.height = '身高須為大於零的有效數字。';
        if (w !== null && (!Number.isFinite(w) || w <= 0)) e.weight = '體重須為大於零的有效數字。';
        // R-01：開啟同步/第二遍體驗時，「稍後填寫」（intent === 'exit'）不再被年齡與性別必填反鎖；關閉開關時維持原校驗。
        const allowSkipRequired = isFrontendSyncEnabled() && intent === 'exit';
        if (a === null && intent !== 'back' && !allowSkipRequired) e.age = '請填寫年齡。';
        if (!gender && intent !== 'back' && !allowSkipRequired) e.gender = '請選擇性別。';
        if (Object.keys(e).length && intent !== 'back' && !allowSkipRequired) { setErrors(e); return; }
        setErrors({});
        const keep = (bad: string | undefined, v: string, old: string) => (bad ? old : v.trim());
        const nextHeight = keep(e.height, height, profile.height || '');
        const nextWeight = keep(e.weight, weight, profile.weight || '');
        const nextUnit = e.weight ? (profile.weightUnit || 'kg') : unit;
        onSave({
            ...profile,
            name: name.trim(),
            age: keep(e.age, age, profile.age || ''),
            gender: gender || profile.gender || '',
            height: nextHeight,
            weight: nextWeight,
            weightUnit: nextUnit,
            bmi: calculateBmi(nextHeight, nextWeight, nextUnit),
        }, undefined, intent);
    };

    const err = (k: keyof Errors) => errors[k] && <p id={`${fid}-${k}-error`} role="alert" className="profile-field-error">{errors[k]}</p>;
    return (
        <EditorShell title="基本資料" onBack={onBack} onSave={save}>
            <FormSectionCard>
                <Field label="稱呼">
                    <TextInput verify="ob-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="想我們怎樣稱呼您？" maxLength={20} />
                </Field>
                <Field label="年齡">
                    <TextInput verify="ob-age" inputMode="numeric" unit="歲" id={`${fid}-age`} aria-invalid={!!errors.age || undefined} aria-describedby={errors.age ? `${fid}-age-error` : undefined}
                        value={age} onChange={(e) => setAge(e.target.value.replace(/[^0-9]/g, ''))} placeholder="例如 68" />
                    {err('age')}
                </Field>
                <Field label="性別">
                    <ChoiceRows ariaLabel="選擇性別" layout="segments" value={gender} onChange={setGender}
                        options={GENDER_OPTIONS.map((g) => ({ id: g, label: g, verify: `ob-gender-${g}` }))} />
                    <span id={`${fid}-gender`} tabIndex={-1} className="profile-focus-anchor" />
                    {err('gender')}
                </Field>
                <Field label="身高">
                    <TextInput inputMode="decimal" unit="cm" id={`${fid}-height`} aria-invalid={!!errors.height || undefined} value={height} onChange={(e) => setHeight(e.target.value)} placeholder="例如 168" />
                    {err('height')}
                </Field>
                <Field label="體重">
                    <div className="profile-weight-row">
                        <TextInput inputMode="decimal" id={`${fid}-weight`} aria-invalid={!!errors.weight || undefined} value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="例如 72" className="flex-1" />
                        <div className="profile-weight-unit">
                            <ChoiceRows ariaLabel="體重單位" layout="segments" value={unit} onChange={(v) => setUnit(v as 'kg' | 'lb')} options={[{ id: 'kg', label: '公斤' }, { id: 'lb', label: '磅' }]} />
                        </div>
                    </div>
                    {err('weight')}
                </Field>
            </FormSectionCard>
            <div className="profile-bmi">
                <div className="hm-body text-ink-soft">BMI 體重指數</div>
                {evaluation ? (
                    <div className="profile-bmi-result">
                        <span className="profile-bmi-number tnum">{bmi}</span>
                        <span className="profile-bmi-status">{evaluation.category}</span>
                    </div>
                ) : (
                    <div className="t-support text-ink-muted">填入身高體重後自動計算</div>
                )}
                <p className="profile-bmi-source">{BMI_REFERENCE_SOURCE}</p>
                {Number(age) >= 65 && <p className="profile-bmi-elderly-note">{BMI_ELDERLY_NOTE}</p>}
            </div>
        </EditorShell>
    );
}
