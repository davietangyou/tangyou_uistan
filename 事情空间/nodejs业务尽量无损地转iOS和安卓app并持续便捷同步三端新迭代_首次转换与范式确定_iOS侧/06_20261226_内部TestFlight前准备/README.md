# 阶段 06：内部 TestFlight 前准备

> 状态：上传前能自主完成的准备已做完并记录。没有上传，没有登录 Apple 账号，没有改 Apple 后台。发布签名、App Store Connect 记录、真机黑盒仍待后续。  
> 时间：2026-12-26（北京时间）  
> 分支：`research/ios-first-conversion`（本地，未推送）  
> 范围：仅 iOS。不改生产 Worker / DNS / Route / CORS / D1。

## 一、这一步在北极星里的位置

内部 TestFlight 是让 Davie 或家人把 App 装到自己 iPhone 上的通道。装上之后，12 项真机黑盒才能回答那个问题：记下的血糖和覆诊准备，在真实手机上是否还在、是否只在本人手里。本阶段不急着上传，先把上传前能看清的缺口看清，把能自主验证的验证掉。

## 二、发布构建盘点

| 项 | 现状（亲眼或读文件确认） | 判断 |
|---|---|---|
| Bundle ID | 工程与构建产物均为 `hk.billincon.tangyou` | 符合已定决定 |
| 显示名 | `糖友導航` | 可用 |
| 版本号 | `MARKETING_VERSION = 1.0`，`CURRENT_PROJECT_VERSION = 1`；产物里是 1.0 (1)。「關於」页显示的 `APP_VERSION` 是 `2026.11.30`，与壳版本是两套编号 | 首次上传可用 1.0 (1)。两套编号是否统一，留给以后同步范式时考虑，本阶段不改 |
| 最低系统 | iOS 16.0 | 可用 |
| 设备范围 | `TARGETED_DEVICE_FAMILY = "1,2"`，即 iPhone + iPad | 上架时若支持 iPad，需要 iPad 截图与布局检查。内部 TestFlight 不挡。是否只发 iPhone，是一个可以之后再定的取舍 |
| 权限说明 | 麦克风、语音识别已有繁体说明。**相机说明原先缺失**，本阶段补上（见第三节）。相册说明缺失，但模拟器上系统照片选择器正常打开，没有崩 | 相机一项真机未验证 |
| 图标 | 1024×1024，无透明通道；画面是 Capacitor 默认的蓝色标志。模拟器主屏亲眼看到的也是这个蓝色标志 | **缺品牌图标**。网页已有「糖」字深绿底图标（`public/icons/icon-512.png`）。候选放大图放在仓库外 `/workspace/tangyou_artifacts/ios_stage06/icon_candidate/`，未写入工程，等确认 |
| 启动图 | 2732×2732，白底中央一个小号蓝色 Capacitor 标志。启动瞬间的画面没有被截到 | 与图标同样是默认素材，建议与图标一起换成品牌样式 |
| 出口合规 | `Info.plist` 没有 `ITSAppUsesNonExemptEncryption` | 上传后 App Store Connect 会询问。App 只用系统 HTTPS，通常可声明为豁免（false）。这是一项合规声明，留给 Davie 确认后再写入 |
| 隐私清单 | 产物里只有第三方 SDK 自带的 `PrivacyInfo.xcprivacy`（Capacitor、GoogleSignIn、AppAuth、GTM 等），App 根目录没有自己的清单 | 是否需要 App 自有清单，要看上传后 Apple 是否提示；本阶段无法验证 |
| 开发语言 | `CFBundleDevelopmentRegion = en`；系统弹窗（照片选择器、分享面板）在模拟器上显示英文 | 不影响功能。若希望系统弹窗跟随繁体，可之后调整，本阶段不改 |
| 签名 | 云 Mac 上 `security find-identity` 为 0 个有效签名身份 | 发布签名（Distribution 证书与描述文件）需要 Apple 账号，云 Mac 现在做不了 |
| Sign in with Apple | `App.entitlements` 含 `com.apple.developer.applesignin = Default` | 已具备；真机登录仍依赖阶段 04 留下的凭据 |

## 三、本阶段的代码改动

只改了一处，且只在 iOS 工程里：

- `ios/App/App/Info.plist` 新增 `NSCameraUsageDescription`：「需要使用相機，以便拍攝藥物或食物照片。」

原因：药物「拍照 / 上傳藥物照片」的输入框带 `capture="environment"`，問 AI 也有拍照入口。真机上若系统给出「拍照」，缺少这项说明时 App 会直接退出。模拟器这次没有给出「拍照」选项，所以这个崩溃风险没有在模拟器上复现，补说明是预防性的。网页不受影响。

本地检查：plist 可解析；`npx tsc --noEmit` 通过；`node scripts/verify/check-source.mjs` 通过。补上说明后的包没有再送到云 Mac 构建。

## 四、VITE_SYNC_ENABLED（已知待决项，未改）

- `build:capacitor` 脚本本身不设 `VITE_SYNC_ENABLED`。不设时，前端同步开关为关闭：「我的資料」里没有「備份紀錄與賬戶」，欢迎页没有「已有備份？取回紀錄」。
- 线上网页的生产构建一直用 `VITE_SYNC_ENABLED=true`（见登录同步各阶段上线记录）。
- 本地构建产物核对：iOS 壳构建不设开关时，产物里没有「賬戶與同步」页面字符串；设为 true 时有。网页默认构建与网页开关构建都没有 `registerNativeShell`。
- 这次云 Mac 的 Release 模拟器构建用了 `VITE_SYNC_ENABLED=true`，截图里欢迎页出现「已有備份？取回紀錄」。

**建议（未拍板）**：iOS 发布构建显式加上 `VITE_SYNC_ENABLED=true`，与线上网页一致。否则 12 项黑盒里的登录、同步、照护链接（第 4～8 项）在 App 里没有入口。这个开关只在构建 iOS 壳的那一次生效，不改变网页构建与线上行为。是否写进 `build:capacitor` 脚本，等 Davie 决定；本阶段没有改脚本。

**后续（2026-12-26 00:52）**：已写进 `build:capacitor`，见[历史记录](./历史记录/20261226-0052_换成品牌图标与启动图并打开iOS壳同步入口.md)。图标与启动图也已换成品牌样式。

## 五、云 Mac 检查（`bc-293e5b88`）

源码：GitHub `97875c6` + 累计补丁（到本地 `979ab95`），补丁以 base64 附在任务说明里传递，sha256 与本地一致。这次没有安装 fclip，也没有创建 `~/.cos.yaml`；云 Mac 结束时报告 `COS_YAML_ABSENT`。截图压缩包的 base64 从云端对话记录的读取结果里还原，sha256 与云 Mac 记录一致。

| 检查 | 结果 |
|---|---|
| Release 模拟器构建（ad-hoc 签名） | 成功（退出码 0，产物存在） |
| 通用 iOS 设备的 Release archive（`CODE_SIGNING_ALLOWED=NO`） | 成功，arm64，`iphoneos27.2` SDK；archive 未签名，SigningIdentity 与 Team 为空 |
| 产物信息 | `hk.billincon.tangyou`，1.0 (1)，最低 iOS 16.0，含麦克风与语音识别说明 |

截图在仓库外 `/workspace/tangyou_artifacts/ios_stage06/shots/`，报告 `.../ios_stage06/report.txt`。以下是取回后亲眼看到的画面：

| 截图 | 亲眼所见 |
|---|---|
| `01-launch.jpg` | 欢迎页「歡迎使用 / 糖友導航 / 開始使用」，下方有「已有備份？取回紀錄」 |
| `02-home-icon.jpg` | 模拟器主屏上「糖友導航」的图标是 Capacitor 默认蓝色标志 |
| `03-med-photo.jpg` | 我的藥物 → 拍照入口，弹出「Photo Library」「Choose File」两项，没有「拍照」；App 没有退出 |
| `04-photo-library.jpg` | 系统照片选择器打开，提示「Private Access to Photos … 糖友導航 can only access the items you select.」 |
| `05-camera.jpg` | 与 03 相同的两项菜单 |
| `06-consult-photo.jpg` | 問 AI 的照片按钮同样弹出「Photo Library」「Choose File」，没有退出 |
| `07-voice-normal.jpg` | 正常构建，症狀紀錄「記錄這次不適」：「其他不適」里是「Test」，下方「已辨識，請確認後按「加入」。」 |
| `08-voice-fallback-recording.jpg` | 临时强制回退构建：按钮变成「停止」，下方「正在聆聽，請說出不適⋯⋯」 |
| `09-voice-fallback-after-stop.jpg` | 停止后：「語音辨識失敗，請直接打字。」输入框为空，页面可继续用 |

## 六、语音 Gemini 回退

- 正常构建里，语音很快得到「Test」。云 Mac 日志没有看到 `transcribe-audio` 请求，据此推断走的是 Web Speech；这是推断，不是页面内检测。
- 临时研究构建只在云 Mac 上把 iOS 适配器改成跳过 Web Speech，强制走 `GeminiFallbackRecognition`，没有提交，事后已还原。
- 亲眼看到：录音状态出现，停止后显示识别失败。云 Mac 报告日志里出现了到 `https://tangyou-app.alphathought.org/api/gemini/transcribe-audio` 的请求开始；日志我没有看到。
- 問 AI 与覆诊问题两处语音入口，云 Mac 报告也称开始录音后分别提示错误或未能辨识；这两处没有截图。
- 结论：回退路径能开始录音、能走到转写请求、失败时不崩且提示可以打字。**转写成功并填入文字，仍未验证。** 失败原因可能是模拟器麦克风只有模拟输入，也可能是接口返回错误；响应内容没有拿到，无法区分。真机用真人说话再验。

## 七、仍未验证

- 发布签名的 archive 与导出 ipa（云 Mac 没有签名身份，也按要求没有登录 Apple 账号）。
- App Store Connect 是否已有 `hk.billincon.tangyou` 的 App 记录（没有登录查看）。
- 真机相机是否给出「拍照」、补上的相机说明是否生效。
- 启动瞬间的启动图画面。
- 语音回退的转写成功。
- 12 项真机黑盒全部未做。
- 上传时 Apple 对隐私清单、出口合规的实际提示。

## 八、需要 Davie 或 Apple 账号负责人处理的事

现在没有必须立刻做的。到上传内部 TestFlight 之前，需要：

| 谁 | 什么 |
|---|---|
| Apple 账号负责人 | 在 App Store Connect 为 `hk.billincon.tangyou` 建 App 记录（若尚未建立） |
| Apple 账号负责人 / 有签名权限的一方 | 准备发布签名（Distribution 证书、App Store 描述文件），或授权在云 Mac 上用 App Store Connect API 密钥自动签名。密钥不入仓、不进聊天 |
| Davie | 确认图标与启动图是否换成网页现有的「糖」字图标样式 |
| Davie | 确认出口合规声明（通常为豁免） |
| Davie | 决定 iOS 发布构建是否打开 `VITE_SYNC_ENABLED`（建议打开） |
| Davie | 决定是否只支持 iPhone |
| 阶段 04 遗留 | Google iOS Client ID 未建；Apple `.p8` 未写入 Worker。这两项挡真机登录黑盒，不挡匿名功能的安装测试 |

## 九、目录

- [研究笔记.md](./研究笔记.md)
- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)

## 十、与前后阶段

- **承接**：阶段 01 步 5；阶段 05 留下的语音回退未验证。
- **交给下一步**：签名与 App 记录齐备后上传内部 TestFlight，再做 12 项真机黑盒。
