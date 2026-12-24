import {useCallback, useEffect, useRef, useState} from 'react';
import type {SetStateAction} from 'react';
import type {DecisionResult, UserProfile} from '../../utils/types';
import * as DataService from '../../services/dataService';
import {localStore, toggleConditionOnProfile, mergeSavedDoctorQuestions} from '../../domain';

export function useProfileState() {
    const [profile, setProfileRaw] = useState<UserProfile>(() => localStore.loadProfile());
    const profileRef = useRef<UserProfile>(profile);
    profileRef.current = profile;

    const [onboardingStep, setOnboardingStep] = useState(1);

    useEffect(() => localStore.subscribeRemoteApply((areas) => {
        if (!areas.includes('profile') && !areas.includes('profile_ui')) return;
        const fresh = localStore.loadProfile();
        profileRef.current = fresh;
        setProfileRaw(fresh);
    }), []);

    const setProfile = useCallback((action: SetStateAction<UserProfile>) => {
        const prev = profileRef.current;
        const next = typeof action === 'function' ? action(prev) : action;
        localStore.saveProfileDiff(prev, next);
        profileRef.current = next;
        setProfileRaw(next);
    }, []);

    const updateProfileWithExtraction = (extracted?: DecisionResult['extractedProfileData']) => {
        if (!extracted) return;
        const updated = DataService.applyProfileUpdate(profileRef.current, extracted);
        setProfile(updated);
    };

    // 切換病症狀態
    const toggleCondition = (cond: string) => {
        setProfile(toggleConditionOnProfile(profileRef.current, cond));
    };

    // 保存醫生問題
    const saveDoctorQuestions = (questions: string[]) => {
        const prev = profileRef.current;
        const updated = mergeSavedDoctorQuestions(prev, questions);
        if (updated === prev) return;
        setProfile(updated);
    };

    // 上报完整数据流程 (Refactored using DataService)
    // 核心逻辑保留：遍历录音 -> 上传 -> 获取URL -> 组装JSON -> 上传JSON

    return {
        profile, setProfile,
        onboardingStep, setOnboardingStep,
        updateProfileWithExtraction,
        toggleCondition,
        saveDoctorQuestions,
    };
}
