# 阶段 03：U3 网络统一出口与上传环境修复

- **开始日期**：2026-12-25
- **状态**：已完成代码实现、staging 验收、合并 `main` 与生产发布验证
- **工作分支**：`upgrade/u3-network-and-upload`
- **生产部署版本**：`9f0abc15-57cb-4fb7-b4bd-5a0ca1a4f1ec`（回滚版本：`3efa47c2-3718-4442-add2-262052535904`）
- **Staging 部署版本**：`49640036-a3c5-40b7-b8aa-b4c9c17cc682`

---

## 一、改动摘要

依据方案 v5 批次 **U3**：
1. 5 个 `services/*.ts`（`authApi.ts`、`syncApi.ts`、`careLinksApi.ts`、`geminiService.ts`、`dataService.ts`）统一接入 `platform/runtime`（`resolveApiUrl`、`getClientHeaders`、`getUploadApiBase`）与 `platform/auth`（`getRequestAuthInit`、`captureAuthResponse`、`clearAuthToken`）；`viewCareLinkPublic` 强制 `publicEndpoint: true`（`credentials: 'omit'` 且不附带认证头）。
2. Web 默认 `getClientHeaders()` 返回空对象 `{}`，确保 Web 侧既有 HTTP 请求头与黄金快照（`domain.normalized.json`）100% 字节一致；原生壳覆盖以附带 `X-Client-Platform` / `X-App-Version`。
3. 修复 `services/dataService.ts` 将 Capacitor 原生 WebView `localhost` 误判为 `http://localhost:8002` 的断点，同时保持 `fixed-pwd` 头原样不动。
4. `services/syncEngine.ts` 的 `detectPlatformLabel()` 接入 `getDeviceInfo()`（原生端识别 `ios-app` / `android-app`，Web 端 UA 检测零变化）。

---

## 二、目录

- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)
