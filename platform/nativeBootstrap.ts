/**
 * Native Capacitor shell registration.
 * Only loaded when VITE_APP_SHELL=capacitor. Web builds must not import this module
 * at top level so the default web adapters stay untouched.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { registerStorageDriver, type StorageDriver } from '../domain/storage';
import { registerRuntimeAdapter, type RuntimeAdapter } from './runtime';
import { registerAuthAdapter, type AuthAdapter } from './auth';
import { registerIoAdapter, type IoAdapter, type ShareFileOutcome, type ShareFilePayload, type SharePayload } from './io';
import { webIoAdapter } from './io';
import { getBrowserSpeechRecognitionConstructor, registerSpeechAdapter, type SpeechAdapter, type SpeechRecognitionCtor } from './speech';
import { dispatchBack } from './navigation';
import { registerHapticsAdapter, type HapticsAdapter, type HapticImpactStyle, type HapticNotificationType } from './haptics';
import { bootstrapPlatform } from './index';
import { transcribeAudio } from '../services/geminiService';

const PUBLIC_ORIGIN = 'https://tangyou-app.alphathought.org';
const KV_DIR = 'dia_kv';

function appVersion(): string {
  try {
    return import.meta.env.VITE_APP_VERSION || 'ios-dev';
  } catch {
    return 'ios-dev';
  }
}

function createIosRuntimeAdapter(): RuntimeAdapter {
  const version = appVersion();
  return {
    platform: 'ios-app',
    isNative: true,
    appVersion: version,
    resolveApiUrl(path: string): string {
      if (/^https?:\/\//i.test(path)) return path;
      const normalized = path.startsWith('/') ? path : `/${path}`;
      return `${PUBLIC_ORIGIN}${normalized}`;
    },
    getPublicWebOrigin(): string {
      return PUBLIC_ORIGIN;
    },
    getUploadApiBase(): string {
      return PUBLIC_ORIGIN;
    },
    getDeviceInfo() {
      return {
        platform: 'ios-app' as const,
        isNative: true,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        appVersion: version,
      };
    },
    getClientHeaders(): Record<string, string> {
      return {
        'X-Client-Platform': 'ios-app',
        'X-App-Version': version,
      };
    },
  };
}

function encodeKey(key: string): string {
  return encodeURIComponent(key);
}

function decodeKey(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function createFilesystemStorageDriver(): StorageDriver {
  const mem = new Map<string, string>();
  // Pending dirty keys coalesced across rapid setItem/removeItem calls (null = delete).
  const pendingWrites = new Map<string, string | null>();
  let dirEnsured = false;
  let drainScheduled = false;
  let flushChain: Promise<void> = Promise.resolve();

  async function ensureDir(): Promise<void> {
    if (dirEnsured) return;
    try {
      await Filesystem.mkdir({
        path: KV_DIR,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {
      // Directory may already exist.
    }
    dirEnsured = true;
  }

  async function writeAtomic(key: string, value: string): Promise<void> {
    const file = encodeKey(key);
    const tmpPath = `${KV_DIR}/${file}.tmp`;
    const finalPath = `${KV_DIR}/${file}`;
    await Filesystem.writeFile({
      path: tmpPath,
      directory: Directory.Data,
      data: value,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    // Capacitor Filesystem has no rename on all platforms; overwrite final then remove tmp.
    await Filesystem.writeFile({
      path: finalPath,
      directory: Directory.Data,
      data: value,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    try {
      await Filesystem.deleteFile({ path: tmpPath, directory: Directory.Data });
    } catch {
      // tmp cleanup is best-effort
    }
  }

  async function deleteKeyFile(key: string): Promise<void> {
    const file = encodeKey(key);
    try {
      await Filesystem.deleteFile({
        path: `${KV_DIR}/${file}`,
        directory: Directory.Data,
      });
    } catch {
      // missing file is fine
    }
  }

  // Failed writes are retained so a later flush can retry them before reloading.
  const failedWrites = new Map<string, string | null>();

  async function drainPending(retryFailed = false): Promise<void> {
    if (retryFailed && failedWrites.size > 0) {
      const retry = new Map(failedWrites);
      for (const [key, value] of pendingWrites) retry.set(key, value);
      failedWrites.clear();
      pendingWrites.clear();
      for (const [key, value] of retry) pendingWrites.set(key, value);
    }

    let hadError = false;
    let firstError: unknown;
    while (pendingWrites.size > 0) {
      const batch = [...pendingWrites.entries()];
      pendingWrites.clear();
      const hasWrite = batch.some(([, v]) => v !== null);
      if (hasWrite) await ensureDir();
      for (const [key, value] of batch) {
        try {
          if (value === null) await deleteKeyFile(key);
          else await writeAtomic(key, value);
          failedWrites.delete(key);
        } catch (error) {
          failedWrites.set(key, value);
          if (!hadError) {
            hadError = true;
            firstError = error;
          }
        }
      }
    }
    if (hadError) throw firstError;
  }

  function scheduleDrain(): Promise<void> {
    if (!drainScheduled) {
      drainScheduled = true;
      flushChain = flushChain.then(
        async () => {
          drainScheduled = false;
          await drainPending();
        },
        async () => {
          drainScheduled = false;
          await drainPending();
        },
      );
    }
    return flushChain;
  }

  return {
    getItem(key: string): string | null {
      return mem.has(key) ? (mem.get(key) as string) : null;
    },
    setItem(key: string, value: string): void {
      if (mem.get(key) === value) return;
      mem.set(key, value);
      pendingWrites.set(key, value);
      void scheduleDrain();
    },
    removeItem(key: string): void {
      mem.delete(key);
      pendingWrites.set(key, null);
      void scheduleDrain();
    },
    clear(): void {
      const keys = [...mem.keys()];
      mem.clear();
      for (const key of keys) {
        pendingWrites.set(key, null);
      }
      void scheduleDrain();
    },
    listKeys(): string[] {
      return [...mem.keys()];
    },
    async hydrate(): Promise<void> {
      await ensureDir();
      try {
        const listing = await Filesystem.readdir({
          path: KV_DIR,
          directory: Directory.Data,
        });
        const names = listing.files
          .map((entry) => (typeof entry === 'string' ? entry : entry.name))
          .filter((name): name is string => Boolean(name && !name.endsWith('.tmp')));
        await Promise.all(
          names.map(async (name) => {
            const key = decodeKey(name);
            try {
              const read = await Filesystem.readFile({
                path: `${KV_DIR}/${name}`,
                directory: Directory.Data,
                encoding: Encoding.UTF8,
              });
              const data = typeof read.data === 'string' ? read.data : '';
              mem.set(key, data);
            } catch {
              // skip unreadable keys
            }
          }),
        );
      } catch {
        // empty store on first launch
      }
    },
    async flush(): Promise<void> {
      // Always allow an explicit flush to recover after an earlier queue failure.
      const task = async () => {
        await drainPending(true);
      };
      flushChain = flushChain.then(task, task);
      await flushChain;
    },
  };
}


const BEARER_TOKEN_KEY = 'auth_bearer_token';
const KEYCHAIN_PREFIX = 'tangyou_';

/** In-memory Bearer cache. getRequestAuthInit is sync; hydrate before first request. */
let bearerToken: string | null = null;
let socialLoginReady: Promise<void> | null = null;

function readEnv(name: string): string {
  try {
    const env = import.meta.env as Record<string, string | undefined>;
    return (env[name] || '').trim();
  } catch {
    return '';
  }
}

function headerGet(res: Response, name: string): string | null {
  const direct = res.headers.get(name);
  if (direct) return direct;
  // CapacitorHttp / some runtimes may vary header casing.
  const lower = name.toLowerCase();
  for (const [k, v] of res.headers.entries()) {
    if (k.toLowerCase() === lower && v) return v;
  }
  return null;
}

async function configureSecureStorage(): Promise<void> {
  const { SecureStorage, KeychainAccess } = await import('@aparajita/capacitor-secure-storage');
  await SecureStorage.setKeyPrefix(KEYCHAIN_PREFIX);
  // Do not sync session tokens via iCloud Keychain.
  await SecureStorage.setSynchronize(false);
  await SecureStorage.setDefaultKeychainAccess(KeychainAccess.afterFirstUnlockThisDeviceOnly);
}

async function hydrateBearerFromKeychain(): Promise<void> {
  try {
    await configureSecureStorage();
    const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
    const value = await SecureStorage.get(BEARER_TOKEN_KEY, false, false);
    bearerToken = typeof value === 'string' && value.length > 0 ? value : null;
  } catch {
    bearerToken = null;
  }
}

async function persistBearerToken(token: string | null): Promise<void> {
  try {
    await configureSecureStorage();
    const { SecureStorage, KeychainAccess } = await import('@aparajita/capacitor-secure-storage');
    if (!token) {
      await SecureStorage.remove(BEARER_TOKEN_KEY, false);
      return;
    }
    await SecureStorage.set(
      BEARER_TOKEN_KEY,
      token,
      false,
      false,
      KeychainAccess.afterFirstUnlockThisDeviceOnly
    );
  } catch {
    // Keychain write failure must not crash the shell; in-memory token still used this session.
  }
}

function ensureSocialLoginInitialized(): Promise<void> {
  if (!socialLoginReady) {
    socialLoginReady = (async () => {
      const { SocialLogin } = await import('@capgo/capacitor-social-login');
      const iosClientId = readEnv('VITE_GOOGLE_IOS_CLIENT_ID');
      const webClientId = readEnv('VITE_GOOGLE_WEB_CLIENT_ID');
      const initOptions: {
        apple: { clientId: string; useProperTokenExchange: boolean };
        google?: {
          iOSClientId: string;
          iOSServerClientId?: string;
          mode: 'online';
        };
      } = {
        // clientId is only a plugin discriminator on iOS; OS uses the App ID entitlement.
        apple: {
          clientId: 'hk.billincon.tangyou',
          useProperTokenExchange: true,
        },
      };
      if (iosClientId) {
        initOptions.google = {
          iOSClientId: iosClientId,
          mode: 'online',
          ...(webClientId ? { iOSServerClientId: webClientId } : {}),
        };
      }
      await SocialLogin.initialize(initOptions);
    })().catch((err) => {
      // Allow retry on next acquire attempt.
      socialLoginReady = null;
      throw err;
    });
  }
  return socialLoginReady;
}

function isUserCancelled(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (code === 'USER_CANCELLED') return true;
  const message = String((err as { message?: unknown }).message || '').toLowerCase();
  return message.includes('cancel') || message.includes('cancelled') || message.includes('canceled');
}

function createIosAuthAdapter(): AuthAdapter {
  // Stage 03 left credentials:omit because production CORS has no Allow-Credentials.
  // Stage 04: session after login is Bearer from Keychain, never Cookie, never localStorage.
  return {
    // iOS: OTP + native Google + Apple (D-01). Web adapter stays otp+google only.
    supportedMethods: ['otp', 'google', 'apple'],
    getRequestAuthInit() {
      const headers: Record<string, string> = {};
      if (bearerToken) {
        headers.Authorization = `Bearer ${bearerToken}`;
      }
      return { credentials: 'omit', headers };
    },
    async captureAuthResponse(res: Response) {
      const token = headerGet(res, 'set-auth-token');
      if (!token) return;
      bearerToken = token;
      await persistBearerToken(token);
    },
    async clearAuthToken() {
      bearerToken = null;
      await persistBearerToken(null);
    },
    async acquireNativeSocialCredential(provider: 'google' | 'apple') {
      try {
        await ensureSocialLoginInitialized();
      } catch {
        return null;
      }

      if (provider === 'google' && !readEnv('VITE_GOOGLE_IOS_CLIENT_ID')) {
        // Client ID not provisioned yet; do not fall through to web OAuth in the WebView.
        const err = new Error('GOOGLE_IOS_CLIENT_ID_MISSING');
        (err as { code?: string }).code = 'GOOGLE_IOS_CLIENT_ID_MISSING';
        throw err;
      }

      const { SocialLogin } = await import('@capgo/capacitor-social-login');
      try {
        if (provider === 'google') {
          const res = await SocialLogin.login({
            provider: 'google',
            options: {},
          });
          if (res.provider !== 'google') return null;
          const result = res.result;
          if (!('idToken' in result) || !result.idToken) return null;
          return { provider: 'google', idToken: result.idToken };
        }

        const res = await SocialLogin.login({
          provider: 'apple',
          options: {
            scopes: ['email', 'name'],
          },
        });
        if (res.provider !== 'apple') return null;
        const result = res.result;
        if (!result.idToken) return null;
        const given = result.profile?.givenName || '';
        const family = result.profile?.familyName || '';
        const fullName = [given, family].filter(Boolean).join(' ').trim() || undefined;
        return {
          provider: 'apple',
          idToken: result.idToken,
          authorizationCode: result.authorizationCode || undefined,
          fullName,
          email: result.profile?.email || undefined,
        };
      } catch (err) {
        if (isUserCancelled(err)) {
          const cancelled = new Error('USER_CANCELLED');
          (cancelled as { code?: string }).code = 'USER_CANCELLED';
          throw cancelled;
        }
        throw err;
      }
    },
  };
}

/**
 * Register iOS (or generic native Capacitor) adapters before bootstrapPlatform()/hydrate.
 * Safe to call only inside a Capacitor WebView build.
 */
export async function registerNativeShell(): Promise<void> {
  // Prefer Capacitor's platform when available; stage 02 is iOS-only.
  const platform = Capacitor.getPlatform();
  if (platform !== 'ios' && platform !== 'android') {
    // Still register runtime so packaged shell builds talk to production API
    // even if opened in a desktop WebView during tooling.
  }

  const runtime = createIosRuntimeAdapter();
  registerRuntimeAdapter(runtime);
  registerAuthAdapter(createIosAuthAdapter());
  registerStorageDriver(createFilesystemStorageDriver());
  registerIoAdapter(createIosIoAdapter());
  registerSpeechAdapter(createIosSpeechAdapter());
  registerHapticsAdapter(createIosHapticsAdapter());
  void installIosEdgeBack();

  // Hydrate Keychain Bearer and Filesystem KV store in parallel before React mounts;
  // bootstrapPlatform() in index.tsx will reuse the already-resolved hydration promise.
  await Promise.all([hydrateBearerFromKeychain(), bootstrapPlatform()]);
}

// ---------------------------------------------------------------------------
// Stage 05: IO (system share / file share / print), speech fallback, edge back.
// ---------------------------------------------------------------------------

const SHARE_DIR = 'dia_share';

function safeFilename(filename: string): string {
  const cleaned = filename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return cleaned || 'tangyou-export.txt';
}

function isShareCancelled(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  if (e.name === 'AbortError') return true;
  return typeof e.message === 'string' && /cancel/i.test(e.message);
}

function abortError(): Error {
  const err = new Error('Share canceled');
  err.name = 'AbortError';
  return err;
}

/** Write text to Cache/dia_share and return its file:// URI for the system share sheet. */
async function writeShareFile(filename: string, content: string): Promise<string> {
  const path = `${SHARE_DIR}/${safeFilename(filename)}`;
  await Filesystem.writeFile({
    path,
    directory: Directory.Cache,
    data: content,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
  return uri;
}

async function presentFileShare(uri: string, title?: string): Promise<'shared' | 'cancelled'> {
  const { Share } = await import('@capacitor/share');
  try {
    // Share the file only: adding text can make some targets drop the attachment.
    await Share.share({ files: [uri], ...(title ? { title } : {}) });
    return 'shared';
  } catch (err) {
    if (isShareCancelled(err)) return 'cancelled';
    throw err;
  }
}

function createIosIoAdapter(): IoAdapter {
  return {
    copyText(text: string): Promise<boolean> {
      return webIoAdapter.copyText(text);
    },
    async share(data: SharePayload): Promise<boolean> {
      const { Share } = await import('@capacitor/share');
      try {
        await Share.share({
          ...(data.title ? { title: data.title } : {}),
          ...(data.text ? { text: data.text } : {}),
          ...(data.url ? { url: data.url } : {}),
        });
        return true;
      } catch (err) {
        // Callers treat AbortError as "user cancelled" and otherwise fall back to copy.
        if (isShareCancelled(err)) throw abortError();
        return false;
      }
    },
    async shareFile(payload: ShareFilePayload): Promise<ShareFileOutcome> {
      try {
        const uri = await writeShareFile(payload.filename, payload.content);
        return await presentFileShare(uri, payload.title);
      } catch {
        return 'unavailable';
      }
    },
    async saveTextFile(filename: string, content: string): Promise<void> {
      // WKWebView ignores <a download>, so "save" means: hand the file to the system share sheet
      // (「儲存到檔案」、AirDrop、傳給家人). Cancelling the sheet is not an error.
      try {
        const uri = await writeShareFile(filename, content);
        await presentFileShare(uri);
      } catch {
        // Never throw into UI code that does not expect saveTextFile to fail.
      }
    },
    async printReport(): Promise<void> {
      // window.print() is a no-op in WKWebView; TangyouPrint (ios/App/App/CapacitorView.swift)
      // presents UIPrintInteractionController with the web view's print formatter.
      try {
        await TangyouPrint.print();
      } catch {
        await webIoAdapter.printReport();
      }
    },
  };
}

const TangyouPrint = registerPlugin<{ print(): Promise<void> }>('TangyouPrint');

type SpeechHandler = ((event: any) => void) | null;

/**
 * Minimal SpeechRecognition-shaped wrapper over the existing Gemini transcription path
 * (MediaRecorder -> /api/gemini/transcribe-audio). Used only when WKWebView has no Web Speech.
 * stop() = finish and transcribe; abort() = discard.
 */
class GeminiFallbackRecognition {
  lang = 'zh-HK';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: SpeechHandler = null;
  onresult: SpeechHandler = null;
  onerror: SpeechHandler = null;
  onend: SpeechHandler = null;

  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private discarded = false;
  private ended = false;
  private stopRequested = false;

  private releaseStream(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  private finish(): void {
    if (this.ended) return;
    this.ended = true;
    this.releaseStream();
    try {
      this.onend?.({ type: 'end' });
    } catch {
      // UI handler errors must not break the shell.
    }
  }

  private fail(error: string): void {
    try {
      this.onerror?.({ type: 'error', error });
    } catch {
      // ignore
    }
    this.finish();
  }

  start(): void {
    void this.startAsync();
  }

  private async startAsync(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.fail('audio-capture');
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = (err as { name?: string })?.name;
      this.fail(name === 'NotAllowedError' || name === 'SecurityError' ? 'not-allowed' : 'audio-capture');
      return;
    }
    if (this.discarded) {
      this.finish();
      return;
    }
    try {
      const recorder = new MediaRecorder(this.stream);
      this.recorder = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) this.chunks.push(event.data);
      };
      recorder.onstop = () => {
        void this.onStopped(recorder.mimeType || this.chunks[0]?.type || 'audio/mp4');
      };
      recorder.onerror = () => this.fail('audio-capture');
      recorder.start();
      try {
        this.onstart?.({ type: 'start' });
      } catch {
        // ignore
      }
    } catch {
      this.fail('audio-capture');
    }
  }

  private async onStopped(mimeType: string): Promise<void> {
    if (this.discarded) {
      this.finish();
      return;
    }
    try {
      const blob = new Blob(this.chunks, { type: mimeType });
      const base64 = await blobToBase64(blob);
      const text = (await transcribeAudio(base64, mimeType.split(';')[0] || mimeType)).trim();
      if (this.discarded) {
        this.finish();
        return;
      }
      if (text) {
        const alternative = { transcript: text, confidence: 1 };
        const result = Object.assign([alternative], { isFinal: true });
        this.onresult?.({ type: 'result', resultIndex: 0, results: [result] });
      }
      this.finish();
    } catch {
      if (!this.discarded) this.fail('network');
      else this.finish();
    }
  }

  stop(): void {
    // 已經按過停止、正在等轉寫結果：忽略重複的停止，不要把這一次當成丟棄
    if (this.stopRequested && !this.discarded) return;
    this.stopRequested = true;
    const recorder = this.recorder;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
        return;
      } catch {
        // fall through
      }
    }
    this.discarded = true;
    this.finish();
  }

  abort(): void {
    this.discarded = true;
    const recorder = this.recorder;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
        return;
      } catch {
        // fall through
      }
    }
    this.finish();
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function createIosSpeechAdapter(): SpeechAdapter {
  return {
    getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
      const webCtor = getBrowserSpeechRecognitionConstructor();
      if (webCtor) return webCtor;
      if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
        return GeminiFallbackRecognition as unknown as SpeechRecognitionCtor;
      }
      return null;
    },
  };
}

/**
 * iOS has no hardware back button. With App.enableEdgeGestureHandler, the left screen-edge
 * swipe reports `commit`; close the top sub-page through the existing dispatchBack handlers.
 * If nothing is open, do nothing (never exit the app).
 */
async function installIosEdgeBack(): Promise<void> {
  try {
    const { App } = await import('@capacitor/app');
    await App.addListener('edgeGesture', (event) => {
      if (event.phase !== 'commit' || event.swipeEdge !== 'left') return;
      dispatchBack();
    });
    await App.toggleEdgeGestureHandler({ enabled: true });
  } catch {
    // Edge back is an enhancement; in-app back buttons keep working without it.
  }
}

interface TangyouHapticsNativePlugin {
  selection(): void;
  impact(options?: { style?: HapticImpactStyle }): void;
  notification(options?: { type?: HapticNotificationType }): void;
}

const TangyouHaptics = registerPlugin<TangyouHapticsNativePlugin>('TangyouHaptics');

function createIosHapticsAdapter(): HapticsAdapter {
  return {
    selection() {
      if (Capacitor.isNativePlatform()) TangyouHaptics.selection();
    },
    impact(style: HapticImpactStyle = 'light') {
      if (Capacitor.isNativePlatform()) TangyouHaptics.impact({ style });
    },
    notification(type: HapticNotificationType = 'success') {
      if (Capacitor.isNativePlatform()) TangyouHaptics.notification({ type });
    },
  };
}
