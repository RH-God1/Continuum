# Continuum Claims

> updated: 2026-08-15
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

- 当前源码与 live 库均为 Schema v14（live 对 2026-08-14 由 v13 显式迁移，
  `migrated_and_verified`，保留 v13 兼容读），以 `memory_events` 为记忆权威事实，以
  `colophon_lineage_events` 为 Colophon 谱系权威；Current、Evidence、Conflict、
  FTS5、Attention Item 与 `colophon_projects` 均为可重建投影或派生状态。v11 新增的
  `colophon_seal_verifications` 是只追加验证记录；v12 的 `journal_anchor_bindings`
  记录显式 Anchor 基线/替换决定，并使已绑定数据库在省略 Anchor 时失败关闭；v13 的
  `workspace_operator_bindings` 是独立于 Minds 座席的 Workspace 操作者只追加链。
  它们都不取代前两类权威历史。旧 v12 live 数据库与匹配 v3 Anchor 已按原字节、只读
  归档；新 v13 live 对从空库初始化，并通过真实 Proposal Gate／人工确认恢复唯一一条
  active human-approved 记忆。该动作不是原地迁移，也没有把模型输出升级成权威。
- 2026-08-09 的 live v8→v9 迁移只重建 `agency_records` 派生投影并把主键改为
  `(workspace_id, record_id)`；16 张受保护权威／追加证据表的序列化 SHA-256
  `acd4608c…e18f`、所有行数、v2 Anchor checkpoint 与 heads digest 前后不变，
  `quick_check` 和一致性只读复验均通过；已发布的 v6、v7、v8 来源版本另有参数化
  迁移回归，均保持 agency 权威事件不变。
- Capture COMPLETED 审计与 Validated Extraction、Grounded COMPLETED 审计与
  Grounded Receipt 都以单事务提交，并在每次开库时执行双向配对、序列和摘要校验。
- 审阅与冲突裁决通过 Gate 执行；其权威事件批和成功 Gate Receipt 现在也位于同一
  最外层事务。回执构建或写入失败会回滚对应权威事件。
- v4 为数据库分配不可变实例身份，并以仓库外、同文件系统的独立 SQLite 文件保存
  全 Workspace 日志头向量。真实本地库已从 v3 迁移到 v4，锚点 bootstrap 与独立
  reopen verify 均返回 `authorityIntegrity: verified` 和 `journalTailAnchor: verified`。
- 当前 v5 锚点覆盖 Schema v14 已登记的全部 authority journals 并能检测已锚定头向量
  删除或回退；v1—v4 备份仍按各自覆盖范围如实校验。它不是整个文件系统、同时替换主库与
  Anchor 的管理员或远程备份的通用防篡改证明。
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
- API 默认不持有凭据；Broker、独立 Workspace 操作者、active seat 与预算配置完整时，
  只开放 Personal Trust Lens 的 `explanation` 路径，且必须经过 prepare 后的一次性
  token、双哈希确认与执行期 context guard。Adapter 持久化 STARTED 后才生成短期、
  operation 参数摘要绑定的 Broker 外部效果票据。
  未配置时公开报告继续运行；未配置真实 Mind ID 时拒绝 Continue Work，避免把虚构的
  nil Mind 身份写入只追加记录。
- Root test inventory 把 `tests/*.test.ts` 发现结果解析成具体文件并在空目录时失败；
  结构门禁使用 Git inventory，边界扫描覆盖嵌套 package 的 `file:`／`link:`
  依赖解析和正式文件名。
- 当前本地总门禁结果和逐包数量由 `docs/STATUS.md` 从真实 `pnpm check` 输出生成，
  本文件不维护第二份易漂移计数。

### Continuum Colophon MVP（2026-08-10 本地实现；不是新 Seal Trust Core）

- 唯一参赛产品主线是 `Continuum Colophon — Verifiable Lineage for Persistent
  Minds`；Contribution Airlock 是内嵌模型外内核，不是第二个平行产品。
- Contribution Capsule 合同绑定 recipient Mind/独立 Alias、purpose、来源 Artifact
  摘要、allowed task、实际最小上下文、显式排除、人工批准时间和 lease。父→子
  Capsule 的非公开 `creator_context` 只能保留同一摘要或带理由地减少，不能新增、
  变形、遗漏排除或复活；Controller 在可复制预览前检查，Reducer/Replay 再检查。
- 人工交接 Receipt 绑定精确 Capsule 摘要、接收者、目的与时间，固定
  `retention_status=provider_unknown`、`propagation_status=unknown`；人工复制路径
  固定 `lease_enforcement=not_enforceable_externally`，不伪造 Provider 删除或传播
  控制。
- Schema v10 首次将 `colophon_lineage_events` 设为只追加权威；当前 v13 源码继续保留
  该语义，项目投影仍可从事件重建。
  每个 proposal 的完整有序谱系批次与一条 capability-matched 成功 Gate Receipt
  原子提交并双向开库校验；追加 trigger、authorizer、篡改、断链、投影偏离和
  v9→v10 迁移均有测试。
- 10 个 Colophon 能力全部是高风险、human-only、`CONFIRM_REQUIRED`；prepare 绑定
  服务端展示摘要和当前 Project Slice，execute 重验 Workspace、TTL、摘要与新鲜度。
  跨 Workspace 使用已准备 request 被拒绝，正确 Workspace 仍可继续一次性执行。
- Creator Web surface 已在隔离本地 API/SQLite 路径走完创建、0 写入 Capsule
  preview、人工披露回执、贡献/派生、审批、边界暂停/复核、外部发布观察、零上下文
  recall 和争议；桌面/390×844 无横向溢出，控制台 0 错误，静态 a11y 回归通过。
- 当前能声明的最高贡献结论是 Continuum **内部日志范围**的
  `Machine-verifiable Observed Contribution Lineage`。这不等于交易对手签名、独立
  Transparency Receipt、公开防分叉或当前状态证明。本轮输出和 recall 均为
  `operator_attested`；`legalAuthorshipCertified` 恒 false，发布事件固定
  `externalPublicationPerformedByContinuum=false`。
- 本轮 Colophon 路径没有调用真实 Minds、没有消费 Cognition、没有自动发送 Capsule、
  没有 Circle/Equip/付款/外部发布；API 与浏览器证据中的相应计数均为 0。

### Colophon Seal（2026-08-10 本地实验实现；不是生产安全批准）

- 项目所有者已经决定用 `Countersigned, Transparency-Anchored, Claim-Scoped Lineage
  Attestation` 替换面向外部的运营方中心信任核心，同时保留 Contribution Airlock、
  Claim Compiler、Audience Binding、Metadata Leakage Report 和 Non-claims。
- `docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md` 是实现前冻结的 Threat Model、
  Claim Matrix、Signer Authority Matrix、Checkpoint/Anchor、Supersession/Status、
  Bundle 与 Trusted Verifier 候选基线；ADR-010 记录了所有者随后作出的“先实现，再
  审查”顺序决定；ADR-011 和 v0.2 Assurance Profile 冻结 A/N/D/T 正交保证与外部门，
  没有改写 v0.1 规范字节或旧 Bundle 含义。
- `packages/colophon-seal` 已实现严格 Canonical JSON、域分离 Ed25519 实验 Profile、
  角色/主体/时间/撤销与 compromise 检查、带盐 commitment、RFC 9162 风格 Merkle
  inclusion/consistency、签名 checkpoint/status/receipt、纯数据 Bundle 和确定性
  `PASS`/`FAIL`/`PARTIAL`/`STALE`/`NOT_PROVEN` 报告。A0—A4 是基于调用方单独提供
  Trust Store 的本地算法结果，不是现实身份或独立信任的自证。
- 同一包已实现 N0—N3、Bundle 外固定 policy digest、k-of-n Witness/Public Anchor、
  Monitor 与 `trust_boundary_id` 去重；安全 Producer 在签 Receipt 前验证完整 Bundle、
  operator checkpoint signature 与 consistency proof。当前 N2/N3 证据来自本地夹具，
  不代表现实外部组织已经运行这些服务。
- 当前机器语料有 24 个版本化向量和 19 行精确 Reject Coverage Matrix；Canonical、
  Commitment、Merkle、Inclusion、Checkpoint 与 Supersession 朴素 Oracle，加 P1—P8
  和结构 fuzz，建立本地 D2。它们由同一主体/仓库维护，不是 D3/D4 或独立审查。
- `apps/colophon-verifier` 提供无网络、无私钥、Bundle/Trust Store 分文件的 CLI；
  SQLite v12、Controller Gate、回环 API 与 Web Seal Laboratory 已接入同一实现，
  SQLite 保存完整纯数据 Bundle、验证报告及摘要以保留审计对象，但不保存 Trust Store
  公钥或任何私钥；普通 API 列表只返回摘要。CLI 的进程边界不构成独立实现或独立审查；
  HTML 仍只允许作为 `presentation_only`。CLI/API 共用核心，故当前 T0。
- 当前没有 WebAuthn、COSE/SCITT 互操作、现实外部 Transparency/Witness/Monitor/
  Status/Key Status Service、独立 completeness Oracle、真实交易对手签名、生产部署、
  T2 独立构建、D4 独立实现或具名专家审查证据。
- 模型审查状态恒为 `adversarial_review_only`；`independent_crypto_review=none`，
  `production_security_approval=false`，三个 external gate 都输出未满足的 blocker。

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
- Colophon 已证明 Provider 实际保留、传播、删除或执行 Context Lease；这些状态仍是
  `provider_unknown` / `unknown` / `not_enforceable_externally`；
- Colophon 当前记录等同法律作者、版权、收入分配或争议裁决；它只证明本地账本中
  经人工确认的 observed contribution lineage；
- 现有 Proposal Gate/`approved` Event 是交易对手控制凭据的密码学共同签名，或现有
  Journal Anchor 是独立 Transparency Receipt；Gate/Journal Anchor 不能冒充共同签名或
  外部透明度证据；
- Colophon Seal 的本地实验 A1—A4 计算等同现实身份认证或生产信任；它也不能声称
  可检测所有 Split-view、已经完成 SCITT/COSE/WebAuthn 互操作、能够永久离线证明
  当前状态，或已经通过具名密码学专家审查；
- 本轮 Colophon 已完成真实多 Mind 付费交接、controller-observed reply fingerprint、
  自动 Circle 或线上发布；当前演示输入均为人工观察并如实标成 operator-attested；
- 当前 Creator Web/API 已部署、具备远程账户认证、多用户隔离或生产浏览器矩阵。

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
- 补偿没有自动重试：`compensation_started` 需要所有者显式发起 `action.reconcile`
  才会推进（见 `docs/LIMITATIONS.md` 第 52 条）；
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

## Bazaar / Personal Trust Lens（2026-08-08）

以下有当前代码、28 项公开包测试、跨包合同／Adapter／SQLite／Controller／HTTP 测试、
根级门禁和真实公开 GET／本地浏览器证据支持：

- `@continuum/bazaar-trust-lens` 只实现固定官方 Bazaar 主机的 GET，不读取或发送
  Builder API Key，也没有 Equip／Block／Uninstall／Minds 消息方法；
- App/Skill 公开对象经过有界规范化；控制字节被移除，HTML 统一转义，上游错误正文
  不进入本地错误；响应、字段、工具数与本地 diff 文件均有限额；
- 报告把六维 Capability Exposure、Blast Radius、六类 signals 与透明度拆成
  `observed`／`inferred`／`unknown`，且固定声明它不是安全认证、审计或安全保证；
- 真实 Gmail Suite v3 观察中，列表声明 60 个工具而 detail 返回 30 个，本模块没有
  选一边覆盖另一边，而是把矛盾展示在 JSON、文本和 HTML；其当前返回工具被分类为
  read/write/delete/communicate 高、authority 中、financial `none_observed`；
- 真实 Gmail Suite READ ONLY 返回 11/11 个工具：read 高、authority 中；write、
  delete、communicate、financial 均为 `none_observed`，外部副作用 signal 为
  `not_detected`；这只描述目录元数据，不证明运行时无副作用；
- 真实 Google_Auth_Manager Skill detail 没有公开工具表面，因此六维全部 `unknown`、
  总结为 `INDETERMINATE`，没有用描述猜出伪精确能力；
- fingerprint 排除观察时间、endpoint 与热度，并以确定性代码单元排序；两次真实
  Gmail 观察得到相同 fingerprint，本地 delta 为 unchanged；变化路径、篡改输入与
  不同候选拒绝有自动化测试；
- 独立 HTML 在本机 Chrome 的 1440px 与 390px 视口实际渲染：6 张能力卡、9 行
  透明度记录完整，零横向溢出、零脚本、零图片，唯一资源请求是本地 HTML 本身。
- Personal Trust Lens 只接受同 Workspace 的 active human-approved 记忆及本次临时
  operator statements；prepare 返回完整上下文、精确 egress manifest 和两个确认
  SHA-256，零调用。最终 explain 重新抓取公开候选并重算哈希，漂移时不发送。
- `explanation` 的输出是固定 schema、候选 fingerprint 绑定且只能引用已发送
  evidence/context ID；它恒带“不改写确定性报告或作出 Equip 决定”的边界。
- SQLite v8 把结构化解释与 `COMPLETED explanation` 审计单事务追加并在每次开库双向
  校验；通用审计接口不能绕过该原子路径。同 Workspace + requestId 只回放，个人记忆
  之后变化会显示 stale，但历史解释不被重写。
- 真实 live 库已纯追加迁移 v7→v8，active MindsPrincipalBinding 已追加 v2 并明确
  允许 `explanation`；8 条权威记忆事件保持不变，DB 与外部 Anchor 成对复验通过。
- 真实本地产品面完成了 `github` 搜索、Animoca Minds Auth 检查、选择一条 active
  human-approved 记忆和 prepare。该候选的 list 声明 135、detail 只有 9 个工具，且
  含 `ConnectUser`/`ExecuteAction`；首版报告错误显示未观察到写入，真实运行暴露后已
  修为 BROAD，并把通用执行器的潜在删除／通信／财务下游标成 unknown。读取型 POST
  仍保持 read-only，有专门回归防止机械扩大。
- 真实浏览器复走时，公开 detail 的一次连接级 `TypeError` 使旧 UI 永久显示“正在
  读取”。修复后只有固定主机、无副作用的 GET 会对 connection-level failure 单次
  重试；HTTP／超时／无效数据／调用者取消不重试。最终失败会呈现可操作的重试卡，
  不再留下假运行中的 spinner。

当前**不能**声称：公开工具列表完整、Catalog `verified` 等于 Continuum 安全结论、
provider label 证明发布者身份、已观察真实 OAuth scopes／租户策略／源码／运行时行为、
已自动检测历史漂移、Skill 相似度百分比可靠、本轮 Minds 个性化解释已经真实调用，
  或任何候选已被批准／装备。桌面 API 已接到无 Key 原生 Broker，但当前 Broker 签名的
  Keychain ACL 尚未由所有者授权，且最近已知余额低于默认 floor 1，因此真实解释记录
  为 0、本轮 Cognition 消耗为 0；这不是用测试可以替代的最后运行门槛。
`independent_review: not_performed`。
（2026-08-11 晚更新：上述「真实解释记录为 0」是该轮当时的真实状态快照；当前状态见
本文件末尾《真实 Minds 付费对话与 UNKNOWN 结算》一节。）

## Agent-opaque Keychain API Channel（2026-08-09 历史 live；2026-08-11 当前修复）

以下有当前源码和离线构建／合同证据支持：

- MCP 只定义 `keychain_api_status` 与 `keychain_api_call` 两项只读工具；外部效果
  `channel.execute` 不再进入 Agent 工具目录，只能由 Continuum 耐久 Runner 直接调用。
  MCP 进程不知道 Keychain service、官方 Host 或认证 Header。
- 原生 Broker 在读 Keychain 前完成 provider、operation、effect 和全参数预检；
  未知 provider 和夹带 URL 的请求均返回 `keychainAccessed=false`。
- 每条审计 JSON 与换行一次写入；宿主验证器并发发送三个探针，只解析本轮
  新增日志，全部是独立有效 JSONL 且无凭据形状。
- 2026-08-09 当时的 Minds Keychain ACL 只信任当时已安装 Broker；该历史签名通过
  完整 MCP→Broker→Keychain→Minds 链路执行一次
  `minds.get`，HTTP 200；响应为 63 字节，SHA-256
  `331ffe028a4ca0765962c6089ca3b9c97663d8370df6164aef1471bee2c5530f`。
  证据输出没有打印 Key、Mind 标识或响应正文。该证据不能自动覆盖新签名。
- 历史 LaunchAgent 在 Broker 正常 `SIGTERM` 退出后从 PID 86611 恢复为 86748，
  `runs` 从 1 变为 2；恢复后首轮完整安全门通过。
- Shell `minds` 兼容入口现由仓库 `src/cli.ts` 构建并安装；`status` 与已登记 live
  Mind 的 `mind show` 经 Broker 成功，父 Shell、进程参数、日志与错误对象均不接收 Key。
  旧 `with-minds-keychain <任意进程>` 形态被回归测试和宿主验证器拒绝。
- 2026-08-11 当前版本增加六项 GET、两项固定 POST、读／外部效果双 lane 和完整短期
  票据。原生自测覆盖参数篡改、固定 body、Unicode 跨运行时摘要与零 Key／零网络；
  TypeScript 合同覆盖 Broker 响应绑定和 API 的单次确认窗口。

以下不得过度声称：当前真实 provider 只有 Minds；当前签名尚未取得
`MINDS_BUILDER_API_KEY` Keychain ACL，验证器报告 `KEYCHAIN_READ_ACL_MISSING`，doctor
以 `CREDENTIAL_UNAVAILABLE` 失败关闭，因此当前 Broker 版本没有真实 GET/POST 或
桌面 explanation 证据。同用户/root/内核攻击不在该边界的保证范围内。
`independent_review: not_performed`。

## 真实 Minds 付费对话与 UNKNOWN 结算（2026-08-11 晚）

以下有当前实测、只追加审计与 `docs/LIVE-MINDS-CONVERSATION-EVIDENCE-2026-08-11.json`
机器证据支持：

- 所有者两次在 macOS SecurityAgent 原生批准了当前 Broker 签名的 Keychain read
  ACL；宿主 `secret-broker:verify` 以 problems 0 通过，`keyValuesReadByVerifier=0`。
- 一次真实付费对话经由生产 API 的 Personal Trust Lens 两步精确确认完成发送：
  `message.send` HTTP 200，Mind 在 77 秒后返回完全符合固定 schema 的解释 JSON
  （引用只落在已发送 evidence/context ID 内，未回显 correctExample）。
- 单次轮询传输失败使该调用如实落为 `COMPLETION_UNKNOWN`；新增的
  `settle-unknown` 以只读 history、requestSha 归因和 live 同套深度校验把它
  向上结算为 `COMPLETED`，解释记录与审计在单一事务内配对提交；结算 0 消息、
  0 Cognition，幂等重跑为 `already_settled`，dangling 归零。
- 结算后：`journal-anchor:verify` verified／issues 0；API 冷重启后
  `trustLensExplanationCount 0→1` 并干净停止；reconcile 报告
  `completedByTask {explanation:1}`、unknown 0；窗口内观测余额下降约 4.36
  cognition（`swarm` 1354.29 → 1350.02）。
- 本轮暴露并修复三项真实缺陷（UNKNOWN 无结算写入者、Broker 凭据启发式改写
  合法载荷、reconciliation 缺 UNKNOWN 相位），各自带回归测试。

当前**不能**声称：平台扣费已逐调用对账；结算覆盖 explanation 以外的任务；
本轮经过独立模型／人员／第三方安全审查（`independent_review: not_performed`）；
系统已生产部署。

（上一段「live 等待路径已对轮询传输失败硬化」这一条**已于下一轮完成并实测**，
见下节；「usage 端点窗口内无可识别行」这一归因**是错误的**，同见下节。）

## 带内完成硬化与第二次真实付费对话（2026-08-11 晚）

以下有当前实测、只追加审计与
`docs/LIVE-MINDS-INBAND-COMPLETION-EVIDENCE-2026-08-11.json` 机器证据支持：

- 上一轮的根因已修复：两个 transport 的 `waitForReply` 与 adapter 的等待后
  history 恢复读，现在对**只读**轮询失败做有界重试；重试不可能再次消费。
  分类器只接受 status 0 与 {429,502,503,504}，操作者中止、未定型错误与
  status 200 的确定性判定一律立即上抛。
- 第二次真实付费对话（候选 `supabase_mcp`，与上一轮不同的候选）经生产 API
  两步精确确认完成，并在 **79 秒内以 `STARTED → COMPLETED` 带内完成**：
  审计只有两行，**没有 `COMPLETION_UNKNOWN`，没有调用结算工具**。
  这与上一轮同一路径的 `STARTED → COMPLETION_UNKNOWN → COMPLETED`（需事后
  人工 `settle-unknown`）构成直接对照。
- 回复完全符合固定 schema，`fit=insufficient_context`、`uncertainty=high`，
  引用只落在已批准的 evidence/context ID 内，boundary 常量完整，未回显
  correctExample。
- 事后：`journal-anchor:verify` verified／`all_authority_journals`／issues 0；
  解释记录与 COMPLETED 审计在同一毫秒配对（融合事务不变量成立）；API 冷重启后
  两条付费解释均可重放并干净停止；reconcile 报 `completedByTask {explanation:2}`、
  dangling 0、unknown 0。
- 平台用量首次真正取到：`usageUnavailableReason: null`，8 个真实按日 bucket。
- 本轮暴露并修复五项真实缺陷（付费等待被单次轮询失败中止、本轮自己引入的
  重试分类过宽、平台用量三层叠加缺陷、STATUS 生成被继承的颜色环境阻断、
  STATUS 元数据在每个干净检出上都判定过期），各自带回归测试。

当前**仍不能**声称：平台扣费已逐调用对账（bucket 按日聚合且异步入账）；结算
覆盖 explanation 以外的任务；本轮经过独立审查；系统已生产部署。

## 首个真实付费 canary（2026-08-14）

- 首条经耐久任务路径确认的真实付费任务（`minds.probe.native-recall`，action
  `acn_f0dfa47d-…`）在预检两轮（Broker 审计 14:06:35–37Z、14:07:10–13Z，均
  为良性 history 404 被误读成 `PREFLIGHT_UNAVAILABLE`）后重试循环静默终止，
  窗口截止时没有任何组件写终态，最终由 17:19:43Z 下一次 API 启动的扫描补写
  `dispatch_expired`／`SEND_WINDOW_EXPIRED`：零 `message.send`、零 Cognition
  消耗。（本节早先版本写「反复 PREFLIGHT_UNAVAILABLE 烧尽发送窗口」，超出
  证据，已按 Broker 审计与启动器日志更正。）根因与修复见
  `docs/LIMITATIONS.md` 第 156 条。

## 耐久任务通道首次真实付费投递（2026-08-15 下午）

- 所有者重启 Continuum.app（载入含 156 条修复的新 dist）并单独授权的第二条
  真实任务（`minds.probe.native-recall`，action `acn_824bdda4-…`、
  interaction `min_e8d1ed4f-…`）完成投递：STARTED 07:46:10Z（预检当轮通过，
  history 404 正确读为 `not_found`、`conversation.create` 成功）→ 本地发送
  等待约 35 秒后如实分类 `MESSAGE_SEND_OUTCOME_UNKNOWN` → 设计内 GET-only
  对账 6 轮（指数退避）→ 07:50:58Z 恢复到已验证回复：COMPLETED 审计 +
  `settled_succeeded` + 恰好一份 `minds_operational_results`。Broker 审计
  记录**恰好一次** `message.send`（07:47:40Z，HTTP 200）；零重复发送。证据
  为 live 权威库事件链与 Broker audit.log 的交叉核对。授权包第 6 步许可
  等级达成：**LIVE_PATH_PROBED**。
- send 的 unknown 弯路来自 invoker 统一 35 秒超时与原生 execute 通道所有者
  在场等待（≈141 秒上限）的错配；已按通道分层修复（读 35 秒／execute
  150 秒），带内完成率待下一次真实任务观察。见 `docs/LIMITATIONS.md`
  第 158 条。

当前**仍不能**声称：除 `probe.native_recall` 外的七个付费变体（含恢复个人
层后的 Personal Trust Lens）已真实投递；窗口耗尽与计时器死亡修复的真实
触发路径已验证；带内（非恢复）完成已在 Broker 通道演示；本轮经过独立审查；
系统已生产部署。
