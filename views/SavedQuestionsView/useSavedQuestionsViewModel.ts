import { useState } from 'react';
import { analyzeSavedQuestions } from '../../services/geminiService';
import {
    toggleNextClinicQuestionOnProfile,
    addSavedDoctorQuestion,
    deleteSavedDoctorQuestion,
    deleteQuestionByText,
    editSavedDoctorQuestion,
    editQuestionByText,
    saveNextClinicDate,
    addNextClinicQuestion,
} from '../../domain';
import type { SavedQuestionsViewProps } from './types';

export function useSavedQuestionsViewModel({
    profile,
    setProfile,
    setView,
    glucoseRecords = [],
    hba1cRecords = [],
    isLargeFont = false
}: SavedQuestionsViewProps) {
    const savedQuestions = profile.savedDoctorQuestions || [];
    const nextClinicQuestions = profile.nextClinicQuestions || [];
    const nextClinicDate = profile.nextClinicDate || '';

    // 本地編輯與新增狀態
    const [isAdding, setIsAdding] = useState(false);
    const [newQuestionText, setNewQuestionText] = useState('');
    const [addDirectlyToClinic, setAddDirectlyToClinic] = useState(true);
    const [editingIndex, setEditingIndex] = useState<number | null>(null);
    const [editingOriginalText, setEditingOriginalText] = useState<string | null>(null);
    const [editingText, setEditingText] = useState('');

    // 下次問診日期編輯狀態
    const [isEditingDate, setIsEditingDate] = useState(false);
    const [tempClinicDate, setTempClinicDate] = useState(nextClinicDate);

    // AI 總結狀態
    const [analysisLoading, setAnalysisLoading] = useState(false);
    const [analysisError, setAnalysisError] = useState<string | null>(null);
    const [analysisResult, setAnalysisResult] = useState<{
        summary: string;
        categories?: {
            categoryName: string;
            description: string;
            frequency: string;
        }[];
        recommendedQuestions: { question: string; categoryTag?: string }[];
        suggestedDoctorPrep?: string[];
    } | null>(null);

    // 合併去重後的所有問題（用於 AI 整理）
    const allUniqueQuestions = Array.from(
        new Set([...nextClinicQuestions, ...savedQuestions].map((q) => q.trim()).filter(Boolean))
    );

    // 手動觸發/重整 AI 總結（點擊後再運行）
    const handleRefreshAnalysis = async (overrideQuestions?: string[]) => {
        const list = overrideQuestions ?? allUniqueQuestions;
        if (list.length === 0 || analysisLoading) return;
        setAnalysisLoading(true);
        setAnalysisError(null);
        try {
            const res = await analyzeSavedQuestions(list, {
                profile,
                glucoseRecords,
                hba1cRecords,
            });
            setAnalysisResult(res);
        } catch (e) {
            console.error("AI 總結載入失敗", e);
            setAnalysisError("唔好意思，暫時未能連接 AI 整理服務，請稍後再按一下重試。");
        } finally {
            setAnalysisLoading(false);
        }
    };

    // 加入/移出「覆診要問」
    const toggleNextClinicQuestion = (qText: string) => {
        setProfile(toggleNextClinicQuestionOnProfile(profile, qText));
    };

    // 手動/語音新增問題（可選直接加入「覆診要問」或只存入「其他已保存問題」）
    const handleAddQuestion = () => {
        const updated = addDirectlyToClinic
            ? addNextClinicQuestion(profile, newQuestionText)
            : addSavedDoctorQuestion(profile, newQuestionText);
        if (!updated) return;
        setProfile(updated);
        setNewQuestionText('');
        setIsAdding(false);
    };

    // 刪除問題（按索引或按文字同步移除）
    const handleDeleteQuestion = (indexToDelete: number) => {
        setProfile(deleteSavedDoctorQuestion(profile, indexToDelete));
    };

    const handleDeleteQuestionByText = (qText: string) => {
        setProfile(deleteQuestionByText(profile, qText));
    };

    // 開始編輯問題（支援任意「覆診要問」或「其他已保存問題」）
    const startEditing = (idx: number, text: string) => {
        setEditingIndex(idx >= 0 ? idx : null);
        setEditingOriginalText(text);
        setEditingText(text);
    };

    const startEditingText = (text: string) => {
        const idx = savedQuestions.findIndex((s) => s.trim() === text.trim());
        setEditingIndex(idx >= 0 ? idx : null);
        setEditingOriginalText(text);
        setEditingText(text);
    };

    // 儲存編輯後的問題
    const handleSaveEdit = () => {
        if (editingOriginalText !== null) {
            const updated = editQuestionByText(profile, editingOriginalText, editingText);
            if (!updated) return;
            setProfile(updated);
            setEditingIndex(null);
            setEditingOriginalText(null);
            setEditingText('');
            return;
        }
        if (editingIndex === null) return;
        const updated = editSavedDoctorQuestion(profile, editingIndex, editingText);
        if (!updated) return;
        setProfile(updated);
        setEditingIndex(null);
        setEditingText('');
    };

    const cancelEditing = () => {
        setEditingIndex(null);
        setEditingOriginalText(null);
        setEditingText('');
    };

    // 儲存下次問診時間
    const handleSaveClinicDate = () => {
        setProfile(saveNextClinicDate(profile, tempClinicDate));
        setIsEditingDate(false);
    };

    return {
        profile,
        setProfile,
        setView,
        isLargeFont,
        savedQuestions,
        nextClinicQuestions,
        allUniqueQuestions,
        nextClinicDate,
        isAdding, setIsAdding,
        newQuestionText, setNewQuestionText,
        addDirectlyToClinic, setAddDirectlyToClinic,
        editingIndex, setEditingIndex,
        editingOriginalText, setEditingOriginalText,
        editingText, setEditingText,
        isEditingDate, setIsEditingDate,
        tempClinicDate, setTempClinicDate,
        analysisLoading, setAnalysisLoading,
        analysisError, setAnalysisError,
        analysisResult, setAnalysisResult,
        handleRefreshAnalysis,
        toggleNextClinicQuestion,
        handleAddQuestion,
        handleDeleteQuestion,
        handleDeleteQuestionByText,
        startEditing,
        startEditingText,
        handleSaveEdit,
        cancelEditing,
        handleSaveClinicDate,
    };
}

export type SavedQuestionsViewModel = ReturnType<typeof useSavedQuestionsViewModel>;
