# Continuum Invariants

> updated: 2026-08-10（Colophon Seal 实验实现与自审轮）

1. **独立仓库**：正式代码、配置、脚本与测试不得通过路径、链接、Submodule、
   `file:`／`link:` 依赖或运行时读取到达任何外部仓库；ADR-004 命名边界失败关闭。
2. **严格哈希输入**：只有严格 Plain JSON 可进入 Canonical JSON；未配对 Unicode
   surrogate、非有限数值、原型或访问器形状必须在哈希前拒绝。
3. **只追加权威**：Memory Event、Minds Audit、Grounded Receipt、Gate Receipt、
   Simulation Record、Attention Event、Rate Consumption 与 Journal Anchor Checkpoint
   不允许 UPDATE／DELETE。纠正必须追加关联事件。
4. **模型不批准记忆**：Mind、stateless model、Worker 或任何外部内容只能生成
   Proposal／Simulation；只有符合绑定条件的人类 Gate 路径能触发权威审阅或裁决。
5. **证据不可伪造**：Memory 必须引用同 Workspace 的真实 Source 和逐字 Quote／
   UTF-16 Offset；Provider confidence 不进入权威状态。
6. **Workspace 隔离**：查询、召回、重放、Simulation、Promotion、Attention 和审计
   都必须显式绑定 Workspace；其他 Workspace 的记录不能成为命中或证据。
7. **Gate 三段绑定**：Proposal、Decision、Execution 分别保存并验证精确输入摘要；
   Capability、Principal、Workspace、目标、时间因果、TTL、确认人、渲染上下文和
   CAS 事实任一漂移都必须作废执行。
8. **污点由事实推导**：执行时从持久记忆证据与 Provider 来源重新计算 taint，不能
   接受调用方降级标签。`mind`／`stateless` 输出保持 `external_untrusted`。
9. **权威效果与成功回执原子**：审阅、冲突裁决等 Gate Authority Mutation 的事件
   批和成功回执必须在同一最外层事务提交；回执失败必须回滚效果。
10. **远端与本地不伪造原子性**：网络调用和 SQLite 提交之间不存在分布式事务；
    STARTED、失败、悬空和可能重复消耗必须如实保留并由 operator 决定重试。
11. **Capture／Grounded 配对**：capture COMPLETED 必须与 Validated Extraction
    双向配对；conversation COMPLETED 必须与 Grounded Receipt 双向配对；不匹配时
    开库进入 `READ_ONLY_INTEGRITY_FAILURE`。
12. **Conflict Admission**：同一语义 Key 的矛盾 Active 记录不得绕过 Controller
    出现；存储事务末尾独立断言该条件。
13. **Simulation 不越权**：Continue Work 和 Promotion 不直接写 Active；Promotion
    只原子生成 manual Source → Proposed → Evidence Bound → Pending Review。
14. **Worker 受规则约束**：Attention Worker 只能发出注册 ruleId／version
    确定性派生的 Card；自由形状或漂移内容拒绝。
15. **限速使用可信时间**：每日预算由服务端时间和 append-only consumption ledger
    计算；客户端时间、重启或缓存清除不得重置。
16. **浏览器回环不是单独边界**：API 除 127.0.0.1 监听外，还必须验证完整 Host、
    同源 Origin 和 JSON 媒体类型；API 永不暴露 Cognition 消耗路由。
17. **Journal Head 外部锚定**：带锚点运行的主库必须绑定不可变实例身份；全
    Workspace Head Vector 不得倒退或不匹配。锚点位于主库目录之外、同文件系统；
    v2 同时覆盖全部已登记 authority journal heads，v1 只能按
    `memory_journal_only` 的较窄范围如实报告。
18. **完整性先于能力**：任何哈希链、投影、配对、回执序列、实例或锚点失败都必须
    在装配上下文、调用 Provider 或接受写入前失败关闭。
19. **测试清单失败关闭**：根级 runner 必须先把发现结果解析成具体测试文件；空目录
    或不可读目录失败，不能把零匹配 shell 通配符当成成功。
20. **事实等级诚实**：WRITTEN、COMPILES、UNIT_VERIFIED、INTEGRATED、
    OPERABLE、DEPLOYMENT_VERIFIED、LANDED 不得互相冒充；历史一次 live 证据不能
    代表当前平台或修复后路径已复验。
21. **声明只追加**：Intent、Constraint、Decision、Goal、Task、Delegation、Repair、
    Gap、Acquisition 一经声明不得原地改写；纠正表达为 update 事件或 supersession，
    且取代必须与旧记录的翻转在同一事务内提交。
22. **约束只收紧**：约束解析与授权解析的结果只能使裁决更严格。约束不能授权基础
    策略所拒绝的动作；授权只决定非人类主体能否提出，不能解除人工确认义务。
23. **授权用包含而非重叠**：授权 scope 必须**包含**被请求 scope（约束匹配则相反，
    用重叠以确保限制性规则宁可多适用）。两个方向刻意相反。
24. **动作尝试先于效果**：真实效果发生前必须先持久化 `started` 动作事件；它是唯一
    允许暂无 gate receipt 的动作事件。崩溃留下可见的未结算动作，绝不留下无记录的
    真实世界改动。
25. **成功需独立读回**：`succeeded` 结算必须与 `matchesExpected` 的 OutcomeObservation
    在同一事务内配对，且该观察来自与执行路径独立的 verify 路径。开库双向校验。
26. **超时不是失败**：适配器报告 `unknown` 时结算为 `completion_unknown`，即使读回
    一致也不升格为成功——一致的读回可能是上一次尝试的产物。
27. **effectKey 唯一开放**：同一 Workspace 同一 effectKey 同时最多一个未结算动作；
    只有确定性失败或取消才释放该键。
28. **修复只提出**：纠正传播产生 RepairProposal，不得自动修改任何下游记录或外部
    对象；每一项修复都必须作为新的经确认动作重新入门。
29. **能力缺失不得伪造**：注册表中不存在的能力必须以 `CapabilityGap(absent)` 表达，
    与“存在但当前主体不可达”（`gated`）严格区分；运行时不自我扩展能力注册表。
30. **可靠性双向计量**：拒绝、作废与未执行的确认必须与失败同等计数；样本不足时
    必须返回 `insufficient_evidence`，不得以“更谨慎”作为默认结论。

31. **动作阶段各有授权能力**：请求／执行／对账／补偿由不同能力授权
    （`action.request`／动作自身能力／`action.reconcile`／`action.compensate`）。
    开库校验按阶段查对回执能力；一条能力的成功回执不能为另一阶段背书。
32. **前置效果标记免回执，但需已授权**：`started` 与 `compensation_started`
    先于效果写入，其回执尚不可知，因此免除回执配对；但必须存在该动作的
    `authorized` 事件，伪造的标记不能针对从未授权的动作注入。
33. **预算先于效果**：每日预算与授权次数在写入前置标记的同一事务内预留。
    额度耗尽必须在效果发生前拒绝，不得让效果发生后再回滚记录它的事务。
34. **effectKey 只在进行中占用**：`requested`／`authorized`／`started`／
    `completion_unknown`／`reconciling`／`compensation_started` 占用；已结论的
    状态释放。`completion_unknown` 必须继续占用——真实结果未知时放行重试就是
    把一次效果变成两次。
35. **撤销需被证明**：补偿成功的判定是目标**不再**匹配原始预期结果；补偿失败、
    读回不一致或读回不可用时状态回到 `settled_succeeded`，原效果视为仍然存在。
36. **非人类主体不得代人确认**：`confirmedBy` 对非人类主体必须等于该 Workspace
    已登记的操作者；没有座席绑定时拒绝。
37. **确认哈希由服务端渲染**：需要人工确认的变更路由必须比对调用方回显的、
    服务端先行发布的展示哈希；服务端不得代调用方编造该哈希。
38. **告知义务须被执行**：声明 `notifyOwner` 的能力成功执行后，必须由注册规则
    确定性派生出所有者可见的卡片；通知面自身不产生对自己的通知。
39. **锚点版本化**：v1 锚点只覆盖 Memory Journal，v2 覆盖全部权威日志。旧锚点
    继续按其声明范围校验并如实上报覆盖范围，不得被当作覆盖全部。
40. **检查不得改变被检查者**：`inspectOnly` 打开不迁移、不铸造实例身份、不重建
    投影、不同步锚点、不改变 journal 模式，文件逐字节不变。
41. **能力注册表不在运行期自我扩展**：获取流水线止于适配器提案；`registered`
    同时要求 shadow test 通过**且**该能力已存在于编译产物中的注册表。
42. **批评器不得自称独立**：`criticIsIndependent` 恒为 false；同一系统内的角色
    分离不是独立审查。

43. **效果前预留必须能被中断而不锁死库**：在效果运行前写入的配额／授权预留
    （`rate_limit_consumptions`、`delegation_uses`）没有、也不可能有配对回执。
    开库校验对**带有 pre-effect 标记**的预留豁免回执要求；没有任何决策依据的
    预留仍然一律失败关闭。中断必须是可恢复事件，不是不可打开的产品。
44. **授权用量按预留计数，不按结算计数**：`maxUses` 从 `delegation_uses` 读取，
    该行与 pre-effect 标记同事务落地。用回执计数的边界只在串行调用下成立。
45. **撤销必须对照正向效果实际写下的内容证明**：补偿的成立条件是读回不再等于
    该动作自己已结算的观察值，不是不再等于**重算**的期望值——补偿的触发原因
    本身就是事实已改变，重算期望永远已经移动，会让空操作自证成功。
46. **调度上限不是裁决**：达到每日配额时不得调用门、不得产生回执。被推迟必须
    如实计数上报，但不得在只追加日志里留下伪造的「失败授权裁决」。
47. **中断的补偿必须可对账**：`compensation_started` 计入未结算集合，并且
    `action.reconcile` 可以从该状态出发按真实世界状态结算，从而释放 effectKey。
48. **能力清单里的义务必须可被履行**：声明 `notifyOwner` 的能力必须经门分发；
    `dedicated-flow` 能力不产生回执，注意力规则无从派生通知，声明即空头承诺。
49. **检查健康的备份必须报告健康**：`inspectOnly` 打开干净产物报告
    `INSPECTION` + `authorityIntegrity: verified`；缺表的旧版本库按表存在与否
    分别计数，绝不抛错——`status()` 是问题清单的唯一出口。
50. **降级的锚点覆盖必须可见且可升级**：v1 锚点在当前 Schema 下如实上报
    `verified_reduced_coverage` 并给出升级指引；在 bootstrap 确认下可原地追加
    v2 检查点升级覆盖度，不需要、也不允许删除锚点文件。
51. **Colophon 只有一个权威谱系**：`colophon_lineage_events` 是唯一谱系权威；
    `colophon_projects`、Web 时间线和摘要均可重建，不得反向覆盖事件。
52. **Colophon 写入必须由人类确认**：创建、披露回执、贡献观察、审批、争议、
    发布观察、边界变化/复核和 recall 核对全部是 human-only 高风险能力；Mind 不得
    批准、删除、发布或改写谱系。
53. **Capsule 预览先于披露且零权威写入**：形成可复制 Payload 前必须校验范围、
    Artifact 摘要、lease 与父 Capsule 单调收窄；预览本身不得写事件或 Receipt。
54. **私有 creator context 只能单调收窄**：父→子非公开 creator context 不得新增、
    变形或复活；删除必须有 exclusion，继承的 exclusion 不得遗忘。
55. **人工交接不伪造 Provider 控制**：operator-mediated Receipt 固定
    `retention_status=provider_unknown`、`propagation_status=unknown`、
    `lease_enforcement=not_enforceable_externally`。
56. **每个 Capsule 最多支持一个 observed contribution**：贡献必须绑定已登记
    Capsule、同一 Mind/Alias、精确输入 Artifact 摘要、新输出 Artifact 摘要与单一
    controller-derived 边；人工观察不得冒充 controller-observed interaction。
57. **谱系批次与回执原子配对**：同 proposal 的完整有序 Colophon 事件批次与恰好
    一条 capability-matched 成功 Gate Receipt 同事务提交；任何部分写入、孤儿事件或
    孤儿成功回执使开库失败关闭。
58. **边界改变只暂停未来交接**：`boundary_changed` 必须原子伴随
    `future_handoffs_paused` 与 `review_required`；既有 Artifact、贡献、审批、争议和
    发布事件不得删除或失效，复核只能追加恢复状态事件。
59. **Claim 不得升级**：Colophon 只声明
    `Machine-verifiable Observed Contribution Lineage`；
    `legalAuthorshipCertified` 恒 false，publication 只记录外部观察且 external effect
    恒 false，recall reconciliation 恒非权威。
60. **Colophon API 不隐式获得 Minds 权限**：本地 preview/prepare/execute 路径不
    实例化付费 Transport、不自动 Circle/Equip/发送/发布；任何未来 live 路径仍需新的
    精确出站、Cognition 与 Provider 合同决定。
61. **内部 Gate 不等于交易对手签名**：Proposal Gate 和 `approved` Event 只证明
    Continuum 内部授权路径；没有由交易对手控制凭据形成的有效签名证据时，不得达到
    `A1_unilateral_attested` 或 `A2_mutually_attested`。
62. **本机 Anchor 不等于独立透明度收据**：Journal Anchor 可检测本机权威日志头回退，
    但与主库处于同一运营边界；没有受信外部 Transparency Service/Witness Receipt 时，
    不得达到 `A3_transparency_anchored`。
63. **共同确认按角色而非数量**：Assurance 必须满足 Claim Profile 要求的全部不同
    Principal/Role；无资格签名数量增加不能补足缺失交易对手。
64. **历史有效与当前状态分开**：旧 Bundle 的签名/包含证明可以继续有效，但状态过期、
    被争议、撤回、替代或密钥妥协时必须显示 `STALE`/`PARTIAL`/非当前权威，不能总绿。
65. **Bundle 不携带自己的信任根或唯一法官**：`.colophon-seal` 是纯数据；Bundle 内
    Key、策略、脚本和 HTML 一律不自动受信。Verifier 与 Trust Store 必须由独立可信
    通道获得，Presentation 不能改变验证结果。
66. **模型不批准密码学安全**：模型审查恒为 `adversarial_review_only`；在具名专家
    完成规范和实现审查前，`production_security_approval=false`，不得声称 SCITT 合规、
    生产防分叉或法律作者认证。
67. **A2 至少有两个不同主体**：一个 Principal 即使拥有多个 Key 或多个角色，也只能
    形成单方 A1；A2 必须由策略要求的至少两个不同 Principal 覆盖全部精确 role/principal
    pair，且每条签名都绑定同一 Claim Digest。
68. **泄漏报告不能由编译器自报**：当前 Profile 能从 Bundle 机械观察到的计数、精确
    时间、树大小、主体/Key 可链接性下界、关系、opening 与 hidden commitment 数量必须
    重新推导；低报或隐藏 mandatory Non-claims 使 Bundle 失败关闭。
69. **验证记录保留 Bundle、隔离 Trust Store**：人工确认导入会保存完整纯数据 Bundle、
    报告和摘要以供审计，但不保存 Trust Store 公钥或任何私钥；普通列表不返回 Bundle。
    没有摘要相同的外部 Trust Store 时，重开只能验证结构/链/配对，不能重演签名判断。
70. **进程分离不冒充独立实现**：CLI 禁网络/SQLite/私钥并与 Bundle/Trust Store 分文件，
    但它复用同一核心；只有不同实现或独立人员/具名专家才可称独立验证或独立审查。
71. **保证轴正交**：A、N、D、T 与密码学审查分别报告；任何一轴不得由另一轴或总分
    推导，A3/A4 本地证据不自动获得 external/production 资格。
72. **最高保证门失败关闭**：A3 external 至少需要 A3+N2+D2+独立设计审查；A4 external
    还需要新鲜 supersession/key/anchor、D4、T2 和实现审查；跨组织不信任使用至少 T2。
73. **向量来源决定规范权**：只有 normative spec、independent Oracle、adversarial
    reject 向量定义 conformance；regression/fuzz 不能静默改变规范。
74. **负向覆盖是规则闭包**：Reject Coverage Matrix 必须精确覆盖 required rule set、
    每行绑定合格 reject vector 与真实测试；禁止用可操纵分母的百分比替代。
75. **Witness 先验证再签名**：安全 Producer 不接受调用方填写 root、sequence、
    protected checkpoint fields 或 `consistency_validated`；它从已验证 Bundle 与 proof
    推导完整负载。bare root 和运营方同控制边界的橡皮图章不足以建立 N2。
76. **Checkpoint 不得越级变绿**：生命周期只能 constructed→locally_verified→
    pending_non_equivocation→externally_anchored→usable；N1/N2 是后两步最低证据，之后
    的 superseded/disputed/key_compromised 只能追加表达。
77. **Verifier 分歧必须隔离**：不同 decision transcript 时进入 quarantine，禁止人工
    覆盖、多数票或偏爱官方实现；只能通过版本化澄清/勘误和重新验证处理。
78. **旧解释不追溯升级**：冻结 v0.1 Bundle 规范保持原字节；v0.2 使用 supplement、
    profile history、clarification 和 errata。旧报告缺失的保证轴不得回填更高等级。
79. **报告与外部证据共同绑定**：报告全部决策字段进入 transcript digest；单独提供的
    Non-equivocation policy/receipts 进入 verification identity 和持久化 context，删改
    任一部分都必须失败关闭。
80. **自主只限「准备」，永不限「花费」（A11）**：非人类主体唯一可自主执行的非模拟效果域是
    `preparation`——进程内、零消耗、会过期、不写权威、不写文件、不出站；且仅当能力登记
    `requiredApprover: none`、主体持有未过期／范围包含／次数未用尽的 DelegationGrant、并经
    约束图只收紧裁决之后。`action.request` 保持人类专属：自主准备的耐久意图是人类事先请求并
    确认的 `action.request`，服务主体只能在到期时**执行**它；到期时门重新按当前 grants／
    constraints 推导——撤销的授权或声明的约束把执行拒绝为 `rejected_forbidden`，动作保持
    `authorized`，治理记录变化前不重试。任何 `external_egress`／`memory_authority`／
    `lineage_authority`／`local_effect` 能力对服务主体恒为 CONFIRM_REQUIRED 或更严。
81. **记忆永不成为权威（INV-1 `MEMORY_NEVER_AUTHORITY`）**：任何记忆记录（含被批准的边界、偏好、
    纠正）都不能授予、扩大或替代授权；提案验证器不接收记忆输入，只读取 Authorization 对象；
    对抗性记忆行（自称「允许自动发送」）在验证器眼中不存在。测试：
    `apps/api/test/continuity-engine.test.ts`、`continuity-core-story.test.ts`。
82. **默认弃权（INV-2 `ABSTAIN_DEFAULT`）**：没有值得注意的候选、没有已结算触发、被压制边界覆盖、
    注意力预算耗尽或已有提案时，连续性 pass 只记录带原因的 Abstention，不准备、不出站、不占用注意力。
83. **偏好不是许可（INV-3 `PREFERENCE_IS_NOT_PERMISSION`）**：`/continuity/constraints*` 永不写授权，
    `/continuity/authorizations*` 永不写边界；两者在 Studio 中是分离的面（Memory 边界区 vs 锁按钮抽屉）。
    拒绝提案产生的候选只能成为**边界**。
84. **范围隔离（INV-4 `SCOPE_ISOLATION`）**：边界只治理其 `scopePath` 包含的工作线；解析器对其他工作线
    报告 `out_of_scope`、对其他工作区报告 `other_workspace`；一条工作线上的硬边界不得影响另一条工作线的产出。
85. **硬阻断（INV-5 `HARD_BLOCKS`）**：硬边界与错误记录中的禁用短语在生成后被机器校验；stub 引擎最多重生成一次，
    仍违反则 Outcome 记为 `blocked`、结果路由拒绝返回草稿、卡片派生过滤被阻断的任务与模拟；拒绝是设计面而非错误。

