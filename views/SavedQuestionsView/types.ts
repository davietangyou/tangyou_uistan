import type {GlucoseRecord, HbA1cRecord, UserProfile, View} from '../../utils/types';

export interface SavedQuestionsViewProps {
    profile: UserProfile;
    setProfile: (profile: UserProfile) => void;
    setView: (view: View) => void;
    glucoseRecords?: GlucoseRecord[];
    hba1cRecords?: HbA1cRecord[];
    isLargeFont?: boolean;
}
