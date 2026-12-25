/**
 * 前端同步網絡層（所有 /api/sync/* 與 /api/devices/register 請求均收攏在 services/ 下，遵守源碼衛生規則）。
 * 同時從響應頭 Date / server_now 校準本機與服務端時鐘偏移量 clock_offset_ms。
 */
import { getClientHeaders, resolveApiUrl } from '../platform/runtime';
import { getRequestAuthInit } from '../platform/auth';
import type { SyncOutboxOp } from '../domain';

export const SYNC_PROTOCOL_VERSION = 1;

export interface SyncFieldConflict {
    op_id: string;
    namespace: 'profile' | 'profile_ui';
    field_key: string;
    local_value: unknown;
    remote_value: unknown;
    remote_seq: number;
    remote_updated_at: number;
    remote_device_id: string;
    remote_device_name: string;
}

export interface SyncAppliedResult {
    op_id: string;
    server_seq: number;
    status: 'applied' | 'converged' | 'merged' | 'discarded' | 'ignored';
    merged_value?: unknown;
}

export interface SyncPullResponse {
    ok: true;
    protocol_version: number;
    server_now: number;
    latest_seq: number;
    account_wipe_epoch: number;
    wipe_seq: number | null;
    chat_clear_epoch: number;
    chat_cleared_at: number | null;
    chat_clear_seq: number | null;
    reset_cursor: boolean;
    wiped_reset: boolean;
    has_more: boolean;
    next_cursor: number;
    changes: {
        profile_fields: Array<{
            namespace: 'profile' | 'profile_ui';
            field_key: string;
            value: unknown;
            field_kind: string;
            updated_at: number;
            updated_by_device: string;
            server_seq: number;
        }>;
        glucose_records: Array<{
            record_id: string;
            payload: Record<string, unknown> | null;
            measured_at: number;
            updated_at: number;
            deleted_at: number | null;
            updated_by_device: string;
            server_seq: number;
        }>;
        hba1c_records: Array<{
            record_id: string;
            payload: Record<string, unknown> | null;
            recorded_at: number;
            updated_at: number;
            deleted_at: number | null;
            updated_by_device: string;
            server_seq: number;
        }>;
        chat_messages: Array<{
            message_id: string;
            payload: Record<string, unknown> | null;
            created_at: number;
            updated_by_device: string;
            server_seq: number;
        }>;
        account_meta_kv: Array<{
            meta_key: 'clinic_status' | 'setup';
            value: unknown;
            updated_at: number;
            updated_by_device: string;
            server_seq: number;
        }>;
    };
}

export interface SyncPushResponse {
    ok: true;
    protocol_version: number;
    server_now: number;
    latest_seq: number;
    account_wipe_epoch: number;
    chat_clear_epoch: number;
    chat_cleared_at: number | null;
    chat_clear_seq: number | null;
    rejected_by_wipe: boolean;
    applied: SyncAppliedResult[];
    conflicts: SyncFieldConflict[];
}

export class SyncApiError extends Error {
    readonly status: number;
    readonly code: string;
    readonly retryAfterSeconds?: number;

    constructor(status: number, code: string, message: string, retryAfterSeconds?: number) {
        super(message);
        this.name = 'SyncApiError';
        this.status = status;
        this.code = code;
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

let clockOffsetMs = 0;

export function getClockOffsetMs(): number {
    return clockOffsetMs;
}

export function calibratedNow(): number {
    return Date.now() + clockOffsetMs;
}

function updateClockOffset(response: Response, serverNow?: number): void {
    const localNow = Date.now();
    if (typeof serverNow === 'number' && Number.isFinite(serverNow) && serverNow > 0) {
        clockOffsetMs = serverNow - localNow;
        return;
    }
    const dateHdr = response.headers.get('date');
    if (dateHdr) {
        const parsed = Date.parse(dateHdr);
        if (Number.isFinite(parsed) && parsed > 0) {
            clockOffsetMs = parsed - localNow;
        }
    }
}

async function parseApiResponse<T>(response: Response): Promise<T> {
    let data: Record<string, unknown> | null = null;
    try {
        data = (await response.json()) as Record<string, unknown>;
    } catch {
        data = null;
    }
    updateClockOffset(response, typeof data?.server_now === 'number' ? data.server_now : undefined);

    if (!response.ok) {
        const code = typeof data?.code === 'string' ? data.code : `HTTP_${response.status}`;
        const message = typeof data?.error === 'string' ? data.error : `Sync request failed (${response.status})`;
        throw new SyncApiError(response.status, code, message);
    }
    return data as unknown as T;
}


function syncFetch(path: string, init: RequestInit): Promise<Response> {
    const authInit = getRequestAuthInit();
    const mergedHeaders = new Headers(authInit.headers);
    for (const [k, v] of Object.entries(getClientHeaders())) mergedHeaders.set(k, v);
    if (init.headers) {
        new Headers(init.headers).forEach((v, k) => mergedHeaders.set(k, v));
    }
    return fetch(resolveApiUrl(path), { ...authInit, ...init, headers: mergedHeaders });
}

export async function registerDevice(input: {
    deviceId: string;
    deviceName: string;
    platform: string;
    privacyConsentVersion?: string;
}): Promise<{ ok: boolean }> {
    let response: Response;
    try {
        response = await syncFetch('/api/devices/register', {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                'X-Device-Id': input.deviceId,
            },
            body: JSON.stringify({
                device_id: input.deviceId,
                device_name: input.deviceName,
                platform: input.platform,
                ...(input.privacyConsentVersion ? { privacy_consent_version: input.privacyConsentVersion } : {}),
            }),
        });
    } catch (error) {
        throw new SyncApiError(0, 'NETWORK_ERROR', error instanceof Error ? error.message : 'Network error');
    }
    return parseApiResponse<{ ok: boolean }>(response);
}

export async function fetchSyncPull(input: {
    deviceId: string;
    cursor: number;
    knownWipeEpoch: number;
    limit?: number;
}): Promise<SyncPullResponse> {
    const params = new URLSearchParams({
        cursor: String(Math.max(0, Math.floor(input.cursor))),
        knownWipeEpoch: String(Math.max(0, Math.floor(input.knownWipeEpoch))),
        limit: String(input.limit ?? 500),
        protocol_version: String(SYNC_PROTOCOL_VERSION),
    });

    let response: Response;
    try {
        response = await syncFetch(`/api/sync/pull?${params.toString()}`, {
            method: 'GET',
            credentials: 'include',
            headers: {
                'X-Device-Id': input.deviceId,
                'X-Protocol-Version': String(SYNC_PROTOCOL_VERSION),
            },
        });
    } catch (error) {
        throw new SyncApiError(0, 'NETWORK_ERROR', error instanceof Error ? error.message : 'Network error');
    }
    return parseApiResponse<SyncPullResponse>(response);
}

export async function postSyncPush(input: {
    deviceId: string;
    clientWipeEpoch: number;
    clientChatClearEpoch: number;
    operations: SyncOutboxOp[];
}): Promise<SyncPushResponse> {
    let response: Response;
    try {
        response = await syncFetch('/api/sync/push', {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                'X-Device-Id': input.deviceId,
                'X-Protocol-Version': String(SYNC_PROTOCOL_VERSION),
            },
            body: JSON.stringify({
                protocol_version: SYNC_PROTOCOL_VERSION,
                client_wipe_epoch: input.clientWipeEpoch,
                client_chat_clear_epoch: input.clientChatClearEpoch,
                operations: input.operations,
            }),
        });
    } catch (error) {
        throw new SyncApiError(0, 'NETWORK_ERROR', error instanceof Error ? error.message : 'Network error');
    }
    return parseApiResponse<SyncPushResponse>(response);
}

export interface ProfileFieldHistoryItem {
    id: string;
    namespace: 'profile' | 'profile_ui';
    field_key: string;
    previous_value: unknown;
    next_value: unknown;
    previous_device_id: string | null;
    next_device_id: string;
    created_at: number;
}

export async function fetchProfileHistory(
    deviceId: string
): Promise<{ retention_days: number; items: ProfileFieldHistoryItem[] }> {
    const response = await syncFetch('/api/sync/history', {
        method: 'GET',
        credentials: 'include',
        headers: {
            Accept: 'application/json',
            'X-Device-Id': deviceId,
            'X-Sync-Protocol': String(SYNC_PROTOCOL_VERSION),
        },
    });
    return parseApiResponse<{ retention_days: number; items: ProfileFieldHistoryItem[] }>(response);
}
