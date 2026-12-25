# 阶段 01：U1 样式与字体离线化

- **开始日期**：2026-12-25
- **状态**：已完成代码实现、门禁校验与 staging 端到端黑盒对比验收（待 Davie 验收并授权合并 `main` 及发布生产）
- **工作分支**：`upgrade/u1-styles-offline`（切自调研分支 `d6eac4f`，未合并 `main`）
- **Staging 部署版本**：`f3450a4f-698e-4c6b-87cc-340c377fc5fa`（上一回滚版本：`a96f38d4-1461-4c49-b91e-bc61e119c707`）

---

## 一、本阶段目标与改动摘要

依据调研定稿方案 v5 的 **U1 批次**，在不改动任何 JS 业务逻辑的前提下，消除页面对外部 CDN 的运行时依赖：
1. 引入 `tailwindcss@^3.4.17`（devDependency）与 `tailwind.config.cjs`（完整复用原 `index.html` 20 色主题）、`styles/tailwind.input.css`，并在 `vite.config.ts` 中通过轻量 `compileTailwindOffline()` 插件在构建/开发启动时自动编译输出 `public/styles/tailwind.css`（19 KB minified），同时保持 `package.json` 的 `scripts` 字段零改动以兼容既有黄金快照。
2. 移除 `index.html` 中的 `https://cdn.tailwindcss.com`、内联 `tailwind.config` 与 `fonts.googleapis.com` / `fonts.gstatic.com` 预连接/预加载标签，改为引用本地编译产物 `%BASE_URL%styles/tailwind.css`。
3. 移除 `public/styles/app.css` 顶部的阻塞式 `@import url("https://fonts.googleapis.com/...")`，自然回落至系统繁体中文字体栈（`PingFang HK` / `PingFang TC` / `Noto Sans`）。

---

## 二、黑盒对比发现与修复记录（严格兑现「体验一致」铁律）

- **初版发现（已彻底修复）**：初版将 `styles/tailwind.css` 放在 `styles/app.css` 之前，Playwright 计算样式对比在 8 个页面均揪出真实差异：`body` / `nav` `lineHeight` 由 `24px` 变为 `25.6px`，`nav button` 与问诊页按钮 `fontSize` 由 `16px` 变为 `18px`。根因是线上原 `cdn.tailwindcss.com` 运行时会把 `<style>` 追加在 `<head>` 末尾（`app.css` 之后），因此 Tailwind Preflight 实际后于 `base.css` 生效。
- **修复与复测结果**：将 `<link rel="stylesheet" href="%BASE_URL%styles/tailwind.css">` 移至 `styles/app.css` 之后，与原运行态 DOM 层叠顺序完全一致。重新部署 staging 后全量复测（`390×844` 手机视口与 `1280×900` 桌面视口，覆盖欢迎页、5 主 Tab、记录血糖弹窗与账户同步子页共 8 屏）：
  - **计算样式差异数**：`22 → 0`（全零差异）；
  - **外部 CDN 请求数**：生产 `33` 个外部请求 → staging `0` 个（`cdn.tailwindcss.com`、`fonts.googleapis.com`、`fonts.gstatic.com` 全部清零）；
  - **断网模式（Offline）**：拦截全部外部域名下，首页与纪录页排版 100% 完好，`tailwind.css` 正常加载，零失败请求；
  - **门禁结果**：`npm run lint` 通过，`npm run verify -- --no-browser` 全绿（`diffs: []`，`source hygiene ok (212 files)`）。
  - **验收产物（仓库外）**：`/workspace/tangyou_artifacts/web_to_app_u1/`（含 `diff-report.json` 及 `before/`、`after/`、`offline/` 截图）。

---

## 三、目录

- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)
