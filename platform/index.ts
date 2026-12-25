import { hydrateStorage } from '../domain/storage';
export { runtime, registerRuntimeAdapter, getPlatform, isNative, getAppVersion, resolveApiUrl, getPublicWebOrigin, getUploadApiBase, getDeviceInfo, getClientHeaders } from './runtime';
export type { ClientPlatform, DeviceInfo, RuntimeAdapter } from './runtime';
export { auth, registerAuthAdapter, getSupportedAuthMethods, getRequestAuthInit, captureAuthResponse, clearAuthToken, acquireNativeSocialCredential } from './auth';
export type { AuthMethod, NativeSocialCredential, RequestAuthOptions, AuthAdapter } from './auth';
export { io, registerIoAdapter, copyText, share, shareFile, saveTextFile, printReport } from './io';
export type { SharePayload, ShareFilePayload, ShareFileOutcome, IoAdapter } from './io';
export { navigation, registerNavigationAdapter, safeReload, registerBackHandler, dispatchBack } from './navigation';
export type { BackHandler, NavigationAdapter } from './navigation';
export { speech, registerSpeechAdapter, getSpeechRecognitionConstructor, isWebSpeechAvailable } from './speech';
export type { SpeechRecognitionCtor, SpeechAdapter } from './speech';

let bootstrapPromise: Promise<void> | null = null;

/**
 * Initialize the active platform shell before React mounts.
 * On Web, hydrates synchronously (no-op) so legacy localStorage data is untouched.
 * Native shells register their adapters before calling bootstrapPlatform().
 */
export function bootstrapPlatform(): Promise<void> {
    if (!bootstrapPromise) {
        bootstrapPromise = hydrateStorage();
    }
    return bootstrapPromise;
}
