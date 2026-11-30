/**
 * Large-font preference. UI only — never part of an AI payload.
 *
 * Normal text is the default; large text only after the user turns it on
 * (R1, 2026-11-30, as the reference).
 *
 * Hotfix (2026-11-30): before R1 the app defaulted to large AND wrote the
 * current value on every load, so dia_large_font === 'true' in a browser that
 * visited before R1 is not a choice the user made. dia_font_v2 marks a value
 * written by the user's own toggle: without it any stored dia_large_font is
 * dropped once and the app starts at normal text; after that the user's
 * choice is kept.
 */
import { STORAGE_KEYS } from './storageKeys';
import { readString, writeString, removeKey } from './storage';

export function loadLargeFontPreference(): boolean {
    try {
        if (readString(STORAGE_KEYS.fontChoice) !== '1') {
            removeKey(STORAGE_KEYS.largeFont);
            writeString(STORAGE_KEYS.fontChoice, '1');
            return false;
        }
        return readString(STORAGE_KEYS.largeFont) === 'true'; // 預設標準字；用戶開啟後才用大字
    } catch {
        return false; // storage unavailable: normal text for this visit
    }
}

/** Called only when the user toggles the size. */
export function persistLargeFontPreference(value: boolean): void {
    try {
        writeString(STORAGE_KEYS.largeFont, String(value));
        writeString(STORAGE_KEYS.fontChoice, '1');
    } catch { /* the choice stays for this visit */ }
}
