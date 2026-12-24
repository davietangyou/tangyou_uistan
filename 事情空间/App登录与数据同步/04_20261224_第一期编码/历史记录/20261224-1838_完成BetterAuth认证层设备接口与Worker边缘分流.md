# 完成 Better Auth 认证层、设备接口与 Worker 边缘分流

- **时间**：2026-12-24 18:38（北京时间）
- **分支**：`feat/login-sync-phase1`

## 本次完成

1. **运行时类型与环境声明**：
   - 扩充 `cloudflare/cloudflare-node.d.ts`，补齐供 `drizzle-orm/d1` 使用的最小 `D1Database` / `D1PreparedStatement` / `D1Result` 声明，继续保持零 `@cloudflare/workers-types` 额外依赖。
   - 新增 `cloudflare/env.ts`，统一声明 `WorkerEnv`（既有生产绑定与第一期新增的 `DB`、`EMAIL`、`SYNC_ENABLED`、`BETTER_AUTH_URL`、`BETTER_AUTH_SECRET`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`EMAIL_FROM` 等）。
2. **Better Auth 身份认证与发信适配层（`cloudflare/auth/`）**：
   - `cloudflare/auth/emailSender.ts`：定义薄抽象 `EmailSender` 与 `CloudflareEmailSender`，直接调用 `env.EMAIL.send({ to, from, subject, text, html })`（默认发件人 `noreply@mail.alphathought.org`）；识别 `E_DAILY_LIMIT_EXCEEDED` 与投递异常，只记录不含收件人、验证码明文或原始正文的脱敏结构化日志，并向前端返回可读错误。
   - `cloudflare/auth/otpRateLimit.ts`：基于 `email_otp_rate_limits` 表实现按规范化邮箱 SHA-256 摘要的 1 分钟 1 次 / 1 小时 5 次 D1 限流。
   - `cloudflare/auth/index.ts`：按请求注入 `env` 的 `createAuth(env)` 工厂，接入 Drizzle + D1 adapter（表名与字段严格对齐 `cloudflare/db/schema.ts`）、Google OAuth（`trustedProviders` 留空，`mapProfileToUser` 与 `databaseHooks.user.create.before` 双层强校验 `email_verified === true`）、6 位邮箱 OTP（10 分钟有效、最多 5 次尝试、`storeOTP: "hashed"`、重发轮换）、D1 限流（`storage: "database"` + `cf-connecting-ip`）、30 天滑动会话（`expiresIn: 30d`、`updateAge: 24h`）及 Bearer 插件预留。
3. **设备管理与账户前置接口（`cloudflare/sync/`）**：
   - `cloudflare/sync/security.ts`：统一实现 `SYNC_ENABLED` 开关门控（关闭返回 `503 SYNC_DISABLED`）、写请求 `Origin` 与 `BETTER_AUTH_URL` 精确匹配 + `Sec-Fetch-Site: same-origin` 校验、Better Auth 会话鉴权（强制从服务端会话取 `userId`）、`X-Device-Id` 格式校验与 `Cache-Control: no-store`。
   - `cloudflare/sync/devices.ts`：实现 `POST /api/devices/register`（原子 upsert 活跃设备并绑定 `session.device_id`）、`GET /api/devices`（仅返回状态为 `active` 且关联未过期会话的设备并标记 `is_current`）、`PATCH /api/devices/:deviceId`（修改自定义备注名 `device_alias`）与 `DELETE /api/devices/:deviceId`（禁止移除当前设备，D1 原子批次置 `revoked` + 删除该设备全部会话 + 写入 `audit_events`，不动任何健康数据）。
   - `cloudflare/sync/account.ts`：落地 `POST /api/account/consent`（记录隐私同意版本号并留痕 `audit_events`），对其余尚未到期的 `/api/account/*` 路由拦截返回 `501`，避免落入 `GeminiEgress`。
4. **Worker 边缘前置分流（`cloudflare/worker.ts`）**：
   - 在 `forwardToGeminiEgress` 之前截获 `/api/auth/*`、`/api/devices/*`、`/api/account/*` 与 `/api/sync/*`，统一受 `SYNC_ENABLED` 开关控制；既有 `/api/health`、`/api/gemini/*`、`/chtatain-datacent/*`（含 `fixed-pwd` 头透传）与静态资源保持原貌。
5. **同步更新阶段 03 测试策略表述**：
   - 更新 `03_20261224_实现方案规划/实现方案/08_实施分期测试与回滚策略.md`，与 Davie 约定对齐：仓库内不新增测试代码，白盒通过逐行通读代码把关，端到端验证通过测试环境黑盒执行。

## 白盒通读发现并修复的问题与微调说明

1. **按邮箱限流前置到 `hooks.before`**：通读 `better-auth@1.7.32` 的 `sendVerificationOTP` 路由源码时发现，插件会先执行 `resolveOTP` 轮换并覆盖 D1 中的旧验证码，再调用 `options.sendVerificationOTP`。若仅在 `sendVerificationOTP` 内做按邮箱限流，超频请求会提前把用户已收到的有效旧验证码作废。因此将按邮箱 D1 限流前置到 `hooks.before`（针对 `/email-otp/send-verification-otp`），在轮换之前拦截超频请求，既保留原有规范化邮箱逻辑，又避免误作废有效码。
2. **`PATCH /api/devices/:deviceId` 显式要求 `device_alias` 字段**：初版对省略 `device_alias` 的空请求体 `{}` 会误判为清空备注，通读时改为要求请求体显式携带 `device_alias`（传 `null` 或空串才清空）。
3. **非 `strictNullChecks` 下的联合类型收窄**：仓库 `tsconfig.json` 未开启 `strictNullChecks`，`{ ok: boolean }` 判别联合无法自动收窄，已调整为 `{ ctx?, response? }` 形式，保证 `tsc --noEmit` 零错误。
4. **方案微调说明**：`emailOTP` 插件默认自带每分钟 3 次的内置限流，容易误伤同家庭 Wi-Fi 下的多台设备；已按阶段 03 `02` 方案显式将其覆盖为「同 IP 每小时 20 次」，与按邮箱的 1 分钟 1 次 / 1 小时 5 次形成互补。

## 核验结果

- `npm run lint`（`tsc --noEmit`）：通过，零错误。
- `npm run verify -- --no-browser`：`lint`、`vite build`、`source hygiene`、`contracts`、`domain`、`logic` 全部通过。
- 仓库内未新增任何测试文件、测试依赖或 `test` 脚本。

## 下一步

进入里程碑 M4：在 `wrangler.jsonc` 新增独立 `env.staging`（`tangyou-app-staging`，无 `routes`，不改动顶层生产配置），注入测试环境密钥，部署到 `workers.dev` 并通过 `/tmp` 脚本执行端到端黑盒验证。
