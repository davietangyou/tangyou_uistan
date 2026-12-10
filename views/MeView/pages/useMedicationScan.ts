/**
 * 拍照辨識藥物 — moved unchanged from useMeViewModel (S-stage 我的): same request (recognizeMedicationsFromImage),
 * same merge into medicationDetails / medications, same messages. Only its place on screen changed (我的藥物).
 */
import {useRef, useState} from 'react';
import type {UserProfile} from '../../../utils/types';
import {recognizeMedicationsFromImage} from '../../../services/geminiService';

export function useMedicationScan(profile: UserProfile, setProfile: (p: UserProfile) => void) {
    // 拍照辨識藥物狀態
    const [isScanningMed, setIsScanningMed] = useState<boolean>(false);
    const [scanFeedback, setScanFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    // 處理藥物照片上傳辨識
    const handleMedPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setIsScanningMed(true);
        setScanFeedback(null);

        try {
            const reader = new FileReader();
            reader.onload = async () => {
                try {
                    const base64Data = reader.result as string;
                    const result = await recognizeMedicationsFromImage(base64Data, file.type || 'image/jpeg');
                    
                    if (result && result.medications && result.medications.length > 0) {
                        const existing = profile.medicationDetails || [];
                        const newMeds = [...existing];
                        const recognizedNames: string[] = [];
                        const addedNames: string[] = [];
                        const updatedNames: string[] = [];

                        result.medications.forEach(m => {
                            const trimmedName = m.name.trim();
                            if (!trimmedName) return;
                            recognizedNames.push(trimmedName);
                            const idx = newMeds.findIndex(existingMed =>
                                existingMed.name.toLowerCase() === trimmedName.toLowerCase()
                            );
                            if (idx >= 0) {
                                // 同名藥物：更新現有劑量或用法（業務明細「識別結果的合併規則」）；未辨識到的部分保留原值。
                                const cur = newMeds[idx];
                                const nextDosage = (m.dosage || '').trim() || cur.dosage || '';
                                const nextUsage = (m.usage || '').trim() || cur.usage || '';
                                if (nextDosage !== (cur.dosage || '') || nextUsage !== (cur.usage || '')) {
                                    newMeds[idx] = { ...cur, dosage: nextDosage, usage: nextUsage };
                                    updatedNames.push(cur.name);
                                }
                            } else {
                                newMeds.push({
                                    name: trimmedName,
                                    dosage: (m.dosage || '').trim(),
                                    usage: (m.usage || '').trim()
                                });
                                addedNames.push(trimmedName);
                            }
                        });

                        if (addedNames.length > 0 || updatedNames.length > 0) {
                            setProfile({
                                ...profile,
                                medicationDetails: newMeds,
                                medications: newMeds.map(m => m.name).join('、')
                            });
                            const parts: string[] = [];
                            if (addedNames.length > 0) parts.push(`已成功辨識並添加 ${addedNames.length} 種藥物：${addedNames.join('、')}`);
                            if (updatedNames.length > 0) parts.push(`已更新該藥物的劑量與用法：${updatedNames.join('、')}`);
                            setScanFeedback({ type: 'success', message: parts.join('；') });
                        } else if (recognizedNames.length > 0) {
                            setScanFeedback({
                                type: 'success',
                                message: `已辨識藥物：${recognizedNames.join('、')}（已在清單中）`
                            });
                        } else {
                            setScanFeedback({
                                type: 'error',
                                message: '未能從相片中清晰辨識出藥名，請嘗試拍攝清晰的藥袋標籤或手動輸入。'
                            });
                        }
                    } else {
                        setScanFeedback({
                            type: 'error',
                            message: '未能從相片中清晰辨識出藥名，請嘗試拍攝清晰的藥袋標籤或手動輸入。'
                        });
                    }
                } catch (err: any) {
                    console.error('Med photo scan error:', err);
                    setScanFeedback({
                        type: 'error',
                        message: '辨識時發生錯誤，請確保相片清晰或手動新增藥物。'
                    });
                } finally {
                    setIsScanningMed(false);
                    // 清空 input 讓同張照片可重複觸發
                    if (fileInputRef.current) fileInputRef.current.value = '';
                }
            };
            reader.readAsDataURL(file);
        } catch (error) {
            console.error('File read error:', error);
            setIsScanningMed(false);
            setScanFeedback({
                type: 'error',
                message: '讀取相片失敗，請重試。'
            });
        }
    };

    return {isScanningMed, scanFeedback, setScanFeedback, fileInputRef, handleMedPhotoUpload};
}
