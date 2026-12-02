/** 問題頁段落標題與直式清單問題卡（「覆診問題清單」與「其他已儲存問題」）。 */
import { Plus } from 'lucide-react';

export function QuestionSectionHeading({ title, count }: { title: string; count: number }) {
    return (
        <h2 className="question-section-heading">
            {title}
            <span>· {count} 題</span>
        </h2>
    );
}

/** 「覆診問題清單」直式清單卡：編號＋題目＋編輯／移出（刪除已移入編輯頁，減少日常誤觸）。 */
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
            </div>
            <div className="question-clinic-actions">
                <button
                    type="button"
                    onClick={onEdit}
                    className="question-card-action"
                    data-verify="q-edit"
                    data-verify-id={String(index)}
                >
                    <span>編輯</span>
                </button>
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

/** 「其他已儲存問題」展開清單卡：題目＋加入覆診問題清單／編輯（刪除已移入編輯頁）。 */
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
            <p className="hm-body">{question}</p>
            <div className="question-other-actions">
                <button
                    type="button"
                    onClick={onAddToClinic}
                    className="question-card-action question-move"
                    data-verify="q-move-in"
                    data-verify-id={verifyId}
                >
                    <Plus width={18} height={18} strokeWidth={2} aria-hidden />
                    <span>加入覆診問題清單</span>
                </button>
                <button
                    type="button"
                    onClick={onEdit}
                    className="question-card-action"
                    data-verify="q-edit"
                    data-verify-id={verifyId}
                >
                    <span>編輯</span>
                </button>
            </div>
        </li>
    );
}
