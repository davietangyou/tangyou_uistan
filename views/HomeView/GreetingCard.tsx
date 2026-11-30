import {UserRound} from 'lucide-react';
import {View} from '../../utils/types';
import type {HomeViewModel} from './useHomeViewModel';

export function GreetingCard({vm}: {vm: HomeViewModel}) {
    const {greeting, setView, isLargeFont, setIsLargeFont} = vm;

    return (
        <header className="home-header">
            <button type="button" className="home-avatar" aria-label="查看個人資料" onClick={() => setView(View.Me)}>
                <UserRound size={26} strokeWidth={1.8} aria-hidden />
            </button>
            <div className="home-identity">
                <p className="home-brand">DiaGuide HK</p>
                <h1 className="home-greeting">{greeting}</h1>
            </div>
            {setIsLargeFont && (
                <button
                    type="button"
                    className="home-font-button"
                    data-verify="font-toggle"
                    aria-pressed={!!isLargeFont}
                    aria-label={isLargeFont ? '切換至標準字' : '切換至放大字'}
                    onClick={() => setIsLargeFont(!isLargeFont)}
                >
                    Aa {isLargeFont ? '放大' : '標準'}
                </button>
            )}
            {/* The reference keeps this corner for its floating voice button. */}
            <span className="home-voice-space" aria-hidden="true" />
        </header>
    );
}
