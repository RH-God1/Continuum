# @continuum/storage-sqlite

Continuum 的本地持久化权威层，使用 Node 24 内置 `node:sqlite`。当前状态：
`SCHEMA_V4_INTEGRATED_AND_LIVE_DB_MIGRATED`。

## 权威与派生

- `memory_events` 是唯一权威记忆历史，按 Workspace 建立 Canonical JSON SHA-256
  链，只允许追加；
- `source_events`、`memory_current`、`memory_evidence`、`memory_conflicts`、
  `projection_heads` 与 FTS5 `memory_search` 是可重建投影；
- `mind_audit_events`、`grounded_receipts`、`gate_receipts`、
  `simulation_records`、`attention_events` 与 `rate_limit_consumptions` 是追加证据；
- `continuum_instance` 保存不可变数据库实例身份；
- `attention_items` 是从 Attention Event 重建的当前投影。

打开文件时执行 SQLite 完整性、Schema、全 Workspace 哈希链、Replay、投影、摘要、
序列和双向配对校验。任何权威链、领域 Payload、审计／回执配对、实例或外部锚点
不一致都会进入 `READ_ONLY_INTEGRITY_FAILURE` 并拒绝新写入。

## 事务纪律

- 最外层写入使用 `BEGIN IMMEDIATE`；嵌套业务组合使用命名 Savepoint；
- Event batch 与投影更新同事务，任一事件失败整体回滚；
- Capture COMPLETED + Validated Extraction、Grounded COMPLETED + Receipt、
  Simulation + Gate Receipt、Attention Transition + Receipt、Promotion 四事件链均有
  专用原子提交；
- 审阅／冲突 Authority Mutation 会捕获本次精确新增事件并与成功 Gate Receipt
  同一事务提交；成功但零事件或跨 Workspace 事件失败关闭；
- `operation_id` 精确重试返回原结果，Payload 漂移拒绝；Memory Version 使用 CAS；
- 持久限速由服务端可信时间写入 append-only consumption ledger。

## 外部 Journal Head Anchor

生产型文件 Store 应提供 `journalAnchorPath`。锚点：

- 必须是绝对路径、位于主库目录之外、与主库同文件系统；
- 首次建立需显式 `allowJournalAnchorBootstrap` 且主库先通过全部内部校验；
- 保存 database instance id 与排序后的全 Workspace Memory Journal Head Vector；
- 每个最外层 Authority Transaction 通过 ATTACH 与锚点一同提交；
- 缺失、实例不符、Head 倒退、向量不符或锚点序列损坏都失败关闭。

带锚点时主库使用 rollback journal（`DELETE`），以获得同文件系统多 SQLite 文件的
原子提交语义。未带锚点的测试／临时文件可使用 WAL。锚点只保护 Memory Journal
Head，不是全辅助表防回滚或第二设备备份。

操作入口：

```bash
CONTINUUM_DB_PATH=/absolute/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/continuum-anchor.sqlite \
pnpm journal-anchor:verify
```

## 验证

```bash
pnpm --filter @continuum/storage-sqlite typecheck
pnpm --filter @continuum/storage-sqlite test
pnpm --filter @continuum/storage-sqlite build
```

测试覆盖持久、重放、投影重建、事务回滚、Writer Lock、冲突准入、双向配对、
Gate／Simulation／Attention 表不变量、可信限速、v3→v4 迁移、锚点 bootstrap／
reopen／尾部截断检测和同文件系统约束。精确数量见 `docs/STATUS.md`。

尚未证明：突然断电、磁盘写缓存失效、网络文件系统、跨进程高负载、数据库加密、
生产持久卷和跨设备 WORM。恢复必须同时匹配主库实例与锚点，参见
`BACKUP_POLICY.md`。
