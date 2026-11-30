/** 「給醫生查看」：參考 app 的 DoctorViewMode，只讀顯示本次覆診問題；列印及分享都在本機進行。 */
import { createPortal } from 'react-dom';
import {overlayRoot} from '../../components/shell/overlayRoot';
import { ChevronLeft } from 'lucide-react';
import { appointmentDateLabel } from '../HomeView/ClinicCard';

export function DoctorView({ date, questions, onBack, isLargeFont }: { date: string; questions: string[]; onBack: () => void; isLargeFont?: boolean }) {
    const dateLabel = date ? appointmentDateLabel(date) : '';
    const share = async () => {
        const text = ['覆診問題清單', `覆診日期：${dateLabel || '尚未設定'}`, ...questions.map((q, i) => `${i + 1}. ${q}`)].join('\n');
        try {
            if (navigator.share) await navigator.share({ title: '覆診問題清單', text });
            else await navigator.clipboard.writeText(text);
        } catch { /* 使用者取消分享 */ }
    };
    return createPortal(
        <div className={`rx${isLargeFont ? ' rx-lf' : ''} questions-scope question-doctor`} role="dialog" aria-modal="true" aria-label="給醫生查看"
            style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', flexDirection: 'column' }}>
            <header className="question-doctor-header">
                <button type="button" onClick={onBack} aria-label="返回編輯">
                    <ChevronLeft width={24} height={24} aria-hidden />
                </button>
                <h1 className="hm-cardtitle">給醫生查看</h1>
            </header>
            <div className="question-doctor-scroll">
                <article className="question-doctor-reading">
                    <h2>覆診問題清單</h2>
                    <p className="question-doctor-date">覆診日期：{dateLabel || '尚未設定'}</p>
                    <ol>
                        {questions.map((q, i) => (
                            <li key={q}>
                                <span>{i + 1}.</span>
                                <p>{q}</p>
                            </li>
                        ))}
                    </ol>
                </article>
            </div>
            <footer className="question-doctor-tools">
                <button type="button" className="question-secondary" onClick={() => window.print()}><span>列印／匯出</span></button>
                <button type="button" className="question-secondary" onClick={() => void share()}><span>分享</span></button>
            </footer>
        </div>,
        overlayRoot(),
    );
}
