/** 家庭照顧支持 — living arrangement (in dia_profile_ui) + daily care need (in hasCaregiverSupport / hasNoCaregiverSupport). */
import { useState } from 'react';
import type { LivingArrangement } from '../../domain';
import { EditorShell, type EditorIntent } from './EditorShell';
import { ChoiceRows, Field, FormSectionCard } from './controls';
import type { EditorProps } from './types';

export const LIVING_ARRANGEMENT_OPTIONS: { id: LivingArrangement; label: string }[] = [
    { id: 'with_others', label: '與家人/其他人同住' },
    { id: 'care_home', label: '居於安老院舍／護老院' },
    { id: 'alone', label: '獨居' },
];

function livingIdFromText(text?: string): LivingArrangement | null {
    if (!text) return null;
    if (/院舍|護老院|care_home/i.test(text)) return 'care_home';
    if (/獨居|独居|alone/i.test(text)) return 'alone';
    if (/同住|家人|with_others/i.test(text)) return 'with_others';
    return null;
}

export function CareEditor({ profile, ui, onBack, onSave }: EditorProps) {
    const [living, setLiving] = useState<LivingArrangement | null>(
        ui.livingArrangement ?? livingIdFromText(profile.livingSituation),
    );
    const [needsCare, setNeedsCare] = useState<string | null>(
        profile.hasCaregiverSupport ? 'caregiver' : profile.hasNoCaregiverSupport ? 'alone' : null,
    );
    const save = (intent: EditorIntent = 'save') => {
        const livingLabel = living ? LIVING_ARRANGEMENT_OPTIONS.find((o) => o.id === living)?.label || '' : '';
        const nextProfile = {
            ...profile,
            ...(livingLabel ? { livingSituation: livingLabel } : {}),
            ...(needsCare
                ? { hasCaregiverSupport: needsCare === 'caregiver', hasNoCaregiverSupport: needsCare === 'alone' }
                : {}),
        };
        onSave(
            nextProfile,
            living ? { livingArrangement: living } : undefined,
            intent,
        );
    };
    return (
        <EditorShell title="家庭照顧支持" onBack={onBack} onSave={save}>
            <FormSectionCard>
                <Field label="你現在與其他人同住嗎？">
                    <ChoiceRows
                        ariaLabel="你現在與其他人同住嗎？"
                        value={living}
                        onChange={(v) => setLiving(v as LivingArrangement)}
                        options={LIVING_ARRANGEMENT_OPTIONS}
                    />
                </Field>
                {/* 2026-12-10 (L-M1): with 居住 empty, 「不需要」照顧 is treated as 獨居 for safety, so invite the elder to fill it in. */}
                {!living && (
                    <p className="profile-help care-living-nudge" role="note" data-verify="pf-care-living-nudge">
                        {needsCare === 'alone'
                            ? '未選擇居住情況時，「不需要」照顧會當作獨居處理，問 AI 時的安全提醒會較謹慎。如與家人同住或住在院舍，請在上面選擇。'
                            : '選擇居住情況，問 AI 時的提醒會更貼合你的生活（例如獨居時如何備糖及聯絡家人）。'}
                    </p>
                )}
                <Field label="你日常生活需要其他人照顧你嗎？">
                    <ChoiceRows
                        ariaLabel="你日常生活需要其他人照顧你嗎？"
                        layout="segments"
                        value={needsCare}
                        onChange={setNeedsCare}
                        options={[
                            { id: 'caregiver', label: '需要', verify: 'pf-care-yes' },
                            { id: 'alone', label: '不需要', verify: 'pf-care-no' },
                        ]}
                    />
                </Field>
            </FormSectionCard>
        </EditorShell>
    );
}

