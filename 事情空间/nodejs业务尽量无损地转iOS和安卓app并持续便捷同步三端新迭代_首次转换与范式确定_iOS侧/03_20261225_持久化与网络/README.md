# 阶段 03 · 持久化与网络（2026-12-25）

> 状态：已收口
> 时间：2026-12-25 22:05–23:10（北京时间）
> 分支：`research/ios-first-conversion`
> 本阶段提交：`2ec49f6`（壳侧只读探测）、`a89278c`（网络修复）、收口提交（去掉探测、iOS 登录方式补回 otp、本文档）
> 云 Mac：修复前 `bc-247b8be0-3586-45cf-a1da-53c2ff51e764`；修复后复验 `bc-3c19bbb0-3d69-4d4f-8b7e-a3b6446fd6c9`
> 范围：仅 iOS。未展开安卓。未部署。未合 main。未改生产 CORS / DNS / Route / Worker。

## 一、这一阶段在整条路上的位置

阶段 01 把「串行节奏」写清楚了：壳能打开之后，下一步是核实持久化与网络，而不是先做登录。阶段 02 已经让模拟器冷启动看到欢迎页，并确认匿名血糖杀进程后仍在；但过程截图没回传，也没有从原生壳核实过正式域名请求、请求头和 CORS/ATS。

本阶段只做这件事：在 iOS 模拟器里证明「capacitor://localhost → https://tangyou-app.alphathought.org」这条路是通的，并把匿名血糖的过程截图补回 artifacts。不展开安卓，不改生产配置，不做登录同步假装已通。

## 二、验收口径与结果（对齐阶段 01 步 2）

| 项 | 期望 | 结果 |
|---|---|---|
| 杀进程再开，血糖还在 | 匿名记录仍在 | **通过**。修复前、修复后两次都记 6.5 mmol/L，杀进程再开仍在。修复后的过程截图已回传并逐张看过 |
| 同步接口在登录后能通 | 需原生登录 | **未验**。本阶段只用匿名只读 `get-session` 证明网络可达 |
| 原生请求头 | `X-Client-Platform` / `X-App-Version` | 探测文件记录客户端设置的头为 `ios-app` / `ios-dev`。线上日志看不到实际发出的请求头，**线上实际收到的头未直接观测** |
| CORS / ATS | 无失败 | 修复前：ATS、DNS 不是问题，失败在 CORS 凭证（`credentials: include`，生产不返回 `Access-Control-Allow-Credentials`）。修复后：请求改走原生 HTTP，不再出现该 CORS 错误，只读 `get-session` 成功 |

## 三、网络修复前后

| | 修复前（`97875c6` + `2ec49f6`） | 修复后（`a89278c` + 补回 otp） |
|---|---|---|
| 探测 `ok` / `networkError` | `false` / `true` | `true` / `false` |
| 匿名账号页 | 显示「無法連線至雲端同步服務，請檢查網絡；本機資料仍可正常離線使用。」 | 不再显示；出现「使用 Google 賬戶登入」「或使用郵箱驗證碼登入」和電郵地址输入框 |
| WebKit 日志 | `Credentials flag is true, but Access-Control-Allow-Credentials is not "true"` | 未再出现；请求由 App 进程经 NSURLSession 发出 |

修复方式（不改生产）：`capacitor.config.ts` 启用 `CapacitorHttp`；注册 iOS auth 适配器，`credentials: 'omit'`；`authApi` / `syncApi` 的合并顺序改为适配器的 credentials 优先（调用处原本写死 `credentials: 'include'`，不改顺序则 omit 不生效）。

## 四、目录

- [研究笔记.md](./研究笔记.md)：核实过程、网页影响审查与诚实留下的缺口
- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)

截图与探测 JSON 在仓库外：`/workspace/tangyou_artifacts/ios_stage03/`。

## 五、与前后阶段的衔接

- **承接**：阶段 02 的 Capacitor 9.2.1 最小壳、storage/runtime 适配器、模拟器欢迎页。
- **交给下一阶段**：原生登录（Google iOS Client ID、Apple 私钥入 Worker）之后，再验「登录后同步能通」。原生登录后会话靠 Bearer 还是 Cookie，要和本阶段的 `credentials: omit` 一起设计。
