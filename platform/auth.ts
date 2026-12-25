export type AuthMethod = 'otp' | 'google' | 'apple';

export type NativeSocialCredential =
    | { provider: 'google'; idToken: string }
    | { provider: 'apple'; idToken: string; authorizationCode?: string; fullName?: string; email?: string };

export interface RequestAuthOptions {
    /** Public endpoints (e.g. POST /api/care/view) must never send cookies or Authorization headers. */
    publicEndpoint?: boolean;
}

export interface AuthAdapter {
    supportedMethods: readonly AuthMethod[];
    getRequestAuthInit(options?: RequestAuthOptions): RequestInit;
    captureAuthResponse(res: Response): Promise<void> | void;
    clearAuthToken(): Promise<void> | void;
    acquireNativeSocialCredential(provider: 'google' | 'apple'): Promise<NativeSocialCredential | null>;
}

const webAuthAdapter: AuthAdapter = {
    supportedMethods: ['otp', 'google'],
    getRequestAuthInit(options?: RequestAuthOptions): RequestInit {
        if (options?.publicEndpoint) {
            return { credentials: 'omit' };
        }
        return { credentials: 'include' };
    },
    captureAuthResponse(): void {
        // Web relies on HttpOnly session cookies managed by the browser.
    },
    clearAuthToken(): void {
        // Web session cookie is cleared by the server on sign-out.
    },
    async acquireNativeSocialCredential(): Promise<NativeSocialCredential | null> {
        return null;
    },
};

let currentAuth: AuthAdapter = webAuthAdapter;

export function registerAuthAdapter(adapter: AuthAdapter): void {
    currentAuth = adapter;
}

export function getSupportedAuthMethods(): readonly AuthMethod[] {
    return currentAuth.supportedMethods;
}

export function getRequestAuthInit(options?: RequestAuthOptions): RequestInit {
    if (options?.publicEndpoint) {
        return { credentials: 'omit' };
    }
    return currentAuth.getRequestAuthInit(options);
}

export function captureAuthResponse(res: Response): Promise<void> | void {
    return currentAuth.captureAuthResponse(res);
}

export function clearAuthToken(): Promise<void> | void {
    return currentAuth.clearAuthToken();
}

export function acquireNativeSocialCredential(provider: 'google' | 'apple'): Promise<NativeSocialCredential | null> {
    return currentAuth.acquireNativeSocialCredential(provider);
}

export const auth = {
    get supportedMethods(): readonly AuthMethod[] {
        return currentAuth.supportedMethods;
    },
    getRequestAuthInit,
    captureAuthResponse,
    clearAuthToken,
    acquireNativeSocialCredential,
};
