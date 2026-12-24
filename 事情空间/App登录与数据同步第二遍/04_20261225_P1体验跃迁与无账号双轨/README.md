# 阶段 04 · P1 体验跃迁与无账号双轨

> 本阶段落地第二遍核心体验跃迁（I-03、I-04、I-05、I-06、I-07 部分、R-02、R-03），并新增向后兼容的 D1 增量迁移 `0002_second_pass.sql`。

## 一、元信息

- **完成时间**：2026-12-25 01:36（北京时间）
- **所在分支**：`feat/login-sync-second-pass`
- **阶段状态**：已完成，通过 `npm run lint` 与 `npm run verify -- --no-browser`（source hygiene 208 files ok，contract goldens 0 diffs）

## 二、落地清单

| 编号 | 内容 | 核心文件 | 备注 |
|---|---|---|---|
| **I-03** | 隐私条款改为动作触发的一步确认层（3 句大白话 + 完整条款入口），取消前置复选框 | `views/MeView/pages/PrivacyConsentSheet.tsx`、`AccountSyncPage.tsx` | 本机同意版本经 `domain/syncStorage.ts` 记录 |
| **I-04** | 本地一键备份与还原（优先 Web Share 发给家人/存文件，降级下载；支持校验与一键还原） | `domain/localBackup.ts`、`views/MeView/pages/LocalBackupCard.tsx`、`AccountSyncPage.tsx` | 无账号也可用，同步补齐 PDPO DPP6 查阅权 |
| **I-05** | 入口更名「備份紀錄與賬戶」，状态文案全面去技术化；`ANON_WITH_ORIGIN` 下删除记录温和提示仅影响本机 | `MeView.tsx`、`AccountSyncPage.tsx`、`GlucoseView.tsx` | 贴合长辈日常语言 |
| **I-06** | 设备别名修改（复用 `PATCH /api/devices/:deviceId`）、移除设备区分“普通断开”与“遗失远程清除”（`DEVICE_REMOTE_WIPE` + `/api/devices/wipe-ack`）、高危清空/注销邮箱二次核验 | `0002_second_pass.sql`、`schema.ts`、`security.ts`、`devices.ts`、`authApi.ts`、`syncEngine.ts`、`App.tsx`、`AccountSyncPage.tsx` | 诚实告知离网物理边界 |
| **I-07** | 邮件主题与标题明确繁体品牌「糖友導航」；验证码输入框保持 `one-time-code` 自动填充 | `cloudflare/auth/emailSender.ts`、`AccountSyncPage.tsx` | Magic Link 因 iOS Standalone PWA 隔离风险延后 |
| **R-02** | 彻底取消阻断式冲突弹窗；标量字段改 LWW 自动收敛 + 30 天云端历史快照（`GET /api/sync/history`）；药物清单智能并集，仅同药剂量并发修改留温和待确认提示 | `0002_second_pass.sql`、`protocol.ts`、`engine.ts`、`syncApi.ts`、`MeView.tsx`、`AccountSyncPage.tsx` | 按 V-03 建议先行，待 Davie 回来可否决 |
| **R-03** | 匿名用户记满 3 笔血糖或已填用药时，呈现一次性、非阻断备份提示卡，点「暫不需要」永久静默 | `views/MeView/pages/BackupNudgeBanner.tsx`、`GlucoseView.tsx`、`App.tsx` | 按 V-01 建议先行，待 Davie 回来可否决；开关关闭时不渲染 |
