import {ArrowRight} from 'lucide-react';
import {View} from '../../utils/types';
import type {HomeViewModel} from './useHomeViewModel';

export function AskAiButton({vm}: {vm: HomeViewModel}) {
    const {setView, setConsultStep} = vm;

    return (
        <button
            type="button"
            id="btn-home-ask-ai"
            data-verify="consult-open"
            className="home-ai-hero"
            onClick={() => {
                setView(View.Consult);
                setConsultStep('INPUT');
            }}
        >
            <span className="home-ai-copy">
                <strong>問問 AI</strong>
                <span className="home-ai-description">整理疑問，準備覆診</span>
                <span className="home-ai-cta">
                    開始提問
                    <ArrowRight size={20} strokeWidth={1.8} aria-hidden />
                </span>
            </span>
            <span className="home-ai-art" aria-hidden="true" />
        </button>
    );
}
