-- 0002_second_pass.sql
-- 第二遍體驗躍遷與安全護欄增量遷移（100% 向後兼容）
-- 1) devices 表增加遺失遠程清除時間戳
-- 2) 新增 profile_field_history 30 天自動合併歷史快照表

ALTER TABLE devices ADD COLUMN wipe_requested_at INTEGER;
ALTER TABLE devices ADD COLUMN wipe_acked_at INTEGER;

CREATE TABLE IF NOT EXISTS profile_field_history (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  namespace TEXT NOT NULL,
  field_key TEXT NOT NULL,
  previous_value_json TEXT NOT NULL,
  next_value_json TEXT NOT NULL,
  previous_device_id TEXT,
  next_device_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profile_field_history_user_created
  ON profile_field_history(user_id, created_at DESC);
