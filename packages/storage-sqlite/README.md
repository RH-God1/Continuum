# @continuum/storage-sqlite

Continuum 的本地持久化权威层。它使用 Node 24 内置 `node:sqlite`，不引入
原生第三方数据库扩展，也不读取任何外部仓库（ADR-004）。

当前状态：`PERSISTENCE_AND_REPLAY_UNIT_VERIFIED`。

## 权威与派生边界

- `memory_events` 是唯一权威记忆历史，按 Workspace 建立 Canonical JSON
  SHA-256 链；事件只能追加。
- `mind_audit_events` 保存只追加 Minds 调用审计并以完成回复指纹去重；
  `validated_extractions` 保存已经通过协议验证的 Proposal/Receipt 恢复缓存。
- `source_events`、`memory_current`、`memory_evidence`、
  `memory_conflicts`、`projection_heads` 和 FTS5 `memory_search` 都是可重建投影。
- 每次打开文件都会运行 SQLite 完整性检查、逐 Workspace 哈希链验证和完整
  Replay；投影被删除时从权威事件重建。
- 权威链、领域 Payload 或 Replay 失败时，Store 进入
  `READ_ONLY_INTEGRITY_FAILURE`：允许读取、搜索与导出，拒绝新写入。

## 写入纪律

- 单个或最多 256 个 Domain Event 使用 `BEGIN IMMEDIATE` 把事件追加和投影更新
  放在同一事务；批量中任何事件失败都会整体回滚。
- `operation_id` 精确重试返回原结果；字段漂移失败关闭。
- `event_id` 全局唯一，Workspace 内 `sequence` 单调递增。
- Memory 投影使用 Version CAS，陈旧审批不会留下权威事件或半更新投影。
- Source Hash、Evidence Quote/Offset、Actor、Workspace、状态时间和领域 Schema
  在事务提交前或事务内部复核。

## 文件与运行

生产型调用必须传入规范化绝对文件路径。`:memory:` 只在显式设置
`allowInMemory: true` 时开放，供测试使用。文件数据库启用 WAL、
`synchronous=FULL`、Foreign Keys、Defensive Mode；关闭时执行
`wal_checkpoint(TRUNCATE)`，以便生成完整的冷文件恢复副本。

```bash
pnpm --filter @continuum/storage-sqlite typecheck
pnpm --filter @continuum/storage-sqlite test
pnpm --filter @continuum/storage-sqlite build
```

当前 17 个测试覆盖正常闭环、重启 Replay、FTS5 Active-only 索引、双 ID
幂等、错误证据原子回滚、投影全量重建、Workspace 隔离、只追加触发器、
旧事件篡改只读、Writer Lock、陈旧并发审批、检查点冷复制恢复、多事件批量回滚、
Minds 审计／Extraction Cache 幂等，以及辅助记录篡改后的全库只读。

尚未证明：操作系统突然断电时的物理介质耐久性、网络文件系统语义、部署平台
持久卷、数据库加密、跨进程高负载性能和 Schema Migration。数据库文件位置与
生命周期仍须由 API/部署层显式配置。
