# Continuum 当前限制

> updated: 2026-08-08（可验证智能体阶段收尾）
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
   `bdc0f093…` 前后一致。v4 迁移与重开此前也在真实本地库完成。以上都不等同
   突然断电、磁盘写缓存失效、文件系统损坏或部署重新挂载测试。
5. 日志头锚点为了让主库事务和锚点推进原子化，必须位于主库目录之外但与主库在
   同一文件系统。它保护全 Workspace 的 Memory Journal Head 向量，不能独立发现
   所有辅助表最后一行被离线删除，也不是第二设备备份。外部已验证快照仍是恢复来源。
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
15. 平台 usage 参数形状在历史 live 检查中返回 Bad Request；本地对账仍可报告已完成
    任务、悬空 STARTED 和余额观察，但不能把平台异步计费精确归因到每个请求。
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
30. `CapabilityReliability` 的 `userCorrections` 目前恒为 0：尚未建立“所有者纠正了
    某次动作结果”的显式记录通道。该计数器已在契约与计算中就位，但没有数据源，
    因此不应被解读为“没有发生过纠正”。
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
35. `beginActionAttempt` 校验状态合法性、身份与尝试序号，但不校验 `proposalId`
    确实对应某个提案（此时回执尚不存在，无法校验）。伪造的 `started` 记录会以
    未结算动作的形式出现，可由 `reconcileAction` 清除，但在此之前会占用其
    effectKey。
36. `requireSuccessfulReceipt` 只校验该 proposalId 存在成功回执，不校验该回执
    对应同一能力。除 `simulation.promote` 外，agency／action／impact 事件没有
    更强的回执交叉校验。
37. `agency_records.record_id` 是全局主键且查找不带 Workspace 过滤。跨
    Workspace 的取代被 `AgencyEventSchema` 的跨界校验拒绝，但同 id 声明会以
    「内容不同」失败，从而泄露另一 Workspace 中存在该 id。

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
64. **仍未处理的效率事实（如实登记，未优化）**：Anchor v2 让每次写入提交都对六张
    辅助日志各做一次 `COUNT(*)` 全表统计，成本随行数线性增长；`listGateReceipts`
    是无过滤全表载入且有多个热点调用方。本机单用户数据量下没有观察到实际影响，
    也**没有做过测量**，因此本轮不做没有依据的优化。
65. **根级 `tests/desktop-launcher.test.ts` 探测固定端口 8791**：本机若有其他进程
    占用该端口，`serverAlreadyRunning` 断言会失败。本轮实际遇到过一次（本地预览
    服务器占用）。这是测试隔离缺陷，不是产品缺陷，尚未修复。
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
