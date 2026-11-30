/**
 * One-time local data wipe (Davie, 2026-11-30 23:02 UTC+8).
 *
 * Every browser starts this build from empty local data: when dia_epoch is
 * missing or differs from DATA_EPOCH, every dia_* localStorage key is
 * removed, sessionStorage is cleared, and any Cache Storage / IndexedDB /
 * service worker on this origin is dropped (the app uses none today; this is
 * defensive). Then the marker is written, so later loads keep the user's data.
 * Runs before React renders, so the app reads the empty storage and shows the
 * first-run welcome at normal text.
 *
 * UI only: the marker is never read when building 問 AI requests.
 * To wipe again in a future build, change DATA_EPOCH.
 */
import { STORAGE_KEYS } from './storageKeys';
import { readString, writeString, removeKey, listKeys, clearSession } from './storage';

export const DATA_EPOCH = '2026-11-30b';

/** Returns true when it wiped. */
export function applyDataEpoch(): boolean {
    try {
        if (readString(STORAGE_KEYS.dataEpoch) === DATA_EPOCH) return false;
    } catch {
        return false; // storage unavailable: nothing persisted to wipe
    }
    try {
        listKeys().filter((k) => k.startsWith('dia_')).forEach(removeKey);
    } catch { /* keep going */ }
    try { clearSession(); } catch { /* unavailable */ }
    void dropOriginCaches();
    try { writeString(STORAGE_KEYS.dataEpoch, DATA_EPOCH); } catch { /* next load tries again */ }
    return true;
}

async function dropOriginCaches(): Promise<void> {
    try {
        if ('caches' in window) {
            for (const name of await caches.keys()) await caches.delete(name);
        }
    } catch { /* unavailable */ }
    try {
        const regs = await navigator.serviceWorker?.getRegistrations?.();
        for (const r of regs || []) await r.unregister();
    } catch { /* unavailable */ }
    try {
        const idb = indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> };
        for (const db of (await idb.databases?.()) || []) if (db.name) idb.deleteDatabase(db.name);
    } catch { /* unavailable */ }
}
