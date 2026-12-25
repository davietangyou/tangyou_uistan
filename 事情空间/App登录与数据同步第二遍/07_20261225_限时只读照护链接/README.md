# 阶段 07 · 限时只读照护链接

> **当前状态：已上线生产**（2026-12-25 14:41 北京时间 Davie 亲测通过并授权，生产上线与冒烟详见 [阶段 09](../09_20261225_照护链接生产上线/README.md)）
>
> 响应 Davie 在 V-04 中的拍板（选 B：现在就做限时只读照护链接），在独立分支 `feat/caregiver-readonly-link` 上完成设计、实现、staging D1 迁移与端到端黑盒验收。C-01、C-02、C-03 三项取舍均已获 Davie 确认选 A（与当前实现一致）。staging 验收阶段，生产环境 `tangyou-app` 与 `tangyou-sync-prod` 全程未触碰。

## 一、元信息

- **启动时间**：2026-12-25 09:50（北京时间）
- **staging 验收完成时间**：2026-12-25 10:43（北京时间）
- **所在分支**：`feat/caregiver-readonly-link`（已合入 `main` `bfa0e88` 文档更新）
- **staging 地址**：`https://tangyou-app-staging.davie12580.workers.dev`（Worker 版本 `a96f38d4-1461-4c49-b91e-bc61e119c707`）
- **设计文档**：[限时只读照护链接设计方案.md](./限时只读照护链接设计方案.md)
- **历史记录**：[历史记录/索引.md](./历史记录/索引.md)
- **本地与 staging 截图路径（仓库外）**：`/workspace/tangyou_artifacts/caregiver_link/`、`/workspace/tangyou_artifacts/caregiver_link_staging/`

## 二、阶段进度

| 步骤 | 状态 | 说明 |
|---|---|---|
| 1. 需求与架构设计 | 已完成（`be0f8a4`） | 完成数据范围、安全模型、D1 迁移规划与 C-01..C-03 价值取舍 |
| 2. D1 迁移与 Worker API | 已完成（`45e36a0`） | `0003_caregiver_links.sql` + `/api/care-links/*`（管理）与 `/api/care/view`（公开只读 + IP 限流）+ `/care` 响应头拦截 |
| 3. 前端入口、只读页与隐私条款 v1.2 | 已完成（`aaabf98`） | `CaregiverLinksCard`、`/care` 大字只读页、`public/privacy.html` 与内置条款同步升至 `v1.2-20261225` |
| 4. 门禁与本地黑盒自检 | 已完成（`bc0ce15`） | `npm run lint` 与 `npm run verify -- --no-browser` 全绿；本地 6 项 Playwright 黑盒自检全通过 |
| 5. 合入 main 与拍板记录 | 已完成（`2257f23`） | 合入 `main` 阶段 08 收尾文档，记录 Davie 对 C-01..C-03 全部选 A |
| 6. staging 迁移、部署与端到端验收 | 已完成 | `tangyou-sync-staging` 执行 `0003_caregiver_links.sql`，部署 `tangyou-app-staging`（`a96f38d4`），10 项黑盒验收全通过，测试数据已清空 |
| 7. 生产合并与发布 | 已完成 | Davie 于 14:41 授权后，`main` 快进至 `7bed207`，生产 D1 执行 `0003`，部署 `tangyou-app`（`e17ee72f`），线上冒烟通过，详见阶段 09 |

## 三、当时建议 Davie 在 staging 亲测的关注点（已完成）

- 在真实手机（iOS Safari / 主屏幕 PWA）登录并生成 24 小时或 7 天照护链接，通过 WhatsApp 发给另一台设备验证 `navigator.share` 与点开即看的阅读体验；
- 体验「查看次数 / 最后查看时间」反馈与一键撤销；
- 确认无误并授权后，即可进入生产合并与发布。
