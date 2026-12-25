# 阶段 06：U5b 隐私页 v1.3 与支持页（预发布）

- **开始日期**：2026-12-25
- **状态**：已按 Davie 2026-12-25 19:53 的决定合并 `main` 并发布线上（`main` @ `4a7a26e`，线上版本 `5e7245de-9d03-4ab5-b00c-d05d583759f1`）。同意判断版本保持 `v1.2-20261225`，老用户不会再次看到同意确认层；页面与条款弹窗显示 v1.3。
- **工作分支**：`upgrade/u5b-privacy-v1.3-support`（切自 `main` @ `d4a6678`）
- **Staging 部署版本**：`4b0f4f0e-d5b9-4447-b675-57e0f060ba84`
- **Davie 原话（2026-12-25 19:46 北京时间）**：「隐私页 v1.3 和支持页都做，先发到预发布给我看」

---

## 一、范围

本阶段只做 U5b 中的合规页面部分：`/privacy` 升至 v1.3、新增 `/support`、同步页条款摘要同步。Apple 登录后端、Google iOS Client ID、Apple `.p8` 密钥等仍待 Davie 提供，不在本阶段。

## 二、改动

1. `public/privacy.html`：版本 v1.2-20261225 → v1.3-20261225；两处联络邮箱 `davie12580@gmail.com` → `business@billincon.hk`；运营方信息新增「註冊地址」；条款新增第 7 条「使用 Apple 登入（iOS App）」（含私密转发邮箱与注销时撤销授权）与第 8 条「第三方 AI 處理（Google Gemini）」。运营方保持 Billincon Technology Limited（碧麟科技（香港）有限公司）。
2. `views/MeView/pages/AccountSyncPage.tsx`：条款摘要弹窗同步新增第 7、8 条（精简版）。
3. `services/authApi.ts`：预发布时曾把 `PRIVACY_CONSENT_VERSION` 改为 `v1.3-20261225`；上线前按 Davie 决定改回 `v1.2-20261225`，条款摘要弹窗的版本行改为写死的 v1.3。
4. 新增 `public/support.html`：静态资源默认提供 `/support`，无需改 Worker 或 wrangler 配置。

## 三、验收

- `npm run lint`、`npm run verify -- --no-browser`（`diffs: []`）、build 通过。
- staging `/privacy`、`/support` 均 200；`/support` 返回支持页而非 SPA 首页。
- staging 首页、`/privacy`、`/support` 与 `dist/` 中均无 `davie12580@gmail.com`。
- 生产 vs staging 8 屏 × 2 视口全部 0 像素差异。
- 截图（仓库外）：`/workspace/tangyou_artifacts/privacy_v13_support/`。

## 四、目录

- [迭代治理元认知操作系统/](./迭代治理元认知操作系统/README.md)
- [历史记录/](./历史记录/索引.md)
