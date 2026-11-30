import { useCallback } from 'react';

/**
 * Exit motion for layers that unmount at once (我的 editors and pages, the
 * centred app dialog). The reference animates their exit (framer-motion
 * exit: opacity 0, x 16 / y 24, 200ms cubic-bezier(.4,0,1,1)); ours used to
 * vanish in one frame. On unmount an inert, aria-hidden copy of the layer is
 * left in place with `ds-leave-ghost is-leaving`, CSS plays the exit, and the
 * copy removes itself. No state or behaviour changes; reduced motion skips it.
 */
export function leaveGhost(node: HTMLElement, parent: Node | null, ms = 200): void {
    if (!parent || typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const scrolled: Array<[number, number, number]> = [];
    const all = node.querySelectorAll<HTMLElement>('*');
    all.forEach((el, i) => { if (el.scrollTop || el.scrollLeft) scrolled.push([i, el.scrollTop, el.scrollLeft]); });
    const ghost = node.cloneNode(true) as HTMLElement;
    ghost.classList.add('ds-leave-ghost', 'is-leaving');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.removeAttribute('role');
    ghost.removeAttribute('aria-modal');
    ghost.inert = true;
    for (const el of [ghost, ...Array.from(ghost.querySelectorAll<HTMLElement>('[id], [data-verify]'))]) {
        el.removeAttribute('id');
        el.removeAttribute('data-verify');
    }
    parent.appendChild(ghost);
    if (scrolled.length) {
        const copies = ghost.querySelectorAll<HTMLElement>('*');
        for (const [i, top, left] of scrolled) { const c = copies[i]; if (c) { c.scrollTop = top; c.scrollLeft = left; } }
    }
    window.setTimeout(() => ghost.remove(), ms + 40);
}

/** Ref callback (React 19 ref cleanup) that leaves an exit ghost when the element unmounts. */
export function useLeaveGhost<T extends HTMLElement>(enabled = true, ms = 200) {
    return useCallback((node: T | null) => {
        if (!node || !enabled) return;
        const parent = node.parentNode;
        return () => leaveGhost(node, node.parentNode ?? parent, ms);
    }, [enabled, ms]);
}
