/** One app-level success toast (e.g. after first-run setup closes and home appears). */
import { useEffect, useRef, useState } from 'react';
import { Toast } from './Toast';

const EVENT = 'dia-flash-toast';

export function flashToast(text: string) {
    window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: text }));
}

export function FlashToastHost({ view }: { view?: string } = {}) {
    const [text, setText] = useState<string | null>(null);
    // The page the toast belongs to: it is read after the render that shows the toast, so a toast fired
    // together with a page change (首次設定 → 首頁) belongs to the new page and stays.
    const shownOn = useRef<string | undefined>(undefined);
    useEffect(() => {
        if (text) shownOn.current = view;
    }, [text]);
    // Moving to another page closes it, so a 我的 toast does not sit over 首頁.
    useEffect(() => {
        if (text && shownOn.current !== view) setText(null);
    }, [view]);
    useEffect(() => {
        const on = (e: Event) => setText((e as CustomEvent<string>).detail);
        window.addEventListener(EVENT, on);
        return () => window.removeEventListener(EVENT, on);
    }, []);
    useEffect(() => {
        if (!text) return;
        const t = window.setTimeout(() => setText(null), 4200);
        return () => window.clearTimeout(t);
    }, [text]);
    return text ? <Toast tone="success" className="ds-shell-toast">{text}</Toast> : null;
}
