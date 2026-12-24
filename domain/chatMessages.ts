/**
 * Consult chat persistence. Image base64 is stripped before write to avoid overflowing localStorage.
 * I-09：加入 1.5MB 容量保護護欄，超過時自動裁剪最舊對話，避免數年使用後寫爆 5MB localStorage 擠佔血糖紀錄空間。
 */
import type { ChatMessage } from '../utils/types';
import { STORAGE_KEYS } from './storageKeys';
import { readString, writeJson, removeKey } from './storage';

const MAX_CHAT_STORAGE_CHARS = 1_500_000;
const MIN_RETAINED_MESSAGES = 10;

export function loadChatMessages<T = ChatMessage>(fallback: T[]): T[] {
    try {
        const saved = readString(STORAGE_KEYS.chatMessages);
        if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed) && parsed.length > 0) {
                return parsed as T[];
            }
        }
    } catch (e) {
        console.error("無法讀取歷史對話紀錄", e);
    }
    return fallback;
}

export function persistChatMessages(chatMessages: ChatMessage[]): void {
    try {
        let messagesToStore = chatMessages.map(msg => {
            if (msg.imageAttachment) {
                return {
                    ...msg,
                    imageAttachment: {
                        mimeType: msg.imageAttachment.mimeType,
                        base64: '',
                        previewUrl: '',
                        name: msg.imageAttachment.name
                    }
                };
            }
            return msg;
        });

        let serialized = JSON.stringify(messagesToStore);
        while (serialized.length > MAX_CHAT_STORAGE_CHARS && messagesToStore.length > MIN_RETAINED_MESSAGES) {
            const dropCount = Math.max(1, Math.floor(messagesToStore.length * 0.2));
            messagesToStore = messagesToStore.slice(dropCount);
            serialized = JSON.stringify(messagesToStore);
        }

        writeJson(STORAGE_KEYS.chatMessages, messagesToStore);
    } catch (e) {
        console.error("儲存對話紀錄失敗", e);
    }
}

export function clearChatMessages(): void {
    try {
        removeKey(STORAGE_KEYS.chatMessages);
    } catch (e) {
        console.error("清空對話儲存失敗", e);
    }
}
