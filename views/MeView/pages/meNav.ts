/** Open a 我的 page from elsewhere (home 今日服藥 → 我的藥物). MeView is kept alive, so it listens; a first visit reads the flag. */
export type MePage = 'medication';
const EVENT = 'dia-open-me-page';
let pending: MePage | null = null;

export function openMePage(page: MePage) {
    pending = page;
    window.dispatchEvent(new CustomEvent<MePage>(EVENT, { detail: page }));
}
export function takePendingMePage(): MePage | null {
    const p = pending;
    pending = null;
    return p;
}
export function onOpenMePage(cb: (page: MePage) => void) {
    const h = (e: Event) => { pending = null; cb((e as CustomEvent<MePage>).detail); };
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
}
