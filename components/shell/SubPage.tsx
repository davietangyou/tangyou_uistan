import React, {useContext, useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {uiIcons} from '../ui/icons';
import {ViewActiveContext, ViewPaneContext} from './viewPane';
import {backFromSubPage, dropSubPage, pushSubPage} from './subPageHistory';

/**
 * Sub-page (stage S2): "one step in". Swaps in and out instantly, as the
 * reference's record entry pages do (D4 frame recordings), hides the bottom nav, has one way
 * back (round back button, system back gesture), starts at the top, and
 * returns focus to whatever opened it.
 *
 * It is only a container: whatever it shows is the same component state and
 * the same handlers the page used before (no new View, no new setView call).
 * It portals into its page's layer, so it parks together with a kept-alive page.
 */
export interface SubPageProps {
    open: boolean;
    title: React.ReactNode;
    onBack: () => void;
    children: React.ReactNode;
    /** Pinned action bar (e.g. 儲存 / 稍後填寫). */
    footer?: React.ReactNode;
    /** Optional line above the title (e.g. progress). */
    eyebrow?: React.ReactNode;
    backLabel?: string;
    className?: string;
    /** Keep children mounted while closed (D6: first 記錄血糖 open is a show, not a mount). */
    keepMounted?: boolean;
}

export function SubPage({open, title, onBack, children, footer, eyebrow, backLabel = '返回', className, keepMounted = false}: SubPageProps) {
    const pane = useContext(ViewPaneContext);
    const active = useContext(ViewActiveContext);
    const id = useId();
    const titleId = `${id}-title`;
    const [rendered, setRendered] = useState(open || keepMounted);
    const openerRef = useRef<HTMLElement | null>(null);
    const scrollerRef = useRef<HTMLDivElement>(null);
    const backRef = useRef<HTMLButtonElement>(null);
    const onBackRef = useRef(onBack);
    onBackRef.current = onBack;

    const shown = open && active;

    // Mount / exit. keepMounted parks the page hidden instead of unmounting it.
    useLayoutEffect(() => {
        if (open || keepMounted) {
            if (open && !rendered) openerRef.current = document.activeElement as HTMLElement | null;
            setRendered(true);
        } else if (rendered) {
            setRendered(false);
        }
        if (open) return;
        // Focus goes back once the page behind is live again (no longer inert).
        const opener = openerRef.current;
        if (!opener) return;
        const f = requestAnimationFrame(() => {
            if (document.body.contains(opener)) opener.focus({preventScroll: true});
        });
        return () => cancelAnimationFrame(f);
    }, [open, keepMounted]); // eslint-disable-line react-hooks/exhaustive-deps

    // Start at the top; put focus on the way back.
    useLayoutEffect(() => {
        if (!open || !rendered) return;
        scrollerRef.current?.scrollTo(0, 0);
        backRef.current?.focus({preventScroll: true});
    }, [open, rendered]);

    // Tell the pane (covers the page, hides the nav) and the system back stack.
    useEffect(() => {
        pane?.setSubPageOpen(id, shown);
        if (!shown) return;
        pushSubPage(id, () => onBackRef.current());
        return () => {
            pane?.setSubPageOpen(id, false);
            dropSubPage(id);
        };
    }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

    // The nav goes and comes back in the same frame as the page (the reference
    // has no nav slide around its record pages): data-nav-snap turns the nav's
    // transition off for the frame the flag flips.
    useLayoutEffect(() => {
        if (!shown) return;
        const root = document.documentElement;
        const snap = () => {
            root.dataset.navSnap = '';
            requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset.navSnap));
        };
        const n = Number(root.dataset.subpages || '0') + 1;
        snap();
        root.dataset.subpages = String(n);
        return () => {
            const m = Number(root.dataset.subpages || '1') - 1;
            snap();
            if (m > 0) root.dataset.subpages = String(m);
            else delete root.dataset.subpages;
        };
    }, [shown]);

    if (!rendered || !pane?.layer) return null;
    const BackIcon = uiIcons.back;

    return createPortal(
        <section
            className={`ds-root ds-subpage${className ? ` ${className}` : ''}`}
            role="region"
            aria-labelledby={titleId}
            hidden={shown ? undefined : true}
            inert={shown ? undefined : true}
            aria-hidden={shown ? undefined : true}
        >
            <div className="ds-subpage-scroller" ref={scrollerRef}>
                <header className="ds-subpage-header">
                    <button
                        ref={backRef}
                        type="button"
                        className="ds-subpage-back ds-control"
                        aria-label={backLabel}
                        onClick={() => backFromSubPage(id, () => onBackRef.current())}
                    >
                        <BackIcon size={26} strokeWidth={2} aria-hidden />
                    </button>
                    <div className="ds-subpage-heading">
                        {eyebrow && <div className="ds-subpage-eyebrow t-caption">{eyebrow}</div>}
                        <h2 id={titleId} className="ds-subpage-title">{title}</h2>
                    </div>
                </header>
                <div className="ds-subpage-body">{children}</div>
            </div>
            {footer && <div className="ds-subpage-footer">{footer}</div>}
        </section>,
        pane.layer,
    );
}
