# 阶段 04：第一期编码（基础设施与身份认证闭环）

| 元信息 | 内容 |
|---|---|
| 所属事情 | [App 登录与数据同步](../README.md) |
| 阶段序号 | 04 |
| 开始时间 | 2026-12-24 18:27（北京时间） |
| 状态 | **已完成**（2026-12-24，邮件验证码真机送达已获 Davie 确认） |
| 开发分支 | `feat/login-sync-phase1`（基于 `main` `cb2aeb8`，未合入 `main`） |
| 上一阶段 | [03 实现方案规划](../03_20261224_实现方案规划/README.md)（已完成） |
| 下一阶段 | [05 第二期编码](../05_20261224_第二期编码/README.md)（进行中） |

## 一、阶段目标与边界

本阶段承接阶段 03 定稿并经二次复核的[实现方案](../03_20261224_实现方案规划/实现方案/README.md)，按 [08_实施分期测试与回滚策略.md](../03_20261224_实现方案规划/实现方案/08_实施分期测试与回滚策略.md) 推进**第一期：基础设施与身份认证闭环**。

第一期聚焦四件事，全部只在独立开发分支与独立测试环境运行，**不触碰前端业务数据读写，不触碰生产 Worker、生产域名或 DNS**：

1. **D1 Schema 与初始 SQL 迁移**：在 `cloudflare/db/` 下沉淀 Drizzle Schema 与版本化迁移 SQL（覆盖 Better Auth 认证层 5 张表、同步业务层 9 张表及按邮箱限流支持），并应用到测试数据库 `tangyou-sync-staging`（`apac`）。
2. **Better Auth 身份认证与发信适配层**：在 `cloudflare/auth/` 下落地按请求注入 `env` 的 Better Auth 工厂，接入 Google OAuth（强制 `email_verified = true`，不设 `trustedProviders`）与 6 位邮箱 OTP（哈希落库、10 分钟有效、重发旧码作废、基于 `cf-connecting-ip` 的 D1 IP 限流 + 显式按邮箱限流），以及对接 Cloudflare Email Service（`env.EMAIL`）的薄发信适配层（发信失败或触发日额度时优雅降级、零敏感日志）。
3. **Worker 边缘前置分流与设备/账户基础接口**：在 `cloudflare/worker.ts` 前置截获 `/api/auth/*`、`/api/devices/*`（含 `POST /api/devices/register`、`GET /api/devices`、`PATCH /api/devices/:deviceId`、`DELETE /api/devices/:deviceId`）及 `SYNC_ENABLED` 开关门控，直连 D1，不经过美西 `GeminiEgress`；既有 `/api/gemini/*`、`/api/health`、`/chtatain-datacent/*` 与静态资源保持原貌。
4. **独立测试 Worker 部署与端到端黑盒验证**：通过 `wrangler.jsonc` 的 `env.staging` 部署独立测试 Worker `tangyou-app-staging`（仅用 `*.workers.dev`，无 `routes`），通过认真通读代码完成白盒检查，并在测试地址上完成端到端黑盒验证。

## 二、质量验证方式（承接 Davie 2026-12-24 明确要求）

本阶段严格遵循 Davie 开工时定下的工程约定：**代码仓库里不新增任何测试代码**（不新增测试文件、测试目录、测试框架依赖或 `test` 脚本）。白盒正确性依靠逐行通读自己写出的代码来核查，真正的验证则在测试 Worker 上做端到端黑盒验证（临时验证脚本如需使用也只放 `/tmp`，不进仓库）。既有 `npm run lint` 与 `npm run verify` 保持 100% 通过。

## 三、里程碑进展

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M1 | 新建分支 `feat/login-sync-phase1` 与阶段 04 事情空间文档骨架 | 已完成 |
| M2 | 安装依赖、定义 D1 Drizzle Schema 与初始 SQL 迁移并应用至 `tangyou-sync-staging` | 已完成 |
| M3 | 完成 `cloudflare/auth/`、`cloudflare/sync/`（设备基础接口）与 `cloudflare/worker.ts` 边缘分流并通读白盒核查 | 已完成 |
| M4 | 配置 `wrangler.jsonc` `env.staging`、注入测试 Secret、部署 `tangyou-app-staging` 并完成端到端黑盒验证 | 已完成（含 `mail.alphathought.org` 接入与 Davie 真机收信确认） |

## 四、目录导航

```
04_20261224_第一期编码/
├─ README.md                                  ← 本文件
├─ 历史记录/                                   ← 只追加的过程记录与偏差记录
│  ├─ README.md
│  ├─ 索引.md
│  ├─ 20261224-1827_启动第一期编码与新建开发分支.md
│  └─ 20261224-1829_完成D1数据模型与初始迁移并落库测试环境.md
└─ 迭代治理元认知操作系统/                       ← 本阶段专属认知底座
   ├─ README.md
   ├─ 01_阶段认知内核.md
   ├─ 02_编码实施与偏差记录机制.md
   └─ 03_共同语言与术语.md
```

## 五、接手入口

接手或续跑本阶段时，先读 [迭代治理元认知操作系统/README.md](./迭代治理元认知操作系统/README.md)，再通过 [历史记录/索引.md](./历史记录/索引.md) 了解最新里程碑、提交号与已知阻塞。
