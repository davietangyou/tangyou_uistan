export type ClientPlatform = 'web' | 'ios-app' | 'android-app';

export interface DeviceInfo {
    platform: ClientPlatform;
    isNative: boolean;
    userAgent: string;
    appVersion: string;
}

export interface RuntimeAdapter {
    platform: ClientPlatform;
    isNative: boolean;
    appVersion: string;
    resolveApiUrl(path: string): string;
    getPublicWebOrigin(): string;
    getUploadApiBase(): string;
    getDeviceInfo(): DeviceInfo;
    getClientHeaders(): Record<string, string>;
}

const DEFAULT_PUBLIC_ORIGIN = 'https://tangyou-app.alphathought.org';

function defaultAppVersion(): string {
    try {
        const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
        return env?.VITE_APP_VERSION || 'web';
    } catch {
        return 'web';
    }
}

const webRuntimeAdapter: RuntimeAdapter = {
    platform: 'web',
    isNative: false,
    appVersion: defaultAppVersion(),
    resolveApiUrl(path: string): string {
        return path;
    },
    getPublicWebOrigin(): string {
        if (typeof window !== 'undefined' && window.location?.origin) {
            return window.location.origin;
        }
        return DEFAULT_PUBLIC_ORIGIN;
    },
    getUploadApiBase(): string {
        if (!this.isNative && typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
            return 'http://localhost:8002';
        }
        return DEFAULT_PUBLIC_ORIGIN;
    },
    getDeviceInfo(): DeviceInfo {
        return {
            platform: 'web',
            isNative: false,
            userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
            appVersion: this.appVersion,
        };
    },
    getClientHeaders(): Record<string, string> {
        // Web requests carry no extra headers so existing HTTP contracts stay byte-for-byte unchanged.
        // Native adapters override this to attach X-Client-Platform and X-App-Version.
        return {};
    },
};

let currentRuntime: RuntimeAdapter = webRuntimeAdapter;

export function registerRuntimeAdapter(adapter: RuntimeAdapter): void {
    currentRuntime = adapter;
}

export function getPlatform(): ClientPlatform {
    return currentRuntime.platform;
}

export function isNative(): boolean {
    return currentRuntime.isNative;
}

export function getAppVersion(): string {
    return currentRuntime.appVersion;
}

export function resolveApiUrl(path: string): string {
    return currentRuntime.resolveApiUrl(path);
}

export function getPublicWebOrigin(): string {
    return currentRuntime.getPublicWebOrigin();
}

export function getUploadApiBase(): string {
    return currentRuntime.getUploadApiBase();
}

export function getDeviceInfo(): DeviceInfo {
    return currentRuntime.getDeviceInfo();
}

export function getClientHeaders(): Record<string, string> {
    return currentRuntime.getClientHeaders();
}

export const runtime = {
    get platform(): ClientPlatform {
        return currentRuntime.platform;
    },
    get isNative(): boolean {
        return currentRuntime.isNative;
    },
    get appVersion(): string {
        return currentRuntime.appVersion;
    },
    resolveApiUrl,
    getPublicWebOrigin,
    getUploadApiBase,
    getDeviceInfo,
    getClientHeaders,
};
