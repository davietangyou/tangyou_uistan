/**
 * Profile editor controls, as the reference app's components/profile/controls.tsx
 * (same markup and class names, styled by public/styles/profile-ref.css).
 */
import React, { createContext, useContext, useId, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { DeviceModal } from '../GlucoseView/parts/DeviceModal';

const FieldLabel = createContext<string | undefined>(undefined);

export function Field({ label, hint, meta, accessibleLabel, children }: { label: React.ReactNode; hint?: React.ReactNode; meta?: React.ReactNode; accessibleLabel?: string; children?: React.ReactNode }) {
    const name = accessibleLabel || (typeof label === 'string' ? label : undefined);
    return (
        <FieldLabel.Provider value={name}>
            <div role="group" aria-label={name} className="profile-field">
                <div className="profile-field-heading">
                    <span className="profile-label">{label}</span>
                    {meta && <span className="profile-help">{meta}</span>}
                </div>
                {children}
                {hint && <span className="profile-help">{hint}</span>}
            </div>
        </FieldLabel.Provider>
    );
}

export function FormSectionCard({ title, children }: { title?: React.ReactNode; children?: React.ReactNode }) {
    return (
        <section className="profile-section">
            {title && <h2 className="profile-section-title">{title}</h2>}
            {children}
        </section>
    );
}

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & { unit?: string; verify?: string };
export function TextInput({ unit, verify, className, ...props }: InputProps) {
    const label = useContext(FieldLabel);
    const input = (
        <input
            {...props}
            data-verify={verify}
            aria-label={props['aria-label'] ?? (unit ? `${label}（${unit}）` : label)}
            className={`profile-input ${className || ''}`}
        />
    );
    return unit ? (
        <div className="profile-input-unit">
            {input}
            <span aria-hidden="true">{unit}</span>
        </div>
    ) : input;
}

export function TextArea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
    const label = useContext(FieldLabel);
    return <textarea rows={2} {...props} aria-label={props['aria-label'] ?? label} className={`profile-input profile-textarea ${className || ''}`} />;
}

export interface Option { id: string; label: string; description?: string; verify?: string }

export function BigSelect({ options, value, onChange, placeholder = '請選擇', verify }: { options: Option[]; value: string; onChange: (v: string) => void; placeholder?: string; verify?: string }) {
    const label = useContext(FieldLabel) ?? '選擇';
    const titleId = useId();
    const [open, setOpen] = useState(false);
    return (
        <>
            <button type="button" className="profile-input profile-select-display" aria-label={label} aria-haspopup="dialog" aria-expanded={open} data-verify={verify} onClick={() => setOpen(true)}>
                <span>{options.find((o) => o.id === value)?.label ?? placeholder}</span>
                <ChevronDown width={20} height={20} aria-hidden="true" />
            </button>
            <DeviceModal open={open} onClose={() => setOpen(false)} label={titleId} className="profile-scope profile-option-dialog" placement="center">
                <h2 id={titleId} className="profile-section-title">{label}</h2>
                <ChoiceRows ariaLabel={label} options={options} value={value} onChange={(next) => { onChange(next); setOpen(false); }} />
                <button type="button" className="profile-setup-later" onClick={() => setOpen(false)}>取消</button>
            </DeviceModal>
        </>
    );
}

export function CardMultiSelect({ options, selected, onToggle, ariaLabel }: { options: Option[]; selected: string[]; onToggle: (id: string) => void; ariaLabel: string }) {
    return (
        <div role="group" aria-label={ariaLabel} className="profile-choice-list">
            {options.map((opt) => (
                <label key={opt.id} className="profile-choice profile-checkbox" data-verify={opt.verify}>
                    <input type="checkbox" checked={selected.includes(opt.id)} onChange={() => onToggle(opt.id)} aria-label={opt.description ? `${opt.label}，${opt.description}` : opt.label} />
                    <span className="profile-choice-mark" aria-hidden="true"><Check width={16} height={16} /></span>
                    <span className="profile-option-copy">
                        <span>{opt.label}</span>
                        {opt.description && <span className="profile-help">{opt.description}</span>}
                    </span>
                </label>
            ))}
        </div>
    );
}

export function ChipMultiSelect({ options, selected, onToggle, ariaLabel }: { options: Option[]; selected: string[]; onToggle: (id: string) => void; ariaLabel: string }) {
    return (
        <div role="group" aria-label={ariaLabel} className="profile-chip-list">
            {options.map((opt) => (
                <label key={opt.id} className="profile-choice profile-checkbox profile-chip" data-verify={opt.verify}>
                    <input type="checkbox" checked={selected.includes(opt.id)} onChange={() => onToggle(opt.id)} aria-label={opt.label} />
                    <span className="profile-choice-mark" aria-hidden="true"><Check width={16} height={16} /></span>
                    <span>{opt.label}</span>
                </label>
            ))}
        </div>
    );
}

export function ChoiceRows({ options, value, onChange, ariaLabel, layout = 'rows' }: { options: Option[]; value: string | null | undefined; onChange: (id: string) => void; ariaLabel: string; layout?: 'rows' | 'segments' }) {
    const name = useId();
    return (
        <div role="radiogroup" aria-label={ariaLabel} className={layout === 'segments' ? 'profile-segments' : 'profile-choice-list'}>
            {options.map((opt) => (
                <label key={opt.id} className="profile-choice profile-radio" data-verify={opt.verify}>
                    <input
                        type="radio"
                        name={name}
                        checked={value === opt.id}
                        onChange={() => onChange(opt.id)}
                        aria-label={opt.description ? `${opt.label}，${opt.description}` : opt.label}
                    />
                    {opt.description ? (
                        <span className="profile-option-copy">
                            <span>{opt.label}</span>
                            <span className="profile-help">{opt.description}</span>
                        </span>
                    ) : (
                        <span>{opt.label}</span>
                    )}
                    <span className="profile-choice-mark" aria-hidden="true"><Check width={16} height={16} /></span>
                </label>
            ))}
        </div>
    );
}
