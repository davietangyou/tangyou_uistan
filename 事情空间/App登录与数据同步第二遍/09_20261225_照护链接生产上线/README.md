# 阶段 09 · 照护链接生产上线

> 仓库所有者 Davie 在 staging 用 iPhone 亲自试过「限时只读照护链接」后，于 2026-12-25 14:41（北京时间）明确授权：「好的测试通过，你这边合并 main 后推送后，发布线上吧」。本阶段完成了 `feat/caregiver-readonly-link` 合并入 `main` 并推送、生产 D1 增量迁移 `0003_caregiver_links.sql`、生产 Worker 部署、线上冒烟验证、生产测试账户注销核查，以及 staging 测试数据清零。

## 一、上线元信息

- **授权时间**：2026-12-25 14:41（北京时间）
- **授权原话**：「好的测试通过，你这边合并 main 后推送后，发布线上吧」
- **上线完成时间**：2026-12-25 14:46（北京时间）
- **上线范围**：`feat/caregiver-readonly-link`（阶段 07 的设计与实现，HEAD `7bed207`）
- **合并前 `main`**：`bfa0e88`（快进合并至 `7bed207`，已推送 `origin/main`）
- **生产域名**：`https://tangyou-app.alphathought.org`（沿用既有 Route `tangyou-app.alphathought.org/*`）
- **生产 Worker**：`tangyou-app`
  - 新版本号：`e17ee72f-5436-4187-80b3-514051496808`（部署于 2026-12-25 14:43 北京时间）
  - 回滚目标（上一生产版本）：`a4b83e7a-1717-42e5-add4-ad008eab1d0f`
- **生产 D1**：`tangyou-sync-prod`（`39acf82f-509f-4070-8d1f-079543abcf15`）
- **前端构建主包**：`index-7D4_WC8x.js`（`VITE_SYNC_ENABLED=true npm run build`），线上首页引用的主包与之一致
- **隐私条款**：随本次上线由 `v1.1-20261225` 升至 `v1.2-20261225`
- **线上冒烟截图路径（仓库外）**：`/workspace/tangyou_artifacts/caregiver_link_prod/`

## 二、门禁与数据库迁移核对

1. **上线前门禁**：在 `feat/caregiver-readonly-link`（`7bed207`）运行 `npm run lint` 与 `npm run verify -- --no-browser`，均零报错通过，契约、领域与逻辑快照与基线一致（浏览器冒烟按参数跳过，由线上黑盒冒烟覆盖）。
2. **生产 D1 迁移（`0003_caregiver_links.sql`）**：在部署 Worker 之前，通过 Cloudflare API 执行，3 条语句全部成功。
   - 迁移前：不存在任何 `caregiver_*` 对象；`user` 表为 0 行。
   - 迁移后：新增表 `caregiver_share_links`、`caregiver_view_rate_limits` 与索引 `idx_caregiver_share_links_user_active`，DDL 与迁移文件一致，两张新表均为 0 行。
   - 既有数据：迁移前后各既有表行数一致（`audit_events: 5`、`email_otp_rate_limits: 2`、`rate_limit: 12`、`verification: 1`，其余业务表均为 0），未触碰任何既有数据。

## 三、线上冒烟测试结果

| 检验项 | 结果 | 实测摘要 |
|---|---|---|
| 线上首页 | **通过** | `/` 返回 200，主包为 `index-7D4_WC8x.js` |
| 隐私条款页面 `/privacy` | **通过** | HTTP 200，版本标识为 `v1.2-20261225` |
| `/chtatain-datacent/*` 代理 | **通过** | `GET /chtatain-datacent/health` 返回 HTTP 200，代理行为不变 |
| 匿名模式不显示照护卡片 | **通过** | 匿名进入「我的資料」与「備份紀錄與賬戶」，均未出现「分享給家人查看」；匿名记录 3 笔血糖正常，页面无脚本错误 |
| 真实邮箱验证码登录 | **通过** | 向 `davie.gmail.924@mail.grokbot.com` 发出验证码邮件并完成登录，登录后「備份紀錄與賬戶」在「已登入裝置」下方出现「分享給家人查看（只讀）」卡片 |
| 产生只读链接 | **通过** | 备注「給女兒看」、24 小时，点「產生只讀連結」后得到 `https://tangyou-app.alphathought.org/care#…` |
| 家人端只读摘要 | **通过** | 全新未登录上下文打开链接，`/api/care/view` 返回 200；页面显示「只讀，不可修改」、称呼「陳伯伯」、近 30 天血糖概览（3 笔，平均 7.2）、HbA1c 6.8%、二甲双胍与病症；未出现邮箱与 AI 对话内容，页面 `localStorage` 为空 |
| `/care` 响应头 | **通过** | 页面与 `/api/care/view` 均带 `Cache-Control: no-store, private`、`X-Robots-Tag: noindex, nofollow, noarchive`、`Referrer-Policy: no-referrer` |
| 查看次数更新 | **通过** | 家人端打开前为「已查看 0 次」，打开后卡片显示「已查看 1 次 · 最後查看 …」 |
| 撤销链接 | **通过** | 点「撤銷」并「確認撤銷」后，再打开同一链接，`/api/care/view` 返回 404，页面显示「這條照護連結已過期或已被撤銷」 |
| 生产测试账户注销与 D1 核查 | **通过** | App 内注销后提示「雲端賬戶已註銷，本機資料已保留」；复查 `tangyou-sync-prod`，`user`、`account`、`session`、`devices`、`caregiver_share_links` 及各同步业务表均为 0 行。`audit_events` 新增的照护链接创建、撤销与注销事件，其 `user_id` 均为空，属于匿名审计留痕 |

- **回滚记录**：全程无异常，未触发回滚。
- **未改动项**：DNS、Route、既有密钥（`GEMINI_API_KEY`、`BETTER_AUTH_SECRET`、`GOOGLE_CLIENT_SECRET`）与 `/chtatain-datacent/*` 固定密码头均未改动。

## 四、测试环境（staging）数据清理结果

按此前的约定，清空了 `tangyou-sync-staging`（`008e686c-e7c7-4d90-bff7-b754929a5ecd`）全部 18 张业务表的测试数据（保留表结构与 `d1_migrations` / `_cf_KV` / `sqlite_sequence`）。清理前 staging 中留有 Davie 亲测产生的 1 个账户及其照护链接等数据；清理后各业务表行数均为 `0`，`d1_migrations` 仍为 1 行：

`account: 0`、`account_meta_kv: 0`、`account_sync_state: 0`、`audit_events: 0`、`caregiver_share_links: 0`、`caregiver_view_rate_limits: 0`、`chat_messages: 0`、`devices: 0`、`email_otp_rate_limits: 0`、`glucose_records: 0`、`hba1c_records: 0`、`profile_field_history: 0`、`profile_fields: 0`、`rate_limit: 0`、`session: 0`、`sync_applied_ops: 0`、`user: 0`、`verification: 0`。

## 五、后续待跟进事项

1. **上游迭代者沟通**：首次引导中年龄与性别已改为可选（V-02），待择机同步给上游迭代者，避免后续同步代码时被改回。
2. **暂缓事项**：Magic Link 与自助换绑邮箱（D-13）仍按此前决定暂缓。
