# 阶段 05：IO / 语音 / 返回键

> 状态：代码已落地并提交到本地研究分支；模拟器核实了备份分享、返回、打印；语音入口不崩已看到，但 Gemini 回退路径本身未验证。  
> 时间：2026-12-25 开始，模拟器结果于 2026-12-26 00:06 取回（北京时间）  
> 分支：`research/ios-first-conversion`  
> 范围：仅 iOS。不改生产 Worker / DNS / Route / CORS / D1，不推送远端。

## 一、这一步在北极星里的位置

记录属于长辈自己。没有登录时，备份文件要能存到手机或发给子女；想说话时，语音入口不能让 App 崩掉；打开子页面后，要能回到上一页。这些都是「记录不丢、能交给信任的人」的日常动作。

## 二、阶段 01 步 4 的缺口

- `platform/io.ts`：网页是剪贴板 / Web Share / `<a download>` / `print`；iOS 要系统分享、Filesystem 保存、打印策略。
- `LocalBackupCard.tsx` 的文件分享仍直接 `navigator.share({ files })`，应收口到 `platform/io`。
- `platform/speech.ts`：无 Web Speech 时走现有 Gemini 转写路径。
- `platform/navigation.ts`：`dispatchBack` 目前无调用方；壳在返回手势/按钮时调用。
- `review/ReviewPacketPage.tsx` 直接下载链，非主流程，后置。

验收大致是：备份能分享到系统；语音在 Web Speech 不可用时不崩。

## 三、本阶段做了什么

| 项 | 做法 |
|---|---|
| 插件 | 新增 `@capacitor/share@9.0.3`、`@capacitor/app@9.0.3`（peer `@capacitor/core >=9`） |
| `platform/io.ts` | 新增 `shareFile()`，返回 `shared / cancelled / unavailable`。网页实现是把 `LocalBackupCard` 原来的判断原样搬过来 |
| `LocalBackupCard.tsx` | 改为调用 `shareFile()`，按结果走原来的三种分支（提示已开启分享 / 取消直接返回 / 降级下载） |
| iOS IO 适配器（`nativeBootstrap.ts`） | `share` 走系统分享面板，取消时抛 `AbortError`，与调用方原有判断一致；`shareFile` 把文本写入 `Cache/dia_share`，再用文件 URI 打开系统分享；`saveTextFile` 在 iOS 上同样交给系统分享面板（WKWebView 不处理 `<a download>`），取消不算错误；`printReport` 调用应用内插件 `TangyouPrint` |
| 打印 | `ios/App/App/CapacitorView.swift` 增加 `TangyouBridgeViewController` 与 `TangyouPrintPlugin`，用 `UIPrintInteractionController` + web view 的 `viewPrintFormatter` 弹出系统打印面板 |
| 语音 | iOS 语音适配器：有 Web Speech 就用 Web Speech；没有时返回一个 `SpeechRecognition` 形状的 `GeminiFallbackRecognition`，用 `MediaRecorder` 录音，停止后走现有 `transcribeAudio`（`/api/gemini/transcribe-audio`）。`stop()` 结束并转写，`abort()` 丢弃。三处语音入口的业务代码没改 |
| 麦克风权限 | `Info.plist` 增加 `NSMicrophoneUsageDescription`、`NSSpeechRecognitionUsageDescription`（缺前者时请求麦克风会崩溃） |
| 返回 | `capacitor.config.ts` 开启 `App.enableEdgeGestureHandler`；`nativeBootstrap` 监听 `edgeGesture`，左侧边缘滑动 `commit` 时调用 `dispatchBack()`；没有子页面时什么也不做，不退出 App |
| 后置 | `review/ReviewPacketPage.tsx` 未动 |

### 本地核对

- `npx tsc --noEmit` 通过
- `node scripts/verify/check-source.mjs` 通过（原生适配器里没有直接出现 `SpeechRecognition` 标识，改为从 `platform/speech.ts` 导出 `getBrowserSpeechRecognitionConstructor`）
- 默认 `vite build` 与 `VITE_SYNC_ENABLED=true` 网页构建：产物中没有 `registerNativeShell` / `TangyouPrint` / `GeminiFallbackRecognition`
- `VITE_APP_SHELL=capacitor` 构建：`nativeBootstrap` 单独成块，含上述实现

## 四、模拟器亲自核对（云 Mac `bc-becf16d5`）

带签名构建（ad-hoc，`CODE_SIGNING_ALLOWED=YES`），iPhone 27.2 模拟器。截图在仓库外 `/workspace/tangyou_artifacts/ios_stage05/shots/`，报告 `.../ios_stage05/report.txt`。下表是取回后亲眼看到的画面。

| 截图 | 亲眼所见 |
|---|---|
| `01-backup-share-sheet.jpg` | 点「匯出備份檔案」后出现 iOS 系统分享面板，标题「糖友健康紀錄備份_20261225」，副标题「JSON · 2 KB」，可见 More、Copy、Save to Files |
| `02-backup-after-dismiss.jpg` | 收起面板后回到賬戶與同步页，按钮仍在，没有错误提示 |
| `03-after-inapp-back.jpg` | 点左上角返回箭头后回到「我的資料」 |
| `04-after-edge-swipe-back.jpg` | 左边缘滑动后回到「我的資料」（云 Mac 报告称控制台看到左侧 `edgeGesture` 的 `commit`；控制台日志我没有看到） |
| `05-voice-after-tap.jpg` | 症狀紀錄 →「記錄這次不適」→ 点「語音」后，App 没有崩；「其他不適」输入框里是「Test」，下方「已辨識，請確認後按「加入」。」 |
| `06-voice-after-stop.jpg` | 再点一次语音后输入框为「Test Test」，同一句提示；页面正常 |
| `07-print.jpg` | 歷史紀錄 →「列印／儲存為 PDF」后出现系统打印面板（Options、Printer、Copies、A4 等），预览第 1 页 |

## 五、未验证与边界

- **语音回退路径未验证**：这次模拟器上语音很快返回了「Test」。无法判断走的是 Web Speech 还是 Gemini 回退。看到的只是「语音入口不崩、页面可继续用」。Gemini 回退在没有 Web Speech 的 WKWebView / 真机上的表现、粤语转写效果，都还没验证。
- 分享面板出现了，但没有真的点「Save to Files」或发给别人，文件是否成功保存未验证。
- 打印面板出现了，模拟器没有打印机，没有真正打印。
- 边缘滑动返回：云 Mac 报告说前几次注入的滑动没有触发，后来用鼠标拖动才成功。真机手感未验证。
- 网页匿名体验：依据是代码搬运与构建产物检查，没有在浏览器里逐项点击对比。
- 云 Mac 报告提到一次 App 进程消失，它判断是结束 `simctl --console-pty` 会话导致的工具中断，没有找到崩溃日志；之后重新启动再测语音。这一点我只能依据报告。

## 六、需要 Davie 处理的事

本阶段没有新增必须 Davie 处理的事。阶段 04 留下的两项仍在：Google iOS Client ID 尚未建立；Apple `.p8` 尚未写入 Worker。

## 七、目录

- [研究笔记.md](./研究笔记.md)
- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)

## 八、与前后阶段

- **承接**：阶段 01 步 4；阶段 04 的原生壳与签名模拟器构建方式。
- **交给下一步**：步 5 内部 TestFlight；语音 Gemini 回退与真机分享/打印的复验。
