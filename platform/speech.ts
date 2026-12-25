export type SpeechRecognitionCtor = new () => unknown;

export interface SpeechAdapter {
    getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null;
}

const webSpeechAdapter: SpeechAdapter = {
    getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
        if (typeof window === 'undefined') return null;
        const w = window as unknown as {
            SpeechRecognition?: SpeechRecognitionCtor;
            webkitSpeechRecognition?: SpeechRecognitionCtor;
        };
        return w.SpeechRecognition || w.webkitSpeechRecognition || null;
    },
};

/** Browser constructor only, regardless of the registered adapter (used by the native adapter to prefer Web Speech). */
export function getBrowserSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
    return webSpeechAdapter.getSpeechRecognitionConstructor();
}

let currentSpeech: SpeechAdapter = webSpeechAdapter;

export function registerSpeechAdapter(adapter: SpeechAdapter): void {
    currentSpeech = adapter;
}

export function getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
    return currentSpeech.getSpeechRecognitionConstructor();
}

export function isWebSpeechAvailable(): boolean {
    return getSpeechRecognitionConstructor() !== null;
}

export const speech = {
    getSpeechRecognitionConstructor,
    isWebSpeechAvailable,
};
