# 阶段 02：U2 平台边界与存储抽象

- **开始日期**：2026-12-25
- **状态**：已完成合并 `main`、生产发布与线上黑盒验证（验收通过，未回滚）
- **工作分支**：`upgrade/u2-platform-and-storage`（切自 `main` @ `77fdca0`）
- **生产部署版本**：`3efa47c2-3718-4442-add2-262052535904`（回滚版本：`18ebd084-3f8f-400f-8f2e-d073bdbd6585`）
- **Staging 部署版本**：`d472ab7b-d078-49d5-969d-5dbf702ccdf3`（上一版本：`2b109420-b887-42cd-bb2f-5e3caca4caef`）

---

## 一、本阶段目标与改动摘要

依据调研定稿方案 v5 的 **U2 批次**，在不改变任何网页用户可见体验与 `dia_*` 存储结构的前提下，建立三端共享的 `platform/` 边界与存储驱动注入点：
1. 新增 `platform/` 5+1 模块（`runtime.ts`、`auth.ts`、`io.ts`、`navigation.ts`、`speech.ts`、`index.ts`），Web 默认实现原样透传浏览器能力。
2. `domain/storage.ts` 保留全部既有同步导出，新增 `StorageDriver`、`registerStorageDriver`、`hydrateStorage`、`flushStorage`，Web 默认直通 `localStorage`。
3. `index.tsx` 在 `applyDataEpoch()` 与 React 挂载前 `await bootstrapPlatform()`。
4. 全仓 4 处 `window.location.reload()`（`LocalBackupCard.tsx`、`syncEngine.ts`、`MeView.tsx`、`AccountSyncPage.tsx`）统一收口为 `safeReload()`，并在 `scripts/verify/check-source.mjs` 增补 `no-raw-reload` 静态防回退守卫。

---

## 二、验收结果

- **门禁**：`npm run lint` 与 `npm run verify -- --no-browser` 全绿（含 `no-raw-reload`）。
- **像素对比（生产 vs staging，16 屏）**：`390×844` 与 `1280×900` 共 8 屏 × 2 视口全部 **0 像素差异（0.0000%）**，0 外部请求，0 失败请求，0 JS 报错。
- **核心路径黑盒实测**：匿名记血糖刷新持久化（`dia_*` 键名与结构零变化）、本机 JSON 备份还原 `safeReload(250)`、本机重置 `safeReload()` 均通过。
- **验收产物（仓库外）**：`/workspace/tangyou_artifacts/web_to_app_u2/`。

---

## 三、目录

- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)
