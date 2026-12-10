/** 問題頁段落標題與直式清單問題卡（「覆診問題清單」與「平時儲低的問題」）。 */
import { Pencil, Plus } from 'lucide-react';

export function QuestionSectionHeading({ title, count }: { title: string; count: number }) {
    return (
        <h2 className="question-section-heading">
            {title}
            <span>· {count} 題</span>
        </h2>
    );
}

/** 「覆診問題清單」直式清單卡：編號＋題目＋右上編輯／底部移出清單。 */
export function ClinicQuestionCard({
    index,
    question,
    onEdit,
    onMoveOut,
}: {
    index: number;
    question: string;
    onEdit: () => void;
    onMoveOut: () => void;
}) {
    return (
        <li className="question-unified-card question-clinic-item" data-selected="true">
            <div className="question-clinic-item-row">
                <span className="question-item-num" aria-hidden>{index + 1}</span>
                <p className="hm-body">{question}</p>
                <button
                    type="button"
                    onClick={onEdit}
                    className="question-card-edit-chip"
                    data-verify="q-edit"
                    data-verify-id={String(index)}
                >
                    <Pencil width={14} height={14} strokeWidth={2} aria-hidden />
                    <span>編輯</span>
                </button>
            </div>
            <div className="question-clinic-actions">
                <button
                    type="button"
                    onClick={onMoveOut}
                    className="question-card-action question-move"
                    data-verify="q-move-out"
                    data-verify-id={String(index)}
                >
                    <span>移出清單</span>
                </button>
            </div>
        </li>
    );
}

/** 「平時儲低的問題」展開清單卡：題目＋右上編輯／底部加入覆診問題清單。 */
export function OtherQuestionCard({
    question,
    verifyId,
    onAddToClinic,
    onEdit,
}: {
    question: string;
    verifyId: string;
    onAddToClinic: () => void;
    onEdit: () => void;
}) {
    return (
        <li className="question-unified-card question-other-item">
            <div className="question-other-item-row">
                <p className="hm-body">{question}</p>
                <button
                    type="button"
                    onClick={onEdit}
                    className="question-card-edit-chip"
                    data-verify="q-edit"
                    data-verify-id={verifyId}
                >
                    <Pencil width={14} height={14} strokeWidth={2} aria-hidden />
                    <span>編輯</span>
                </button>
            </div>
            <div className="question-other-actions">
                <button
                    type="button"
                    onClick={onAddToClinic}
                    className="question-card-action question-move"
                    data-verify="q-move-in"
                    data-verify-id={verifyId}
                >
                    <Plus width={17} height={17} strokeWidth={2.2} aria-hidden />
                    <span>加入覆診問題清單</span>
                </button>
            </div>
        </li>
    );
}
