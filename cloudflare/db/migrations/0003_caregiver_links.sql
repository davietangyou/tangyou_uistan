-- 0003_caregiver_links.sql
-- 階段 07：限時只讀照護連結（向後兼容增量遷移，僅 CREATE TABLE / CREATE INDEX IF NOT EXISTS）

CREATE TABLE IF NOT EXISTS caregiver_share_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  scope TEXT NOT NULL DEFAULT 'summary_30d',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at INTEGER,
  created_by_device TEXT
);

CREATE INDEX IF NOT EXISTS idx_caregiver_share_links_user_active
  ON caregiver_share_links (user_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS caregiver_view_rate_limits (
  ip_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
