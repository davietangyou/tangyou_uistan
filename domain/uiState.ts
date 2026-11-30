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
