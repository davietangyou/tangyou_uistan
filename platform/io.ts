export interface SharePayload {
    title?: string;
    text?: string;
    url?: string;
}

export interface IoAdapter {
    copyText(text: string): Promise<boolean>;
    share(data: SharePayload): Promise<boolean>;
    saveTextFile(filename: string, content: string, mimeType?: string): Promise<void>;
    printReport(): Promise<void>;
}

const webIoAdapter: IoAdapter = {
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

export function saveTextFile(filename: string, content: string, mimeType?: string): Promise<void> {
    return currentIo.saveTextFile(filename, content, mimeType);
}

export function printReport(): Promise<void> {
    return currentIo.printReport();
}

export const io = {
    copyText,
    share,
    saveTextFile,
    printReport,
};
