/**
 * I-04：本地一鍵備份與還原（無賬號防丟 + PDPO DPP6 查閱權）。
 * 所有儲存讀寫均經由 domain/storage.ts，嚴格遵守 source hygiene 與設備偏好隔離。
 */
import { STORAGE_KEYS } from './storageKeys';
import { readJsonSafe, removeKey, writeJson } from './storage';
import { clearSyncTrackingKeys } from './syncStorage';

export const LOCAL_BACKUP_FORMAT = 'tangyou-local-backup-v1' as const;

export interface LocalBackupPayload {
    format: typeof LOCAL_BACKUP_FORMAT;
    exported_at: string;
    app: 'DiaGuide HK';
    data: {
        profile: Record<string, unknown> | null;
        profileUi: Record<string, unknown> | null;
        glucoseRecords: unknown[];
        hba1cRecords: unknown[];
        chatMessages: unknown[];
        clinicStatus: Record<string, unknown> | null;
        setup: Record<string, unknown> | null;
    };
}

export interface LocalBackupSummary {
    exportedAt: string;
    glucoseCount: number;
    hba1cCount: number;
    chatCount: number;
    hasProfile: boolean;
    medicationCount: number;
}

export function buildLocalBackupFilename(now = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    const y = now.getFullYear();
    const m = pad(now.getMonth() + 1);
    const d = pad(now.getDate());
    return `糖友健康紀錄備份_${y}${m}${d}.json`;
}

export function exportLocalBackupPayload(): LocalBackupPayload {
    const profile = readJsonSafe<Record<string, unknown> | null>(STORAGE_KEYS.profile, null);
    const profileUi = readJsonSafe<Record<string, unknown> | null>(STORAGE_KEYS.profileUi, null);
    const glucoseRecords = readJsonSafe<unknown[]>(STORAGE_KEYS.glucose, []);
    const hba1cRecords = readJsonSafe<unknown[]>(STORAGE_KEYS.hba1c, []);
    const chatMessages = readJsonSafe<unknown[]>(STORAGE_KEYS.chatMessages, []);
    const clinicStatus = readJsonSafe<Record<string, unknown> | null>(STORAGE_KEYS.clinicStatus, null);
    const setup = readJsonSafe<Record<string, unknown> | null>(STORAGE_KEYS.setup, null);

    return {
        format: LOCAL_BACKUP_FORMAT,
        exported_at: new Date().toISOString(),
        app: 'DiaGuide HK',
        data: {
            profile: profile && typeof profile === 'object' ? profile : null,
            profileUi: profileUi && typeof profileUi === 'object' ? profileUi : null,
            glucoseRecords: Array.isArray(glucoseRecords) ? glucoseRecords : [],
            hba1cRecords: Array.isArray(hba1cRecords) ? hba1cRecords : [],
            chatMessages: Array.isArray(chatMessages) ? chatMessages : [],
            clinicStatus: clinicStatus && typeof clinicStatus === 'object' ? clinicStatus : null,
            setup: setup && typeof setup === 'object' ? setup : null,
        },
    };
}

export function parseAndValidateLocalBackup(
    rawText: string
): { ok: true; payload: LocalBackupPayload; summary: LocalBackupSummary } | { ok: false; error: string } {
    let parsed: unknown;
    try {
        parsed = JSON.parse(rawText);
    } catch {
        return { ok: false, error: '檔案格式無效，請選擇由糖友導航匯出的 JSON 備份檔案。' };
    }
    if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: '備份檔案內容無效。' };
    }
    const obj = parsed as Record<string, unknown>;
    if (obj.format !== LOCAL_BACKUP_FORMAT || !obj.data || typeof obj.data !== 'object') {
        return { ok: false, error: '這不是糖友導航的備份檔案，或版本不受支援。' };
    }
    const data = obj.data as Record<string, unknown>;
    const glucoseRecords = Array.isArray(data.glucoseRecords) ? data.glucoseRecords : [];
    const hba1cRecords = Array.isArray(data.hba1cRecords) ? data.hba1cRecords : [];
    const chatMessages = Array.isArray(data.chatMessages) ? data.chatMessages : [];
    const profile = data.profile && typeof data.profile === 'object' && !Array.isArray(data.profile)
        ? (data.profile as Record<string, unknown>)
        : null;
    const profileUi = data.profileUi && typeof data.profileUi === 'object' && !Array.isArray(data.profileUi)
        ? (data.profileUi as Record<string, unknown>)
        : null;
    const clinicStatus = data.clinicStatus && typeof data.clinicStatus === 'object' && !Array.isArray(data.clinicStatus)
        ? (data.clinicStatus as Record<string, unknown>)
        : null;
    const setup = data.setup && typeof data.setup === 'object' && !Array.isArray(data.setup)
        ? (data.setup as Record<string, unknown>)
        : null;

    const medArr = profile && Array.isArray(profile.medicationDetails) ? profile.medicationDetails : [];
    const hasProfile = Boolean(
        profile &&
            ((typeof profile.name === 'string' && profile.name.trim()) ||
                (typeof profile.age === 'string' && profile.age.trim()) ||
                (typeof profile.gender === 'string' && profile.gender.trim()) ||
                medArr.length > 0)
    );

    const payload: LocalBackupPayload = {
        format: LOCAL_BACKUP_FORMAT,
        exported_at: typeof obj.exported_at === 'string' ? obj.exported_at : new Date().toISOString(),
        app: 'DiaGuide HK',
        data: {
            profile,
            profileUi,
            glucoseRecords,
            hba1cRecords,
            chatMessages,
            clinicStatus,
            setup,
        },
    };

    return {
        ok: true,
        payload,
        summary: {
            exportedAt: payload.exported_at,
            glucoseCount: glucoseRecords.length,
            hba1cCount: hba1cRecords.length,
            chatCount: chatMessages.length,
            hasProfile,
            medicationCount: medArr.length,
        },
    };
}

export function restoreLocalBackup(payload: LocalBackupPayload): void {
    const { data } = payload;
    if (data.profile) writeJson(STORAGE_KEYS.profile, data.profile);
    else removeKey(STORAGE_KEYS.profile);

    if (data.profileUi) writeJson(STORAGE_KEYS.profileUi, data.profileUi);
    else removeKey(STORAGE_KEYS.profileUi);

    writeJson(STORAGE_KEYS.glucose, data.glucoseRecords);
    writeJson(STORAGE_KEYS.hba1c, data.hba1cRecords);
    writeJson(STORAGE_KEYS.chatMessages, data.chatMessages);

    if (data.clinicStatus) writeJson(STORAGE_KEYS.clinicStatus, data.clinicStatus);
    else removeKey(STORAGE_KEYS.clinicStatus);

    if (data.setup) writeJson(STORAGE_KEYS.setup, data.setup);
    else writeJson(STORAGE_KEYS.setup, { step: 0, status: 'later' });

    // 清除舊的本地同步追蹤鍵（保留 ty_device_id 與字號等設備偏好）
    clearSyncTrackingKeys();
}
