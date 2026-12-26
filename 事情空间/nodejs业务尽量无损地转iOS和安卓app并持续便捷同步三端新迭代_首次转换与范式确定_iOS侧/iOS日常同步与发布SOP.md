# iOS 日常同步与发布 SOP

> 定稿时间：2026-12-27（北京时间）
> 依据：阶段 02～06 的实际转换与两次内部 TestFlight 上传（`1.0 (1)`、`1.0 (2)`），以及 2026-12-27 02:35 真机第一批匿名核心链路验收（6 项通过）。
> 当前进度与交接总览见本目录 [README.md](./README.md) 顶部。

这份手册回答一个问题：网页前端做了一次框架内的正常迭代之后，怎样用尽量少的动作把它同步到 iOS App，并送到内部 TestFlight。

## 一、适用前提与架构边界

整体结构是「一套前端业务代码 + `platform/` 薄适配层 + `ios/` 与 `capacitor.config.ts` 壳工程」，三端共用同一个仓库。网页 `main` 是业务真相，App 不分叉业务代码；平台差异收在 `platform/` 里，只在壳构建（`VITE_APP_SHELL=capacitor`）时生效，网页默认构建不包含它。

### 1. 属于「前端框架内正常迭代」的改动

只动下面这些目录里的页面、交互、样式和业务逻辑时，原生代码不需要改：

- `views/`、`components/`、`hooks/`
- `domain/`、`services/`、`utils/`
- `styles/`、`public/`（网页静态资源；App 图标和启动图除外，见下）
- `index.html`、`App.tsx`、`index.tsx` 中与网页共用的部分

这类改动走第二节的日常流程即可：网页验证通过 → 升构建号 → `cap:sync` → 打包上传。

### 2. 需要动 `ios/` 或 `capacitor.config.ts` 的改动

| 改动 | 涉及位置 | 说明 |
|---|---|---|
| 新增系统能力或权限（例如新的相机、相册、定位、通知用途） | `ios/App/App/Info.plist` 的 `NS…UsageDescription` | 缺少用途说明时，真机调用该能力会直接退出。目前已有相机、麦克风、语音识别三项说明 |
| 更换 App 图标或启动图 | `ios/App/App/Assets.xcassets/` | 启动图尺寸有上限，见第三节 |
| 新增、升级或移除 Capacitor 插件 | `package.json`、`ios/App/CapApp-SPM/Package.swift`，之后 `npx cap sync ios` | 插件升级后需要重新真机冒烟 |
| 安全区、原生底色、URL scheme、插件开关 | `capacitor.config.ts` | 改完要 `cap:sync`，生成的 `ios/App/App/capacitor.config.json` 不入仓 |
| 签名、Bundle ID、Team、设备范围、出口合规 | `project.pbxproj`、`Info.plist`、`App.entitlements` | 属于账号与发布层面的变更，改之前先与 Davie 对齐 |
| 原生登录凭据（Google iOS Client ID 等） | 构建时的环境变量、Xcode 工程 URL scheme | 见第五节，目前尚未配置 |

判断不清时，可以先看改动是否落在 `ios/`、`capacitor.config.ts`、`platform/`。落在这三处的，就不只是「前端框架内正常迭代」，打包后值得多做一轮真机冒烟。

## 二、日常同步标准流程

### 第 1 步：前端改完，先在网页端验证通过

```bash
npm run build
npx tsc --noEmit
node scripts/verify/check-source.mjs
```

三项都通过，并且在网页上亲眼确认这次改动的效果之后，再进入 iOS 同步。

顺带确认网页默认构建没有带进原生启动代码：

```bash
grep -rl registerNativeShell dist/ ; echo "grep 退出码 $?（1 表示没有匹配，符合预期）"
```

### 第 2 步：升 iOS 构建号

构建号在 `ios/App/App.xcodeproj/project.pbxproj` 里，Debug 与 Release 各有一处 `CURRENT_PROJECT_VERSION`，两处一起加 1。App Store Connect 不接受同一个版本下重复的构建号。

- `CURRENT_PROJECT_VERSION`：每次上传都递增（目前为 `3`，下一次为 `4`）。
- `MARKETING_VERSION`：对外版本号（目前为 `1.0`）。只在对外版本变化时修改；修改后构建号可以从 1 重新开始。

```bash
grep -n 'CURRENT_PROJECT_VERSION\|MARKETING_VERSION' ios/App/App.xcodeproj/project.pbxproj
```

「關於」页显示的 `APP_VERSION`（目前 `2026.11.30`）与壳版本是两套编号，互不影响。

### 第 3 步：构建壳产物并同步到 iOS 工程

```bash
npm run cap:sync
```

它底层执行的是：

```bash
VITE_APP_SHELL=capacitor VITE_SYNC_ENABLED=true vite build && npx cap sync ios
```

同步后可以核对生成的配置（该文件不入仓）：

```bash
grep -n 'contentInset\|backgroundColor' ios/App/App/capacitor.config.json
# 预期："contentInset": "never" 与 "backgroundColor": "#F7F9F5"
```

### 第 4 步：在 Mac 上打包 Release Archive、签名导出 IPA、上传 TestFlight

打包需要 macOS 与 Xcode，可以在本地 Mac 或云端 Mac 上完成。之前两次上传都在云端 Mac 上完成（macOS 26.6.2，Xcode 27.2）。

**签名材料：优先复用同一张长期发布证书**

- 受保护、不触碰：Billincon Rice Demo / Expo 在用的发布证书 `9667VWS6FF` 与描述文件 `97Y6753RBD`。任何情况下都不吊销、不修改它们。
- 当前糖友长期可复用的发布证书：`AVDT8U36AQ`（到期 2027-12-27 03:48 北京时间）。对应的 App Store 描述文件：`2Y7K3RX269`「Tangyou App Store Reusable」（`ACTIVE`，UUID `5de347e1-90d8-44b9-9838-00169236195b`）。
- 苹果账号最多同时保有 3 张 iOS Distribution 证书。目前是 2 张（`9667VWS6FF`、`AVDT8U36AQ`）。
- 这张证书的私钥已经导出成加密 `.p12`，以后换云端 Mac 时直接导入复用，不再因为新机器没有旧私钥就吊销重签。Davie 于 2026-12-27 确认采用这个做法。此前的临时糖友证书 `MRQHFFZ592` 已吊销，它对应的描述文件 `6MYVHWJ6B5` 已变为 `INVALID`；更早的无效糖友描述文件 `DT4T65D725`、`S3VMDZYK8R` 一并忽略，不删除。吊销旧证书不影响已经上传并处理完成的 TestFlight 构建。
- 签名用的 App Store Connect API 密钥是 `MTPDY7H8DD`。私钥 `.p8` 只临时放到构建机的 `~/.appstoreconnect/private_keys/AuthKey_MTPDY7H8DD.p8`（权限 600），不入仓、不进聊天。

**可复用材料的存放位置（只在本机私密目录，不入仓）**

目录 `/home/box/.secrets/apple/`（目录权限 700，文件权限 600）：

| 文件 | 用途 |
|---|---|
| `tangyou-ios-dist.p12` | 加密的发布证书与私钥，导入构建机钥匙串 |
| `tangyou-ios-dist.p12.pass` | `.p12` 的密码。只从文件读取，不打印、不写进仓库或聊天 |
| `tangyou-ios-dist.key` | 生成该证书时的私钥 |
| `tangyou-ios-dist.csr` | 申请该证书时的 CSR |
| `tangyou-ios-dist.cer` / `tangyou-ios-dist.pem` | 证书本身（DER / PEM） |
| `tangyou-appstore-reusable.mobileprovision` | 描述文件「Tangyou App Store Reusable」 |

这些文件、以及 `.p12` 密码，都不能复制进 `/workspace/tangyou_uistan`。

**在新的云端 Mac 上导入复用**

把上面的 `.p12`、密码文件和 `.mobileprovision` 私下放到构建机的临时目录（权限 600），不要经过仓库。然后导入专用签名钥匙串，避免 `codesign` 卡在登录钥匙串授权上：

```bash
# 密码只从文件读入变量，不要 echo
P12_PASS="$(cat /path/to/tangyou-ios-dist.p12.pass)"
# KC_PASS 是这台构建机上专用签名钥匙串的临时密码，现场生成即可，不是 .p12 密码，也不入仓
KC_PASS="$(openssl rand -base64 24)"
security create-keychain -p "$KC_PASS" tangyou-signing.keychain
security unlock-keychain -p "$KC_PASS" tangyou-signing.keychain
security import /path/to/tangyou-ios-dist.p12 -k tangyou-signing.keychain \
  -P "$P12_PASS" -T /usr/bin/codesign -T /usr/bin/security
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$KC_PASS" tangyou-signing.keychain
security find-identity -v -p codesigning tangyou-signing.keychain
# 预期能看到 iPhone Distribution: Yiwei Zheng (8L4FANPDS4)

mkdir -p ~/Library/MobileDevice/Provisioning\ Profiles
cp /path/to/tangyou-appstore-reusable.mobileprovision \
  ~/Library/MobileDevice/Provisioning\ Profiles/5de347e1-90d8-44b9-9838-00169236195b.mobileprovision
```

导入成功后，导出 IPA 时使用手动签名，描述文件名称写 `Tangyou App Store Reusable`。不要为了换机器而吊销 `AVDT8U36AQ`，也不要新建另一张发布证书。

**应急兜底（仅当证书过期、或本机私密目录里的 `.p12` 丢失时）**

旧的做法是吊销糖友自己的临时发布证书再重新签发。只有在长期证书过期或可复用材料丢失、并且 Davie 事先确认之后，才走这条路。操作前先看清账号里的证书清单，只处理糖友自己的证书，绝对不动 `9667VWS6FF` 与 `97Y6753RBD`。重新签发后，应再次导出加密 `.p12` 存回 `/home/box/.secrets/apple/`，避免下一次又重复吊销。

**归档**

```bash
npm ci && npm run cap:sync
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath ~/tangyou-ios-build/App.xcarchive \
  -allowProvisioningUpdates \
  -authenticationKeyPath ~/.appstoreconnect/private_keys/AuthKey_MTPDY7H8DD.p8 \
  -authenticationKeyID MTPDY7H8DD \
  -authenticationKeyIssuerID <Issuer ID> \
  DEVELOPMENT_TEAM=8L4FANPDS4 CODE_SIGN_STYLE=Automatic archive
```

成功时输出 `** ARCHIVE SUCCEEDED **`。工程里没有写 `DEVELOPMENT_TEAM`，所以命令行带上 `DEVELOPMENT_TEAM=8L4FANPDS4`。

**手动签名导出 IPA**

之前自动签名导出失败（`Cloud signing permission error`），直接上传的导出也失败过（`Account credentials have expired`）；手动签名导出本地 IPA、再用 `altool` 上传，两次都成功。`ExportOptions.plist`：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>export</string>
  <key>signingStyle</key><string>manual</string>
  <key>teamID</key><string>8L4FANPDS4</string>
  <key>signingCertificate</key><string>iPhone Distribution</string>
  <key>provisioningProfiles</key>
  <dict>
    <key>hk.billincon.tangyou</key><string>Tangyou App Store Reusable</string>
  </dict>
  <key>uploadSymbols</key><true/>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
```

```bash
xcodebuild -exportArchive -archivePath ~/tangyou-ios-build/App.xcarchive \
  -exportOptionsPlist ExportOptions.plist -exportPath ~/tangyou-ios-build/export
```

成功时输出 `** EXPORT SUCCEEDED **`。导出后可以核对 IPA 里的版本号、Bundle ID 与签名身份（预期为 `iPhone Distribution: Yiwei Zheng (8L4FANPDS4)`）。

如果 `codesign` 在登录钥匙串上等待授权而卡住，之前的做法是另建一个专用签名钥匙串并设置分区列表，之后签名恢复正常。

**上传**

```bash
xcrun altool --upload-app -f ~/tangyou-ios-build/export/App.ipa -t ios \
  --apiKey MTPDY7H8DD --apiIssuer <Issuer ID>
```

成功时输出 `UPLOAD SUCCEEDED with no errors`。一行 `Failed to create URL for 'CDUploaderStateInfoResumeFilePath'` 之前两次都出现过，不影响上传成功。

**上传后清理**

删除构建机上的临时 `.p8`、临时拷贝过去的 `.p12`、密码文件、描述文件，以及任何临时的密钥 base64、CSR 私钥文件，并用 `ls` 确认已不存在。本机私密目录 `/home/box/.secrets/apple/` 里的长期材料保留，不要删。归档、IPA 和日志可以留在构建机上，但不放进仓库。

### 第 5 步：在 App Store Connect 确认处理结果

用 ASC API 或 App Store Connect 网页查看新构建：

- `processingState` 为 `VALID`；
- 构建已进入 `Internal Team` 分组（分组 id `c409ef2f-53a4-4421-a4df-43aa58404f03`），`internalBuildState` 为 `IN_BETA_TESTING` 或 `READY_FOR_BETA_TESTING`；
- 没有提交外部 TestFlight 审核，也没有提交 App Store 公开审核（除非 Davie 另行决定）。

处理通常需要几分钟到几十分钟，期间状态是 `PROCESSING`。

### 第 6 步：真机快速冒烟

在 TestFlight 里更新到新构建后，至少看一遍：

1. 冷启动：品牌启动图正常，不闪白；底部没有白条；顶部不撞状态栏。
2. 记一笔血糖或改一条资料，强杀 App 再打开，数据还在。
3. 拉起键盘输入再收起，输入框不被挡住，底部不留空白。
4. 拍照或选图能打开，不闪退。
5. 语音说一句话能转成文字。
6. 导出、分享备份或覆诊单，系统分享或打印面板能拉起。

这次改动涉及的页面，另外单独看一眼。

## 三、常见避坑清单

这些都是本次转换中真实遇到的问题。

| 坑 | 现象与原因 | 现在的做法 |
|---|---|---|
| 底部白条 | `ios.contentInset` 为 `automatic` 时，WebView 按安全区留出底部内边距，露出原生默认白色底色 | `capacitor.config.ts` 保持 `ios.contentInset: 'never'` 与 `ios.backgroundColor: '#F7F9F5'`。改为 `never` 后网页铺满全屏，顶部依赖网页自己的 `env(safe-area-inset-top)`，改动页面布局时留意顶部间距 |
| 启动白屏 | 2732×2732 启动图解码后约 29.9 MB，超过 SplashBoard 25 MB 上限，系统放弃生成启动图，启动时出现黑屏、白屏 | 启动图保持 2400×2400 或更小（2400×2400×4 = 23,040,000 字节，低于 25,000,000）。文件名仍叫 `splash-2732x2732*.png`，以实际像素为准 |
| 同步入口消失 | `build:capacitor` 不设 `VITE_SYNC_ENABLED` 时，同步开关关闭，「備份紀錄與賬戶」「已有備份？取回紀錄」等入口不出现 | `VITE_SYNC_ENABLED=true` 已显式写在 `build:capacitor` 里，不要删掉。手动构建壳产物时也要带上 |
| 敏感文件入仓 | 私钥、截图、构建产物一旦提交，难以彻底清除 | `.p8`、`.ipa`、截图、归档和导出目录不入仓。`dist/`、`ios/App/App/public/`、`*.ipa`、`*.dSYM` 已在 `.gitignore` 中；提交前看一眼 `git status` |
| 自动签名归档失败 | 工程级 `CODE_SIGN_IDENTITY = "iPhone Developer"`，团队没有登记设备时报 `Your team has no devices` | 账号里已登记占位设备 `GrokBuild-CI-Dummy`，不需要再加设备 |
| 上传构建号重复 | 同一版本下构建号重复会被拒收 | 每次上传前升 `CURRENT_PROJECT_VERSION` |

## 四、当前范式尚未覆盖的边界

- **原生登录真机闭环**：`platform/` 的原生登录适配已经写好，但 Google iOS OAuth Client ID 尚未新建，线上 Worker 的 Apple 登录密钥尚未写入。Email OTP、Sign in with Apple、Google 原生登录、云端同步与照护链接，都还没有在真机上完整走过。Davie 于 2026-12-27 决定暂不配置。
- **语音二次点击**：识别有延迟时，二次点击会出现手感或状态冲突。已在代码中修复并随 `1.0 (3)` 上传内部 TestFlight，等待真机复测。
- **iPad 真机**：只要求能打开。iPad 模拟器已看到启动图并进入主界面，真机 iPad 未测。
- **安卓侧**：尚未开始，也没有用安卓交叉验证这套分层。`capacitor.config.ts` 里预留了 `androidScheme`，仓库里还没有安卓工程。
- **公开发布**：目前只到内部 TestFlight。开发者账号目前是个人（Individual）身份，转为公司（Organization，Billincon Technology Limited）的申请已提交、等待 Apple 处理；公开发布需要等转换完成后再安排。
- **合并状态**：本手册定稿后，改动已快进合入 `main` 并推送 GitHub；语音二次点击修复也已合入 `main`。
