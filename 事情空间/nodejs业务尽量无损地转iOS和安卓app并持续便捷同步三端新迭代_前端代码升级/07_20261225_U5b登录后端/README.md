# 阶段 07：U5b 登录后端（Google iOS Client ID、Apple 登录、删号撤销）

- **开始日期**：2026-12-25
- **状态**：后端实现完成，已部署 staging 验收；**未合并 `main`、未部署线上**。真实 Apple / iOS Google 登录需等凭据到位后再验证。
- **工作分支**：`upgrade/u5b-auth-backend`，切自旧 `main` @ `d4a6678`，隐私页上线后已 rebase 到最新 `main` @ `8fa08bd`。
- **实现提交**：`b6c1456`
- **Staging 部署版本**：`36347304-8413-4188-959d-76376ed1da11`

---

## 一、范围

按方案 v5 的 U5b 定义，只做不依赖外部凭据、且网页端体验不变的后端部分。隐私页 v1.3 与支持页已在阶段 06 单独上线，不在本分支重复处理。不升级 Better Auth（保持 1.7.32），不做 D1 migration。

## 二、改动

1. `cloudflare/env.ts`：新增可选字段 `GOOGLE_IOS_CLIENT_ID`、`APPLE_TEAM_ID`、`APPLE_KEY_ID`、`APPLE_PRIVATE_KEY`、`APPLE_CLIENT_ID`。
2. `cloudflare/auth/index.ts`：
   - Google `clientId`：配置了 `GOOGLE_IOS_CLIENT_ID` 时为 `[网页 Client ID, iOS Client ID]`；未配置时仍是原来的网页 Client ID 字符串。
   - 注册 Apple provider：`clientId` 与 `appBundleIdentifier` 均为 `hk.billincon.tangyou`，不配置 client secret。原生 idToken 登录只校验 Apple 公钥签名、issuer 与 audience（Bundle ID），不需要 client secret。
   - Apple `mapProfileToUser` 要求 `email_verified` 为 true 或 `"true"`，否则拒绝。
   - `trustedProviders` 保持 `[]`。
   - `POST /api/auth/sign-in/social` 若为 Apple 且带顶层 `authorizationCode`，登录成功后用该 code 向 Apple 换取 refresh_token，写入该用户 apple 账户行的既有 `refresh_token` 列。只有 Apple 服务端配置齐全时才读取该字段。
3. 新增 `cloudflare/auth/apple.ts`：用 `.p8` 签发 ES256 client secret；调用 `https://appleid.apple.com/auth/token` 换取 refresh_token；调用 `https://appleid.apple.com/auth/revoke` 撤销。配置缺失或请求失败只返回空，不抛出。
4. `cloudflare/sync/account.ts`：删号前，若该用户存在 apple 账户行且 `refresh_token` 非空，则向 Apple 撤销；失败不阻止删号。没有 Apple 账户的用户不会发出任何外部请求。

## 三、trustedProviders 的评估

Better Auth 1.7.32 的隐式关联条件是：对方 provider 受信任，或对方返回的邮箱已验证；同时本地用户的邮箱必须已验证。现有用户经 Google（`mapProfileToUser` 强制 `email_verified === true`）或邮箱验证码创建，本地邮箱均为已验证。

把 `trustedProviders` 设为 `["google", "apple"]` 不会让现有 Google 或验证码登录失败，但它会允许「对方邮箱未验证」的 Apple 身份按相同邮箱关联到已有账户。Apple 的 `email_verified` 可能是字符串，若判断不一致，存在把 Apple 身份关联到他人账户的风险。因此保持 `trustedProviders: []`，关联仍要求对方邮箱已验证；Apple 侧再由 `mapProfileToUser` 强制已验证。已验证邮箱的 Apple 登录仍可关联到同邮箱的既有账户。

## 四、验收（staging）

- `npm run lint`、`npm run verify -- --no-browser`、build 通过。
- `/api/auth/get-session`：staging 与线上均为 200 `null`。
- `/api/auth/ok`、`POST /api/auth/sign-out`、错误邮箱的验证码发送、错误验证码登录、未登录删号：staging 与线上状态码和响应一致。
- Google 网页授权跳转：client_id、scope、redirect 路径一致，仅环境域名与每次随机的 state / PKCE 不同。
- 伪造 Google idToken：两边均为 401 `INVALID_TOKEN`。
- 伪造 Apple idToken：staging 401 `INVALID_TOKEN`（线上尚未启用 Apple，为 404 `PROVIDER_NOT_FOUND`）。
- 不带 idToken 的 Apple 网页跳转登录：staging 返回 500。网页端没有 Apple 登录入口，现有 Google / 验证码登录不受影响；Worker 在 Apple 配置缺失时正常启动。
- 页面：线上与 staging 8 屏 × 2 视口全部 0 像素差异；网页端没有 Apple 按钮。
- 截图与脚本（仓库外）：`/workspace/tangyou_artifacts/u5b_auth_backend/`。

## 五、待凭据

- `GOOGLE_IOS_CLIENT_ID`：iOS Google idToken 的 audience 是否被接受。
- `APPLE_KEY_ID`、`APPLE_PRIVATE_KEY`（`.p8`）、`APPLE_TEAM_ID`：authorizationCode 换取 refresh_token、删号时撤销。
- 真实 Apple 登录还需要 iOS 原生端发出带 idToken 与 authorizationCode 的请求。

## 六、目录

- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)
