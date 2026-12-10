/**
 * 糖尿病相關 — reference DiabetesEditor layout. Stored as before: diabetesType, the 糖尿病 condition
 * ('DM' in conditions, its years in conditionDetails.DM / yearsWithDiabetes via updateConditionDetail)
 * and isInsulinUser. 「口服糖尿藥物」 and an insulin answer of 不清楚 are kept in the UI-only key
 * dia_profile_ui, so nothing new reaches a 問 AI request.
 * Not shown (unlike the reference): 「其他類型」 free text and the 進階風險評估 questions — they would
 * start sending new information to 問 AI.
 */
import { useContext, useEffect, useId, useState } from 'react';
import { ChevronRight, Pill } from 'lucide-react';
import type { DiabetesType, UserProfile } from '../../utils/types';
import { DIABETES_COMPLICATIONS, DIABETES_COMPLICATION_IDS } from '../../utils/constants';
import { updateConditionDetail } from '../../domain';
import { RxLargeFont } from '../GlucoseView/parts/DeviceModal';
import { MedicationPage } from '../MeView/pages/MedicationPage';
import { EditorShell, type EditorIntent } from './EditorShell';
import { BigSelect, ChipMultiSelect, ChoiceRows, Field, FormSectionCard, TextInput } from './controls';
import type { EditorProps } from './types';
import { DIABETES_TYPE_SHORT, YES_NO_UNKNOWN } from './labels';

const HAS_NO_UNKNOWN = [
    { id: 'yes', label: '有', verify: 'pf-dm-comp-yes' },
    { id: 'no', label: '沒有', verify: 'pf-dm-comp-no' },
    { id: 'unknown', label: '不清楚', verify: 'pf-dm-comp-unknown' },
];

export function DiabetesEditor({ profile, ui, onBack, onSave, onUpdateProfile }: EditorProps) {
    const durationId = useId();
    const large = useContext(RxLargeFont);
    const storedConds = profile.conditions || [];
    const hasDm = storedConds.includes('DM');
    const initialComps = storedConds.filter((c) => DIABETES_COMPLICATION_IDS.includes(c));
    const [type, setType] = useState<string>(hasDm || profile.diabetesType !== 'UNKNOWN' ? profile.diabetesType : '');
    const [duration, setDuration] = useState(profile.conditionDetails?.DM?.years || profile.yearsWithDiabetes || '');
    const [durationError, setDurationError] = useState('');
    const [usesMeds, setUsesMeds] = useState<string>(profile.usesDiabetesMeds || ui.usesDiabetesMeds || 'unknown');
    const [medDetails, setMedDetails] = useState<NonNullable<UserProfile['medicationDetails']>>(() => profile.medicationDetails || []);
    const [medsString, setMedsString] = useState<string>(() => profile.medications || '');
    const [showMeds, setShowMeds] = useState(false);
    const [insulin, setInsulin] = useState<string>(
        profile.isInsulinUser
            ? 'yes'
            : (profile.insulinStatus || ((ui.insulinUnknown || !hasDm) ? 'unknown' : 'no')),
    );
    const [compStatus, setCompStatus] = useState<'yes' | 'no' | 'unknown'>(
        initialComps.length > 0 ? 'yes' : (profile.diabetesComplicationsStatus || ui.diabetesComplicationsStatus || 'unknown'),
    );
    const [complications, setComplications] = useState<string[]>(initialComps);
    const [otherCompNote, setOtherCompNote] = useState(profile.conditionDetails?.DM_OTHER?.specificName || '');

    useEffect(() => {
        setMedDetails(profile.medicationDetails || []);
        setMedsString(profile.medications || '');
    }, [profile.medicationDetails, profile.medications]);

    const medNames = medDetails.length > 0
        ? medDetails.map((m) => m.name.trim()).filter(Boolean)
        : (medsString ? medsString.split(/[、,，;；]/).map((s) => s.trim()).filter(Boolean) : []);

    const handleMedProfileChange = (updated: UserProfile) => {
        const nextDetails = updated.medicationDetails || [];
        const nextMeds = updated.medications || '';
        setMedDetails(nextDetails);
        setMedsString(nextMeds);
        onUpdateProfile?.({ ...profile, medicationDetails: nextDetails, medications: nextMeds });
    };

    const toggleComplication = (id: string) => {
        setComplications((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    const save = (intent: EditorIntent = 'save') => {
        const years = duration.trim() === '' ? null : Number(duration);
        const invalid = years !== null && (!Number.isFinite(years) || years < 0 || years > 120);
        if (invalid && (intent === 'save' || intent === 'next')) {
            setDurationError('請填寫 0–120 年的有效數字，或留空。');
            document.getElementById(durationId)?.focus({ preventScroll: true });
            return;
        }
        setDurationError('');
        let next: UserProfile = {
            ...profile,
            isInsulinUser: insulin === 'yes',
            usesDiabetesMeds: usesMeds as 'yes' | 'no' | 'unknown',
            insulinStatus: insulin as 'yes' | 'no' | 'unknown',
            diabetesComplicationsStatus: compStatus,
            medicationDetails: medDetails,
            medications: medsString,
        };
        let mergedConds = (next.conditions || []).filter((c) => !DIABETES_COMPLICATION_IDS.includes(c));
        const chosenComps = compStatus === 'yes' ? complications : [];
        if (type) {
            next.diabetesType = type as DiabetesType;
            mergedConds = mergedConds.filter((c) => c !== 'NONE');
            if (!mergedConds.includes('DM')) mergedConds = ['DM', ...mergedConds];
        }
        if (chosenComps.length > 0) {
            mergedConds = [...mergedConds.filter((c) => c !== 'NONE'), ...chosenComps];
        }
        next.conditions = mergedConds;
        if (!invalid && (type || hasDm) && duration.trim() !== (profile.conditionDetails?.DM?.years || '')) {
            next = updateConditionDetail(next, 'DM', 'years', duration.trim());
        }
        const nextOtherComp = chosenComps.includes('DM_OTHER') ? otherCompNote.trim() : '';
        if (nextOtherComp !== (profile.conditionDetails?.DM_OTHER?.specificName || '')) {
            next = updateConditionDetail(next, 'DM_OTHER', 'specificName', nextOtherComp);
        }
        onSave(
            next,
            {
                usesDiabetesMeds: usesMeds as 'yes' | 'no' | 'unknown',
                insulinUnknown: insulin === 'unknown',
                diabetesComplicationsStatus: compStatus,
            },
            intent,
        );
    };

    const complicationOptions = DIABETES_COMPLICATIONS.map((c) => ({
        id: c.id,
        label: c.label,
        verify: `pf-cond-${c.id}`,
    }));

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
                <Field label="是否口服糖尿藥物">
                    <ChoiceRows ariaLabel="是否口服糖尿藥物" layout="segments" options={YES_NO_UNKNOWN} value={usesMeds} onChange={setUsesMeds} />
                </Field>
                {usesMeds === 'yes' && (
                    <button
                        type="button"
                        className="profile-directory-row profile-dm-med-entry"
                        data-verify="pf-dm-open-medication"
                        onClick={() => setShowMeds(true)}
                    >
                        <span className="profile-directory-icon profile-tint-purple" aria-hidden="true">
                            <Pill width={24} height={24} strokeWidth={1.8} />
                        </span>
                        <span className="profile-directory-copy">
                            <span className="profile-label">我的藥物</span>
                            <span className="profile-help">
                                {medNames.length > 0 ? `已記錄 ${medNames.length} 種：${medNames.join('、')}` : '尚未記錄，點按新增藥物'}
                            </span>
                        </span>
                        <span className="profile-directory-end">
                            <ChevronRight width={22} height={22} aria-hidden="true" />
                        </span>
                    </button>
                )}
                <Field label="是否打胰島素（糖尿針）">
                    <ChoiceRows ariaLabel="是否打胰島素（糖尿針）" layout="segments" options={YES_NO_UNKNOWN} value={insulin} onChange={setInsulin} />
                </Field>
                <Field label="是否有糖尿病相關併發症">
                    <ChoiceRows
                        ariaLabel="是否有糖尿病相關併發症"
                        layout="segments"
                        options={HAS_NO_UNKNOWN}
                        value={compStatus}
                        onChange={(v) => setCompStatus(v as 'yes' | 'no' | 'unknown')}
                    />
                </Field>
                {compStatus === 'yes' && (
                    <Field label="請選擇相關併發症（可多選）" accessibleLabel="選擇糖尿病相關併發症">
                        <ChipMultiSelect
                            ariaLabel="選擇糖尿病相關併發症"
                            options={complicationOptions}
                            selected={complications}
                            onToggle={toggleComplication}
                        />
                    </Field>
                )}
                {compStatus === 'yes' && complications.includes('DM_OTHER') && (
                    <Field label="其他併發症名稱" hint="如上面沒有列出，可自行填寫。">
                        <TextInput
                            verify="pf-cond-DM_OTHER-input"
                            value={otherCompNote}
                            onChange={(e) => setOtherCompNote(e.target.value)}
                            placeholder="例如：牙周病、冠心病、皮膚反覆感染"
                        />
                    </Field>
                )}
            </FormSectionCard>
            {showMeds && (
                <MedicationPage
                    profile={{ ...profile, medicationDetails: medDetails, medications: medsString }}
                    setProfile={handleMedProfileChange}
                    large={large}
                    onClose={() => setShowMeds(false)}
                    nested
                />
            )}
        </EditorShell>
    );
}
