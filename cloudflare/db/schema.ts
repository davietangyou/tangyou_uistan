/**
 * Cloudflare D1 數據庫 Schema（Drizzle ORM · SQLite）。
 *
 * 分為兩層：
 * A. 認證層（5 張 Better Auth 核心表，含 D1 跨節點限流表）：user / session / account / verification / rate_limit
 * B. 業務與同步層（9 張核心業務表 + 1 張按郵箱維度限流表）：
 *    devices / account_sync_state / profile_fields / glucose_records / hba1c_records /
 *    chat_messages / account_meta_kv / sync_applied_ops / audit_events / email_otp_rate_limits
 *
 * 對應版本化 SQL 遷移文件：cloudflare/db/migrations/0001_init.sql
 */
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  index,
} from "drizzle-orm/sqlite-core";

// ============================================================================
// A. 認證層（Better Auth）
// ============================================================================

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .notNull()
    .default(false),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  /** PDPO 隱私政策與上雲同步同意版本號（D-02） */
  privacyConsentVersion: text("privacy_consent_version"),
  /** 同意時間戳（epoch ms） */
  privacyConsentedAt: integer("privacy_consented_at"),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 登入後通過 POST /api/devices/register 綁定的本機匿名標識 ty_device_id */
    deviceId: text("device_id"),
  },
  (t) => [
    index("idx_session_user_id").on(t.userId),
    index("idx_session_user_device").on(t.userId, t.deviceId),
  ]
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp_ms",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("idx_account_user_id").on(t.userId),
    index("idx_account_provider_account").on(t.providerId, t.accountId),
  ]
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("idx_verification_identifier").on(t.identifier)]
);

export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});

// ============================================================================
// B. 業務與同步層
// ============================================================================

export const devices = sqliteTable(
  "devices",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: text("device_id").notNull(),
    deviceName: text("device_name").notNull(),
    deviceAlias: text("device_alias"),
    platform: text("platform").notNull(),
    /** active | logged_out | revoked */
    status: text("status").notNull().default("active"),
    lastSyncAt: integer("last_sync_at"),
    wipeRequestedAt: integer("wipe_requested_at"),
    wipeAckedAt: integer("wipe_acked_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.deviceId] }),
    index("idx_devices_user_status").on(t.userId, t.status),
  ]
);

export const accountSyncState = sqliteTable("account_sync_state", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  latestSeq: integer("latest_seq").notNull().default(0),
  accountWipeEpoch: integer("account_wipe_epoch").notNull().default(0),
  wipeSeq: integer("wipe_seq"),
  chatClearEpoch: integer("chat_clear_epoch").notNull().default(0),
  chatClearedAt: integer("chat_cleared_at"),
  chatClearSeq: integer("chat_clear_seq"),
  updatedAt: integer("updated_at").notNull(),
});

export const profileFields = sqliteTable(
  "profile_fields",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** profile | profile_ui */
    namespace: text("namespace").notNull(),
    fieldKey: text("field_key").notNull(),
    valueJson: text("value_json").notNull(),
    /** scalar | collection */
    fieldKind: text("field_kind").notNull(),
    updatedAt: integer("updated_at").notNull(),
    updatedByDevice: text("updated_by_device").notNull(),
    serverSeq: integer("server_seq").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.namespace, t.fieldKey] }),
    index("idx_profile_fields_user_seq").on(t.userId, t.serverSeq),
  ]
);

export const glucoseRecords = sqliteTable(
  "glucose_records",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    recordId: text("record_id").notNull(),
    payloadJson: text("payload_json").notNull(),
    measuredAt: integer("measured_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    updatedByDevice: text("updated_by_device").notNull(),
    serverSeq: integer("server_seq").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.recordId] }),
    index("idx_glucose_records_user_seq").on(t.userId, t.serverSeq),
  ]
);

export const hba1cRecords = sqliteTable(
  "hba1c_records",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    recordId: text("record_id").notNull(),
    payloadJson: text("payload_json").notNull(),
    recordedAt: integer("recorded_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    updatedByDevice: text("updated_by_device").notNull(),
    serverSeq: integer("server_seq").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.recordId] }),
    index("idx_hba1c_records_user_seq").on(t.userId, t.serverSeq),
  ]
);

export const chatMessages = sqliteTable(
  "chat_messages",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messageId: text("message_id").notNull(),
    payloadJson: text("payload_json").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedByDevice: text("updated_by_device").notNull(),
    serverSeq: integer("server_seq").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.messageId] }),
    index("idx_chat_messages_user_seq").on(t.userId, t.serverSeq),
  ]
);

export const accountMetaKv = sqliteTable(
  "account_meta_kv",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** clinic_status | setup */
    metaKey: text("meta_key").notNull(),
    valueJson: text("value_json").notNull(),
    updatedAt: integer("updated_at").notNull(),
    updatedByDevice: text("updated_by_device").notNull(),
    serverSeq: integer("server_seq").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.metaKey] }),
    index("idx_account_meta_kv_user_seq").on(t.userId, t.serverSeq),
  ]
);

export const syncAppliedOps = sqliteTable(
  "sync_applied_ops",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    opId: text("op_id").notNull(),
    resultSeq: integer("result_seq").notNull(),
    resultJson: text("result_json").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.opId] }),
    index("idx_sync_applied_ops_created").on(t.createdAt),
  ]
);

export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    /** 刪號後置空，僅留匿名安全合規事件記錄；嚴禁含醫療正文 */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    deviceId: text("device_id"),
    eventType: text("event_type").notNull(),
    createdAt: integer("created_at").notNull(),
    metaJson: text("meta_json"),
  },
  (t) => [
    index("idx_audit_events_user_created").on(t.userId, t.createdAt),
    index("idx_audit_events_created").on(t.createdAt),
  ]
);

/**
 * 按郵箱維度的 OTP 發信限流表（每分鐘 1 次、每小時 5 次），與 Better Auth 內置按 IP 限流互補。
 * email_hash 為規範化郵箱的 SHA-256 十六進制摘要，避免在限流表留存明文郵箱。
 */
export const emailOtpRateLimits = sqliteTable(
  "email_otp_rate_limits",
  {
    emailHash: text("email_hash").notNull(),
    /** 1m | 1h */
    windowKind: text("window_kind").notNull(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.emailHash, t.windowKind] })]
);

export const authSchema = {
  user,
  session,
  account,
  verification,
  rateLimit,
};

export const fullSchema = {
  ...authSchema,
  devices,
  accountSyncState,
  profileFields,
  glucoseRecords,
  hba1cRecords,
  chatMessages,
  accountMetaKv,
  syncAppliedOps,
  auditEvents,
  emailOtpRateLimits,
};

export const profileFieldHistory = sqliteTable(
  "profile_field_history",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    namespace: text("namespace").notNull(),
    fieldKey: text("field_key").notNull(),
    previousValueJson: text("previous_value_json").notNull(),
    nextValueJson: text("next_value_json").notNull(),
    previousDeviceId: text("previous_device_id"),
    nextDeviceId: text("next_device_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_profile_field_history_user_created").on(t.userId, t.createdAt),
  ]
);

export const caregiverShareLinks = sqliteTable(
  "caregiver_share_links",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    label: text("label"),
    scope: text("scope").notNull().default("summary_30d"),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    revokedAt: integer("revoked_at"),
    viewCount: integer("view_count").notNull().default(0),
    lastViewedAt: integer("last_viewed_at"),
    createdByDevice: text("created_by_device"),
  },
  (t) => [
    index("idx_caregiver_share_links_user_active").on(
      t.userId,
      t.revokedAt,
      t.expiresAt
    ),
  ]
);

export const caregiverViewRateLimits = sqliteTable(
  "caregiver_view_rate_limits",
  {
    ipHash: text("ip_hash").primaryKey(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull(),
  }
);
