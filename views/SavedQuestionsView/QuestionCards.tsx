/** 參考 app 的問題卡、可左右滑動的問題組與段落標題（只負責版面）。 */
import React, { useEffect, useRef, useState } from 'react';
import { MoveHorizontal, Plus } from 'lucide-react';

export function QuestionSectionHeading({ title, count }: { title: string; count: number }) {
    return (
        <h2 className="question-section-heading">
            {title}
            <span>· {count} 題</span>
        </h2>
    );
}

export function QuestionCarousel({ id, label, children, focusFirstTagged }: {
    id: string;
    label: string;
    children: React.ReactNode[];
    focusFirstTagged?: boolean;
}) {
    const [index, setIndex] = useState(0);
    const ref = useRef<HTMLDivElement>(null);
    const total = children.length;
    const multiple = total > 1;
    useEffect(() => {
        if (!focusFirstTagged) return;
        const node = ref.current?.querySelector<HTMLElement>('[data-tagged]');
        if (!node || !ref.current) return;
        ref.current.scrollTo({ left: node.offsetLeft - ref.current.children[0].getBoundingClientRect().left + ref.current.getBoundingClientRect().left, behavior: 'smooth' });
        node.scrollIntoView({ block: 'nearest', inline: 'start', behavior: 'smooth' });
        node.focus({ preventScroll: true });
    }, [focusFirstTagged]);
    const shown = Math.min(index + 1, total);
    return (
        <div className="question-carousel-section">
            {multiple && (
                <div className="question-carousel-meta">
                    <p id={`${id}-hint`} className="question-swipe-hint">
                        <MoveHorizontal size={18} aria-hidden />
                        左右滑動，查看更多問題
                    </p>
                    <p className="question-carousel-count" aria-label={`第${shown}張，共${total}張`}>
                        {shown} / {total}
                    </p>
                </div>
            )}
            <div
                ref={ref}
                id={id}
                className="question-carousel"
                data-multiple={multiple}
                role="region"
                aria-label={label}
                aria-describedby={multiple ? `${id}-hint` : undefined}
                tabIndex={0}
                onScroll={(event) => {
                    const node = event.currentTarget;
                    const first = node.children[0] as HTMLElement | undefined;
                    const second = node.children[1] as HTMLElement | undefined;
                    if (first && second) setIndex(Math.round(node.scrollLeft / (second.offsetLeft - first.offsetLeft)));
                }}
            >
                {children}
            </div>
        </div>
    );
}

export function QuestionCard({ question, selected = false, categoryTag, verifyId, onMove, onEdit, onDelete }: {
    question: string;
    selected?: boolean;
    categoryTag?: string;
    verifyId?: string;
    onMove: () => void;
    onEdit?: () => void;
    onDelete?: () => void;
}) {
    return (
        <div className="question-unified-card" data-selected={selected}>
            {categoryTag && (
                <div className="question-recommendation">
                    <span>建議本次討論</span>
                    <span>{categoryTag}</span>
                </div>
            )}
            <p className="hm-body">{question}</p>
            <div className="question-card-actions" data-selected={selected}>
                <button type="button" onClick={onMove} className="question-card-action question-move" data-verify={selected ? 'q-move-out' : 'q-move-in'} data-verify-id={verifyId}>
                    {!selected && <Plus width={18} height={18} strokeWidth={2} aria-hidden />}
                    <span>{selected ? '移出本次覆診' : '加入本次覆診'}</span>
                </button>
                {onEdit && (
                    <button type="button" onClick={onEdit} className="question-card-action" data-verify="q-edit" data-verify-id={verifyId}>
                        <span>編輯</span>
                    </button>
                )}
                {onDelete && (
                    <button type="button" onClick={onDelete} className="question-card-action question-delete" data-verify="q-delete" data-verify-id={verifyId}>
                        刪除
                    </button>
                )}
            </div>
        </div>
    );
}
