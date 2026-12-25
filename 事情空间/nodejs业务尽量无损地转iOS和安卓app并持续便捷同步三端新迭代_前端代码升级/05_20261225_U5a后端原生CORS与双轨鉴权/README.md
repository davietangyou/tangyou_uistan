# 阶段 05：U5a 后端原生 CORS 与 Cookie/Bearer 双轨鉴权

- **开始日期**：2026-12-25
- **状态**：已完成代码实现、staging 验收、合并 `main` 与生产发布验证
- **工作分支**：`upgrade/u5a-worker-cors-bearer`
- **生产部署版本**：`4c3c06e5-ab92-4744-817c-e5c5ca090dad`（回滚版本：`ef753470-0133-4427-a49e-c66f0553ad5d`）
- **Staging 部署版本**：`cac6d323-e3c6-4b3d-a6c0-21fbc2200951`

---

## 一、改动摘要

依据方案 v5 批次 **U5a**（零 D1 迁移、零新 Secret、Web 端零体验变化）：
1. `cloudflare/sync/security.ts`：定义白名单 `NATIVE_APP_ORIGINS`（`capacitor://localhost`、`https://localhost`）与 `hasBearerAuthorization`，将 `validateWriteOrigin` 升级为 Cookie/Bearer 双轨校验（Web Cookie 轨道保持严格同源 + `Sec-Fetch-Site` 防 CSRF；原生 Bearer 轨道仅放行白名单原生 Origin 或无 Origin，实际 Token 仍由 `requireSession` 严格校验；伪造跨站 Origin 无论 Cookie 或 Bearer 一律返 403）。
2. `cloudflare/auth/index.ts`：Better Auth 既有 `bearer()` 插件保持开启，`trustedOrigins` 增补 `NATIVE_APP_ORIGINS`。
3. `cloudflare/worker.ts`：最外层 `fetch` 入口为 `/api`、`/api/*`（含 Gemini）与 `/chtatain-datacent/*` 增加仅面向白名单原生 Origin 的 `OPTIONS` 预检（204）与 CORS 响应头包装（放行头含 `Authorization, Content-Type, X-Device-Id, X-Client-Platform, X-App-Version, fixed-pwd, check-same-md5`；暴露 `set-auth-token, Retry-After`）；普通 Web 同源请求不附加任何多余 CORS 头。

---

## 二、目录

- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)
