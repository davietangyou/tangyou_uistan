# 完成前端 Outbox 与 SyncEngine 及白盒通读

- **记录时间**：2026-12-24 19:36（北京时间）
- **开发分支**：`feat/login-sync-phase3`

## 本次改动文件与必要性

1. **更新 `domain/syncStorage.ts` 与 `domain/localStore.ts`**：
   - 将 `SyncOutboxOp` 强类型化为与后端 1:1 对应的 8 种操作；
   - 已登录态（`active_user_id !== null`）本地写入直接入队 `ty_sync_outbox`，同一档案字段连续编辑合并为一条待发操作并**严格保留最早 `base_seq`**；未登录态仍写 `ty_local_delta`（维持 `D-18`）；
   - 新增 `subscribeLocalChange` 与 `subscribeRemoteApply` 事件订阅，确保远端回灌不反弹入队。
2. **新增 `services/syncApi.ts`**：收拢 `/api/devices/register`、`/api/sync/pull`、`/api/sync/push` 网络请求（遵循 `fetch` 仅存于 `services/` 的源码卫生规则）与 `clock_offset_ms` 时钟偏移校准。
3. **新增 `services/syncEngine.ts`**：落地无头同步引擎：
   - 触发时机：登录后、前台恢复（`visibilitychange`）、本地写入 1.5s 防抖、网络恢复（`online`）、60s 低频前台轮询；失败指数退避（`2s -> 5s -> 15s -> 60s`）；
   - 未登录零网络请求；`503 SYNC_DISABLED` 切入 `SYNC_PAUSED_BY_FLAG` 不登出、不丢 `Outbox`；`401` 立即停止重试并将未传新增/修改转回 `ty_local_delta`（未传删除按 `D-18` 放弃并置 `has_local_only_deletes`）；
   - 兑现 `D-11` 首次登录自动合并与老用户旧 ID 幂等前缀迁移（`<device_id>:<old_id>`）、`DATA_EPOCH` 重置后 `pull(cursor=0)` 恢复、「先 Pull 再 Push」期间保护 `Outbox` 待发字段与原始 `base_seq`；
   - 为第四期冲突弹窗预留 `getConflicts()`、`onConflict(cb)` 与 `resolveConflict(namespace, fieldKey, 'local' | 'remote')` 完整接口，本期零可见 UI 改动。
4. **最小 Hook 接线**：仅在 `useProfileState.ts`、`useRecordsState.ts`、`useConsultViewModel.tsx` 增加远端刷新订阅，在 `App.tsx` 挂载 `syncEngine.start()`，`useAppLogic` 返回键零变化。

## 白盒逐行通读发现并修复的两处问题

1. **Push 后直接把 `last_pulled_seq` 推进到 `resp.latest_seq` 会导致跨设备漏拉**：若另一台设备在 Pull 与 Push 之间刚好写入了 `seq = N+1`，本机 Push 拿到 `seq = N+2` 后若直接把游标置为 `N+2`，会永久跳过 `N+1`。已修正为仅当 `resp.latest_seq === prevSeq + newlyAssignedCount` 时推进游标，否则主动触发 `needsRepull` 补拉一轮。
2. **`wiped_reset === true` 时未先清空旧本地副本**：当别处清空账户导致 `account_wipe_epoch` 递增时，拉取全量快照前需先清空本机账户域数据与 `field_base_seqs`（仍保留设备保护键）。已补齐。

## 门禁结果

- `npm run lint`：通过。
- `npm run verify -- --no-browser`：通过（`source hygiene ok (199 files)`，金标零差异）。
