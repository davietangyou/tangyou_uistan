/** One app-level success toast (e.g. after first-run setup closes and home appears). */
import { useEffect, useState } from 'react';
import { Toast } from './Toast';

const EVENT = 'dia-flash-toast';

export function flashToast(text: string) {
    window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: text }));
}

export function FlashToastHost() {
    const [text, setText] = useState<string | null>(null);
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
