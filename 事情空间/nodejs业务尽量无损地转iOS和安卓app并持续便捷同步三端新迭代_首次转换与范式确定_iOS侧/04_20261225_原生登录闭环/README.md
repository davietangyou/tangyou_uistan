# 阶段 04：原生登录闭环

> 状态：客户端与模拟器 UI 已收口；真实登录未在生产跑通。  
> 时间：2026-12-25（北京时间）  
> 分支：`research/ios-first-conversion`  
> 范围：仅 iOS。不改生产 Worker / DNS / Route / CORS / D1，不推送远端。

## 一、这一步在北极星里的位置

记录属于长辈自己。登录只是路：换手机、交到子女手里时，还能取回自己的血糖与覆诊准备，同时不落到不该看的人手里。

阶段 03 已经让匿名壳能连上正式域名、杀进程后本机记录还在。本阶段要补的是：在 iOS 上用原生 Google / Apple / 邮箱验证码把会话建起来，并把会话令牌放进 Keychain——网页侧的 OTP + Google 跳转保持原样。

## 二、设计要点（和阶段 03 的衔接）

- 阶段 03 原生请求 `credentials: 'omit'`（生产 CORS 不返回 Allow-Credentials）。
- 因此 iOS 登录后的会话**靠 Bearer**，不靠 Cookie。
- Bearer 只进 iOS Keychain（`afterFirstUnlockThisDeviceOnly`，不同步 iCloud），**不进** `localStorage`。
- 网页适配器仍是 Cookie + `credentials: 'include'`；默认网页构建不加载 `nativeBootstrap`。
- D-01：iOS = OTP + 原生 Google + Apple；网页 = OTP + Google 跳转（无 Apple）；安卓不加 Apple（本事情不展开安卓）。

## 三、本阶段做了什么

### 客户端

| 项 | 做法 |
|---|---|
| 插件 | `@capgo/capacitor-social-login@9.0.3`、`@aparajita/capacitor-secure-storage@9.0.0`（均 peer Capacitor ^9，与已钉 9.2.1 兼容） |
| SocialLogin 体积 | `capacitor.config.ts` 只启用 google + apple，关闭 facebook / twitter |
| `platform/nativeBootstrap.ts` | 实现 Bearer 读写 Keychain；`captureAuthResponse` 读 `set-auth-token`；`acquireNativeSocialCredential` 调原生 SDK |
| `services/authApi.ts` | 新增 `signInWithNativeSocialCredential`：POST 已有 `/api/auth/sign-in/social`（idToken；Apple 可附带顶层 authorizationCode） |
| `AccountSyncPage.tsx` | iOS：`isNative()` 时 Google 走原生取证；按 `supportedMethods` 显示「使用 Apple 登入」；取消原生面板不当错误打断 |
| 网页路径 | `isNative()` 为假时 Google 仍 `startGoogleSignIn` + 跳转；网页 `supportedMethods` 无 apple，运行时不显示 Apple 按钮 |
| Sign in with Apple | 新增 `ios/App/App/App.entitlements`，并写入 Xcode `CODE_SIGN_ENTITLEMENTS` |

### 本地核对

- `npx tsc --noEmit` 通过
- `node scripts/verify/check-source.mjs` 通过
- 默认 `vite build`：无 `registerNativeShell` / 无社交登录与 Keychain 插件包名
- `VITE_SYNC_ENABLED=true` 的网页构建：仍含 Google 跳转 `auth_callback=1`；Apple 按钮字符串虽在 JS 里，但运行时 `supportsApple` 为假，界面不应出现 Apple（需模拟器/浏览器点开账号页再确认）

## 四、尚未真正跑通的登录

| 方式 | 状态 | 原因 |
|---|---|---|
| 邮箱 OTP | 客户端路径已通（`captureAuthResponse` 会收 Bearer）；**未向生产发验证码** | 任务禁止创建线上用户、禁止发 OTP 邮件 |
| Google 原生 | 按钮与取证入口已接；**未完成真实登录** | 尚未建立 Google iOS OAuth Client ID（`GOOGLE_IOS_CLIENT_ID` / `VITE_GOOGLE_IOS_CLIENT_ID`） |
| Apple 原生 | 按钮与取证入口已接；**未完成真实登录** | 禁止用真实账号登录生产；另：Apple `.p8` 尚未写入 Worker（idToken 校验本身不依赖 `.p8`，但 authorizationCode 换 refresh、删号撤销需要） |

## 四点五、模拟器（云 Mac）亲自核对

云 Mac `bc-a9cac8ab`（iPhone 27.2 模拟器，`CODE_SIGNING_ALLOWED=NO`）。截图在仓库外：`/workspace/tangyou_artifacts/ios_stage04/shots/`。以下为取回后亲自看到的画面，不是只听报告。

| 截图 | 亲眼所见 |
|---|---|
| `01-welcome.jpg` | 歡迎使用 / 糖友導航 / 開始使用 |
| `02-home.jpg` | 最新血糖 6.5 mmol/L · 今天 07:16 · 起床空腹 · 正常（杀进程再开后仍在，见云 Mac 报告与同屏） |
| `03-account-anonymous.jpg` | 使用 Google 賬戶登入、使用 Apple 登入、郵箱驗證碼（電郵地址 + 發送 6 位驗證碼）；**没有**「無法連線至雲端同步服務」 |
| `04-after-apple-cancel.jpg` | 点 Apple → 私隱同意后出现 `ASAuthorizationError error 1000`；**系统 Apple 面板没有出现**，因此「取消面板」未能演习；页面仍显示三种登录入口、未崩溃 |
| `05-after-google-tap.jpg` | 「Google 原生登入尚未完成設定，請暫時使用郵箱驗證碼。」；**没有** WebView 内 Google 网页跳转；三种入口仍在 |

云 Mac 报告原文：`/workspace/tangyou_artifacts/ios_stage04/report.txt`。

## 五、需要 Davie 处理的事

1. 在 Google Cloud 项目 `tangyou-app` 为 Bundle ID `hk.billincon.tangyou` 建立 **iOS OAuth Client ID**，把公开的 Client ID 配进：
   - 构建环境 `VITE_GOOGLE_IOS_CLIENT_ID`（可选再配 `VITE_GOOGLE_WEB_CLIENT_ID` 作 iOSServerClientId）
   - Worker 密钥/变量 `GOOGLE_IOS_CLIENT_ID`（idToken audience）
2. 将已保管的 Apple Key ID `K9SRP7SP4B` 与 `.p8`、Team ID `8L4FANPDS4` 写入 Worker（`wrangler secret`），**不入仓、不进聊天正文**。本阶段未代写生产密钥。
3. 真机（或带签名的模拟器构建）联调：本轮 `CODE_SIGNING_ALLOWED=NO` 下 Apple 系统面板未出现（error 1000），需在 entitlements 真正打进包之后再验取消面板与 idToken。
4. 真机联调授权后再验：三种登录都能建会话、退出后本机记录仍在、同步能通。

## 六、目录

- [研究笔记.md](./研究笔记.md)
- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)

截图与云 Mac 产物在仓库外：`/workspace/tangyou_artifacts/ios_stage04/`。

## 七、与前后阶段

- **承接**：阶段 03 的 `credentials: omit` + CapacitorHttp；阶段 01 步 3 验收口径。
- **交给下一步**：IO / 语音 / 返回键；以及凭据齐备后的真机登录与同步复验。
