# 阶段 01：U1 样式与字体离线化

- **开始日期**：2026-12-25
- **状态**：已完成合并 `main`、生产发布与线上黑盒验证（验收通过，未回滚）
- **工作分支**：`upgrade/u1-styles-offline`（切自调研分支 `d6eac4f`，未合并 `main`）
- **生产部署版本**：`18ebd084-3f8f-400f-8f2e-d073bdbd6585`（回滚版本：`e17ee72f-5436-4187-80b3-514051496808`）
- **Staging 部署版本**：`2b109420-b887-42cd-bb2f-5e3caca4caef`（前一 U1 版本：`f3450a4f-698e-4c6b-87cc-340c377fc5fa`；U1 前回滚版本：`a96f38d4-1461-4c49-b91e-bc61e119c707`）

---

## 一、本阶段目标与改动摘要

依据调研定稿方案 v5 的 **U1 批次**，在不改动任何 JS 业务逻辑的前提下，消除页面对外部 CDN 的运行时依赖，同时保持字形与样式体验与改前一致：
1. 引入 `tailwindcss@^3.4.17`（devDependency）与 `tailwind.config.cjs`（完整复用原 `index.html` 20 色主题）、`styles/tailwind.input.css`，并在 `vite.config.ts` 中通过轻量 `compileTailwindOffline()` 插件在构建/开发启动时自动编译输出 `public/styles/tailwind.css`（19 KB minified），同时保持 `package.json` 的 `scripts` 字段零改动以兼容既有黄金快照。
2. 移除 `index.html` 中的 `https://cdn.tailwindcss.com`、内联 `tailwind.config` 与 `fonts.googleapis.com` / `fonts.gstatic.com` 预连接/预加载标签，改为引用本地编译产物 `%BASE_URL%styles/tailwind.css`（置于 `styles/app.css` 之后）及本地字体表预加载 `%BASE_URL%fonts/noto-sans-hk-tc/fonts.css`。
3. 将原 Google Fonts CSS2（`Noto Sans HK` 与 `Noto Sans TC`，字重 400/500/600/700）的 217 个唯一 variable `.woff2` 分片完整自托管于 `public/fonts/noto-sans-hk-tc/woff2/`，配合保留全部 `unicode-range` 与 `font-display: swap` 的 `public/fonts/noto-sans-hk-tc/fonts.css` 及 `OFL.txt`（SIL OFL 1.1），在 `public/styles/app.css` 顶部原位引入，并在 `public/_headers` 配置不可变长缓存（`woff2` 一年 immutable，`fonts.css` 24 小时 + SWR）。

---

## 二、黑盒对比发现与修复记录（严格兑现「体验一致」铁律）

- **发现一（层叠顺序，已修复）**：初版将 `styles/tailwind.css` 放在 `styles/app.css` 之前，Playwright 计算样式对比在 8 个页面揪出 22 处差异（`body` / `nav` `lineHeight` 由 `24px` 变为 `25.6px`，按钮 `fontSize` 由 `16px` 变为 `18px`）。将 `tailwind.css` 移至 `app.css` 之后与原运行时 DOM 层叠顺序对齐，计算样式差异归零。
- **发现二（字形回退，已修复）**：复核时发现直接移除 Google Fonts 会导致页面回退到系统字体（iPhone 苹方、Android/Windows 系统字体），虽不体现在计算样式 `font-family` 字符串上，但实际渲染字形会改变。遂改为同源分片自托管全部 217 个 Noto Sans HK/TC variable `.woff2` 分片，兼顾零外链与字形完全一致。
- **最终像素级复测结果**（`390×844` 手机视口与 `1280×900` 桌面视口，覆盖欢迎页、5 主 Tab、记录血糖弹窗与账户同步子页共 8 屏，默认老友大字 `.large-font` 模式，等待 `document.fonts.ready`）：
  - **像素差异（`pixelmatch` threshold=0.1）**：全部 **16/16 屏为 0 像素（0.0000%）**；
  - **严格逐比特差异（threshold=0.0）**：15/16 屏为 0 像素，仅 `390×844` 问 AI 页有 8 个子像素抗锯齿差异（`0.0024%`）；
  - **计算样式差异数**：`0`；
  - **外部 CDN 请求数**：生产 `33` 个外部请求 → staging `0` 个（`cdn.tailwindcss.com`、`fonts.googleapis.com`、`fonts.gstatic.com` 全部清零）；
  - **按需分片加载**：完整 8 屏流程中生产与 staging 均按需请求 29 个 `.woff2` 分片，并非一次性下载全量字库；
  - **断网模式（Offline）**：拦截全部外部域名下，`document.fonts` 确认 `Noto Sans HK` / `Noto Sans TC`（400/500/600/700）全部 `loaded`，零失败请求；
  - **门禁结果**：`npm run lint` 通过，`npm run verify -- --no-browser` 全绿（`diffs: []`，`source hygiene ok (212 files)`）；
  - **验收产物（仓库外）**：`/workspace/tangyou_artifacts/web_to_app_u1/`（初版样式对比）与 `/workspace/tangyou_artifacts/web_to_app_u1_fonts/`（字体自托管像素对比 `diff-report.json` 及 `before/`、`after/`、`diff/`、`offline/` 截图）。

---

## 三、目录

- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)
