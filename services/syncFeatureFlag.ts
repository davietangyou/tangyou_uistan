/**
 * 前端同步與賬戶功能總開關。
 *
 * - 默認為關閉（false），僅當構建環境顯式設置 VITE_SYNC_ENABLED="true" 時啟用。
 * - 關閉時：MeView 整行隱藏「賬戶與同步」入口、SyncEngine.start() 直接短路、零網絡請求，
 *   確保正式環境「先部署、後開關」灰度期間匿名模式與既有版本完全一致。
 * - 開啟後若後端 SYNC_ENABLED 臨時關閉，所有接口回 503 SYNC_DISABLED，前端亦能平滑降級。
 */
export function isFrontendSyncEnabled(): boolean {
    const g = globalThis as typeof globalThis & { __TY_FORCE_SYNC_ENABLED__?: boolean };
    if (typeof g.__TY_FORCE_SYNC_ENABLED__ === 'boolean') {
        return g.__TY_FORCE_SYNC_ENABLED__;
    }
    try {
        const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
        return meta.env?.VITE_SYNC_ENABLED === 'true';
    } catch {
        return false;
    }
}
