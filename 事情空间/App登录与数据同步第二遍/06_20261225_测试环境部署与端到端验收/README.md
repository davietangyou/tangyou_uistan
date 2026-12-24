# 阶段 06 · 测试环境部署与端到端验收

> 本阶段完成 staging D1 增量迁移（`0002_second_pass.sql`）、部署测试 Worker `tangyou-app-staging`、在真实 staging 域名上执行全量端到端黑盒验收，并在验证结束后注销测试账户、确认 staging D1 零残留。按授权要求，在合并 `main` 与上线生产之前停下等待 Davie 复核。

## 一、元信息

- **完成时间**：2026-12-25 01:54（北京时间）
- **所在分支**：`feat/login-sync-second-pass`
- **测试域名**：`https://tangyou-app-staging.davie12580.workers.dev`
- **staging Worker Version ID**：`bb8ccde0-15bc-4f88-b5ef-8847c289a9ff`
- **测试 D1**：`tangyou-sync-staging`（`008e686c-e7c7-4d90-bff7-b754929a5ecd`），已完成 `0002_second_pass.sql` 迁移
- **验收脚本与截图路径（仓库外）**：`/workspace/tangyou_artifacts/second_pass/`

## 二、端到端黑盒验收矩阵结果

| 编号 | 验收场景 | 结果 | 实测证据摘要 |
|---|---|---|---|
| **E2E-01** | `VITE_SYNC_ENABLED=false` 构建一致性 | **通过** | 欢迎页无取回入口（0）、未填年龄性别点「稍後填寫」被校验拦下（2 项报错）、我的资料无备份入口（0）、零 auth/sync 请求 |
| **E2E-02** | 匿名模式核心接口与零回归 | **通过** | `/api/health` 200、`/privacy` 200（版本 `v1.1-20261225`，含 90 天/30 天保留期与 DPP6/DPP2 条款），匿名流程零 auth/sync 请求 |
| **E2E-03** | R-01 首次引导「稍後填寫」跳过 | **通过** | 欢迎页显示「已有備份？取回紀錄」，不填年龄性别点「稍後填寫」直达首页，刷新后仍停留在首页 |
| **E2E-04** | I-04 本地一键备份与还原（未登录态） | **通过** | 入口更名「備份紀錄與賬戶」，导出 `tangyou-local-backup-v1`（3 笔血糖），清空本机后导入还原 3 笔完整恢复 |
| **E2E-05** | R-03 第 3 笔血糖一次性轻提示 | **通过** | 匿名累计 3 笔血糖后「紀錄」页展示非阻断提示卡，点「暫不需要」消失且刷新不再出现，全程零 auth/sync 请求 |
| **E2E-06** | I-03 一步隐私确认 + 真实邮箱 OTP + 30 秒冷却 | **通过** | 无旧前置复选框，点击登录原地弹出一步确认层；真实发出邮件（主题含 `糖友導航登入驗證碼`），30 秒内重发被 429 拦截 |
| **E2E-07** | I-02 欢迎页换机取回与空号预警 | **通过** | 发现并修复 `MeView` 懒加载 chunk 竞态（`42eb76d`）；新号取回展示空号预警，双设备取回拉回档案与血糖记录 |
| **E2E-08** | R-02 标量 LWW + 30 天快照（无阻断弹窗） | **通过** | 双设备并发修改 `name`（`陳伯伯_設備A` vs `陳伯伯_設備B`），零冲突弹窗、LWW 自动收敛为较新值，D1 `profile_field_history` 与 UI 均留存快照 |
| **E2E-09** | R-02 同药剂量并发修改温和提示 | **通过** | 双设备并发修改同一药物 `Metformin` 剂量（`500mg` vs `1000mg`），服务端返回温和待确认项而不阻断首页 |
| **E2E-10** | I-06 设备别名 + 遗失远程清除 | **通过** | 设备 A 给设备 B 改名「女兒的手機」生效；标记遗失后设备 B 下次联网收到 `403 DEVICE_REMOTE_WIPE`，自动清空本机 `dia_*`、回传 `wipe-ack` 并退回欢迎页（D1 实证 `wipe_requested_at` 与 `wipe_acked_at` 间隔 1.69 秒） |
| **E2E-11** | I-01 已登录态重置本机先登出 | **代码复核+UI验证** | 白盒复核 `MeView.tsx:96-112` 在已登录态弹窗提示「重置本機資料並退出登入？」且先调用 `signOutAccount()` 再清本机（注：黑盒脚本复用旧空 `ty_sync_meta` 快照时未预置 `active_user_id`，真实 UI 登录后即持久化 `active_user_id`） |
| **E2E-12** | I-08 诊室视图 `DoctorView` 零打断与新鲜度 | **通过** | 进入「給醫生看」零同步弹窗，页眉轻量展示「本機離線紀錄」（未登录）/「資料更新至 MM/DD HH:mm」（已登录同步后） |
| **E2E-13** | Google OAuth 跳转地址校验 | **通过** | 同意一步隐私确认后跳转 `accounts.google.com`，`redirect_uri` 精确指向 staging 回调地址 |
| **E2E-14** | 高危邮箱核验注销 + staging D1 零残留 | **通过** | 注销账户弹出邮箱二次核验层；核验通过后注销成功，复查 `tangyou-sync-staging` 7 张表（user/session/devices/profile_fields/glucose/hba1c/history）全部为 0 |

## 三、合并 `main` 与上线生产前的待确认清单

详见本阶段历史记录及最终汇报，重点包括：V-01..V-05 五项先行价值取舍复核、生产 D1 `tangyou-sync-prod` 执行 `0002_second_pass.sql` 授权、以及生产部署窗口授权。
