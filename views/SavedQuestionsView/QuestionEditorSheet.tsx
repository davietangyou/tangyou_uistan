/** 新增／編輯問題：參考 app 的 QuestionEditorModal（底部內縮白卡）。 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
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
    // The sheet mounts its content one render after `open`, so the textarea is
    // tracked as state: sizing runs once it exists (an existing question used
    // to open clipped at the 68px minimum).
    const [area, setArea] = useState<HTMLTextAreaElement | null>(null);
    const setAreaRef = (node: HTMLTextAreaElement | null) => { areaRef.current = node; setArea(node); };
    const [error, setError] = useState<string | null>(null);
    useEffect(() => { if (!open) setError(null); }, [open]);
    useLayoutEffect(() => {
        if (!open || !area) return;
        const resize = () => {
            area.style.height = 'auto';
            area.style.height = `${Math.min(240, Math.max(68, area.scrollHeight + 2))}px`;
        };
        resize();
        window.addEventListener('resize', resize);
        return () => window.removeEventListener('resize', resize);
    }, [open, value, area]);
    useEffect(() => {
        if (open && area) area.focus({ preventScroll: true });
    }, [open, area]);
    const submit = () => {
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
                        <textarea
                            id={`${id}-q`}
                            ref={setAreaRef}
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
