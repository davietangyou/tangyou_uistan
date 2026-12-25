# 阶段 07 · 限时只读照护链接

> 响应 Davie 在 V-04 中的拍板（选 B：现在就做限时只读照护链接），在独立分支 `feat/caregiver-readonly-link` 上推进设计与实现，不触碰当前正在亲测的 staging，与第二遍主线分开验收、分开上线。

## 一、元信息

- **启动时间**：2026-12-25 09:50（北京时间）
- **所在分支**：`feat/caregiver-readonly-link`（基于 `feat/login-sync-second-pass` `6b7e250` 拉出）
- **设计文档**：[限时只读照护链接设计方案.md](./限时只读照护链接设计方案.md)
- **历史记录**：[历史记录/索引.md](./历史记录/索引.md)

## 二、阶段进度

| 步骤 | 状态 | 说明 |
|---|---|---|
| 1. 需求与架构设计 | 已完成 | 从北极星出发完成数据范围、安全模型、交互与合规设计，列出待 Davie 确认的 3 项价值取舍（C-01..C-03） |
| 2. D1 迁移与 Worker API | 进行中 | `0003_caregiver_links.sql` + `/api/care-links/*`（管理）与 `/api/care/view`（公开只读） |
| 3. 前端入口、只读页与隐私条款 v1.2 | 待开始 | 账户页照护分享卡、`/care` 大字只读页、`public/privacy.html` v1.2 |
| 4. 门禁与本地黑盒自检 | 待开始 | `npm run lint`、`npm run verify -- --no-browser`、本地 Playwright 黑盒截图（放仓库外） |
