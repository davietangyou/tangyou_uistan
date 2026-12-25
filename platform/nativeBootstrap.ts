/**
 * Native Capacitor shell registration.
 * Only loaded when VITE_APP_SHELL=capacitor. Web builds must not import this module
 * at top level so the default web adapters stay untouched.
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { registerStorageDriver, type StorageDriver } from '../domain/storage';
import { registerRuntimeAdapter, type RuntimeAdapter } from './runtime';
import { registerAuthAdapter, type AuthAdapter } from './auth';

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
  let flushChain: Promise<void> = Promise.resolve();

  async function ensureDir(): Promise<void> {
    try {
      await Filesystem.mkdir({
        path: KV_DIR,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {
      // Directory may already exist.
    }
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

  function enqueueFlush(task: () => Promise<void>): Promise<void> {
    flushChain = flushChain.then(task, task);
    return flushChain;
  }

  return {
    getItem(key: string): string | null {
      return mem.has(key) ? (mem.get(key) as string) : null;
    },
    setItem(key: string, value: string): void {
      mem.set(key, value);
      void enqueueFlush(async () => {
        await ensureDir();
        await writeAtomic(key, value);
      });
    },
    removeItem(key: string): void {
      mem.delete(key);
      void enqueueFlush(async () => {
        await deleteKeyFile(key);
      });
    },
    clear(): void {
      const keys = [...mem.keys()];
      mem.clear();
      void enqueueFlush(async () => {
        for (const key of keys) {
          await deleteKeyFile(key);
        }
      });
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
        for (const entry of listing.files) {
          const name = typeof entry === 'string' ? entry : entry.name;
          if (!name || name.endsWith('.tmp')) continue;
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
        }
      } catch {
        // empty store on first launch
      }
    },
    async flush(): Promise<void> {
      await enqueueFlush(async () => {
        await ensureDir();
        for (const [key, value] of mem) {
          await writeAtomic(key, value);
        }
      });
    },
  };
}


function createIosAuthAdapter(): AuthAdapter {
  // Stage 03: until Keychain bearer tokens land, native requests should not rely on
  // WebView cookies. CapacitorHttp (enabled in capacitor.config) bypasses CORS;
  // credentials:omit avoids depending on Allow-Credentials that production does not send.
  return {
    supportedMethods: ['google', 'apple'],
    getRequestAuthInit() {
      return { credentials: 'omit' };
    },
    captureAuthResponse() {
      // Bearer capture lands with native login stage.
    },
    clearAuthToken() {
      // Keychain clear lands with native login stage.
    },
    async acquireNativeSocialCredential() {
      return null;
    },
  };
}

async function runIosNetworkProbe(runtime: RuntimeAdapter): Promise<void> {
  // Stage 03 research: one-shot read-only probe via services/authApi (no raw fetch here).
  // Does not create users or write production data.
  const startedAt = new Date().toISOString();
  const origin =
    typeof window !== 'undefined' && window.location
      ? window.location.origin
      : '(no-window)';
  const href =
    typeof window !== 'undefined' && window.location
      ? window.location.href
      : '(no-window)';
  const result: Record<string, unknown> = {
    startedAt,
    origin,
    href,
    requestUrl: runtime.resolveApiUrl('/api/auth/get-session'),
    requestHeaders: runtime.getClientHeaders(),
    platform: runtime.platform,
    appVersion: runtime.appVersion,
    isNative: runtime.isNative,
  };
  try {
    const { probeAuthSession } = await import('../services/authApi');
    const probed = await probeAuthSession();
    result.ok = !probed.networkError;
    result.networkError = probed.networkError;
    result.syncDisabled = probed.syncDisabled;
    result.hasSession = Boolean(probed.session?.user);
    result.sessionUserId = probed.session?.user?.id ?? null;
    result.finishedAt = new Date().toISOString();
  } catch (err) {
    result.ok = false;
    result.fetchError = err instanceof Error ? err.message : String(err);
    result.finishedAt = new Date().toISOString();
  }

  const payload = JSON.stringify(result, null, 2);
  console.log('[ios-network-probe]', payload);
  try {
    await Filesystem.mkdir({
      path: 'ios_research',
      directory: Directory.Data,
      recursive: true,
    });
  } catch {
    // may already exist
  }
  try {
    await Filesystem.writeFile({
      path: 'ios_research/network_probe.json',
      directory: Directory.Data,
      data: payload,
      encoding: Encoding.UTF8,
      recursive: true,
    });
  } catch (err) {
    console.warn(
      '[ios-network-probe] failed to write probe file',
      err instanceof Error ? err.message : err,
    );
  }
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
  // Fire-and-forget: must not block first paint. Stage 03 network verification.
  void runIosNetworkProbe(runtime);
}
