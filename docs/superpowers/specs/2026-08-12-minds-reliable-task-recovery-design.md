# Continuum Reliable Minds Task Recovery and User Control Design

> document_id: CONTINUUM-MINDS-PRODUCT-RECOVERY-DESIGN-20260812
> status: OWNER_APPROVED_DIRECTION_PENDING_IMPLEMENTATION
> approved_at: 2026-08-12
> implementation_status: NOT_STARTED
> external_effects_authorized_by_this_document: NONE
> independent_review: not_performed

## 1. 目的

本设计修复 Continuum 最影响真实使用的产品断点：需要付费的 Minds 工作目前表现为一个长时间占用前台的同步命令；一旦等待超时、进程退出或读取回复失败，用户很难知道任务是否仍在运行、是否已经花费、如何恢复，以及最终结果在哪里。

目标不是让 Minds 成为 Continuum 的新权威，也不是通过自动重试掩盖不确定性。目标是把已有的 Action Plane、Gate、Minds Audit、Broker 和各任务结果表连成一条耐久、可恢复、可解释、可由用户控制的任务路径。

## 2. 当前证据基线与问题校正

截至设计形成时，当前仓库证据为：

- Git 基线是干净的 `main`，提交 `4ca836ace0130cfbff7ff1be51ff3c1f33e74fd2`。
- 当前根门 `CI=true corepack pnpm check` 实际通过 801 项测试；这只证明现有门禁覆盖，不证明本设计已经实现。
- 提交 `4ca836a` 已修复一次付费等待期间的暂态 history GET 失败，并有一次 explanation 在约 79 秒后带内完成的真实证据。
- 现有实现仍没有可供所有任务复用的持久恢复循环、任务收件箱、暂停／继续控制与通用最终结算。
- 当前悬空动作提示生成 `--acknowledge-dangling=<id>`，而 CLI 解析器只接受 `--acknowledge-dangling <id>`；这是可复现的操作路径缺陷。
- 当前 `--consent-memory-egress` 是宽泛布尔门。最终外发清单可能在该门已经给出后才展示，不能证明用户确认了将要发送的精确字节。
- `/` 与 `/evaluation` 的重叠来自当前父子 scope 匹配规则，并非已证实的跨 Workspace 数据泄漏；但把父 scope 自动放进付费外发上下文不符合最小披露和可预期性。
- Web 目前只有 Personal Trust Lens 的真实付费入口较完整；Capture、Grounded Recall 和其他核心路径仍主要依赖 CLI。

因此，本设计以 34/100 评测中的真实可用性失败为主问题，同时保留当前已成立的安全、审计和权威边界。

## 3. 产品目标

实施完成后，适用的 Minds 任务必须满足：

1. 用户确认后立即得到一个稳定 `taskId`，不需要保持页面或终端前台等待。
2. 未向 Provider 发送前可取消；发送后不伪装成可撤回，只允许暂停本地恢复读取。
3. Continuum 对一个已确认任务最多发出一次创建／发送 POST；任何恢复只允许 GET。
4. 进程崩溃、重启、暂态网络错误或页面关闭后，任务仍可继续恢复。
5. conversation、creation、explanation 和 capture 四类回复均有任务专用验证与最终结算。
6. 最终结果、Minds 完成审计、Action 结算、Observation 和 Gate 回执形成一个不可出现半完成成功的原子提交。
7. 外发上下文默认只包含精确 scope；父 scope 只能作为未选候选单独展示并由用户逐项加入。
8. Web 提供任务收件箱、未读状态、结果、失败原因和允许操作；终态或需要关注时产生耐久的本地通知记录，主文案使用普通用户语言。
9. 连续付费任务长时间未知时自动打开本地消费安全熔断，阻止系统继续把 Cognition 投入不可交付路径。
10. Continue Work 和所有任务卡明确标注真实执行身份；模拟内容不能混入真实工作区或真实任务收件箱。
11. 成本和退款只展示实际可证事实，不推导 Provider 没有提供的单次账单或退款结论。
12. 所有本地行为可在假 Provider、一次性数据库和零真实 Cognition 环境下回归。

## 4. 非目标

本轮不包括：

- 把 Minds 回复提升为记忆权威或自动批准记忆。
- 承诺 Provider 支持取消已发送请求。
- 在没有 Provider 单次计费证据时显示伪造的精确成本。
- 自动重发任何处于 `STARTED` 或效果未知状态的 POST。
- 真实付款、Equip、Circle、消息发送、公开发布、部署或 Keychain ACL 变更。
- 在普通实现过程中原地迁移 live SQLite／Anchor 对。
- 使用真实私人数据作为测试夹具。
- 以本设计替代 Secret Broker 或把 API Key 暴露给应用、CLI、环境变量、日志或仓库。
- 声称生产 SLA、Provider 退款保证或 `LANDED`。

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
| 用户批准动作生命周期 | Action Events + Gate receipts | Task Inbox、Web 状态卡 |
| 被确认的精确外发输入 | immutable Confirmed Minds Task Preparation | UI 草稿、预览、CLI 文本 |
| Provider 交互事实 | Minds Audit Events | 日志摘要、状态文案 |
| 领域结果 | 对应 task-specific result table／事件 | Inbox 摘要 |
| 暂停／恢复意图 | append-only recovery control observations | Worker 内存状态 |
| 用户通知意图 | terminal／attention event + durable local notification outbox | 浏览器／macOS 通知气泡 |
| 外部效果准入 | Gate + one-time effect ticket + Secret Broker | 前端布尔开关 |
| 成本事实 | 本地 effect/audit 记录 + Provider 只读用量观测 | 估算和 UI 推断 |

### 6.1 Confirmed Minds Task Preparation

确认时新增一条不可变准备记录，至少保存：

- `workspaceId`、`requestId`、`actionId`、`taskKind`；
- 精确 scope 选择和每条记忆的稳定标识、版本／事件引用；
- 展示给用户的 manifest；
- 将交给 Broker 的 canonical private input；
- payload digest 与 rendered manifest digest；
- authority head／anchor binding；
- 操作者、确认时间和有效期；
- 任务专用公开参数，以及与 private input 分离的字段。

Action `params` 当前有约 16 KB 上限，而外发输入可能显著更大，因此不能把完整 private input 塞进 Action 事件。Preparation 是对已确认字节的不可变绑定，不是新的任务生命周期。

private input 只在确实无法从不可变权威事件和任务参数确定性重建时保存一次；能够由事件引用重建的记忆正文不得再复制一份。不可避免的任务原文使用与本地记忆数据库相同的文件权限和 Workspace 隔离，不进入 Action params、普通日志、通知正文或浏览器持久缓存。

准备预览本身为零写入。只有确认成功时，Preparation、Action requested／authorized、Gate receipt、一次性 effect ticket 和预算门才在同一个本地事务边界内建立。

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
| requested／authorized | 等待发送 | 查看详情、发送前取消 |
| started | Minds 正在处理 | 查看详情、暂停本地检查 |
| completion_unknown | 尚未确认结果 | 继续检查、暂停检查 |
| reconciling | 正在恢复结果 | 暂停检查 |
| settled_succeeded | 已完成 | 打开结果 |
| settled_failed | 未完成 | 查看原因；只有创建新任务才能再次发送 |
| cancelled | 已取消且未发送 | 查看详情 |

暂停不是 Provider 取消，也不是 Action 终态。它只停止 Continuum 主动执行恢复 GET；effect key 继续被占用，直到该 Action 得到真实结算或由既有治理流程处理。

## 8. 精确发送与崩溃边界

Worker 领取 `authorized` Action 后，在任何 Broker POST 之前必须原子持久化：

1. Action `started`；
2. Minds Audit `STARTED`；
3. Preparation／payload digest 绑定；
4. 已消费的一次性 consent 与预算准入；
5. 确定性的 effect key。

effect key 采用：

`minds:<workspace-id>:<task-kind>:<request-id>`

崩溃矩阵：

| 崩溃点 | 恢复行为 |
|---|---|
| `STARTED` 原子提交前 | 尚无外发事实；Worker 可重新领取同一 authorized Action |
| `STARTED` 已提交、POST 发起前后 | 一律视为可能已经发送；禁止第二次 POST，只进入 GET 恢复 |
| 等待回复期间 | 重启后从 Minds Audit 与 Preparation 恢复，只执行 GET |
| 回复已验证、结果事务提交前 | 重做 GET／验证和幂等 finalizer，不重发 POST |
| 结果事务提交后 | 从权威记录重建 Inbox；重复恢复不得产生第二份结果 |

这个协议选择不重复付费和不重复外部效果，代价是极窄的 `STARTED` 已落盘但 POST 实际尚未发出的窗口可能永远无法确认。该情况必须诚实显示为效果不确定，不得以自动 POST 猜测补偿。

## 9. 通用 Recovery Core

Recovery Core 只负责 Provider 无关的恢复骨架：

1. 验证当前数据库／Anchor 准入与 Workspace 归属。
2. 加载 Preparation、Action 与 Minds Audit 链。
3. 若从未进入 `STARTED`，交还调度器；若已经进入，永久禁止该 effect key 再次 POST。
4. 通过 Broker 执行允许的 conversation／creation history GET。
5. 以 request hash、conversation／creation identity 和时间顺序定位对应 outbound 请求。
6. 选择新的、来源正确的 assistant 回复，拒绝用户文本回显和旧回复。
7. 解析唯一 JSON 候选；不从自由文本中猜测多个对象。
8. 生成降敏恢复证据，交给 task-specific finalizer。

Recovery Core 不写领域结果。四个 finalizer 分别复用现有 validation／receipt 规则：

- conversation finalizer；
- creation finalizer；
- explanation finalizer；
- capture finalizer。

成功 finalizer 必须在一个事务中完成：

- 写入任务专用结果或事件；
- Minds Audit `COMPLETED`；
- Action `settled_succeeded`；
- 记录 Observation；
- 写入 Gate settlement receipt；
- 写入一个不含记忆正文的成功终态 notification outbox 记录。

确定性无效回复通过同样的原子事务进入 `settled_failed`，写入降敏失败原因和失败终态 notification outbox。暂态 GET 故障、尚无回复或无法证明 Provider 是否完成，保持 `completion_unknown`／`reconciling`，不得伪装成失败或成功。任务首次进入 `attention_due` 时另写一个以 task ID／状态版本为幂等键的 attention outbox，重复扫描不得重复通知。

对于 creation 已得到合法回复、但本地 authority head／slice CAS 已漂移的情况，回复保留为非权威 recovered draft，标记“需要审阅”；不得自动覆盖新状态，也不得再次付费生成。

## 10. Scope 与逐字节确认

### 10.1 默认选择

付费外发默认只选择当前精确 scope。父 scope 即使按本地 recall 规则可见，也必须在独立的“可选上层上下文”区域展示，并默认未选。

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

1. Prepare：展示最终 manifest 与 payload hash，零外部效果。
2. Confirm：用户提交精确 Preparation／hash 绑定，系统验证未漂移后才建立 authorized Action。

CLI 的所有补救命令必须同时具有实际 parser 测试和输出示例测试，避免再次出现 `--flag=value` 与 `--flag value` 不一致。

## 11. Worker 调度与恢复控制

Worker 扩展为同一个本地 Action 扫描器，不建立第二进程权威。每轮处理：

- 已授权但未发送的 Minds Actions；
- `started`／`completion_unknown`／`reconciling` 且未暂停的 Actions；
- 所有处理都要求数据库与匹配 Anchor 可验证，READ_ONLY 或 Anchor 缺失时失败关闭。

恢复采用递增间隔与 jitter，只执行 GET。没有可靠 Provider SLA 时，不发明固定“超时即终结”；长时间未完成的任务转入“需要注意”展示，但保持真实可恢复状态。

恢复触发包括：新确认、用户继续检查、Worker 重启和定时扫描。SIGTERM／SIGINT 必须停止领取新工作、允许当前本地事务安全结束，并把未结算动作留给下一次扫描。

归档 Inbox 卡片只影响展示，不改变 Action 权威状态，也不释放 effect key。

### 11.1 付费消费安全熔断

异步恢复不能变成无限制继续付费的借口。Worker／API 维护一个由权威任务状态推导的本地熔断投影：

- 任意任务发送 5 分钟后仍未确认结果，进入 `attention_due`，但继续 GET 恢复；5 分钟是本地用户体验提醒点，不是 Provider SLA。
- 同一 Mind 有 2 个付费任务各自发送超过 15 分钟仍未结算时，进入 `circuit_open`，禁止新的付费 Confirm／POST；15 分钟是本地止损窗口，不宣称 Provider 已失败。
- 熔断打开前已经发送的任务继续 GET 恢复，不再产生 POST 或额外 Cognition。
- 任一悬空任务得到合法完成只能把熔断转为 `half_open`；下一次付费尝试仍需新的精确确认，并且系统一次只允许 1 个 half-open 任务。
- half-open 任务完成后恢复 `closed`；再次超过止损窗口则重新 `open`。
- 所有者可以对一个具体 Preparation 做一次性 override，但确认页必须列出悬空任务、最早发送时间、当前余额观测和“Provider 可能再次收费”；override 不能成为全局永久开关。

阈值必须作为带版本的本地安全策略写入合同和回执，不能由前端静默修改。未来如果 Provider 发布可验证 SLA，可通过新 ADR 和合同测试调整，而不是追溯改写旧任务。

## 12. API 与 Web 产品面

API 提供四类语义端点，不暴露内部表结构：

1. 任务准备：返回精确 manifest、payload hash、到期时间和零外部效果声明。
2. 任务确认：验证 hash／authority head，创建 durable Action，立即返回 `taskId`。
3. 任务查询／列表：返回状态、普通语言解释、技术详情、可用操作和已验证结果链接。
4. 控制操作：发送前取消、发送后暂停本地检查、继续检查。

Web 增加统一 Task Inbox，并把 Trust Lens、Capture、Grounded Recall 和其他接入任务都导向相同的准备／确认／收件箱流程。

API 提供基于事件游标的 Server-Sent Events 通道，Web 使用 `Last-Event-ID` 重连；无法建立 SSE 时退回有界轮询。终态和 `attention_due` 先写 durable notification outbox，再由 Inbox 未读标记和本地通知适配器消费。浏览器／macOS 通知必须由用户手势显式启用，通知只写“任务已完成”或“任务需要关注”和 task ID，不包含记忆、问题或回复正文；权限被拒绝时 Inbox 未读标记仍是完整退路。

Continue Work 的本地确定性能力继续标记为 `continuum_local`。任何使用 Minds 的增强步骤必须走本设计的 `minds_paid` 任务协议；Stub／演示只允许出现在隔离 demo workspace，并持续显示 `SIMULATION`，不得占据真实入口、产生真实任务卡或被描述为 Continue Work 已完成。

`executionMode` 属于 Action／Task Summary 合同，不由浏览器自由填写。服务端根据 capability、实际 provider lane 和 workspace 类型确定它，至少区分 `continuum_local`、`minds_paid` 和 `simulation`；Confirmed Minds Task Preparation 必须恒为 `minds_paid`，本地与模拟任务不得伪造或复用该记录。

主界面只承诺可证明信息：

- “已发送，Minds 可能正在处理”；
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

## 14. 错误与安全策略

- Broker／Keychain 错误继续使用降敏分类；不得记录 Key、Authorization header 或完整 private input。
- API 错误返回稳定错误码、是否可重试、当前 Action 状态和下一安全操作。
- 回复解析失败保存 digest、长度、Provider identity 和分类，不保存到普通日志。
- Workspace、Preparation、Action、Gate、request 和 authority head 任一不匹配均失败关闭。
- 已使用／过期／hash 不符的确认不能创建 Action。
- 并发 Worker 通过现有 Action claim／effect key 语义确保只有一个执行者。
- 任何“重试”按钮都创建新的显式任务和新确认；它不能复用旧 effect key 发送第二次 POST。

## 15. 数据演进与恢复

实现预计需要下一 SQLite schema 版本，新增：

- immutable confirmed Minds task preparations；
- 最小 append-only recovery control observations 或等价事件；
- durable local notification outbox 及其本地投递／已读观察。

Action Events 继续是生命周期权威，不增加 `minds_jobs` 状态表；Task Inbox 从 Action、Minds Audit 和结果记录重建。

迁移必须先在一次性数据库中执行 `copy → migrate → verify → reopen → replay`。现有 explanation recovery 数据需有兼容测试。正式实现阶段不得自动迁移当前 live DB／Anchor；任何 live 切换必须另行展示精确迁移包、恢复点和所有者授权。

## 16. 实施分段

### A. Durable Task Foundation

Preparation 合同与持久化、精确确认、Action 创建、effect key、不重复 POST 和 Worker 领取。

### B. Universal Settlement

通用 Recovery Core、四类 finalizer、崩溃恢复、暂停／继续、消费安全熔断、诚实成本状态和悬空动作修复。

### C. Exact Scope and Consent

exact-scope 默认、父 scope 明示选择、payload／rendered hash 绑定、CLI 两阶段语法与回归。

### D. API and Web Product Surface

任务 API、Task Inbox、SSE／轮询恢复、本地通知 outbox、执行身份、真实／模拟分区、四类入口、普通用户文案、技术详情、可访问性和重启 smoke。

依赖顺序是 A → B → C → D；每段采用测试驱动，先定向验证，再受影响范围，最后根门。C 的 UI 可以在 A 的合同冻结后与 B 的部分内部工作并行，但不得先于权威与恢复语义上线。

## 17. 验证矩阵

### 17.1 合同与状态

- Preparation canonicalization、digest、expiry、Workspace 与 authority-head 绑定。
- Action 状态迁移、暂停非终态、取消仅限未发送。
- `attention_due`、`circuit_open`、`half_open` 的时间边界、并发和一次性 override。
- 重复 confirm、重复 Worker、重复 GET、重复 finalizer 的幂等／并发测试。

### 17.2 存储与恢复

- 原子写入和故障注入覆盖每个崩溃点。
- 重启、replay、projection rebuild、Anchor mismatch、READ_ONLY fail-closed。
- 一次性 schema migration、旧数据兼容和恢复演练。

### 17.3 Adapter 与 Controller

- POST 最多一次；`STARTED` 后所有路径只允许 GET。
- conversation／creation／explanation／capture 的新鲜回复识别、回显拒绝和 task-specific validation。
- scope exactness、父 scope opt-in、跨 Workspace 拒绝、hash 漂移拒绝。

### 17.4 API 与 Web

- Prepare 零写入／零外部效果；Confirm 立即返回 durable task ID。
- Inbox 刷新、页面关闭、API／Worker 重启后任务继续。
- 发送前取消、发送后暂停／继续、无虚假进度／ETA／费用。
- SSE 断线游标恢复、通知 outbox 重放／去重、通知正文零私人内容、权限拒绝时 Inbox 回退。
- `continuum_local`、`minds_paid`、`simulation` 不混淆；Stub 不能进入真实 Workspace／Inbox。
- 键盘、焦点、状态播报、窄屏和错误恢复。

### 17.5 安全与泄漏

- CLI、API、日志、错误、Gate、Action params 和审计摘要均不出现 Key 或未经允许的 private input。
- Broker 仍是唯一有权读取 Keychain Key 的进程。
- 恶意 scope、超大输入、符号链接／外部路径和并发跨 Workspace 探针。

### 17.6 完成门

实施完成声明前至少运行定向测试、包级测试、API／Web 集成、隔离 start → interact → stop → restart、生成文件检查、结构／边界门和 `CI=true corepack pnpm check`。

真实 Minds 验证是独立阶段：必须再次获得精确付费授权，使用非私人最小输入，限制 Cognition，先读后写，并单独报告外部效果。没有该阶段时只能声明本地 `OPERABLE` 范围，不能声明真实付费路径已经全面验证。

## 18. 本地验收标准

在不调用真实 Minds 的实现阶段，以下条件全部满足才可进入 live 验证决策：

1. 四类任务均可 prepare、精确 confirm，并立即得到 durable `taskId`。
2. `STARTED` 前取消保证零 POST。
3. 任意 `STARTED` 后崩溃矩阵中，POST 计数不超过 1。
4. Worker 重启后能只用持久状态继续 GET recovery。
5. 四类回复都能原子结算；中途故障不会留下“结果存在但 Action 未完成”的成功半状态。
6. exact scope 为默认；父 scope 未经逐项选择不进入 payload。
7. UI 明确区分暂停本地检查与取消 Provider 工作。
8. 成本卡只显示可证状态，不显示虚构单次金额或退款。
9. CLI 生成的每条 remediation 命令都被实际 parser 接受。
10. Task Inbox 可从权威记录重建，不依赖浏览器内存。
11. 目标测试、重启 smoke 与根门通过，Git diff 与文档声明一致。
12. 连续 2 个超过 15 分钟仍未知的付费任务会阻止新的发送；half-open 并发最多为 1。
13. 终态和需要关注状态生成一次耐久通知，通知不含私人正文，SSE 断线后可补收。
14. Continue Work 的本地、付费和模拟执行身份在 API、Inbox 与 Web 中一致且不可混淆。
15. 未授权情况下网络／Cognition／真实数据／live DB 写入均为零。

## 19. 外部授权边界

本设计的批准仅授权后续形成实施计划。它不自动授权代码修改，更不授权任何外部效果。

后续本地实施可在再次批准计划后使用：源码、测试、一次性数据库、假 Provider、loopback 服务和可重建临时目录。

以下事项始终需要单独、精确的所有者授权：

- 真实 Minds POST 或 Cognition 消耗；
- Keychain ACL／凭据安装或替换；
- live SQLite／Anchor 迁移；
- 真实消息、Circle／Equip、付款或账户变更；
- 应用安装、部署、发布或生产环境修改。

## 20. 当前状态与下一门

- 设计方向：`OWNER_APPROVED`。
- 书面规格：`COMPLETE_PENDING_OWNER_REVIEW`。
- 实施计划：`NOT_CREATED`。
- 产品代码：`NOT_MODIFIED_BY_THIS_DESIGN`。
- 数据库／Anchor：`NOT_MODIFIED`。
- 真实 Minds／Cognition：`NOT_CALLED`。
- 部署：`NOT_PERFORMED`。
- 独立审查：`not_performed`。

下一步是项目所有者复核本书面规格。复核通过后，才进入测试驱动的逐文件实施计划；实施本身仍需按该计划的检查点执行。
