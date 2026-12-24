# 阶段 05：第二期编码（前端统一纯本地数据层改造）

| 元信息 | 内容 |
|---|---|
| 所属事情 | [App 登录与数据同步](../README.md) |
| 阶段序号 | 05 |
| 开始时间 | 2026-12-24 19:15（北京时间） |
| 状态 | **已完成**（2026-12-24，已在 `tangyou-app-staging` 完成 17/17 端到端黑盒验收） |
| 开发分支 | `feat/login-sync-phase2`（基于 `feat/login-sync-phase1` `921468c`，未合入 `main`） |
| 上一阶段 | [04 第一期编码](../04_20261224_第一期编码/README.md)（已完成） |
| 下一阶段 | 第三期：同步引擎与核心多端合并（待第二期验收后再开启） |

## 一、阶段目标与边界

本阶段承接阶段 03 实现方案（重点见 [03_数据模型与存储映射.md](../03_20261224_实现方案规划/实现方案/03_数据模型与存储映射.md)、[05_前端数据层改造与状态机.md](../03_20261224_实现方案规划/实现方案/05_前端数据层改造与状态机.md) 与 [08_实施分期测试与回滚策略.md](../03_20261224_实现方案规划/实现方案/08_实施分期测试与回滚策略.md)），推进**第二期：前端纯本地仓储改造（零同步）**。

这一期的核心是把散落在 `hooks/appLogic/*` 与 5 处视图层的 `localStorage` 写入温和地收拢到统一的本地仓储层 `LocalStore`，同时严格守住 Davie 刚刚强调的边界——**只做最必要的改动，不破坏无关代码和其他无关业务逻辑**：

1. **存储分层隔离**：沿用既有 `dia_*` 业务键保证老用户数据零丢失；独立引入 `ty_device_id`、`ty_sync_meta`、`ty_sync_outbox`、`ty_local_delta` 存放设备标识与变更元数据，天然免受 `applyDataEpoch()` 清扫 `dia_*` 的影响。
2. **消除首次挂载幽灵脏写与 5 处直写口**：用语义化写入取代 `useProfileState`、`useRecordsState`、`useConsultViewModel` 的挂载期 `useEffect` 整对象覆盖；将 `SavedQuestionsView`、`SetupFlow`、`MeView`、`useClinicCardModel` 的直写统一收口到 `LocalStore`。
3. **补齐同步前置语义**：新血糖与糖化记录生成 UUIDv4；`ChatMessage` 补齐 `createdAt`（老消息从数字 `id` 回填）；`bmi` 作为派生字段不计入同步脏字段；`dia_clinic_status` 切回 `'scheduled'` 时显式落盘；用 `clearLocalAccountData()` 替换 `MeView` 的 `clearAllStorage()`，严格保护 `dia_large_font`、`dia_font_v2`、`dia_mic_position`、`dia_epoch` 与 `ty_device_id`。
4. **严格零同步、零登录 UI、零新增测试代码**：本期不发任何同步请求，不改界面样式与文案，不在仓库里新增测试代码；白盒依靠逐行通读 diff，黑盒验证在独立测试 Worker `tangyou-app-staging` 上完成。

## 二、里程碑进展

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M1 | 新建分支 `feat/login-sync-phase2`，收口阶段 04 状态并搭建阶段 05 文档骨架 | 已完成 |
| M2 | 实现 `LocalStore` 纯本地仓储层并收口所有持久化调用点，通过 `lint`、`verify` 与白盒逐行通读 | 已完成 |
| M3 | 部署至 `tangyou-app-staging` 完成端到端黑盒验收（首次打开、老数据兼容、增删改、聊天、双重置、刷新持久化） | 已完成 |

## 三、目录导航

```
05_20261224_第二期编码/
├─ README.md                                  ← 本文件
├─ 历史记录/                                   ← 只追加的过程记录与偏差记录
│  ├─ README.md
│  ├─ 索引.md
│  └─ 20261224-1915_启动第二期编码与新建开发分支.md
└─ 迭代治理元认知操作系统/                       ← 本阶段专属认知底座
   ├─ README.md
   ├─ 01_阶段认知内核.md
   ├─ 02_最小必要改动与偏差记录机制.md
   └─ 03_共同语言与术语.md
```

## 四、接手入口

接手或续跑本阶段时，先读 [迭代治理元认知操作系统/README.md](./迭代治理元认知操作系统/README.md)，再通过 [历史记录/索引.md](./历史记录/索引.md) 了解最新里程碑、提交号与偏差说明。
