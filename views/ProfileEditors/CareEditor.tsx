/** 家庭照顧支持 — reference CareEditor; stored in hasCaregiverSupport / hasNoCaregiverSupport as before. */
import { useState } from 'react';
import { EditorShell, type EditorIntent } from './EditorShell';
import { ChoiceRows, FormSectionCard } from './controls';
import type { EditorProps } from './types';

export function CareEditor({ profile, onBack, onSave }: EditorProps) {
    const [choice, setChoice] = useState<string | null>(profile.hasCaregiverSupport ? 'caregiver' : profile.hasNoCaregiverSupport ? 'alone' : null);
    const save = (intent: EditorIntent = 'save') => onSave(
        choice ? { ...profile, hasCaregiverSupport: choice === 'caregiver', hasNoCaregiverSupport: choice === 'alone' } : profile,
        undefined, intent,
    );
    return (
        <EditorShell title="家庭照顧支持" onBack={onBack} onSave={save}>
            <FormSectionCard>
                <p className="profile-help">日常生活中，您的照顧支持情況是？此資料協助我們給出更貼合的健康提示。</p>
                <ChoiceRows ariaLabel="家庭照顧支持" value={choice} onChange={setChoice}
                    options={[{ id: 'caregiver', label: '有家人 / 照顧者協助', verify: 'pf-care-yes' }, { id: 'alone', label: '獨自照顧自己', verify: 'pf-care-no' }]} />
            </FormSectionCard>
        </EditorShell>
    );
}
