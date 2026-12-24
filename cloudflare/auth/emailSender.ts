/**
 * 發信適配層（EmailSender 抽象 + Cloudflare Email Service 實現）。
 *
 * 設計意圖：
 * - 與 Better Auth 認證主流程解耦；首版僅實現 CloudflareEmailSender（直調 env.EMAIL.send）。
 * - 遇到 Beta 日額度上限（E_DAILY_LIMIT_EXCEEDED）或發信子域未開通等錯誤時，
 *   輸出不含收件人與驗證碼明文的結構化告警日誌，並向上拋出可讀錯誤供前端優雅提示。
 */
import type { SendEmailBinding } from "../env.ts";

export type OtpEmailType = "sign-in" | "email-verification" | "forget-password" | "change-email";

export interface SendOtpEmailParams {
    to: string;
    otp: string;
    expiresInMinutes: number;
    type: OtpEmailType;
}

export interface EmailSender {
    sendOtp(params: SendOtpEmailParams): Promise<void>;
}

export type EmailSendErrorCode =
    | "EMAIL_DAILY_LIMIT_EXCEEDED"
    | "EMAIL_BINDING_MISSING"
    | "EMAIL_SEND_FAILED";

export class EmailSendError extends Error {
    readonly code: EmailSendErrorCode;
    readonly userMessage: string;

    constructor(code: EmailSendErrorCode, userMessage: string) {
        super(code);
        this.name = "EmailSendError";
        this.code = code;
        this.userMessage = userMessage;
    }
}

export const DEFAULT_EMAIL_FROM = "noreply@mail.alphathought.org";

function classifyEmailError(error: unknown): { code: EmailSendErrorCode; reason: string } {
    const rawCode =
        typeof error === "object" && error !== null && "code" in error
            ? String((error as { code?: unknown }).code ?? "")
            : "";
    const rawMessage = error instanceof Error ? error.message : String(error ?? "");
    const combined = `${rawCode} ${rawMessage}`.toUpperCase();

    if (combined.includes("E_DAILY_LIMIT_EXCEEDED") || combined.includes("DAILY_LIMIT")) {
        return { code: "EMAIL_DAILY_LIMIT_EXCEEDED", reason: "daily_limit_exceeded" };
    }
    if (combined.includes("SUPPRESSION") || combined.includes("BOUNCE")) {
        return { code: "EMAIL_SEND_FAILED", reason: "recipient_suppressed" };
    }
    if (combined.includes("DOMAIN") || combined.includes("SENDER") || combined.includes("VERIFY")) {
        return { code: "EMAIL_SEND_FAILED", reason: "sender_domain_unavailable" };
    }
    return { code: "EMAIL_SEND_FAILED", reason: "provider_error" };
}

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

export interface CloudflareEmailSenderOptions {
    binding?: SendEmailBinding;
    fromAddress?: string;
    subjectPrefix?: string;
}

export class CloudflareEmailSender implements EmailSender {
    private readonly binding?: SendEmailBinding;
    private readonly fromAddress: string;
    private readonly subjectPrefix: string;

    constructor(options: CloudflareEmailSenderOptions) {
        this.binding = options.binding;
        this.fromAddress = (options.fromAddress || DEFAULT_EMAIL_FROM).trim();
        this.subjectPrefix = options.subjectPrefix ? options.subjectPrefix.trim() + " " : "";
    }

    async sendOtp(params: SendOtpEmailParams): Promise<void> {
        if (!this.binding) {
            console.warn(
                JSON.stringify({
                    event: "otp_email_send_failed",
                    code: "EMAIL_BINDING_MISSING",
                    reason: "binding_not_configured",
                })
            );
            throw new EmailSendError(
                "EMAIL_BINDING_MISSING",
                "驗證碼發送服務暫未就緒，請稍後再試或使用 Google 登入。"
            );
        }

        const safeOtp = escapeHtml(params.otp);
        const minutes = params.expiresInMinutes;
        const subject = `${this.subjectPrefix}糖友導航登入驗證碼：${params.otp}`;
        const text = [
            "您好，",
            "",
            `您本次登入糖友的 6 位驗證碼為：${params.otp}`,
            `驗證碼將在 ${minutes} 分鐘後失效，請勿轉告他人。`,
            "",
            "如非本人操作，請直接忽略本郵件。",
        ].join("\n");

        const html = [
            '<div style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; color: #1f2937; line-height: 1.6; max-width: 480px; margin: 0 auto; padding: 24px;">',
            '  <h2 style="margin: 0 0 12px; font-size: 20px; color: #111827;">糖友導航 · 登入驗證碼</h2>',
            '  <p style="margin: 0 0 16px; font-size: 15px;">請在應用內輸入以下 6 位數字驗證碼完成登入：</p>',
            `  <div style="font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #0f766e; background: #f0fdfa; border: 1px solid #ccfbf1; border-radius: 10px; padding: 16px 20px; text-align: center; margin: 0 0 16px;">${safeOtp}</div>`,
            `  <p style="margin: 0 0 8px; font-size: 14px; color: #4b5563;">驗證碼在 <strong>${minutes} 分鐘</strong>內有效，驗證成功或重新發送後舊碼即作廢。</p>`,
            '  <p style="margin: 0; font-size: 13px; color: #6b7280;">如非本人操作，請忽略本郵件，您的本地數據不會受到任何影響。</p>',
            "</div>",
        ].join("\n");

        try {
            await this.binding.send({
                to: params.to,
                from: this.fromAddress,
                subject,
                text,
                html,
            });
        } catch (error) {
            const { code, reason } = classifyEmailError(error);
            // 嚴禁打印收件人郵箱、驗證碼明文或可能夾帶郵件正文的原始錯誤棧
            console.warn(
                JSON.stringify({
                    event: "otp_email_send_failed",
                    code,
                    reason,
                })
            );
            const userMessage =
                code === "EMAIL_DAILY_LIMIT_EXCEEDED"
                    ? "今日驗證碼發送已達上限，請稍後再試或改用 Google 登入。"
                    : "驗證碼發送服務暫時繁忙，請稍後再試或改用 Google 登入。";
            throw new EmailSendError(code, userMessage);
        }
    }
}
