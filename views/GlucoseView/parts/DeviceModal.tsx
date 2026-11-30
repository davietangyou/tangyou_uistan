/**
 * The reference app's DeviceModal API on top of this app's BottomSheet, so the
 * sheets and pickers of the 紀錄 tab keep the native behaviour already built
 * (system back, scrim, drag-to-close, inert page, keyboard insets).
 * placement: sheet (bottom), center (small dialog), chart (full screen).
 */
import React, { createContext, useContext } from "react";
import { BottomSheet } from "../../../components/ui";

export const RxLargeFont = createContext(false);

/** Class list for any .rx root (the page, a sub-page body, a sheet). */
export function useRxClass(extra = "") {
    const lf = useContext(RxLargeFont);
    return `rx${lf ? " rx-lf" : ""}${extra ? ` ${extra}` : ""}`;
}

interface DeviceModalProps {
    open: boolean;
    onClose: () => void;
    label?: string;
    className?: string;
    placement?: "sheet" | "center" | "chart";
    children?: React.ReactNode;
    swipeToDismiss?: boolean;
    autoFocus?: boolean;
    returnFocusRef?: React.RefObject<HTMLElement | null>;
}

export function DeviceModal({ open, onClose, className = "", placement = "sheet", children }: DeviceModalProps) {
    const rx = useRxClass(`rx-modal rx-${placement} device-modal-panel ${className}`);
    return (
        <BottomSheet open={open} onClose={onClose} hideClose className={rx} keepNav={placement !== "chart"}>
            {children}
        </BottomSheet>
    );
}
