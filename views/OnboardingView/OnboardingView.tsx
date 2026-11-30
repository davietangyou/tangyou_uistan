/**
 * First run: the welcome screen, then the reference app's 5-step setup (views/ProfileEditors/SetupFlow).
 * A setup left half-way (dia_setup status 'active') reopens at its step without the welcome screen.
 */
import React, {useState} from 'react';
import type {OnboardingViewProps} from './types';
import {WelcomeHeader} from './WelcomeHeader';
import {SetupFlow} from '../ProfileEditors';
import {loadSetupState} from '../../domain';
import {View} from '../../utils/types';

export const OnboardingView: React.FC<OnboardingViewProps> = ({profile, setProfile, setView, isLargeFont}) => {
    const [saved] = useState(() => loadSetupState());
    const [hasStarted, setHasStarted] = useState(saved?.status === 'active');

    if (!hasStarted) {
        return <WelcomeHeader onStart={() => setHasStarted(true)} />;
    }
    return (
        <div className="ds-root ds-onboarding is-setup">
            <SetupFlow
                profile={profile}
                setProfile={setProfile}
                initialStep={saved?.status === 'active' ? saved.step : 0}
                isLargeFont={isLargeFont}
                onClose={() => setView(View.Home)}
            />
        </div>
    );
};
