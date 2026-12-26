import {useEffect, useRef, useState} from 'react';
import { getSpeechRecognitionConstructor } from '../../platform/speech';
import type {ConsultViewProps} from './types';
import type { ChatTurn, ChatMessage, ChatImageAttachment } from '../../utils/types';
import {getConversationalChatResponse} from '../../services/geminiService';
import {localStore} from '../../domain';
import {
    createDefaultChatMessages,
    PREFERENCE_SUBMITTED_MARKER,
    IMAGE_ONLY_DEFAULT_MESSAGE,
    CHAT_ERROR_REPLY,
    CHAT_ERROR_REPLY_PREFIX,
} from './consultText';

/** 按下停止後等待辨識結果的最長時間；超過仍未結束就回到待機，避免按鈕一直停在「辨識中」。 */
const VOICE_RESULT_TIMEOUT_MS = 15000;

export function useConsultViewModel(props: ConsultViewProps) {
    const {
        loading,
        profile, glucoseRecords, hba1cRecords = [],
        setView,
        saveDoctorQuestions,
        isLargeFont
    } = props;

    // 預設歡迎訊息（文案在 consultText.ts，每次渲染都是新的陣列，與原內聯寫法一致）
    const DEFAULT_CHAT_MESSAGES: ChatMessage[] = createDefaultChatMessages();

    // AI 聊天室狀態 (支援 LocalStorage 自動保存)
    const [chatInput, setChatInput] = useState('');
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => localStore.loadChatMessages(DEFAULT_CHAT_MESSAGES));
    const chatMessagesRef = useRef<ChatMessage[]>(chatMessages);
    chatMessagesRef.current = chatMessages;

    useEffect(() => localStore.subscribeRemoteApply((areas) => {
        if (!areas.includes('chat')) return;
        const fresh = localStore.loadChatMessages(createDefaultChatMessages());
        chatMessagesRef.current = fresh;
        setChatMessages(fresh);
    }), []);

    const appendChatMessage = (msg: ChatMessage) => {
        const next = [...chatMessagesRef.current, msg];
        localStore.appendChatMessages(next, [msg]);
        chatMessagesRef.current = next;
        setChatMessages(next);
    };

    // 清空歷史對話處理
    useEffect(() => () => {
        if (voiceEndTimerRef.current) clearTimeout(voiceEndTimerRef.current);
        if (quickMemoEndTimerRef.current) clearTimeout(quickMemoEndTimerRef.current);
    }, []);

    const handleClearChatHistory = () => {
        // 重置為預設歡迎訊息
        chatMessagesRef.current = DEFAULT_CHAT_MESSAGES;
        setChatMessages(DEFAULT_CHAT_MESSAGES);
        setChatInput('');
        setAttachedImage(null);
        setSelectedPreferenceOptions({});
        setIsOtherSelected({});
        setOtherCustomText({});
        setExpandedDetailedSections({});
        setExpandedDiscussionPoints({});
        localStore.clearChat();
    };
    const [chatLoading, setChatLoading] = useState(false);
    const [chatSavedQs, setChatSavedQs] = useState<Record<string, boolean>>({});
    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const [isQuickMemoOpen, setIsQuickMemoOpen] = useState(false);
    const [quickMemoInput, setQuickMemoInput] = useState('');
    const [isQuickMemoListening, setIsQuickMemoListening] = useState(false);
    const quickMemoRecRef = useRef<any>(null);
    // 語音階段：idle 待機／listening 聆聽中（含剛按下、尚未開始）／processing 已停止、等辨識結果
    const quickMemoPhaseRef = useRef<'idle' | 'listening' | 'processing'>('idle');
    const quickMemoSessionRef = useRef(0);
    const quickMemoEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [isQuickMemoProcessing, setIsQuickMemoProcessing] = useState(false);

    const showToast = (msg: string) => {
        setToastMessage(msg);
        setTimeout(() => {
            setToastMessage(prev => prev === msg ? null : prev);
        }, 2800);
    };

    const clearQuickMemoEndTimer = () => {
        if (quickMemoEndTimerRef.current) {
            clearTimeout(quickMemoEndTimerRef.current);
            quickMemoEndTimerRef.current = null;
        }
    };

    /** 這一次語音結束：回到待機。 */
    const finishQuickMemoVoice = (session: number) => {
        if (session !== quickMemoSessionRef.current) return;
        clearQuickMemoEndTimer();
        quickMemoPhaseRef.current = 'idle';
        quickMemoRecRef.current = null;
        setIsQuickMemoListening(false);
        setIsQuickMemoProcessing(false);
    };

    /** 已停止、等待辨識結果：期間忽略點擊；若遲遲沒有結束事件，逾時後強制回到待機。 */
    const markQuickMemoProcessing = (session: number) => {
        if (session !== quickMemoSessionRef.current || quickMemoPhaseRef.current === 'processing') return;
        quickMemoPhaseRef.current = 'processing';
        setIsQuickMemoListening(false);
        setIsQuickMemoProcessing(true);
        clearQuickMemoEndTimer();
        quickMemoEndTimerRef.current = setTimeout(() => {
            quickMemoEndTimerRef.current = null;
            if (session !== quickMemoSessionRef.current) return;
            quickMemoSessionRef.current += 1; // 之後遲到的結果或結束事件不再寫入
            try { quickMemoRecRef.current?.abort?.(); } catch { /* ignore */ }
            quickMemoRecRef.current = null;
            quickMemoPhaseRef.current = 'idle';
            setIsQuickMemoListening(false);
            setIsQuickMemoProcessing(false);
        }, VOICE_RESULT_TIMEOUT_MS);
    };

    const toggleQuickMemoVoice = () => {
        const SpeechRecCtor = getSpeechRecognitionConstructor() as (new () => any) | null;
        if (!SpeechRecCtor) {
            alert('您的設備暫不支援語音識別，請直接輸入文字噢！');
            return;
        }

        if (quickMemoPhaseRef.current === 'processing') return; // 辨識中：忽略重複點擊

        if (quickMemoPhaseRef.current === 'listening') {
            const session = quickMemoSessionRef.current;
            markQuickMemoProcessing(session);
            try {
                quickMemoRecRef.current?.stop();
            } catch (e) {
                console.error(e);
                finishQuickMemoVoice(session);
            }
            return;
        }

        try {
            const recognition = new SpeechRecCtor();
            const session = ++quickMemoSessionRef.current;
            recognition.lang = 'zh-HK';
            recognition.interimResults = false;
            recognition.maxAlternatives = 1;

            recognition.onstart = () => {
                if (session !== quickMemoSessionRef.current || quickMemoPhaseRef.current !== 'listening') return;
                setIsQuickMemoListening(true);
            };
            recognition.onerror = () => finishQuickMemoVoice(session);
            recognition.onend = () => finishQuickMemoVoice(session);
            recognition.onresult = (event: any) => {
                if (session !== quickMemoSessionRef.current) return;
                const transcript = event.results?.[0]?.[0]?.transcript;
                if (transcript) {
                    setQuickMemoInput(prev => prev ? `${prev} ${transcript}` : transcript);
                }
            };

            quickMemoRecRef.current = recognition;
            quickMemoPhaseRef.current = 'listening';
            recognition.start();
            // 按下即視為聆聽中：等待麥克風啟動期間再點一次是「停止」，不會再開一個
            setIsQuickMemoListening(true);
        } catch (e) {
            console.error(e);
            quickMemoPhaseRef.current = 'idle';
            quickMemoRecRef.current = null;
            setIsQuickMemoListening(false);
        }
    };
    const [expandedDetailedSections, setExpandedDetailedSections] = useState<Record<string, boolean>>({});
    const [expandedDiscussionPoints, setExpandedDiscussionPoints] = useState<Record<string, boolean>>({});
    const [selectedPreferenceOptions, setSelectedPreferenceOptions] = useState<Record<string, Record<string, Record<string, { questionText: string, label: string, valueCategory: string, rating?: number }>>>>({});
    const [isOtherSelected, setIsOtherSelected] = useState<Record<string, Record<string, boolean>>>({});

    // 📷 拍照上傳問答相關狀態
    const [attachedImage, setAttachedImage] = useState<{ base64: string, mimeType: string, previewUrl: string, name?: string } | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [otherCustomText, setOtherCustomText] = useState<Record<string, Record<string, string>>>({});

    // 🎤 語音輸入狀態
    const [isListening, setIsListening] = useState(false);
    const recognitionRef = useRef<any>(null);
    const voicePhaseRef = useRef<'idle' | 'listening' | 'processing'>('idle');
    const voiceSessionRef = useRef(0);
    const voiceEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [isVoiceProcessing, setIsVoiceProcessing] = useState(false);

    const clearVoiceEndTimer = () => {
        if (voiceEndTimerRef.current) {
            clearTimeout(voiceEndTimerRef.current);
            voiceEndTimerRef.current = null;
        }
    };

    /** 這一次語音結束：回到待機。 */
    const finishVoiceInput = (session: number) => {
        if (session !== voiceSessionRef.current) return;
        clearVoiceEndTimer();
        voicePhaseRef.current = 'idle';
        recognitionRef.current = null;
        setIsListening(false);
        setIsVoiceProcessing(false);
    };

    /** 已停止、等待辨識結果：期間忽略點擊；若遲遲沒有結束事件，逾時後強制回到待機。 */
    const markVoiceProcessing = (session: number) => {
        if (session !== voiceSessionRef.current || voicePhaseRef.current === 'processing') return;
        voicePhaseRef.current = 'processing';
        setIsListening(false);
        setIsVoiceProcessing(true);
        clearVoiceEndTimer();
        voiceEndTimerRef.current = setTimeout(() => {
            voiceEndTimerRef.current = null;
            if (session !== voiceSessionRef.current) return;
            voiceSessionRef.current += 1; // 之後遲到的結果或結束事件不再寫入
            try { recognitionRef.current?.abort?.(); } catch { /* ignore */ }
            recognitionRef.current = null;
            voicePhaseRef.current = 'idle';
            setIsListening(false);
            setIsVoiceProcessing(false);
        }, VOICE_RESULT_TIMEOUT_MS);
    };

    const toggleVoiceInput = () => {
        const SpeechRecCtor = getSpeechRecognitionConstructor() as (new () => any) | null;
        if (!SpeechRecCtor) {
            alert('您的瀏覽器或設備暫不支援語音識別，請直接鍵盤輸入噢！');
            return;
        }

        if (voicePhaseRef.current === 'processing') return; // 辨識中：忽略重複點擊

        if (voicePhaseRef.current === 'listening') {
            const session = voiceSessionRef.current;
            markVoiceProcessing(session);
            try {
                recognitionRef.current?.stop();
            } catch (e) {
                console.error(e);
                finishVoiceInput(session);
            }
            return;
        }

        try {
            const recognition = new SpeechRecCtor();
            const session = ++voiceSessionRef.current;
            recognition.lang = 'zh-HK';
            recognition.interimResults = false;
            recognition.maxAlternatives = 1;

            recognition.onstart = () => {
                if (session !== voiceSessionRef.current || voicePhaseRef.current !== 'listening') return;
                setIsListening(true);
            };

            recognition.onerror = (event: any) => {
                if (session !== voiceSessionRef.current) return;
                console.error('Speech recognition error', event);
                finishVoiceInput(session);
                if (event.error === 'not-allowed') {
                    alert('請先在瀏覽器允許麥克風啟用權限噢！');
                } else if (event.error !== 'no-speech') {
                    alert('語音辨識發生錯誤，請多試一次或直接手動打字輸入噢！');
                }
            };

            recognition.onend = () => {
                finishVoiceInput(session);
            };

            recognition.onresult = (event: any) => {
                if (session !== voiceSessionRef.current) return;
                const transcript = event.results?.[0]?.[0]?.transcript;
                if (transcript) {
                    setChatInput(prev => prev ? `${prev} ${transcript}` : transcript);
                }
            };

            recognitionRef.current = recognition;
            voicePhaseRef.current = 'listening';
            recognition.start();
            // 按下即視為聆聽中：等待麥克風啟動期間再點一次是「停止」，不會再開一個
            setIsListening(true);
        } catch (e) {
            console.error(e);
            voicePhaseRef.current = 'idle';
            recognitionRef.current = null;
            setIsListening(false);
        }
    };

    const renderBulletPoints = (text: string, isPros: boolean, defaultTextSizeClass = "text-xs", defaultFontWeightClass = "font-black") => {
        if (!text) return null;
        
        // 1. 將字面量 "\\n" 或 "\n" 的字串替換為真正的換行符，確保能正確切割
        let processedText = text.replace(/\\n/g, '\n');
        
        // 2. 僅依據換行符進行切割，避免因分號 (；) 或連字符 (-) 將完整句子切斷
        const rawLines = processedText.split('\n');
        const cleanedLines = rawLines
            .map(line => {
                let trimmed = line.trim();
                // 3. 清除開頭的項目符號 (如 -, *, •, ▪, ●) 以及可能殘留的字面量 \n
                trimmed = trimmed.replace(/\\n/g, '').replace(/\n/g, '');
                trimmed = trimmed.replace(/^[\s•\-*▪●]+\s*/, '');
                // 4. 清除開頭的編號 (如 1., a., (1) 等)
                trimmed = trimmed.replace(/^(\d+\.|[a-zA-Z]\.|\([0-9]+\)|[①-⑨])\s*/, '');
                return trimmed;
            })
            .filter(line => line.length > 0);

        let linesToUse = cleanedLines;

        // Stage 5: type comes from the design system (.t-body follows the
        // large-font switch), so the size/weight arguments are no longer used
        // for styling. Line splitting above is unchanged.

        return (
            <ul className={`ds-consult-bullets ${isPros ? 'is-pro' : 'is-con'}`}>
                {linesToUse.map((line, idx) => (
                    <li key={idx} className="t-body">
                        <span className="ds-consult-bullet-dot" aria-hidden="true"></span>
                        <span className="ds-consult-bullet-text">{line}</span>
                    </li>
                ))}
            </ul>
        );
    };

    const handleSendChatMessage = async (text: string, customImage?: ChatImageAttachment) => {
        const imgToSend = customImage || (attachedImage ? { base64: attachedImage.base64, mimeType: attachedImage.mimeType, previewUrl: attachedImage.previewUrl } : undefined);
        const trimmedText = text.trim();

        if ((!trimmedText && !imgToSend) || chatLoading) return;

        const effectiveText = trimmedText || (imgToSend ? IMAGE_ONLY_DEFAULT_MESSAGE : "");

        const userMsg: ChatMessage = {
            id: localStore.createRecordId(),
            role: 'user',
            content: effectiveText,
            createdAt: Date.now(),
            imageAttachment: imgToSend
        };

        appendChatMessage(userMsg);
        setChatInput('');
        setAttachedImage(null);
        setChatLoading(true);

        const MAX_CLIENT_HISTORY_ROUNDS = 10;
        const MAX_CLIENT_HISTORY_MESSAGES = MAX_CLIENT_HISTORY_ROUNDS * 2;
        const validPreviousTurns: ChatTurn[] = chatMessages
            .filter(m => {
                if (m.isWelcome || m.isError) return false;
                if (m.role !== 'user' && m.role !== 'assistant') return false;
                const text = typeof m.content === 'string' ? m.content.trim() : '';
                if (!text) return false;
                if (m.role === 'assistant' && text.startsWith(CHAT_ERROR_REPLY_PREFIX)) return false;
                return true;
            })
            .map(m => ({ role: m.role, content: m.content.trim() }));

        const recentTurnsReversed: ChatTurn[] = [];
        let userRoundCount = 0;
        for (let i = validPreviousTurns.length - 1; i >= 0; i--) {
            const turn = validPreviousTurns[i];
            if (recentTurnsReversed.length >= MAX_CLIENT_HISTORY_MESSAGES) break;
            if (turn.role === 'user') {
                if (userRoundCount >= MAX_CLIENT_HISTORY_ROUNDS) break;
                userRoundCount++;
            }
            recentTurnsReversed.push(turn);
        }
        const previousTurns = recentTurnsReversed.reverse();
        while (previousTurns.length > 0 && previousTurns[0].role === 'assistant') {
            previousTurns.shift();
        }

        const preferenceAlreadySubmitted = chatMessages.some(m =>
            m.role === 'user' &&
            typeof m.content === 'string' &&
            m.content.includes(PREFERENCE_SUBMITTED_MARKER)
        );

        try {
            const res = await getConversationalChatResponse(
                profile,
                glucoseRecords,
                effectiveText,
                previousTurns,
                imgToSend ? { data: imgToSend.base64, mimeType: imgToSend.mimeType } : undefined,
                hba1cRecords,
                preferenceAlreadySubmitted
            );

            const aiMsg: ChatMessage = {
                id: localStore.createRecordId(),
                role: 'assistant',
                content: res.reply,
                createdAt: Date.now(),
                optionsComparison: res.optionsComparison,
                comparisonKind: res.comparisonKind,
                patientValuesSummary: res.patientValuesSummary,
                doctorQuestions: res.doctorQuestions,
                suggestedFollowUps: res.suggestedFollowUps,
                traceability: res.traceability,
                activeNode: res.activeNode,
                safety: res.safety,
                preferenceQuestions: res.preferenceQuestions,
                briefVersion: res.briefVersion,
                detailedVersion: res.detailedVersion
            };

            appendChatMessage(aiMsg);
        } catch (e) {
            console.error("Chat mode error:", e);
            const errorMsg: ChatMessage = {
                id: localStore.createRecordId(),
                role: 'assistant',
                content: CHAT_ERROR_REPLY,
                createdAt: Date.now(),
                isError: true
            };
            appendChatMessage(errorMsg);
        } finally {
            setChatLoading(false);
        }
    };


    return {
        loading,
        profile,
        glucoseRecords,
        hba1cRecords,
        setView,
        saveDoctorQuestions,
        isLargeFont,
        DEFAULT_CHAT_MESSAGES,
        chatInput,
        setChatInput,
        chatMessages,
        setChatMessages,
        handleClearChatHistory,
        chatLoading,
        setChatLoading,
        chatSavedQs,
        setChatSavedQs,
        toastMessage,
        setToastMessage,
        isQuickMemoOpen,
        setIsQuickMemoOpen,
        quickMemoInput,
        setQuickMemoInput,
        isQuickMemoListening,
        setIsQuickMemoListening,
        isQuickMemoProcessing,
        quickMemoRecRef,
        showToast,
        toggleQuickMemoVoice,
        expandedDetailedSections,
        setExpandedDetailedSections,
        expandedDiscussionPoints,
        setExpandedDiscussionPoints,
        selectedPreferenceOptions,
        setSelectedPreferenceOptions,
        isOtherSelected,
        setIsOtherSelected,
        attachedImage,
        setAttachedImage,
        fileInputRef,
        otherCustomText,
        setOtherCustomText,
        isListening,
        setIsListening,
        isVoiceProcessing,
        recognitionRef,
        toggleVoiceInput,
        renderBulletPoints,
        handleSendChatMessage
    };
}

export type ConsultViewModel = ReturnType<typeof useConsultViewModel>;
