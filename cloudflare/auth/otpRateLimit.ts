/**
 * 按郵箱維度的 OTP 發信限流（落地既有的 D1 email_otp_rate_limits 表，無需新增遷移）。
 *
 * 規則：
 * - 同一郵箱發信成功後 30 秒冷卻（window_kind = "30s"），冷卻期內攔截二次發送並返回剩餘秒數；
 * - 同一郵箱每小時最多 5 次（window_kind = "1h"）；
 * - 僅在 send_email 真正發送成功後才寫入冷卻與計數，發送失敗不計入冷卻；
 * - 表中只存規範化郵箱的 SHA-256 十六進制摘要，不落明文郵箱。
 */
import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "../db/schema.ts";

export const OTP_COOLDOWN_SECONDS = 30;
const COOLDOWN_MS = OTP_COOLDOWN_SECONDS * 1000;
const ONE_HOUR_MS = 3_600_000;
const MAX_PER_HOUR = 5;

export class EmailOtpRateLimitError extends Error {
    readonly windowKind: "30s" | "1h";
    readonly retryAfterSeconds: number;
    readonly userMessage: string;

    constructor(windowKind: "30s" | "1h", retryAfterSeconds: number) {
        super(`EMAIL_OTP_RATE_LIMITED_${windowKind}`);
        this.name = "EmailOtpRateLimitError";
        this.windowKind = windowKind;
        this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
        this.userMessage =
            windowKind === "30s"
                ? `驗證碼剛剛已發送，請在 ${this.retryAfterSeconds} 秒後再試。`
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
 * 僅校驗同一郵箱是否處於 30 秒冷卻期或 1 小時上限內（不寫入計數）。
 * 若命中限流，拋出帶準確剩餘秒數的 EmailOtpRateLimitError。
 */
export async function assertEmailOtpNotRateLimited(
    db: DrizzleD1Database<typeof schema>,
    rawEmail: string,
    nowMs = Date.now()
): Promise<void> {
    const emailHash = await hashEmailSha256(normalizeEmail(rawEmail));
    const rows = await db
        .select()
        .from(schema.emailOtpRateLimits)
        .where(eq(schema.emailOtpRateLimits.emailHash, emailHash));

    const cooldownRow = rows.find((r) => r.windowKind === "30s");
    if (cooldownRow !== undefined && nowMs - cooldownRow.windowStart < COOLDOWN_MS) {
        const retryAfterSec = (cooldownRow.windowStart + COOLDOWN_MS - nowMs) / 1000;
        throw new EmailOtpRateLimitError("30s", retryAfterSec);
    }

    const hourRow = rows.find((r) => r.windowKind === "1h");
    if (hourRow !== undefined && nowMs - hourRow.windowStart < ONE_HOUR_MS && hourRow.count >= MAX_PER_HOUR) {
        const retryAfterSec = (hourRow.windowStart + ONE_HOUR_MS - nowMs) / 1000;
        throw new EmailOtpRateLimitError("1h", retryAfterSec);
    }
}

/**
 * 僅在 send_email 真正發送成功後呼叫：寫入從此刻起算的 30 秒冷卻窗口並累加 1 小時計數。
 */
export async function recordEmailOtpSendSuccess(
    db: DrizzleD1Database<typeof schema>,
    rawEmail: string,
    nowMs = Date.now()
): Promise<void> {
    const emailHash = await hashEmailSha256(normalizeEmail(rawEmail));
    const rows = await db
        .select()
        .from(schema.emailOtpRateLimits)
        .where(eq(schema.emailOtpRateLimits.emailHash, emailHash));

    const hourRow = rows.find((r) => r.windowKind === "1h");
    const hourActive = hourRow !== undefined && nowMs - hourRow.windowStart < ONE_HOUR_MS;
    const nextHourStart = hourActive ? hourRow.windowStart : nowMs;
    const nextHourCount = hourActive ? hourRow.count + 1 : 1;

    await db.batch([
        db
            .insert(schema.emailOtpRateLimits)
            .values({
                emailHash,
                windowKind: "30s",
                windowStart: nowMs,
                count: 1,
                updatedAt: nowMs,
            })
            .onConflictDoUpdate({
                target: [schema.emailOtpRateLimits.emailHash, schema.emailOtpRateLimits.windowKind],
                set: {
                    windowStart: nowMs,
                    count: 1,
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
