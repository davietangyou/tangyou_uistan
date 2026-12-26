import {transcribeAudio} from './geminiService';

export interface SpeechService {
    start: () => void;
    stop: () => void;
    isSupported: boolean;
}

export interface SpeechCallbacks {
    onResult: (text: string, audioBlob: Blob) => void;
    onStart: () => void;
    onProcessing?: () => void;
    onEnd: () => void;
    onError: (error: any) => void;
}

/** 按下停止後，若遲遲收不到錄音結束事件，最多等這麼久就強制收尾回到待機。 */
const STOP_FALLBACK_MS = 15000;

type Phase = 'idle' | 'starting' | 'listening' | 'stopping' | 'processing';

/**
 * 創建語音識別服務實例
 * 使用 MediaRecorder 錄製音訊，並通過 Google Gemini API 進行語音轉文字
 *
 * 狀態：idle → starting（等待麥克風）→ listening → stopping（已按停止）→ processing（轉寫中）→ idle。
 * 同一時間只允許一次錄音；每次錄音有自己的序號，被取消或被取代的舊一次，其遲到的回呼不會改動狀態。
 */
export function createSpeechService(callbacks: SpeechCallbacks): SpeechService {
    let mediaRecorder: MediaRecorder | null = null;
    let audioChunks: Blob[] = [];
    let stream: MediaStream | null = null;
    let phase: Phase = 'idle';
    let session = 0;
    let stopFallbackTimer: ReturnType<typeof setTimeout> | null = null;

    // 檢查瀏覽器是否支援 getUserMedia
    const isSupported = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

    const blobToBase64 = (blob: Blob): Promise<string> => {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const result = reader.result as string;
                // 移除 Data URL 前綴 (例如: "data:audio/webm;base64,")
                const base64 = result.split(',')[1];
                resolve(base64);
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    };

    const releaseTracks = (target: MediaStream | null) => {
        target?.getTracks().forEach(track => track.stop());
    };

    const clearStopFallback = () => {
        if (stopFallbackTimer) {
            clearTimeout(stopFallbackTimer);
            stopFallbackTimer = null;
        }
    };

    /** 結束這一次錄音：釋放麥克風、回到待機並通知 UI。 */
    const settle = (id: number) => {
        if (id !== session) return;
        clearStopFallback();
        releaseTracks(stream);
        stream = null;
        mediaRecorder = null;
        phase = 'idle';
        callbacks.onEnd();
    };

    return {
        isSupported,
        start: async () => {
            if (!isSupported) {
                callbacks.onError(new Error("Browser not supported"));
                return;
            }
            // 上一次仍在開啟麥克風、錄音或轉寫中：忽略重複啟動，避免同時開多個麥克風
            if (phase !== 'idle') return;

            const id = ++session;
            phase = 'starting';
            let acquired: MediaStream | null = null;

            try {
                acquired = await navigator.mediaDevices.getUserMedia({audio: true});
                if (id !== session) {
                    // 等待麥克風期間這一次已被取消
                    releaseTracks(acquired);
                    return;
                }
                stream = acquired;
                const recorder = new MediaRecorder(stream);
                mediaRecorder = recorder;
                audioChunks = [];

                recorder.ondataavailable = (event) => {
                    if (event.data.size > 0) {
                        audioChunks.push(event.data);
                    }
                };

                recorder.onstart = () => {
                    if (id !== session) return;
                    if (phase === 'starting') phase = 'listening';
                    callbacks.onStart();
                };

                recorder.onstop = async () => {
                    if (id !== session) return;
                    clearStopFallback();
                    phase = 'processing';
                    // 通知 UI 進入處理狀態
                    if (callbacks.onProcessing) {
                        callbacks.onProcessing();
                    }

                    // 組合所有的音訊片段
                    // 使用 recorder 實際採用的 mimeType，確保 Gemini 能正確解碼
                    const mimeType = recorder.mimeType || 'audio/webm';
                    const audioBlob = new Blob(audioChunks, {type: mimeType});

                    try {
                        // 轉換為 Base64
                        const base64Audio = await blobToBase64(audioBlob);
                        if (id !== session) return;

                        // 呼叫 Gemini API 進行轉錄
                        // 注意：這裡我們會等待 API 返回結果後才調用 onEnd
                        // 這樣在 App.tsx 中，UI 會保持在「錄音/處理中」的狀態
                        const text = await transcribeAudio(base64Audio, mimeType);
                        if (id !== session) return;

                        if (text) {
                            callbacks.onResult(text, audioBlob);
                        }
                    } catch (error) {
                        if (id !== session) return;
                        console.error("Gemini Transcription Failed", error);
                        callbacks.onError(error);
                    } finally {
                        settle(id);
                    }
                };

                recorder.onerror = () => {
                    if (id !== session) return;
                    callbacks.onError(new Error("MediaRecorder error"));
                    settle(id);
                };

                recorder.start();
            } catch (error) {
                releaseTracks(acquired);
                if (stream === acquired) stream = null;
                if (id !== session) return;
                console.error("Microphone access denied or error", error);
                clearStopFallback();
                mediaRecorder = null;
                phase = 'idle';
                callbacks.onError(error);
            }
        },
        stop: () => {
            if (phase === 'starting') {
                // 麥克風尚未就緒：取消這一次；已拿到的麥克風立刻釋放，稍後才到手的也會被釋放
                session += 1;
                const recorder = mediaRecorder;
                if (recorder && recorder.state !== 'inactive') {
                    try { recorder.stop(); } catch { /* 下面統一釋放 */ }
                }
                releaseTracks(stream);
                stream = null;
                mediaRecorder = null;
                phase = 'idle';
                callbacks.onEnd();
                return;
            }
            if (phase !== 'listening') return; // 已在停止／轉寫中或待機：忽略重複停止
            phase = 'stopping';
            const id = session;
            const recorder = mediaRecorder;
            if (recorder && recorder.state !== 'inactive') {
                try {
                    recorder.stop();
                } catch (error) {
                    callbacks.onError(error);
                    settle(id);
                    return;
                }
                stopFallbackTimer = setTimeout(() => {
                    stopFallbackTimer = null;
                    if (id !== session || phase !== 'stopping') return;
                    session += 1; // 之後遲到的 onstop 不再轉寫或改動狀態
                    releaseTracks(stream);
                    stream = null;
                    mediaRecorder = null;
                    phase = 'idle';
                    callbacks.onEnd();
                }, STOP_FALLBACK_MS);
            } else {
                settle(id);
            }
        }
    };
}
