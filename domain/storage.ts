/**
 * Single access path for persisted client data.
 * Default Web driver delegates directly to localStorage (zero migration for existing dia_* data).
 * Native shells can inject an async-persisted driver via registerStorageDriver() before mount.
 */
import { STORAGE_KEYS } from './storageKeys';

export { STORAGE_KEYS };
export type { StorageKey } from './storageKeys';

export interface StorageDriver {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
    clear(): void;
    listKeys(): string[];
    hydrate?(): Promise<void>;
    flush?(): Promise<void>;
}

const webLocalStorageDriver: StorageDriver = {
    getItem(key: string): string | null {
        return localStorage.getItem(key);
    },
    setItem(key: string, value: string): void {
        localStorage.setItem(key, value);
    },
    removeItem(key: string): void {
        localStorage.removeItem(key);
    },
    clear(): void {
        localStorage.clear();
    },
    listKeys(): string[] {
        const out: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k) out.push(k);
        }
        return out;
    },
};

let activeDriver: StorageDriver = webLocalStorageDriver;

export function registerStorageDriver(driver: StorageDriver): void {
    activeDriver = driver;
}

export async function hydrateStorage(): Promise<void> {
    if (activeDriver.hydrate) {
        await activeDriver.hydrate();
    }
}

export async function flushStorage(): Promise<void> {
    if (activeDriver.flush) {
        await activeDriver.flush();
    }
}

export function readString(key: string): string | null {
    return activeDriver.getItem(key);
}

export function writeString(key: string, value: string): void {
    activeDriver.setItem(key, value);
}

export function removeKey(key: string): void {
    activeDriver.removeItem(key);
}

/** Parse JSON or return fallback. Throws if the stored value is invalid JSON (legacy glucose/profile behavior). */
export function readJson<T>(key: string, fallback: T): T {
    const raw = activeDriver.getItem(key);
    if (raw == null || raw === '') return fallback;
    return JSON.parse(raw) as T;
}

/** Parse JSON, returning fallback on missing data or parse errors. */
export function readJsonSafe<T>(key: string, fallback: T, onError?: (error: unknown) => void): T {
    const raw = activeDriver.getItem(key);
    if (!raw) return fallback;
    try {
        return JSON.parse(raw) as T;
    } catch (error) {
        onError?.(error);
        return fallback;
    }
}

export function writeJson(key: string, value: unknown): void {
    activeDriver.setItem(key, JSON.stringify(value));
}

export function clearAllStorage(): void {
    activeDriver.clear();
}

/** All persisted key names (data epoch wipe). */
export function listKeys(): string[] {
    return activeDriver.listKeys();
}

/** Clears this tab's sessionStorage (data epoch wipe; the app stores nothing there today). */
export function clearSession(): void {
    sessionStorage.clear();
}

export const storage = {
    keys: STORAGE_KEYS,
    readString,
    writeString,
    removeKey,
    readJson,
    readJsonSafe,
    writeJson,
    clearAll: clearAllStorage,
    registerDriver: registerStorageDriver,
    hydrate: hydrateStorage,
    flush: flushStorage,
};
