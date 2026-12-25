# 阶段 04：U4 外部 IO、语音、子页导航收口与静态守卫

- **开始日期**：2026-12-25
- **状态**：已完成代码实现、staging 验收、合并 `main` 与生产发布验证
- **工作分支**：`upgrade/u4-io-speech-nav-guards`
- **生产部署版本**：`ef753470-0133-4427-a49e-c66f0553ad5d`（回滚版本：`9f0abc15-57cb-4fb7-b4bd-5a0ca1a4f1ec`）
- **Staging 部署版本**：`b46ea487-8b80-4888-a709-d0fb591b2dca`

---

## 一、改动摘要

依据方案 v5 批次 **U4**：
1. `views/MeView/components/CaregiverLinksCard.tsx` 改用 `getPublicWebOrigin()` 生成照护链接，并将复制/分享收口至 `platform/io`。
2. 分享/导出/打印收口至 `platform/io`：`DoctorView.tsx`、`RecordsOverview.tsx`、`ReviewPacketPage.tsx`、`LocalBackupCard.tsx`、`useConsultState.ts`。
3. 全部 3 处 `SpeechRecognition`（`useConsultViewModel.tsx`、`QuestionEditorSheet.tsx`、`SymptomRecordTab.tsx`）收口至 `platform/speech`。
4. `components/shell/subPageHistory.ts` 接入 `platform/navigation` 的 `registerBackHandler`（保留 Web `popstate` 行为不变）。
5. `views/MeView/pages/AccountSyncPage.tsx` 按 `getSupportedAuthMethods()` 门控登录渠道渲染（Web 默认 `['otp', 'google']`，界面零变化）。
6. `scripts/verify/check-source.mjs` 补齐方案 v5 已批准的全部 4 条静态防退化守卫：`no-tailwind-cdn`、`no-raw-reload`、`no-raw-print`、`no-raw-speech-recognition`（非测试代码）。

---

## 二、目录

- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)
