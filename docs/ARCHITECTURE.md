# Continuum Architecture

> status: VERIFIABLE_AGENCY_SLICE_LOCAL_OPERABLE
> updated: 2026-08-08

## 1. 产品边界

Continuum 负责把来源、生成建议、证据、人工决定、权威记忆、召回上下文和操作回执
组成可重放、可审计的本地连续性系统。Minds 或任意生成 Provider 只产生 Proposal、
Simulation 或自然语言回答，不拥有记忆批准权。SQLite Append-only Memory Event Log
是权威记录；投影、FTS5、缓存、Web 页面和 Minds 原生记忆都不是权威来源。

本仓库是独立产品边界。正式文件不得以路径、链接、Submodule、`file:`／`link:`
依赖或运行时读取到达任何外部仓库。

## 2. 组件与当前状态

| component | class | status | responsibility |
|---|---|---|---|
| `packages/memory-kernel` | REQUIRED | UNIT_VERIFIED | 严格 JSON、Canonical JSON、SHA-256、事件摘要与哈希链 |
| `packages/contracts` | REQUIRED | UNIT_VERIFIED | Source／Proposal／Memory／Grounding／Simulation／Principal／Receipt 等 Zod 合同 |
| `packages/continuum-memory-domain` | REQUIRED | UNIT_VERIFIED | 证据绑定、状态机、冲突候选、召回防火墙、诚实和入选规则 |
| `packages/storage-sqlite` | REQUIRED | INTEGRATED | Schema v7 权威事件、审计／回执、agency／action／observation／impact 日志、投影、事务、重放、完整性和日志头锚点 |
| `packages/minds-adapter` | FOUNDATIONAL | CONTRACT_VERIFIED | 第一方 HTTP Transport、Alias、隐私出站、预算、回复恢复与严格输出验证 |
| `packages/controller` | REQUIRED | INTEGRATED | Capture、审阅／裁决、Grounded Recall、Gate、Continue Work、Attention、Promotion、Live Gates |
| `packages/agency` | REQUIRED | UNIT_VERIFIED | 确定性智能体引擎：约束图、上下文编译、计划推导、授权解析、影响传播、双向可靠性 |
| `packages/reconciliation` | FOUNDATIONAL | UNIT_VERIFIED | 用量对账与原生记忆置换观测的本地半环 |
| `apps/api` | REQUIRED | LOCAL_OPERABLE | 127.0.0.1 HTTP 组合入口；不提供 Cognition 消耗接口；信号驱动优雅停机 |
| `apps/web` | REQUIRED | LOCAL_OPERABLE | Continuity Desk：事件/意图驱动的连续性工作台；按钮自述来自共享能力目录 |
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

## 5. SQLite v7、重放与外部日志头锚点

主库保存：

- `memory_events`：权威记忆事件链；
- Current／Evidence／Conflict／FTS5：从事件重建的投影；
- `mind_audit_events`、`grounded_receipts`、`gate_receipts`、
  `simulation_records`、`attention_events`：追加证据；
- `minds_principal_bindings`（v5）：座席常设关系的追加记录——Mind、
  Workspace、操作者、任务别名、introduce tenet 摘要与哈希（证据等级区分
  audited_interaction / operator_attested）、协议/策略/清单版本、允许出站
  范围；每席位版本连续且 supersession 链在开库时校验；
- `rate_limit_consumptions`：可信时钟每日预算账本；
- `continuum_instance`：不可变数据库实例身份；
- `agency_events` + `agency_records`（v6）：意图／约束／决策／目标／任务／授权／
  修复提案／能力缺口／获取候选的只追加声明日志与最新快照投影；
- `action_events` + `action_state`（v6）：真实动作生命周期与状态机投影，effectKey
  同时只允许一个未结算动作；
- `outcome_observations`（v6）：独立读回验证记录，与成功结算双向配对；
- `impact_edges`（v6）：依赖图，用于纠正传播。

开库校验对 v6 表执行完整状态机重放：动作事件按 `ACTION_TRANSITIONS` 逐条验证
合法前驱、尝试序号与投影一致性；成功结算与观察记录双向配对；除 `started` 外
每个动作事件与每条 agency 事件都必须存在成功 gate receipt（`started` 先于效果
写入，其回执尚不可知，被中断的尝试合法地留下它）。

打开数据库时先做 Schema、摘要、序列、配对、投影与全 Workspace Replay 校验；失败
进入 `READ_ONLY_INTEGRITY_FAILURE`。带锚点运行时，主库使用 rollback journal，
通过 ATTACH 把主库事务与仓库外锚点更新组合为同文件系统原子提交。锚点保存排序后的
Workspace Head Vector、摘要和只追加 Checkpoint。首次 bootstrap 必须显式声明已经有
验证过的恢复基线；以后缺锚、实例不匹配、Head 倒退或向量不符都失败关闭。

该设计只声称保护 Memory Journal Head，不声称覆盖全部辅助表或抵抗能同时替换两个
文件的管理员。跨设备恢复依赖 `BACKUP_MANIFEST.md` 中的验证快照。

## 6. API 与外部效果边界

API 强制绑定 `127.0.0.1`。完整 Host 必须是 `127.0.0.1`、`localhost` 或 `[::1]`
及合法端口；Mutation 还要求同源 HTTP Origin 和 `application/json`。状态响应不暴露
绝对数据库／锚点路径、完整错误原因或凭据。Web 的确认摘要由服务端渲染事实计算，
客户端不能自行声明已确认另一个操作。

`GET /api/capabilities` 把生成式能力目录（含推导风险等级、是否需人工确认、
预期持久记录、幂等与失败恢复声明、Mind 可否请求）提供给人类界面——人类前端与
Mind 座席读取同一份目录并走同一道门；`GET /api/workspaces/:id/binding` 展示
持久化的座席绑定。二者均为只读。

API 不读取 Minds Key，也没有真实 Minds 调用路由。唯一网络调用入口是
`scripts/live-minds.ts`，需要显式 Cognition 同意；涉及记忆出站时还需绑定精确
Payload SHA-256 的第二份同意。

桌面启动器 `Continuum.app` 继承同一边界：它只启动上述无消耗 API 面并打开
浏览器；拒绝停止端口上非 Continuum API 的进程；Store 完整性非 verified 时
先警告再打开。Transport 对幂等 GET 允许单次有界连接级重试；POST 一律不做
连接级重试（重置后的重试可能重复发送与重复计费）。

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
