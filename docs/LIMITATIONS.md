# Continuum 当前限制

> updated: 2026-08-09（完成度、整洁性与安全复核收尾）
> rule: 已实现能力、历史一次性 live 证据和仍待验证范围分别陈述

1. 当前是单机 SQLite 产品切片。写事务使用 `BEGIN IMMEDIATE` 与 5 秒 busy
   timeout。**已实测**：两个进程同时打开同一数据库时都会正常获得 `READ_WRITE`，
   交错写入互相可见（投影全部从 SQL 表读取，不在进程内缓存），重新打开后完整性
   校验通过（`scripts/operational-smoke.ts` 第 8 步）。因此
   `LOCKED_BY_ANOTHER_PROCESS` 是 SQLITE_BUSY 争用时的回退报告，不是「拒绝第二个
   实例」的保证——早期文档曾如此描述，已更正。**仍未验证**：跨进程高并发压力、
   网络文件系统（NFS/SMB）、多机部署。
2. API 只适用于本机演示。它在回环监听之外验证 Host、Origin 和 JSON 媒体类型，
   但没有账户登录、会话、RBAC、CSRF token、TLS、反向代理或远程部署安全模型；
   不得直接暴露到局域网或互联网。
3. 常驻 Worker 是**真实进程**：`apps/worker/src/bin.ts` → `main()`，`continuum-worker`
   bin，`corepack pnpm worker:start` 启动，SIGTERM 优雅停机，由根门中一个真实
   `spawn` 测试断言。它现在要求 `CONTINUUM_JOURNAL_ANCHOR_PATH`：无锚点的写入会
   让下一次带锚点开库变成 `READ_ONLY_INTEGRITY_FAILURE`（2026-08-08 实测），因此
   写入方必须能证明自己的写入已被锚定。**仍未实现**：进程守护与重启策略、服务注册、
   开机自启、告警、任务调度、持久卷、升级编排、部署回滚和灾难恢复。此前本条曾称
   Worker「没有任何调用方、没有进程入口、没有 bin」——那在进程落地后仍留了五个
   提交，是本轮更正的文档漂移。
4. Schema v6 迁移先在真实 live 库的隔离副本上演练，随后于 2026-08-08 在**真实
   live 库**上有人值守地执行并复验：`user_version` 5→6、`quick_check=ok`、
   `authorityIntegrity: verified`、`journalTailAnchor: verified`、8 条权威事件与
   14 条审计、2 条 grounded 回执、1 条座席绑定全部保持不变，锚点哈希
   `bdc0f093…` 前后一致。v4 迁移与重开此前也在真实本地库完成。2026-08-09
   又完成 live v8→v9 的派生 agency 投影迁移：16 张受保护权威／追加证据表摘要
   `acd4608c…e18f`、行数及 Anchor heads digest 前后不变，`quick_check=ok`。
   以上都不等同突然断电、磁盘写缓存失效、文件系统损坏或部署重新挂载测试。
5. 日志头锚点为了让主库事务和锚点推进原子化，必须位于主库目录之外但与主库在
   同一文件系统。当前 v2 载荷保护全 Workspace Memory Journal Head 向量与已登记的
   agency／action／observation／impact／gate／binding／Trust Lens authority journal
   heads；它不覆盖每张派生表或追加证据表，也不能抵抗同时替换主库与 Anchor 的
   管理员，更不是第二设备备份。外部已验证快照仍是恢复来源。
6. SQLite 和锚点文件的 append-only 由数据库触发器、Authorizer、开库校验和外部
   Head 对比共同防护；拥有文件系统写权限的攻击者仍可能同时替换主库与锚点。
   真正的抗管理员篡改需要用户另行决定远程 WORM／签名／硬件信任根。
7. Capture／Grounded 完成对及审阅／冲突事件与成功 Gate Receipt 已原子化；但
   Minds 网络调用与本地事务不可能共享原子提交。远端回复产生后、本地提交前崩溃
   会留下 STARTED，重试可能产生新的 Cognition 消耗。
8. 官方发送接口没有 Continuum 可用的幂等键。第一方 Transport 仍按已审计协议对
   HTTP 409 执行有限重试；若平台在歧义响应前已接受消息，理论上可能重复发送或
   重复计费。没有当前 live 证据足以安全改变该协议行为，因此该风险保持公开。
9. 历史指纹水位线依赖平台指纹中固定宽度时间前缀的已观察排序性质。回声守卫能
   拒绝 prompt 自身和旧回复，但无法把共享会话的自然语言历史变成密码学消息关联。
   超时后迟到的有效回复不会被后续请求收养，重新提问会产生新消耗。
10. Grounded Recall 在同一 Workspace 复用 `conversation` 线程。Nonce 与回执绑定
    当前请求和上下文，但 Mind 仍可看到旧轮次；本地只能验证引用成员资格、自洽性和
    诚实字段，不能证明被引记忆语义上蕴含每个回答断言。
11. Gate 的精确输入、确认和执行绑定阻止本地参数替换；它不把外部 Provider 输出
    升格为权威。Simulation Promotion 是人工采纳的新 manual Source，随后仍停在
    `pending_review`，需要另一轮人工审阅。
12. `attention.emit` 只接受注册规则确定性卡片并受可信时钟每日 7 次上限；当前没有
    常驻调度器。远程 Provider 派生的注意力保持 `external_untrusted` 并限制在
    `SIMULATION_ONLY`，不会推送到权威注意力面。
13. `followup` 的真实生成、真实 stateless 对照臂和置换探针 live 半环均未执行。
    Reconciliation 分类器 v1 主要做规范化逐字包含判断；蕴含关系无法本地确定时
    返回 `UNTESTABLE`。
14. 2026-08-06 完成首次极小范围真实合同闭环；2026-08-07 白天完成 GET-only
    复验；2026-08-07 晚在所有者明确授权下完成第二次窄范围付费闭环——单次
    grounded recall 经修复后的发送路径成功（清单哈希绑定双同意、诚实字段、
    回执配对、锚点复验）。该复验只覆盖 conversation 一条腿：capture、
    continue-work、displacement-probe 与 introduce 的付费路径仍未在修复后
    重发；真实 401／429、长 SSE 中断、多记忆大上下文、并发与长期协议漂移
    仍无付费 live 证据。
15. 平台 usage 端点只接受**不带任何查询参数**的调用（2026-08-11 live 实测：
    `interval`、`startTime`、`endTime` 的每种组合都返回 400，裸调用返回 200 与
    按日 bucket）。对账现已按该形状取到真实平台用量；但 bucket 按日聚合、平台
    计费异步入账，因此仍不能把消费精确归因到每个请求。此前把该缺口归因于
    「平台没有返回可识别行」是错误的，见第 142 条。
16. 当前依赖在现有安装／缓存环境通过构建与测试；没有针对当前完整锁文件执行全新
    空 pnpm Store 的离线安装证明。
17. 真实本地库保存的是单用户窄范围证据，不能当成生产数据规模、隐私评估或多租户
    隔离证明。没有复制任何外部项目数据；认证材料只由操作者批准的受控启动边界注入
    服务端进程，未被读取、记录、写入仓库或输出。
18. `independent_review: not_performed`。本轮审查与修复由同一执行主体完成，不冒充
    独立安全审计、发布批准或生产认证。
19. 正常可写 Store 启动会从权威事件重建派生投影，因此即使权威事件不变，FTS5 的
    物理页布局也可能变化；不能用整个 SQLite 文件哈希代替 Journal Head 语义校验。
    专用 `journal-anchor:verify` 已改在一致性临时副本上重建，保证源主库／锚点字节
    不变，但这不改变正常运行时的重放设计。
20. Adapter 和 live CLI 已把上游错误降为固定分类、数字状态与非秘密标识符；原始
    响应消息、请求配置和 Error cause 不进入可记录错误对象。该结论覆盖当前第一方
    调用路径，不替代进程级日志平台、崩溃收集器或未来新增 Transport 的独立审计。
21. 2026-08-07 晚观测到平台边缘对同一主机间歇返回连接重置（`ECONNRESET`），
    数分钟内可连续命中。Transport 已为幂等 GET 增加单次有界重试；连续两次
    重置仍会如实失败（当晚 reconcile 首次尝试即如此，重试后成功）。POST 一律
    不做连接级重试，避免重复发送与重复计费；该边缘不稳定性无法本地修复。
22. `Continuum.app` 是未签名、未公证的本机启动器：仅在本机 Finder 可直接
    使用；带隔离属性传播到其他机器会被 Gatekeeper 拦截。启动器把仓库绝对
    路径固化在构建产物内，仓库移动后需 `corepack pnpm desktop:build` 重建；
    其余配置每次启动都从 `data/live/live-identity.json` 现读。没有开机自启、
    菜单栏常驻或多实例管理——这是刻意保持的小而可控形态。
23. 创始 introduce（2026-08-06）早于审计化消息路径，没有审计行；live 座席
    绑定如实记录为 `operator_attested`（以其后首个被接受合同调用的 STARTED
    时间为锚点），不冒充 `audited_interaction`。下一次真正重发 introduce
    （仅限新 Alias 或 tenet 失效时）会产生可审计对，届时可追加 audited 版本。
24. 追加式历史按原样展示：2026-08-06 切断前落库的模拟记录在其 digest 链内
    携带旧的主体显示名，桌面按历史事实显示；改写它等于伪造记录（ADR-004 的
    豁免正是密封存量数据）。运行时新记录只使用现名。
25. 「把执行结果回传给任务 Alias 的受控反馈」与 `followup` Alias 的解释生成
    都是付费动作，保持在明确授权门后未实现；注意力卡片的触发事实全部来自
    事件与确定性规则，本轮没有任何模型生成的卡片内容。

## 可验证智能体层（2026-08-08 新增）

26. 行动平面目前只注册了**一个**真实适配器（`export.continuity.brief`，本机文件
    导出，零消耗、零第三方）。它证明的是机制——尝试先于效果、独立读回、
    `completion_unknown` 诚实、effectKey 幂等、每日预算、可达的对账（reconcile）
    ——**不是**远程发布、
    支付或消息发送能力。任何此类能力目前都不存在，会以
    `CapabilityGap(availability: absent)` 表达。
27. 能力获取流水线止步于 adapter 提案：`AcquisitionCandidate` 可以记录候选与
    shadow test，但**运行时不会自我扩展能力注册表**。注册表是代码，新增能力必须
    经代码审查与门禁。这是刻意的边界，不是未完成的功能。
28. 约束的机器可判定部分只有 `verdict_cap`（收紧裁决）与 `declarative_only`
    （仅陈述、不参与裁决）两种。更细的条件表达式（时间窗、配额、数据类别）尚未
    实现；此类约束目前只能以 `declarative_only` 记录并由人类判读。
29. 影响图只包含**被显式声明的**边：声明自身推导的证据边（意图/约束/决策→记忆、
    决策→约束/意图、目标→决策/意图、任务→目标），以及动作请求时记录的
    动作→任务/目标边。它不会自动发现代码级或数据级的隐式依赖，因此
    `RepairProposal` 的覆盖范围以已登记的边为准，并在截断时显式上报。
30. `CapabilityReliability.userCorrections` 已统计 `correctedRef.kind === 'action'` 的
    RepairProposal，并通过动作保存的 `capabilityId` 归属到具体能力。它只代表所有者
    在 Continuum 中提交的修复提案；在外部直接手工修正文件或结果而未登记提案时仍
    不可见，因此 0 不能被解读为现实中从未发生纠正。
31. Context Compiler 的预算裁剪按固定上限执行（意图 32、约束 64、记忆 128 等），
    被裁剪项以 `budget` 原因登记，`unknowns`／`conflicts`／`excluded` 超限时追加
    显式的省略提示。它没有相关性排序：超限时保留的是 ID 排序靠前的记录，而不是
    最相关的记录。
32. 本轮全部为同一执行主体的实现与自审查，`independent_review: not_performed`。
    真实付费 Minds 路径本轮**未**重新执行；capture／continue-work／introduce 的
    付费腿仍以历史证据为准。

33. ~~补偿没有调用方~~ **已过时，本轮更正**：`compensateAction` 由 `action.compensate`
    能力经 `/actions/compensate` 与桌面「撤销并复验」抵达，`compensation_started`／
    `compensated` 都有产生路径。仍然成立的残余限制见第 52 条：补偿没有自动重试。
34. ~~`notifyOwner` 无人读取~~ **已过时，本轮更正**：由注册的注意力规则
    （`attention-rules.ts`）强制执行并有回归测试。此前本条与同一文件第 48 条、
    `docs/CLAIMS.md` 的「完成轮新增」段落互相矛盾。
35. **已收窄但尚未完全结构化消除。** `beginActionAttempt` 现在要求 pre-effect
    marker 与预算／授权预留使用同一 proposalId 和 capability，并要求目标 action
    已有同 Workspace 的 `authorized` 事件及成功 `action.request` 回执；普通 transition
    入口也拒绝写入 pre-effect marker。残余边界是：效果尚未返回时不可能已有成功
    回执，因此本次执行 Proposal 本身没有独立的 durable pre-effect authorization
    journal。未来引入多适配器或多写入者前，建议增加一次性执行票据，而不是继续只靠
    marker + reservation + 原 action 授权证明。
36. ~~成功回执未校验同一能力。~~ **已修复。** agency 声明／修复、action 各阶段／
    补偿与 impact edge 现在都根据实际 event kind 推导唯一授权 capability，并要求
    同 Workspace、同 proposalId、成功 outcome 的匹配回执；不相关能力回执会失败关闭。
37. ~~`agency_records.record_id` 是跨 Workspace 全局主键。~~ **已修复。** Schema v9
    将这个可重建投影的主键改为 `(workspace_id, record_id)`，所有查询显式携带
    Workspace；v6／v7／v8→v9 参数化迁移测试证明权威事件不变、相同 recordId 可在
    两个 Workspace 共存，live v8→v9 迁移也保持全部受保护日志摘要不变。

## 完成轮之后仍然存在的限制（2026-08-08，两轮子智能体审查后如实登记）

38. **门没有 requestId 幂等重放**。真正的幂等边界是各自具体的机制：effectKey
    的进行中占用、确定性记录身份、注意力去重键、声明的逐字节重放。能力清单中
    原本声称「同 requestId 重放返回既有回执」的字样已更正为实际行为。API 每次
    调用都生成新的 requestId，客户端目前也无法指定。
39. **`cancelled` 动作状态是死 schema**。状态机、存储 CHECK 与合同都允许它，但
    没有任何代码构造它：授权后改变主意只能等到结算或对账，不能主动取消。
40. **`requested` 与 `authorized` 在同一事务同一时刻写入**，`authorized` 事件不
    携带批准者、授权 id、范围或有效期。原计划要求二者可分离（谁请求、谁批准），
    目前只是一个标签。
41. **计划的完成推导没有输入**。`done_unverified → done_verified` 的推导已实现
    并有测试，但没有任何代码把任务写成 `done_unverified`：已验证的动作不会回写
    它所服务的任务。`GoalStatus.achieved`、`completionCondition` 与
    `PlanTaskRecord.blockers` 目前没有读者。
42. **约束解析的 `advisory` 与 `excluded` 输出被计算后丢弃**。仅声明型约束
    （`declarative_only`）在裁决、回执与桌面上都不可见；被排除的约束同样不可见。
    文件注释称其「被登记而非静默」，就该注释的字面含义而言目前只在返回值中成立。
43. **`memory_events` 是唯一没有回执配对要求的权威日志**。API 只能经门抵达它，
    但 `appendDomainEvent` 是公开方法：「一切权威写入都经过一道门」对这张表是
    约定而非结构性强制，其余日志都有开库回执配对校验。
44. **开库校验与投影重建是全量的，没有保留或压缩策略**。每次打开都
    `.all()` 全部权威日志并重建全部投影；v6 各表只追加且由触发器与 authorizer
    保护，任何人（包括所有者）都无法删除行。数据量增长后打开成本线性上升，
    尚未测量到实际拐点。
45. **`absent` / `gated` 由一个合并的可达集合判定**，该集合同时排除
    `dispatch != 'gate'` 与无适配器的能力；`precondition_unmet` 目前没有产生者。
    因此 `source.capture`、`recall.answer` 这类专用流程能力会被标为 `gated`。
46. **上下文编译器不在推理座席的必经路径上**。`ContinueWorkController` 仍使用
    `assembleCreativeSlice`（只有记忆与冲突），因此意图、约束与决策在生成时对
    Mind 不可见；`ContextPackage.contentSha256` 计算出来但没有绑定到任何回执。
47. **桌面只提供意图与约束的声明表单**。决策、目标、任务与授权仍需通过 API 的
    两步确认流程声明（`/agency/presentation` → `/agency/declare`）。

48. **本轮探针式对抗验证发现的 5 项 CRITICAL 均已修复并有可变异测试保护**，但
    必须如实记录它们曾在**全绿测试套件下存在**：预留-结算之间任何中断都会永久
    锁死数据库；`provenance()` 的 schema 错误在文件已落盘后逃逸 `executeAction`；
    pre-v6 备份在 `inspectOnly` 下 `status()` 抛错（因此完全无法报告问题）；
    每次被拒的注意力发射仍持久化一条回执，使空闲工作区无界增长且扫描成本随时间
    二次方上升；补偿以**重算**期望自证「已撤销」，使空操作补偿被记为成功。
    结论不是「现在没有缺陷」，而是「测试通过 ≠ 系统正确」，只有驱动真实代码路径
    的探针才发现了它们。
49. **`journalAnchorCoverage` 的发现是真实的**：本次为该字段接上操作员出口后，
    owner 的 live Anchor 立刻被报告为 v1（仅覆盖 `memory_events`）。已在本任务
    中原地升级为 v2 全覆盖并复验通过。此前所有登记备份中的 Anchor 副本仍是 v1
    覆盖，恢复后需再运行一次 `journal-anchor:bootstrap`。
50. **`action.request` 与执行是分别计费的授权用量**：一个 `maxUses: N` 的授权，
    完成一次完整动作会消耗 2 个用量（占用 effectKey 一次、运行效果一次）。这是
    有意的分离，但会让「N 次授权 = N 次动作」的直觉出错。
51. **并发授权上限的证据是存储层的归约形式**，不是端到端的双 `executeAction`
    竞态：控制器层的竞态测试需要一个已注册操作员来满足非人类主体的确认要求，
    当前测试夹具没有该设置。存储层测试直接驱动两次无回执的 pre-effect 预留，
    这正是竞态窗口的归约，并且已验证在旧计数规则下失败。
52. **`compensation_started` 现在可对账，但仍无自动重试**：需要操作员显式发起
    `action.reconcile`。扫描器会把它列为未结算并可发卡，但不会自行修复。

## 本轮（2026-08-08 产品与真实行为轮）新增与更正

53. **`pnpm worker:start` 曾能锁死所有者的数据库。** Worker 把
    `CONTINUUM_JOURNAL_ANCHOR_PATH` 当作可选：缺它时照常打开并写入，而无锚点的
    写入推进日志头却不推进锚点，下一次带锚点开库（即所有者的桌面）就变成
    `READ_ONLY_INTEGRITY_FAILURE`，启动器随即建议从备份恢复。已实测复现
    （见 `.agent-tmp` 探针与 `refuses to start without a journal anchor` 回归测试），
    现已改为必填。**这类缺陷在全绿测试下存在过**：既有测试恰好断言
    `journalAnchorPath === null`，把缺陷写成了期望。
54. **桌面的「采纳方向 N」是一个死按钮。** `/promote` 要求确认哈希，页面从不发送，
    因此每次点击都是 400；API 测试自己算了哈希，所以套件一直是绿的。现已新增
    `/promote/presentation`，页面先取哈希再提交，并有一条断言「旧载荷仍得 400」
    的回归测试。
55. **`docs/DEMO.md` 的启动示例给了合同拒绝的 workspace id**（`ws_` 而非 `wsp_`）。
    照抄的人会得到十个面板全部 400 的工作台。已更正，并让 `apps/api/src/main.ts`
    在启动时校验 `CONTINUUM_WORKSPACE_ID` 与 `CONTINUUM_MIND_ID`，失败即退出 2
    并说明期望形状，而不是把坏值发到每一条路由。
56. **授权用量规则曾有三份实现，其中两份在决策路径上。** 存储层按预留计数
    （本任务早前的修复），而门的 policy context 与桌面的能力清单仍各自按**已结算
    回执**计数。后果：一次已预留未结算的用量对二者读作 0，它们会放行并展示一个
    存储层随后拒绝的能力。现已统一到 `store.delegationUsesByGrantId()`，两份副本删除。
57. **桌面的失败是静默的。** `sweep`／`actCard`／`snoozeCard`／`review`／
    `runContinue`／`promote` 六个处理器没有任何 catch：被拒的扫描或过期的决策产生
    未处理的 Promise 拒绝，页面看上去毫无反应。现在每个按钮都经同一个 `run()`
    守卫：飞行中禁用（避免二次提交变成第二次尝试）、失败转成一句话。
58. **错误信息此前不可行动。** 页面渲染 `JSON.stringify(payload.error)`，所以
    Zod 校验失败只显示 `"invalid_request"`，而指出哪个字段错了的 `issues` 被丢弃；
    回执的 `detail`（拒绝原因）从不显示。现已全部呈现。
59. **扫描曾把「预算推迟」报告成「无事发生」。** 达到每日发射上限时卡片被推迟为
    可查询而非丢弃，但摘要只数 emitted/expired/resurfaced，于是恰好在有事的那天
    告诉所有者没事。现在分别报告推迟与去重数量。
60. **表头计数只在启动时读一次。** 批准一条记忆后，表头仍显示「事件 0 · 回执 0」，
    而库里已有 5 条事件。现在每次刷新都重读 `/api/status`。
61. **`.sub` 与 `.cardhead` 两个类此前没有 CSS 规则**（`.sub` 只在 `header` 下定义）：
    页面正文里所有次要说明都以正文字号渲染，没有层级。已补。
62. **本轮新增 `memory.note.capture`**：所有者可以在桌面直接写下一条记忆。此前
    工作台没有任何输入路径——只能由模拟草稿采纳而来，而模拟需要座席。新能力是
    本机、零 Cognition、无第三方，走同一道门，落在 `pending_review`，仍需另一轮
    人工审批。它与采纳共用一个 `buildManualCandidatePlan`；两条流水线的确定性
    身份命名空间由 golden 值测试钉住。
63. **本轮发现并修复的自造缺陷**：笔记身份最初未纳入 `scopePath` 与 `type`，
    于是同一主题在不同 scope 下会重放成同一条记忆（两个不同的东西被折叠成一个）。
    由「不同 scope 必须分开」这条碰撞测试当场发现。
64. **仍未处理的效率事实（如实登记，未优化）**：Anchor v2 让每次写入提交都对七张
    辅助日志各做一次 `COUNT(*)` 全表统计，成本随行数线性增长；`listGateReceipts`
    是无过滤全表载入且有多个热点调用方。本机单用户数据量下没有观察到实际影响，
    也**没有做过测量**，因此本轮不做没有依据的优化。
65. ~~根级桌面启动器测试探测固定端口 8791。~~ **已修复。** 测试现在由自身在
    ephemeral port 上建立 TCP guard，并把该端口写入隔离 identity；不会再误把其他
    本机进程当作 Continuum，也不会清理不属于测试的进程或文件。
66. `independent_review: not_performed`。本轮的审查代理在会话用量上限处中断
    （52 个中 12 个完成），其余结论均由本执行主体亲自核对代码或实测复现后采用；
    未经核对的代理结论没有进入本文件。

## 本轮收尾时的两项如实说明

67. **本仓库在本轮收尾时有第二个 Claude Code 会话并发工作。** 它于
    2026-08-08 17:22 取了自己的已验证基线
    （`CONTINUUM-TRUST-LENS-BASELINE-20260808-172235-c5be1ce5`，覆盖当时全部
    tracked/untracked 改动，含本轮的在制品），并在 `packages/bazaar-trust-lens/`
    构建一个只读的 Bazaar 能力尽调模块；其源文件在本轮验证期间仍在被写入
    （`normalize.ts` 在两次读取之间从 10,638 增长到 11,811 字节）。本轮**没有
    读取、修改或删除**该目录的任何文件，也没有回退它对 `BACKUP_MANIFEST.md`、
    `BACKUP_POLICY.md` 与 `pnpm-lock.yaml` 的追加，并且只提交了本轮自己改动的
    明确路径。
68. **因此本轮没有一次覆盖全仓库的绿色 `pnpm check`。** 最后一次全绿全量门禁在
    17:49（该模块落地之前）。此后 `corepack pnpm -r typecheck` 会因
    `packages/bazaar-trust-lens/src/analyze.ts` 的在制品类型错误而失败——那是另一个
    会话尚未完成的工作，不是本轮引入的缺陷。本轮改动的范围已逐包验证：
    contracts 54、storage-sqlite 57、controller 162、agency 26、memory-kernel 23、
    memory-domain 14、minds-adapter 61、reconciliation 10、api 24、worker 14，
    根级 21，加 `scripts/operational-smoke.ts` 全步骤通过。
    **`docs/STATUS.md` 因此保持在上一次全量门禁的投影上，未重新生成**：它是
    `pnpm check` 的投影，在无法取得全仓库绿色门禁时重新生成会写入一个不成立的
    数字。这一条在另一会话完成后应当由一次真实的 `pnpm status:generate` 消除。

## Bazaar Trust Lens 收尾更正与残余边界（2026-08-08）

69. **第 68 条的临时阻塞已经解除。** Bazaar Trust Lens 当时的在制类型错误已修复；
    v0.1 收尾为 25/25 包测试与 491 项根级投影。Personal Trust Lens 继续增加的测试与
    当前总数以重新生成的 `docs/STATUS.md` 为准；旧数字只保留为阶段证据。
70. **公开 Bazaar 元数据不完整且可能自相矛盾。** 真实 Gmail Suite v3 的 list
    `toolCount=60`、detail 只有 30 条工具；Skill detail 可能没有 tools。报告保留矛盾
    和 unknown，但无法知道遗漏的是哪些工具，也不能据此排除未返回的高影响能力。
71. **分类器是有界启发式，不是语义证明。** 当前使用返回 HTTP method 与有限英语
    动作词典；陌生命名、非英语描述、间接副作用、条件权限和数据依赖可能不被识别。
    `NONE_OBSERVED` 只表示当前元数据未匹配，不表示能力不存在。
72. **没有运行时或身份验证。** 本模块没有 Equip、沙盒执行、OAuth grant 读取、
    供应商法律身份验证、源码审计、漏洞数据库、行为模拟或攻击测试；`tier=verified`
    仅按原始 catalog 字段显示。
73. **delta 不是自动漂移检测。** fingerprint 与 `diff before after` 能比较用户明确
    提供的两份报告，但没有采样调度、持久历史、缺失响应解释或告警。工具消失既可能
    是上游删除，也可能是目录暂时少返回，本模块不会猜测。
74. **Minds 个性化解释已构建并接入桌面 API，但付费 live 调用仍未执行。** 选择性
    human-approved 上下文、精确 egress approval、固定输出 schema、预算／悬空调用门、
    SQLite v8 原子收据、重放和“不改写确定性报告”测试已经成立；真实 API/Web 也完成
    公开搜索、检查、选记忆和 prepare。新 Keychain API Channel 是给 Agent 的独立
    只读边界，不把 Key 注入桌面 API 进程，也不把用户对“只读连通”的授权
    扩大成付费 explanation 授权。
75. **独立审查未执行。** 本轮调查、实现、测试与审查由同一执行主体完成；真实公开
    GET 与浏览器渲染提高了证据等级，但不构成第三方安全或发布审查。
76. **远端调用和 SQLite 不能分布式原子提交。** 进程在回复与本地提交之间崩溃会
    留下 STARTED-only；默认不自动重试，以免重复计费。该状态不再永久锁死 API：操作者
    检查审计和 Minds 历史后，可用 `CONTINUUM_ACKNOWLEDGE_DANGLING` 精确确认旧
    interaction 再重启。此确认不会恢复已经丢失的结构化解释，也不能证明平台侧是否
    计费；它只是审计后继续运行的显式选择。
77. **桌面启动器仍不读取秘密。** 双击 `Continuum.app` 能运行公开报告与 prepare，
    但不会从 Builder Console、浏览器会话或 Keychain 提取 Key。已批准并实现的
    Keychain 集成只属于独立签名 Broker，不改变桌面应用的账户边界。
    （2026-08-15 注：本条继续成立——启动器至今不接触任何秘密。补充事实：它现在
    是付费尝试上限 `CONTINUUM_MINDS_PAID_ATTEMPT_CAP` 跨 `env -i` 进入双击 API
    进程的唯一携带者（校验 0–8、非法值失败关闭），并同时携带 `HOME` 使 Broker
    Socket 可解析；付费上限是非秘密 rollout 配置，不是凭据。）
78. **分类器仍是启发式。** 对 `ExecuteAction` 这类通用 broker，当前会把已观察到的
    POST／OAuth 连接标为 write/authority，并把未公开下游的删除、通信、财务标为
    unknown；这比 `none_observed` 诚实，但不是实际下游能力枚举。读取型 POST 仅在名称／
    描述清楚呈读取形态且无变更信号时保持 read-only，仍可能遇到陌生命名误判。
79. **通道是多 provider 架构，但当前只有一个真实 provider。** 仓库当前只声明
    `MINDS_BUILDER_API_KEY`，因此只注册并实调了 Minds。下一个 API 不是“放一个 Key 就
    自动猜路由”；还必须加入审计过的 origin、认证、操作和参数合同。
80. **故意不支持 Agent 可写的动态 provider 配置。** 因为 Agent 与 Broker 处在同一
    macOS 用户下，如果 Broker 信任一份 Agent 能改的 URL/Header 清单，它就可以把 Key
    发到任意主机。编译期注册表是必要边界，不是多余复杂度。
81. **macOS Keychain ACL API 已 deprecated。** 当前接口仍是绑定 trusted application
    并阻止 `/usr/bin/security` 直读的可用系统能力；macOS 升级或 Broker 签名变化后
    必须重新授权和实调，不能仅依赖旧测试。
82. **这不是硬件安全模块。** 边界防止 Agent/MCP/普通日志取得 Key，不声称能
    抵抗 root、内核、调试器、已获得本机交互授权的恶意程序，或同用户对 Broker
    内存的攻击。
83. `independent_review: not_performed`。本通道由同一执行主体实现、对抗性自审与实调；
    它不构成第三方渗透、Apple 认证或生产安全保证。
84. **当前 Minds Builder 只读合同存在上游差异。** 2026-08-09 经修复后的受限
    `minds list` 到达官方 `/v1/humans/{humanId}/minds`，但返回 HTTP 400；同一凭据对
    已登记 live Mind 执行 `/v1/minds/{mindId}` 返回 HTTP 200，却只有 `mindId/name`，没有
    当前官方 CLI 文档写明的 email、walletAddress 或 chain。原生 Broker 的路径、
    `humanId` JWT claim 解析与本机官方 client-lib 0.1.3 一致；本地不得用
    `live-identity.json` 合成 list，也不得伪造缺失字段。需要 Minds 官方确认账户路由或
    API/文档漂移；在此之前不能宣称用户要求的全部 live 读取均退出 0。

## 完成度、整洁性与安全复核（2026-08-09）

85. **当前批准的本地产品范围已完整跑通，不等于生产落地。** 最终机器投影为
    259 个正式路径、root 23 + packages 503 = 526 项测试，类型检查、构建、原生
    Broker 离线自检、文件型 SQLite/Anchor 冒烟、浏览器真实流程和 live v9 重开均通过。
    仍没有远程认证、TLS、生产持久卷、守护／告警、升级编排、灾难恢复或发布证据，
    所以最高事实等级仍是 `LOCAL_OPERABLE`，不是 `LANDED`。
86. **依赖审计不是漏洞不存在证明。** `pnpm audit --prod --audit-level=low` 对当前唯一
    production dependency 报告 0 个已知 advisory；本轮也对回环请求、Socket 请求大小、
    动态 SQL 白名单、进程启动方式、日志降敏和 Workspace 边界做了源码复核。它不能
    替代不同人员的渗透测试、供应链签名验证或未知漏洞发现。
87. **Swift Keychain ACL 接口仍有 deprecation warning。** 当前构建、签名和零读取
    self-test 通过，但 `SecKeychain*`／`SecACL*` 属于 Apple 已弃用 API；迁移到新的
    Secret Management／授权机制会改变宿主安全模型，需单独架构决定与实机验证，
    不能在本轮静默替换。
88. **本轮没有运行宿主级 `secret-broker:verify`。** 该入口会检查已安装 Broker、
    Keychain ACL 与宿主连接状态；用户本轮明确要求先不处理充值，且完成本地代码审计
    不需要接触凭据或宿主授权元数据。仓库内 Broker 构建、协议、大小门和离线自检已
    通过，但不把它冒充当前宿主安装状态。
89. **没有付费或外部写入证据。** 本轮未调用真实 Minds、未读取 Keychain Key、未
    Equip、未发送消息、未部署、未发布、未安装，也未产生 Cognition 消耗；因此这些
    路径维持既有历史/未验证等级，不能从 526 项本地绿色测试外推为当前可用。
90. `independent_review: not_performed`。全部实现、诊断、安全复核和浏览器验证由同一
    执行主体完成；结论是当前定义范围内未发现阻塞本地运行的已知问题，不是独立安全
    认证或发布批准。

## Continuum Colophon 本地 MVP 边界（2026-08-10）

91. **交接与贡献目前是人工观察，不是 Provider 审计。** 页面生成精确 Capsule，用户
    自己复制并在外部完成交接，再人工确认 Receipt；Mind 输出和 recall 也由用户粘贴，
    固定为 `operator_attested`。当前 Colophon UI/API 没有接线
    `controller_observed` 的真实 interactionId/reply fingerprint 路径。
92. **Continuum 不能执行或证明 Provider 侧 Lease。** 人工交接固定
    `lease_enforcement=not_enforceable_externally`，retention 为 `provider_unknown`，
    propagation 为 `unknown`。本地 lease 只限制何时可以登记交接，不会让已复制内容
    从 Provider、聊天记录或系统剪贴板中自动消失。
93. **复制按钮会把 Capsule 放入系统剪贴板。** 这是用户显式触发的本地效果，不是
    Minds 发送；但剪贴板可被其他获授权应用或同步服务读取，Continuum 当前不做安全
    剪贴板、自动清空或平台级数据防泄漏。高敏感交接应由用户先检查精确 JSON。
94. **Policy-constrained Context Minimization 不是语义最小化证明。** 当前能证明的是
    父→子非公开 creator context 没有新增、变形、遗漏排除或复活；它不能证明保留的
    每句话在语义上都是完成任务的绝对最小集合，也不能判断用户最初输入是否过度披露。
95. **本地数据库内容未加密。** Artifact 原文、实际披露的 minimalContext、人工粘贴的
    Mind 输出和 recall 原文保存在本地 SQLite；excludedContext 不复制被排除原文，
    但这不能替代磁盘加密、账户隔离、备份加密和端点安全。
96. **API 仍是单用户 loopback 边界。** Host/Origin/JSON 防护和 Workspace 过滤已有
    测试，但没有登录、TLS、RBAC、CSRF token、远程租户模型或恶意本机进程隔离；任何
    能访问同一用户回环端口的本机代码都不应被视为不可信多租户。
97. **准备态是有界、易失的。** Capsule preview 与 mutation plan 各最多保留 128 条，
    到期会清除，进程重启会全部丢失；这是为了不把未确认计划伪装成权威。代价是确认
    页面跨重启不能恢复，必须重新生成并重新核对。
98. **没有真实多 Mind live 演示。** 浏览器完成的是隔离本地 API/SQLite 全流程，Mind
    结果由操作者输入，Cognition 为 0；它证明产品控制流和账本，不证明 Minds 当前
    账户路由、生成质量、跨 Alias 长期记忆或平台稳定性。
99. **没有自动 Circle、Alias 管理或发布。** `recipientMindId` 与独立 Alias 由用户
    提供；Continuum 不创建/修改 Circle、不发送 Telegram、不 Equip、不替用户发布。
    `published` 只是用户提供的外部发布观察记录，固定 external effect=false。
100. **这不是法律作者或版权裁决系统。** Claim 固定为
    `Machine-verifiable Observed Contribution Lineage`，法律作者认证恒 false；账本
    不能替代合同、版权登记、平台条款、争议调查或法院判断。
101. **容量与部署尚未验证。** 合同对单项目 artifacts/capsules 等集合设有 512 上限、
    API Body 1 MiB、单内容 500,000 字符等保护，但没有做接近上限的性能、并发 writer、
    长时间运行、突然断电、生产持久卷、远程备份恢复或浏览器兼容矩阵测试。
102. **独立审查未执行。** 本轮合同、实现、修复、浏览器验证和安全审查由同一执行主体
    完成；`independent_review: not_performed`。本地全绿不能升格为第三方安全认证、
    Provider 审计或生产发布批准。

## Colophon Seal 本地实验实现边界（2026-08-10）

103. **Trust Core 仅达到本地实验实现。** `packages/colophon-seal`、同库 CLI、Schema v12、
     Controller、API 与 Web Laboratory 已形成真实运行路径；这不是生产 Profile，且没有
     WebAuthn、COSE/SCITT 互操作、外部 Transparency/Witness/Status Service、真实交易
     对手凭据或部署证据。实现前冻结规范仍是审查基线，ADR-010 另行记录“先实现，再审查”。
104. **Gate 不是 Counterparty Signature。** 现有确认表示 Continuum 内部的人类授权，
     服务器仍能写入该记录；没有由交易对手控制凭据生成并被独立验证的签名，因此旧
     `approved` Event 不能自动达到 A1/A2。
105. **本地 Journal Anchor 不是独立透明度。** 它与数据库处于同一运营边界，能检测
     一部分日志头回退，但不能单独阻止或公开发现运营方向两个验证者展示不同历史，
     不能达到 A3。
106. **WebAuthn 不自动证明法律身份。** 即使未来断言签名有效，也只直接证明已注册凭据
     控制；账号绑定、Credential Registry 与法律身份仍需要各自信任根和证据。
107. **SCITT 对齐不等于 SCITT 合规。** RFC 9943 的单 Issuer Statement、多人 WebAuthn
     Assertion、COSE Sign1 与 Colophon Checkpoint 如何互操作仍待专家审查和测试。
108. **防分叉是有条件可检测。** 外部锚、冲突槽、共同创世 Subject、Witness/Monitor
     和 Trust Store 任一缺失都会降低 `equivocation_detectability`；禁止宣传绝对
     non-equivocation。
109. **离线 Bundle 不知道未来状态。** 它只能报告 `status_as_of`；超过 Profile 的
     freshness 窗口必须是 `STALE`，不能声称目前仍未被争议、撤回、替代或受密钥妥协
     影响。
110. **私有证明仍泄漏元数据。** 在 Padding 等 Layer 2 经过独立审查前，RFC 9162/9942
     风格 Inclusion Proof 会暴露 Tree Size/Leaf Position；稳定 Credential、时间桶和
     Anchor 频率也可能形成关联线索。
111. **独立密码学审查仍是生产采用的门。** 所有者已把顺序改为“先实现，再审查”，
     因此本地实验实现可以继续；但模型只能做对抗性自审。具名专家仍须同时审查冻结
     规范、实现级 Review Packet、测试向量和精确源码摘要。当前
     `independent_crypto_review=none`、
     `production_security_approval=false`。
112. **CLI 不是独立实现或独立审查。** `apps/colophon-verifier` 与 API/Controller 复用
     同一个 `@continuum/colophon-seal` 包。分进程、禁网络、禁私钥和分离 Trust Store
     能缩小运行边界，却不能发现共享算法缺陷。
113. **持久记录不能脱离原 Trust Store 重验密码学。** SQLite 保存完整纯数据 Bundle、
     Verifier Report 及其摘要，以保留被验证对象；它刻意不保存 Trust Store 公钥或任何
     私钥。要重验签名，审计方必须取得摘要完全一致的外部 Trust Store；仅重开库能验证
     Bundle 结构、追加链、配对和摘要内部一致性，不能重演外部密码学判断。Bundle 本身
     也可能包含经选择披露的内容，因此备份与数据库访问控制必须覆盖这类数据。
114. **签名时间不是可信时间戳。** 实验 Profile 没有 TSA 或透明日志证明每条签名实际在
     `signed_at` 时刻产生，因此只要某凭据在验证时已 revoked/compromised，当前实现就
     拒绝用历史 `signed_at` 规避状态；这会牺牲一部分历史可验证性来防止倒签。
115. **签名 Status Snapshot 不等于完整状态日志。** 当前可以验证签名状态、前驱与
     freshness，但没有外部 completeness oracle、split-genesis monitor 或持续 Witness；
     Bundle 的 `status_as_of` 仍可能遗漏验证者从未见到的分支，相关结论必须保留
     `NOT_PROVEN`/Non-claims。
116. **最小披露检查不是通用 DLP。** 编译器检查声明范围、计数、Non-claims、Audience、
     commitment 与已知敏感字段；它不能识别任意业务字段里伪装的秘密。Web 的字段名
     扫描只是附加拒绝规则，不得宣传为自动隐私证明。
117. **容量上限不相同。** 核心 Bundle 上限为 4 MiB，API Body 和 Web 文件装载上限为
     1 MiB；对象 512、叶 65,536 等限制是拒绝资源滥用的实验上限，不是性能承诺。
118. ~~**真实 live 库仍是 v10。**~~ **该历史限制已由 2026-08-11 干净切换取代。**
     原 v12 数据库与匹配 Anchor 已按原哈希只读归档；当前活动对为 Schema v13 +
     Anchor payload v4，只恢复经正常 Capture／人工 Review／APPROVE 产生的一条活动记忆。
     归档和活动对的精确路径、摘要与恢复方法见
     `docs/LIVE-V13-CUTOVER-EVIDENCE-2026-08-11.json`。
119. **Signer Policy 仍缺少外部策略根。** 当前实现会把签名角色、主体、阈值和 Claim
     Version 精确绑定到编译结果并在验证时重算，但策略仍由同一实验编译路径写入
     Bundle；还没有独立 Policy Registry、策略摘要见证或治理变更日志，因此不能把
     “策略自洽”升格为“外部机构认可该策略”。
120. **API 与原始文件字节的证明层级不同。** Web Laboratory 会对文件执行 fatal UTF-8、
     BOM、canonical JSON、Unicode 与安全整数检查，CLI 也验证精确文件字节；直接 API
     调用只收到已经被 HTTP JSON parser 解析的对象，因此能验证规范化语义，不能追溯
     客户端最初上传的字节是否 canonical。需要精确字节证据时必须使用文件入口或未来的
     `application/octet-stream` 验证端点。
121. **不同签名主体不等于组织独立。** A2 实验策略已要求至少两个不同 principal，A3
     receipt 也必须使用不同于 compiler 的 principal/key；但 Trust Store 没有组织控制权、
     雇佣关系或共同受控硬件的证明。当前机器只能证明凭据和声明主体不同，不能证明法律、
     经济或运营意义上的独立性。
122. **A、N、D、T 不可合并。** 高 A 不证明防分叉，高 N 不证明实现正确，高 D 不证明
     Verifier 发布渠道可信，高 T 也不证明 Claim 的现实内容；任何总分都会隐藏短板。
123. **本地 N2/N3 不是外部部署证据。** 当前测试用本地生成、不同
     `trust_boundary_id` 的 Key 验证 k-of-n、public anchor 和 monitor 算法；没有现实
     组织、持续 gossip、公开可用性或外部服务 SLA。
124. **D2 仍有共同缺陷风险。** 朴素 Oracle 刻意使用不同结构，但与生产代码共享语言、
     仓库、维护主体和部分概念假设；它们不能升级为 D3/D4。
125. **T0 不支持不信任官方发布方的用途。** 进程分离 CLI 与 API 共享核心和依赖；在
     可公开复现、独立构建与第二实现证据出现前，cross-organization untrusted gate
     必须关闭。
126. **A4 external 的 key freshness 尚无外部证据模型。** 当前 Trust Store 会拒绝已知
     revoke/compromise，但没有单独签名、证明完整性且新鲜的 key-status receipt；报告
     固定列出 `KEY_STATUS_NOT_FRESH` blocker。
127. **向量闭包不等于所有攻击闭包。** 19 行 Reject Coverage Matrix 只覆盖当前冻结的
     required rule set；未知攻击、规范缺失、供应链和现实治理错误仍可能存在。
128. **可发布不等于已发布。** 规范、语料和 CLI 已整理为可审查工件，但本轮没有执行
     外部发布、部署、签名 release 或第三方通知。
129. **裸 RFC 9162 Inclusion Proof 不独立证明声明的 Tree Size。** 当前实现会拒绝
     `leaf_index >= tree_size`，并验证路径、Root、Checkpoint 与前驱/一致性关系；但在
     没有额外邻接根、注册日志大小或独立外部证据时，同一 proof shape 仍可能对应同一
     二次幂区间内的多个声明大小。Verifier 因此把 `tree_size_binding` 明确报告为
     `NOT_PROVEN`，不得把签名字段或 Leakage Report 中“已披露大小”误述为“大小已被
     proof 独立认证”。

## Minds 全面修复后的当前边界（2026-08-11）

130. **旧审计条目是历史快照，不是当前结论。** 上述关于 Schema v10/v12、两工具
     只读 Broker、API 未接线等陈述记录了各自产生时的真实状态；当前源码与 live 对为
     Schema v13，Minds Broker 为 8 个固定 operation，并且 Personal Trust Lens 已接到
     Broker。不能回写历史测试数字，但当前状态必须以本节、`docs/STATUS.md` 和本轮
     实测为准。
131. **当前签名仍被 Keychain ACL 阻断。** 仓库构建产物的零 Key／零网络自测通过；
     最终安装后的原生服务必须保持停止，直到当前签名重新取得 ACL。宿主验证器报告
     `KEYCHAIN_READ_ACL_MISSING:MINDS_BUILDER_API_KEY`，doctor 以
     `CREDENTIAL_UNAVAILABLE` 失败关闭。Mac 当时锁定，智能体不能代替所有者确认原生
     Keychain 弹窗，也不得改用 `security -w`、环境 Key 或放宽 ACL 绕过。
132. **本轮没有当前 Broker 版本的真实 Minds 对话。** 六项只读和两项固定 POST、短期
     参数摘要绑定授权、持久 STARTED、预算与回复校验均有本地合同证据；这些证据不等于
     官方服务实际收到消息。官方公共 Bazaar 的无凭据 GET 已通过生产 API 真实执行；
     需凭据的 Broker GET/POST、消息与 Cognition 消耗均为 0。
133. **最近已知余额低于默认 floor。** 任务附件记录的最近余额为
     `0.26861639663261944`，默认 `CONTINUUM_MIN_COGNITION_FLOOR=1`。该值可能已经变化，
     但在 ACL 恢复后的只读 balance 检查证明足够之前，任何付费调用都必须失败关闭。
     本任务没有充值、付款或改变账户权限的授权。
134. **本地 Continuum 运行不等于 Minds 运行。** 当前 live v13 数据库、外部 v4 Anchor、
     API 启动/停止/重启、真实 Proposal Gate 审批、stub Continue Work、Attention 和
     requestId 幂等均在本机实际执行；stub 明确是零网络 Simulation，不能描述为 Mind
     生成或平台记忆。
     （2026-08-15 注：本条中的 v13/v4 是当时快照；live 对已于 2026-08-14 经
     `schema-migrate` 显式迁移为 Schema v14 数据库 + v5 Anchor
     （`migrated_and_verified`），见第 156 条。本条的核心论断不变。）
135. **独立审查仍未执行。** 当前修复、对抗测试、Broker 自测、仓库门禁和运行验证由
     同一执行主体完成；`independent_review: not_performed`。本地全绿不会自动满足部署、
     第三方安全审查或生产发布批准。

## 真实对话完成后的当前边界（2026-08-11 晚）

136. **131—133 已被本轮实测取代。** 所有者两次原生批准当前签名的 Keychain ACL；
     宿主 verifier PASS；充值后 doctor 余额门通过（adapter 按设计把 `/credits`
     的 `swarm` 映射为 cognition）；一次真实付费 explanation 已完成并结算。
     这三条旧条目保留为历史快照。
137. ~~**live 等待对单次轮询传输失败仍脆弱。**~~ **已修复并经真实付费调用验证
     （2026-08-11，`CONTINUUM-ADAPTER-POLL-HARDENING-20260812`）。** 两个
     transport 的 `waitForReply` 与 adapter 的等待后 history 恢复读，现在对
     **只读**轮询失败做有界重试（截止时间内不限次、截止后 3 次、恢复读 3 次）；
     重试是只读 GET，不可能再次消费。分类器 `isRetryableWaitPollFailure` 只接受
     status 0（从未收到 HTTP 应答）与 {429,502,503,504}；操作者中止、未定型错误、
     以及基于确实收到的响应得出的确定性判定（`protocol_shape` 等 status 200）
     一律立即上抛。live 证据：`min_049bba48-…` 在 79 秒内以
     `STARTED → COMPLETED` 带内完成，无 `COMPLETION_UNKNOWN`、无需结算，
     对比上一轮 `min_5fb7e3ef-…` 的 `STARTED → COMPLETION_UNKNOWN → COMPLETED`。
     残留：耗尽有界重试后仍诚实落为 `COMPLETION_UNKNOWN`；280s 付费等待预算不变，
     因此传输完全中断时现在会吸收到该上限才上抛（发送后钱已付出，这是有意取舍）。
138. **结算范围目前只有 explanation。** 其他任务出现 `COMPLETION_UNKNOWN` 时
     仍只能按 `--acknowledge-dangling` 重试路径处理（重试会再次消费）。
139. **凭据启发式权衡已改变。** `jwtLike` 现在锚定 `eyJ` 前缀：不再改写
     Continuum 自身的点分标识符（这曾破坏 requestSha 归因），代价是不再匹配
     非 JWT 形态的三段点分 token；精确 Key 删除与凭据字段名遮蔽保持不变。
140. ~~**扣费仍是观测性陈述（因为平台没有返回可识别行）。**~~ **该归因是错误的，
     见第 142 条。** 扣费本身仍是观测性陈述，但原因不是平台。
141. **独立审查仍未执行。** 本轮修复、结算工具、Broker 重装与全部验证仍由同一
     执行主体完成；`independent_review: not_performed`。

## 带内完成硬化后的当前边界（2026-08-11 晚，`CONTINUUM-ADAPTER-POLL-HARDENING-20260812`）

142. **平台用量此前从未真正到达平台——两层是我们自己的缺陷。** 第 140 条把缺口
     归因于「平台没有返回可识别行」，实测证明这是错的。三层叠加：
     (1) Continuum 发送的 ISO 时间戳带毫秒，而 Broker 的 `validISO8601` 使用默认
     `ISO8601DateFormatter()`，不接受小数秒，请求被**本机**以
     `INVALID_START_TIME` 拦下（`keychainAccessed: false`），从未离开这台机器；
     (2) 即使发送秒级 ISO，该端点对 `startTime`／`endTime`／`interval` 的每种
     组合都返回 400，只有**裸调用**返回 200；
     (3) 投影 schema 期待 `{data:[{interval,total}]}`，而真实形状是
     `{items:[{bucket,value}]}`，因此即便取到载荷也会被报成
     `usageShapeUnrecognized`。
     已修复 (1) 的调用侧与 (2)(3)：`reconcile` 现在裸调用该端点，schema 识别
     `bucket`／`value` 与 `{items:[…]}` 信封（仍剥离无界同级字段）。
     live 证据：`usageUnavailableReason: null`，取到 8 个真实按日 bucket。
143. **Broker 的 `validISO8601` 仍比 RFC 3339 严格。** 它拒绝小数秒。Continuum
     已不再发送这种时间戳，因此当前没有功能受损；但该校验应在某个**本来就需要
     重建 Broker** 的轮次中放宽——重建会吊销签名绑定的 Keychain ACL，必须由所有者
     重新原生批准，不应仅为此单独触发。
144. **`settle-unknown` 的 history 读没有接入新的有界重试。** 它是操作者驱动、
     可重复执行的命令，传输瞬断会直接可见且不产生消费，因此按现状保留。

## 耐久 Minds 任务路径落地后的当前边界（2026-08-13，`CONTINUUM-TRUE-LANDING-20260813`）

145. **任务列表暂无分页游标。** `GET /minds-tasks` 支持 `view`／`limit`（≤100），
     显式拒绝 `before` 游标（400 `MINDS_TASK_CURSOR_INVALID`）。Store 层的
     keyset 游标已存在但未暴露；超过单页上限的长历史需要后续轮次接通并按设计
     补齐 0/50/51/100/101 与同时间戳 tie-break 测试。
146. **creation 无漂移且有引用的结算通道缺少直接测试。** 结算测试覆盖了
     零引用无漂移（写 simulation_records + 无边）与漂移（写 operational
     recovered draft）两条通道；「引用若干活跃记忆且版本未漂移 → simulation
     record + depends_on 影响边」的通道由实现承载（含开库校验的
     original-authority 分支），但没有专用夹具在测试内驱动过。
147. **付费尝试上限默认为 0，且由环境变量携带。** `CONTINUUM_MINDS_PAID_ATTEMPT_CAP`
     只接受 0–8，缺省 0（`PAID_MINDS_DISABLED`）；每个 Preparation 把生效的
     safetyPolicy 写入回执。真实 canary 必须由所有者显式以 1 运行一次；该环境
     变量不是授权本身，授权仍在单独的所有者门。
148. ~~**Web 尚无付费 Prepare/Confirm 界面。**~~ **已被取代（2026-08-15，与第
     156 条修复同属当前未提交变更集）：Web 的 Trust Lens 付费路径现经
     `/minds-tasks/prepare → confirm` 发起耐久任务（端点接受全部八个 task
     variant）。** 历史状态：收件箱只消费权威投影与控制端点；发起付费任务当时
     只有 CLI `task` 子命令（strict stdin + /dev/tty 确认）。
149. **重整线中的无效回复以 COMPLETED 审计收口。** `COMPLETION_UNKNOWN` 之后
     合同禁止 FAILED 审计；经 reconciliation 发现的确定性无效回复因此写
     COMPLETED 交互审计（含回复摘要）+ `settled_failed` Action（违规码在
     settlement detail）。同一语义在 `started` 线仍是 FAILED 审计——两线的
     审计相位不同是有意的，表达「交互是否已经产生可归属回复」。
150. **崩溃恢复冒烟使用假 Broker。** `pnpm smoke:minds-task` 证明的是本机
     at-most-once 发送、GET-only 恢复与原子结算；它不证明真实 Keychain Broker、
     真实 Provider 或真实 Cognition 路径（那些仍在所有者 canary 门之后）。
151. **`scripts/build-desktop-app.ts` 经历过一次误覆盖与重建。** 本轮会话中，
     该文件一度被恢复点副本覆盖，丢失了恢复点之后的工作树增量（迁移收据
     scope 校验、no-follow 路径、四类 drift 白名单、模板根修正）。增量已按
     会话内逐字捕获的读取记录与失败测试逐项重建，并由 61/61 identity/launcher
     规格与整体根门（PASS, 1049）验证等价；但原始字节不可再取回，注释措辞
     可能与原稿存在非语义差异。dist Bundle 曾按字节证明与已验证恢复点快照
     一致后完成一次性迁移重建（现携带有效 Build Identity Record）。

## 收件箱 legacy 分区接通后的边界与更正（2026-08-14，`CONTINUUM-TRUE-LANDING-20260813` 续轮）

152. **（更正）146 号已关闭。** 「引用若干活跃记忆且版本未漂移」的 creation
     结算通道现在有专用夹具直接驱动（`minds-task-finalizer.test.ts` 的
     cited undrifted creation 用例，以重开完整性校验作为 lineage 证明）。该
     测试同时暴露并修复了一个真实校验器缺口：managed-lineage 授权类别白名单
     建立于任务流 creation 之前，不含 durable-task creation 能力，导致携带
     depends_on 边的合法任务结算库在重开校验时被误报为漂移。
153. **Legacy 分区无游标，且每次列出全量扫描该 Workspace 的 legacy 审计行。**
     `GET /minds-tasks` 的 `legacy` 分区来自 `listLegacyMindsInteractions`
     （limit 1–100，缺省 50，按最后活动倒序；分组纯度由 schema CHECK 约束保证
     ——v2 行必带 action_id，legacy 行三列全空）。Store 在内存聚合全部
     action-less 审计行后截断；真实 legacy 数据只有个位数交互，实现按此规模
     设计。接入 keyset 游标（145 号）时需一并覆盖 legacy 分区与同时间戳
     tie-break。
154. **Legacy 分区只读，结算入口仍只有操作员命令行，且不参与视图切换与浏览器
     通知。** Web 收件箱在两种视图下都渲染历史交互（含「结果未确认：结算需要
     操作员命令行」的提醒文案），不提供任何操作按钮；settle-unknown 依旧要求
     操作员在命令行完成两步确认。浏览器通知只观察任务分区的状态转换，不覆盖
     legacy 行。
155. **revision vector 追加了第 7 个分量（legacy 审计头）。** 没有它，页面的
     revision 跳过逻辑会永远错过 settle-unknown 写入的 legacy 行。旧 6 分量
     向量与新向量的 JSON 不同，升级后每个已打开页面会经历一次强制重渲染；
     既有分量的位置与语义未变（按位置引用 [2]/[3]/[4] 的测试不受影响）。
156. **首个真实付费 canary 在零发送下过期（2026-08-14）；根因链有三段，修复
     在当前工作树（未提交），且尚无修复后的真实付费投递证据。** 所有者单独授权
     （`docs/superpowers/plans/2026-08-13-live-authorization-package.md`）并确认
     的首条真实任务（`minds.probe.native-recall`，action `acn_f0dfa47d-…`）
     confirmedAt 2026-08-14T14:06:33Z，`sendBy` 截止 14:16:33Z。一手证据
     （Broker audit.log 与启动器日志的交叉核对）显示的真实序列是：Broker 只
     记录了**两轮**预检（14:06:35–37Z 与 14:07:10–13Z，各为 mind/balance 200
     加 history 404），此后 Runner 与 Broker **再无任何往来**；承载该任务的
     API 进程起于 13:47:42Z，窗口截止时刻没有任何组件写入终态；终态控制事件
     `dispatch_expired`／`SEND_WINDOW_EXPIRED` 是 17:19:43Z **下一次 API 启动**
     的启动扫描补写的（与启动器日志同秒），比截止时刻晚约 3 小时。因此本条
     早先版本「把整个发送窗口烧在重试里」的表述超出证据——窗口不是被重试
     耗尽的。有证据支持的根因链是：(a) Broker 只以 `UPSTREAM_HTTP_<status>`
     上报上游失败且正文不跨 Socket，全新 conversation 的**良性 history 404**
     读不成「已证实不存在」，被归类为 `PREFLIGHT_UNAVAILABLE`；(b) 预检重试
     循环在第二轮后**静默终止**（与 fresh-context review 找到的 runner 五处
     计时器死亡退出路径一致，无法从日志区分进程退出与计时器死亡）；(c) Runner
     只存在于 API 进程内，进程或其唤醒循环不在运行时没有任何组件能写终态，
     `dispatch_expired` 只能等到下一次启动扫描。对应修复（均在工作树、未提交）：
     (1) `packages/minds-adapter/src/broker-invoker.ts` 把 401/403/404/409/429
     规范化为 canonical code（`unauthorized`/`forbidden`/`not_found`/
     `conflict`/`rate_limit`），其余状态码仍如实为 `broker_upstream_http_<n>`；
     (2) `packages/controller/src/minds-task-runner.ts` 的
     `mindsTaskPreflightRetryDelayMs` 把预检重试间隔收紧在 `sendBy` 之内
     （floor 250 ms），并以 runOnce finally 安全网关闭五处计时器死亡退出路径；
     (3) `pnpm smoke:minds-task` 的假 Broker 现在发出忠实的 `UPSTREAM_HTTP_404`
     首次接触信封，冒烟已按真实失败序列跑通 settled_succeeded。**验证状态更新
     （2026-08-15 下午）：live-verified。** 所有者重启并单独授权的第二次
     canary（第 158 条）中，同一全新-conversation history 404 被正确读成
     `not_found`——6 秒后 `conversation.create` 成功，任务当轮 STARTED 并最终
     settled_succeeded；(1) 号修复由此获得真实验证。(2)(3) 号在该轮未被触发
     （无窗口耗尽、无计时器死亡迹象），其真实触发路径仍未验证。
     `dispatch_expired` 是终态：重跑该探针需要新 requestId 的重新
     prepare/confirm 与新的所有者授权。
157. **Personal Trust Lens 的个人层已在耐久任务路径恢复（2026-08-15），但与
     其余付费路径一样处于 live-unverified，且历史列表暂不回显个人层。**
     恢复内容：prepare 请求新增 `question`／`temporaryContext`／`scopePath`／
     `selectedExactBindings`／`selectedParentBindings`；Web 恢复问题输入、
     当轮临时陈述与权威记忆勾选器，勾选数据来自新的只读
     `GET /minds-tasks/egress-candidates`（免费本地读取，无付费门槛）。服务端
     经 `selectMindsEgressContext` 对每条勾选逐字节复核（版本、scope、
     recordSha256、utf8Bytes 全部匹配，记忆漂移即拒绝而非静默替换），并把
     问题、陈述与逐条记忆完整列入确认授权呈现；payload 以
     `ctx.operator.question`／`ctx.operator.statement`／`ctx.memory.<memoryId>`
     携带可引用的个人上下文，深度校验只接受这些已披露的 contextId——旧的
     零个人 Preparation 仍拒绝一切 contextId（行为回归已钉住）。同一改动顺带
     关闭一个隐性缺陷：混合精确＋上级勾选时 selection 拼接未按 memoryId 全局
     排序，Confirmed Preparation Schema 会在确认阶段拒绝——现已全局排序。
     边界与遗留：`continuum.personal-trust-lens-record.v2` 结构未变，个人层由
     receipt.contextSha256（= 确认的 payloadSha256）密码学绑定；「已保存的
     个性化解释」列表现按 requestId 从绑定的 Preparation journal 只读回显
     个人层（问题、临时陈述、记忆条数；准备记录不可用时如实声明而非佯装
     零个人层）；CLI `task` 子命令构造 TL prepare 请求时需要携带新字段。
     付费投递能力本身已由第 158 条的 probe canary 真实验证；
     `explanation.personal_trust_lens` 变体自身仍未在真实付费通道上运行过。
158. **首次真实付费投递已完成（2026-08-15）：`probe.native_recall` canary
     settled_succeeded——恰好一次 `message.send`、一份已验证结果、零重复
     发送；同轮暴露并修复了 invoker 统一 35 秒超时与原生 execute 通道最长
     约 141 秒的错配。** 所有者重启 Continuum.app（载入含 156 条修复的新
     dist）后单独授权的第二条真实任务（action `acn_824bdda4-…`、interaction
     `min_e8d1ed4f-…`）的一手证据链（权威库 + Broker audit.log 交叉核对）：
     requested/authorized 07:45:59Z → 预检当轮通过（history 404 正确读为
     `not_found`，`conversation.create` 07:46:09Z 成功）→ STARTED
     07:46:10Z → 本地发送等待约 35 秒后如实分类为
     `MESSAGE_SEND_OUTCOME_UNKNOWN`（COMPLETION_UNKNOWN 审计）→ 设计内
     GET-only 对账循环按指数退避运行 6 轮，期间 Broker 侧 `message.send`
     于 07:47:40Z 以 HTTP 200 完成（全程恰好一次 send）→ 07:50:58Z 从
     history 恢复到已验证回复：COMPLETED 审计 + `settled_succeeded` + 恰好
     一份 minds_operational_results + 账户级成本观察。授权包第 6 步的许可
     等级由此达成：**LIVE_PATH_PROBED**。根因侧写：send 延迟主要来自原生
     Broker execute 通道的所有者在场等待（Touch ID；原生上限 120 秒 + 上游
     HTTP 20 秒 ≈ 141 秒），而 invoker 对所有操作统一 35 秒超时，把本可
     带内完成的发送推入 unknown→恢复弯路——系统按设计安全兜住。修复：
     `packages/minds-adapter/src/broker-invoker.ts` 分通道超时——只读
     35 秒不变，execute 通道（`message.send`／`conversation.create`）
     150 秒，显式 timeoutMs 选项仍约束所有通道；带内完成率的改善要到
     下一次真实任务才能观察。仍未验证：其余七个付费变体（含恢复个人层后
     的 TL）、156 条 (2)(3) 修复的真实触发路径、blocked-vs-unknown 分类
     精度与所有者在场重提示的产品化（对应既有 chips）。
159. **ADR-004 断名不变量按用途重新划界：live 权威数据库的载荷字节豁免
     内容扫描，路径名与其余 live 文件照常强制。** 158 条的真实投递把 Mind
     的自由回忆回复原样写入 append-only 权威库，而该回复合法地提到了前身
     名称——第三方证据字节不属于「产品工件」，改写或阻止它会伪造权威
     记录。`scripts/lib/repository-boundary.ts` 因此只对
     `data/live/*.sqlite(-wal/-shm)` 的**内容**豁免断名扫描：文件与目录
     **名**仍全量强制，`live-identity.json` 等配置文件的内容也仍全量
     强制（回归用例已钉住豁免边界的两侧）。
160. **Commitment 只有「在册」，没有生命周期；本轮删掉了它做不到的承诺，没有补上
     状态机。** `commitment` 是记忆的一种 type，不是独立实体。合同里的 `dueAt`
     从未被任何代码写入、也从未被任何代码读取，注意力规则
     `attention.commitment-open` 对每一条 `status=active && type=commitment` 的
     记忆都发卡，与日期无关——网页文案却宣称「到期未闭合」。`COMMITMENT_COMPLETED`
     是一个完整声明的领域事件（事件枚举、payload schema、actor 校验、投影分支）
     却**零写入方**，而且它的投影分支本身就是刻意的 no-op；`cancelled` 连事件类型
     都没有。本轮做了两件事：网页文案改为如实表述（在册未闭合，本版本不记录到期
     时间），并把 `CommitmentSchema` 收窄——删除 `dueAt`（从未写入，删除无损）与
     `snoozed`（它重复了注意力卡上**已经实现且持久化**的暂缓机制，那是卡的状态，
     不是承诺的状态）。**仍未实现：完成与取消。** 代价已经查清：不需要 SQL 迁移，
     也不需要新表（`memory_events.event_type` 只由 Zod 约束，且已有
     `memory_events_workspace_type` 索引可直接派生闭合），需要的是新增
     `COMMITMENT_CANCELLED` 事件类型、两个人工确认的写入方、gate 能力、API 与网页
     表面。这属于产品决策而非缺陷修复，并且有一个时间窗：在第一条闭合事件写入
     之前收窄合同是免费的，写入之后 DTO 形状就冻结进只追加日志。等所有者决定。
161. **Minds 5 分钟注意力阈值已接通；15 分钟熔断的**耐久事件**仍未接通，但本轮把
     那条闸门的作用域修正为「按座席」。** 更正上一版本此条的表述：
     `circuitOpenAfterMs` **并非死值**——`evaluateMindsTaskSafety` 在每次 Confirm
     时都会读它，并按 (Workspace, Mind) 拒绝新的付费任务；真正没有生产写入方的，
     只是耐久的 `circuit_opened` 控制事件。本轮修正的是与它配套的那条闸门：
     `beginConfirmedMindsTaskAttempt` 里的复核查询原本**不带任何参数**，只要全库
     任何一条非终态动作带着 `circuit_opened`，就拒绝**整台机器**上的所有任务进入
     STARTED；而一条无人回应的付费任务按设计会永远停在 `completion_unknown`，
     所以那条拒绝没有可达的解除路径。现在该查询按 (Workspace, Mind) 限定，与
     Confirm 时的评估同尺度，并有回归用例钉住「A 座席熔断不影响 B 座席」。
     写出第一条 `circuit_opened` 仍是所有者决定：它会让这条闸门第一次真正生效，
     且触发后的解除仍依赖该动作到达终态。
     另一项本轮**未**修复、需如实披露的限制：注意力通知只在任务被 claim 时才写，
     而 `claimNextMindsTask` 每轮只返回一条任务且没有到期时间过滤，所以两条同时
     未决的付费任务里，较早那条会持续被选中，较晚那条的 5 分钟通知可能长期不发。
     阈值瞬时是确定性的（由耐久 STARTED 推导），被延迟的是投递，不是记录。
     **（2026-08-16 更正：上一版本把后果说小了。）** 复核了两处代码后确认：
     `#runClaim` 每次唤醒只处理**一条** claim，而 `claimNextMindsTask` 的排序是
     「先恢复后派发，再按 `preparation_sequence` 升序」并返回第一条命中——因此被
     压住的不只是那条通知，而是较晚任务的**整个 GET-only 恢复循环**：它一个恢复
     周期也拿不到，已经付过钱的回复就一直不会从 history 取回。上界是较早那条任务
     的恢复窗口：一旦它耗尽，`recoveryAutomation === 'exhausted'` 会让 claim 直接
     `continue` 跳过它，较晚那条才开始被处理；所以这是「最长约一个恢复地平线
     （当前 24 小时）的停摆」，不是永久饿死。修法本身是一个产品选择而非纯缺陷
     修复——要先决定多条未决付费任务之间谁优先被追钱：最小改动是在 claim 的
     recovery 候选之间按已发生的 `reconciling` 次数升序（再以
     `preparation_sequence` 破平）轮转，这样 A 跑完一轮后 B 必然接上；代价是
     单条任务的退避节奏不再连续。该改动落在花钱路径的调度上，且当前没有任何
     多任务并发的真实付费证据可供验证，因此留给所有者决定，不在本轮静默更改。
162. **正式构建／安装的分类闸门仍未接入构建链；接入前必须由所有者先处置
     `request.json`，且今天会有两个阻断项而不是一个。** `scripts/lib/product-identity.ts`
     把仓库根部未登记文件判为 `QUARANTINE / MANDATORY_CATCH_ALL`，按策略应阻断
     build/install/release/authority_decision。核查后比上一版本记录的更糟：唯一的
     npm 入口 `product-identity:verify` 跑的是 `--operation audit`，而 `audit`
     根本不在可阻断操作集合里，`--check` 参数被解析后从未被读取——也就是说这条
     闸门在产品里**没有任何会真正执行的调用方**。真正接入后今天会阻断两处：
     (1) 根部的 `request.json`（222 字节的探针载荷，`probe.native_recall` 的
     requestId／问题／`NO_VERIFIED_MEMORY_INJECTED`，无凭据、无个人内容，从未提交
     进 git，任何代码都不读它）；(2) `apps/desktop/dist/Continuum.app` 的记录
     因工作树已变动而 `SOURCE_WORKTREE_DRIFT`。
     **2026-08-25 更新（RC1-W1.2）：阻断项 (1) 已处置。** 所有者经 RC1 工作单决定
     采用外部安全证据存储（而非早前设想的仓库内
     `archive/2026-08-15-live-probe-request/`）：原始字节已按 0600 外移至
     `/Users/r/Backups/Continuum/evidence/`，在目标位置以 SHA-256
     `1b3794ba…d054` 逐字节复验后才从工作树移除，`.gitignore` 阻止再次入库，
     精确登记见 `ARCHIVE_MANIFEST.md`（`EV-REQUEST-JSON-20260815`，分类
     `REQUIRES_EXTERNAL_SECURE_EVIDENCE_STORAGE`，用途 historical synthetic
     probe evidence）。原始字节永不提交、永不打印。阻断项 (2) 与「分类闸门
     无真实调用方」的缺陷本身仍未解决。
163. **已安装的桌面 App 现在可以被检查了，但仍无法证明「正在运行的进程」就是当前
     构建。** 本轮新增只读的 `pnpm desktop:doctor`（`scripts/verify-installed-launcher.ts`），
     它对 `$HOME/Desktop/Continuum.app` 报告 ABSENT／PAYLOAD_MATCHES_CURRENT_BUILD／
     PAYLOAD_DIVERGED／PROVENANCE_STALE 等结论，并**永远以 0 退出**：安装态属于
     所有者的机器状态，不是仓库的合规项，把它做成会红的门会让 `pnpm check` 长期
     红着而不再有人读。载重字段是**载荷等值**（Info.plist／launcher／PkgInfo 的
     SHA-256 与构建证据记录逐一比较），因为 `sourceCommit`／`sourceWorktreeState`
     在构建后第一次编辑工作树就会过期，而载荷等值不会。仍然成立的限制：没有任何
     运行时组件读取 `ContinuumBuildIdentity.json`，`/api/status` 也只暴露一个随机
     实例 token，所以常驻进程仍不能自证它跑的是哪一次构建；两个 App 均未正式签名。
164. **`capture.memory_extraction`在真实付费通道上无法结算，本轮改为在准备阶段直接
     拒绝，而不是留着让它烧钱。** 准备阶段用
     `deterministicId('src','continuum.minds-task.capture.source.v1',[workspaceId,requestId])`
     为这次抽取**凭空推导**一个 `sourceEventId`，但没有任何代码把对应的
     `source_events` 行写进库；结算时
     `#saveValidatedExtractionInTransaction` 第一件事就是
     `#sourceById(sourceEventId)`，找不到就以「validated extraction source is
     absent」在结算事务里硬失败。也就是说：钱已经花出去，任务却永远停在
     `completion_unknown`，且没有可达的终态。现在 `prepareMindsTask` 对该变体直接
     返回稳定码 `PREPARATION_VARIANT_CANNOT_SETTLE`，在任何授权与消费之前拒绝。
     两个原本断言「准备成功并给出确定性 source 身份」的用例已改为断言这条拒绝，
     并在注释里写明它们钉住的是陷阱而不是需求。**解除条件**：补上缺失的
     `source_events` 写入（由所有者提供的 rawText 生成，且必须与准备阶段推导的
     id 一致），并配一个真正走完结算的 store 用例；在那之前该变体对 CLI 与网页
     一律不可用。~~同轮复核的其余七个变体中，`conversation.grounded_recall`
     结算进 `grounded_receipts`、`creation.continue_work` 结算进
     `simulation_records`，两者都不写 `minds_operational_results`，因此本轮新增的
     「查看回复」读回路径对它们不适用。~~ **该表述把缺陷说成了设计，见第 165 条。**

## 付费结果读回补齐后的边界（2026-08-16，`CONTINUUM-ADVERSARIAL-REAUDIT-20260816`）

165. **`conversation.grounded_recall` 的付费回答此前在整个产品里没有任何读回方；
     第 164 条把它记成「读回路径不适用」，那是把缺陷写成了设计。** 该变体结算进
     `grounded_receipts`，回答原文就存在 `answer_json` 列里，但：`resultRef` 只查
     `minds_operational_results`，所以投影恒为 `null`、网页恒不显示「查看回复」；
     `GET /minds-tasks/:actionId/result` 只读同一张表，因此对它必然
     `MINDS_TASK_RESULT_NOT_FOUND`；全仓库唯一读取该列的
     `packages/controller/src/grounded-recall.ts` 只被 `index.ts` 导出，没有任何
     路由、脚本或页面调用它。也就是说所有者付了钱，回答躺在库里，产品的每一个
     表面都告诉他「没有结果」——与 P0-2 同一类缺陷，且与
     `getMindsOperationalResultByActionId` 自己的注释（「只给状态徽章而不给字节
     就是没有交付」）直接矛盾。**本轮修复**：新增
     `getMindsTaskGroundedResultByActionId`（按 workspace + preparation.requestId
     命中 `grounded_receipts`，request_id 在该表唯一），投影的 `resultRef` 在
     operational 落空且变体为 grounded recall 时回落到
     `{kind:'grounded_answer', id:receiptId}`，`/result` 路由按「operational 优先、
     grounded 兜底」应答。读回信封 `continuum.minds-task-grounded-result-view.v1`
     刻意沿用 operational 记录的字段名，因此网页一行未改即可渲染；
     `authorityEffect` 仍为 `none`（收据本身是权威记录，回答不批准任何记忆）。
     回归证据：finalizer 用例原本断言 `resultRef: null`——那条断言钉住的是缺陷，
     已改为断言可读回，并加上重开数据库后仍可读回；路由层新增「兜底命中」与
     「operational 命中时不触发兜底」两个用例。**仍未验证**：该变体从未在真实付费
     通道上跑过（第 158 条：只有 `probe.native_recall` 达到 LIVE_PATH_PROBED），
     因此读回路径的证据止于真实 SQLite 上的真实结算与重开，不含真实付费投递。
     `creation.continue_work` 不在此列：它结算进 `simulation_records`，而
     `/simulations` 与网页 `renderSimulations` 一直可读，不是无声吞掉。
166. **`live-minds.ts capture-once` 此前把所有者指向一条必然被拒的路径。**
     `paidPathMoved('capture-once','capture.memory_extraction')` 打印的是常规
     「改用 `task` 子命令，结果会出现在收件箱」话术，而第 164 条已让该变体在
     准备阶段稳定拒绝（`PREPARATION_VARIANT_CANNOT_SETTLE`）。现在该出口改为
     `paid_path_unavailable`，直接给出拒绝码与解除条件，不再给一份走不通的配方。
167. **过期授权任务保留在权威历史中，且已被证明不可派发（fail-closed 展品）。**
     live 权威历史保留着首个耐久 Minds 任务的 `dispatch_expired` 终态（发送窗口
     耗尽、零次已提交发送；见 `PROJECT_STRUCTURE.md` 数据边界一节）。该记录是
     只追加权威的一部分，按不变量不删除、不改写。RC1-W2.2 以合成夹具（真实临时
     SQLite 权威 + 模拟 Broker 客户端，绝非 live 库副本）证明了对应的运行时性质：
     一条 `authorized` 但发送窗口已过期的 Preparation 被 Runner 领取后，在构造任何
     Broker 调用之前即被结算为 `dispatch_expired`——零次 `message.send`、零次任何
     Provider 调用、`latestAudit` 保持为空；同库中新鲜的授权任务不受影响地完成其
     单次发送；过期任务此后永不再被领取。测试：
     `packages/controller/test/minds-task-expired-dispatch.test.ts`。这使历史上的
     过期任务成为诚实的 fail-closed 展品：窗口耗尽即零发送终态，不是缺陷残留。
168. **RC1 构建不做公证（notarization）。** 桌面产物按本地演示构建 ad-hoc 签名，
     `codesign --verify --strict` 在 W4.3 作为验收步骤执行并记录；`spctl` 的拒绝
     属于预期（非 Developer ID、未公证），作为已声明限制记录而不是缺陷。分发级
     签名/公证不在本轮范围。
169. **`creation.continue_work` 的 live 付费投递仍未发生（pending canary）。**
     卡片流全弧线已在零消耗 dry run（进程内模拟传输）上端到端通过（21 beats，
     含两个 AFU beat、全停/重启、纠正纳入确认时刻清单），钱与真相性质另有
     离线测试矩阵覆盖；但该变体从未在真实付费通道上结算过。live canary 只能由
     所有者发起（`docs/CANARY_RUNBOOK.md`）；在其发生并留下回执之前，任何
     提交材料只能声明 staged + rehearsed，不得声明 live 已证。
170. **RC1 全轮 `independent_review: not_performed`。** 实现、测试与审查是同一
     执行主体（同一 Claude Code 会话），子代理审查也不构成独立审查（不变量 42）。
     Colophon Seal 的密码学审查状态不变：`independent_crypto_review = none`、
     `production_security_approval = false`。
171. **`rc1` 标签曾在未复验的提交上重指（2026-08-25 发生，2026-08-26 暴露并修复）。**
     上一会话的最终 `pnpm verify` PASS（log SHA `c1fa985a…`）在 `../continuum-dev` 的
     `62dfbfe` 上执行；其后的交接提交 `b17d92e` 在 `docs/HANDOFF_REPORT.md` 尚未暂存时生成了
     registry 投影（`inventorySource: non-ignored-worktree`），提交后投影即过期，根门禁在两个
     检出上都以 `file_registry_projection_stale` 失败；`rc1` 随后被重指到 `b17d92e` 而没有再跑
     门禁。R2.1-W0 重执行（2026-08-26）以真实运行暴露并修复：投影在暂存后重生成，零检查弱化
     （E3）。R2.1 W1 的「fallback 标签只指向复验过的修订」在 `b17d92e` 上不成立；重指由 Moon
     决定（`BACKLOG.md` B-002；`DECISIONS.md` D-006）。
172. **规范检出上 `pnpm verify` 的身份腿与构建顺序耦合。** verify 的第 2 腿在跑门禁之前读取
     `apps/desktop/dist/…/ContinuumBuildIdentity.json`；该记录若绑定到旧 HEAD（本轮观测：
     2026-08-16 对 `4bf0dd4` 脏树的构建），verify 即 FAIL，即使门禁自己会在第 3 腿重建证据。
     因此在规范检出上，每个新 HEAD 必须先 `corepack pnpm desktop:build`（或跑一次门禁）再
     `verify`；linked worktree 与新克隆没有该记录，如实报告 fresh-clone state。这是验证顺序
     约束，不是产品缺陷；评委三命令路径（新克隆）不受影响。
173. **`demo:scene2` 在 W4 落地前是诚实的占位符，不是演示。** 三个场景命令中，scene 1 与 scene 3 在
     确定性引擎的 dev 实例上真实运行并留下回执；scene 2（时钟触发的自主 prepare、确认即产品、拒绝
     beat）尚未构建，命令以 `scene_pending`（退出码 2）退出并指向 R3 §7 W4。scene 2 在 cut checkpoint
     可被移除（FLOOR）；在它构建并留下回执之前，任何材料不得声称自主 prepare 已存在。scene 1/3 的
     live 变体仍待 canary（#169）。
174. **自主准备（W4 切片）的边界：一次授权、一次准备、单进程、挑战会过期。** 后续任务的
     自主准备由人类事先的 `action.request`（标准授权，人工确认）作为耐久意图，到期后由
     `svc_…102` 服务主体在授权范围内执行 `creation.followup.prepare`（`preparation` 域，
     零消耗，不变量 80）。边界：(1) 一次授权只产生一次自主准备——挑战（默认 10 分钟）过期或
     进程重启后代理**不会**再准备，卡片如实提示并提供普通气闸；(2) 只有 API 进程运行一个
     pass（单活跃工作者），到期时间 `dueAt = 依赖结算时间 + 宽限` 由权威推导，宽限是策略
     常量（`CONTINUUM` API 选项 `followUpGraceMs`，dev 实例默认 0，产品默认 120 s），不是
     每任务日程；(3) 拒绝（撤销授权／约束封顶）保留为 `rejected_forbidden` 回执，动作保持
     authorized，治理记录变化前不重试；适配器三次失败后隔离为 `failed`；(4) 付费调用仍只由
     人工在 `/minds-tasks/confirm` 确认；live 变体（真实 Mind 结算代理准备的清单）待 canary。
175. **（更正）#173 已被取代：`demo:scene2` 于 2026-08-26 构建并留下回执。** scene 2 现在真实运行
     （22 beats，确定性引擎、模拟传输、E4 披露）；#173 描述的占位符状态不再存在。仍未发生的是
     scene 2 的 live 变体（真实 Mind 结算代理准备的清单），待 canary；#174 列出切片边界。

176. **启动器 PID 所有权记录在非优雅退出后需要操作者手工归档；仓库没有脚本化的恢复路径。** 2026-08-26 的
     RC-bit 进程 87298 在记录 `listening` 后消失（D-019/D-021），`~/Library/Application Support/Continuum/api.pid`
     仍指向它；启动器守卫（`launcher-template.zsh:354`）正确拒绝启动，但只在「已验证的停止」或「启动失败」两条
     路径上自行移除记录。本轮按机上先例以 `mv -n api.pid api.pid.stale-<时间戳>` 归档（不删除、字节保留、哈希登记，
     `DECISIONS.md` D-024）。这是设计上的 fail-closed 行为，不是缺陷；脚本化的「核验后归档」入口列入 `BACKLOG.md` B-011。
177. **（更正）#169 已被取代：`creation.continue_work` 的 live 付费投递于 2026-08-26 发生并留下回执。** 所有者发起的
     canary（`DECISIONS.md` D-023/D-026）在 live 实例（PID 520，`dc5efc7`）上以真实 Mind 结算两次 creation 任务
     （`acn_f8f49732…` 16:20:16Z、`acn_e71e09e2…` 16:43:41Z，均经 STARTED → COMPLETION_UNKNOWN → `history_recovery`
     COMPLETED，各一次发送、零重发），X 卡片的派生翻转被实时观察到。仍未发生的：scene 2 的 live 变体（真实 Mind 结算代理
     准备的清单，#174）与录制间的中途重启（可选剪辑项）。证据：`docs/EVIDENCE_PACKET_PUBLIC_20260826.md`。

178. **`verify` 在 `/tmp`、`/private` 或 `$TMPDIR` 下的克隆里止步于 `pnpm run build`（Keychain Broker ACL 自检拒绝非规范路径）。**
     Phase F S3 干净克隆彩排（2026-08-27，tag `rc5-elevation`，克隆到会话 scratchpad `/private/tmp/…`）：`corepack pnpm verify`
     在 `scripts/build-secret-broker.ts` 的 `continuum-keychain-acl --self-test` 步骤失败（退出 1，无输出）。同一二进制复制到
     `/Users/r/Documents/…` 下自检通过（`{"outcome":"self_test_passed"}`），复制到 `/private/tmp/…` 与 `/var/folders/…` 下均失败：
     `validateTrustedApplicationPath` 要求 `resolvingSymlinksInPath().path == 规范路径`，而 macOS Foundation 对 `/private`/`/var`
     前缀的解析结果与原路径不相等。这是自检对自身路径的保守判定（信任应用路径必须无符号链接），不是产品缺陷；评委路径的修正是
     文档级的：`README.md` 与 `README_SUBMISSION.md` 要求克隆到主目录之下。代码层面的放宽（对 `/private` 前缀做等价比较）会触碰
     Keychain ACL 的信任边界，留待赛后（不在 Phase F 的 docs-only 修正范围内）。

179. **Phase G2 明确未做（2026-08-27，按所有者指令 DEFERRED，不得尝试）。** 搜索；配置文件加载器；多进程运行时；
     接真实 Mind 的提案器（当前提案器是对已结算 Outcome 的确定性 stub：`apps/api/src/continuity/engine.ts`）；MD-6 扫描默认值；
     通知中心；命令面板；任何 MP4／录制／旁白（所有者工作）。这些项在评委文本中只作为「建议，未裁决」出现。
180. **Sample 工作区是 stub 通道上的标注样例，不是真实使用证据。** `corepack pnpm up` 播种的每一行都带
     `seeder:continuum.sample.v1` 出处、UI 与 `/api/status.workspaceLabel` 标注 SAMPLE、可撤回；其结算走进程内确定性引擎
     （零消耗），因此「纠正改变下一次产出」的可见后果（`遵循纠正：…` 行、`shaped by #1` 芯片）证明的是治理与出处链路，
     不是真实模型对边界的服从。真实工作区保持真正零态（无样例行）。
181. **`preparation` 域适配器抛错时，standing 动作结算为 `completion_unknown`，卡片停留在「preparing」。** G2 浏览器彩排
     （2026-08-27）中，newsletter 通道在获得 prepare 类授权后被自动提案、批准并到期执行，但适配器在准备阶段抛出
     `PREPARATION_VALIDATORS_FAILED: platform.supported`（当时 newsletter 尚无确定性平台合同），门把它记为
     `completion_unknown`（外部效果域的保守语义），后续投影把该通道显示为 `preparing` 而不是 `failed`，也不重试。
     直接原因已修（`packages/controller` 新增 `newsletter_post` 合同与 4 条验证行，见 `platform-validators.test.ts`）；
     门语义未改：进程内零消耗的 preparation 域本可安全地记为 `settled_failed` 并可见重试，留待赛后（不在 G2 范围）。
182. **权威日志中不存在「会话身份」字段；Phase H 的会话边界证明使用进程生命周期身份。** `continuum_instance` 是不可变单例（实例身份而非会话），
     `/api/health.lastRestartAt` 是进程内存中的 `processStartedAt`，未写入日志。H0 两会话证明（`docs/phase-h/h0/attempt-4/`）与门禁测试
     `apps/api/test/continuity-session-boundary.test.ts` 以「pid ＋ `lastRestartAt`」作为会话身份（服务端建立、进程对齐、可由会话日志与
     health 快照复核），但它不是「权威日志会话身份」；按 Phase H 冻结规则，增加日志级启动标记属于新写路径，需所有者裁决
     （`docs/phase-h/INTERIM_CHECKPOINT.md` §7）。同理，§6.4 的「每会话上限 = 4」无法以日志会话为键；现有上限是实例级 24 小时滚动尝试发送上限
     （`packages/controller/src/minds-task-safety.ts`，已安装实例为 3），在同一预发送咽喉点拒绝并追加拒绝回执。
183. **已安装启动器事故 D-021 仍为 UNDETERMINED；PID-87298 失败类未在已验证的 exact-tag 克隆通道中复现，且不视为已解决。** Phase H H0.1 在四次开发通道尝试与
     `rc7-elevation` 的 exact-tag 克隆冒烟中均观察到进程空闲存活、SIGTERM 退出码 0、监听端口释放（`docs/phase-h/h0/attempt-*/`、
     `docs/phase-h/exact-tag/rc7-elevation/h0-smoke/`），但这只证明开发通道不出现该类，不证明已安装实例的根因。因此 Jam 实时金丝雀不使用已安装实例
     （8787），只在 `rc7-elevation` 精确克隆通道上、经现有凭证边界运行。
184. **会话身份为「进程绑定」而非「日志化」（R-H1 裁定，接受 (a)）。** Phase H 的会话边界证明使用 `pid` ＋ 服务端建立的 `lastRestartAt`/`processStartedAt`
     （与进程生命周期对齐、由 `/api/health` 暴露、记录于会话日志），Colophon 产物是**派生的进程绑定会话边界证明**；「日志会话身份」一词退役。
     日志化启动标记属于冻结期内的新写路径，推迟到赛后。这是有界的已知限制，不是隐瞒。

