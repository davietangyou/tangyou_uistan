import React from 'react';
import type {HomeViewProps} from './types';
import {useHomeViewModel} from './useHomeViewModel';
import {GreetingCard} from './GreetingCard';
import {AskAiButton} from './AskAiButton';
import {ClinicCard} from './ClinicCard';
import {LatestGlucoseCard} from './LatestGlucoseCard';

/**
 * 首頁 — the reference HomeView structure (home-page / home-content): header,
 * 問問 AI hero, 覆診安排 summary card, then 最新血糖.
 * Styles: public/styles/home-ref.css (generated from the reference) + home.css glue.
 */
export const HomeView: React.FC<HomeViewProps> = (props) => {
    const vm = useHomeViewModel(props);
    const rx = `rx${vm.isLargeFont ? ' rx-lf' : ''}`;

    return (
        <div className={`${rx} ds-root ds-home-rx home-page`}>
            <div className="home-content">
                <GreetingCard vm={vm} />
                <AskAiButton vm={vm} />
                <ClinicCard vm={vm} isLargeFont={vm.isLargeFont} />
                <LatestGlucoseCard vm={vm} />
            </div>
        </div>
    );
};
