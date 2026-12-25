import { registerBackHandler } from '../../platform/navigation';
/**
 * System back (Android back gesture / browser back) closes the top sub-page,
 * like a native app (stage S2). One history entry per open sub-page; the app
 * itself still has no URL routing.
 */
interface Entry {
    id: string;
    close: () => void;
    /** Whether window.history.pushState succeeded for this entry. */
    pushed: boolean;
    /** Pending quiet drop; cancelled if the same sub-page re-registers at once (StrictMode re-runs effects). */
    dropTimer?: number;
}

const stack: Entry[] = [];
let ignorePops = 0;
let ignoreResetTimer: number | undefined;
let installed = false;

function scheduleIgnorePop() {
    ignorePops += 1;
    if (ignoreResetTimer !== undefined) window.clearTimeout(ignoreResetTimer);
    ignoreResetTimer = window.setTimeout(() => {
        ignorePops = 0;
        ignoreResetTimer = undefined;
    }, 500);
}

function popBrowserHistoryQuietly() {
    scheduleIgnorePop();
    try {
        window.history.back();
    } catch {
        ignorePops = Math.max(0, ignorePops - 1);
    }
}

function install() {
    if (installed || typeof window === 'undefined') return;
    installed = true;
    window.addEventListener('popstate', () => {
        if (ignorePops > 0) {
            ignorePops -= 1;
            if (ignorePops === 0 && ignoreResetTimer !== undefined) {
                window.clearTimeout(ignoreResetTimer);
                ignoreResetTimer = undefined;
            }
            return;
        }
        const top = stack.pop();
        if (top?.dropTimer !== undefined) {
            window.clearTimeout(top.dropTimer);
            top.dropTimer = undefined;
        }
        top?.close();
    });
    registerBackHandler(() => {
        const top = stack.pop();
        if (!top) return false;
        if (top.dropTimer !== undefined) {
            window.clearTimeout(top.dropTimer);
            top.dropTimer = undefined;
        }
        if (top.pushed) popBrowserHistoryQuietly();
        top.close();
        return true;
    });
}

/** A sub-page became visible: give it a history entry. */
export function pushSubPage(id: string, close: () => void) {
    install();
    const existing = stack.find((e) => e.id === id);
    if (existing) {
        if (existing.dropTimer !== undefined) window.clearTimeout(existing.dropTimer);
        existing.dropTimer = undefined;
        existing.close = close;
        return;
    }
    let pushed = false;
    try {
        window.history.pushState({dsSubPage: id}, '');
        pushed = true;
    } catch {
        /* history unavailable (sandboxed preview): back button still works in-app */
    }
    stack.push({id, close, pushed});
}

/**
 * The hidden review page (App.tsx, ?review_packet=…) replaces the whole normal app, so every open sub-page
 * unmounts and its cleanup schedules a quiet drop. Forget them first, WITHOUT history.back(): otherwise that
 * drop would pop the review entry App just pushed and the review page would close at once. The leftover
 * sub-page history entries stay in the browser history (same URL) and are harmless.
 */
export function forgetAllSubPages() {
    for (const entry of stack) {
        if (entry.dropTimer !== undefined) {
            window.clearTimeout(entry.dropTimer);
            entry.dropTimer = undefined;
        }
    }
    stack.length = 0;
}

/** A sub-page closed by itself (saved, or its page was left): drop its entry quietly. */
export function dropSubPage(id: string) {
    const entry = stack.find((e) => e.id === id);
    if (!entry || entry.dropTimer !== undefined) return;
    entry.dropTimer = window.setTimeout(() => {
        const i = stack.indexOf(entry);
        if (i < 0) return;
        stack.splice(i, 1);
        if (entry.pushed) popBrowserHistoryQuietly();
    }, 0);
}

/** The in-app back button: close immediately and pop its history entry quietly. */
export function backFromSubPage(id: string, close: () => void) {
    const i = stack.findIndex((e) => e.id === id);
    if (i >= 0) {
        const [entry] = stack.splice(i, 1);
        if (entry.dropTimer !== undefined) {
            window.clearTimeout(entry.dropTimer);
            entry.dropTimer = undefined;
        }
        if (entry.pushed) popBrowserHistoryQuietly();
    }
    close();
}
