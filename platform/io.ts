export interface SharePayload {
    title?: string;
    text?: string;
    url?: string;
}

export interface ShareFilePayload {
    filename: string;
    content: string;
    mimeType?: string;
    title?: string;
    text?: string;
}

/**
 * shared: the system share sheet was opened and finished.
 * cancelled: the user dismissed the share sheet (caller should not fall back to download).
 * unavailable: file sharing is not supported here, or failed for a reason other than cancel.
 */
export type ShareFileOutcome = 'shared' | 'cancelled' | 'unavailable';

export interface IoAdapter {
    copyText(text: string): Promise<boolean>;
    share(data: SharePayload): Promise<boolean>;
    shareFile(payload: ShareFilePayload): Promise<ShareFileOutcome>;
    saveTextFile(filename: string, content: string, mimeType?: string): Promise<void>;
    printReport(): Promise<void>;
}

export const webIoAdapter: IoAdapter = {
    async copyText(text: string): Promise<boolean> {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch {
                // Fall through to legacy textarea copy.
            }
        }
        if (typeof document === 'undefined') return false;
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch {
            ok = false;
        }
        document.body.removeChild(ta);
        return ok;
    },
    async share(data: SharePayload): Promise<boolean> {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            await navigator.share(data);
            return true;
        }
        return false;
    },
    // Moved verbatim from LocalBackupCard so the web export path behaves exactly as before.
    async shareFile(payload: ShareFilePayload): Promise<ShareFileOutcome> {
        const mimeType = payload.mimeType ?? 'application/json';
        const blob = new Blob([payload.content], { type: `${mimeType};charset=utf-8` });
        const nav = navigator as Navigator & {
            canShare?: (data?: ShareData) => boolean;
        };
        try {
            const file = new File([blob], payload.filename, { type: mimeType });
            if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
                await nav.share({
                    title: payload.title,
                    text: payload.text,
                    files: [file],
                });
                return 'shared';
            }
        } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') return 'cancelled';
        }
        return 'unavailable';
    },
    async saveTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): Promise<void> {
        if (typeof document === 'undefined') return;
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    async printReport(): Promise<void> {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
            window.print();
        }
    },
};

let currentIo: IoAdapter = webIoAdapter;

export function registerIoAdapter(adapter: IoAdapter): void {
    currentIo = adapter;
}

export function copyText(text: string): Promise<boolean> {
    return currentIo.copyText(text);
}

export function share(data: SharePayload): Promise<boolean> {
    return currentIo.share(data);
}

export function shareFile(payload: ShareFilePayload): Promise<ShareFileOutcome> {
    return currentIo.shareFile(payload);
}

export function saveTextFile(filename: string, content: string, mimeType?: string): Promise<void> {
    return currentIo.saveTextFile(filename, content, mimeType);
}

export function printReport(): Promise<void> {
    return currentIo.printReport();
}

export const io = {
    copyText,
    share,
    shareFile,
    saveTextFile,
    printReport,
};
