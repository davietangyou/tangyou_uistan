# 阶段 02：Capacitor 最小壳与模拟器冷启动

> 状态：进行中（本机壳与构建接线已完成；模拟器冷启动待云 Mac 结果）  
> 时间：2026-12-25（北京时间）  
> 分支：`research/ios-first-conversion`  
> 范围：仅 iOS。不展开安卓。不部署线上或预发布。

## 目标

1. 核验后再钉 Capacitor 版本。
2. 引入最小 iOS 壳和构建接线。
3. 在模拟器里冷启动，看到与网页一致的糖友界面。
4. 如果做得到，确认匿名记一笔血糖后仍在。
5. 可以开始注册 storage / runtime 适配器，但不改变网页默认行为。

## 本阶段产物

| 文件 | 说明 |
|---|---|
| [研究笔记.md](./研究笔记.md) | 版本核验、接线说明、模拟器结果 |
| [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md) | 本阶段思考方式 |
| [历史记录/](./历史记录/索引.md) | 只追加 |

## 本机已完成（待模拟器核验后收口）

- 候选版本：Capacitor **9.2.1**（`@capacitor/core` / `cli` / `ios`），`@capacitor/filesystem@9.0.0`。`@capgo/capacitor-social-login@9.0.3` 的 peer 已是 `^9.0.0`，因此冷启动优先核验 Cap 9，不再默认退回 Cap 8。
- `capacitor.config.ts`：`appId=hk.billincon.tangyou`，`appName=糖友導航`，`webDir=dist`。
- 脚本：`build:capacitor`、`cap:sync`。
- `platform/nativeBootstrap.ts`：仅在 `VITE_APP_SHELL=capacitor` 时动态加载；注册 iOS runtime（绝对 API 地址 + 客户端头）与 Filesystem 存储驱动。
- `npx cap add ios` 已生成 `ios/`，Bundle ID 已是 `hk.billincon.tangyou`。
- 默认 `npm run build` 仍通过；Cap 构建产物含 `nativeBootstrap-*.js`，网页构建不含该 chunk。
- `tsc --noEmit` 与 source hygiene 通过。

## 约束（摘要）

- 网页端体验保持一致；尽量不改业务代码。
- 不写测试代码；截图进 `/workspace/tangyou_artifacts/`，不进仓库。
- 不部署、不合 main；只在本研究分支提交推送。
- 密钥与电话号码不入仓、不进文档正文。
