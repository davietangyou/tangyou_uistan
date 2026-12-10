import React, {useState} from 'react';
import type {HomeViewProps} from './types';
import {useHomeViewModel} from './useHomeViewModel';
import {GreetingCard} from './GreetingCard';
import {AskAiButton} from './AskAiButton';
import {ClinicCard} from './ClinicCard';
import {LatestGlucoseCard} from './LatestGlucoseCard';
import {DoctorView} from '../SavedQuestionsView/DoctorView';

/**
 * 首頁 — the reference HomeView structure (home-page / home-content): header,
 * 問問 AI hero, 覆診安排 summary card, then 最新血糖.
 * Styles: public/styles/home-ref.css (generated from the reference) + home.css glue.
 */
export const HomeView: React.FC<HomeViewProps> = (props) => {
    const vm = useHomeViewModel(props);
    const [doctorViewOpen, setDoctorViewOpen] = useState(false);
    const rx = `rx${vm.isLargeFont ? ' rx-lf' : ''}`;

    return (
        <div className={`${rx} ds-root ds-home-rx home-page`}>
            <div className="home-content">
                <GreetingCard vm={vm} />
                <AskAiButton vm={vm} />
                <ClinicCard
                    vm={vm}
                    isLargeFont={vm.isLargeFont}
                    onOpenDoctorView={() => setDoctorViewOpen(true)}
                />
                <LatestGlucoseCard vm={vm} />
            </div>
            {doctorViewOpen && (
                <DoctorView
                    questions={vm.nextClinicQuestions}
                    glucoseRecords={vm.glucoseRecords}
                    hba1cRecords={vm.hba1cRecords}
                    isLargeFont={vm.isLargeFont}
                    onBack={() => setDoctorViewOpen(false)}
                />
            )}
        </div>
    );
};
