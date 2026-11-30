/**
 * A full-screen page over 我的 (the reference app swaps its page surface; ours lays a page over the tab):
 * portalled into the view layer (so the voice button stays above it), hides the nav, and the system back
 * gesture closes it like the on-screen back button.
 */
import React, { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {overlayRoot} from '../../../components/shell/overlayRoot';
import { RxLargeFont } from '../../GlucoseView/parts/DeviceModal';
import { backFromSubPage, dropSubPage, pushSubPage } from '../../../components/shell/subPageHistory';
import { ViewPaneContext } from '../../../components/shell/viewPane';
import { useLeaveGhost } from '../../../components/shell/leaveGhost';

export interface PageLayerApi { back: () => void }

export function PageLayer({ onClose, className, label, children }: {
    onClose: () => void;
    className?: string;
    label: string;
    children: (api: PageLayerApi) => React.ReactNode;
}) {
    const id = useId();
    const large = useContext(RxLargeFont);
    const pane = useContext(ViewPaneContext);
    const root = useRef<HTMLDivElement>(null);
    const ghost = useLeaveGhost<HTMLDivElement>();
    const setRoot = useCallback((node: HTMLDivElement | null) => { root.current = node; return ghost(node); }, [ghost]);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;

    useEffect(() => {
        pushSubPage(id, () => closeRef.current());
        pane?.setSubPageOpen(id, true);
        return () => {
            dropSubPage(id);
            pane?.setSubPageOpen(id, false);
        };
    }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

    useLayoutEffect(() => {
        root.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }, []);

    const back = () => backFromSubPage(id, () => closeRef.current());
    return createPortal(
        <div ref={setRoot} className={`rx${large ? ' rx-lf' : ''} ds-ref-page-layer ${className || ''}`} role="dialog" aria-modal="true" aria-label={label}>
            {children({ back })}
        </div>,
        pane?.layer ?? overlayRoot(),
    );
}

/** A screen inside a page (藥物詳情, 新增藥物, an 關於 document): the system back gesture returns to the page's first screen. */
export function useNestedBack(active: boolean, onBack: () => void) {
    const id = useId();
    const ref = useRef(onBack);
    ref.current = onBack;
    useEffect(() => {
        if (!active) return;
        pushSubPage(id, () => ref.current());
        return () => dropSubPage(id);
    }, [active, id]);
    return () => backFromSubPage(id, () => ref.current());
}
