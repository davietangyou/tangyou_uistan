/**
 * UI-only persisted state. Kept in their own keys, outside dia_profile, so
 * nothing here can reach a 問 AI request (consult payloads are built from
 * dia_profile / dia_glucose / dia_hba1c / dia_chat_messages only).
 */
import { STORAGE_KEYS } from './storageKeys';
import { readJsonSafe, removeKey, writeJson } from './storage';

export type ClinicStatus = 'scheduled' | 'completed' | 'cancelled';

/** 標記完成 / 取消覆診 for one clinic date. Stored with the date it applies to,
 *  so a new date (saved from the editor) is "scheduled" again automatically. */
interface StoredClinicStatus { date: string; status: Exclude<ClinicStatus, 'scheduled'>; }

export function loadClinicStatus(nextClinicDate: string): ClinicStatus | undefined {
    if (!nextClinicDate) return undefined;
    const s = readJsonSafe<StoredClinicStatus | null>(STORAGE_KEYS.clinicStatus, null);
    if (s && s.date === nextClinicDate && (s.status === 'completed' || s.status === 'cancelled')) return s.status;
    return 'scheduled';
}

export function persistClinicStatus(nextClinicDate: string, status: ClinicStatus): void {
    if (status === 'scheduled' || !nextClinicDate) removeKey(STORAGE_KEYS.clinicStatus);
    else writeJson(STORAGE_KEYS.clinicStatus, { date: nextClinicDate, status });
}

/** Floating voice button offset (px) from its default corner, as dragged. */
export interface MicOffset { x: number; y: number; }

export function loadMicOffset(): MicOffset | null {
    const s = readJsonSafe<MicOffset | null>(STORAGE_KEYS.micPosition, null);
    return s && Number.isFinite(s.x) && Number.isFinite(s.y) ? { x: s.x, y: s.y } : null;
}

export function persistMicOffset(offset: MicOffset): void {
    writeJson(STORAGE_KEYS.micPosition, { x: Math.round(offset.x), y: Math.round(offset.y) });
}

/** First-run setup progress, as the reference app's "setup" record: which of the 5 steps, and
 *  whether it is still running, was left for later (稍後填寫) or completed. */
export interface SetupState { step: number; status: 'active' | 'later' | 'complete'; }

export function loadSetupState(): SetupState | null {
    const s = readJsonSafe<SetupState | null>(STORAGE_KEYS.setup, null);
    if (!s || !['active', 'later', 'complete'].includes(s.status)) return null;
    return { step: Math.min(4, Math.max(0, Number(s.step) || 0)), status: s.status };
}

export function persistSetupState(state: SetupState): void {
    writeJson(STORAGE_KEYS.setup, { step: state.step, status: state.status });
}

/** Answers the reference profile asks for that dia_profile has no field for. Kept here so they
 *  can never reach a 問 AI request; used only to show 我的 summaries / completion and to refill editors. */
export type LivingArrangement = 'with_others' | 'care_home' | 'alone';

export interface ProfileUi {
    usesDiabetesMeds?: 'yes' | 'no' | 'unknown';
    insulinUnknown?: boolean;
    diabetesComplicationsStatus?: 'yes' | 'no' | 'unknown';
    noOtherConditions?: boolean;
    livingArrangement?: LivingArrangement;
}

export function loadProfileUi(): ProfileUi {
    const s = readJsonSafe<ProfileUi | null>(STORAGE_KEYS.profileUi, null);
    return s && typeof s === 'object' ? s : {};
}

export function persistProfileUi(ui: ProfileUi): void {
    writeJson(STORAGE_KEYS.profileUi, ui);
}
