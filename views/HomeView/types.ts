import type {GlucoseRecord, HbA1cRecord, View, UserProfile, ConsultStep} from '../../utils/types';

export interface HomeViewProps {
    glucoseRecords: GlucoseRecord[];
    hba1cRecords?: HbA1cRecord[];
    setGlucoseRecords?: (records: GlucoseRecord[]) => void;
    setView: (view: View) => void;
    setConsultStep: (step: ConsultStep) => void;
    profile: UserProfile;
    setProfile: (profile: UserProfile) => void;
    isLargeFont?: boolean;
    setIsLargeFont?: (val: boolean) => void;
}
