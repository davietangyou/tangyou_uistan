# 阶段 08 · 生产上线与收尾

> 仓库所有者 Davie 在 staging 亲自试完后，于 2026-12-25 10:11（北京时间）明确授权合并 `main`、推送并发布线上。本阶段完成了 `feat/login-sync-second-pass` 合并入 `main`、生产 D1 增量迁移、生产 Worker 部署、线上端到端冒烟验证、生产测试账户清理以及 staging 数据库清零。

## 一、上线元信息

- **授权时间**：2026-12-25 10:11（北京时间）
- **上线完成时间**：2026-12-25 10:20（北京时间）
- **上线范围**：仅合并并发布 `feat/login-sync-second-pass`（代码合并提交 `6b7e250`）；不含 `feat/caregiver-readonly-link`，亦未在任何环境执行 `0003_caregiver_links.sql`
- **合并前 `main`**：`80e98f7`（快进合并至 `6b7e250`）
- **生产域名**：`https://tangyou-app.alphathought.org`
- **生产 Worker**：`tangyou-app`
  - 新版本号：`a4b83e7a-1717-42e5-add4-ad008eab1d0f`
  - 回滚目标（上一生产版本）：`7c1843e4-e97c-4dc5-8858-601ec4ffaa55`
- **生产 D1**：`tangyou-sync-prod`（`39acf82f-509f-4070-8d1f-079543abcf15`）
- **前端构建主包**：`index-MoAsLzjU.js`（`VITE_SYNC_ENABLED=true npm run build`）
- **线上冒烟截图路径（仓库外）**：`/workspace/tangyou_artifacts/second_pass_prod/`

## 二、门禁与数据库迁移核对

1. **上线前门禁**：在 `feat/login-sync-second-pass`（`6b7e250`）运行 `npm run lint` 与 `npm run verify -- --no-browser`，均零报错通过，契约与领域快照与基线一致。
2. **生产 D1 迁移（`0002_second_pass.sql`）**：
   - 迁移前：`devices` 表共 9 列（不含 `wipe_requested_at` / `wipe_acked_at`），不存在 `profile_field_history` 表。
   - 迁移执行：4 条增量语句全部成功（`ALTER TABLE devices ADD COLUMN wipe_requested_at INTEGER`、`ALTER TABLE devices ADD COLUMN wipe_acked_at INTEGER`、`CREATE TABLE IF NOT EXISTS profile_field_history`、`CREATE INDEX IF NOT EXISTS idx_profile_field_history_user_created`），未触碰任何既有数据。
   - 迁移后：`devices` 表共 11 列，新增 `profile_field_history`（9 列）及索引 `idx_profile_field_history_user_created`。

## 三、线上冒烟测试结果

| 检验项 | 结果 | 实测摘要 |
|---|---|---|
| 线上入口 chunk 一致性 | **通过** | `https://tangyou-app.alphathought.org/` 返回 200，引用 `index-MoAsLzjU.js`，与 `main` 构建产物一致 |
| 匿名模式与欢迎页取回入口 | **通过** | 欢迎页展示「已有備份？取回紀錄」；点「稍後填寫」直接进入首页不被年龄性别拦下；记录 3 笔血糖正常 |
| 第 3 笔血糖一次性轻提示 | **通过** | 匿名累计 3 笔血糖后出现「你已記下 3 筆血糖紀錄，開啟備份可防換機遺失」；点「暫不需要」关闭，刷新后不再出现 |
| 隐私条款页面 `/privacy` | **通过** | HTTP 200，确认包含版本标识 `v1.1-20261225` |
| 真实邮箱验证码登录（设备 A） | **通过** | 一步隐私确认后向 `davie.gmail.924@mail.grokbot.com` 发出 `noreply@mail.alphathought.org` 验证码邮件，完成登录并同步 3 笔血糖，设备数显示 1 |
| 双设备取回与同步（设备 B） | **通过** | 新上下文从欢迎页「已有備份？取回紀錄」验证登录，自动取回 3 笔血糖（`dia_glucose: 3`），设备列表显示 `已登入裝置（2）` |
| Google OAuth 跳转校验 | **通过** | 同意一步隐私确认后跳转至 `accounts.google.com`，`redirect_uri` 精确指向 `https://tangyou-app.alphathought.org/api/auth/callback/google` |
| `/chtatain-datacent/*` 代理 | **通过** | `GET /chtatain-datacent/health` 返回 HTTP 200，代理行为不变 |
| 生产测试账户注销与 D1 核查 | **通过** | App 内通过邮箱二次核验注销测试账户；复查 `tangyou-sync-prod`，测试账户及所有关联业务表（`user`/`account`/`session`/`devices`/`glucose_records`/`hba1c_records`/`profile_fields`/`profile_field_history`/`chat_messages`/`account_sync_state`/`account_meta_kv`/`sync_applied_ops`/`verification`）均为 0 行 |

- **回滚记录**：全程无异常，未触发回滚。

## 四、测试环境（staging）数据清理结果

已清空 `tangyou-sync-staging`（`008e686c-e7c7-4d90-bff7-b754929a5ecd`）全部 16 张业务表的测试数据（保留表结构与 `d1_migrations` / `_cf_KV` / `sqlite_sequence`），清理后各业务表行数均为 `0`：

`account: 0`、`account_meta_kv: 0`、`account_sync_state: 0`、`audit_events: 0`、`chat_messages: 0`、`devices: 0`、`email_otp_rate_limits: 0`、`glucose_records: 0`、`hba1c_records: 0`、`profile_field_history: 0`、`profile_fields: 0`、`rate_limit: 0`、`session: 0`、`sync_applied_ops: 0`、`user: 0`、`verification: 0`。

## 五、后续待跟进事项

1. **限时只读照护链接（延伸专题）**：位于独立分支 `feat/caregiver-readonly-link`，Davie 已确认 3 项取舍均为 A（C-01 显示长辈称呼与覆诊地点、C-02 仅留 24 小时与 7 天有效期、C-03 不加 4 位口令），待之后单独部署至 staging 验收后再择机上线。
2. **上游迭代者沟通**：首次引导中年龄与性别已改为可选（V-02），待择机同步给上游迭代者，避免后续同步代码时被改回。
