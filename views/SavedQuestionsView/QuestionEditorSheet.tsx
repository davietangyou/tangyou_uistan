/** 新增／編輯問題：底部內縮白卡，支援手動及語音輸入；刪除操作隔離於編輯頁底部以防誤觸。 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, Mic, Square, Trash2 } from 'lucide-react';
import { BottomSheet } from '../../components/ui';

const VOICE_OPENING = '正在開啟語音輸入，如瀏覽器詢問，請允許使用麥克風。';
const VOICE_LISTENING = '正在聆聽，請說出您想問的問題⋯';
/** 語音結束後收起「正在開啟／正在聆聽」，保留結果或錯誤提示。 */
const clearPendingVoiceNote = (note: string | null) => (note === VOICE_OPENING || note === VOICE_LISTENING ? null : note);

export function QuestionEditorSheet({
    open,
    title,
    placeholder,
    value,
    onChange,
    submitLabel,
    verify,
    onSubmit,
    onCancel,
    onDelete,
    isLargeFont,
    addToClinicOption,
}: {
    open: boolean;
    title: string;
    placeholder: string;
    value: string;
    onChange: (v: string) => void;
    submitLabel: string;
    verify: { input: string; submit: string };
    onSubmit: () => void;
    onCancel: () => void;
    onDelete?: () => void;
    isLargeFont?: boolean;
    addToClinicOption?: {
        checked: boolean;
        onChange: (checked: boolean) => void;
    };
}) {
    const id = useId();
    const areaRef = useRef<HTMLTextAreaElement>(null);
    const recognitionRef = useRef<any>(null);
    const valueRef = useRef(value);
    valueRef.current = value;

    const [area, setArea] = useState<HTMLTextAreaElement | null>(null);
    const setAreaRef = (node: HTMLTextAreaElement | null) => { areaRef.current = node; setArea(node); };
    const [error, setError] = useState<string | null>(null);
    const [listening, setListening] = useState(false);
    const [voiceNote, setVoiceNote] = useState<string | null>(null);

    const stopVoice = () => {
        try {
            recognitionRef.current?.stop();
        } catch { /* ignore */ }
        recognitionRef.current = null;
        setListening(false);
        setVoiceNote(clearPendingVoiceNote);
    };

    useEffect(() => {
        if (!open) {
            setError(null);
            setVoiceNote(null);
            stopVoice();
        }
        return () => stopVoice();
    }, [open]);

    useLayoutEffect(() => {
        if (!open || !area) return;
        const resize = () => {
            area.style.height = 'auto';
            area.style.height = `${Math.min(240, Math.max(88, area.scrollHeight + 2))}px`;
        };
        resize();
        window.addEventListener('resize', resize);
        return () => window.removeEventListener('resize', resize);
    }, [open, value, area]);

    useEffect(() => {
        if (open && area) area.focus({ preventScroll: true });
    }, [open, area]);

    const toggleVoice = () => {
        if (listening) {
            stopVoice();
            return;
        }
        const Rec = typeof window !== 'undefined'
            ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
            : null;
        if (!Rec) {
            setVoiceNote('此裝置暫不支援語音輸入，請直接打字。');
            return;
        }
        try {
            const recognition = new Rec();
            recognition.lang = 'zh-HK';
            recognition.continuous = false;
            recognition.interimResults = false;
            recognition.onstart = () => {
                if (recognitionRef.current !== recognition) return; // 已按「停止」的舊一次，不再改動按鈕
                setListening(true);
                setVoiceNote(VOICE_LISTENING);
            };
            recognition.onresult = (event: any) => {
                const transcript = event?.results?.[0]?.[0]?.transcript?.trim();
                if (transcript) {
                    const current = valueRef.current.trim();
                    onChange(current ? `${current} ${transcript}` : transcript);
                    if (error) setError(null);
                    setVoiceNote('已將語音轉成文字，可核對或修改後儲存。');
                }
            };
            recognition.onerror = (event: any) => {
                setListening(false);
                const denied = event?.error === 'not-allowed' || event?.error === 'service-not-allowed';
                setVoiceNote(denied
                    ? '未獲允許使用麥克風，請直接打字。'
                    : '未能辨識語音，請再試一次或直接打字。');
            };
            recognition.onend = () => {
                if (recognitionRef.current !== recognition) return; // 舊一次遲到的結束，不影響新一次語音
                recognitionRef.current = null;
                setListening(false);
                setVoiceNote(clearPendingVoiceNote);
            };
            recognitionRef.current = recognition;
            recognition.start();
            // 按下即見「停止」與提示：等待麥克風權限期間也不會像沒反應（onstart 再換成「正在聆聽」）
            setListening(true);
            setVoiceNote(VOICE_OPENING);
        } catch {
            setListening(false);
            setVoiceNote('暫未能啟動語音輸入，請直接打字。');
        }
    };

    const submit = () => {
        stopVoice();
        if (!value.trim()) {
            setError('請輸入想問醫生的問題');
            areaRef.current?.focus({ preventScroll: true });
            return;
        }
        onSubmit();
    };

    return (
        <BottomSheet open={open} onClose={onCancel} hideClose card="bottom" className="question-sheet">
            <div className={`rx${isLargeFont ? ' rx-lf' : ''}`}>
                <div className="questions-scope question-editor-form">
                    <h2 className="hm-cardtitle text-ink">{title}</h2>
                    <div className="question-editor-field">
                        <label htmlFor={`${id}-q`}>問題內容</label>
                        <div className="question-editor-input-row">
                            <textarea
                                id={`${id}-q`}
                                ref={setAreaRef}
                                value={value}
                                data-verify={verify.input}
                                onChange={(e) => { onChange(e.target.value); if (error) setError(null); }}
                                rows={2}
                                maxLength={1000}
                                placeholder={error ? '未填寫' : placeholder}
                                aria-invalid={error ? true : undefined}
                                aria-describedby={error ? `${id}-err` : undefined}
                            />
                            <button
                                type="button"
                                className={`question-voice-btn${listening ? ' is-listening' : ''}`}
                                aria-pressed={listening}
                                aria-label={listening ? '停止語音輸入' : '開始語音輸入'}
                                onClick={toggleVoice}
                            >
                                {listening ? <Square size={18} aria-hidden /> : <Mic size={20} aria-hidden />}
                                <span>{listening ? '停止' : '語音'}</span>
                            </button>
                        </div>
                        {voiceNote && (
                            <p role="status" aria-live="polite" className="question-voice-note">
                                {voiceNote}
                            </p>
                        )}
                        {error && <p id={`${id}-err`} className="question-field-error" role="alert">{error}</p>}
                    </div>

                    {addToClinicOption && (
                        <button
                            type="button"
                            role="checkbox"
                            aria-checked={addToClinicOption.checked}
                            className={`question-clinic-check${addToClinicOption.checked ? ' is-checked' : ''}`}
                            onClick={() => addToClinicOption.onChange(!addToClinicOption.checked)}
                        >
                            <span className="question-checkbox-box" aria-hidden>
                                {addToClinicOption.checked && <Check size={16} strokeWidth={2.5} />}
                            </span>
                            <span className="question-clinic-check-text">直接加入「覆診問題清單」</span>
                        </button>
                    )}

                    <div className="question-editor-actions">
                        <button type="button" onClick={submit} data-verify={verify.submit}>{submitLabel}</button>
                        <button type="button" onClick={onCancel}>取消</button>
                    </div>

                    {onDelete && (
                        <div className="question-editor-danger-zone">
                            <button
                                type="button"
                                className="question-editor-delete-btn"
                                data-verify="q-delete"
                                onClick={() => {
                                    stopVoice();
                                    onDelete();
                                }}
                            >
                                <Trash2 width={18} height={18} strokeWidth={2} aria-hidden />
                                <span>刪除這條問題</span>
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </BottomSheet>
    );
}
