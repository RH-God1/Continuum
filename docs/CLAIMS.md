# Continuum Claims

> updated: 2026-08-08
> evidence class: local implementation and self-review unless explicitly marked live

## 当前有证据支持

### 仓库与确定性基础

- Continuum 有独立 Git 根，ADR-004 的全面切断由结构和边界门禁强制；正式代码、
  配置、脚本和测试不依赖任何仓库外项目路径。
- Memory Kernel 在哈希前拒绝非 Plain JSON、未配对代理项、非有限数值及其他敌意
  形状；Canonical JSON 的对象键使用确定性的 UTF-16 代码单元顺序。
- 事件信封、操作幂等、事件／载荷摘要、哈希链、重放、快照恢复、冻结和篡改拒绝
  均有自动化正负测试。

### 权威记忆与持久化

- SQLite Schema v6 以 `memory_events` 为权威事实；Current、Evidence、Conflict、
  FTS5 与 Attention Item 均为可重建投影或派生状态。
- Capture COMPLETED 审计与 Validated Extraction、Grounded COMPLETED 审计与
  Grounded Receipt 都以单事务提交，并在每次开库时执行双向配对、序列和摘要校验。
- 审阅与冲突裁决通过 Gate 执行；其权威事件批和成功 Gate Receipt 现在也位于同一
  最外层事务。回执构建或写入失败会回滚对应权威事件。
- v4 为数据库分配不可变实例身份，并以仓库外、同文件系统的独立 SQLite 文件保存
  全 Workspace 日志头向量。真实本地库已从 v3 迁移到 v4，锚点 bootstrap 与独立
  reopen verify 均返回 `authorityIntegrity: verified` 和 `journalTailAnchor: verified`。
- 锚点能检测已锚定 Memory Journal 尾部删除或回退；它不是所有辅助表、文件系统或
  远程备份的通用防篡改证明。
- `journal-anchor:verify` 用 SQLite backup API 创建主库／锚点的一致性临时副本，
  Store 的 Projection 重建只作用于副本；真实源文件以只读方式打开，并有源 SHA-256
  前后不变的根级回归和真实库证据。

### Principal Gate 与控制器

- Proposal、Policy Decision、Execution 三段分别绑定提案输入、决策输入和执行输入
  摘要；Workspace、Principal、Capability、时间顺序、TTL、确认人和渲染上下文
  都在执行前重新验证。
- 证据污点不信任调用方标签，执行时由持久化记忆证据和 Provider 来源重新推导。
  远程 `mind`／`stateless` 模拟即使没有引用记忆，也保持
  `external_untrusted`，只能进入 Simulation。
- 可信时钟每日限速写入只追加 `rate_limit_consumptions`；重启或伪造客户端时间
  不能重置预算。
- Continue Work 重放按 Workspace 隔离；Grounded Recall、采纳和 Legacy
  Memory 身份同样验证 Workspace，不会把其他 Workspace 的记录作为候选或缓存命中。
- Worker 发出的 Attention Card 必须与注册规则、规则版本、确定性推导内容完全一致；
  任意卡片注入失败关闭。handled／dismissed／snoozed／acted 生命周期有持久去重。
- Simulation Promotion 先经 Gate，再原子追加 manual Source、Memory Proposed、
  Evidence Bound、Pending Review 四个事件；它不会直接创建 Active 权威记忆。
- `introduce` 操作有 STARTED／COMPLETED／FAILED 审计和持久每日上限；仍需要明确
  Cognition 消耗同意，远端 tenet 的持续有效性不能由本地证明。

### 传输与本地产品面

- 第一方 Minds Transport 固定官方服务地址，严格解析 HTML 包装的单一 JSON，
  传播调用者 AbortSignal，并用本地最大历史指纹水位线与当前 prompt 回声守卫降低
  旧回复或自发历史项误归因风险。
- API 强制监听 `127.0.0.1`，并额外验证完整 Host、同源 Origin 和
  `application/json` 媒体类型；跨站简单表单、DNS rebinding 形态、Host 前缀伪装、
  非 JSON mutation 均有负向测试。
- API 不暴露付费 Minds 路径；未配置真实 Mind ID 时拒绝 Continue Work，避免把
  虚构的 nil Mind 身份写入只追加记录。
- Root test inventory 把 `tests/*.test.ts` 发现结果解析成具体文件并在空目录时失败；
  结构门禁使用 Git inventory，边界扫描覆盖嵌套 package 的 `file:`／`link:`
  依赖解析和正式文件名。
- 当前本地总门禁结果和逐包数量由 `docs/STATUS.md` 从真实 `pnpm check` 输出生成，
  本文件不维护第二份易漂移计数。

### 六合同与 Continuity Desk（2026-08-07 晚二轮）

- 六份 Minds 集成合同全部有实现或如实标注的授权门（映射表见
  `docs/CAPABILITY_GAP_MAP.md`）：持久 `MindsPrincipalBinding`（Schema v5
  追加表，开库校验 digest 与 supersession 链，live 已登记 v1，introduce
  证据等级如实为 operator_attested）；生成式能力清单补齐输入/输出合同、
  前置状态、预期记录、幂等与失败恢复并推导正式风险等级；`ProposalEnvelope`
  即统一意图信封；四裁决策略；三段绑定回执；确定性注意力条目。
- 人类界面与 Mind 座席读取同一份能力目录（`GET /api/capabilities`）并走同
  一道 Proposal Gate——桌面每个按钮的用途、风险、是否需确认、将产生的持久
  记录都来自该目录，不存在第二份手工副本。
- Continuity Desk 以「现在需要你」卡片流为主面：每张卡说明触发原因（规则@
  版本，非模型臆测）、涉及记忆与证据来源、动作后果，动作后就地显示回执；
  AI 座席授权面板展示持久绑定与永不自动完成清单。桌面已对 live 数据完成
  真实渲染与交互检查（浏览器实测）。

### 桌面产品面

- `Continuum.app`（薄壳启动器）由模板 + 构建器生成：单占位符强制、zsh 语法
  与 plist lint 校验、仅替换自有标识 Bundle、不含任何秘密访问；根级测试覆盖
  组装、dry-run 解析、缺构建失败关闭与替换边界。
- 真实端到端已执行：安装 Bundle 启动真实 API（双 integrity verified）、
  运行面 Host/Origin/媒体类型防护真实拒绝（421/403/415）、SIGTERM 优雅停机
  释放 SQLite 对、停机后锚点复验通过、重装后重复循环通过。
- 门禁在纯 corepack 环境（无独立 pnpm）可运行：嵌套 pnpm 解析与逐步失败
  报告有根级回归；`STATUS.md` 生成在门禁无法运行时拒绝产出投影。

### 历史与当前真实平台证据

- 2026-08-06，用户明确授权下曾完成一次单 Mind、单 Workspace、单记忆、单人操作
  的真实链路：doctor → introduce → capture → 人工审批 → grounded recall →
  同 requestId 重放 → 重开配对校验。
- 2026-08-07 晚，用户按 doctor→consent 顺序明确授权后，修复后的发送路径完成
  第二次窄范围付费闭环（单次 grounded recall）：出站清单以当轮 payload
  SHA-256 绑定双同意；Mind 引用恰好一条注入记忆、如实标注未覆盖部分；
  回执与审计 2/2 配对；锚点复验通过；约消耗 2.90 Cognition。该证据覆盖
  conversation 腿，不外推到 capture／continue-work／introduce 的付费路径。

## 当前不能声称

- Continuum 已生产部署、达到多用户／多租户／多进程规模或通过生产持久卷恢复；
- 仓库外日志头锚点等同远程 WORM、硬件信任根或覆盖所有辅助表的完整防回滚系统；
- 本地能够证明被引用记忆在语义上蕴含生成回答，或能够读取、修改和证明删除
  Minds 的原生记忆；
- 网络发送与本地 SQLite 提交具有分布式原子性，或远端 `sendMessage` 具有幂等键；
- API 是可暴露到局域网／互联网的认证服务，或常驻 Worker、告警、运维、回滚已经
  落地；
- 本轮修复已经过不同模型、独立人员或第三方安全审查；
- conversation 腿的付费复验可替代 capture／continue-work／introduce 各自的
  修复后 live 验证，或证明平台边缘连接稳定性；
- `Continuum.app` 可在本机之外分发运行（未签名、未公证，且仓库路径固化）。

`independent_review: not_performed`

## 可验证智能体层（2026-08-08）

以下均有本轮自动化证据（数量以 `docs/STATUS.md` 为准，本文件不维护第二份计数），
证据等级为本机实现与自审查：

- **声明层**：意图、约束、决策、目标、任务、授权、修复提案、能力缺口以只追加
  `agency_events` 存储，投影为 `agency_records`；逐字节相同的重复声明命中重放，
  同 id 不同内容、越权更新、身份改写与终态复活均被拒绝；取代必须与旧记录翻转在
  同一事务内提交（存储层与门禁层各有测试）。九种记录中，intent／constraint／
  goal／task／delegation／repair／gap 有经门禁的端到端证据；decision 有经门禁的
  API 证据；acquisition 目前只有合同层证据。
- **约束治理**：约束按 scope／主体／能力前缀匹配，上限以 strictest 组合；被排除
  的约束连同原因（superseded／withdrawn／capability_out_of_scope／
  principal_out_of_scope／scope_disjoint）一并返回。`does_not_override` 使许可
  不废止禁令——有专门的行为回归测试。
- **授权**：非人类主体在 memory_authority／external_egress／agency_authority／
  local_effect 域必须持有未过期、范围**包含**请求范围、次数未用尽的授权；模拟
  空间不需要授权。过期、撤销、越界、错主体、用尽五种拒绝各有测试。
- **策略绑定存储事实**：`PolicyDecision.policyContext` 绑定当轮约束与授权的切片
  哈希。执行时按当前权威重新推导：切片变化 → `void_stale`（有中途声明约束使
  在途决定作废的端到端测试）；切片未变却推导不出同一决定 → 硬失败（伪造）。
- **真实动作**：`export.continuity.brief` 在本机产出真实文件，并由与执行路径
  独立的 verify 路径读回复验。有以下正负证据：读回一致才记 `settled_succeeded`
  且 `verified: true`；适配器谎报成功而未写入 → `settled_failed` 且不产生观察
  记录；适配器报告 unknown（文件确实已写入）→ `completion_unknown` 并进入未结算
  队列；**verify 路径本身不可用 → 同样是 `completion_unknown`**（不是失败，
  因此 effectKey 不被释放，不会出现重复发送）；适配器抛出 → 仍留下可见 `started`
  尝试；同 effectKey 第二次请求被拒；超过每日预算后继续调用被账本拒绝；
  `completion_unknown` 可由 `reconcileAction` 依据真实世界状态结算。
- **人工确认不可伪造**：四条新增变更路由都要求调用方回显服务端渲染出的展示
  哈希，不匹配返回 409——服务端不代客户端编造确认哈希。
- **重开与重放**：含 agency／action／observation／impact 边的真实数据库关闭后重开
  `authorityIntegrity: verified`（`action-plane.test.ts`「survives a store reopen」
  在请求时绑定计划从而产生影响边）；崩溃在尝试与结算之间同样可以重开；
  `rebuildProjections()` 从日志重建的投影与重建前逐字段相等。
- **迁移**：v5→v6 先在真实 live 库的隔离副本上演练（该副本为一次性目录，未在
  仓库内留存），随后在**真实 live 库**上有人值守执行并复验：`user_version` 5→6、
  `quick_check=ok`、完整性与锚点均 verified、8 条权威事件／14 条审计／2 条
  grounded 回执／1 条座席绑定不变、锚点哈希前后一致。详见
  `docs/TEST_REPORT.md` §3.3。
- **端到端 HTTP**：一条测试走完 声明意图 → 声明约束 → 计划 → 请求动作 → 执行
  真实效果 → 读回复验 → 读可靠性 → 生成修复提案 → 读编译后的上下文包。
- **有界 Worker**：确定性 pass、停止后不再运行（latch）、硬上限、拒绝 <1000ms
  间隔、store 关闭时上报错误而不抛出。

以下**没有**证据，不得声称：

- 没有远程／第三方动作能力；没有本轮真实付费 Minds 调用；没有生产部署；
- 没有独立审查（`independent_review: not_performed`）；本轮的对抗性代码审查与
  文档核查由同一系统内的子智能体执行，属自审查，不是独立第三方审查；
- 补偿路径（`compensate`）已写入但**无调用方**，属 `WRITTEN`，不是已验证机制；
- `notifyOwner` 义务被声明但无实现；
- 常驻 Worker 的扫描器**没有调用方**，是 `UNIT_VERIFIED` 的库而非在运行的进程；
- 没有在真实 live 数据库上产生任何 agency／action 记录（迁移只创建空表，
  `agencyEventCount` 与 `actionEventCount` 均为 0）。

## 完成轮新增（2026-08-08 晚）

在两轮子智能体审查（一次六视角发现、一次探针驱动对抗）之后补齐的部分，均有
自动化证据：

- **补偿**：`action.compensate` 是独立能力；`compensation_started` 与 `started`
  同为前置效果标记；「已撤销」的判定是目标**不再**匹配原始预期结果——谎报成功
  的补偿被记为未撤销，动作退回 `settled_succeeded`。
- **对账**：`action.reconcile` 有能力、编译路径与 `POST /actions/reconcile`；
  读回仍不可用时拒绝猜测，可用后按真实世界状态结算。
- **告知义务**：`notifyOwner` 由注册注意力规则执行；规则排除注意力域本身，
  否则会对自己的通知再发通知并无界放大（有回归测试）。
- **effectKey 生命周期**：已结论状态释放、`completion_unknown` 继续占用，两个
  方向都有测试。
- **预算前置**：额度在写入前置标记的同一事务内预留；超额尝试不写文件、动作停在
  `authorized`。
- **确认不可伪造**：非人类主体必须回显已登记操作者；变更路由必须回显服务端
  先行发布的展示哈希（`/agency/presentation`、`/actions/presentation`）。
- **纠正传播抵达真实产物**：适配器声明 provenance，已验证结算记录
  动作→记忆与动作→外部对象两类边；端到端测试断言修复提案点名磁盘上的文件。
- **锚点覆盖**：v2 载荷覆盖全部权威日志；v1 锚点仍按其范围校验并如实上报
  `journalAnchorCoverage`。真实 live 锚点在改动后复验仍通过。
- **检查不破坏**：`inspectOnly` 打开后文件逐字节不变（有测试）。
- **Worker**：真实进程入口、bin、SIGTERM 优雅退出（由真实 spawn 测试断言
  stdout、stderr 与退出码），并修复了 unref 定时器导致「常驻」进程跑完一轮即
  退出的缺陷。
- **获取与批评器**：获取止于适配器提案，注册需 shadow test 通过且能力已在编译
  注册表中；批评器五种裁决，`criticIsIndependent` 恒 false。
- **桌面可操作**：治理声明表单、真实动作请求／执行／对账／撤销控件、修复面板，
  并在真实浏览器中完成 声明→请求→执行→复验→撤销 全流程（磁盘文件与撤回标记
  为证）。

### 完成轮**不能**声称的事（与上节同等重要）

- 门**没有** requestId 幂等重放；能力清单中原有的相反字样已更正。
- `cancelled` 状态、`authorized` 的独立批准语义、计划完成推导的输入、约束
  advisory/excluded 的外显、`memory_events` 的结构性回执强制、保留与压缩策略、
  `precondition_unmet` 的产生者、上下文编译器进入座席必经路径——以上均**未**实现，
  逐条登记在 `docs/LIMITATIONS.md` 38—47。
- 行动平面仍只有一个本机适配器；远程能力不存在。
- 两轮审查均由同一系统内的子智能体执行，`independent_review: not_performed`。
