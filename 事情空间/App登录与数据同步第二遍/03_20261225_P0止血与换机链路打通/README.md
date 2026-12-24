# 阶段 03 · P0 止血与换机链路打通

> 本阶段落地第二遍最高优先级的三项 P0 改动（I-01、I-02、R-01），零数据结构变更，严格保持 `VITE_SYNC_ENABLED=false` 时与既有行为完全一致。

## 一、元信息

- **完成时间**：2026-12-25 01:32（北京时间）
- **所在分支**：`feat/login-sync-second-pass`
- **阶段状态**：已完成，已通过 `npm run lint` 与 `npm run verify -- --no-browser`（golden diff 为零，source hygiene 204 文件全绿）

## 二、落地清单

| 编号 | 内容 | 改动文件 | 备注 |
|---|---|---|---|
| **I-01** | 修复已登录态下「重置本機資料」未先退出登录导致的 Cookie 残留漏洞；弹窗如实说明仅清本机并退出，云端备份不受影响 | `views/MeView/MeView.tsx` | 离线时捕获登出异常，仍安全清理本机 |
| **I-02** | 欢迎页增加低干扰次级入口「已有備份？取回紀錄」，打通换机一步找回；取回模式命中新建空号时主动弹出温和预警并支持一键切换账号 | `views/OnboardingView/WelcomeHeader.tsx`、`views/OnboardingView/OnboardingView.tsx`、`App.tsx`、`views/MeView/MeView.tsx`、`views/MeView/pages/AccountSyncPage.tsx`、`public/styles/profile.css` | 仅在 `VITE_SYNC_ENABLED=true` 时展示 |
| **R-01** | 放开首次引导「稍後填寫」跳过年龄/性别强校验；启动判定支持 `status: 'later'`、已有任意本地健康记录或登录态直接进入首页 | `views/ProfileEditors/BasicInfoEditor.tsx`、`hooks/useAppLogic.ts` | 按 V-02 建议先行，待 Davie 回来可否决；`VITE_SYNC_ENABLED=false` 时维持原校验 |
