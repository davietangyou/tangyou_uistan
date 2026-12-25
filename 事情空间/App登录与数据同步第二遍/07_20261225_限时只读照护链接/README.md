# 阶段 07 · 限时只读照护链接

> 响应 Davie 在 V-04 中的拍板（选 B：现在就做限时只读照护链接），在独立分支 `feat/caregiver-readonly-link` 上完成设计、D1 迁移、Worker API、前端界面、隐私条款 v1.2 及本地黑盒自检。全程未触碰 staging 或生产环境，留待第二遍上线后或经 Davie 授权再安排独立 staging 验收与发布。

## 一、元信息

- **启动时间**：2026-12-25 09:50（北京时间）
- **本地验证完成时间**：2026-12-25 10:02（北京时间）
- **所在分支**：`feat/caregiver-readonly-link`（基于 `feat/login-sync-second-pass` `6b7e250` 拉出）
- **设计文档**：[限时只读照护链接设计方案.md](./限时只读照护链接设计方案.md)
- **历史记录**：[历史记录/索引.md](./历史记录/索引.md)
- **本地黑盒截图路径（仓库外）**：`/workspace/tangyou_artifacts/caregiver_link/`

## 二、阶段进度

| 步骤 | 状态 | 说明 |
|---|---|---|
| 1. 需求与架构设计 | 已完成（`be0f8a4`） | 完成数据范围、安全模型、D1 迁移规划与 C-01..C-03 价值取舍 |
| 2. D1 迁移与 Worker API | 已完成（`45e36a0`） | `0003_caregiver_links.sql` + `/api/care-links/*`（管理）与 `/api/care/view`（公开只读 + IP 限流）+ `/care` 响应头拦截 |
| 3. 前端入口、只读页与隐私条款 v1.2 | 已完成（`aaabf98`） | `CaregiverLinksCard`、`/care` 大字只读页、`public/privacy.html` 与内置条款同步升至 `v1.2-20261225` |
| 4. 门禁与本地黑盒自检 | 已完成 | `npm run lint` 与 `npm run verify -- --no-browser` 全绿；本地 6 项 Playwright 黑盒自检全通过，并修复自检中发现的 `/care` 零 `localStorage` 写入与独立滚动两处细节 |

## 三、留待 staging 验收的事项

本次未部署到任何 Cloudflare 环境，以下真实云端链路留待后续 staging 验收：
1. 在 `tangyou-sync-staging` 上执行 `0003_caregiver_links.sql` 并验证向后兼容；
2. 真实登录账号下创建 24 小时 / 7 天照护链接、检查 D1 仅存 `token_hash` 无明文；
3. 真实打开 `https://tangyou-app-staging.davie12580.workers.dev/care#<token>`，核验 HTTP 响应头（`X-Robots-Tag: noindex, nofollow, noarchive`、`Cache-Control: no-store, private`、`Referrer-Policy: no-referrer`）、查看计数递增与最后查看时间更新、以及撤销后立即返回 404；
4. 核验公开查看接口每 IP 每分钟 30 次限流（触发 429 + `Retry-After`）；
5. 核验清空云端（`wipe-all`）与注销账户（`account/delete`）时照护链接自动失效/级联清理；
6. 在真实手机（iOS Safari / WhatsApp）上点击分享链接与 `navigator.share` 体验。
