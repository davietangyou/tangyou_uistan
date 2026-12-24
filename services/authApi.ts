/**
 * 認證、裝置管理與賬戶治理 API 封裝（services/ 層）。
 *
 * 遵守源碼衛生規則：所有對 /api/auth/*、/api/devices/*、/api/account/* 的 fetch() 均收斂於此。
 */
import { SyncApiError } from './syncApi';

export const PRIVACY_CONSENT_VERSION = 'v1.0-20261224';

export interface AuthUser {
    id: string;
    email: string;
    name: string;
    emailVerified?: boolean;
    image?: string | null;
    privacyConsentVersion?: string | null;
    privacyConsentedAt?: number | null;
}

export interface AuthSessionResponse {
    user: AuthUser;
    session: {
        id: string;
        userId: string;
        expiresAt: string;
        deviceId?: string | null;
    };
}

export interface DeviceItem {
    device_id: string;
    device_name: string;
    device_alias: string | null;
    platform: string;
    status: string;
    last_sync_at: number | null;
    created_at: number;
    updated_at: number;
    is_current: boolean;
}

export interface WipeAccountDataResponse {
    protocol_version: number;
    account_wipe_epoch: number;
    latest_seq: number;
    wiped_at: number;
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown> | null> {
    try {
        const text = await res.text();
        if (!text) return null;
        return JSON.parse(text) as Record<string, unknown>;
    } catch {
        return null;
    }
}

async function requestAuthJson<T>(
    url: string,
    options: {
        method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
        deviceId?: string;
        body?: unknown;
    } = {}
): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.deviceId) headers['X-Device-Id'] = options.deviceId;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetch(url, {
        method: options.method ?? 'GET',
        credentials: 'include',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const data = await parseJsonSafe(res);
    if (!res.ok) {
        const code = typeof data?.code === 'string' ? data.code : undefined;
        const msg =
            (typeof data?.error === 'string' && data.error) ||
            (typeof data?.message === 'string' && data.message) ||
            `請求失敗（HTTP ${res.status}）`;
        throw new SyncApiError(res.status, code ?? 'HTTP_ERROR', msg);
    }

    return (data ?? {}) as T;
}

/** 查詢當前登入會話；未登入或 401/503 時返回 null（不拋出干擾匿名使用）。 */
export async function fetchAuthSession(): Promise<AuthSessionResponse | null> {
    try {
        const res = await fetch('/api/auth/get-session', {
            method: 'GET',
            credentials: 'include',
        });
        if (!res.ok) return null;
        const data = await parseJsonSafe(res);
        if (!data || !data.user || !data.session) return null;
        return data as unknown as AuthSessionResponse;
    } catch {
        return null;
    }
}

/** 發送 6 位郵箱驗證碼（D-08）。 */
export async function sendEmailLoginOtp(email: string): Promise<void> {
    await requestAuthJson('/api/auth/email-otp/send-verification-otp', {
        method: 'POST',
        body: { email: email.trim(), type: 'sign-in' },
    });
}

/** 提交 6 位郵箱驗證碼完成登入（D-08）。 */
export async function signInWithEmailOtp(
    email: string,
    otp: string
): Promise<{ user: AuthUser }> {
    return requestAuthJson<{ user: AuthUser }>('/api/auth/sign-in/email-otp', {
        method: 'POST',
        body: { email: email.trim(), otp: otp.trim() },
    });
}

/** 發起 Google OAuth 登入，返回需跳轉的授權網址。 */
export async function startGoogleSignIn(callbackURL: string): Promise<{ url?: string; redirect?: boolean }> {
    return requestAuthJson<{ url?: string; redirect?: boolean }>('/api/auth/sign-in/social', {
        method: 'POST',
        body: { provider: 'google', callbackURL },
    });
}

/** 退出登入（D-06 / D-15：只清會話，本機資料完整保留）。 */
export async function signOutAccount(): Promise<void> {
    try {
        await requestAuthJson('/api/auth/sign-out', {
            method: 'POST',
            body: {},
        });
    } catch {
        // 會話已過期或已撤銷時仍視為退出完成
    }
}

/** 獲取當前賬戶下所有已登入裝置列表（D-12）。 */
export async function fetchDeviceList(deviceId: string): Promise<DeviceItem[]> {
    const res = await requestAuthJson<{ devices?: DeviceItem[] }>('/api/devices', {
        method: 'GET',
        deviceId,
    });
    return Array.isArray(res.devices) ? res.devices : [];
}

/** 移除指定裝置（D-12：撤銷其會話，該裝置本機資料保留）。 */
export async function revokeDeviceById(currentDeviceId: string, targetDeviceId: string): Promise<void> {
    await requestAuthJson(`/api/devices/${encodeURIComponent(targetDeviceId)}`, {
        method: 'DELETE',
        deviceId: currentDeviceId,
    });
}

/** 記錄用戶對香港 PDPO 私隱政策與雲端同步條款的同意（D-02）。 */
export async function submitPrivacyConsent(
    deviceId: string,
    version: string = PRIVACY_CONSENT_VERSION
): Promise<{ privacy_consent_version: string; privacy_consented_at: number }> {
    return requestAuthJson('/api/account/consent', {
        method: 'POST',
        deviceId,
        body: { privacy_consent_version: version },
    });
}

/** 重置賬戶所有雲端資料並通知其他已登入裝置同步清空（D-07）。 */
export async function wipeCloudAccountData(deviceId: string): Promise<WipeAccountDataResponse> {
    return requestAuthJson<WipeAccountDataResponse>('/api/account/wipe-data', {
        method: 'POST',
        deviceId,
        body: {},
    });
}

/** 註銷雲端賬戶與雲端資料（D-09 / D-17：只刪雲端，保留本機資料）。 */
export async function deleteCloudAccount(deviceId: string): Promise<{ deleted: boolean }> {
    return requestAuthJson<{ deleted: boolean }>('/api/account/delete', {
        method: 'POST',
        deviceId,
        body: {},
    });
}
