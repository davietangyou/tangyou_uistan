/**
 * Cloudflare Worker 運行時環境綁定與配置變量類型定義。
 * 既有生產環境僅依賴 ASSETS / GEMINI_EGRESS / UPLOAD_ORIGIN；
 * 認證與同步相關綁定均為可選字段，確保未開啟 SYNC_ENABLED 的生產環境零受影響。
 */

export interface Fetcher {
    fetch(request: Request): Promise<Response>;
}

export interface DurableObjectStub {
    fetch(request: Request): Promise<Response>;
}

export interface DurableObjectNamespace {
    idFromName(name: string): unknown;
    get(id: unknown, options?: { locationHint?: string }): DurableObjectStub;
}

/** Cloudflare Email Service（send_email Binding）結構化發信消息 */
export interface SendEmailMessage {
    to: string | string[];
    from: string | { email: string; name?: string };
    subject: string;
    html?: string;
    text?: string;
    replyTo?: string | { email: string; name?: string };
    headers?: Record<string, string>;
}

export interface SendEmailBinding {
    send(message: SendEmailMessage): Promise<unknown>;
}

export interface WorkerEnv {
    ASSETS: Fetcher;
    GEMINI_EGRESS: DurableObjectNamespace;
    /** 舊上報服務的源站，例如 https://tangyou-app.alphathought.org（Route 模式下同域 fetch 直達 DNS 源站）。 */
    UPLOAD_ORIGIN?: string;

    /** Cloudflare D1 綁定（亞太區 apac，承載認證與同步表） */
    DB?: D1Database;
    /** Cloudflare Email Service 原生發信綁定（send_email） */
    EMAIL?: SendEmailBinding;

    /** 特性總開關：僅當嚴格等於 "true" 時開啟 /api/auth/*、/api/devices/*、/api/account/*、/api/sync/* */
    SYNC_ENABLED?: string;
    /** 當前環境對外根 URL，例如 https://tangyou-app-staging.<subdomain>.workers.dev */
    BETTER_AUTH_URL?: string;
    /** Better Auth 會話與令牌簽名密鑰（通過 wrangler secret put 注入） */
    BETTER_AUTH_SECRET?: string;
    /** Google OAuth 2.0 客戶端 ID（非機密） */
    GOOGLE_CLIENT_ID?: string;
    /** Google OAuth 2.0 客戶端密鑰（通過 wrangler secret put 注入） */
    GOOGLE_CLIENT_SECRET?: string;
    /** iOS App 的 Google OAuth 客戶端 ID（非機密，可選）。未配置時 Google 登入行為與原先完全一致。 */
    GOOGLE_IOS_CLIENT_ID?: string;
    /** Apple Developer Team ID（可選；用於簽發 Apple client secret）。 */
    APPLE_TEAM_ID?: string;
    /** Sign in with Apple 密鑰 ID（可選）。 */
    APPLE_KEY_ID?: string;
    /** Sign in with Apple .p8 私鑰內容（PKCS#8 PEM，通過 wrangler secret put 注入）。 */
    APPLE_PRIVATE_KEY?: string;
    /** Apple client_id（可選；默認 iOS Bundle ID hk.billincon.tangyou）。 */
    APPLE_CLIENT_ID?: string;
    /** 發件人地址，默認 noreply@mail.alphathought.org */
    EMAIL_FROM?: string;
    /** 可選郵件標題前綴，例如測試環境可設為 "[測試] " */
    EMAIL_SUBJECT_PREFIX?: string;
}
