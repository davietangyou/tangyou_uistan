/**
 * 限時只讀照護連結接口（階段 07 · V-04 選 B）：
 * - GET    /api/care-links         列出當前賬號所有未撤銷且未過期的照護連結（不含明文令牌）
 * - POST   /api/care-links         產生新的只讀照護連結（256-bit 隨機令牌，僅在本次回應返回一次）
 * - DELETE /api/care-links/:id     立即撤銷指定連結
 * - POST   /api/care/view          公開只讀檢視（JSON body 傳 token，IP 雜湊限流，嚴格白名單欄位）
 */
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema.ts";
import type { WorkerEnv } from "../env.ts";
import {
    parseDeviceId,
    PROTOCOL_VERSION,
    readJsonBody,
    requireSession,
    validateWriteOrigin,
} from "./security.ts";

const MAX_ACTIVE_LINKS = 5;
const MAX_LABEL_LEN = 24;
const ALLOWED_TTL_HOURS = new Set([24, 168]);
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const HYPO_THRESHOLD = 4.0;
const MAX_GLUCOSE_ITEMS = 120;
const MAX_HBA1C_ITEMS = 20;

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;

const ALLOWED_PROFILE_KEYS = new Set([
    "name",
    "diabetesType",
    "otherDiabetesType",
    "yearsWithDiabetes",
    "isInsulinUser",
    "medications",
    "medicationDetails",
    "conditions",
    "nextClinicDate",
    "nextClinicTime",
    "nextClinicLocation",
    "nextClinicQuestions",
]);

function careJsonResponse(
    status: number,
    body: Record<string, unknown>,
    extraHeaders?: Record<string, string>
): Response {
    const headers: Record<string, string> = {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, private",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        ...extraHeaders,
    };
    return new Response(JSON.stringify(body), { status, headers });
}

function generateHighEntropyToken(): string {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(input: string): Promise<string> {
    const bytes = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

function extractClientIp(request: Request): string {
    const cfIp = request.headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp;
    const xff = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (xff) return xff;
    return "unknown";
}

function formatLinkSummary(row: typeof schema.caregiverShareLinks.$inferSelect) {
    return {
        id: row.id,
        label: row.label,
        scope: row.scope,
        created_at: row.createdAt,
        expires_at: row.expiresAt,
        view_count: row.viewCount,
        last_viewed_at: row.lastViewedAt,
    };
}

function safeJsonParse(raw: string): unknown {
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

export async function handleCareLinksManageRequest(
    request: Request,
    env: WorkerEnv,
    url: URL
): Promise<Response> {
    const originError = validateWriteOrigin(request, env);
    if (originError) return originError;

    const authResult = await requireSession(request, env);
    if (authResult.response || !authResult.ctx) return authResult.response!;
    const { userId, sessionDeviceId } = authResult.ctx;

    if (!env.DB) {
        return careJsonResponse(503, {
            code: "DB_NOT_CONFIGURED",
            error: "數據庫服務暫不可用。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const db = drizzle(env.DB, { schema });
    const method = request.method.toUpperCase();
    const pathname = url.pathname.replace(/\/+$/, "");
    const deviceId = parseDeviceId(request.headers.get("x-device-id")) ?? sessionDeviceId;
    const nowMs = Date.now();

    // GET /api/care-links
    if (pathname === "/api/care-links" && method === "GET") {
        const rows = await db
            .select()
            .from(schema.caregiverShareLinks)
            .where(
                and(
                    eq(schema.caregiverShareLinks.userId, userId),
                    isNull(schema.caregiverShareLinks.revokedAt),
                    gt(schema.caregiverShareLinks.expiresAt, nowMs)
                )
            )
            .orderBy(desc(schema.caregiverShareLinks.createdAt));

        return careJsonResponse(200, {
            protocol_version: PROTOCOL_VERSION,
            server_now: nowMs,
            max_active: MAX_ACTIVE_LINKS,
            links: rows.map(formatLinkSummary),
        });
    }

    // POST /api/care-links
    if (pathname === "/api/care-links" && method === "POST") {
        const parsed = await readJsonBody(request);
        if (parsed.response || !parsed.data) return parsed.response!;

        const rawTtl = Number(parsed.data.ttl_hours ?? 24);
        if (!Number.isFinite(rawTtl) || !ALLOWED_TTL_HOURS.has(rawTtl)) {
            return careJsonResponse(400, {
                code: "INVALID_TTL",
                error: "有效期僅支援 24 小時或 7 天（168 小時）。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        const rawLabel =
            typeof parsed.data.label === "string" ? parsed.data.label.trim() : "";
        if (rawLabel.length > MAX_LABEL_LEN) {
            return careJsonResponse(400, {
                code: "INVALID_LABEL",
                error: `備註名稱不可超過 ${MAX_LABEL_LEN} 個字。`,
                protocol_version: PROTOCOL_VERSION,
            });
        }

        const activeRows = await db
            .select({ id: schema.caregiverShareLinks.id })
            .from(schema.caregiverShareLinks)
            .where(
                and(
                    eq(schema.caregiverShareLinks.userId, userId),
                    isNull(schema.caregiverShareLinks.revokedAt),
                    gt(schema.caregiverShareLinks.expiresAt, nowMs)
                )
            );

        if (activeRows.length >= MAX_ACTIVE_LINKS) {
            return careJsonResponse(409, {
                code: "CARE_LINK_LIMIT_REACHED",
                error: `最多同時保留 ${MAX_ACTIVE_LINKS} 條有效照護連結，請先撤銷不再使用的連結。`,
                protocol_version: PROTOCOL_VERSION,
            });
        }

        const token = generateHighEntropyToken();
        const tokenHash = await sha256Hex(token);
        const linkId = crypto.randomUUID();
        const expiresAt = nowMs + rawTtl * 60 * 60 * 1000;
        const label = rawLabel || null;

        await db.batch([
            db.insert(schema.caregiverShareLinks).values({
                id: linkId,
                userId,
                tokenHash,
                label,
                scope: "summary_30d",
                createdAt: nowMs,
                expiresAt,
                revokedAt: null,
                viewCount: 0,
                lastViewedAt: null,
                createdByDevice: deviceId,
            }),
            db.insert(schema.auditEvents).values({
                id: crypto.randomUUID(),
                userId,
                deviceId,
                eventType: "care_link_created",
                createdAt: nowMs,
                metaJson: JSON.stringify({ link_id: linkId, ttl_hours: rawTtl }),
            }),
        ]);

        return careJsonResponse(201, {
            protocol_version: PROTOCOL_VERSION,
            link: {
                id: linkId,
                label,
                scope: "summary_30d",
                created_at: nowMs,
                expires_at: expiresAt,
                view_count: 0,
                last_viewed_at: null,
            },
            token,
            share_path: `/care#${token}`,
        });
    }

    // DELETE /api/care-links/:id
    const prefix = "/api/care-links/";
    if (pathname.startsWith(prefix) && method === "DELETE") {
        const linkId = decodeURIComponent(pathname.slice(prefix.length)).trim();
        if (!linkId || linkId.length > 80) {
            return careJsonResponse(400, {
                code: "INVALID_LINK_ID",
                error: "無效的連結編號。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        const existing = await db
            .select({ id: schema.caregiverShareLinks.id, revokedAt: schema.caregiverShareLinks.revokedAt })
            .from(schema.caregiverShareLinks)
            .where(
                and(
                    eq(schema.caregiverShareLinks.id, linkId),
                    eq(schema.caregiverShareLinks.userId, userId)
                )
            )
            .limit(1);

        if (existing.length === 0) {
            return careJsonResponse(404, {
                code: "CARE_LINK_NOT_FOUND",
                error: "找不到該照護連結。",
                protocol_version: PROTOCOL_VERSION,
            });
        }

        if (existing[0].revokedAt === null) {
            await db.batch([
                db
                    .update(schema.caregiverShareLinks)
                    .set({ revokedAt: nowMs })
                    .where(
                        and(
                            eq(schema.caregiverShareLinks.id, linkId),
                            eq(schema.caregiverShareLinks.userId, userId)
                        )
                    ),
                db.insert(schema.auditEvents).values({
                    id: crypto.randomUUID(),
                    userId,
                    deviceId,
                    eventType: "care_link_revoked",
                    createdAt: nowMs,
                    metaJson: JSON.stringify({ link_id: linkId }),
                }),
            ]);
        }

        return careJsonResponse(200, {
            protocol_version: PROTOCOL_VERSION,
            revoked: true,
            id: linkId,
        });
    }

    return careJsonResponse(405, {
        code: "METHOD_NOT_ALLOWED",
        error: "不支援此請求方法或路徑。",
        protocol_version: PROTOCOL_VERSION,
    });
}

async function enforcePublicViewRateLimit(
    db: ReturnType<typeof drizzle<typeof schema>>,
    request: Request,
    nowMs: number
): Promise<Response | null> {
    const ipHash = await sha256Hex(`care-view:${extractClientIp(request)}`);
    const rows = await db
        .select()
        .from(schema.caregiverViewRateLimits)
        .where(eq(schema.caregiverViewRateLimits.ipHash, ipHash))
        .limit(1);

    const existing = rows[0];
    if (existing && nowMs - existing.windowStart < RATE_LIMIT_WINDOW_MS) {
        if (existing.count >= RATE_LIMIT_MAX_REQUESTS) {
            const retryAfter = Math.max(
                1,
                Math.ceil((existing.windowStart + RATE_LIMIT_WINDOW_MS - nowMs) / 1000)
            );
            return careJsonResponse(
                429,
                {
                    code: "RATE_LIMITED",
                    error: `查看次數過於頻繁，請於 ${retryAfter} 秒後再試。`,
                    retry_after_seconds: retryAfter,
                    protocol_version: PROTOCOL_VERSION,
                },
                { "Retry-After": String(retryAfter) }
            );
        }
        await db
            .update(schema.caregiverViewRateLimits)
            .set({ count: existing.count + 1 })
            .where(eq(schema.caregiverViewRateLimits.ipHash, ipHash));
    } else {
        await db
            .insert(schema.caregiverViewRateLimits)
            .values({ ipHash, windowStart: nowMs, count: 1 })
            .onConflictDoUpdate({
                target: schema.caregiverViewRateLimits.ipHash,
                set: { windowStart: nowMs, count: 1 },
            });
    }
    return null;
}

export async function handleCareLinkPublicViewRequest(
    request: Request,
    env: WorkerEnv,
    url: URL
): Promise<Response> {
    const method = request.method.toUpperCase();
    const pathname = url.pathname.replace(/\/+$/, "");

    if (pathname !== "/api/care/view" || method !== "POST") {
        return careJsonResponse(405, {
            code: "METHOD_NOT_ALLOWED",
            error: "僅支援 POST /api/care/view。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    if (!env.DB) {
        return careJsonResponse(503, {
            code: "DB_NOT_CONFIGURED",
            error: "服務暫不可用，請稍後再試。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const db = drizzle(env.DB, { schema });
    const nowMs = Date.now();

    const rateLimitRes = await enforcePublicViewRateLimit(db, request, nowMs);
    if (rateLimitRes) return rateLimitRes;

    const parsed = await readJsonBody(request);
    if (parsed.response || !parsed.data) return parsed.response!;

    const token = typeof parsed.data.token === "string" ? parsed.data.token.trim() : "";
    if (!token || token.length < 24 || token.length > 128 || !/^[A-Za-z0-9_-]+$/.test(token)) {
        return careJsonResponse(404, {
            code: "CARE_LINK_INVALID_OR_EXPIRED",
            error: "這條照護連結無效、已過期或已被撤銷。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    const tokenHash = await sha256Hex(token);
    const linkRows = await db
        .select()
        .from(schema.caregiverShareLinks)
        .where(eq(schema.caregiverShareLinks.tokenHash, tokenHash))
        .limit(1);

    const link = linkRows[0];
    if (!link || link.revokedAt !== null || link.expiresAt <= nowMs) {
        return careJsonResponse(404, {
            code: "CARE_LINK_INVALID_OR_EXPIRED",
            error: "這條照護連結已過期或已被撤銷。",
            protocol_version: PROTOCOL_VERSION,
        });
    }

    // 原子更新查看次數與最後查看時間
    await db
        .update(schema.caregiverShareLinks)
        .set({
            viewCount: sql`${schema.caregiverShareLinks.viewCount} + 1`,
            lastViewedAt: nowMs,
        })
        .where(eq(schema.caregiverShareLinks.id, link.id));

    const cutoffMs = nowMs - THIRTY_DAYS_MS;

    const [profileRows, glucoseRows, hba1cRows, syncStateRows] = await Promise.all([
        db
            .select()
            .from(schema.profileFields)
            .where(
                and(
                    eq(schema.profileFields.userId, link.userId),
                    eq(schema.profileFields.namespace, "profile")
                )
            ),
        db
            .select()
            .from(schema.glucoseRecords)
            .where(
                and(
                    eq(schema.glucoseRecords.userId, link.userId),
                    isNull(schema.glucoseRecords.deletedAt),
                    gt(schema.glucoseRecords.measuredAt, cutoffMs)
                )
            )
            .orderBy(desc(schema.glucoseRecords.measuredAt))
            .limit(MAX_GLUCOSE_ITEMS),
        db
            .select()
            .from(schema.hba1cRecords)
            .where(
                and(
                    eq(schema.hba1cRecords.userId, link.userId),
                    isNull(schema.hba1cRecords.deletedAt)
                )
            )
            .orderBy(desc(schema.hba1cRecords.recordedAt))
            .limit(MAX_HBA1C_ITEMS),
        db
            .select({ updatedAt: schema.accountSyncState.updatedAt })
            .from(schema.accountSyncState)
            .where(eq(schema.accountSyncState.userId, link.userId))
            .limit(1),
    ]);

    // 嚴格按白名單聚合個人檔案摘要（不含郵箱、設備、AI 推論與對話）
    const profile: Record<string, unknown> = {};
    let latestDataUpdatedAt = syncStateRows[0]?.updatedAt ?? 0;

    for (const row of profileRows) {
        if (row.updatedAt > latestDataUpdatedAt) latestDataUpdatedAt = row.updatedAt;
        if (!ALLOWED_PROFILE_KEYS.has(row.fieldKey)) continue;
        profile[row.fieldKey] = safeJsonParse(row.valueJson);
    }

    const sanitizedGlucose: Array<Record<string, unknown>> = [];
    const numericValues: number[] = [];
    let hypoCount = 0;

    for (const row of glucoseRows) {
        if (row.updatedAt > latestDataUpdatedAt) latestDataUpdatedAt = row.updatedAt;
        const p = safeJsonParse(row.payloadJson);
        if (!p || typeof p !== "object" || Array.isArray(p)) continue;
        const rec = p as Record<string, unknown>;
        const rawVal = typeof rec.value === "string" ? rec.value.trim() : "";
        const num = rawVal ? Number.parseFloat(rawVal) : Number.NaN;
        if (Number.isFinite(num) && num > 0) {
            numericValues.push(num);
            if (num < HYPO_THRESHOLD) hypoCount++;
        }
        sanitizedGlucose.push({
            id: row.recordId,
            timeType: typeof rec.timeType === "string" ? rec.timeType : "",
            value: rawVal,
            date: typeof rec.date === "string" ? rec.date : "",
            timestamp: typeof rec.timestamp === "number" ? rec.timestamp : row.measuredAt,
            mealTag: typeof rec.mealTag === "string" ? rec.mealTag : undefined,
            symptoms: Array.isArray(rec.symptoms) ? rec.symptoms.filter((s) => typeof s === "string") : undefined,
            dietNote: typeof rec.dietNote === "string" ? rec.dietNote : undefined,
            exerciseNote: typeof rec.exerciseNote === "string" ? rec.exerciseNote : undefined,
            illnessNote: typeof rec.illnessNote === "string" ? rec.illnessNote : undefined,
            medicationNote: typeof rec.medicationNote === "string" ? rec.medicationNote : undefined,
            bpSystolic: typeof rec.bpSystolic === "string" ? rec.bpSystolic : undefined,
            bpDiastolic: typeof rec.bpDiastolic === "string" ? rec.bpDiastolic : undefined,
            pulse: typeof rec.pulse === "string" ? rec.pulse : undefined,
        });
    }

    const sanitizedHba1c: Array<Record<string, unknown>> = [];
    for (const row of hba1cRows) {
        if (row.updatedAt > latestDataUpdatedAt) latestDataUpdatedAt = row.updatedAt;
        const p = safeJsonParse(row.payloadJson);
        if (!p || typeof p !== "object" || Array.isArray(p)) continue;
        const rec = p as Record<string, unknown>;
        sanitizedHba1c.push({
            id: row.recordId,
            value: typeof rec.value === "string" ? rec.value : "",
            date: typeof rec.date === "string" ? rec.date : "",
            timestamp: typeof rec.timestamp === "number" ? rec.timestamp : row.recordedAt,
        });
    }

    const glucoseStats = numericValues.length
        ? {
              count: numericValues.length,
              avg: Number((numericValues.reduce((a, b) => a + b, 0) / numericValues.length).toFixed(1)),
              min: Math.min(...numericValues),
              max: Math.max(...numericValues),
              hypo_count: hypoCount,
          }
        : {
              count: 0,
              avg: null,
              min: null,
              max: null,
              hypo_count: 0,
          };

    return careJsonResponse(200, {
        protocol_version: PROTOCOL_VERSION,
        readonly: true,
        meta: {
            label: link.label,
            scope: link.scope,
            created_at: link.createdAt,
            expires_at: link.expiresAt,
            data_updated_at: latestDataUpdatedAt || null,
            server_now: nowMs,
        },
        profile,
        glucose_stats_30d: glucoseStats,
        glucose_records: sanitizedGlucose,
        hba1c_records: sanitizedHba1c,
    });
}
