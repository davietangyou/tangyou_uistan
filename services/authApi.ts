/**
 * 認證、裝置管理與賬戶治理 API 封裝（services/ 層）。
 *
 * 遵守源碼衛生規則：所有對 /api/auth/*、/api/devices/*、/api/account/* 的 fetch() 均收斂於此。
 */
import { SyncApiError } from './syncApi';
import { getClientHeaders, resolveApiUrl } from '../platform/runtime';
import { captureAuthResponse, clearAuthToken, getRequestAuthInit, type NativeSocialCredential } from '../platform/auth';

export const PRIVACY_CONSENT_VERSION = 'v1.2-20261225';
/** 僅用於賬號頁「已同意版本」的展示，與私隱頁、條款彈窗顯示的 v1.3 保持一致；不參與同意判斷，也不寫入本機或服務端。 */
export const PRIVACY_CONSENT_DISPLAY_VERSION = 'v1.3-20261225';
const AUTH_REQUEST_TIMEOUT_MS = 15_000;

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

export interface AuthSessionProbeResult {
    session: AuthSessionResponse | null;
    syncDisabled: boolean;
    networkError: boolean;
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

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AUTH_REQUEST_TIMEOUT_MS);
    const authInit = getRequestAuthInit();
    const mergedHeaders = new Headers(authInit.headers);
    for (const [k, v] of Object.entries(getClientHeaders())) mergedHeaders.set(k, v);
    if (init.headers) {
        new Headers(init.headers).forEach((v, k) => mergedHeaders.set(k, v));
    }
    try {
        const res = await fetch(resolveApiUrl(url), {
            ...init,
            ...authInit,
            headers: mergedHeaders,
            signal: controller.signal,
        });
        await captureAuthResponse(res);
        return res;
    } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
            throw new SyncApiError(408, 'TIMEOUT', '連線逾時，請檢查網絡後再試。');
        }
        throw new SyncApiError(0, 'NETWORK_ERROR', '網絡連線失敗，請確認已連上網絡後再試。');
    } finally {
        clearTimeout(timer);
    }
}

/** 將後端 / Better Auth 錯誤碼統一轉為長輩易懂的繁體中文提示。 */
export function formatAuthErrorMessage(err: unknown, fallback = '操作失敗，請稍後再試。'): string {
    if (!(err instanceof SyncApiError)) {
        return err instanceof Error && err.message ? err.message : fallback;
    }
    const code = (err.code || '').toUpperCase();
    const msgLower = (err.message || '').toLowerCase();

    if (err.status === 0 || code === 'NETWORK_ERROR') {
        return '網絡連線失敗，請確認已連上網絡後再試。';
    }
    if (err.status === 408 || code === 'TIMEOUT') {
        return '連線逾時，請檢查網絡後再試。';
    }
    if (err.status === 503 && (code === 'SYNC_DISABLED' || msgLower.includes('sync_disabled'))) {
        return '雲端同步服務目前暫未開啟，本機資料仍可正常使用。';
    }
    if (err.status === 429 || code.includes('RATE_LIMIT') || code.includes('TOO_MANY') || msgLower.includes('too many')) {
        if (err.retryAfterSeconds && err.retryAfterSeconds > 0) {
            return `驗證碼剛剛已發送，請在 ${err.retryAfterSeconds} 秒後再試。`;
        }
        return err.message || '操作過於頻繁，請稍等片刻後再試。';
    }
    if (code === 'OTP_EXPIRED' || msgLower.includes('expired')) {
        return '驗證碼已過期（超過 10 分鐘），請重新發送。';
    }
    if (code === 'MAX_ATTEMPTS_EXCEEDED' || msgLower.includes('max') && msgLower.includes('attempt')) {
        return '輸入錯誤次數過多，請重新發送新的驗證碼。';
    }
    if (code === 'INVALID_OTP' || msgLower.includes('invalid otp') || msgLower.includes('invalid code')) {
        return '驗證碼不正確，請重新核對 6 位數字。';
    }
    if (err.status === 401) {
        return '登入會話已失效或裝置已被移除，請重新登入。';
    }
    return err.message || fallback;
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

    const res = await fetchWithTimeout(url, {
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
        let retryAfterSeconds: number | undefined;
        if (typeof data?.retry_after_seconds === 'number' && Number.isFinite(data.retry_after_seconds)) {
            retryAfterSeconds = Math.max(1, Math.ceil(data.retry_after_seconds));
        } else {
            const headerRetry = Number(res.headers.get('Retry-After'));
            if (Number.isFinite(headerRetry) && headerRetry > 0) {
                retryAfterSeconds = Math.ceil(headerRetry);
            }
        }
        throw new SyncApiError(res.status, code ?? 'HTTP_ERROR', msg, retryAfterSeconds);
    }

    return (data ?? {}) as T;
}

/** 探測當前登入會話，並區分 SYNC_ENABLED 關閉（503）與網絡異常。 */
export async function probeAuthSession(): Promise<AuthSessionProbeResult> {
    try {
        const res = await fetchWithTimeout('/api/auth/get-session', {
            method: 'GET',
            credentials: 'include',
        });
        const data = await parseJsonSafe(res);
        if (res.status === 503 && data?.code === 'SYNC_DISABLED') {
            return { session: null, syncDisabled: true, networkError: false };
        }
        if (!res.ok || !data || !data.user || !data.session) {
            return { session: null, syncDisabled: false, networkError: false };
        }
        return {
            session: data as unknown as AuthSessionResponse,
            syncDisabled: false,
            networkError: false,
        };
    } catch {
        return { session: null, syncDisabled: false, networkError: true };
    }
}

/** 查詢當前登入會話；未登入或 401/503 時返回 null（不拋出干擾匿名使用）。 */
export async function fetchAuthSession(): Promise<AuthSessionResponse | null> {
    const probed = await probeAuthSession();
    return probed.session;
}

/** 發送 6 位郵箱驗證碼（D-08）：僅在後端確認發送成功後返回冷卻秒數（默認 30 秒）。 */
export async function sendEmailLoginOtp(email: string): Promise<{ sent: boolean; cooldownSeconds: number }> {
    const res = await requestAuthJson<{ success?: boolean; sent?: boolean; cooldown_seconds?: number }>(
        '/api/auth/email-otp/send-verification-otp',
        {
            method: 'POST',
            body: { email: email.trim(), type: 'sign-in' },
        }
    );
    const confirmed = res.sent === true || res.success === true;
    if (!confirmed) {
        throw new SyncApiError(503, 'EMAIL_SEND_FAILED', '驗證碼未能確認發送成功，請稍後再試。');
    }
    const cooldownSeconds =
        typeof res.cooldown_seconds === 'number' && res.cooldown_seconds > 0
            ? Math.ceil(res.cooldown_seconds)
            : 30;
    return { sent: true, cooldownSeconds };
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

/** 原生 Google / Apple：用 SDK 取得的 idToken 直呼已有 social 登入 API（不走網頁跳轉）。 */
export async function signInWithNativeSocialCredential(
    credential: NativeSocialCredential
): Promise<{ user: AuthUser }> {
    const body: Record<string, unknown> = {
        provider: credential.provider,
        idToken: {
            token: credential.idToken,
        },
    };
    if (credential.provider === 'apple') {
        if (credential.authorizationCode) {
            // Worker 自訂頂層字段：登入成功後用 authorizationCode 換 refresh_token。
            body.authorizationCode = credential.authorizationCode;
        }
        if (credential.fullName) {
            body.name = credential.fullName;
        }
        if (credential.email) {
            // 僅首次授權可能帶回；後端若忽略多餘字段也無害。
            body.email = credential.email;
        }
    }
    return requestAuthJson<{ user: AuthUser }>('/api/auth/sign-in/social', {
        method: 'POST',
        body,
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
    await clearAuthToken();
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
export async function updateDeviceAlias(
    currentDeviceId: string,
    targetDeviceId: string,
    alias: string
): Promise<DeviceItem> {
    const res = await requestAuthJson<{ device: DeviceItem }>(
        `/api/devices/${encodeURIComponent(targetDeviceId)}`,
        {
            method: 'PATCH',
            deviceId: currentDeviceId,
            body: { device_alias: alias.trim() || null },
        }
    );
    return res.device;
}

export async function revokeDeviceById(
    currentDeviceId: string,
    targetDeviceId: string,
    options?: { wipeLocal?: boolean }
): Promise<void> {
    await requestAuthJson(`/api/devices/${encodeURIComponent(targetDeviceId)}`, {
        method: 'DELETE',
        deviceId: currentDeviceId,
        body: options?.wipeLocal ? { wipe_local: true } : undefined,
    });
}

export async function ackDeviceRemoteWipe(deviceId: string): Promise<void> {
    try {
        await requestAuthJson('/api/devices/wipe-ack', {
            method: 'POST',
            deviceId,
        });
    } catch {
        // 冪等確認失敗不影響本機已完成的清理
    }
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
