/**
 * Saved-question and next-clinic-list updates. Pure functions over UserProfile.
 */
import type { UserProfile } from '../utils/types';

export function toggleNextClinicQuestionOnProfile(profile: UserProfile, qText: string): UserProfile {
    const savedQuestions = profile.savedDoctorQuestions || [];
    const nextClinicQuestions = profile.nextClinicQuestions || [];
    const trimmed = qText.trim();
    if (!trimmed) return profile;
    const exists = nextClinicQuestions.some(item => item.trim() === trimmed);
    const updatedNext = exists
        ? nextClinicQuestions.filter(item => item.trim() !== trimmed)
        : [...nextClinicQuestions, trimmed];
    // 無論加入或移出覆診清單，都確保題目存在於 savedDoctorQuestions，避免移出後消失或無法編輯
    const inSaved = savedQuestions.some(item => item.trim() === trimmed);
    const updatedSaved = inSaved ? savedQuestions : [trimmed, ...savedQuestions];
    return {
        ...profile,
        savedDoctorQuestions: updatedSaved,
        nextClinicQuestions: updatedNext
    };
}

export function addSavedDoctorQuestion(profile: UserProfile, text: string): UserProfile | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const savedQuestions = profile.savedDoctorQuestions || [];
    if (savedQuestions.some(item => item.trim() === trimmed)) {
        return profile;
    }
    const updated = [trimmed, ...savedQuestions];
    return {
        ...profile,
        savedDoctorQuestions: updated
    };
}

export function deleteSavedDoctorQuestion(profile: UserProfile, indexToDelete: number): UserProfile {
    const savedQuestions = profile.savedDoctorQuestions || [];
    const nextClinicQuestions = profile.nextClinicQuestions || [];
    const deletedText = savedQuestions[indexToDelete];
    if (deletedText === undefined) return profile;
    const updated = savedQuestions.filter((_, idx) => idx !== indexToDelete);
    // 若該問題也在下次問診清單中，同時移除
    const updatedNext = nextClinicQuestions.filter(item => item.trim() !== deletedText.trim());
    return {
        ...profile,
        savedDoctorQuestions: updated,
        nextClinicQuestions: updatedNext
    };
}

export function deleteQuestionByText(profile: UserProfile, qText: string): UserProfile {
    const trimmed = qText.trim();
    const savedQuestions = profile.savedDoctorQuestions || [];
    const nextClinicQuestions = profile.nextClinicQuestions || [];
    return {
        ...profile,
        savedDoctorQuestions: savedQuestions.filter(item => item.trim() !== trimmed),
        nextClinicQuestions: nextClinicQuestions.filter(item => item.trim() !== trimmed)
    };
}

export function editSavedDoctorQuestion(profile: UserProfile, editingIndex: number, editingText: string): UserProfile | null {
    if (!editingText.trim()) return null;
    const savedQuestions = profile.savedDoctorQuestions || [];
    const nextClinicQuestions = profile.nextClinicQuestions || [];
    const oldText = savedQuestions[editingIndex];
    if (oldText === undefined) return null;
    const newText = editingText.trim();
    const updated = [...savedQuestions];
    updated[editingIndex] = newText;

    // 若在下次問診清單中，也同步更新
    const updatedNext = nextClinicQuestions.map(item => item.trim() === oldText.trim() ? newText : item);

    return {
        ...profile,
        savedDoctorQuestions: updated,
        nextClinicQuestions: updatedNext
    };
}

export function editQuestionByText(profile: UserProfile, oldText: string, editingText: string): UserProfile | null {
    const newText = editingText.trim();
    const oldTrimmed = oldText.trim();
    if (!newText || !oldTrimmed) return null;
    const savedQuestions = profile.savedDoctorQuestions || [];
    const nextClinicQuestions = profile.nextClinicQuestions || [];
    const inSaved = savedQuestions.some(item => item.trim() === oldTrimmed);
    const updatedSaved = inSaved
        ? savedQuestions.map(item => item.trim() === oldTrimmed ? newText : item)
        : [newText, ...savedQuestions];
    const updatedNext = nextClinicQuestions.map(item => item.trim() === oldTrimmed ? newText : item);
    return {
        ...profile,
        savedDoctorQuestions: updatedSaved,
        nextClinicQuestions: updatedNext
    };
}

export function saveNextClinicDate(profile: UserProfile, nextClinicDate: string): UserProfile {
    return {
        ...profile,
        nextClinicDate
    };
}

/**
 * Save the next-clinic date together with the optional time and location.
 * nextClinicDate keeps exactly the meaning of saveNextClinicDate; the two
 * optional fields are written only when non-empty and removed when cleared,
 * so a profile that never used them keeps its previous shape.
 */
export function saveNextClinicDetails(
    profile: UserProfile,
    details: { date: string; time?: string; location?: string }
): UserProfile {
    const next: UserProfile = { ...saveNextClinicDate(profile, details.date) };
    const time = (details.time || '').trim();
    const location = (details.location || '').trim();
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) next.nextClinicTime = time;
    else delete next.nextClinicTime;
    if (location) next.nextClinicLocation = location.slice(0, 80);
    else delete next.nextClinicLocation;
    return next;
}

export function addNextClinicQuestion(profile: UserProfile, text: string): UserProfile | null {
    const q = text.trim();
    if (!q) return null;
    const savedQuestions = profile.savedDoctorQuestions || [];
    const nextClinicQuestions = profile.nextClinicQuestions || [];
    const alreadyInNext = nextClinicQuestions.some(item => item.trim() === q);
    const updatedNext = alreadyInNext ? nextClinicQuestions : [q, ...nextClinicQuestions];
    // 若全部保存中沒有，也自動加入保存清單
    const alreadyInSaved = savedQuestions.some(item => item.trim() === q);
    const updatedSaved = alreadyInSaved ? savedQuestions : [q, ...savedQuestions];
    return {
        ...profile,
        nextClinicQuestions: updatedNext,
        savedDoctorQuestions: updatedSaved
    };
}

/**
 * Clear current clinic visit questions after a visit is finished.
 * By default (clearAllSaved = false), questions that were in nextClinicQuestions
 * are removed from both nextClinicQuestions and savedDoctorQuestions (so they don't
 * bounce back into the general saved list), while un-selected saved questions stay preserved.
 */
export function completeClinicVisitQuestions(
    profile: UserProfile,
    options: { clearAllSaved?: boolean } = {}
): UserProfile {
    const { clearAllSaved = false } = options;
    if (clearAllSaved) {
        return {
            ...profile,
            nextClinicQuestions: [],
            savedDoctorQuestions: [],
        };
    }

    const clinicSet = new Set(
        (profile.nextClinicQuestions || []).map((q) => q.trim()).filter(Boolean)
    );
    const remainingSaved = (profile.savedDoctorQuestions || []).filter(
        (q) => !clinicSet.has(q.trim())
    );

    return {
        ...profile,
        nextClinicQuestions: [],
        savedDoctorQuestions: remainingSaved,
    };
}
