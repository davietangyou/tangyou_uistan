/**
 * First-run setup in the reference app's 5 steps (SetupView): 基本資料 → 糖尿病相關 → 長期疾病 →
 * 家庭照顧支持 → 飲食與運動. Each 下一步 / 返回 / 稍後填寫 saves that step's answers first (as the
 * reference), then records where the setup stands in the UI-only key dia_setup.
 */
import { useRef, useState } from 'react';
import type { UserProfile } from '../../utils/types';
import { loadProfileUi, persistProfileUi, persistSetupState, type ProfileUi, type SetupState } from '../../domain';
import { RxLargeFont } from '../GlucoseView/parts/DeviceModal';
import { flashToast } from '../../components/ui';
import { SetupChrome, type EditorIntent } from './EditorShell';
import { BasicInfoEditor } from './BasicInfoEditor';
import { DiabetesEditor } from './DiabetesEditor';
import { ConditionsEditor } from './ConditionsEditor';
import { CareEditor } from './CareEditor';
import { DietExerciseEditor } from './DietExerciseEditor';

const EDITORS = [BasicInfoEditor, DiabetesEditor, ConditionsEditor, CareEditor, DietExerciseEditor];
export const SETUP_TOTAL = EDITORS.length;
export const SETUP_DONE_TOAST = '首次設定已完成！其餘糖尿病專科用藥清單、飲食運動偏好及就診安排，可隨時在「我的資料」中進一步完善。';

export function SetupFlow({ profile, setProfile, initialStep, isLargeFont, onClose }: {
    profile: UserProfile;
    setProfile: (p: UserProfile) => void;
    initialStep: number;
    isLargeFont?: boolean;
    onClose: (state: SetupState) => void;
}) {
    const [step, setStep] = useState(Math.min(SETUP_TOTAL - 1, Math.max(0, initialStep)));
    const [error, setError] = useState('');
    const [ui, setUi] = useState<ProfileUi>(() => loadProfileUi());
    const action = useRef<EditorIntent>('next');
    const Editor = EDITORS[step];

    const save = (next: UserProfile, uiPatch?: Partial<ProfileUi>) => {
        try {
            setProfile(next);
            if (uiPatch) { const merged = { ...ui, ...uiPatch }; persistProfileUi(merged); setUi(merged); }
            const intent = action.current;
            const state: SetupState = intent === 'exit' ? { step, status: 'later' }
                : step === SETUP_TOTAL - 1 && intent === 'next' ? { step, status: 'complete' }
                : { step: Math.max(0, step + (intent === 'back' ? -1 : 1)), status: 'active' };
            persistSetupState(state);
            setError('');
            if (state.status === 'complete') flashToast(SETUP_DONE_TOAST);
            if (state.status !== 'active') onClose(state);
            else setStep(state.step);
        } catch {
            setError('未能儲存，請檢查瀏覽器儲存空間後再試。');
        }
    };

    return (
        <RxLargeFont.Provider value={!!isLargeFont}>
            <SetupChrome.Provider value={{ step, total: SETUP_TOTAL, error, go: (intent, submit) => { action.current = intent; submit(intent); } }}>
                <Editor key={step} profile={profile} ui={ui} onBack={() => {}} onSave={save} onUpdateProfile={setProfile} />
            </SetupChrome.Provider>
        </RxLargeFont.Provider>
    );
}
