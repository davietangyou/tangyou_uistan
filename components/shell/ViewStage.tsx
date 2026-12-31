import React, {useCallback, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {View} from '../../utils/types';
import {ViewActiveContext, ViewPaneContext, type ViewPaneApi} from './viewPane';

/**
 * Page stage (stage S2): how the bottom-nav pages live.
 *
 * Kept alive (user decision 2026-11-27): 問 AI, 問題紀錄, 個人檔案. Once
 * visited they stay mounted, so an AI reply, an AI 總結 or a medicine scan that
 * is still running keeps going while the user looks at another tab.
 *
 * While a kept-alive page is not shown, its DOM is parked outside the
 * document (not merely hidden). Its fields therefore stop being voice targets
 * (useSpeechFocus checks document.body.contains), cannot be focused or found,
 * and the document only ever contains the page the user is looking at — the
 * same as before, when leaving a page unmounted it.
 *
 * Mounted fresh on every visit, as before: 首頁 (the live clock and the 改期
 * draft are computed on mount) and 首次設定.
 *
 * 血糖紀錄 is kept alive like 問 AI (D6): remounting the overview and chart on
 * every tab tap blocked the first frame of the tab fade (~140ms of main-thread
 * work at 4× CPU). Suggested 測量時段 still computes when the entry form opens,
 * not when the tab mounts. An idle pre-warm (ViewRouter) can park the page
 * before the first 紀錄 tap so that tap is a show, not a mount.
 */
const KEEP_ALIVE: ReadonlySet<View> = new Set([View.Consult, View.SavedQuestions, View.Me, View.Glucose]);

export function isKeptAlive(view: View): boolean {
    return KEEP_ALIVE.has(view);
}

/** Pane contents: the page body plus a layer for its sub-pages. */
function PaneInner({children}: {children: React.ReactNode}) {
    const [layer, setLayer] = useState<HTMLElement | null>(null);
    const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set());
    const setSubPageOpen = useCallback((id: string, open: boolean) => {
        setOpenIds((prev) => {
            if (prev.has(id) === open) return prev;
            const next = new Set(prev);
            if (open) next.add(id); else next.delete(id);
            return next;
        });
    }, []);
    const api = useMemo<ViewPaneApi>(() => ({layer, setSubPageOpen}), [layer, setSubPageOpen]);
    const covered = openIds.size > 0;

    return (
        <ViewPaneContext.Provider value={api}>
            <div className="ds-view-body" inert={covered || undefined} aria-hidden={covered || undefined}>
                {children}
            </div>
            <div className="ds-subpage-layer" ref={setLayer} />
        </ViewPaneContext.Provider>
    );
}

/** A page that is mounted only while shown (unchanged lifecycle). */
function FreshPane({children}: {children: React.ReactNode}) {
    return (
        <div className="ds-view-pane">
            <PaneInner>{children}</PaneInner>
        </div>
    );
}

/** Off-screen, in-document parking lot used to pre-layout 紀錄 (D6). */
function viewPark(): HTMLElement {
    const existing = document.querySelector('.ds-view-park');
    if (existing instanceof HTMLElement) return existing;
    const el = document.createElement('div');
    el.className = 'ds-view-park';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    return el;
}

/** A page that stays mounted; its DOM moves between the stage and a parking spot. */
/**
 * Skip re-rendering parked (inactive) tabs while they remain off-document.
 * Allows the initial mount, the active->inactive cleanup render, and all active renders.
 */
const FreezeWhenParked = React.memo(
    function FreezeWhenParked({active: _active, children}: {active: boolean; children: React.ReactNode}) {
        return <>{children}</>;
    },
    (prev, next) => !prev.active && !next.active,
);

function KeptPane({active, children, prelayout = false}: {active: boolean; children: React.ReactNode; prelayout?: boolean}) {
    const [host] = useState(() => {
        const el = document.createElement('div');
        el.className = 'ds-view-pane';
        return el;
    });
    const slotRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const slot = slotRef.current;
        if (!slot) return;
        host.inert = !active;
        if (active) {
            if (host.parentNode !== slot) slot.appendChild(host);
        } else if (prelayout) {
            const park = viewPark();
            if (host.parentNode !== park) park.appendChild(host);
        } else if (host.parentNode) {
            host.parentNode.removeChild(host);
        }
    }, [active, host, prelayout]);

    useLayoutEffect(() => () => {
        host.parentNode?.removeChild(host);
    }, [host]);

    return (
        <>
            {/* The slot re-enters display each time the page is shown, which replays the tab fade. */}
            <div ref={slotRef} className="ds-view-slot" hidden={!active} />
            {createPortal(
                <ViewActiveContext.Provider value={active}>
                    <FreezeWhenParked active={active}>
                        <PaneInner>{children}</PaneInner>
                    </FreezeWhenParked>
                </ViewActiveContext.Provider>,
                host,
            )}
        </>
    );
}

export interface ViewStageProps {
    view: View;
    /** Renders the page for a view (the same element ViewRouter rendered before). */
    renderView: (view: View) => React.ReactNode;
    /** Kept-alive pages to park (off-document) before the user first opens them. */
    prewarm?: readonly View[];
}

/** Bottom-nav order, for the direction of a tab change (首次設定 has none). */
const TAB_ORDER: readonly View[] = [View.Home, View.Glucose, View.Consult, View.SavedQuestions, View.Me];

/**
 * Consolidation (motion): the arriving page drifts in from the side of the
 * tab that was tapped (12px, the same 240ms arrival), so moving right along
 * the nav feels like moving right. Written to <html data-tab-dir> before paint.
 */
function useTabDirection(view: View) {
    const prevRef = useRef<View>(view);
    useLayoutEffect(() => {
        const from = TAB_ORDER.indexOf(prevRef.current);
        const to = TAB_ORDER.indexOf(view);
        const root = document.documentElement;
        if (from >= 0 && to >= 0 && from !== to) root.dataset.tabDir = to > from ? 'fwd' : 'back';
        else delete root.dataset.tabDir;
        prevRef.current = view;
    }, [view]);
}

export function ViewStage({view, renderView, prewarm}: ViewStageProps) {
    useTabDirection(view);
    // Kept-alive pages visited so far, in first-visit order (stable slots).
    const visitedRef = useRef<View[]>([]);
    if (isKeptAlive(view) && !visitedRef.current.includes(view)) {
        visitedRef.current = [...visitedRef.current, view];
    }
    if (prewarm) {
        for (const v of prewarm) {
            if (isKeptAlive(v) && !visitedRef.current.includes(v)) {
                visitedRef.current = [...visitedRef.current, v];
            }
        }
    }

    return (
        <>
            {!isKeptAlive(view) && <FreshPane key={view}>{renderView(view)}</FreshPane>}
            {visitedRef.current.map((v) => (
                <KeptPane key={v} active={v === view} prelayout={v === View.Glucose}>
                    {renderView(v)}
                </KeptPane>
            ))}
        </>
    );
}
