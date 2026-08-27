# Continuum Architecture

> status: COLOPHON_MVP_LOCAL_OPERABLE + COLOPHON_SEAL_EXPERIMENTAL_LOCAL_OPERABLE_NOT_PRODUCTION + VERIFIABLE_AGENCY_SLICE_LOCAL_OPERABLE + MINDS_DURABLE_TASK_PATH_LANDED_FIRST_PAID_DELIVERY_LIVE_PATH_PROBED_20260815
> updated: 2026-08-15

## 1. 产品边界

Continuum 负责把来源、生成建议、证据、人工决定、权威记忆、召回上下文和操作回执
组成可重放、可审计的本地连续性系统。Minds 或任意生成 Provider 只产生 Proposal、
Simulation 或自然语言回答，不拥有记忆批准权。SQLite Append-only Memory Event Log
是记忆权威；Schema v10 引入的 `colophon_lineage_events` 是创作谱系权威，Schema
v11 的 `colophon_seal_verifications` 是“某 Bundle 在某外部 Trust Store 与上下文下
得到某报告”的只追加验证观察。投影、FTS5、缓存、Web 页面和 Minds 原生记忆都不是
权威来源。

当前唯一参赛产品主线是 Creator-facing Colophon；Contribution Airlock 作为其内嵌
模型外内核负责有界披露与谱系验证，不构成第二个产品。

ADR-009 已决定用交易对手共同确认、独立透明度锚和 Claim-scoped Disclosure 替换
面向外部的运营方中心信任核心。ADR-010 已先实现可运行的实验 JSON/Ed25519 Profile、
离线 CLI 和本地导入路径，以便基于真实代码审查；具名密码学与实现审查仍未执行。
当前本地 Journal Anchor 和 Gate 继续承担内部权威/授权职责，不能被描述为
Counterparty Signature、Independent Transparency Receipt 或生产 Seal。

本仓库是独立产品边界。正式文件不得以路径、链接、Submodule、`file:`／`link:`
依赖或运行时读取到达任何外部仓库。

## 2. 组件与当前状态

| component | class | status | responsibility |
|---|---|---|---|
| `packages/memory-kernel` | REQUIRED | UNIT_VERIFIED | 严格 JSON、Canonical JSON、SHA-256、事件摘要与哈希链 |
| `packages/contracts` | REQUIRED | UNIT_VERIFIED | Source／Proposal／Memory／Grounding／Simulation／Principal／Receipt 等 Zod 合同 |
| `packages/colophon` | REQUIRED | UNIT_VERIFIED | Artifact/Capsule/Context 摘要、私有上下文单调收窄、谱系状态机、重放与 recall 分类；无网络/Key/SQLite |
| `packages/colophon-seal` | REQUIRED_EXPERIMENTAL | LOCAL_OPERABLE_NOT_PRODUCTION | 实验 Canonical Claim、域分离 Commitment、Ed25519 证据、角色策略、Merkle/Checkpoint、签名 Receipt/Status、纯数据 Bundle 与逐属性 Verifier；无网络/SQLite/私钥持久化 |
| `packages/continuum-memory-domain` | REQUIRED | UNIT_VERIFIED | 证据绑定、状态机、冲突候选、召回防火墙、诚实和入选规则 |
| `packages/storage-sqlite` | REQUIRED | INTEGRATED | Schema v14 记忆/Colophon 权威、Seal 验证观察、独立 Workspace 操作者绑定、审计／回执、Personal Trust Lens explanation、Workspace-scoped agency 投影、事务、重放、完整性和 Anchor 绑定准入 |
| `packages/minds-adapter` | FOUNDATIONAL | CONTRACT_VERIFIED | 第一方 HTTP/Broker Transport、Alias、隐私出站、持久准入、固定操作短期授权、预算、回复恢复与严格输出验证 |
| `packages/bazaar-trust-lens` | BENEFICIAL | LOCAL_OPERABLE_READONLY_CATALOG_VERIFIED | 公开 Bazaar 的只读候选能力尽调、证据分层、独立报告与本地 delta；不进入记忆权威或 Equip 路径 |
| `packages/controller` | REQUIRED | INTEGRATED | Capture、审阅／裁决、Grounded Recall、Colophon/Seal 模型外计划与 human-only Gate、Continue Work、Attention、Promotion、Live Gates，以及选择性上下文的 Personal Trust Lens 编排／重放 |
| `packages/agency` | REQUIRED | UNIT_VERIFIED | 确定性智能体引擎：约束图、上下文编译、计划推导、授权解析、影响传播、双向可靠性 |
| `packages/reconciliation` | FOUNDATIONAL | UNIT_VERIFIED | 用量对账与原生记忆置换观测的本地半环 |
| `apps/api` | REQUIRED | LOCAL_OPERABLE | 127.0.0.1 HTTP 组合入口；Colophon preview/prepare/execute 零 Minds；Seal verify 只读、导入经精确确认且列表不返回 Bundle/Trust Key；公开 Trust Lens 永远可用；唯一付费路径是耐久 Minds 任务 `/minds-tasks/prepare` → `/minds-tasks/confirm`（八个 task variant，详见 §6），旧 `/trust-lens/explain` 固定 410 `paid_path_moved`；API 进程不持有 Key；信号驱动优雅停机 |
| `apps/web` | REQUIRED | LOCAL_OPERABLE | Creator Colophon Page + Seal Laboratory + Continuity Desk；真实本地 API、精确确认、Provider unknown、实验 Profile 与法律 claim 边界持续可见 |
| `apps/colophon-verifier` | REQUIRED_EXPERIMENTAL | LOCAL_OPERABLE_NOT_INDEPENDENT_IMPLEMENTATION | 无网络/私钥/SQLite 的分离 CLI，精确 canonical file + 外部 Trust Store；复用同一核心，只提供进程边界 |
| `apps/desktop` | REQUIRED（桌面落地目标） | LOCAL_OPERABLE | `Continuum.app` 薄壳启动器：读取非秘密身份记录，启动/打开/停止本地面；不读秘密、不复制数据 |
| `apps/worker` | REQUIRED | OPERABLE | 常驻扫描进程（bin + SIGTERM 优雅停机，真实 spawn 测试断言）：确定性 pass、latch 停止、最小间隔、错误上报不抛出；Journal Anchor 必填；只经门写入 |
| deployment/operations | REQUIRED_FOR_PRODUCTION | NOT_IMPLEMENTED | 认证、服务管理、持久卷、监控、告警、升级、回滚 |

## 3. 权威数据流

### Capture-to-Memory

```text
SourceEvent
  -> 出站清单与明确同意
  -> Minds/Provider Proposal
  -> Adapter 深度验证（ID、Quote、UTF-16 Offset、去重、禁止 Simulation）
  -> 原子 COMPLETED Audit + Validated Extraction
  -> Memory Proposed
  -> Evidence Bound
  -> Pending Review
  -> Human Gate Decision
  -> Active / Rejected / Conflicted
  -> Conflict Resolution（KEEP / SUPERSEDE / MERGE / SPLIT）
```

模型不能直接生成 Active。纠正写成新的 manual Source 和关联事件，不改写历史事件。

### Grounded Recall

```text
Workspace + Scope + Question + Request ID
  -> 单事务权威快照
  -> Recall Firewall 与确定性字节预算
  -> Context Nonce + 精确 Egress Manifest
  -> 本地弃答，或 Minds 回答
  -> Adapter + Controller 双层 Nonce／引用／诚实复验
  -> 原子 COMPLETED Audit + Grounded Receipt
  -> 精确重放
```

Workspace 不匹配的记忆既不能入选，也不能让另一个 Workspace 命中重放。

### Continuum Colophon

```text
Creator project + initial Artifact
  -> Capsule preview（0 authority writes / 0 Minds calls）
  -> Policy-constrained Context Minimization
  -> 用户手动复制精确 Capsule 并在 Provider 外完成交接
  -> 人工 attestation + 服务端展示摘要确认
  -> capsule_approved + Disclosure Receipt + Gate Receipt（同事务）
  -> 人工粘贴观察到的 Mind 输出（operator_attested）
  -> contributed + controller-derived + Gate Receipt（同事务）
  -> Creator approve / dispute / publication observation
  -> boundary_changed 时只暂停未来 handoff，保留旧谱系并要求复核
  -> 可选 zero_lineage_context recall reconciliation（非权威）
```

父→子 Capsule 对非公开 `creator_context` 只允许保留原摘要或带排除理由地减少；
Controller 在形成可复制预览前检查，Reducer/Replay 再次检查。人工交接 Receipt 固定
`retention_status=provider_unknown`、`propagation_status=unknown` 和
`lease_enforcement=not_enforceable_externally`。Colophon 只声明机器可验证的已观察
贡献谱系，不认证法律作者身份，也不把页面按钮解释成自动发送或发布。

### Colophon Seal 实验 Trust Core（本地已实现，生产未批准）

```text
Minds / message boundary
  -> Controller Observation（只声明观察边界）
  -> Canonical Claim
  -> [experimental local] 每个有资格 Human Steward 对同一摘要分别签名
  -> [experimental local] Private Per-work Append-only Tree
  -> [experimental local] signed Work Checkpoint / Receipt schema
  -> [algorithm implemented; no live service] external Transparency / Witness / Monitor input
  -> [experimental local] Supersession / Status Snapshot
  -> Claim Compiler + Proof Airlock + Audience Binding
  -> pure-data .colophon-seal
  -> process-separated Verifier + separately supplied Trust Store
  -> presentation-only Colophon Page
```

实验实现不以签名数量评分，而按 Claim 所要求的精确角色／主体集合计算 A0—A4；使用
单独提供的 Ed25519 公开 Trust Store，并逐项输出 PASS/FAIL/PARTIAL/STALE/NOT_PROVEN。
ADR-011 再把非等价 N0—N3、缺陷保证 D0—D4、Verifier 信任独立性 T0—T3 与
`none/design/implementation` 审查轴分开。Bundle 外的固定 policy digest 和
Witness/Anchor/Monitor Receipt 可以建立 N2/N3 算法结果；完整 protected anchor
payload、控制边界去重、Checkpoint lifecycle 与分歧 quarantine 都由代码验证。当前
机器语料、朴素 Oracle、P1—P8 和结构 fuzz 支撑 D2；CLI/API 共享核心所以保持 T0，
所有外部使用门因审查/T2/D4/key-status 等真实缺口保持关闭。
WebAuthn 只证明
已登记凭据对 challenge 完成断言，Credential control、Account identity 和 Legal
identity 必须分栏。RFC 9943 的单 Issuer Statement、WebAuthn Assertion 与多方共同确认
如何映射，尚需独立审查；当前实验 Profile 不是 COSE/SCITT/WebAuthn Profile。

Claim Compiler 继续保留 ADR-008 的隐私价值：用户选择要证明的声明，系统自动包含
全部必要签名、外部收据、负面状态、限制和泄漏报告，不能手选有利事件。单文件 HTML
是展示产物，不是唯一 Verifier。实际离线入口是 `apps/colophon-verifier`，但它与核心
共享同一实现，不能冒充跨实现验证或独立审查。完整规范见
`docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md`，当前保证程序见
`docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md`。

### Continue Work 与 Simulation Promotion

```text
Creative Slice
  -> Stub / Mind / Stateless Provider
  -> 本地引用和 Provider Taint 复验
  -> Proposal Gate
  -> append-only Simulation Record + Gate Receipt
  -> 人工选择 concept
  -> Promotion Gate
  -> 原子 manual Source + Proposed + Evidence Bound + Pending Review
```

Promotion 是“采用为待审候选”，不是把生成内容直接批准为权威。

### Bazaar Trust Lens（独立候选观察面）

```text
Public Bazaar GET（无 Key）
  -> bounded normalization（目录文本是不可信数据）
  -> deterministic capability profile + blast radius + signals
  -> Candidate Capability Report（observed / inferred / unknown）
       -> text / JSON / script-free HTML
       -> observable-surface fingerprint
       -> 两份本地报告的 explicit delta
```

该数据流与 `Minds Adapter → Controller → SQLite authority` 完全分离：不读 Builder
API Key、不发送消息、不 Equip、不自动 Block，也不写权威数据库。Catalog tier、
provider label 与 `NONE_OBSERVED` 都不能升格为安全、官方身份或能力不存在。

Personal Trust Lens 在组合层增加一条可选支路，但不污染上述公开包：

```text
冻结的确定性报告
  + 所有者主动选择的 active human-approved 记忆
  + 本次 operator statements
  + 问题
  -> prepare：payload / presentation 两个 SHA-256，零 Cognition
  -> 所有者查看精确内容并最终确认
  -> explanation Minds task（可选、一次调用）
  -> 固定 schema + evidence/context 引用验证
  -> COMPLETED audit + trust_lens_explanations（SQLite v8 单事务）
  -> requestId 精确回放；记忆变化时标记 stale，不改写历史解释
```

Minds 个性化解释只消费冻结的报告投影并生成解释性 Proposal，不能改写报告、审批
记忆或调用 Equip。没有凭据或 live preflight 未通过时，这条支路关闭，公开报告继续
工作。

## 3.5 可验证智能体回路（v6）

```text
声明（意图／约束／决策／计划／授权）
  -> agency.declare 经同一道门 + 确认哈希
  -> agency_events（完整记录快照）+ 派生 impact_edges + gate_receipt（同事务）
  -> 约束图解析（scope／主体／能力前缀匹配，上限只收紧）
  -> Context Compiler（排除 superseded／越界／已拒记录，并登记排除原因）
  -> Planning（done_verified 需绑定验证记录；缺口区分 absent／gated）
  -> action.request（effectKey 占用检查）
  -> executeAction：
       1) beginActionAttempt（先于效果，唯一无回执的动作事件）
       2) adapter.execute（真实效果）
       3) adapter.verify（独立读回路径）
       4) settled + OutcomeObservation + gate_receipt（同事务）
  -> Impact Graph
  -> 纠正发生时：traverseImpact -> RepairProposal（只提出，不自动修改）
  -> 双向 CapabilityReliability（拒绝与失败同等计数）
```

Policy 现在读取存储事实：`PolicyDecision.policyContext` 绑定当轮约束集与授权的
精确切片哈希。执行时按**当前**权威重新推导——切片变化即 `void_stale`；切片未变
却推导不出同一决定则属篡改，硬失败。

`completion_unknown` 即使读回一致也不升格为成功：一致的读回可能是上一次尝试的
产物，把它当成功正是重试变成重复发送的原因。

### 3.6 自主后续准备（R3 W4，A11）

```text
人类一次性授权：action.request(creation.followup.prepare, { scopePath })  ← CONFIRM_REQUIRED，人工确认
  -> action_state authorized（耐久意图，重启不丢）
依赖任务结算 -> 卡片派生 ready + advancedBy.settledAt
  -> dueAt = settledAt + grace（由权威推导；注入时钟决定「何时」）
  -> API 进程内 pass（轮询派生投影，非调度器）在到期时以服务主体 svc_…102 执行：
       compileActionExecution -> decide（preparation 域 + none approver -> ALLOW；
       DelegationGrant 包含 + 约束只收紧）-> executeAction：
         started（先于效果）-> 适配器用当前权威解析 bindings/brief -> 同一 confirm-time Prepare
         -> 独立读回进程内挑战 -> settled_succeeded + OutcomeObservation（同事务）
         -> notifyOwner -> attention.effect-notice 卡片
  -> GET /minds-tasks/prepared?requestId= -> 人类在标准确认面确认（唯一可能花费的一步）
撤销 grant／声明约束 -> 到期执行被拒绝为 rejected_forbidden，动作保持 authorized，治理变化前不重试
```

`preparation` 是唯一允许服务主体自主执行的非模拟效果域（不变量 80）；`action.request` 仍是人类专属。

### 3.7 行为连续性核心（Phase G2，2026-08-27）

「结果 → 记忆变化 → 行为改变 → 可解释的后果」由四个对象承载，全部落在 `apps/api/src/continuity/`，不改权威 schema、不改 Runner：

- **Constraint（边界）**＝一条经人工批准的记忆记录（硬：`constraint`／`mistake`；软：`preference`；范围＝`scopePath`；有效期＝`validUntil`；替换＝`supersedes`／`supersededBy`）加 sidecar 出处元数据（来源、纠正序号）。纯解析器 `resolver.ts` 在每次 prepare 时给出治理集（applied／suppressed 及原因），并经 egress 候选的 `governing` 字段交给 Studio，只绑定被应用的边界。
- **Outcome（结果）**：任务结算后由连续性 pass 生成；硬边界的禁用短语在生成后被机器校验（INV-5）：stub 引擎最多重生成一次，仍违反则 `blocked`——结果路由拒绝返回草稿，卡片派生过滤被阻断的任务与模拟。正常结果携带「由哪条边界塑形」的出处（D5 芯片）。
- **Proposal（提案）**：从已结算 Outcome 出发，对下游工作线提出「为什么是它／为什么是现在／依赖什么／值得注意的原因／成本（0 消耗、1 注意力项）」；默认弃权（INV-2）并记录 Abstention 原因。验证器**没有记忆参数**（INV-1）：只有 Authorization 对象能让提案自动批准。拒绝提案可附理由 → 候选**边界**（永不成为许可，INV-3）→ 一次确认写入 → 后续 pass 对该工作线弃权（`suppressing_constraint`）。
- **Authorization（授权）**：范围、类（prepare／send）、有效期、每日上限、即时撤销；`prepare` 类授权在 W4 通道上落地为该工作线的 standing `action.request` 与服务主体的 DelegationGrant，后续准备 pass 只对存在有效 G2 授权的工作线运行——撤销即停。`send` 类只登记，永不自动批准。

存储：追加式 sidecar SQLite（`continuum-continuity.sqlite`，0600，`CONTINUUM_CONTINUITY_STORE_PATH`），表 `constraint_meta / outcomes / resolutions / proposal_events / abstentions / authorization_events`。API：`GET /continuity`（快照含每条工作线的解析结果）、`/continuity/constraints*`、`/continuity/proposals/:id/{approve,decline}`、`/continuity/authorizations*`；`/api/health` 增加 `state / queues / lastRestartAt`。Studio：Today 注意力预算 3、待确认折成一张卡、提案卡；Memory 边界区；结果出处芯片与阻断拒绝面；授权抽屉（锁按钮）。不变量 INV-1…INV-5 见 `docs/INVARIANTS.md` 81–85；可执行彩排 `apps/api/test/continuity-core-story.test.ts`（含 SIGTERM 重启）。

## 4. Principal Gate

Gate 的三个阶段具有独立且相互绑定的摘要：

1. `compile` 把 Capability、Principal、Workspace、目标、证据和精确输入编译为
   Proposal；
2. `decide` 从注册表、污点、批准者、可逆性、TTL 和持久限速重新推导决定；
3. `execute` 重新读取事实、重算污点、验证 Proposal／Decision／Execution 输入摘要、
   时间因果、确认人、渲染上下文哈希与 CAS 新鲜度，再执行明确 dispatch。

审阅／冲突的权威事件批和成功 Gate Receipt 位于同一最外层 SQLite 事务；嵌套存储
操作使用 Savepoint。Simulation、Attention、Promotion 与 Introduce 也使用相应的
原子存储组合，不允许“效果成功、成功回执丢失”。失败回执独立追加并保留原因摘要。

规则 Worker 不是任意写入主体。`attention.emit` 必须由已注册的 ruleId／version
确定性推导完全相同的 Card；规则内容或版本漂移会作废执行。

## 5. SQLite v14、重放与外部日志头锚点

主库保存：

- `memory_events`：权威记忆事件链；
- `colophon_lineage_events`（v10）：按 Project 形成摘要链、按全库 sequence 连续追加
  的创作谱系权威；`colophon_projects` 是从该日志重建的 Workspace-scoped 投影；
- `colophon_seal_verifications`（v11）：只追加保存完整纯数据 Bundle、实验验证报告、
  Trust Store ID/Digest 和验证上下文；不保存外部 Trust Store 公钥集合或私钥，也不
  修改 `colophon_projects`；
- `journal_anchor_bindings`（v12）：只追加记录显式建立或替换外部 Anchor 的决定；
  一旦存在绑定，任何省略匹配 Anchor 的写入打开都失败关闭；
- Current／Evidence／Conflict／FTS5：从事件重建的投影；
- `mind_audit_events`、`grounded_receipts`、`gate_receipts`、
  `simulation_records`、`attention_events`：追加证据；
- `minds_principal_bindings`（v5）：座席常设关系的追加记录——Mind、
  Workspace、操作者、任务别名、introduce tenet 摘要与哈希（证据等级区分
  audited_interaction / operator_attested）、协议/策略/清单版本、允许出站
  范围；每席位版本连续且 supersession 链在开库时校验；
- `rate_limit_consumptions`：可信时钟每日预算账本；
- `continuum_instance`：不可变数据库实例身份；
- `agency_events` + `agency_records`（v6；v9 将投影主键改为
  `(workspace_id, record_id)`）：意图／约束／决策／目标／任务／授权／
  修复提案／能力缺口／获取候选的只追加声明日志与最新快照投影；
- `action_events` + `action_state`（v6）：真实动作生命周期与状态机投影，effectKey
  同时只允许一个未结算动作；
- `outcome_observations`（v6）：独立读回验证记录，与成功结算双向配对；
- `impact_edges`（v6）：依赖图，用于纠正传播；
- `delegation_uses`（v7）：在真实效果前原子预留授权使用次数，阻止并发绕过
  `maxUses`；
- `trust_lens_explanations`（v8）：完整上下文、结构化非权威解释和调用收据的
  digest-bound 只追加记录；每行与一条 `COMPLETED explanation` 审计双向配对；
- `workspace_operator_bindings`（v13）：独立于 Minds 座席的 Workspace 操作者
  只追加绑定链；live 对已于 2026-08-11 由 v12 干净切换建立（旧对按原字节归档）；
- `minds_task_preparations`、`minds_task_control_events`、
  `minds_task_notification_events`、`minds_operational_results`（v14）：耐久
  Minds 任务的不可变已确认 Preparation、append-only 暂停/继续/再检查控制事件、
  终态通知 outbox 与操作性结果，并为 durable-task creation 引用增加
  impact-lineage 开库不变量（v13 兼容读 + 显式 v13→v14 迁移）；
- Colophon 每个 proposal 的完整有序事件批次与一条成功、capability-matched Gate
  Receipt 双向配对；多事件贡献和边界变化不允许部分提交。

开库校验对 v6 表执行完整状态机重放：动作事件按 `ACTION_TRANSITIONS` 逐条验证
合法前驱、尝试序号与投影一致性；成功结算与观察记录双向配对；除 `started` 外
每个动作事件与每条 agency 事件都必须存在成功 gate receipt（`started` 先于效果
写入，其回执尚不可知，被中断的尝试合法地留下它）。

打开数据库时先做 Schema、摘要、序列、配对、投影与全 Workspace Replay 校验；失败
进入 `READ_ONLY_INTEGRITY_FAILURE`。带锚点运行时，主库使用 rollback journal，
通过 ATTACH 把主库事务与仓库外锚点更新组合为同文件系统原子提交。锚点保存排序后的
Workspace Head Vector、摘要和只追加 Checkpoint。首次 bootstrap 必须显式声明已经有
验证过的恢复基线；以后缺锚、实例不匹配、Head 倒退或向量不符都失败关闭。

当前 v5 Anchor 载荷覆盖 Schema v14 的全部已登记 authority journals，包括独立
Workspace 操作者绑定与耐久 Minds 任务权威；v1—v4 Anchor 按各自较窄范围如实上报，
不能被描述成当前全覆盖。该设计不抵抗能同时替换主库与
Anchor 的管理员，也不是远程 WORM。跨设备恢复依赖 `BACKUP_MANIFEST.md` 中的验证
快照。

## 6. API 与外部效果边界

API 强制绑定 `127.0.0.1`。完整 Host 必须是 `127.0.0.1`、`localhost` 或 `[::1]`
及合法端口；Mutation 还要求同源 HTTP Origin 和 `application/json`。状态响应不暴露
绝对数据库／锚点路径、完整错误原因或凭据。Web 的确认摘要由服务端渲染事实计算，
客户端不能自行声明已确认另一个操作。

`GET /api/capabilities` 把生成式能力目录（含推导风险等级、是否需人工确认、
预期持久记录、幂等与失败恢复声明、Mind 可否请求）提供给人类界面——人类前端与
Mind 座席读取同一份目录并走同一道门；`GET /api/workspaces/:id/binding` 展示
持久化的座席绑定。二者均为只读。

Colophon 的 Workspace-scoped API 只提供本地 list/detail/events、Capsule preview、
prepare 和 execute。preview 不写权威；prepare 的计划只驻留有界内存，重启或过期后
必须重做；execute 重验 Workspace、展示摘要、TTL 和最新 project slice。该路径没有
Minds Transport、自动 Circle、发布、Equip 或 Cognition 消耗。

API main 主动删除继承的旧 Minds Key 环境变量，真实调用只能经原生 Secret Broker。
自 2026-08-13 起，唯一付费路径是耐久 Minds 任务协议：
`/minds-tasks/prepare`（零权威写入、零任务正文外发、challenge 仅驻内存）→
`/minds-tasks/confirm`（服务端重演并逐摘要重验后，同一事务建立不可变
Preparation + Action + 原始 Gate receipt，202 返回 `taskId = actionId`）→
API 进程内 `MindsTaskRunner`（启动扫描 + 响应后唤醒；恢复优先于新发送；
原子 STARTED-before-POST；应用侧 at-most-once `message.send`；此后 GET-only
恢复；八个 task variant 各自的原子 finalizer 在一个事务里写领域权威、审计、
settled Action、Observation 与通知 outbox）→ Task Inbox 投影。旧同步
`/trust-lens/explain` 固定 410；旧 CLI 直发子命令固定回答 `paid_path_moved`；
静态门禁 `tests/minds-single-sender.test.ts` 强制生产源码恰好一个
`sendMessage` 调用点（Runner）。付费尝试上限默认 0（`PAID_MINDS_DISABLED`），
由 `CONTINUUM_MINDS_PAID_ATTEMPT_CAP`（0–8）显式配置并逐 Preparation 记录。
桌面启动器（`apps/desktop/launcher-template.zsh`）是该变量跨 `env -i` 的唯一
携带者：校验 0–8、非法值失败关闭，并连同 `HOME` 一起传入双击启动的 API 进程
（Broker Socket 因此可解析）。

发送与结算之间的崩溃由耐久状态恢复：`STARTED` 落盘即永久禁止该 effect key 的
第二次 POST，重启后 Runner 只做 GET 归属与幂等 finalizer（崩溃矩阵由
`pnpm smoke:minds-task` 以假 Broker 全程验证）。长期未知进入 attention/
熔断/24 小时 horizon 语义；`check-once` 是 horizon 后唯一的有界继续手段。

桌面启动器 `Continuum.app` 不读取秘密，因此默认只启动上述无消耗公开面并打开
浏览器；拒绝停止端口上非 Continuum API 的进程；Store 完整性非 verified 时
先警告再打开。Transport 对幂等 GET 允许单次有界连接级重试；POST 一律不做
连接级重试（重置后的重试可能重复发送与重复计费）。

Codex／Claude Code、CLI 与本地 API 共用 ADR-007 的独立本机 Broker，不复用进程环境
Key。Keychain 只授权签名 Broker；调用方只经 `0600` Unix Socket 选择编译期
provider/operation。六项 GET 只能走 read lane；`conversation.create` 与
`message.send` 只能走 external-effect lane，并要求 Adapter 在持久 STARTED 与完整
准入后生成的短期、参数摘要绑定票据。MCP annotation 只是提示，安全执行边界是
Keychain ACL、双 lane、票据、固定 URL/body 模板、拒绝重定向和响应降敏。Shell
`minds` 兼容入口仍只开放已登记的只读 operation；旧的
`with-minds-keychain <任意进程>` 注入模型保持禁止。

## 7. 启动与恢复顺序

```text
解析绝对配置
  -> 确认数据库与锚点身份
  -> Schema migration（仅受支持版本）
  -> 内部完整性与逐 Workspace Replay
  -> 外部 Journal Head Verify
  -> API/CLI 接受操作
  -> 停止并关闭 SQLite
  -> 重开时重复全部验证
```

生产部署、远程认证、常驻 Worker、多写入者协调和灾难恢复仍是后续阶段，不能从本地
切片推断为已完成。
