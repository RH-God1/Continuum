# Continuum Reliable Minds Task Recovery and User Control Design

> document_id: CONTINUUM-MINDS-PRODUCT-RECOVERY-DESIGN-20260812
> status: TECHNICALLY_CONFIRMED_UNDER_DELEGATED_JUDGMENT_READY_FOR_GATE_0
> approved_at: 2026-08-12
> implementation_status: NOT_STARTED
> external_effects_authorized_by_this_document: NONE
> independent_review: not_performed

## 1. 目的

本设计修复 Continuum 最影响真实使用的产品断点：需要付费的 Minds 工作目前表现为一个长时间占用前台的同步命令；一旦等待超时、进程退出或读取回复失败，用户很难知道任务是否仍在运行、是否已经花费、如何恢复，以及最终结果在哪里。

目标不是让 Minds 成为 Continuum 的新权威，也不是通过自动重试掩盖不确定性。目标是把已有的 Action Plane、Gate、Minds Audit、Broker 和各任务结果表连成一条耐久、可恢复、可解释、可由用户控制的任务路径。

## 2. 当前证据基线与问题校正

截至设计形成时，当前仓库证据为：

- 本次规格复核开始时，Git 基线是干净的 `main`，提交 `841fcc35574caec6b0345b4f37005828bdf7402c`。
- 规格初版提交前，根门 `CI=true corepack pnpm check` 实际通过 801 项测试；这只证明当时已有门禁覆盖，不证明本设计已经实现。规格修订后的结果必须重新运行并单独记录。
- 提交 `4ca836a` 已修复一次付费等待期间的暂态 history GET 失败，并有一次 explanation 在约 79 秒后带内完成的真实证据。
- 现有实现仍没有可供所有任务复用的持久恢复循环、任务收件箱、暂停／继续控制与通用最终结算。
- 当前悬空动作提示生成 `--acknowledge-dangling=<id>`，而 CLI 解析器只接受 `--acknowledge-dangling <id>`；这是可复现的操作路径缺陷。
- 当前 `--consent-memory-egress` 是宽泛布尔门。最终外发清单可能在该门已经给出后才展示，不能证明用户确认了将要发送的精确字节。
- `/` 与 `/evaluation` 的重叠来自当前父子 scope 匹配规则，并非已证实的跨 Workspace 数据泄漏；但把父 scope 自动放进付费外发上下文不符合最小披露和可预期性。
- Web 目前只有 Personal Trust Lens 的真实付费入口较完整；Capture、Grounded Recall 和其他核心路径仍主要依赖 CLI。
- 当前 Minds 传输合同实际包含 `capture`、`conversation`、`creation`、`explanation`、`followup`、`probe` 六个 task；其中 explanation 和 followup 各有两个不同结果合同，实施必须覆盖八个 task variant，不能把它们误压缩成“四类任务”。
- 当前独立 `apps/worker` 明确是无网络、无 Key、零 Cognition 的注意力扫描器；让它承担 Minds 发送会扩大秘密与网络信任边界，违背现有产品边界。
- 当前 Direct 与 Broker transport 都会对非幂等的 `message.send` 409 做重试；Provider 的公开 `sendMessage` 接口没有文档化的调用方幂等键，因此该重试可能重复扣费或重复消息，必须在异步化前移除。
- 当前 `data/live/continuum.sqlite` 实测为 `0600`，而 checkout、`data` 与 `data/live` 为不可由 group/world 写入的 `0755`。因此初版“所有父目录必须 0700”的门会错误阻断真实环境，已修正为：权威文件不可被 group/world 访问、目录不可被 group/world 写入、路径不得经符号链接；普通只读／遍历权限不是失败条件。

因此，本设计以 34/100 评测中的真实可用性失败为主问题，同时保留当前已成立的安全、审计和权威边界。

## 3. 产品目标

实施完成后，适用的 Minds 任务必须满足：

1. 用户确认后立即得到一个稳定 `taskId`，不需要保持页面或终端前台等待。
2. 未向 Provider 发送前可取消；发送后不伪装成可撤回，只允许暂停本地恢复读取。
3. Continuum 对一个已确认任务最多发出一次非幂等 `message.send` POST；已文档化幂等的 conversation ensure 可在发送标记前执行，任何 `STARTED` 后恢复只允许 GET。
4. 页面关闭不影响任务；API 进程崩溃或退出期间不伪装成仍在后台运行，只有 API 再次启动后才从耐久状态继续恢复。
5. 六个 transport task、八个 task variant 均有任务专用验证与最终结算。
6. 最终结果、Minds 完成审计、Action 结算、Observation 和 Gate 回执形成一个不可出现半完成成功的原子提交。
7. 外发上下文默认只包含精确 scope；父 scope 只能作为未选候选单独展示并由用户逐项加入。
8. Web 提供任务收件箱、未读状态、结果、失败原因和允许操作；终态或需要关注时产生耐久的本地通知记录，主文案使用普通用户语言。
9. 默认每个 Mind 同时最多一个未结算付费任务；长时间未知时打开本地消费安全熔断，阻止系统继续把 Cognition 投入不可交付路径。
10. 自动 GET 恢复不得永久运行：STARTED 满 24 小时仍无可归属结果时，写一次耐久 suspension 与关注通知并停止网络；每次用户“继续检查”最多开放一个 bounded GET cycle。
11. Continue Work 和所有任务卡明确标注真实执行身份；模拟记录保留在清楚标识的延续实验室，不进入 Minds Task Inbox、不冒充外部结果，也不自动提升为权威记忆。
12. 成本和退款只展示实际可证事实，不推导 Provider 没有提供的单次账单或退款结论。
13. 所有本地行为可在假 Provider、一次性数据库和零真实 Cognition 环境下回归。

## 4. 非目标

本轮不包括：

- 把 Minds 回复提升为记忆权威或自动批准记忆。
- 承诺 Provider 支持取消已发送请求。
- 在没有 Provider 单次计费证据时显示伪造的精确成本。
- 自动重发任何处于 `STARTED` 或效果未知状态的 POST。
- 宣称 Provider 支持 `message.send` 恰好一次、调用方幂等键或逐笔计费字段；当前公开合同没有提供这些保证。
- 真实付款、Equip、Circle、消息发送、公开发布、部署或 Keychain ACL 变更。
- 在普通实现过程中原地迁移 live SQLite／Anchor 对。
- 使用真实私人数据作为测试夹具。
- 以本设计替代 Secret Broker 或把 API Key 暴露给应用、CLI、环境变量、日志或仓库。
- 声称生产 SLA、Provider 退款保证或 `LANDED`。
- 把现有无网络 Worker 改造成读取秘密或调用 Provider 的进程。
- 在第一版本引入 SSE、外部队列、多进程调度或第二套任务状态权威。

## 5. 方案选择

### 5.1 最终选择：复用 Action Plane

现有 Action Plane 继续作为用户批准动作的唯一生命周期权威。Minds Audit 记录 Provider 交互事实，各任务结果表保存验证后的领域结果，Task Inbox 只是这些权威记录的可重建投影。

不新增第二套 `minds_jobs` 生命周期状态机。新增的持久记录仅承担 Action 当前无法安全承载的精确外发准备内容、恢复控制观察和本地通知投递；它们都不能改变 Action 或领域结果的权威状态。

### 5.2 被拒绝的替代方案

- 仅修 CLI 超时和参数：能减轻局部疼痛，但无法解决重启、收件箱、通用结算和 Web 可用性。
- 建立独立 Jobs 子系统：会与 Action 状态、Gate 审批和 effect key 重复，产生双权威与漂移。
- 引入外部队列：当前单机、本地优先运行边界不需要新的服务依赖；若未来有多节点或明确吞吐需求，再通过 ADR 评估。

## 6. 权威模型

| 事实 | 权威来源 | 非权威投影或辅助 |
|---|---|---|
| Continuum 记忆真相 | append-only memory events | projections、FTS、缓存、Minds native memory |
| 用户批准动作生命周期 | Action Events + 原始 Gate receipt；Minds 后台 STARTED／single-send／派生转移还必须由同一 Preparation 内的窄 runtime authorization 约束 | Task Inbox、Web 状态卡 |
| 被确认的精确外发输入 | immutable Confirmed Minds Task Preparation | UI 草稿、预览、CLI 文本 |
| Provider 交互事实 | Minds Audit Events | 日志摘要、状态文案 |
| 领域结果 | 对应 task-specific result table／事件 | Inbox 摘要 |
| 暂停／恢复意图 | append-only recovery control observations | API Runner 内存状态 |
| 用户通知意图 | terminal Action event／attention control event → durable local notification outbox 的因果链 | 浏览器 Notification 气泡；第一版不是原生 macOS 常驻通知 |
| 外部效果准入 | Gate + durable Action + application CAS／effect key + Secret Broker 的短时精确授权 envelope | 前端布尔开关、未持久化 token |
| 成本事实 | 本地 effect/audit 记录 + Provider 只读用量观测 | 估算和 UI 推断 |

### 6.1 Confirmed Minds Task Preparation

确认时新增一条不可变准备记录，至少保存：

- `workspaceId`、`requestId`、`actionId`、`taskKind`；
- 精确 scope 选择和每条记忆的稳定标识、版本／事件引用；
- 展示给用户的 manifest；
- 将交给 Broker 的单一 canonical Provider request（内含 private input 与 response nonce，不另存 prompt 副本）；
- payload digest 与 rendered manifest digest；
- strict prepare request digest、实际 Provider request digest 和短时 confirmation token digest（不保存 token 明文）；
- authority head／anchor binding；
- 一个绑定固定 API service principal、当前 Action／Preparation／request digest 的 `single_post_then_get_only` runtime authorization；
- 操作者、确认时间和有效期；
- 任务专用公开参数，以及与 private input 分离的字段。

Action `params` 当前有约 16 KB 上限，而外发输入可能显著更大，因此不能把完整 private input 塞进 Action 事件。Preparation 是对已确认字节的不可变绑定，不是新的任务生命周期。

Preparation 必须保存一份且仅一份完整 canonical Provider request；它是被用户确认的 egress snapshot，因此会包含直接任务原文以及本次明确选择、即使也能从不可变事件重建的记忆正文。这个受控重复是 exact-byte confirmation、`STARTED` 前重启发送和事后审计共同要求的必要代价，不能假装不存在。发送时只对该 object 做确定性序列化，禁止再存第二份 `canonicalPrivateInput`、拼接 prompt 或渲染缓存。该记录使用与本地记忆数据库相同的文件权限和 Workspace 隔离，不进入 Action params、普通日志、通知正文、Gate execution input 或浏览器持久缓存。未选择的父 scope candidate 只在本地确认 presentation 出现，不向 Provider request 写入其 ID、摘要或正文。

Gate row 的 `execution_input_json` 只保存一个 bounded execution reference：Preparation ID／digest、Action／request／Workspace、task／variant、payload／prepare-request／Provider-request／presentation digests、authority head 和 `sendBy`。它不得复制 canonical Provider request、private input、prompt、nonce、token digest、memory IDs／scope／正文或 reply；Store 必须在同一确认事务中把这个 reference 与完整 Preparation 逐字段、逐 digest 交叉验证。现有 `proposal_json` 为了让 Policy 重算 taint，仍会保存已选 memory IDs 作为 evidence；它不得含记忆正文、版本内容、scope、未选 candidate ID 或 private task bytes。确认 receipt 的 `confirmed_executed` 只表示本地 `action.request` 已经执行并产生 authorized Action，不是 Provider 送达收据；Minds 外部交互只能由之后的 Action STARTED 与 Minds Audit 证明。

准备预览本身为零权威写入、零 Provider task-body POST 和零 Cognition 消费；为了生成预览而执行的公开只读 Bazaar 查询可以发生，但任务入口必须在用户启动 Prepare 前预告这一点，完成后还要逐项显示实际 GET、公开对象与时间。该请求不得携带任务正文、记忆正文、未选 memory ID 或其他 private bytes。只有确认成功时，Preparation、Action requested／authorized、Gate receipt 和安全策略准入才在同一个本地事务边界内建立。

该 runtime authorization 必须作为完整确认 presentation 的一部分告诉用户：既有稳定 API Controller service principal `svc_00000000-0000-4000-8000-000000000101` 可以在 `STARTED` 前针对指定 Mind／alias 执行身份、余额、conversation、history GET 与文档化幂等 ensure（它可能为 exact alias/Mind 创建一个空会话）；在耐久 `STARTED` 后只对已确认 canonical request 执行一次 `message.send`；此后只执行 Mind identity、balance、history 与可选 usage GET，并把可验证读回写成该 Action 的 `completion_unknown`／`reconciling`／终态派生事件。该常量已存在于 API 与 Controller 的真实运行路径；实施时必须合并为一个 Controller 导出，不能从配置、HTTP body、环境或 caller 覆盖。它不授权第二次 POST、上述幂等 ensure 之外的 conversation create、第二个 Action、任意命令或通用 reconciliation。requested／authorized 的 actor 是确认的人类，STARTED／Audit／派生事件 actor 是固定 service。授权由 Preparation digest 和原始 `action.request` Gate receipt 一起绑定，持续到任务终态；`paused` 时任何 recovery GET 都被禁止。服务身份在重启后不一致时必须进入 `recovery_principal_mismatch` 关注状态，不能改用任意 service 继续。完整治理决定见 `docs/adr/ADR-012-prepared-minds-task-runtime-authorization.md`。

现有通用 `action.reconcile` 仍保持 `owner_human` Gate。Store 只能对同时满足以下条件的 Minds Action 使用窄验证分支：存在同 Workspace、同 Action 的已确认 Preparation；原始 `action.request` receipt 为 `confirmed_executed` 且完整绑定 Preparation；派生事件继续引用原始 proposal；actor 等于 Preparation 中固定的 service principal；事件种类、audit、Observation、领域结果和 notification 因果链属于明确 allowlist。其余 Action 的 `reconciling` 或 `reconciled=true` settlement 仍必须有新的 `action.reconcile` receipt。后台轮询不得为每轮伪造新的 Proposal、PolicyDecision、人工确认或 Gate receipt。

Broker 当前提供的是短时、精确字段绑定、固定操作的授权 envelope，原生最大 TTL 为 10 分钟；它不是密码学签名，也不是 Provider 承认的一次性 message token。为阻止同 UID 进程伪造绑定对象并静默发送，每个 `channel.execute` 还必须在原生 Broker 内通过 macOS Device Owner Authentication，而且该检查位于 claim、Keychain 读取和网络之前。它仍不能单独证明 `message.send` 只发生一次。一次发送上限必须由 Action 状态、Preparation 身份、effect key、Store 内的原子 compare-and-set 和 Broker claim 共同保证。Preparation 还必须保存不晚于确认后 10 分钟的 `sendBy`；过期的 authorized 任务不得静默发送。Runner 必须写入耐久 `dispatch_expired` 控制观察，使该 Action 永久不可 dispatch 且不再占用 Mind 的 unresolved 消费位；Action 本身保持真实的 `authorized`，只有用户通过现有 Gate 才能将它变为 `cancelled`。重新准备使用新 request ID；旧 effect key 仍保留以防同一请求被复活。

Runner 只能从 Preparation 派生 Broker egress approval，expiry 固定为 `sendBy`；原生 envelope 继续绑定 interaction、Workspace、transport task、Provider request digest、payload digest、批准者／时间与 exact arguments digest。STARTED 前的 `ensureConversation` 若必须创建空会话，只能执行 exact alias/Mind 的 `conversation.create`；唯一 `message.send` 只能携带 Preparation canonical request 的确定性序列化。Broker 授权不能从客户端 body、环境变量或恢复循环重建第二次 POST 权限。

### 6.2 公开任务身份与变体

公开 Minds `taskId` 直接使用既有 `actionId`。`requestId` 继续承担客户端幂等请求身份，`interactionId` 继续承担一次 Provider 交互身份；禁止再引入第四个 Job ID。现有 `ActionRequest.taskId` 是另一个 `PlanTaskId` 关联字段，本路径固定为 `null`，不得把 Action ID 塞入该字段；Task Inbox 从 Action ID 派生公开 task ID。

任务合同至少区分：

| transport task | task variant | 结果权威 |
|---|---|---|
| capture | `capture.memory_extraction` | `validated_extractions` + memory proposal/event flow |
| conversation | `conversation.grounded_recall` | `grounded_receipts` |
| creation | `creation.continue_work` | 当前 authority binding 未漂移时写 `simulation_records`；漂移时只写 `minds_operational_results` 的非权威 recovered draft |
| explanation | `explanation.personal_trust_lens` | `trust_lens_explanations` |
| explanation | `explanation.memory_conflict` | `minds_operational_results`（非裁决解释） |
| followup | `followup.operator_message` | `minds_operational_results` |
| followup | `followup.commitment_draft` | `minds_operational_results` |
| probe | `probe.native_recall` | `minds_operational_results` |

`minds_operational_results` 只填补 memory-conflict explanation、followup、probe 当前没有耐久领域结果表的缺口，以及 creation 已经付费取得合法回复但 authority binding 漂移时的单一非权威 recovered draft。正常 creation 结果只写 `simulation_records`；同一 Action 不得同时写两表。该通用表不得复制已经属于 capture、conversation、当前 creation 或 Personal Trust Lens 的既有领域权威。memory-conflict explanation 只是非权威解释，不能裁决 conflict。API 返回的 `executionMode` 由服务端从实际 lane 推导，只能是 `continuum_local`、`minds_paid` 或 `simulation`，客户端不得指定或覆盖。

## 7. 生命周期与用户语言

内部继续使用现有 Action 状态：

- `requested`
- `authorized`
- `started`
- `settled_succeeded`
- `settled_failed`
- `completion_unknown`
- `reconciling`
- `cancelled`

用户界面映射为：

| 内部状态 | 用户主文案 | 可用操作 |
|---|---|---|
| requested／authorized（send window 有效） | 等待发送 | 查看详情、发送前取消 |
| authorized + `preflight_waiting` | 等待发送前检查 | 查看原因、发送前取消 |
| authorized + `dispatch_blocked` | 未发送：需要重新准备 | 重新准备、取消旧动作 |
| authorized + `dispatch_expired` | 未发送：确认已过期 | 重新准备、取消旧动作 |
| started | Minds 可能正在处理 | 查看详情、暂停本地检查 |
| completion_unknown（自动检查运行中） | 尚未确认结果 | 查看详情、暂停检查 |
| started／completion_unknown + `paused` | 本机检查已暂停 | 继续检查、查看详情 |
| reconciling | 正在恢复结果 | 暂停检查 |
| completion_unknown + recovery window exhausted | 自动检查已暂停 | 再检查一次、查看详情 |
| settled_succeeded | 已完成 | 打开结果 |
| settled_failed | 未完成 | 查看原因；只有创建新任务才能再次发送 |
| cancelled | 已取消且未发送 | 查看详情 |

暂停不是 Provider 取消，也不是 Action 终态。它先耐久记录意图，再中止 Continuum 当前可中止的 recovery GET 并阻止后续 GET／结算；已经在网络上的 GET 可能无法追溯取消，但其迟到结果在 finalizer CAS 前发现 paused 后必须丢弃。effect key 继续被占用，直到该 Action 得到真实结算或由既有治理流程处理。

## 8. 至多一次非幂等发送与崩溃边界

Provider 的公开客户端文档把 `ensureConversation` 描述为幂等操作，并把 timeout 后的 history 读取作为恢复路径；公开的 `sendMessage` 参数未文档化调用方幂等键。这一事实只能支持“应用侧至多发送一次”，不能支持 Provider 级“恰好一次”。相关边界以官方 Client Library 与 API Reference 为准：

- <https://build.hellominds.ai/en/docs/get-started/client-library>
- <https://build.hellominds.ai/docs/api>

API 进程中的 `MindsTaskRunner` 领取 `authorized` Action 后按以下顺序执行：

1. 在 Store 的一个一致性快照中重验 Workspace、Preparation、Action、Gate、Anchor、`sendBy`、精确 scope 和安全策略。
2. 执行可重复的只读 `getMind`、balance、conversation lookup 与 history snapshot 读取；若 exact alias 尚不存在，把“无既有 conversation”作为明确的空快照结果，再执行 Provider 文档化幂等的 `ensureConversation` 并重读一次 snapshot。这些步骤仍不得发送任务正文。snapshot 保存最多 200 个不透明 fingerprint digest 与首尾 cursor，不把 cursor 当成可排序时间。
3. 紧邻非幂等发送前，在一个 SQLite／Anchor 事务中持久化 Action `started`、Minds Audit v2 `STARTED`、Preparation／payload／response nonce 绑定、付费尝试预算占用和确定性的 effect key。
4. 事务成功后调用恰好一个应用侧 `message.send`；Direct 与 Broker transport 库本身都不得做 409、连接复位或超时自动重试，但正式 API Runner 只能使用 Keychain-backed Broker，Direct authenticated transport 只保留为隔离测试面，不得接入产品运行时。
5. 从 `STARTED` 起，所有自动与人工恢复只能执行 GET；任何再次付费只能创建新的 Preparation、Action 和显式确认。

effect key 采用：

`minds:<workspace-id>:<task-variant>:<request-id>`

崩溃矩阵：

| 崩溃点 | 恢复行为 |
|---|---|
| `STARTED` 原子提交前 | 尚无任务正文外发事实；Runner 可重新领取同一 authorized Action；幂等 conversation ensure 可能已经创建空会话，必须在详情中披露 |
| `STARTED` 已提交、POST 发起前后 | 一律视为可能已经发送；禁止第二次 POST，只进入 GET 恢复 |
| 等待回复期间 | 重启后从 Minds Audit 与 Preparation 恢复，只执行 GET |
| 回复已验证、结果事务提交前 | 重做 GET／验证和幂等 finalizer，不重发 POST |
| 结果事务提交后 | 从权威记录重建 Inbox；重复恢复不得产生第二份结果 |

这个协议提供的是 **at-most-once application dispatch（应用侧至多一次发送）**，不是 exactly-once delivery。它优先避免重复付费和重复消息，代价是极窄的 `STARTED` 已落盘但 POST 实际尚未发出的窗口可能导致“零发送但永久未知”。该情况必须诚实显示为效果不确定，不得以自动 POST 猜测补偿。

### 8.1 回复相关性 envelope

每次 Prepare 生成一个高熵 `responseNonce`，并把它绑定进短时、非权威 confirmation challenge；Confirm 成功后，完整 nonce 只作为单一 canonical Provider request 的字段进入受 Workspace／文件权限保护的不可变 Preparation，不另存 prompt 字符串，普通日志与通知只保存 digest。v2 回复使用外层 envelope 原样回显 nonce，并把任务结果放在 `result` 字段；Recovery 先验证本地 Action／Preparation／Audit 的 Provider request digest 链，再验证 reply 的 task variant、alias、pre-send history snapshot、Mind identity 与 response nonce。完整 request digest 不放回同一 request／reply 中自引用。Provider fingerprint 只当作不透明身份，禁止假设它可按字典序、数值或时间排序；v2 新鲜度由唯一 nonce、固定 alias／Mind、pre-send snapshot membership 和 Provider 可证明推进的 cursor pages 共同判断。分页同时兼容文档化 oldest-first 与历史实测 newest-first：先试末端 cursor，再试首端 cursor，只接受增加未见 fingerprint 的页面，并受四页上限约束。若无法证明进展或快照完整性，就保持 unknown。旧任务继续使用 v1 history 规则，但在缺少 nonce 时进入明确的 legacy recovery 分支。新旧或并发任务的迟到回复不得仅凭“最新 assistant 消息”归属。若同一 nonce 出现多个互相冲突的合法回复，结果为 `completion_unknown`／`ambiguous_reply`，不得任取一个成功结算。

## 9. 通用 Recovery Core

Recovery Core 只负责 Provider 无关的恢复骨架：

1. 验证当前数据库／Anchor 准入与 Workspace 归属。
2. 加载 Preparation、Action 与 Minds Audit 链。
3. 若从未进入 `STARTED`，交还调度器；若已经进入，永久禁止该 effect key 再次 POST。
4. 通过 Broker 执行允许的 conversation／creation history GET。
5. 以本地 request digest 链、task variant、conversation／creation identity、response nonce 和 pre-send snapshot membership 定位对应 outbound 请求；不依赖 opaque fingerprint 的排序或推测时间。
6. 选择新的、来源正确且唯一的 assistant 回复，拒绝用户文本回显、示例回显、旧回复和其他任务的迟到回复。
7. 解析唯一 JSON 候选；不从自由文本中猜测多个对象。
8. 生成降敏恢复证据，交给 task-specific finalizer。

Recovery Core 不写领域结果。八个 task-variant finalizer 分别复用对应 validation／receipt 规则；transport 层可以共享六类拉取逻辑，但 explanation 与 followup 的不同输出合同不能共用一个不分支的 finalizer。

成功 finalizer 必须在一个事务中完成：

- 写入任务专用结果或事件；
- Minds Audit `COMPLETED`；
- Action `settled_succeeded`；
- 记录 Observation；
- 重验原始 `action.request` Gate receipt 与 Preparation-bound runtime authorization，不生成新的人工 Gate receipt；
- 写入一个不含记忆正文的成功终态 notification outbox 记录。

确定性无效回复通过同样的原子事务进入 `settled_failed`，写入降敏失败原因和失败终态 notification outbox。暂态 GET 故障、尚无回复或无法证明 Provider 是否完成，保持 `completion_unknown`／`reconciling`，不得伪装成失败或成功。终态 outbox 必须引用产生终态的 Action event ID；任务首次进入 `attention_due` 时的 outbox 必须引用对应 control event ID。投递与已读回执再引用该 enqueue event ID。这条显式因果链是重启、并发扫描和重复 API 请求的幂等边界；不使用无法在多张 journal 之间安全比较的合成“状态版本号”。

对于 creation 已得到合法回复、但本地 authority head／slice CAS 已漂移的情况，回复保留为非权威 recovered draft，标记“需要审阅”；不得自动覆盖新状态，也不得再次付费生成。

## 10. Scope 与逐字节确认

### 10.1 默认选择

付费外发默认只选择当前精确 scope。父 scope 即使按本地 recall 规则可见，也必须在独立的“可选上层上下文”区域展示，并默认未选。

若 exact scope 本身超过 64 条或 canonical Provider request 超过 1,048,576 UTF-8 bytes，Prepare 必须在生成付费 challenge 前失败关闭并显示实际 count／bytes；禁止静默截断。用户可在本地显式选择 exact 子集后重新 Prepare，确认页必须把未选 exact 与未选 parent 分区列出并显示候选 overflow。默认行为仍是“容量允许时全选 exact、父 scope 全不选”。

不自动加入：

- 父 scope；
- 子 scope；
- 仅因字符串重叠或 `/` 全局 scope 命中的内容；
- 其他 Workspace 的任何内容。

### 10.2 确认绑定

payload hash 必须覆盖：

- task kind、问题／brief；
- 每条选中记忆的 ID、版本、scope、内容 digest 与字节数；
- canonical private input；
- selected order；
- Workspace／request／Action identity；
- authority head。

确认凭据必须绑定 Preparation ID、Action ID、request ID、Workspace、task kind、selected IDs／versions、payload hash、rendered manifest hash、authority head、操作者与 expiry。

宽泛布尔 `--consent-memory-egress` 不再单独构成发送授权。CLI 和 Web 都使用两阶段流程：

1. Prepare：在本机同源界面展示将要外发的完整人类可读内容、最终 manifest 与 payload hash，保证零本地权威写入、零 Provider task-body POST 和零 Cognition 消费。任务专用 builder 若需要公开 Bazaar GET，任务入口必须在用户启动 Prepare 前预告，Prepare 结果再逐项披露实际只读外部效果；不能把它伪装成“零外部效果”。只显示 ID／digest／byte count 不构成知情同意。
2. Confirm：用户提交短时 confirmation challenge 与精确 Preparation／hash 绑定，系统使用 challenge 中的原始严格 request 重新计算当前 payload 并验证未漂移后才建立 authorized Action。Confirm body 不重发问题、brief 或记忆正文。

confirmation challenge 只存在 API 进程内，最多 10 分钟、最多使用一次，不是任务权威；它有界保存 strict prepare request、request digest、response nonce、payload／presentation hashes、authority head 和 expiry，不进入日志或浏览器持久存储。API 重启后未确认的 challenge 失效并要求重新 Prepare。Confirm 响应丢失后的重复请求先按 Workspace + request ID 查询已提交 Preparation：只有 confirmation token digest、strict request digest、payload／presentation hashes 和 authority head 全部相同才返回同一 Action；token 明文从不持久化，任一绑定漂移则冲突或要求重新 Prepare。不能因为 challenge 已消费而创建第二个任务，也不能把已提交查询变成无凭证的 task-ID 存在性旁路。

完整预览是所有者在本机界面上的必要披露，不是可传播的日志。Web 只保留在当前 DOM 内，不写 localStorage／IndexedDB／Cache API；CLI 不写文件，付费 request 只经 strict stdin，同一进程从 `/dev/tty` 显示完整预览与完整 presentation digest，并要求输入 `SEND <digest 末 12 位>` 这一与当次完整 hash 绑定的短确认码。API Confirm 仍提交并重验完整 digest 与仅驻内存的 bearer；短码只是可用的人类第二动作，不是授权凭据。要求手敲完整 71 字符 digest 不会形成额外信任边界，只会再次把产品做成审计实验室，因此拒绝。token 不得出现在 stdout／JSON／错误／日志。第一版不提供非交互 paid Confirm 或可把输出原样 pipe 回输入的 `confirm-task`；无控制终端时在 Prepare／challenge 前失败关闭，也不把私人 preview 写到 stdout。付费私人 request、任务正文和 bearer token 都不得进入 argv 或文档中的 shell literal。

CLI 的所有补救命令必须同时具有实际 parser 测试和输出示例测试，避免再次出现 `--flag=value` 与 `--flag value` 不一致。

## 11. API-owned Runner 与恢复控制

现有 `apps/worker` 保持无网络、无 Key、零 Cognition，只继续承担确定性注意力扫描。Minds 任务由 `apps/api` 进程内的 `MindsTaskRunner` 处理，因为 API 已经拥有 Broker-backed Trust Lens 信任边界和同一 Store 生命周期；这避免第二个持钥进程、跨进程 SQLite claim 与两套关闭顺序。

Runner 不建立第二套状态权威。每轮处理：

- 已授权但未发送的 Minds Actions；
- `started`／`completion_unknown`／`reconciling` 且未暂停的 Actions；
- 所有处理都要求数据库与匹配 Anchor 可验证，READ_ONLY 或 Anchor 缺失时失败关闭。

恢复采用递增间隔与 jitter，只执行 GET。没有可靠 Provider SLA 时，不发明固定“超时即终结”；长时间未完成的任务转入“需要注意”展示，但保持真实可恢复状态。

恢复触发包括：新确认、用户继续检查、API 重启和定时扫描。页面或浏览器关闭不影响 API 内的任务。SIGTERM／SIGINT 必须先设置 shutdown latch 并停止 listener 接收新请求，再停止 Runner 领取新工作／发起新 POST并排空当前恢复操作，然后排空已进入的 HTTP 请求，最后关闭 Store；关机窗口内已经授权但尚未 STARTED 的 Action 保持 authorized，由下一次 API 启动领取，未结算动作只读恢复。

归档 Inbox 卡片只影响展示，不改变 Action 权威状态，也不释放 effect key。

### 11.1 付费消费安全熔断

异步恢复不能变成无限制继续付费的借口。API 维护一个由权威任务状态推导的本地熔断投影：

- 默认同一 Mind 同时只能有 1 个未结算付费任务；它阻止新的 Confirm，而不是只统计已经完成的 audits。
- 任意任务发送满 5 分钟仍未确认结果，进入 `attention_due`，但继续 GET 恢复；5 分钟是本地用户体验提醒点，不是 Provider SLA。
- 任意任务发送满 15 分钟仍未结算，进入 `circuit_open`，禁止新的付费 Confirm／POST；15 分钟是本地止损窗口，不宣称 Provider 已失败。
- STARTED 满 24 小时仍未结算时写一次 `recovery_window_exhausted` 并停止 timer／GET；任务仍是 unknown、仍占用 effect key 与 unresolved 安全位。用户每次显式“再检查一次”写独立的 request-bound `check_once_requested` 控制事件，只允许一个最多四页／16 MiB 的 GET cycle；它不能复用普通 `resumed` 或建立新的自动 24 小时窗口。若仍无结果，回到 exhausted。
- 熔断打开前已经发送的任务继续 GET 恢复，不再产生 POST 或额外 Cognition。
- 任一悬空任务得到合法完成只能把熔断转为 `half_open`；下一次付费尝试仍需新的精确确认，并且系统一次只允许 1 个 half-open 任务。
- half-open 任务完成后恢复 `closed`；再次超过止损窗口则重新 `open`。
- 所有者最多可以对一个具体、不同 task alias 的 Preparation 做一次性 override；确认页必须列出悬空任务、最早发送时间、当前余额观测和“Provider 可能再次收费”。第二个未知任务、相同 alias、response 冲突或已打开熔断都拒绝 override；override 不能成为全局永久开关。

最低 Cognition 余额、preflight 重检间隔、阈值、滚动 24 小时硬上限、自动恢复 horizon、单 Mind 未结算并发和 override 条件必须作为带版本的本地安全策略写入合同和回执，不能由前端静默修改。生产 Broker lane 在未获单独 rollout 授权时默认上限为 0，即 `PAID_MINDS_DISABLED`；假 Provider 可用 8 做边界测试，获批的单次 synthetic canary 只能绑定上限 1。尝试上限按当前 Continuum instance 使用的同一 Minds Broker credential 汇总全部 Workspace／Mind，不能通过横向切换绕过；拒绝只暴露聚合 code，不形成跨 Workspace 存在性 oracle。两个同时运行且共享 credential 的独立 Continuum 实例仍可能分别计数，因此正式付费 rollout 必须先禁止这种拓扑，或新增外部原子预算协调，不能把本地计数伪装成账户全局限额。滚动窗口避免日历零点／时区／夏令时歧义和边界瞬时双倍发送。尝试预算在 `STARTED` 前按发送尝试占用，不再只统计 `COMPLETED` audits。余额、Broker 或 history preflight 暂时不可用时不得写 STARTED，并只按固定 30 秒只读重检到 sendBy；Mind 绑定漂移或 nonce 已存在则永久阻断该 Preparation 并要求重新 Prepare。未来如果 Provider 发布可验证 SLA，或产品支持多 credential／多租户预算域，必须通过新 ADR 和合同测试调整，而不是追溯改写旧任务。

## 12. API 与 Web 产品面

API 提供四类语义端点，不暴露内部表结构：

1. 任务准备：返回精确 manifest、payload hash、到期时间，以及按类别区分的零权威写入／零任务正文 POST／零 Cognition 保证和实际公开只读 GET 清单。
2. 任务确认：验证 hash／authority head，创建 durable Action，立即返回 `taskId`。
3. 任务查询／列表：返回状态、普通语言解释、技术详情、可用操作和已验证结果链接。
4. 控制操作：发送前取消、发送后暂停本地检查、horizon 内继续自动检查，以及 horizon 后一次性的“再检查一次”。

Web 增加统一 Task Inbox，并把 Trust Lens、Capture、Grounded Recall 和其他接入任务都导向相同的准备／确认／收件箱流程。

第一版 API 使用 revision／ETag 有界轮询：前台 5 秒、页面后台 30 秒、重新获得焦点时立即刷新；响应 revision 未变化时返回 304 或等价空增量。列表默认 `open_or_unread`、每个 task／legacy 分区 50 条、单页上限 100，并分别使用 Workspace／view／limit 绑定的稳定 keyset cursor；cursor 只是导航令牌，所有查询仍独立强制 Workspace 条件，不能把它描述成授权凭据或防篡改票据。SSE 暂缓，因为它会新增事件游标、重连、背压和资源关闭语义，而当前本地单用户场景没有足够收益证明这层复杂度。终态和 `attention_due` 先写 durable notification outbox，再由 Inbox 未读标记和浏览器 Notification 适配器消费。浏览器通知必须由用户手势显式启用，通知只写“任务已完成”或“任务需要关注”和 task ID，不包含记忆、问题或回复正文；权限被拒绝时 Inbox 未读标记仍是完整退路。第一版没有 Service Worker 或原生 macOS notifier：至少一个已启用的页面必须打开，才可能出现气泡；全部标签页关闭时只保证耐久 outbox／未读，重新打开 Inbox 后再显示。原生常驻通知涉及安装与系统权限，另立用户决策，不列入本地 GO。

真正的本地确定性 Continue Work 能力才可标记为 `continuum_local`。当前 `StubContinuationProvider` 必须标记为 `simulation`，并在现有 Web 中降级为清楚命名的“延续实验室”；保留历史 simulation records，不做破坏性删除。任何使用 Minds 的 Continue Work 必须走本设计的 `minds_paid` 任务协议；模拟结果不得产生付费任务卡、不得被描述为真实 Continue Work 已完成，也不得自动升级为权威记忆。

`executionMode` 属于 Action／Task Summary 合同，不由浏览器自由填写。服务端根据 capability、实际 provider lane 和 workspace 类型确定它，至少区分 `continuum_local`、`minds_paid` 和 `simulation`；Confirmed Minds Task Preparation 必须恒为 `minds_paid`，本地与模拟任务不得伪造或复用该记录。

主界面只承诺可证明信息：

- “已进入发送阶段，Minds 可能正在处理”；
- “Continuum 暂时还没有确认结果”；
- “暂停只会停止本机检查，不能撤回已发送请求”；
- “未提供单次费用明细”；
- “结果已保存”或明确失败原因。

技术审计 ID、payload digest、Minds request reference、Action chain 和原始错误分类放入折叠详情。Web 不自动操纵 Minds 页面或 Provider 内部状态。

## 13. 成本与退款真相模型

| 状态 | 可显示内容 | 禁止显示内容 |
|---|---|---|
| not_dispatched | 尚未发送；本任务未触发 Provider 效果 | 推断账户总余额 |
| dispatched_unknown | 已准入且可能已发送；可能产生费用 | 精确金额、退款承诺 |
| completed_platform_effect | Provider 回复已被验证 | 把回复存在等同于精确账单 |
| usage_window_observed | 只读用量窗口变化及其观测时间 | 把窗口 delta 强行归因于单一调用 |
| provider_per_call_unavailable | Provider 未提供可验证单次费用 | 猜测费用 |
| refund_unknown | 没有权威退款证据 | “已退款”或“不会退款” |

每张任务卡保留本任务确定事实与账户级观测的边界。任何未来更精确的计费展示必须有 Provider 权威字段和新的合同测试。

确认页可以展示当前 Cognition 余额和本地最低余额门，但必须明确它们不是本任务报价或上限。任务发送前／结算后取得的余额与 usage 观测各自带时间戳和观测窗口；若期间可能有其他调用，UI 必须标记“无法逐笔归因”。

因此，本轮实施即使全部通过，也不能单独解除正式付费上线门。正式付费用户上线前，至少还必须满足其中一条并由所有者单独决策：（1）Provider 提供可验证、可绑定 task/reference 的逐笔用量与退费证据；或（2）Continuum 不将 Provider 消耗按任务转嫁给用户，并另行批准可承担的限额／吸收成本模型。在两者都未成立时，只能进行明确授权的 synthetic canary，不得对外声称“每笔费用可解释”。

## 14. 错误与安全策略

- Broker／Keychain 错误继续使用降敏分类；不得记录 Key、Authorization header 或完整 private input。
- API 错误返回稳定错误码、是否可重试、当前 Action 状态和下一安全操作。
- 回复解析失败保存 digest、长度、Provider identity 和分类，不保存到普通日志。
- Workspace、Preparation、Action、Gate、request 和 authority head 任一不匹配均失败关闭。
- 已使用／过期／hash 不符的确认不能创建 Action。
- 并发 Runner tick 通过 Store compare-and-set、现有 Action state 与 effect key 语义确保只有一个执行者。
- 任何“重试”按钮都创建新的显式任务和新确认；它不能复用旧 effect key 发送第二次 POST。

## 15. 数据演进与恢复

实现需要 SQLite Schema 14 与 Journal Anchor payload v5，新增四个 append-only authority journals：

- `confirmed_minds_task_preparations`：被确认的外发字节、选择、hash、Action／request 绑定与 `sendBy`；
- `minds_task_control_events`：dispatch-expired／dispatch-blocked／preflight-waiting／pause／resume／check-once／attention／circuit／recovery-window-exhausted／override 等用户与策略观察；cancel 继续使用既有 Action Gate，不制造第二份取消事实；
- `minds_task_notification_events`：终态／attention outbox、投递与已读观察；
- `minds_operational_results`：保存 memory-conflict explanation、followup 与 probe 当前缺失的耐久结果，以及只在 authority drift 分支中保存 creation recovered draft；不复制 capture／conversation／正常 creation／Personal Trust Lens 的既有领域权威。

Anchor v5 必须覆盖以上四张表。删除、回滚或替换任意新 journal 的尾行都必须在 reopen 时被检测；不能出现“Schema 已升级但 Anchor 不知道新权威表”的窗口。

Action Events 继续是生命周期权威，不增加 `minds_jobs` 状态表；Task Inbox 从 Action、Minds Audit 和结果记录重建。

迁移必须先在一次性数据库中执行 `copy → migrate → verify → reopen → replay → restore drill`。新 build 默认继续以 Schema 13／Anchor v4 打开并服务既有本地、只读能力与 legacy audit 查看，不能因为本轮源码已知 Schema 14 就让现有产品整体停机。Store 必须显式报告 `mindsTaskAuthority: unavailable_schema_13`；新 Minds Task Prepare/Confirm 路由此返回稳定 503 `MINDS_TASK_MIGRATION_REQUIRED`，且零新权威写入。Gate C 关闭的旧同步付费 routes 在 v13 上仍返回 410，不能作为迁移前回退通道；因此源码实现不得被单独安装到 active runtime，安装必须和另行获授权的 Schema 14 cutover 作为同一 rollout 决策。一个只用于要求 Minds Task 权威的 `requireMindsTaskAuthority` 预检查在触碰 SQLite 前对 v13 失败关闭，用来证明未授权迁移时 DB／Anchor 字节不变。

只有显式 `allowSchemaMigration: true` 才能迁移；正常 v13 open 不得暗中增表、改 `user_version` 或把 Anchor 从 v4 提升为 v5。现有 v13 explanation recovery 和所有旧 Minds audits 需有兼容测试；不能为历史调用追溯伪造 Action。旧记录在 Inbox 中进入明确的 `legacy_minds_interaction` 分区，只按既有 request／history 证据恢复。正式实现阶段不得自动迁移当前 live DB／Anchor；任何 live 切换必须另行展示精确迁移包、经验证外部恢复点和所有者授权。

## 16. 多向审查与最终决策

### 16.1 正向：从用户价值向系统推进

正常路径必须是：选择任务 → 看见精确外发清单 → 确认 → 立即拿到 task ID → 关闭页面也不丢任务 → Inbox 看见真实状态 → 合法回复被验证并保存。这个路径解决反馈中的“前台等五分钟、结果无处找、恢复只服务工程师”，同时不降低现有 Gate、Broker、Action、Audit 与记忆审批边界。

### 16.2 中向：从运行链中部检查耦合

运行链的关键接缝是 Preparation → Action authorization → pre-send reads → atomic STARTED → one message POST → GET-only recovery → task-specific atomic finalizer → Inbox projection。逐段检查得到七个必须修订的决定：

1. Runner 留在 API 进程，不能污染无网络 Worker；
2. `taskId = actionId`，不能建立 Jobs 双权威；
3. 第一版使用 revision polling，不能为了“像实时产品”过早增加 SSE 游标权威；
4. 六个 transport task／八个 variant 必须逐个结算，不能用四类总称掩盖 followup、probe 和 explanation 变体缺口。
5. Gate receipt 只能保存 Preparation 的 bounded digest reference；沿用通用 Gate 的完整 execution input 会在第二个 authority journal 中复制私人任务正文。
6. Gate 必须从服务端 Preparation 与当前 Store 快照重新渲染完整确认 presentation；只比较客户端提交 hash 与 Preparation 自带 hash仍属于自证，不满足知情确认。
7. 后台运行不能伪装成逐轮人工 `action.reconcile`；固定服务身份、pre-start 操作、一次 POST、post-start GET allowlist 与本地派生转移必须在第一次精确确认中绑定，Store 对该窄分支做 reopen 级验证，而通用 reconciliation 权限不变。

### 16.3 反向：从最坏结果倒推约束

从重复扣费、误发私人记忆、回复串单、崩溃后重发、结果半提交、Anchor 漏覆盖、假成本、假取消和 Stub 冒充真实能力倒推，每一种灾难都必须先有失败测试，随后才允许实现。最重要的反向结论是：在 Provider 没有公开 message idempotency key 时，系统只能选择“至多一次、可能零次”，不能用自动 POST 重试追求表面完成率。

### 16.4 可能造成的产品负面影响

| 决定 | 负面影响 | 为什么仍接受 | 缓解／验证 |
|---|---|---|---|
| 同一 Mind 默认一个未结算任务 | 吞吐下降，用户可能觉得保守 | 目前 0/3 回复且计费不可逐笔归因，并发会放大扣费与串单风险 | 不同 alias 仅一次显式 override；并发与熔断测试 |
| `STARTED` 后永不重发 | 崩溃窗口可能导致零发送且永久未知 | 重复扣费／重复消息比少发一次更不可逆 | 显示效果未知；新任务必须重新确认 |
| Runner 绑定 API 生命周期 | 退出 App 后恢复暂停 | 保持单进程秘密边界和单 Store 生命周期更安全 | 重启自动恢复；未来常驻服务另立 ADR |
| exact scope 默认 | 回答上下文可能减少 | 避免父 scope 隐式外泄，恢复真正知情同意 | 父 scope 候选逐项 opt-in |
| polling 而非 SSE | 最多约 5 秒 UI 延迟 | 避免第二游标、连接泄漏和关闭竞态 | 前台 5 秒、后台 30 秒、focus refresh |
| Schema 14／Anchor v5 | 迁移复杂度和恢复成本增加 | 新 authority journal 若不锚定会破坏完整性主张 | clone migration、尾删检测、restore drill；live migration 单独授权 |
| v13/v14 双版本支持 | Store 分支和测试面增加 | 不能为新任务能力让未迁移用户的既有 Continuum 整体停机 | v13 旧能力回归，新任务 503；v14 全功能门；绝不自动迁移 |
| Stub 降级为 simulation lab | 现有“Continue Work”显得能力减少 | 修复身份错位比保留虚假产品感更重要 | 保留历史记录与实验入口，不删除数据 |
| 完整确认预览 | 私人问题与记忆会在本机屏幕显示，存在旁观／截图风险 | 不显示完整内容就不是真正知情同意 | 专用确认面板、明确隐私提示、过期/取消/离开即清 DOM，不入浏览器持久存储 |
| 不可变 Preparation 保留完整 egress snapshot | 直接任务原文与被选记忆正文会在事件真相之外多保留一份，扩大本地敏感面，且不能当作缓存自动删除 | exact-byte 确认、STARTED 前重启发送和事后审计需要同一对象；改为运行时重建会让确认 hash 与实际字节产生漂移窗口 | DB／Anchor／WAL／SHM 文件仅 owner 可访问、承载目录不可被 group/world 写入且无 symlink；只允许一份 canonical Provider request；确认页披露；加密/保留期是私人上线前的独立决策门 |
| Gate execution input 只保存 bounded reference | 审计时不能只读 execution input 还原完整外发正文；proposal 仍保留已选 memory IDs 供 taint policy | 避免在 Gate journal 重复扩大私人数据留存面，同时不削弱 Policy 证据；完整内容证据仍由同事务 Preparation 提供 | Store 交叉验证 Preparation digest／字段；execution-input key denylist、proposal 仅已选 ID、正文 canary 与篡改 reopen 测试 |
| 一次确认授权固定 service 完成单次运行 | 用户可能低估关闭页面后 API 会执行一次发送并继续读取 Provider history；服务身份升级也可能让旧任务停住 | 持久任务若每步再要人工 Gate 就无法运行；把权限缩到单 Action、确认字节、一次 POST、固定 GET 与派生转移，比伪造人工回执更诚实 | presentation 明示、pause 阻断 recovery GET、身份漂移 fail closed；二次 STARTED／POST、通用 `action.reconcile` 与伪造 Preparation 测试 |
| v2 保存最多 200 个 fingerprint digest 的 pre-send snapshot | 每个 task 的 STARTED audit 最坏增加约几十 KiB；双边 cursor 探测可能多做 GET | 避免依赖未文档化的 fingerprint 字典序，否则新回复可能被当成旧回复 | snapshot 只写一次、后续仅存 digest；四页／16 MiB 上限、退避与非单调 cursor 测试 |
| 自动 recovery 在 24 小时后停止 | 极迟回复不会被后台自动发现，用户需要点“再检查一次” | 无限轮询会永久耗网络、增长 append-only journal 并让未知任务成为资源泄漏 | 到期 singleton control/outbox；重启后零 GET；每次人工继续一个 bounded cycle |
| 第一版只做浏览器通知 | 所有页面关闭时没有系统气泡，用户只能稍后从 Inbox 看见未读 | 避免未经授权引入 Service Worker、LaunchAgent 或 macOS notification 权限；耐久 outbox 才是可靠层 | UI 明示“页面打开时通知”；关闭全部 tab 的测试要求零气泡但 unread 保留；原生常驻另立决策 |
| 生产 Broker 默认禁用付费尝试 | 实现完成后仍不能直接发送真实任务 | 本地工程完成不等于真实付费上线获批；默认 0 防止安装或配置漂移意外消费 | fake Provider 用上限 8；单次 canary 单独设 1；正式上限等待费用与可靠性决策 |
| 尝试预算只在单一 Continuum 实例内原子 | 两个实例共享同一 credential 时可能绕过合计上限 | 当前产品是单机单实例，跨实例协调会引入新的外部权威 | rollout 拒绝共享 credential 多实例；未来另立预算协调 ADR |
| CLI 使用短确认码而非完整 hash | 短码本身不是密码或授权凭据 | 真正边界是完整 preview 后的同一 TTY 人类动作，以及 API 对完整 hash + bearer 的重验；手敲完整 hash 只增加错误率 | 显示完整 digest；输入 `SEND <末12位>`；错码、EOF、无 TTY、自动管道均零 Action |
| 关闭旧同步付费入口 | 现有脚本和操作习惯会短期失效 | 保留可绕过 Action 的旧路径会让新安全模型形同虚设 | 410 稳定错误、可执行迁移命令和静态调用图门禁 |
| v13 上旧付费 410、新任务 503 | 若提前安装源码，用户会暂时失去全部付费发送入口 | 在 authority 未迁移时继续旧路径比功能空窗更危险，且当前正式付费上线本来就是 HARD NO-GO | 本地／只读／legacy audit 继续；禁止单独部署，安装与经恢复点授权的 v14 cutover 合并决策 |

### 16.5 分层结论

- `GO`：制定并执行本地、离线、测试驱动的工程实施计划；允许修改源码、测试、文档和一次性 DB／Anchor fixture。
- `REVISE`：按本规格修正原方案中的 Worker、exactly-once、SSE 和任务覆盖错误后再实施；原规格未经这些修正不得执行。
- `HARD NO-GO`：仍禁止面向真实私人记忆或正式付费用户上线。异步任务只能改善 Continuum 的交付与恢复，不能让 Provider 必然生成回复，也不能补造逐笔费用／退款证据。
- `SEPARATE OWNER GATE`：真实 synthetic canary、真实 Cognition、live DB／Anchor 迁移、Keychain ACL、安装、部署和发布必须分别再次授权。

## 17. 实施分段

### A. Task Foundation

先修复错误 remediation 文案；冻结任务／变体／执行身份／安全策略合同；实现 Schema 14、Anchor v5、Preparation／Control／Notification／Operational Result journals，以及 Action-backed task projection。

### B. Transport, Recovery and Atomic Settlement

加入 response nonce v2；移除两条 transport 的 `message.send` 重试；实现 API-owned Runner、GET-only Recovery Core、八个 finalizer、崩溃恢复、原子终态提交和 legacy v1 分区。

### C. Exact Consent, Scope, API and CLI

实现 outbound-only exact-scope selector、逐项父 scope opt-in、零权威写 Prepare、hash／head 绑定 Confirm、通用任务 API；CLI 付费私人 request 只走 strict stdin，同一进程经 `/dev/tty` 显示完整 presentation hash 并要求输入 `SEND <末12位>`，bearer token 不离开进程且非交互 paid Confirm 失败关闭；关闭旧的直接付费旁路。

### D. Inbox, Identity and Local Rollout

实现 polling Task Inbox、耐久未读／通知、取消／暂停／继续／check-once、成本真相文案、simulation lab 降级、六 task／八 variant 产品入口，以及隔离 start → interact → stop → restart 验证。

依赖顺序是 A → B → C → D。每段都先写失败测试，再写最少实现，运行定向与相邻回归，并形成独立提交。后续阶段不能用 UI 或文档掩盖前一阶段尚未成立的权威语义。

## 18. 验证矩阵与代表性反例

### 18.1 合同、身份与确认

- strict schema 拒绝未知字段；`taskId` 必须等于 `actionId`，request／interaction 身份不可互换。
- 客户端提交 `executionMode`、安全阈值或 task policy 时被拒绝；这些字段必须由服务端推导。
- Prepare 后 authority head、记忆版本、选择顺序、manifest 或 payload 任一漂移，Confirm 返回冲突且不创建 Action。
- 相同 Confirm 重放返回同一 Action；相同 request ID 配不同输入、跨 Workspace token、过期 token 和已消费 token 均失败关闭。

### 18.2 Schema、Anchor 与原子性

- 普通 v13 open 继续旧能力且不改 schema/Anchor protocol，新 Minds Task 返回 migration-required；`requireMindsTaskAuthority` 预检查拒绝且 DB／Anchor SHA-256 不变；授权的 clone 能 v13 → v14 → verify → reopen → replay。
- 分别删除四张新 authority table 的最后一行，Anchor v5 reopen 必须失败关闭。
- 对八个 finalizer 的每个写入边界注入异常；不能出现领域结果存在但 Action／Audit／Observation／原始 runtime authorization 验证／Notification 缺一项的成功半状态。
- prepared Minds Action 的固定 service 只能从 authorized 写一次 `attemptNumber=1` STARTED，并在原始 receipt 下写 allowlisted GET-derived transition；第二条 STARTED、attemptNumber=2、错 service、错 proposal、错 request digest、错 Mind／alias、paused recovery GET 或 STARTED 后任何 POST intent 均零写入。相同形状但没有已确认 Preparation 的普通 Action 仍必须提供新的 `action.reconcile` receipt。
- 恢复演练能把迁移前 clone 恢复为 v13 可验证对；live pair 不参与测试。

### 18.3 Transport 与回复归属

- Broker 与 Direct transport 单元面遇到 409、连接复位、超时都只能观察到一次 `message.send` 调用；生产 API 构造图只允许 Broker，找不到 API key env/direct authenticated factory。
- 重复 `ensureConversation` 返回同一 alias／Mind；不同 Mind 绑定被拒绝。
- history newest-first、oldest-first、分页重复、两端 cursor 停滞和无 fingerprint 都有确定行为；`z-old → a-new` 仍能恢复，静态检查不得出现 v2 fingerprint `<`／`>` 比较。
- 旧迟到回复、用户回显、`exampleOnly` 格式示意的完整／内层回显、错误 nonce、错误 task variant 和错误 Mind 均不能结算新任务；真实结果恰好等于示意中的某个普通值不能被仅凭相等误杀。
- 同一 nonce 的两个冲突合法回复进入 `ambiguous_reply`，不能任取最新一条。

### 18.4 崩溃、并发与消费安全

- `STARTED` 前崩溃：重启后最多发送一次；`STARTED` 后、POST 前崩溃：零重发并显示未知。
- POST 后、DISPATCHED 观察前崩溃：重启只 GET；回复后、本地 commit 前崩溃：GET 后一次性 finalizer；commit 后崩溃：无重复结果／通知。
- background recovery 不增加 Gate receipt 数；重启与并发 tick 都复用同一条原始授权，并且只产生一组确定性 Action／Audit 事件。
- cancel 与 claim 竞态只有两种合法结果：cancelled + message count 0，或 started + cancel rejected；任何结果 message count ≤ 1。
- pause 与 in-flight GET／finalizer 竞态只有两种合法结果：paused + 零终态写入，或终态先提交 + pause rejected；pause 后等待当前请求结束，再观察不到新 GET。
- 满 5 分钟才 attention_due，满 15 分钟才 circuit_open；边界前 1 ms 不提前触发，且 UI 不把阈值描述为 SLA。
- 一个未结算任务阻止新 Confirm；不同 alias 的一次 override 可用；第二个 unknown、相同 alias 或冲突回复打开硬熔断。
- 生产 Broker 未配置时 `maxAttemptedSendsPerWindow=0`，Prepare 在 challenge 前返回 `PAID_MINDS_DISABLED`；假 Provider 的 8/9 跨 Workspace/Mind 边界和单次 canary=1 分别验证，client body 不能覆盖。
- recovery horizon 后只有 `check_once_requested` 能触发一个 bounded GET cycle；普通 `resumed` 不能解除 exhausted，空闲 48 小时网络和 journal 增量均为零。

### 18.5 Scope、结果与权限

- `/evaluation` 默认只选择 exact-scope；`/` 记忆只有逐项选择且版本未漂移才进入 payload；本地 recall 的既有父子语义保持不变。exact 64 成功，65 不截断且零 challenge；显式 exact 子集必须在预览中披露所有排除计数。
- 其他 Workspace 的 memory ID、已撤回／未批准记忆、未解决冲突的隐式上下文和错误版本全部拒绝。
- 六 task／八 variant 均覆盖成功、合法 abstention、schema-invalid、schema-valid/semantic-invalid、cross-Action reply、authority drift、duplicate finalizer 和 legacy recovery；capture 的 quote offset、grounded citation、Trust Lens evidence、conflict 双方、operator echo、commitment 时间／ID、probe 非权威边界分别有专用反例。
- Minds 输出永远不能自动批准、覆盖或删除记忆；creation head 漂移只保存 recovered draft。

### 18.6 API、CLI、Web 与泄漏

- Prepare 的 authority table 行数、Action 数、message POST 数均不变；Confirm 返回 202 和 `taskId = actionId` 后异步唤醒 Runner。
- Host／Origin／JSON media type／Workspace 404 边界覆盖全部新 mutation routes。
- CLI 付费 request 的文档 argv 可被真实 parser 接受且只从 strict stdin 读取私人 JSON；完整 preview 与完整 digest 显示后，只有同一进程 `/dev/tty` 输入精确的 `SEND <digest 末12位>` 才 Confirm，API 仍重验完整 digest。token 不进入 argv/stdout/JSON/error/log；无 TTY、错误短码、EOF、interrupt、过期 challenge 与 `confirm-task` 尝试均零 Action／零 POST。
- 页面前台 5 秒、后台 30 秒、focus refresh；相同 query-bound revision 不重绘；task／legacy 分区的 0／50／51／100／101 条 keyset pagination、同时间戳 tie-break、跨 Workspace cursor 和长历史不全量 materialize 均有测试；无 SSE／EventSource 依赖。
- UI 不显示百分比、ETA、精确单次费用或退款结论；三种 execution mode 在 API、Inbox、Continue Work 和历史卡片一致。
- 通知参数、日志、错误、Action params、Gate execution input／decision／receipt body 和 audit 摘要扫描不到 Key、Authorization header、问题正文、记忆正文或完整回复；`proposal_json.evidenceMemoryIds` 只允许出现 Preparation 已选 ID 的严格集合，未选 ID 与正文 canary 必须为零，且确认后 Minds Audit 行数仍为零。

### 18.7 完成门与真实验证分界

实施完成声明前至少运行定向测试、包级测试、API／Web 集成、隔离 start → interact → stop → restart、生成文件检查、结构／边界门和 `CI=true corepack pnpm check`。

真实 Minds 验证是独立阶段：另行授权后，只能先运行一个非私人 synthetic canary；未在止损窗内得到合法回复就停止，不进入六 task 扩展。单次 canary 成功只证明“该时点的连接、发送、归属和回收路径可用”，不能证明可靠性或解除付费上线门。后续若要验证可靠性，必须先由所有者批准一份预注册评测协议：目标成功率与时限、样本量／停止规则、最大 Cognition、任务分层、置信区间方法和逐笔／窗口费用证据边界；结果按成功、unknown、invalid、ambiguous 和零发送分别报告，不能用总体平均掩盖核心变体。没有该阶段时只能声明本地 `OPERABLE`；只有一笔成功时最多声明 `LIVE_PATH_PROBED`，不能声明真实付费路径可靠或已上线。

## 19. 本地验收标准

在不调用真实 Minds 的实现阶段，以下条件全部满足才可进入 live canary 决策：

1. 六 task／八 variant 均可 Prepare、精确 Confirm，并立即得到 `taskId = actionId`。
2. Prepare 零权威写入、零任务正文外发；`STARTED` 前取消保证 message POST 为零。
3. 任意 `STARTED` 后崩溃矩阵中，message POST 计数不超过 1。
4. API 运行时只用持久状态继续 GET recovery；页面关闭不影响任务，API 退出期间明确暂停，重启后恢复且不重发 POST。
5. 八个 finalizer 均原子结算，不存在成功半状态。
6. exact scope 为默认；父 scope 未经逐项选择不进入 payload；全局 recall 语义无回归。
7. UI 明确区分发送前取消、发送后暂停本地检查和 Provider 无取消保证。
8. 成本卡只显示可证状态与带时间戳的账户／窗口观测，不显示虚构逐笔金额或退款。
9. CLI 生成的每条 remediation 命令都被实际 parser 接受。
10. Task Inbox 可从权威记录重建，不依赖浏览器或进程内 token。
11. 默认一个 unresolved、5 分钟 attention、15 分钟 circuit 和一次不同 alias override 的边界测试全部通过。
12. 终态和需要关注状态各生成一次耐久 outbox／未读，正文不含私人内容；浏览器页面打开且权限已授予时至多一个气泡，权限拒绝或全部页面关闭时零气泡但 Inbox 未读仍完整。
13. Stub 被一致标记为 `simulation` 并位于延续实验室；历史 simulation records 被保留。
14. v13 legacy audits 可查看／恢复但不伪造 Action；v14／Anchor v5 tamper 与 restore drill 通过。
15. 目标测试、重启 smoke 与根门通过，Git diff、结构图、文件登记与实际一致。
16. 未授权情况下 Cognition、真实私人数据、live DB 写入、Keychain ACL、安装、部署和发布均为零。
17. 生产 Broker 默认 paid cap 为 0；只在另行授权的 canary 包内变为 1，测试／客户端不能把该值带入生产配置。

## 20. 外部授权边界

用户当前确认授权的是：形成修订后的规格和实施计划，并在后续明确开始实施时进行本地源码、测试、文档与一次性 DB／Anchor fixture 修改。当前规格与计划工作本身不授权任何外部效果。

以下事项始终需要单独、精确的所有者授权：

- 真实 Minds POST 或 Cognition 消耗；
- Keychain ACL／凭据安装或替换；
- live SQLite／Anchor 迁移；
- 把真实私人任务写入不可变 Preparation 前的保留期与 at-rest 保护选择：明确接受同库 owner-only 明文保留，或另行设计有密钥生命周期与恢复方案的加密 envelope；本规格推荐后者用于任何非单人实验，但不擅自引入新 Keychain／密码学边界；
- 真实消息、Circle／Equip、付款或账户变更；
- 应用安装、部署、发布或生产环境修改。

## 21. 当前状态与下一门

- 设计方向：`TECHNICALLY_CONFIRMED_UNDER_DELEGATED_JUDGMENT`。
- 书面规格：`REVISED_AND_CONFIRMED`。
- 实施计划：`VERIFIED_READY_FOR_GATE_0`。
- 本地工程实施决策：`GO_TO_GATE_0_THEN_A_TO_D`；任一阶段门失败即停止，不跨阶段补做表面功能。
- 真实私人记忆／正式付费上线：`HARD_NO_GO`。
- 产品代码：`NOT_MODIFIED_BY_THIS_SPEC_REVISION`。
- 数据库／Anchor：`NOT_MODIFIED`。
- 真实 Minds／Cognition：`NOT_CALLED`。
- 部署：`NOT_PERFORMED`。
- 独立审查：`not_performed`。

下一步只执行总计划的 Gate 0：重新读取备份策略，计算当前工作树与 live DB／Anchor 指纹，复用或建立经验证恢复点。Gate 0 通过后才可按 A → B → C → D 进入测试驱动实现；任何 live canary 仍停在单独的所有者授权门前，任何真实私人数据上线还必须先通过保留期／at-rest 保护决策门。
