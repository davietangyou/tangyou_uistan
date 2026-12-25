# 阶段 02：Capacitor 最小壳与模拟器冷启动

> 状态：已完成  
> 时间：2026-12-25 21:24–21:53（北京时间）  
> 分支：`research/ios-first-conversion`  
> 本阶段提交：`77737d7`（壳与接线）+ 本收口文档提交  
> 云 Mac：`bc-8af2bdab-07b0-4161-83de-5b86bde66d3a`  
> 范围：仅 iOS。未展开安卓。未部署线上或预发布。未合 main。

## 目标与结果

| 目标 | 结果 |
|---|---|
| 核验后再钉 Capacitor 版本 | **钉 Capacitor 9.2.1**（`filesystem` 9.0.0）。云 Mac 上 `xcodebuild` BUILD SUCCEEDED；社交登录插件 peer 已是 `^9.0.0`，本阶段未装该插件 |
| 引入最小 iOS 壳和构建接线 | 已有 `capacitor.config.ts`、`ios/`、`build:capacitor` / `cap:sync`、`platform/nativeBootstrap.ts` |
| 模拟器冷启动看到糖友界面 | **是**。iPhone 27.2 / iOS 27.2；欢迎页 OCR 与截图均为 DiaGuide HK / 歡迎使用 糖友導航 / 開始使用 |
| 匿名记一笔血糖后仍在 | **做到了**。记 6.5 mmol/L 后杀进程再开，首页仍显示该笔（见云 Mac 报告；血糖过程截图未单独回传槽位） |
| 注册 storage/runtime 且网页默认不变 | 仅 `VITE_APP_SHELL=capacitor` 时注册；默认 web build 无 `nativeBootstrap` chunk；`tsc` 与 source hygiene 通过 |

## 本阶段产物

| 文件 | 说明 |
|---|---|
| [研究笔记.md](./研究笔记.md) | 版本钉定、接线、模拟器核验细节 |
| [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md) | 本阶段思考方式 |
| [历史记录/](./历史记录/索引.md) | 只追加 |

截图不进仓库，在：

- `/workspace/tangyou_artifacts/ios_stage02/shots/01-cold-start.png`
- `/workspace/tangyou_artifacts/ios_stage02/shots/02-after-settle.png`
- `/workspace/tangyou_artifacts/ios_stage02/report.txt`

## 网页端

未改业务逻辑。`index.tsx` 仅增加受环境变量保护的分支。默认 `npm run build` 行为应与升级后网页一致。

## 下一步（建议）

阶段 03 可做：登录适配器（原生 Google / Apple + Keychain Bearer）、账号页按钮、IO/返回键壳侧接线；真机前再写入 Apple 私钥与建立 Google iOS Client ID。仍不展开安卓。
