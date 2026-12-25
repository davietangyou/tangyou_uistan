/**
 * /Users/davie/Desktop/EffLearn/tangyou_uistan/services/dataService.ts
 *
 * 数据服务层
 * 负责处理所有与后端 API 的交互，包括文件上传。
 * 同时包含纯数据转换辅助函数（如 Profile 自动写回）。
 */

import { UserProfile, DecisionResult } from "../utils/types";
import { getUploadApiBase, isNative } from "../platform/runtime";

// === API 配置 ===
// 保持原有的长路径结构
const API_PATH = '/chtatain-datacent/client-api/tangserv/newyshwo/vidoquse';

// 經由 platform/runtime 取得上報基址，避免 Capacitor 原生 WebView 的 localhost 被誤判為本地開發機
const getApiBase = () => `${getUploadApiBase()}${API_PATH}`;

const isLocalEnv = () => !isNative() && getUploadApiBase().startsWith('http://localhost');

// 调试日志，方便确认当前连接的地址
console.log(`[DataService] Current Environment: ${isLocalEnv() ? 'Local' : 'Production'}, API Base: ${getApiBase()}`);

const getUploadUrl = () => `${getApiBase()}/fileupload`;
const getDownloadBase = () => `${getApiBase()}/fileget`;

// 统一的鉴权 Header
// 行為請勿更改：此為歷史硬編碼，不是環境變量；改動會影響線上上報鑒權。
const BASE_HEADERS = {
    'fixed-pwd': '8875be1014764426',
};

/**
 * 上传单个文件（录音或 JSON 数据）
 *
 * @param blob - 要上传的文件 Blob 对象
 * @param filename - 文件名
 * @returns Promise<string> - 返回文件的下载链接 (URL)
 */
export const uploadFile = async (blob: Blob, filename: string): Promise<string> => {
    const formData = new FormData();
    formData.append('file', blob, filename);

    const res = await fetch(getUploadUrl(), {
        method: 'POST',
        headers: {
            ...BASE_HEADERS,
            'check-same-md5': 'true'
        },
        body: formData
    });

    if (!res.ok) {
        throw new Error(`Upload failed: ${res.statusText}`);
    }

    const json = await res.json();

    // 构造并返回下载链接
    return `${getDownloadBase()}/${json.alphathought_anon_id}/${json.filename}`;
};

/**
 * Split Write-back Logic (Corresponds to Flowchart Stage B)
 * 将 AI 返回的 extractedProfileData 合并到用户 Profile 中。
 * - Auto-write: Explicit, low-risk fields.
 */
export function applyProfileUpdate(
    currentProfile: UserProfile,
    extracted?: DecisionResult['extractedProfileData']
): UserProfile {
    if (!extracted) return currentProfile;

    const newProfile = { ...currentProfile };

    // 1. Stated Concern & Themes
    if (extracted.statedConcern) {
        const concerns = newProfile.expressedConcerns || [];
        if (!concerns.includes(extracted.statedConcern)) {
            newProfile.expressedConcerns = [...concerns, extracted.statedConcern];
        }
    }

    if (extracted.scenarioTheme) {
        const themes = newProfile.recentQuestionThemes || [];
        if (!themes.includes(extracted.scenarioTheme)) {
            newProfile.recentQuestionThemes = [...themes, extracted.scenarioTheme];
        }
    }

    // 2. Caregiver Involvement
    if (extracted.caregiverMentioned === true) {
        newProfile.hasCaregiverSupport = true;
    }

    // 3. Education Topics
    if (extracted.educationTopic) {
        const topics = newProfile.educationTopicsViewed || [];
        if (!topics.includes(extracted.educationTopic)) {
            newProfile.educationTopicsViewed = [...topics, extracted.educationTopic];
        }
    }

    // 4. Stated Preference Signals
    if (extracted.preference) {
        const prefs = newProfile.preferenceSignals || [];
        if (!prefs.includes(extracted.preference)) {
            newProfile.preferenceSignals = [...prefs, extracted.preference];
        }
    }

    // 5. Inferred Notes & Risk Signals (Flagged for Review)
    if (extracted.inferredNote) {
        const notes = newProfile.inferredNotes || [];
        if (!notes.includes(extracted.inferredNote)) {
            newProfile.inferredNotes = [...notes, extracted.inferredNote];
        }
    }

    if (extracted.riskSignal) {
        const risks = newProfile.riskSignals || [];
        if (!risks.includes(extracted.riskSignal)) {
            newProfile.riskSignals = [...risks, extracted.riskSignal];
        }
    }

    return newProfile;
}