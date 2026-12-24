-- 0001_init.sql
-- 糖友 App 帳戶體系與跨端同步初始 D1 遷移
-- 包含：Better Auth 認證層 5 張表 + 同步業務層 9 張表 + 按郵箱限流表 1 張（共 15 張表）
-- 全部語句均為冪等 CREATE TABLE / CREATE INDEX IF NOT EXISTS，支持安全重入。

PRAGMA foreign_keys = ON;

-- ============================================================================
-- A. 認證層（Better Auth）
-- ============================================================================

CREATE TABLE IF NOT EXISTS user (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  privacy_consent_version TEXT,
  privacy_consented_at INTEGER
);

CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  device_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_session_user_id ON session(user_id);
CREATE INDEX IF NOT EXISTS idx_session_user_device ON session(user_id, device_id);

CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at INTEGER,
  refresh_token_expires_at INTEGER,
  scope TEXT,
  password TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_account_user_id ON account(user_id);
CREATE INDEX IF NOT EXISTS idx_account_provider_account ON account(provider_id, account_id);

CREATE TABLE IF NOT EXISTS verification (
  id TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_verification_identifier ON verification(identifier);

CREATE TABLE IF NOT EXISTS rate_limit (
  id TEXT PRIMARY KEY NOT NULL,
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  last_request INTEGER NOT NULL
);

-- ============================================================================
-- B. 業務與同步層
-- ============================================================================

CREATE TABLE IF NOT EXISTS devices (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  device_alias TEXT,
  platform TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  last_sync_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_devices_user_status ON devices(user_id, status);

CREATE TABLE IF NOT EXISTS account_sync_state (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  latest_seq INTEGER NOT NULL DEFAULT 0,
  account_wipe_epoch INTEGER NOT NULL DEFAULT 0,
  wipe_seq INTEGER,
  chat_clear_epoch INTEGER NOT NULL DEFAULT 0,
  chat_cleared_at INTEGER,
  chat_clear_seq INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_fields (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  namespace TEXT NOT NULL,
  field_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  field_kind TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by_device TEXT NOT NULL,
  server_seq INTEGER NOT NULL,
  PRIMARY KEY (user_id, namespace, field_key)
);

CREATE INDEX IF NOT EXISTS idx_profile_fields_user_seq ON profile_fields(user_id, server_seq);

CREATE TABLE IF NOT EXISTS glucose_records (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  record_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  measured_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  updated_by_device TEXT NOT NULL,
  server_seq INTEGER NOT NULL,
  PRIMARY KEY (user_id, record_id)
);

CREATE INDEX IF NOT EXISTS idx_glucose_records_user_seq ON glucose_records(user_id, server_seq);

CREATE TABLE IF NOT EXISTS hba1c_records (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  record_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  updated_by_device TEXT NOT NULL,
  server_seq INTEGER NOT NULL,
  PRIMARY KEY (user_id, record_id)
);

CREATE INDEX IF NOT EXISTS idx_hba1c_records_user_seq ON hba1c_records(user_id, server_seq);

CREATE TABLE IF NOT EXISTS chat_messages (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_by_device TEXT NOT NULL,
  server_seq INTEGER NOT NULL,
  PRIMARY KEY (user_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_user_seq ON chat_messages(user_id, server_seq);

CREATE TABLE IF NOT EXISTS account_meta_kv (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  meta_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by_device TEXT NOT NULL,
  server_seq INTEGER NOT NULL,
  PRIMARY KEY (user_id, meta_key)
);

CREATE INDEX IF NOT EXISTS idx_account_meta_kv_user_seq ON account_meta_kv(user_id, server_seq);

CREATE TABLE IF NOT EXISTS sync_applied_ops (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  op_id TEXT NOT NULL,
  result_seq INTEGER NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, op_id)
);

CREATE INDEX IF NOT EXISTS idx_sync_applied_ops_created ON sync_applied_ops(created_at);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  device_id TEXT,
  event_type TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  meta_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_events_user_created ON audit_events(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_events_created ON audit_events(created_at);

CREATE TABLE IF NOT EXISTS email_otp_rate_limits (
  email_hash TEXT NOT NULL,
  window_kind TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (email_hash, window_kind)
);
