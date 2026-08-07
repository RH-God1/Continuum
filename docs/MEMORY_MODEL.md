# Continuum Memory Model

> status: V1_AUTHORITY_RECALL_AND_GATE_LOCALLY_VERIFIED

Schema 建立在第一方 Digest/Event Core 之上，位于 `packages/contracts`；模型外状态、证据、冲突和 Recall 规则位于 `packages/continuum-memory-domain`。

核心概念包括：`SourceEvent`、`MemoryProposal`、`MemoryRecord`、`EvidenceBinding`、`Supersedes`、`HumanApprovalDecision`、`GroundedContextReceipt`、`Commitment` 和 `ReconciliationObservation`。

## 状态路径

```text
proposed
  -> evidence_bound       Controller；必须通过 Source/Quote/Offset 验证入口
  -> rejected             Human

evidence_bound
  -> pending_review       Controller
  -> rejected             Human

pending_review
  -> conflicted           Controller
  -> active               Human
  -> rejected             Human

conflicted
  -> active               Human
  -> rejected             Human

active
  -> superseded           Controller；必须绑定新的 Memory ID
  -> retracted            Human
  -> expired              Controller
```

`superseded`、`retracted`、`expired`、`rejected` 为终态；修改内容必须创建新
Memory，而不是让旧记录回到 Proposed。Simulation 只允许 `proposed` 或
`rejected`，被选择时必须另建 Decision Proposal。

## 权威与来源

- Mind Proposal Schema 不包含 Memory ID、Status 或 ApprovedBy；严格对象会拒绝额外字段。
- confidence 仅存在于 Proposal 候选，Materialize 后被丢弃。
- `active`、`superseded`、`retracted`、`expired` 必须是 `human_approved`。
- Evidence Offset 单位固定为 UTF-16 code unit，并同时保存 Quote 与 SHA-256。
- Scope 使用规范层级路径；`/projects/a` 与 `/projects/ab` 不重叠。
- Recall 必须同时满足 Active、Human Approved、有效期、Scope、证据完整和完整性通过。

SQLite Schema v4 已把状态变化持久化为 `memory_events` 只追加权威，并把当前
Memory、Source、Evidence、Conflict 和 FTS5 作为可重建投影。事件追加与投影更新
位于同一最外层事务；每次打开文件都会验证哈希链并重放全部 Workspace 投影。带
Anchor 运行时，排序后的全 Workspace Journal Head Vector 同事务写入仓库外锚点。

Capture Controller 把严格 Minds Proposal 与 Invocation Receipt 先验证，再与
COMPLETED 审计在同一事务写入 `validated_extractions`，随后用单个批量事务生成
Proposed、Evidence Bound 和 Pending Review。人工 Approve/Reject 使用 Version
CAS，并通过 Proposal Gate 把权威事件与成功 Gate Receipt 同事务提交；Mind 不能
提供 ID 或状态，`modelConfidence` 不会进入 MemoryRecord。

## 冲突准入与纠正（Step 8）

审批 `APPROVE` 不再直接激活。Controller 在存储层的单个 `BEGIN IMMEDIATE`
事务内（`planDomainEvents`）重读记录、查询同 Workspace + 同 ConflictKey 的
Active 集合并做层级 Scope 重叠判断：

- 无矛盾 → `MEMORY_APPROVED`，进入 `active`；
- 有矛盾 → 单个 `CONFLICT_DETECTED` 事件携带 `pending_review → conflicted`
  转换与整组 `MemoryConflict`（1—32 条，按 `proposedMemoryId` 聚合成冲突集）。

冲突集必须由人工用四种动作之一整组裁决（`resolveConflicts`，同样在单事务
内重验证并提交）：

| 动作 | 候选记录 | 旧 Active 记录 | 新记录 |
|---|---|---|---|
| `KEEP_EXISTING` | → `rejected` | 不变 | 无 |
| `SUPERSEDE_EXISTING` | → `active`（人工批准） | 仍活跃者 → `superseded`，`supersededBy` 指向候选 | 无 |
| `MERGE_INTO_NEW` | → `rejected` | → `superseded`，指向新记录 | 人工陈述作为 `manual` SourceEvent 落地，走完整 Proposed → Evidence → Pending → Approved 链，`supersedes` 列出被替代者 |
| `SPLIT_SCOPE` | → `rejected` | → `superseded` | 同 MERGE，但要求显式提供旧记录 Scope 的严格后代 Scope；当前限定冲突集内恰有一条仍活跃记录 |

裁决结果以批量 `CONFLICT_RESOLVED` 事件持久化，Payload 同时携带整组已解决
冲突与 `ConflictResolutionOutcome`（动作、被拒/被激活/被替代 ID、纠正来源
Source ID、理由），因此"为什么产生新记录、依据哪次人工纠正"可完整回放。
`SUPERSEDE_EXISTING` 直接激活已有证据绑定的候选记录本身，而不是另造一条
克隆"纠正记录"——供替代关系由旧记录的 `supersededBy`、冲突表和事件承载；
`MERGE/SPLIT` 才真正新建记录，因为此时人工提供了新的陈述文本，新记录的
证据绑定指向该人工纠正来源。

并发与防线：同一冲突集的两个并发审批由 `BEGIN IMMEDIATE` 序列化，后者在
事务内看到前者的 Active 而转入 `conflicted`（不变量 9）。存储层在每一次
事件追加事务的末尾执行冲突准入断言：任何会留下"两条 Active、同 Key、
Scope 重叠、Claim 不同"的提交都会整体回滚，即使 Controller 存在缺陷。
若裁决会与冲突集之外的 Active 记录产生新矛盾（检测之后才激活的记录），
裁决失败关闭并列出矛盾 ID，由人工先处理对方，这是当前明示的边界。

## Grounded Recall（Step 9，冻结顺序第 10 项）

一次 recall 的完整链路：

```text
requestId 幂等检查（命中 → replayed + 过期注记；身份漂移 → 失败关闭）
  → 完整性门（非 verified 直接拒绝，不装配不落盘）
  → 单事务快照（记忆 + 未解决冲突 + 证据/来源 + 事件日志头）
  → Recall Firewall（active/human_approved/有效期/Scope/证据完整/evidence_overflow）
  → 确定性入选（scope 深度优先，字节预算自声明截断；截断至零 → 失败关闭）
  → 空上下文 → 本地弃答（零调用、规范答案可重算、origin=local_abstention）
  → 非空 → Minds conversation 调用（contextNonce 注入并要求回显）
  → Adapter 诚实规则 + Controller 独立复验（Nonce/引用子集/审计九字段/Workspace）
  → 零引用诚实回复 → origin=mind_abstention；有引用 → origin=mind
  → commitGroundedCompletion：COMPLETED 审计 + 自绑定回执单事务提交
  → 打开时按 interactionId 双向配对校验 + 回执序列连续性 + 弃答重算
```

回执（`grounded_receipts`，只追加）绑定：workspace/scope/askedAt、问题与
上下文与回答摘要、来源三态、interaction/指纹、线程位置指纹、事件日志头
（sequence+digest）、可及记忆总数、入选策略、排除原因直方图与逐条
`activeMemoryVersions`。给定回执与事件日志即可重放"当时应当可见什么、
实际注入了什么"。重放永远标注 `replayed` 并附带按当前投影计算的过期记忆
注记；新鲜提问必须使用新的 requestId。
