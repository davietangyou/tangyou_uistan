# 完成后端 /api/sync/pull 与 /api/sync/push 接口及白盒通读

- **记录时间**：2026-12-24 19:33（北京时间）
- **开发分支**：`feat/login-sync-phase3`

## 本次改动文件与必要性

1. **新增 `cloudflare/sync/protocol.ts`**：定义同步请求/响应操作类型、512 KB 请求体上限与单批 200 条上限、派生字段排除集（`bmi`）、集合字段集（`savedDoctorQuestions` 等 7 项）、5 分钟未来时钟偏移钳位、键序无关深比较、集合去重并集、`conditionDetails` 按病症子键合并、聊天图片二次剥离以及 `dia_setup` 单调收敛。
2. **新增 `cloudflare/sync/engine.ts`**：落地 `GET /api/sync/pull` 与 `POST /api/sync/push`：
   - 统一经由 `validateWriteOrigin`、`requireSession`、活跃设备绑定校验（`X-Device-Id === session.deviceId` 且 `devices.status === 'active'`）与 `protocol_version === 1`（不匹配返 `426`）；
   - `pull` 支持按 `server_seq` 升序分页（默认/上限 500）、全量快照（`cursor=0` 或 `account_wipe_epoch > knownWipeEpoch`）过滤已删记录、更新 `devices.last_sync_at`；
   - `push` 支持 `sync_applied_ops` 按 `(user_id, op_id)` 真幂等重放、D1 原子 OCC CAS 序段预留（最多重试 4 次）、标量字段 `base_seq` 并发冲突检测（`D-03`）、集合字段并集、记录级改删并发保护（同时间保留医疗记录）、`chat_clear_epoch` 跨端清空对话（`D-04`）与 `account_meta_kv` 收敛（`D-05`）。
3. **更新 `cloudflare/worker.ts`**：将 `/api/sync/*` 由 501 占位接入 `handleSyncRequest`，仍受 `SYNC_ENABLED` 总开关保护；生产代理与 `/api/gemini/*` 原样不动。

## 白盒逐行通读发现并修复的两处问题

1. **并发重放同一 `op_id` 在 OCC 重试轮漏查幂等表**：若两笔携相同 `op_id` 的请求同时通过初查并竞争 CAS，失败方在 `attempt > 0` 重试时未重查 `sync_applied_ops`，可能误将已落库操作再判一次冲突。已修正为在 OCC 重试轮重查 `sync_applied_ops`，若已由并发请求提交则直接返回首次 `applied` 结果。
2. **同批次先 `chat_clear` 后 `chat_append` 被误丢弃**：离线清空对话后再发新消息、联网时同批推送，初版用请求头旧 `client_chat_clear_epoch` 对比刚递增后的 `nextChatClearEpoch`，会把清空后新发消息误判为清空前旧消息。已修正为同批执行 `chat_clear` 后同步推进 `effectiveClientChatClearEpoch`。

## 门禁结果

- `npm run lint`：通过。
- `npm run verify -- --no-browser`：通过（`source hygiene ok (197 files)`，金标零差异）。
