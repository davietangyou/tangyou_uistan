/** Large-font preference. Defaults to off (normal text) when nothing is stored; large text only after the user turns it on (R1, 2026-11-30, as the reference). UI only — never part of an AI payload. */
import { STORAGE_KEYS } from './storageKeys';
import { readString, writeString } from './storage';

export function loadLargeFontPreference(): boolean {
    const saved = readString(STORAGE_KEYS.largeFont);
    return saved === 'true'; // 預設標準字；用戶開啟後才用大字
}

export function persistLargeFontPreference(value: boolean): void {
    writeString(STORAGE_KEYS.largeFont, String(value));
}
