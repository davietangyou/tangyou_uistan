import React from 'react';
import type {HomeViewProps} from './types';
import {useHomeViewModel} from './useHomeViewModel';
import {GreetingCard} from './GreetingCard';
import {AskAiButton} from './AskAiButton';
import {ClinicCard} from './ClinicCard';
import {LatestGlucoseCard} from './LatestGlucoseCard';
import {TodayMedicationCard} from './TodayMedicationCard';

/**
 * 首頁 — the reference HomeView structure (home-page / home-content): header,
 * 問問 AI hero, 覆診安排 summary card, then 最新血糖 + 今日服藥 side by side.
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
                <div className="home-health-grid">
                    <LatestGlucoseCard vm={vm} />
                    <TodayMedicationCard vm={vm} />
                </div>
            </div>
        </div>
    );
};
