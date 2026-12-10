import type { UserProfile } from '../../utils/types';
import type { ProfileUi } from '../../domain/uiState';
import type { EditorIntent } from './EditorShell';

/** Every editor keeps a draft and hands back the whole next profile on 儲存 / 下一步. */
export interface EditorProps {
    profile: UserProfile;
    ui: ProfileUi;
    onBack: () => void;
    onSave: (next: UserProfile, ui?: Partial<ProfileUi>, intent?: EditorIntent) => void;
    onUpdateProfile?: (next: UserProfile) => void;
}
