/**
 * 限時只讀照護連結前端網絡層（所有 fetch 集中於 services/ 下，符合源碼衛生規則）。
 */
import { getClientHeaders, resolveApiUrl } from '../platform/runtime';
import { getRequestAuthInit } from '../platform/auth';
import { localStore } from '../domain';

export interface CareLinkItem {
    id: string;
    label: string | null;
    scope: string;
    created_at: number;
    expires_at: number;
    view_count: number;
    last_viewed_at: number | null;
}

export interface ListCareLinksResponse {
    protocol_version: number;
    server_now: number;
    max_active: number;
    links: CareLinkItem[];
}

export interface CreateCareLinkResponse {
    protocol_version: number;
    link: CareLinkItem;
    token: string;
    share_path: string;
}

export interface CaregiverPublicSummary {
    protocol_version: number;
    readonly: true;
    meta: {
        label: string | null;
        scope: string;
        created_at: number;
        expires_at: number;
        data_updated_at: number | null;
        server_now: number;
    };
    profile: {
        name?: string;
        diabetesType?: string;
        otherDiabetesType?: string;
        yearsWithDiabetes?: string;
        isInsulinUser?: boolean;
        medications?: string;
        medicationDetails?: Array<{ name?: string; dosage?: string; usage?: string }>;
        conditions?: string[];
        nextClinicDate?: string;
        nextClinicTime?: string;
        nextClinicLocation?: string;
        nextClinicQuestions?: string[];
    };
    glucose_stats_30d: {
        count: number;
        avg: number | null;
        min: number | null;
        max: number | null;
        hypo_count: number;
    };
    glucose_records: Array<{
        id: string;
        timeType: string;
        value: string;
        date: string;
        timestamp: number;
        mealTag?: string;
        symptoms?: string[];
        dietNote?: string;
        exerciseNote?: string;
        illnessNote?: string;
        medicationNote?: string;
        bpSystolic?: string;
        bpDiastolic?: string;
        pulse?: string;
    }>;
    hba1c_records: Array<{
        id: string;
        value: string;
        date: string;
        timestamp: number;
    }>;
}

export class CareLinkApiError extends Error {
    readonly status: number;
    readonly code: string;
    readonly retryAfterSeconds?: number;

    constructor(status: number, code: string, message: string, retryAfterSeconds?: number) {
        super(message);
        this.name = 'CareLinkApiError';
        this.status = status;
        this.code = code;
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

async function parseError(res: Response, fallback: string): Promise<CareLinkApiError> {
    try {
        const data = (await res.json()) as {
            code?: string;
            error?: string;
            retry_after_seconds?: number;
        };
        return new CareLinkApiError(
            res.status,
            data.code || `HTTP_${res.status}`,
            data.error || fallback,
            typeof data.retry_after_seconds === 'number' ? data.retry_after_seconds : undefined
        );
    } catch {
        return new CareLinkApiError(res.status, `HTTP_${res.status}`, fallback);
    }
}


function careFetch(path: string, init: RequestInit, publicEndpoint = false): Promise<Response> {
    const authInit = getRequestAuthInit({ publicEndpoint });
    const mergedHeaders = new Headers(authInit.headers);
    for (const [k, v] of Object.entries(getClientHeaders())) mergedHeaders.set(k, v);
    if (init.headers) {
        new Headers(init.headers).forEach((v, k) => mergedHeaders.set(k, v));
    }
    return fetch(resolveApiUrl(path), {
        ...init,
        ...authInit,
        headers: mergedHeaders,
    });
}

export async function listCareLinks(): Promise<ListCareLinksResponse> {
    const res = await careFetch('/api/care-links', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: {
            'x-device-id': localStore.getDeviceId(),
        },
    });
    if (!res.ok) {
        throw await parseError(res, '暫時無法讀取照護連結清單，請稍後再試。');
    }
    return (await res.json()) as ListCareLinksResponse;
}

export async function createCareLink(
    ttlHours: 24 | 168,
    label?: string
): Promise<CreateCareLinkResponse> {
    const res = await careFetch('/api/care-links', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
            'Content-Type': 'application/json',
            'x-device-id': localStore.getDeviceId(),
        },
        body: JSON.stringify({
            ttl_hours: ttlHours,
            label: label?.trim() || undefined,
        }),
    });
    if (!res.ok) {
        throw await parseError(res, '暫時無法產生照護連結，請稍後再試。');
    }
    return (await res.json()) as CreateCareLinkResponse;
}

export async function revokeCareLink(id: string): Promise<void> {
    const res = await careFetch(`/api/care-links/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        cache: 'no-store',
        headers: {
            'x-device-id': localStore.getDeviceId(),
        },
    });
    if (!res.ok) {
        throw await parseError(res, '撤銷照護連結失敗，請稍後再試。');
    }
}

export async function viewCareLinkPublic(token: string): Promise<CaregiverPublicSummary> {
    const res = await careFetch('/api/care/view', {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ token }),
    }, true);
    if (!res.ok) {
        throw await parseError(res, '這條照護連結無效、已過期或已被撤銷。');
    }
    return (await res.json()) as CaregiverPublicSummary;
}
