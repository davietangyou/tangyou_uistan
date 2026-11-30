/** 新增／編輯問題：參考 app 的 QuestionEditorModal 版面，放在本 app 的底部彈出頁內。 */
import { useEffect, useId, useRef, useState } from 'react';
import { BottomSheet } from '../../components/ui';

export function QuestionEditorSheet({ open, title, placeholder, value, onChange, submitLabel, verify, onSubmit, onCancel, isLargeFont }: {
    open: boolean;
    title: string;
    placeholder: string;
    value: string;
    onChange: (v: string) => void;
    submitLabel: string;
    verify: { input: string; submit: string };
    onSubmit: () => void;
    onCancel: () => void;
    isLargeFont?: boolean;
}) {
    const id = useId();
    const areaRef = useRef<HTMLTextAreaElement>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (!open) { setError(null); return; }
        const node = areaRef.current;
        if (!node) return;
        node.style.height = 'auto';
        node.style.height = `${Math.min(240, Math.max(68, node.scrollHeight + 2))}px`;
    }, [open, value]);
    useEffect(() => {
        if (open) requestAnimationFrame(() => areaRef.current?.focus({ preventScroll: true }));
    }, [open]);
    const submit = () => {
        if (!value.trim()) {
            setError('請輸入想問醫生的問題');
            areaRef.current?.focus({ preventScroll: true });
            return;
        }
        onSubmit();
    };
    return (
        <BottomSheet open={open} onClose={onCancel} hideClose className="question-sheet">
            <div className={`rx${isLargeFont ? ' rx-lf' : ''}`}>
                <div className="questions-scope question-editor-form">
                    <h2 className="hm-cardtitle text-ink">{title}</h2>
                    <div className="question-editor-field">
                        <label htmlFor={`${id}-q`}>問題內容</label>
                        <textarea
                            id={`${id}-q`}
                            ref={areaRef}
                            value={value}
                            data-verify={verify.input}
                            onChange={(e) => { onChange(e.target.value); if (error) setError(null); }}
                            rows={1}
                            maxLength={1000}
                            placeholder={error ? '未填寫' : placeholder}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? `${id}-err` : undefined}
                        />
                        {error && <p id={`${id}-err`} className="question-field-error" role="alert">{error}</p>}
                    </div>
                    <div className="question-editor-actions">
                        <button type="button" onClick={submit} data-verify={verify.submit}>{submitLabel}</button>
                        <button type="button" onClick={onCancel}>取消</button>
                    </div>
                </div>
            </div>
        </BottomSheet>
    );
}
