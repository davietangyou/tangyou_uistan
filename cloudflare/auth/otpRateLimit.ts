/**
 * 按郵箱維度的 OTP 發信限流（落地 D1 email_otp_rate_limits 表）。
 *
 * 規則（承接階段 03 02_身份认证与设备管理.md）：
 * - 同一郵箱每分鐘最多 1 次（window_kind = "1m"）
 * - 同一郵箱每小時最多 5 次（window_kind = "1h"）
 * - 表中只存規範化郵箱的 SHA-256 十六進制摘要，不落明文郵箱。
 */
import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "../db/schema.ts";

const ONE_MINUTE_MS = 60_000;
const ONE_HOUR_MS = 3_600_000;
const MAX_PER_MINUTE = 1;
const MAX_PER_HOUR = 5;

export class EmailOtpRateLimitError extends Error {
    readonly windowKind: "1m" | "1h";
    readonly retryAfterSeconds: number;
    readonly userMessage: string;

    constructor(windowKind: "1m" | "1h", retryAfterSeconds: number) {
        super(`EMAIL_OTP_RATE_LIMITED_${windowKind}`);
        this.name = "EmailOtpRateLimitError";
        this.windowKind = windowKind;
        this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
        this.userMessage =
            windowKind === "1m"
                ? `發送過於頻繁，請在 ${this.retryAfterSeconds} 秒後重試。`
                : "該郵箱一小時內發送驗證碼次數已達上限，請稍後再試或改用 Google 登入。";
    }
}

export function normalizeEmail(raw: string): string {
    return raw.trim().toLowerCase();
}

export async function hashEmailSha256(normalizedEmail: string): Promise<string> {
    const bytes = new TextEncoder().encode(normalizedEmail);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

/**
 * 校驗並寫入同一郵箱的 1 分鐘 / 1 小時雙窗口計數。
 * 若任一窗口超限，不寫入計數並拋出 EmailOtpRateLimitError。
 */
export async function checkAndRecordEmailOtpRateLimit(
    db: DrizzleD1Database<typeof schema>,
    rawEmail: string,
    nowMs = Date.now()
): Promise<void> {
    const emailHash = await hashEmailSha256(normalizeEmail(rawEmail));
    const rows = await db
        .select()
        .from(schema.emailOtpRateLimits)
        .where(eq(schema.emailOtpRateLimits.emailHash, emailHash));

    const minuteRow = rows.find((r) => r.windowKind === "1m");
    const hourRow = rows.find((r) => r.windowKind === "1h");

    const minuteActive = minuteRow !== undefined && nowMs - minuteRow.windowStart < ONE_MINUTE_MS;
    if (minuteActive && minuteRow.count >= MAX_PER_MINUTE) {
        const retryAfterSec = (minuteRow.windowStart + ONE_MINUTE_MS - nowMs) / 1000;
        throw new EmailOtpRateLimitError("1m", retryAfterSec);
    }

    const hourActive = hourRow !== undefined && nowMs - hourRow.windowStart < ONE_HOUR_MS;
    if (hourActive && hourRow.count >= MAX_PER_HOUR) {
        const retryAfterSec = (hourRow.windowStart + ONE_HOUR_MS - nowMs) / 1000;
        throw new EmailOtpRateLimitError("1h", retryAfterSec);
    }

    const nextMinuteStart = minuteActive ? minuteRow.windowStart : nowMs;
    const nextMinuteCount = minuteActive ? minuteRow.count + 1 : 1;

    const nextHourStart = hourActive ? hourRow.windowStart : nowMs;
    const nextHourCount = hourActive ? hourRow.count + 1 : 1;

    await db.batch([
        db
            .insert(schema.emailOtpRateLimits)
            .values({
                emailHash,
                windowKind: "1m",
                windowStart: nextMinuteStart,
                count: nextMinuteCount,
                updatedAt: nowMs,
            })
            .onConflictDoUpdate({
                target: [schema.emailOtpRateLimits.emailHash, schema.emailOtpRateLimits.windowKind],
                set: {
                    windowStart: nextMinuteStart,
                    count: nextMinuteCount,
                    updatedAt: nowMs,
                },
            }),
        db
            .insert(schema.emailOtpRateLimits)
            .values({
                emailHash,
                windowKind: "1h",
                windowStart: nextHourStart,
                count: nextHourCount,
                updatedAt: nowMs,
            })
            .onConflictDoUpdate({
                target: [schema.emailOtpRateLimits.emailHash, schema.emailOtpRateLimits.windowKind],
                set: {
                    windowStart: nextHourStart,
                    count: nextHourCount,
                    updatedAt: nowMs,
                },
            }),
    ]);
}
