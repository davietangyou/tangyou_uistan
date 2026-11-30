import { useCallback } from 'react';

/**
 * Exit motion for layers that unmount at once (我的 editors and pages, the
 * centred app dialog). The reference animates their exit (framer-motion
 * exit: opacity 0, x 16 / y 24, 200ms cubic-bezier(.4,0,1,1)); ours used to
 * vanish in one frame. On unmount an inert, aria-hidden copy of the layer is
 * left in place with `ds-leave-ghost is-leaving`, CSS plays the exit, and the
 * copy removes itself. No state or behaviour changes; reduced motion skips it.
 */
export function leaveGhost(node: HTMLElement, parent: Node | null, ms = 200, opts: { before?: boolean; className?: string } = {}): void {
    if (!parent || typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const scrolled: Array<[number, number, number]> = [];
    const all = node.querySelectorAll<HTMLElement>('*');
    all.forEach((el, i) => { if (el.scrollTop || el.scrollLeft) scrolled.push([i, el.scrollTop, el.scrollLeft]); });
    const ghost = node.cloneNode(true) as HTMLElement;
    ghost.classList.add('ds-leave-ghost', 'is-leaving');
    if (opts.className) ghost.classList.add(opts.className);
    ghost.setAttribute('aria-hidden', 'true');
    ghost.removeAttribute('role');
    ghost.removeAttribute('aria-modal');
    ghost.inert = true;
    for (const el of [ghost, ...Array.from(ghost.querySelectorAll<HTMLElement>('[id], [data-verify]'))]) {
        el.removeAttribute('id');
        el.removeAttribute('data-verify');
    }
    // Cloned radios that keep their group name join the live group and uncheck the
    // real choice (性別 / 公斤 showed nothing selected); the copy belongs to no group or form.
    for (const el of Array.from(ghost.querySelectorAll<HTMLElement>('input, select, textarea, button'))) {
        el.removeAttribute('name');
        el.removeAttribute('form');
    }
    if (opts.before && node.parentNode === parent) parent.insertBefore(ghost, node);
    else parent.appendChild(ghost);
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
        const born = performance.now();
        // A layer that unmounts while its own 240ms entrance is still running is being
        // re-mounted (the portal moving into the pane layer on first open), not closed.
        return () => { if (performance.now() - born >= 300) leaveGhost(node, node.parentNode ?? parent, ms); };
    }, [enabled, ms]);
}
