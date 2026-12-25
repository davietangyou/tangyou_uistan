import { flushStorage } from '../domain/storage';

export type BackHandler = () => boolean | void;

export interface NavigationAdapter {
    reload(): void;
}

const webNavigationAdapter: NavigationAdapter = {
    reload(): void {
        if (typeof window !== 'undefined') {
            window.location.reload();
        }
    },
};

let currentNavigation: NavigationAdapter = webNavigationAdapter;
const backHandlers: BackHandler[] = [];

export function registerNavigationAdapter(adapter: NavigationAdapter): void {
    currentNavigation = adapter;
}

/**
 * Flush any pending async storage writes before reloading the page,
 * eliminating write-then-reload races on native filesystem drivers.
 */
export async function safeReload(delayMs = 0): Promise<void> {
    try {
        await flushStorage();
    } catch {
        // Proceed with reload even if flush fails so user recovery is never blocked.
    }
    if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    currentNavigation.reload();
}

export function registerBackHandler(handler: BackHandler): () => void {
    backHandlers.push(handler);
    return () => {
        const idx = backHandlers.lastIndexOf(handler);
        if (idx >= 0) backHandlers.splice(idx, 1);
    };
}

export function dispatchBack(): boolean {
    for (let i = backHandlers.length - 1; i >= 0; i--) {
        if (backHandlers[i]() === true) return true;
    }
    return false;
}

export const navigation = {
    safeReload,
    registerBackHandler,
    dispatchBack,
};
