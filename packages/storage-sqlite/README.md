# @continuum/storage-sqlite

Continuum 的本地持久化权威层，使用 Node 24 内置 `node:sqlite`。当前状态：
`SCHEMA_V14_SOURCE_AND_LIVE_MIGRATED_20260814`。

## 权威与派生

- `memory_events` 是唯一权威记忆历史，按 Workspace 建立 Canonical JSON SHA-256
  链，只允许追加；
- `colophon_lineage_events` 是 Colophon 唯一谱系权威，按项目建立摘要链、按全库
  `lineage_sequence` 连续追加；`colophon_projects` 是可重建投影；
- `colophon_seal_verifications` 是 v11 新增的只追加验证记录：保存完整纯数据 Bundle、
  Verifier Report v2、单独提供的 Non-equivocation policy/receipts、展示内容及 Gate
  输入的摘要与有界结论；report transcript 和 verification identity 防止轴/门/外部证据
  被静默删改；不保存 Trust Store 公钥、
  私钥或可执行内容；它是某次本地验证的审计事实，不是记忆/谱系权威或现实真相；
- `source_events`、`memory_current`、`memory_evidence`、`memory_conflicts`、
  `projection_heads` 与 FTS5 `memory_search` 是可重建投影；
- `mind_audit_events`、`grounded_receipts`、`gate_receipts`、
  `simulation_records`、`attention_events` 与 `rate_limit_consumptions` 是追加证据；
- `continuum_instance` 保存不可变数据库实例身份；
- `attention_items` 是从 Attention Event 重建的当前投影；
- v14 的耐久 Minds 任务权威是四张表：`minds_task_preparations`（不可变的已确认
  Preparation）、`minds_task_control_events`（append-only 控制事件，含
  pause/resume/check-once/preflight_waiting/attention_due 等单例约束）、
  `minds_task_notification_events`（终态通知 outbox）与 `minds_operational_results`
  （一次任务至多一条操作性结果，`authority_effect` 恒为 `none`，是所有者读回付费
  回复的来源）；
- 行动与智能体平面是 `action_events`／`action_state`／`outcome_observations`／
  `impact_edges`／`agency_events`／`agency_records`；
- `trust_lens_explanations`、`validated_extractions`、`delegation_uses`、
  `minds_principal_bindings`、`workspace_operator_bindings`、
  `journal_anchor_bindings` 各自是追加证据或绑定链。
  完整表清单以 `src/schema.ts` 为准（当前 33 张表）；本节只解释职责归类。

打开文件时执行 SQLite 完整性、Schema、全 Workspace 哈希链、Replay、投影、摘要、
序列和双向配对校验。任何权威链、领域 Payload、审计／回执配对、实例或外部锚点
不一致都会进入 `READ_ONLY_INTEGRITY_FAILURE` 并拒绝新写入。

## 事务纪律

- 最外层写入使用 `BEGIN IMMEDIATE`；嵌套业务组合使用命名 Savepoint；
- Event batch 与投影更新同事务，任一事件失败整体回滚；
- Colophon 事件批次、可重建项目投影与精确成功 Gate Receipt 原子提交；开库双向
  校验 proposal/capability/事件顺序/Receipt 配对，孤儿成功或孤儿谱系均失败关闭；
- Seal 验证记录、精确 `execution_input_json` Gate Receipt、项目 Seal 导入事件和仓库外
  Journal Anchor 同一最外层事务提交；记录重放、错 Capability、错摘要或孤儿配对失败关闭；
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
- 保存 database instance id、排序后的全 Workspace Memory Journal Head Vector，以及
  已登记 agency／action／observation／impact／gate／binding／Trust Lens／Colophon
  authority journals 的行数与尾摘要；
- 每个最外层 Authority Transaction 通过 ATTACH 与锚点一同提交；
- 缺失、实例不符、Head 倒退、向量不符或锚点序列损坏都失败关闭。

带锚点时主库使用 rollback journal（`DELETE`），以获得同文件系统多 SQLite 文件的
原子提交语义。未带锚点的测试／临时文件可使用 WAL。v2 锚点覆盖已登记的全部
authority journals，但不覆盖每张派生表或追加证据表，也不是第二设备备份；v1
备份只按 `memory_journal_only` 如实报告。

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
Gate／Simulation／Attention 表不变量、可信限速、v3→v14 迁移（含 v13→v14 的四张
耐久任务表）、Workspace 隔离、
capability-bound 回执、锚点 bootstrap／reopen／尾部截断检测和同文件系统约束。
Colophon 另覆盖多事件原子提交、append-only trigger/authorizer、Workspace 范围、
投影重建、摘要篡改、序列断裂、Receipt 配对和 v9→v11 纯追加迁移；Seal 覆盖原子
导入、零密钥持久化、记录摘要/Receipt/Anchor 篡改、v10→v11 保留旧谱系/投影以及重开。
精确数量见 `docs/STATUS.md`。

尚未证明：突然断电、磁盘写缓存失效、网络文件系统、跨进程高负载、数据库加密、
生产持久卷和跨设备 WORM。恢复必须同时匹配主库实例与锚点，参见
`BACKUP_POLICY.md`。

`data/live/continuum.sqlite` 已于 2026-08-14 由所有者执行 `schema-migrate apply`
从 v13 迁移到 v14（`migrated_and_verified`，Anchor 覆盖 all_authority_journals），
见 `PROJECT_STRUCTURE.md` 与 `docs/adr/ADR-012` 的 2026-08-15 注。任何后续 live
迁移仍必须作为单独批准的高风险动作，在成对主库/Anchor 恢复点之后执行。

一次性的历史 `authority.legacy-impact-lineage.repair` 收据在开机校验时按**它自己
记录的**主体复算（receipt sequence + 因果记录 id），并与修复事务写下的那条 Anchor
checkpoint 对账——该 checkpoint 记录了收据整行的摘要，所以收据字节不是自证的。
校验不再要求「全库只有一条成功 note 收据／两条 simulation 记录／日志头仍停在修复
当时」：那三条会把所有者的正常使用判成完整性失败。
