# Continuum Test Report

> status: COLOPHON_MVP_LOCAL_OPERABLE + COLOPHON_SEAL_EXPERIMENTAL_LOCAL_OPERABLE_NOT_PRODUCTION + VERIFIABLE_AGENCY_SLICE_LOCAL_OPERABLE
> recorded_at: 2026-08-10（追加 Colophon Seal 实验实现、对抗性自审与完整回归证据）
> environment: macOS 26.3, Node v24.16.0, corepack pnpm 11.9.0（本机无独立 pnpm）
> repository: `main@0468230` + 当前保留的未提交工作树（未 stage/commit/push）
> current_task: CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810
> independent_review: not_performed（实现与审查为同一执行主体）

## 1. 根级门禁

本任务完成态真实执行：

```text
corepack pnpm check
```

结果：退出码 0。具体数量以收尾时机器生成的 `docs/STATUS.md` 为准；本文件不
维护第二份易漂移计数。

新增覆盖分布（相对继承树的 281 项）：

| suite | 覆盖 |
|---|---|
| `@continuum/contracts` | agency 合同正负边界 |
| `@continuum/storage-sqlite` | v6 提交、动作状态机、投影重建、终态不可复活、篡改拒绝 |
| `@continuum/agency` | 约束图、上下文编译与截断上报、计划、授权包含语义、影响传播、双向可靠性 |
| `@continuum/controller` | 行动平面（含 H1—H6 回归）、行为回归、声明碰撞、门禁取代 |
| `@continuum/worker` | 有界扫描器 |
| `@continuum/api` | HTTP 端到端智能体回路、确认哈希强制、能力缺口持久化 |

## 1.5 对抗性自审查（子智能体，非独立第三方）

收尾阶段以两个子智能体分别执行对抗性代码审查与文档claim核查。二者与实现属同一
系统，**不构成独立审查**，但确实发现了实现自审未发现的缺陷。代码审查以实际探针
（probe 脚本）验证其结论，而非仅凭阅读。由此发现并修复的高severity缺陷见 §2 的
H1—H6；文档核查发现的失实与过度陈述已在 `docs/CLAIMS.md`、
`docs/LIMITATIONS.md`、`PROJECT_STRUCTURE.md` 与本文件中逐条更正。

## 2. 本任务发现并修复的缺陷

### H1 — 真实效果能力的每日预算从未被消耗（高）

- 症状：`export.continuity.brief` 声明 `rateLimitPerDay: 24`，但预算消耗被绑定
  在 `started` 事件上，而该事件由 `beginActionAttempt` 在 `commitActionTransition`
  之外写入，因此上限**从未生效**（探针连续执行 30 次全部成功）。
- 修复：改为在结算时消耗。
- 回归：「enforces the declared daily budget on the real-effect capability」
  跑满上限并断言账本拒绝后续调用。

### H2 — 无法完成的读回被记为确定失败，从而释放 effectKey 导致重复发送（高）

- 症状：`runVerify` 吞掉一切错误返回 null，随后 `matches=false` 使结算变成
  `failed`；`settled_failed` 不占用 effectKey，于是同一效果可被再次执行。
  对远程适配器这就是经典 double-send。
- 修复：verify 路径不可用时结算为 `completion_unknown`，保持 effectKey 占用。
- 回归：「treats an unverifiable read-back as unknown, not as failure」。

### H3 — `completion_unknown` 与崩溃遗留的 `started` 是永久死结（高）

- 症状：状态机允许 `reconciling`，但代码库中**没有任何路径**产生该事件；
  能力文档却声称「进入 reconciling 由读回决定真实状态」。effectKey 因此被永久
  占用，重试也被状态机拒绝。
- 修复：新增 `ProposalGate.reconcileAction`，重新执行独立 verify 路径并按真实
  世界状态结算；verify 仍不可用时拒绝猜测。
- 回归：「reconciles an unknown completion from the real state of the world」。

### H4 — 新增 API 路由伪造人工确认（高）

- 症状：四条新路由都用「请求体自身的哈希」充当 `renderedContextSha256` 并代替
  用户签发确认。既有 `/review` 路由的注释明确禁止这一做法。
- 修复：调用方必须回显服务端渲染出的展示哈希，不匹配返回 409；
  `GET /actions` 附带执行阶段所需的哈希。
- 回归：既有 18 项 API 测试全部改为携带真实哈希；Web 端按钮从服务端响应取哈希。

### H5 — 真正写文件的阶段不要求渲染上下文（高）

- 症状：`action.request` 要求确认哈希，而实际产生效果的
  `export.continuity.brief` 不要求。
- 修复：该能力改为 `requireRenderedContextHash: true`。

### H6 — 授权 `maxUses` 只是建议值（高）

- 症状：使用次数来自已写入回执的扫描，而回执在结算后才写入，因此并发执行各自
  读到相同计数，单次授权被用了两次（探针确认）。
- 修复：在提交事务内计数并拒绝超限。

### D1 — 授权用重叠匹配，项目级授权可越权到根（高）

- 症状：`resolveDelegation` 复用了 `scopesOverlap`。该谓词是对称的，且任何路径
  都与 `/` 重叠，因此一个范围为 `/projects/demo` 的授权会通过对 `/` 的请求。
- 根因：把为**冲突检测**设计的谓词直接搬到**授权判定**。两者方向刻意相反：
  限制性约束宁可多适用（重叠），许可性授权必须少适用（包含）。
- 修复：`packages/agency/src/delegation.ts` 新增 `grantScopeContains`，授权改用
  包含语义。
- 回归：`packages/agency/test/agency-engines.test.ts` —
  「requires the grant scope to CONTAIN the request, not merely overlap it」
  逐条断言 `/projects/demo` 授权对 `/`、`/projects`、`/projects/other` 均拒绝，
  对自身与子路径通过，且根授权仍覆盖子树。
- 发现方式：为该行为专门编写的负向测试（不是既有测试偶然捕获）。

### D2 — 同 id 不同内容的声明返回成功回执却未写入（高）

- 症状：记录 id 由调用方提供。`buildAgencyDeclarationPlan` 把「该 id 已存在」
  当作重放，于是用**不同内容**复用同一 id 时返回 `confirmed_executed`，而库中
  仍是旧文本。所有者会以为自己刚声明的规则已经生效。
- 根因：把内容寻址系统的幂等假设套用到调用方寻址的 id 上。
- 修复：`packages/controller/src/agency-declarations.ts` 比较 canonical JSON
  哈希；仅逐字节相同才算重放，不同内容失败关闭（门禁呈现为失败回执）。
- 回归：`packages/controller/test/action-plane.test.ts` —
  「refuses a different record under an id that already exists」断言结果**不是**
  executed、库中原文本不变、事件数不增加。
- 发现方式：收尾自审查中对该分支注释与实际代码的比对（注释声称会检测碰撞，
  代码没有）。

### D3 — 目标不记录它所服务的意图，纠正传播会漏（中）

- 症状：`derivedEdgesForRecord` 为目标生成了「目标→决策」与证据边，但没有
  「目标→意图」。纠正一个意图时，遍历不会到达追求它的目标，修复提案看起来
  「影响已被完全覆盖」，实则不然。
- 修复：补上 `derived_from` 边。
- 回归：`apps/api/test/agency-api.test.ts` —「exposes the impact graph the
  declarations built」断言 `goal->intent` 与 `task->goal` 同时存在。
- 发现方式：端到端 HTTP 测试的断言失败。

### D4 — 结算回执把「门禁成功」与「效果成功」混为一谈（中）

- 症状：失败结算构造的回执 outcome 为 `failed`，而
  `commitActionTransition` 要求成功回执才允许提交，导致**记录失败这件事本身
  提交不了**：动作停在 `started`，真相丢失。
- 根因：回执描述的是门禁做了什么，结算描述的是世界发生了什么；把两者合并会让
  「已验证的失败」无法与「门禁故障」区分。
- 修复：任何已落地的结算都以 executed/confirmed_executed 回执提交，效果结果
  留在 settlement 与 action_state 中。
- 回归：三项测试分别断言谎报成功→`settled_failed`、超时→`completion_unknown`、
  适配器抛出→仍留下 `started`。

### D5 — 导出路径校验发生在尝试记录之后（中）

- 症状：`resolveExportPath` 只在 execute/verify 内调用，非法文件名要等到
  尝试已被持久化后才失败。
- 修复：`effectKey()` 内提前校验，非法目标在请求阶段即被拒绝。
- 回归：「rejects an export path that tries to escape its configured root」。

### D6 — 授权被过度施加，Mind 连模拟都需要授权（中）

- 症状：初版对所有非人类主体的所有能力要求授权，导致既有 Step 10 零消耗模拟
  回路全部变成 FORBIDDEN（18 项既有测试失败）。
- 根因：把「身份≠权限」原则施加到了不需要它的域。模拟空间本身就是沙箱。
- 修复：`DELEGATION_GATED_DOMAINS` 限定为 memory_authority／external_egress／
  agency_authority／local_effect。
- 回归：既有 18 项测试恢复通过；新增授权测试覆盖受限域。

### D7 — 治理状态漂移与决策伪造无法区分（中）

- 症状：执行时按当前权威重新推导，初版把任何不一致都作废；这会把**伪造决策**
  也降级为可重试的 `void_stale`，而既有测试要求伪造硬失败。
- 修复：以 `policyContext.sliceSha256` 区分——切片变了是漂移（作废），切片没变
  却推导不出同一决定是篡改（硬失败）。
- 回归：既有「rejects a forged one」测试 + 新增「voids an in-flight decision
  when a constraint is declared mid-flight」。

## 3. 真实效果与真实数据库证据

### 3.1 真实本机动作（零消耗、零第三方）

`export.continuity.brief` 在 `packages/controller/test/action-plane.test.ts` 与
`apps/api/test/agency-api.test.ts` 中产生真实文件并由独立读回复验：

- 成功路径：文件存在，`observedSha256` 等于对磁盘内容的独立哈希，
  `state=settled_succeeded`、`verified=true`；
- 谎报成功（适配器返回 applied 但不写入）：`settled_failed`，且**不产生**观察
  记录；
- 中断（文件已写入但适配器报告 unknown）：`completion_unknown` 并进入未结算
  队列——即使读回一致也不升格为成功；
- 适配器抛出：仍留下可见 `started` 尝试；
- 崩溃在尝试与结算之间：重开 `authorityIntegrity: verified`，动作以 `started`
  出现在未结算队列（数据库不会因此打不开）。

### 3.2 浏览器验证

以真实 API + 种子数据库在浏览器中打开 Continuity Desk，读取页面文本确认治理层
面板（意图／约束）与计划面板（记录状态 vs 推导状态、effectKey、是否经独立读回
复验）正确渲染，控制台无错误。

### 3.3 真实 live 数据库 v5→v6

先在隔离副本演练，再于真实库有人值守执行：

```text
user_version: 5 -> 6
PRAGMA quick_check: ok
authorityIntegrity: verified
journalTailAnchor: verified
eventCount 8 / mindsAuditCount 14 / groundedReceiptCount 2 / bindings 1（均不变）
agencyEventCount 0 / actionEventCount 0（新表为空）
anchor sha256 bdc0f093… 前后一致
```

迁移前已建立经验证外部基线 `CONTINUUM-BASELINE-20260808-011029-0aa753db`。

## 4. 未测试范围与剩余风险

- 无独立审查：本轮实现与审查为同一执行主体（`independent_review: not_performed`）；
- 本轮**没有**任何付费 Minds 调用；capture／continue-work／introduce 的付费腿
  仍以历史证据为准；
- 行动平面只有一个本机适配器；远程／第三方能力不存在，也未被伪装为存在；
- 常驻 Worker 只有扫描逻辑的单元证据，且**尚无任何调用方或进程入口**；
- 补偿路径（`compensate`）已写入但无调用方，属 `WRITTEN`；`notifyOwner` 义务
  被声明但无实现；
- 未做突然断电、磁盘写缓存失效、文件系统损坏、跨进程并发或部署重挂载测试；
- `CapabilityReliability.userCorrections` 已统计指向 action 的 RepairProposal；外部手工
  纠正而未提交 RepairProposal 的情况仍不可见，因此 0 不代表现实中未发生纠正；
- 影响图只含被显式声明的边（声明证据边、目标→意图、任务→目标、动作→任务/目标），
  修复提案覆盖范围以此为限并在截断时上报；
- `beginActionAttempt` 不校验 `proposalId` 对应真实提案（此时回执尚不存在）；
  伪造的尝试会以未结算动作出现，可由 `reconcileAction` 清除；
- `requireSuccessfulReceipt` 只校验回执存在且成功，不校验其对应同一能力。

## 5. Bazaar Trust Lens v0.1 收尾验证（2026-08-08）

### 5.1 首轮失败与修复

- 首次类型检查发现 `parseSavedCandidateCapabilityReport` 对 `unknown` 的缩窄不成立；
  改为显式结构校验，并补充候选字段、六维完整性与 fingerprint 防篡改检查。
- 首次报告测试为 21/22：断言把已转义的文字 `&lt;img src=...&gt;` 误当真实标签属性。
  证实输出不存在实际 `<img>`／`<script>` 后，将断言收紧到真实标签中的属性，重跑通过。
- 首次 Playwright 渲染因 bundled Chromium 不存在而失败；没有下载新浏览器，改用本机
  已安装 Chrome 后成功。后续视觉审查发现并修复：60/30 工具矛盾只在 JSON、HTML
  unknown 截断会隐藏词典限制、移动端三列表格过密三项透明度/可读性问题。
- 审查还修复了普通 `message/email` 被误判为“对外通信”、响应体读取期间取消未映射、
  `localeCompare` 可能让 fingerprint 随 locale 漂移，以及 list/detail 缺字段不补齐。

### 5.2 包级最终结果

```text
corepack pnpm --filter @continuum/bazaar-trust-lens typecheck  PASS
corepack pnpm --filter @continuum/bazaar-trust-lens test       PASS — 5 files / 25 tests
corepack pnpm --filter @continuum/bazaar-trust-lens build      PASS
```

覆盖：固定主机 GET-only/无认证头、响应边界、body-stream abort、错误降敏、真实字段
规范化、控制字节和 unsafe ID、list/detail 矛盾、只读通信误报、限制性命名不一致、
Skill unknown、稳定 fingerprint、delta、篡改拒绝、HTML 注入/离线性/响应式语义、
CLI search/inspect/diff 与错误码。

### 5.3 真实公开 Bazaar（无 Key）

实际命令均以 `env -u MINDS_BUILDER_API_KEY -u BUILDER_API_KEY` 执行；只产生公开 GET，
没有 Equip、Minds 消息或 Cognition：

| candidate | public result | report result |
|---|---|---|
| Gmail Suite v3 `dcbc93b2-...` | list 60 tools / detail 30 | BROAD；R/W/D/COMM high，AUTH medium，FIN none_observed；矛盾可见 |
| Gmail Suite READ ONLY `e98f94b9-...` | list/detail 11/11 | READ high、AUTH medium；W/D/COMM/FIN none_observed；external_side_effect not_detected |
| Google_Auth_Manager `d480453e-...` | Skill detail 无 tool surface | 六维 unknown，INDETERMINATE |

两次独立 Gmail GET 观察的 surface fingerprint 相同
`sha256:fcd51696327b78537caafbeeee7e746cad29c9eef2f1095208478e77203a2c1b`；
CLI delta 返回 unchanged、0 tool changes。它只证明当时两份公开观察相同。

### 5.4 真实 HTML 与根级回归

- 本机 Chrome：1440×1000 与 390×844；两者 `scrollWidth == clientWidth`；6 个能力卡、
  9 行透明度完整；移动端 table computed display 为 block；脚本 0、图片 0；网络记录只
  含本地 `file://...gmail-suite-v3.html`。
- `corepack pnpm check`：PASS；结构 234、边界 6 不变量、全部包 typecheck/test/build、
  文档投影检查与真实文件型 SQLite operational smoke 全通过；合计 491 项测试；smoke
  `spentCognition=0`、`networkCalls=0`。

未执行：Equip、付费 Minds、OAuth scope、运行时行为、生产部署、自动采样/告警、
不同模型或独立人员审查。`independent_review: not_performed`。

## 6. Personal Trust Lens 真实产品接线（2026-08-08）

### 6.1 第一轮实现与真实运行发现

- 新增选择性个人上下文、双哈希 prepare/execute、专用 `explanation` task、固定结构化
  输出、SQLite v8 原子记录与 API/Web 入口后，定向合同、Adapter、Storage、Controller
  和 HTTP 测试通过。
- live 主库有人值守纯追加迁移 v7→v8；active `MindsPrincipalBinding` 追加 v2，只增加
  `explanation` 允许范围。迁移后仍为 8 条权威记忆事件、1 Workspace，完整性与仓库外
  v2 Anchor 均 verified，`journalAnchorCoverage=all_authority_journals`。
- 真实本地 API/Web 在无 Key 模式运行：搜索 `github` 返回 2 个公开候选；选择
  Animoca Minds Auth `10ee782c-bb2e-f111-ad1d-0ea9a5017e89`，list 声明 135 个工具、
  detail 返回 9 个并包含 `ConnectUser`、`ExecuteAction`。首版报告误称未观察到 write／
  external side effect，说明旧 491 项绿色测试没有覆盖通用 action broker。
- 修复后重新读取同一真实候选：总体 `BROAD_OBSERVED_CAPABILITY_SURFACE`；read high、
  write medium、authority high；通用执行器未公开的 delete/communicate/financial 下游
  改为 unknown；135/9 scope mismatch、sensitive action 与 external side effect 均可见。
  同时增加“读取型 POST 且无变更信号”回归，避免把 RPC search 机械扩大为 write。

### 6.2 选择性上下文与浏览器流程

- 在真实 live 数据中选择一条 active + human-approved 记忆
  `mem_8c2fab56-cbf7-42df-8c3d-4f121288d95e`，页面展示其精确文本、候选公开报告、问题、
  发送字段、payload SHA-256 与 presentation SHA-256。
- prepare 只做本地计算；没有写入 `trust_lens_explanations`，没有 Minds 消息，没有
  Cognition。因为服务进程没有 `MINDS_BUILDER_API_KEY`，最终按钮保持 disabled，状态
  明确显示“Ask Mind 未配置服务端凭据”。
- UI 在真实 Chrome 中完成搜索、候选选择、六维报告、证据／未知、记忆选择、prepare
  与 manifest 展开检查；未观察到明显横向溢出或内容遮挡。该证据是本机交互审查，
  不是不同模型或独立 UX 审查。

### 6.3 审查中追加修复

- 通用 `appendMindsAuditRecord` 原先仍可单独写入 `COMPLETED explanation`，绕过解释
  与审计原子配对，下一次开库会触发完整性失败。现在存储层直接拒绝，只有
  `commitPersonalTrustLensExplanation` 可提交完成态；回归确认失败写入计数仍为 0。
- API preflight 原先对 STARTED-only 调用只有“永久阻止”而没有 HTTP 运行面的恢复
  配置。现在默认仍禁止盲重试，但操作者审查审计及 Minds 历史后，可用
  `CONTINUUM_ACKNOWLEDGE_DANGLING` 精确确认旧 interaction 再重启；确认不删除、补写
  或预先放行其他调用。
- 默认问题由“这个候选是否适合”改为要求同时说明价值、条件、未知以及支持／反对装备
  的证据，并明确不得默认赞成或反对，避免模型被界面单向引导。
- 最新真实 Chrome 复走中，第一次候选 detail 读取遭遇 connection-level `TypeError`；
  旧页面只弹 toast、报告区永久停留在“正在读取”。现在固定主机的无副作用 GET 只对
  network_error 单次重试，且最终失败会替换成明确的“本次公开读取未完成”重试卡。
  重启最新版后同一真实搜索→检查→选记忆→prepare 成功完成。

### 6.4 当前全仓库结果

实际命令：

```text
pnpm --filter @continuum/bazaar-trust-lens typecheck/test/build  PASS — 28 tests
pnpm --filter @continuum/storage-sqlite typecheck/test/build    PASS — 58 tests
pnpm --filter @continuum/api typecheck/test/build               PASS — 26 tests
pnpm check                                                       PASS
```

首次全量 `pnpm check` 合计 503 项；加入真实网络失败回归后，最终门禁实测为 504 项：
root 21、memory-kernel 23、contracts 57、memory-domain 14、storage-sqlite 58、
minds-adapter 63、bazaar-trust-lens 28、agency 26、controller 164、
reconciliation 10、worker 14、api 26。全部类型检查／构建通过；Capability docs current；
真实文件型 operational smoke 完成 API 启动、声明、计划、真实本机文件效果、独立读回、
停止、Anchor 复验、重启恢复、Worker pass 与双连接，`networkCalls=0`、
`spentCognition=0`。

### 6.5 仍未执行

- 本轮授权的一次真实 Minds explanation 尚未执行：Builder Console 中现有 active Key
  的秘密值不可恢复，服务端环境也未配置 Key。需要所有者安全配置现有 Key，或明确授权
  新建专用 `continuum-runtime` Key；不得用离线 provider 测试冒充。
- 未 Equip、未自动 Equip、未读取真实 OAuth grant、未执行候选运行时行为、未生产部署、
  未签名／公证桌面应用、未执行独立审查。

`independent_review: not_performed`

## 7. Colophon Seal 安全/证据规范候选（2026-08-10）

### 7.1 范围与固定状态

本轮完整读取项目所有者的两份裁决后，把 Colophon 面向外部的信任核心
冻结为：

```text
Colophon Seal — Countersigned, Transparency-Anchored,
Claim-Scoped Lineage Attestation
```

本轮不实现密码学运行时，因为用户裁决把具名独立密码学审查设为实现前门禁。
固定状态为：

```text
architecture_candidate = true
model_adversarial_review = performed
independent_crypto_review = not_performed
production_security_approval = false
implementation_status = specification_only
```

规范对象为 `docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md` v0.1.0，
SHA-256 为
`d40525a359791d1607ec63d8c6c61c28dfde9c0adf4c01d392da3be49cf2f010`。
`docs/COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md` 绑定该精确 Digest，并冻结具名
审查者信息、独立性、必审范围、10 个必答问题、Finding 字段和允许结论。

### 7.2 变更前恢复点

- backup id：`CONTINUUM-COLOPHON-SEAL-SPEC-BASELINE-20260810-122807-9f593498`；
- 精确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260810-122807__CONTINUUM-COLOPHON-SEAL-SPEC-20260810__9f593498`；
- 2100 个项目文件、9,639,538 字节，另有 20,480 字节匹配 Anchor；
- 内容校验无差异，2100/2100 文件 SHA-256 和权限清单已生成；
- 备份 DB + Anchor 成对只读重开为 verified，8 events、1 Workspace、0 issues；
- 不包含 Keychain 条目、Key 值、Broker 日志或 Socket。

### 7.3 对抗性设计审查结论

本次模型自审查不构成独立密码学审查，但在用户的方案 B 上增加了四个承重性
风险/解法，已进入规范与外部审查问题：

1. **多签发者映射**：SCITT Signed Statement 是单 Issuer 对象；多个 Steward
   必须分别对同一 Claim Digest 生成可验证 Evidence，不得把未定义的“多签包”
   直接称为 SCITT Statement。
2. **WebAuthn 不是 SCITT 签名格式**：WebAuthn Assertion 的 RP ID、Origin、
   challenge、UP/UV 与 authenticator data 必须作为独立证据验证，不能直接当作
   COSE_Sign1。
3. **双层分叉问题**：`anchor_slot_id` 把同一作品/序号的矛盾 Checkpoint
   压到可比较槽位，但恶意运营方仍可在创世时向不同参与方展示不同
   `work_subject`。因此创世 Subject Commitment 也必须由相关 Steward 共同绑定并
   外部登记。
4. **Credential Registry 是信任根**：WebAuthn 签名只证明某凭据控制；账号身份、
   法律身份、角色资格、恢复和轮换必须由独立可审计的 Registry/Authority 语义
   提供，不得从“签名有效”自动升格。

另外，规范将历史密码学有效性与当前状态分离，验证结果必须使用
`PASS / FAIL / PARTIAL / STALE / NOT_PROVEN` 的逐属性结果；纯数据 Bundle
和 Presentation HTML 都不能携带自我授信的根或唯一判定逻辑。

### 7.4 首轮失败、根因与修复

新增规范门首次定向运行为 6 项中 4 通过、2 失败。两个失败均来自新测试使用
`.` 跨越 Markdown 换行，而不是规范缺少边界。将其修正为分立语义断言后，第二次
运行又发现 Markdown 反引号在 TypeScript template literal 中被过度转义。最终改用精确
字节 `includes` 并直接计算规范 SHA-256。

修复后：

```text
node --test tests/colophon-seal-spec.test.ts
PASS — 7 tests, 0 failed, 0 skipped
```

没有删除失败断言；规范的精确字节在修复测试时保持不变。

### 7.5 结构、安全、全仓与 live 数据证据

```text
node scripts/verify-project-structure.ts                 PASS — 279 formal / 43 critical paths
node scripts/verify-repository-boundary.ts               PASS — 6 repository-severance invariants
git diff --check                                         PASS
corepack pnpm audit --prod --audit-level=low --json     PASS — 0 advisories at all severities
corepack pnpm check                                      PASS — root 34 + packages 532 = 566 tests
corepack pnpm status:generate                            PASS — docs/STATUS.md regenerated from 566 tests
```

所有 Workspace 类型检查、构建、套件和操作烟测通过。操作烟测含隔离文件型 SQLite、
外部临时 Anchor、真实本地 API socket、文件效果独立读回、停机、重启、Worker 和双连接；
`networkCalls=0`、`spentCognition=0`。

live 数据对只读复验：

```text
database SHA-256 before/after  060065d0338621353e0cbed8b9001845445a40d4525452c5cc2ae2de0f0d3046
anchor SHA-256 before/after    811b7f5f045b6c8c844a9b77eefc01e3c188a46da6050fae8a4f0dbea0bf74b9
journalTailAnchor             verified
journalAnchorCoverage         all_authority_journals
authorityIntegrity            verified
events / workspaces / issues  8 / 1 / 0
```

源 SQLite 在验证前后完全同哈希；工具只对一致性临时副本做重建，然后删除临时副本。

### 7.6 未验证范围与残余风险

- 未执行具名独立密码学审查；
- 未实现或测试 WebAuthn 共同签名、SCITT/COSE Receipt、外部 Transparency
  Service/Witness、Status Service、Seal Bundle 或 Trusted Verifier；
- 未做跨语言规范编码互操作、密码测试向量、攻击演练、实现级安全审查或部署；
- 既有 Secret Broker 的 `SecKeychain*`/`SecACL*` 依赖继续产生 macOS deprecation
  warning；当前构建通过，但它是未来宿主兼容风险，与本轮 Seal 规范无关；
- 没有访问真实 Minds、没有读取或输出 Key、没有 Cognition 消耗、没有付款、
  没有发送/发布/部署/外部写入。

`independent_review: not_performed`

## 8. Continuum Colophon 本地 MVP（2026-08-09—10）

> task_id: `CONTINUUM-COLOPHON-MVP-20260809`
> product_line: `Continuum Colophon — Verifiable Lineage for Persistent Minds`
> scope: contracts → Airlock → Schema v10 → Gate/Controller → loopback API → Creator Web → live migration/restart
> explicit exclusions: Cognition 充值、真实 Minds、Cognition 消耗、Circle/Equip、付款、自动发送、外部发布、部署和独立审查

### 8.1 变更前恢复点

- backup id：`CONTINUUM-COLOPHON-MVP-BASELINE-20260809-234236-3f7bfd8e`；
- 精确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260809-234236__CONTINUUM-COLOPHON-MVP-20260809__3f7bfd8e`；
- 2003 个项目文件、8,847,469 字节，另含 20,480 字节匹配 v2 Anchor；
- 项目内容指纹 `3f7bfd8ee1668e3caa396fdc797470889d76e3dae4edec97187522561790cb45`；
- 源/副本逐文件 SHA-256 与权限一致；源与副本 DB/Anchor 哈希一致，四项
  `quick_check=ok`；备份 DB + Anchor 成对只读重开为 verified、8 events、1
  Workspace、0 issues。

### 8.2 实现与第一轮定向结果

- contracts：Project、Artifact、Context Atom、Capsule、Disclosure Receipt、Observed
  Contribution、Derivation、Dispute、Recall Reconciliation、Event/Projection 与 literal
  claim boundary；
- `packages/colophon`：哈希、Policy-constrained Context Minimization、单调收窄、
  Receipt integrity、谱系 seal/reduce/replay 与四分类 recall；
- Schema v10：`colophon_lineage_events` 只追加权威、Workspace-scoped 可重建
  `colophon_projects`、v2 Anchor head、Gate Receipt 双向配对与 v9→v10 纯追加迁移；
- Controller/Gate：9 个 human-only、high-risk、`CONFIRM_REQUIRED` 能力；
- API/Web：0 写入 Capsule preview、有界易失 prepare、精确确认 execute、Creator
  editorial surface 和完整本地操作流。

定向最终结果：contracts 63/63、Colophon 7/7、storage 70/70、controller 168/168、
API 29/29，根 Web/结构测试包含 6 项 Colophon/可访问性断言；全部 typecheck/build
通过。

### 8.3 本轮发现并修复的缺陷

1. **跨 Workspace 的 prepared request 可被错误路由尝试执行。** 初版 execute 只按
   requestId 查缓存，没有显式比对 URL Workspace。修复为 `prepared.plan.workspaceId`
   必须等于路由 Workspace；回归断言错误 Workspace 得 410，而正确 Workspace 的
   同一计划仍可执行一次。
2. **子 Capsule 的隐私证明发生得太晚。** 初版单调收窄只在 Reducer/SQLite append
   时检查；操作者可能先复制 preview，之后才发现不合规。修复为 Controller 在形成
   可复制 Payload 前执行同一证明，Reducer 保留第二道 replay 防线；回归断言新增
   私有 creator context 在 preview 阶段失败且权威写入 0。
3. **根级 runner 最初没有运行新 Colophon 包。** 包级测试虽绿，但第一轮根门不能
   作为完整证据。修复 `scripts/check.ts` 的 dependency order，并把合同、包、
   Controller、API/Web、ADR/追溯文件加入结构关键路径；之后的根门实际运行 Colophon。
4. **Web 隐藏态和 Receipt literal 有三处呈现缺陷。** `.colophon-empty[hidden]` 缺少
   明确隐藏规则、dialog 的 CSS 变量作用域让确认按钮颜色错误、页面展示使用 camelCase
   而非冻结字段名。已修为显式 hidden、dialog 内朱红确认按钮和
   `retention_status`/`propagation_status` 原字段名，并用真实浏览器复验。
5. **代码/文档漂移。** README、架构、存储、Demo、Claims、Limitations 与 File
   Registry 仍停在 Schema v9/旧产品面；本轮统一到 Colophon MVP + Schema v10，并把
   未验证的真实 Minds、Provider retention、法律作者、部署和独立审查明确降级。
   最终状态生成首轮还因报告复述了 ADR-004 已切断名称而被边界门正确拒绝；改为中性
   `Cognition 充值` 表述后，完整边界门与 559 项状态生成重新通过。

### 8.4 隔离浏览器真实路径

使用隔离本地 API 与临时 SQLite/Anchor（不是静态 Mock）完成：

```text
create project
  -> Capsule preview（0 writes / prepared_not_disclosed）
  -> manual disclosure attestation
  -> contribution + derived（operator_attested）
  -> creator approval
  -> boundary_changed + future_handoffs_paused + review_required
  -> review_resolved
  -> external publication observation（Continuum external effect=false）
  -> zero-context recall reconciliation（authoritative=false / witness=false）
  -> dispute（旧事件保留）
```

最终临时 fixture 为 12 条谱系事件、9 条 Gate Receipt；取消创建的独立 fresh fixture
保持 0 project/0 receipt/0 event。Chrome 控制台 0 warning/error；390×844 视口
`body.scrollWidth === document.scrollWidth === 390`，布局变为单列；没有执行剪贴板
写入测试，以免改变用户真实剪贴板。测试进程结束后临时项目没有进入 live 数据库。

### 8.5 live v9→v10 与重启证据

迁移前无进程占用主库/Anchor；一致性只读 verify 为
`authorityIntegrity=verified`、`journalAnchorCoverage=all_authority_journals`、
8 events、1 Workspace、0 issues。经当前 Store 正常 open 执行纯追加迁移：

```text
user_version                 9 -> 10
quick_check                  ok -> ok
foreign_key_check            0 issues
tables                       30 -> 32
added                        colophon_lineage_events, colophon_projects
memory_events                8 -> 8
minds_audit_events           14 -> 14
gate_receipts                4 -> 4
colophon_lineage_events      absent -> 0
colophon_projects            absent -> 0
database SHA-256             3f2f577b... -> c1313863...
anchor SHA-256               811b7f5f... -> unchanged
```

对备份 v9 与 live v10 的 30 张既有表逐行稳定摘要比较：只有可重建 FTS5 的
`memory_search_data`/`memory_search_idx` 内部页因 projection replay 改变；其余 28 张
既有表完全一致，没有表被移除。迁移后 read-only Anchor verify 再次 verified。

随后在显式移除 `MINDS_BUILDER_API_KEY`/`BUILDER_API_KEY` 的环境中，用 live DB/Anchor
完成 API 真实启动→status→Colophon list→Web 首屏→SIGINT 优雅停止：

- Store `READ_WRITE`，authority/Anchor 均 verified，issueCount 0；
- Colophon projects 为空，claim 为 Observed Contribution Lineage，法律认证 false，
  `liveMindsCalls=none`；
- Minds explanation 明确 `not_configured`；
- 停机后 8787 端口、DB/Anchor 文件句柄均释放，Anchor 再次 verified。

正常 API open 会重建可派生 FTS5 projection，因此停机后的最终数据库文件 SHA-256
为 `060065d0338621353e0cbed8b9001845445a40d4525452c5cc2ae2de0f0d3046`；
这不是权威事件变化。最终 Anchor SHA-256 仍为
`811b7f5f045b6c8c844a9b77eefc01e3c188a46da6050fae8a4f0dbea0bf74b9`，
只读复验仍为 verified、8 events、0 issues。

### 8.6 代码整洁、安全与最终门禁

```text
git diff --check                                      PASS
Colophon TODO/FIXME/planned/stale Schema scan         PASS — 0 matches
corepack pnpm audit --prod --audit-level=low --json  PASS — 1 production dependency / 0 advisories
corepack pnpm check                                   PASS — 275 formal paths / 38 critical paths / 559 tests
```

分布：root 27；memory-kernel 23；contracts 63；Colophon 7；memory-domain 14；
storage-sqlite 70；minds-adapter 63；bazaar-trust-lens 28；agency 26；controller 168；
reconciliation 10；Secret Broker 17；worker 14；API 29。Capability docs 为 25 项；
文件型 operational smoke 继续证明 `networkCalls=0`、`spentCognition=0`。

依赖审计只说明当前 registry 已知 advisory 为 0，不证明未知漏洞不存在。既有 Swift
`SecKeychain*`/`SecACL*` deprecation warning 仍存在且已登记。未执行：真实 Minds、
Cognition、自动交接、Circle/Equip、付款、外部发布、生产部署、压力/灾难恢复、
不同人员安全审查。

`independent_review: not_performed`

## 9. Agent-opaque Keychain API Channel（2026-08-09）

### 9.1 定向门与安全自检

```text
corepack pnpm --filter @continuum/secret-broker typecheck  PASS
corepack pnpm --filter @continuum/secret-broker test       PASS — 2 files / 12 tests
corepack pnpm --filter @continuum/secret-broker build      PASS
node scripts/build-secret-broker.ts                        PASS — 2 signed binaries / 2 offline self-tests
node scripts/verify-secret-broker.ts                       PASS — problems=[] / keyValuesReadByVerifier=0
```

覆盖：两项通用 MCP inventory、响应值与字段名降敏、Broker 协议绑定、
Key 暴露声明 fail-closed、未知工具、未知 provider、夹带任意 URL、启动等待、
编译期 Host/Auth/Effect、先预检后读 Key、Keychain ACL 精确替换。

### 9.2 首轮失败、诊断和修复

- 第一次 `SIGTERM` 恢复测试失败：LaunchAgent 使用
  `KeepAlive.SuccessfulExit=false`，Broker 正常 exit 0 后按配置不重启。改为
  `KeepAlive=true`，并让验证器先使用客户端有界预连接重试等待 Socket；
  最终 PID 86611→86748、`runs` 1→2，恢复后验证通过。
- 对抗性降敏审查发现“上游把 Key 放入 JSON 字段名”边缘；已在原生
  和 TS 两层降敏字段名。首次修复过度改名了普通 `authorization` 字段，
  11 项回归中 1 项失败；改为“保留普通敏感字段名、隐藏其值；字段名本身
  是精确 Key/JWT 时才改名”后 11/11 通过。
- 实际日志显示并发审计曾因“JSON 与换行分两次 write”而粘行；改为完整
  JSONL 单次 write，新增第 12 项源不变量。验证器记录探针前日志偏移，
  并发执行三个请求后只解析新增字节，每行 JSON 均有效。旧日志作为审计
  证据未被删除或改写。
- Broker 签名内容变化后按规则停服、安装、由所有者在 macOS 原生弹窗
  重绑 ACL；两个 read ACL 均只有 Broker（validation=OK），Key 值读取数为 0。
- 最终 live 证明脚本首次重跑因一个未定义的本地校验变量在进入 Broker 前退出；
  删除该多余行后复测通过。失败轮没有 Keychain 读取或网络调用。

### 9.3 真实宿主、API 与根级结果

- Codex 内置 CLI 与 Claude Code 的 user-scoped `continuum_keychain_api` 均显示
  connected；Claude 权限只 allow 新服务的两个精确工具名，旧 6 条规则已移除；
  安装 client 只有 `channel.js` 和 `mcp-server.js`。
- 最终连续两次 `keychain_api_status` 在 44 ms 内通过，没有残留 SecurityAgent；
  每次 `keychainAccessed=true`、`keyExposed=false`。
- 最终签名版本以真实绑定 Mind 执行 `minds.get`：HTTP 200、read-only、
  响应 63 字节、SHA-256
  `331ffe028a4ca0765962c6089ca3b9c97663d8370df6164aef1471bee2c5530f`。
  测试输出没有包含 Key、Mind ID 或响应正文。
- `corepack pnpm check`：PASS；257 个正式路径，root 21 + packages 495 =
  **516 项测试**。全部 typecheck/build 通过；operational smoke
  `networkCalls=0`、`spentCognition=0`。

未测：第二个真实 provider、付费/写入/发送 API、macOS 下一个大版本、不同模型或
独立人员审查。`independent_review: not_performed`。

## 10. Secret Broker Shell CLI 安装修复（2026-08-09）

### 10.1 根因与修复

- 主因 `D`：`~/.local/bin/continuum-minds` 仍调用已不存在的安装路径
  `~/Library/Application Support/ContinuumSecretBroker/client/cli.js`。
- `C` 成立：多 provider 精简时旧 CLI 源码被有意移除，安装器也明确清理
  `cli.js`。`A` 不成立（没有重命名或移动），`B` 也不是独立 build 故障；构建忠实反映
  当时只剩两个客户端源码的事实。
- `E` 成立：安装器此前不管理两个 Shell wrapper，因此源/安装面变化后宿主入口仍漂移。
- 修复增加一个复用 `channel.ts` 的源码型只读 CLI，build 生成 `dist/src/cli.js`；
  安装器原子安装三个客户端并更新两个受限 wrapper。没有手工伪造构建物，也没有
  恢复 `with-minds-keychain <任意进程>`。

变更前恢复点：
`CONTINUUM-SECRET-BROKER-CLI-BASELINE-20260809-141113-c9f63f9c`，51 个文件、
1,131,849 字节、逐文件 SHA-256 与权限一致；不含 Keychain 条目或 Key 值。

### 10.2 本机与离线回归

```text
@continuum/secret-broker typecheck                         PASS — exit 0
@continuum/secret-broker test                              PASS — 2 files / 15 tests
@continuum/secret-broker build                             PASS — exit 0
corepack pnpm secret-broker:build                          PASS — 2 signed binaries / 2 offline self-tests
node scripts/install-secret-broker.ts                      PASS — 3 clients + 2 safe wrappers
node scripts/verify-secret-broker.ts                       PASS — problems=[] / keyValuesReadByVerifier=0
官方 minds --version / --help                              PASS — 0.1.3 / exit 0
corepack pnpm check                                        PASS — 258 formal paths / 519 tests
```

重新构建的两个原生二进制与安装前版本保持相同哈希和 designated requirement，因而
本轮未运行 ACL manager、未改写 Keychain 条目或 trusted application。最终 verifier
确认 Broker health、Codex/Claude MCP、Shell `status`、任意进程拒绝、文件权限、签名、
Socket/ACL、日志与 `ps` 环境泄露门均通过。

### 10.3 真实只读 Minds 结果

- `minds status`：exit 0，Broker 可达，`keyExposed=false`。
- `minds mind show --mind <已登记 live Mind>`：exit 0、HTTP 200，返回标识和名称；
  标识与本机非秘密 identity 记录一致。
- `minds list`：exit 2、HTTP 400；请求路径与本机官方 client-lib 0.1.3 相同。
- `mind show` 的 live 响应没有 email、walletAddress 或 chain；没有用本地记录补值。

因此本机 `MODULE_NOT_FOUND` 与 Secret Broker 安装已修复，但用户要求的全部 live
字段/全零退出码被当前 Minds 上游行为阻塞。全程只有 GET/health；没有 send、
continuation、introduce、equip/unequip、状态写入或 Cognition 消耗调用。Keychain
只在 Broker 内为授权 GET 读取，条目/值/ACL 均未被修改。

`independent_review: not_performed`。

## 11. 先前完成度审计检查点（2026-08-09）

> historical_checkpoint: 本节保留 2026-08-09 的 529 项阶段证据；当前 Colophon
> 完成态与 559 项门禁以 §8 为准，不得用本节旧计数覆盖后续证据。

> task_id: `CONTINUUM-COMPLETION-AUDIT-20260809`
> scope: 完成既有本地构建、修复审计发现、全量回归、隔离浏览器流程与 live v9 迁移
> explicit exclusions: 充值、付费 Minds、Keychain Key、宿主 ACL 复验、部署、发布和外部写入

### 11.1 变更前恢复点

- backup id：`CONTINUUM-COMPLETION-AUDIT-BASELINE-20260809-200844-1b436750`；
- 精确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260809-200844__CONTINUUM-COMPLETION-AUDIT-20260809__1b436750`；
- 1950 个项目文件、8,476,115 字节，另含匹配的 20,480 字节 v2 Anchor；
- 源／副本逐文件 SHA-256 与权限一致，3 个 SQLite `quick_check=ok`；备份 DB + Anchor
  成对只读重开为 verified，8 events、1 Workspace、0 issues。

### 11.2 首轮门禁与缺陷诊断

首轮 `corepack pnpm check` 在修改前为 258 个正式路径、519 项测试并全绿。进一步按
真实路径审查后发现，绿色门禁仍遗漏以下问题：

1. `agency_records` 使用跨 Workspace 全局主键，且 getter 未强制 Workspace；
2. agency／action／impact 事件只要求“某个成功回执”，没有绑定实际授权 capability；
3. `beginActionAttempt` 可被测试直接用伪造 proposalId 驱动，未要求预算预留、原动作
   授权与 capability/proposal 绑定；
4. Secret Broker 的 TS client 与 MCP stdio 在 JSON parse 前没有原始请求上限；
5. 根桌面启动器测试使用固定端口，可能与无关本机进程冲突；
6. 根 TypeScript 配置未强制 unused 检查，实际发现 7 个未使用 import／变量；
7. Continuity Desk 两个 standalone select 没有可访问名称。

### 11.3 修复与回归

- Schema v9 只重建可派生 `agency_records`，主键改为
  `(workspace_id, record_id)`；所有 getter/caller 强制 Workspace；增加同 ID 跨
  Workspace 隔离与 v6／v7／v8→v9 权威事件不变测试。
- agency repair/declare、action request/execute/reconcile/compensate 与 impact edge
  均由 event kind 推导唯一 authorizing capability，并要求同 Workspace、同 proposal、
  成功 outcome 的回执；不相关能力回执回归会失败关闭。
- pre-effect marker 只能由 `beginActionAttempt` 写入；reservation 必须与 marker 的
  proposal/capability 一致，且目标 action 必须已有成功 `action.request` 授权。
- Broker client 在连接 Socket 前拒绝超过 32 KiB 的请求；MCP stdio 使用有界字节流
  decoder，在累计超过 32 KiB 时立即丢弃至下一换行、在 `JSON.parse` 前失败关闭，
  并验证后续合法请求仍可继续处理。
- 根 `tsconfig.base.json` 启用 `noUnusedLocals`／`noUnusedParameters` 并清理 7 处死符号；
  全 12 个 workspace typecheck 通过。
- 桌面测试改为 test-owned ephemeral TCP guard；Web 两个 select 增加稳定 accessible
  name，并新增 2 项根级文档地标／可访问名称回归。

定向结果：storage 64、controller 164、Secret Broker 17、API 26、桌面启动器 6、
Web accessibility 2，全部通过。

### 11.4 隔离浏览器与真实本机动作

使用全新临时 DB + 外部临时 Anchor、显式移除 Minds Key／Mind ID 的真实 API 进程，
在本地浏览器完成：页面加载 → 本机候选记忆 → 人工批准 → Active 权威记忆 →
动作请求 → `export.continuity.brief` 文件效果 → 独立读回 → 补偿撤销 → 独立读回 →
确定性注意力扫描。最终为 5 条 memory events、7 条 gate receipts，控制台 0 warning/
error；390×844 视口 `scrollWidth === clientWidth === 390`，所有表单控件均有可访问名称。
临时效果文件由本轮补偿路径删除，临时 DB + Anchor 随后只读复验为 verified、0 issues。

### 11.5 live v8→v9 迁移证据

迁移前先执行一致性只读 snapshot verify，结果 `authorityIntegrity=verified`、
`journalAnchorCoverage=all_authority_journals`、8 events、1 Workspace、0 issues。
随后用正常 Store open 执行 v9 迁移并关闭：

```text
user_version                           8 -> 9
quick_check                            ok -> ok
16 protected journal/evidence digest  acd4608c52c889bcbb732f0b795125d9b524ca36ffed3402785313bf3e7de18f -> unchanged
agency_records primary key             record_id -> (workspace_id, record_id)
anchor checkpoint sequence             3 -> 3
anchor heads digest                    sha256:4dbcd167...c8b55 -> unchanged
anchor file SHA-256                    811b7f5f...bf74b9 -> unchanged
post-migration DB SHA-256              3f2f577b6b56d36e123fdcabc1f0351fc59a93358ec47c6c440191fda5c4fb8c
```

16 张受保护表的行数逐表保持：memory 8、Minds audit 14、validated extraction 1、
grounded receipt 2、gate receipt 4、simulation 2、attention 1、binding 2、instance 1，
其余列出的 Trust Lens／budget／delegation／agency／action／observation／impact 为 0。
迁移后 `journal-anchor:verify` 再次 verified；没有网络、Key 读取或 Cognition 消耗。

### 11.6 最终门禁与安全结果

```text
git diff --check                                      PASS
corepack pnpm audit --prod --audit-level=low --json  PASS — 0 advisories
corepack pnpm check                                   PASS — 259 formal paths / 529 tests
corepack pnpm status:generate                         PASS — docs/STATUS.md regenerated
```

最终分布：root 23；memory-kernel 23；contracts 57；memory-domain 14；
storage-sqlite 64；minds-adapter 63；bazaar-trust-lens 28；agency 26；controller 164；
reconciliation 10；Secret Broker 17；worker 14；API 26。全部 typecheck/build 通过；
Capability docs current；文件型 operational smoke 完成 API、真实本机文件效果、独立
读回、Anchor、重启、Worker 与双连接，`networkCalls=0`、`spentCognition=0`。

已知 warning：Swift 使用的 `SecKeychain*`／`SecACL*` API 已被 Apple 标记 deprecated，
不影响当前构建，但属于未来宿主迁移风险。未执行：真实 Minds、充值／付费、宿主级
Secret Broker verifier、Keychain ACL、部署、发布、灾难恢复、高并发／大数据性能、
不同人员安全审查。

`independent_review: not_performed`

## 12. Colophon Seal 实验实现、审查与落地闭环（2026-08-10）

> task_id: `CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810`
> local_implementation_status: `OPERABLE`
> production_profile_status: `NOT_APPROVED`
> independent_review: `not_performed`

### 12.1 变更前恢复点

- backup id：`CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-BASELINE-20260810-130858-9cb6cac5`；
- 精确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260810-130858__CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810__9cb6cac5`；
- 项目副本 2,139 个文件、9,922,703 字节，另含 20,480 字节外部 Anchor；
- 项目内容指纹 `9cb6cac558c6062ac354f2313555f886aa24da92cb2fd8ffcb8771aad978d852`；
- live v10 DB SHA-256 `060065d0338621353e0cbed8b9001845445a40d4525452c5cc2ae2de0f0d3046`；
- Anchor SHA-256 `811b7f5f045b6c8c844a9b77eefc01e3c188a46da6050fae8a4f0dbea0bf74b9`；
- 源／副本逐文件哈希和权限一致，rsync dry-run 为空，3 个 SQLite `quick_check=ok`；
  备份对只读重开为 8 events、1 Workspace、0 issues。

### 12.2 真实实现范围

- `packages/colophon-seal` 实现实验 canonical JSON、域分离/长度框架、salted
  commitment、Ed25519 软件凭据、角色/主体/时间/撤销/妥协、双主体 A2、RFC 9162
  风格 Merkle、Checkpoint/Receipt/Status、A0—A4、Bundle 和逐属性 Verifier；
- `apps/colophon-verifier` 是分进程、无网络、无私钥、Bundle/Trust Store 分文件的 CLI，
  对原始文件执行 O_NOFOLLOW、inode/size/mtime/ctime 与有界读取；它共享同一核心，
  因此不是独立实现或独立审查；
- Schema v11、Controller、Gate、API 与 Web Laboratory 已接成真实本地运行路径：
  verify/prepare 0 authority writes，只有非 `FAIL` 报告能进入 human-only 精确二次确认，
  Project Slice CAS 通过后才原子保存完整纯数据 Bundle、Report、Gate Receipt 和 Anchor；
- SQLite 不保存 Trust Store 公钥或私钥；普通 API 响应只返回摘要。要做密码学重验必须
  重新提供摘要一致的外部 Trust Store。

### 12.3 TEST-1 定向结果

```text
@continuum/colophon-seal typecheck/test              PASS — 32/32
@continuum/colophon-verifier typecheck/build/test   PASS — 4/4
@continuum/storage-sqlite typecheck/test             PASS — 71/71
@continuum/controller typecheck/test                 PASS — 168/168
@continuum/api typecheck/test/build                  PASS — 30/30
root policy/accessibility tests                      PASS — 36/36
implementation source-manifest test                 PASS — 1/1
verify:structure                                     PASS — 312 paths / 49 critical paths
docs:capabilities:check                              PASS — 26 capabilities
pnpm audit --audit-level=low                         PASS — 0 known vulnerabilities
git diff --check                                     PASS
```

浏览器在真实临时 API/SQLite 上完成 Seal 文件装载、只读 verify、逐属性结果、prepare、
精确确认和列表刷新；桌面 1440×1000 与移动 390×844 无水平溢出，控制台 0 error/warning，
所有相关控件有可访问名称。临时环境没有 Minds Key，`networkCalls=0`、
`spentCognition=0`。

### 12.4 首轮自审发现与修复

主要安全修复包括：去除 locale-dependent 摘要排序；safe-integer/BOM/Unicode/精确字节
失败关闭；跨 Workspace/Project/Work Subject 拒绝；Bundle 生成时间、Checkpoint proof
size/时间、Evidence ID、canonical SPKI、Key 生命周期重算；撤销/妥协不能靠无可信时间戳
的历史 `signed_at` 规避；A2 至少两个不同 principal；Leakage Report 从实际 Bundle
结构重算；错误 detail 和文件读取有界；SQLite/Gate/Anchor 原子配对；API 不返回 Key。

第一次完整根门还找到一个测试真实性回归：CLI PASS 夹具仍让同一 principal 承担双方
签名，Verifier 因而正确降为 A1。修复方式是保留 A2 安全规则，改用两把独立密钥、两个
principal，并按 canonical 顺序排列随机 Key ID 与 Signature Evidence ID。真实构建后的
CLI 随后连续运行 5 轮，每轮 4/4 全部通过，未出现测试抖动。

最终整洁检查还发现 `nested-pnpm-*` 和 4 类 principal binding SQLite 夹具没有注册到
测试清理钩子。根测试增加 `after`，storage 测试把每个 `mkdtemp` 根登记到既有
`afterEach`；定向复测为 6/6 与 17/17，且没有产生新的同类残留。本轮逐项确认并清理
11 个在两次完整门禁中出生的 Git-ignored 临时目录；旧目录、正式文件和用户数据均未动，
这些夹具不可恢复但可由测试完全重建。

### 12.5 第一轮完整根门

修复后从仓库根重新执行：

```text
corepack pnpm check  PASS — 312 formal paths / 49 critical paths / 606 tests
```

全部 workspace typecheck/build 通过；file-backed smoke 覆盖临时 SQLite、外部临时
Anchor、真实 loopback API、文件效果、重启、Worker 与双连接，最终
`networkCalls=0`、`spentCognition=0`。Secret Broker 构建只执行无 Key 自检，报告
`keyValuesRead=0`、`keyExposed=false`；现存 warning 是 Apple 已弃用的 `SecKeychain*`／
`SecACL*` API，属于既有宿主迁移风险。

### 12.6 当前不能升格的结论

没有 WebAuthn/COSE/SCITT/RFC 3161 互操作，没有真实交易对手、外部 Transparency/
Witness/Status、组织独立性证明、跨实现差分 verifier、具名专家审查、生产部署、性能/
压力/断电或跨设备恢复证据。Signer Policy 尚无外部策略根；直接 API JSON 只能证明
规范化后的对象语义，不能证明客户端原始文件字节。当前结论只能是本地实验切片
`OPERABLE`，不能是生产安全 Profile、法律作者认证或独立第三方认证。

`independent_review: not_performed`

### 12.7 TEST-2、机器状态与 live 未变证据

文档和登记完成后执行最终状态生成；该命令内部从头重跑完整根门，只有退出码 0 才更新
`docs/STATUS.md`：

```text
corepack pnpm status:generate  PASS — 312 formal paths / 606 tests
docs/STATUS.md                 PASS — generated_at 2026-08-10T07:07:47.218Z
```

随后不导入任何 Continuum runtime 代码，只用 Node 原生 SQLite
`DatabaseSync(readOnly=true)` + `PRAGMA query_only=ON` 检查 live 对：

```text
data/live/continuum.sqlite
  bytes                 544768
  user_version          10
  quick_check           ok
  memory_events         8
  colophon_lineage      0
  SHA-256 before/after  060065d0338621353e0cbed8b9001845445a40d4525452c5cc2ae2de0f0d3046

/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite
  bytes                 20480
  quick_check           ok
  anchor_checkpoints    3
  anchor_meta           1
  SHA-256 before/after  811b7f5f045b6c8c844a9b77eefc01e3c188a46da6050fae8a4f0dbea0bf74b9
```

两份检查前后哈希均与任务前已验证基线相同；没有打开 Store、没有迁移 v11、没有生成
WAL/journal、没有 authority write。最终已执行范围内未发现仍阻止本地实验切片运行的
已知缺陷；生产采用仍受 §12.6 的外部/独立审查门约束。

## 13. Colophon Seal Assurance Program v0.2 最终裁决实施（2026-08-10）

> task_id: `CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-20260810`
> local_implementation_status: `OPERABLE`
> external_assurance_status: `NOT_APPROVED`
> independent_review: `not_performed`

### 13.1 裁决落地范围

- 保留 Evidence A0—A4，新增互不替代的 N0—N3、D0—D4、T0—T3 与
  crypto review 轴；当前真实程序固定为 D2/T0/review `none`；
- A3 external 只在 A3 + N2 + D2 + independent design review 同时成立时允许；
  A4 external 还必须有 fresh supersession/key/anchor status、D4/T2 与 independent
  implementation review；跨组织不互信场景强制 T2；
- 24 个可执行向量按五类 provenance 登记，只有 normative/oracle/adversarial 三类定义
  conformance；19 行 Reject Coverage Matrix 采用精确 required-rule 集合，不使用百分比；
- Canonical Byte、Commitment、Merkle Root/Inclusion、Checkpoint Link、Supersession
  State 建立独立编码结构的朴素 Oracle；P1—P8、1,000 次 canonical round trip 与
  512 次结构感知 mutation 已进入根门；
- Checkpoint 生命周期、k-of-n Witness、Public Anchor 完整绑定、Monitor 独立边界、
  Verifier disagreement quarantine、版本/profile/errata/supersession 解释规则已经接入；
- CLI/API/Web 接受独立 Non-equivocation evidence 文件/对象；验证 identity、持久化
  context、decision transcript 和 Gate blocker 均绑定该输入，畸形输入失败且 0 写入。

### 13.2 变更前恢复点

```text
backup_id           CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-BASELINE-20260810-162903-dd225d51
exact_path          /Users/r/Backups/Continuum/Continuum（备份）__20260810-162903__CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-20260810__dd225d51
project_files       2267
project_bytes       10718757
project_fingerprint dd225d5146859e074f633e7b9bc68d8762c7f9e8b590b45f2fcd35b4e6d5f265
verification        rsync checksum dry-run empty; 2267/2267 hashes and modes equal;
                    three SQLite quick checks ok; copied DB/Anchor pair verified
```

恢复点排除了 `node_modules`、`dist`、`coverage`、`.agent-tmp`、Broker socket/log、
Keychain 条目和全部 Key 值；恢复时必须把 live DB 与 `external-anchor` 中的匹配 Anchor
成对恢复，再执行根门和 Journal Anchor 验证。

### 13.3 TEST-1 与审查后修复

```text
@continuum/colophon-seal typecheck/test             PASS — 66/66
@continuum/api typecheck/test                       PASS — 30/30
@continuum/colophon-verifier typecheck/test         PASS — 5/5
root spec + Web accessibility                       PASS — 15/15
implementation source manifest                      PASS — 78 pinned files
git diff --check                                    PASS
runtime TODO/FIXME/unsafe-eval scan                  PASS — no production hit
```

自审发现并修复了六个承重问题：

1. Witness Receipt 原先只绑定 `policy_id`，可能发生同 ID 政策替换；现在签名并验证精确
   `policy_digest`；
2. 一个过期的额外 Witness 会错误否决已经足额的新鲜阈值；现在从新鲜、独立控制边界的
   receipt 子集中计算 k-of-n，同时保留历史 N2 解释；
3. legacy external receipt 可能由运营方同一控制边界自签；现在同边界最多 N0，未知边界
   不能证明 N2/N3；
4. 恶意构造的 verifier/implementation ID 或 transcript digest 可能绕开调用方静态类型；
   现在全部运行时验证并失败关闭；
5. v2 report 可能被重算摘要后自报 production approval、门放行或不一致 lifecycle；当前
   schema 固定 review `none`、approval `false`、experimental 状态，并执行跨字段不变量；
6. Web 曾把非 PASS 的 evidence 轴统一显示为绿色；现在 N1 明确显示 `PARTIAL`，无证据
   不再产生成功色，并明确提示第三个外部 policy/receipt 输入。

### 13.4 TEST-2 与依赖安全结果

从根目录执行一次直接门禁；状态生成器先完整执行一次，证据文档定稿后再从头执行一次，
总计三次完整根门：

```text
corepack pnpm check             PASS — 331 formal paths / 61 critical paths / 642 tests
corepack pnpm status:generate   PASS × 2 — second/final full gates; docs/STATUS.md reports 642 tests
corepack pnpm audit --prod --audit-level=low --json  PASS — 0 advisories
corepack pnpm audit --audit-level=low --json         PASS — 0 advisories across reported graph
```

完整审计输出为 info/low/moderate/high/critical 全部 0；pnpm 元数据报告 1 个 production
dependency、103 个 dev dependencies、52 个 optional dependencies、104 total dependencies。
根门的 642 项由 root 37 + package/app 605 构成；所有 workspace typecheck/build、
Capability docs、边界审计和 file-backed operational smoke 均通过。烟测覆盖 loopback API
启停、SQLite/外部临时 Anchor、真实临时文件效果、重启恢复、Worker 与双连接，结果
`networkCalls=0`、`spentCognition=0`。Secret Broker 只执行无 Key 自检，
`keyValuesRead=0`、`keyExposed=false`。

三次根门各留下一个可完全重建的 operational-smoke 临时目录，共 9 个文件、1,752 KiB
磁盘块。核对路径和内容后，仅将本轮生成的 `8WuTJw`、`KirIu8`、`f8SYf3` 三个目录
移动到 `/Users/r/.Trash/Continuum（临时测试，可恢复）__20260810-174500__CONTINUUM-COLOPHON-ASSURANCE-PROGRAM/`；
未删除文件，仍可恢复，旧 `.agent-tmp` 内容未动。

### 13.5 live 权威数据未变

最终检查仅使用 Node 原生 `DatabaseSync(readOnly=true)` 与 `PRAGMA query_only=ON`：

```text
data/live/continuum.sqlite
  bytes                 544768
  user_version          10
  quick_check           ok
  memory_events         8
  colophon_lineage      0
  SHA-256 before/after  060065d0338621353e0cbed8b9001845445a40d4525452c5cc2ae2de0f0d3046

/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite
  bytes                 20480
  quick_check           ok
  anchor_checkpoints    3
  anchor_meta           1
  SHA-256 before/after  811b7f5f045b6c8c844a9b77eefc01e3c188a46da6050fae8a4f0dbea0bf74b9
```

四个 WAL/journal sidecar 均不存在；未打开 v11 Store、未迁移、未产生 authority write。
本轮没有真实 Minds/API Key/Cognition、消息、Circle/Equip、付款、发布、部署或其他外部
状态变更。

### 13.6 不能升格的结论与残余风险

- D2 Oracle、Corpus、Property/Fuzz 都由同一项目主体维护；没有 D3/D4；
- CLI 复用同一核心，当前 T0；没有独立可构建实现 T2，也没有实现分歧实测；
- N2/N3 只有本地控制边界夹具，没有真实外部 Witness/Monitor/Public Anchor 或组织
  独立性注册表；fresh key-status completeness 仍未证明；
- 没有具名独立密码学设计审查或实现审查，因此 A3/A4 external gate 均保持 blocked；
- 没有生产性能、压力、断电、多进程竞争、跨设备恢复或部署证据；
- Secret Broker 仍使用 Apple 已弃用的 `SecKeychain*`/`SecACL*` API，当前构建通过，
  但未来 macOS 兼容迁移是明确风险。

因此，本轮裁决在授权的本地实验范围内已经实现、接线、审查并两遍跑通；它仍不是外部
保证或生产批准。`independent_review: not_performed`。

## 14. 九类缺陷收束、Continuum 实际运行与 Minds 全链路复验（2026-08-11）

> task_id: `CONTINUUM-MINDS-FULL-LANDING-20260811`
> local_implementation_status: `OPERABLE`
> requested_remote_minds_status: `BLOCKED_FAIL_CLOSED`
> overall_completion_status: `PARTIALLY_COMPLETED`
> independent_review: `not_performed`

### 14.1 输入、边界与变更前恢复点

本轮以 `docs/AUDIT-2026-08-11-CLASS-CENSUS.md` 的 9 类／847 成员／142 个历史
`DEFECT` 和任务附件中断点作为修复输入。原审计分类保留为历史快照，不把同一执行主体
的修复自称为独立重审。

```text
global protocol      /Users/r/.codex/AGENTS.md v1.0.1
project root         /Users/r/Documents/ChatGPT/香港黑马
initial HEAD         32628da (main, initially clean)
task backup id       CONTINUUM-MINDS-FULL-LANDING-BASELINE-20260811-162904-715f64e6
task backup path     /Users/r/Backups/Continuum/Continuum（备份）__20260811-162904__CONTINUUM-MINDS-FULL-LANDING-20260811__715f64e6
snapshot entries     2598
snapshot bytes       13404824
fingerprint          715f64e6…
verification         rsync/checksum + per-entry inventory verified
```

第一次候选复制未达到验证条件，原样保留在
`/Users/r/Backups/Continuum/Continuum（备份候选）__20260811-162740__CONTINUUM-MINDS-FULL-LANDING-20260811__INCOMPLETE`；
没有删除或覆盖它。

### 14.2 九类修复闭包矩阵

| class | 本轮承重修复 | 当前可执行证据 |
|---|---|---|
| Scanner／Gate 排除盲区 | 边界扫描改为覆盖正式树、dist、live data、extensionless／binary；scratch/archive 只降级为可见观察；工具与根测试进入独立类型检查；测试/文件清单从 Git inventory 推导 | boundary 正／负向回归、358 正式路径、61 关键启动路径、`typecheck:tools` |
| Registry 义务未统一执行 | 31 项能力使用精确 Agent/Principal/role/risk/effect 矩阵；MindsInvocationAdmission 强制 Workspace operator、Mind seat、task lane、预算和持久 STARTED | contracts 64、agency 30、controller 182、API 39 |
| 派生层静默漂移 | Schema v13 维持只追加权威；投影重放、成功回执配对、Anchor v4 全 authority journal 覆盖；Gate/Colophon/Attention 使用精确服务端 presentation | storage 85、Anchor verify、重启 smoke |
| 安全必填参数被做成可选 | 写入必须有外部 Anchor；操作者和 Mind seat 独立绑定；Broker effect 必须有短时精确参数摘要票据；FinishFactory 结果持久化并保留 post-effect unknown | 负向合同、API 两步确认、Broker tamper self-test |
| 同一规则重复实现 | Broker 调用收敛到 `packages/minds-adapter/src/broker-invoker.ts`；脚本兼容层只 re-export；固定 Minds base URL、错误分类和 Canonical argument hash 跨 Swift/JS 对齐 | Broker package 28、Adapter 80、root Broker 2 |
| 未覆盖／死状态转换 | 实现或验证 Memory RETRACT、到期 Worker、Action cancel、Attention viewed／Gate receipt、Colophon dispute resolution、delegation/recall parity 和失败恢复 | domain 14、worker 18、controller 182、Colophon 8/76 |
| Recovery／repair／re-bless | 先验证外部恢复点；旧 v12 DB/Anchor 成对只读归档；新建干净 v13/v4 活动对；提供显式 schema migration、Workspace operator、恢复资产 quick/full 检查 | recovery quick/full、archive hashes、live Anchor verify |
| 文档声称未被实现 | 当前状态、能力和文件登记改为机器生成；状态解析拒绝缺套件/计数漂移；Claims/Limitations/Protocol 明确公共 Bazaar、Broker、Keychain 和远端对话的不同证据层 | `docs:capabilities:check`、`docs:file-registry:check`、status parser 5/5 |
| 正式调用方仍走旧合同 | 生产 API 的 Personal Trust Lens 接入 Broker read/effect 双 lane；继承 Key 环境立即清除；两步精确确认只在消费窗口内激活；CLI 也只走 Broker | API live bridge tests、runtime-security、真实生产入口失败路径 |

该矩阵说明当前系统性修复和回归覆盖；它不把历史审计的 risky/unknown 自动重分类为
SAFE，也不替代不同人员重新枚举 847 个成员。`independent_review: not_performed`。

### 14.3 活动权威数据安全切换

切换前 v12 数据库与匹配 Anchor 未改写地移动为一个只读恢复单元：

```text
archive database  archive/2026-08-11-live-v12-retirement/data/live/continuum.sqlite
database          573440 bytes · schema 12 · sha256 0960e0e6…3842
archive anchor    /Users/r/Backups/Continuum/journal-anchors/archive/2026-08-11-live-v12-retirement/continuum-live-anchor.sqlite
anchor            20480 bytes · sha256 bb684659…c5e · integrity ok
```

新活动对为 Schema v13 + Anchor payload v4。唯一活动记忆不是 SQL 复制产生，而是实际走
`note capture → CONFIRM_REQUIRED → pending_review → exact human review → APPROVE`：

```text
workspace          wsp_995fae4a-bc84-4210-a429-98c64e5487db
operator           usr_cb98da89-2c2e-40d2-8b6a-b60e2b3629e7
operator binding   wob_8afaf6da-8fde-4b48-90c5-2fc67e2bd22c
mind seat          e1b5463e-f36b-1410-8466-00039ce7df11
seat binding       mpb_4d63c3be-fdcf-4153-8ada-ef65fce4f341
active memory      mem_b398a470-f3db-46af-8a51-ff923c6b098a
claim              我们决定Continuum的权威记忆只能由人工审批产生。
status/mode         active / human_approved / version 4
authorized lanes   capture conversation creation explanation followup probe
```

最终只读核验：

```text
active DB          581632 bytes · schema 13 · sha256 7ede7f34…6fc · mode 0600
active Anchor      73728 bytes · payload v4 · 13 checkpoints · sha256 b7502c07…b38 · mode 0600
quick_check        ok / ok
authority          verified · tail verified · all_authority_journals · issues 0
current state      source 1 · memory events 5 · active memories 1 · gate receipts 6
                   simulations 2 · attention events 2 · Minds audit 4 · explanations 0
bindings           Workspace operator 1 · Minds principal 1
sidecars           no DB/Anchor WAL or SHM remained after clean stop
```

完整机器可读证据见 `docs/LIVE-V13-CUTOVER-EVIDENCE-2026-08-11.json`。

### 14.4 从简单到复杂的实际使用

1. **纯合同／边界层：** Canonical JSON、ID、Schema、事件链、错误码、权限、预算、
   超时、重放、并发、篡改、Unicode 跨运行时摘要和 Broker 路由逐层测试。
2. **真实本地 Continuum：** 生产 API 使用活动 v13 DB 与项目外 Anchor 启动；读取
   status、operator、binding、memory、receipt 和 31 项能力；恶意 Host 得到 421；
   服务优雅停止后 Anchor 再验证，并再次启动。
3. **真实本地交互：** `continue-work --stub` 产生非权威 Simulation；Attention sweep
   产生卡片并经 Gate dismissed；相同 requestId 只回放同一 Simulation，不重复执行。
4. **隔离完整运行：** 文件型 smoke 走完 intent → constraint → plan → action request →
   exact confirmation → 真实临时文件效果 → 幂等 → stop → Anchor verify → reopen →
   Worker → 双 READ_WRITE connection；`networkCalls=0`、`spentCognition=0`。
5. **真实 Minds 公共面：** 生产 API 对官方公共 Bazaar 实际执行 search／inspect；返回
   当前 `Animoca Minds Auth` v1.1.10、declared tools 135／observed 9，并如实标记公开
   证据不完整、存在 POST/authority surface；没有 Equip、OAuth、权限或写入。
6. **真实 Ask Mind 执行边界：** 使用活动 human-approved memory 和两条临时只读约束
   执行 `prepare → exact payload SHA → one-time confirmation → explain`。准备阶段成功，
   出站 payload 为 `sha256:84875c6b…f2f`；由于原生 Broker 服务按 ACL 策略停用，
   explain 失败关闭。SQLite 原子增加 STARTED/FAILED，两者 interaction id 相同；修复前
   历史失败码为泛化 `UPSTREAM`，修复后为精确 `BROKER_UNAVAILABLE`，reply fingerprint
   为空，explanation 表仍为 0。没有请求到达需凭据的 Minds message endpoint。

所以，“是否运行 Continuum”答案是**是**；“是否通过公共 Minds 面真实读取”答案是
**是**；“是否在当前 Minds 会话中完成真实对话”答案是**否**。最后一项不能用 stub、
公共 Bazaar 或本地 Broker 假客户端冒充。

### 14.5 TEST-1、缺陷诊断与修复

除九类主修复外，最终收束又主动暴露并修复了六项：

1. ADR 两处尾随空格使 `git diff --check` 失败；已修正并复测。
2. Broker transport 抛错原先统一映射为 `UPSTREAM`；现在区分
   `BROKER_UNAVAILABLE`／`BROKER_REJECTED`／`PROTOCOL_INVALID`，并在真实生产 API
   失败路径验证审计码。
3. Colophon P3 穷举 consistency property 在高负载嵌套门禁中用时 6.12 秒，超过默认
   5 秒；预计算 prefix/current/rewritten roots 后同范围降至 1.61 秒，并给该有界穷举
   将该密码学 correctness suite 的有界属性／fuzz 预算显式设为 15 秒，未减少
   96×prefix 或 512 mutation 覆盖。
4. STATUS 生成器在根门失败时先报告“转录不完整”，掩盖上述真实超时；现在先检查根门
   exit/signal，再解析完整转录，回归测试固定该顺序。
5. P8 签名 mutation 原先无条件把首字符写成 `A`；随机签名若本来以 `A` 开头，该向量
   实际没有改变任何字节并偶发得到 `PASS`。现在保证在 `A`／`B` 间翻转到不同字符，
   叶索引 mutation 也固定为越界值，并为每个向量加入名称。无并发干扰下完整 Seal
   76 项套件连续三次通过。
6. `live-minds doctor` 虽然只发远端 GET，却用普通 `READ_WRITE` 打开活动 Store；启动时
   的派生投影重建会改变 SQLite 文件字节。临时副本复现为仅打开/关闭就使 DB 哈希从
   `7ede7f34…6fc` 变为 `fa380779…c56`，Anchor 与逻辑行数不变。doctor 现在先建立
   DB/Anchor 一致性验证快照，在副本上完成 Anchor、预检和 GET，最终清理副本。定向
   回归与活动对实测均证明 `broker_unavailable` 前后源 DB/Anchor 哈希和 DB mtime 不变。

一次沙箱内定向 pnpm 调用还触发依赖自动重建并被禁网中断，留下只有状态文件的
`node_modules`。没有删除它：损坏副本移入
`.agent-tmp/CONTINUUM-MINDS-FULL-LANDING-20260811/broken-deps-20260811-1958/`，随后用
冻结 lockfile 恢复 55 packages／66 MiB 和 `tsc`／`vitest` 可执行链接，再重跑定向与
完整门禁。

最终文档复核时，三个并发且未设置 `CI=true` 的 `pnpm` 快捷命令又被交互式 modules
保护在实际校验器执行前拒绝；它们没有移除 `node_modules`，但新建了 8 KiB 的本地
`.pnpm-store` 元数据。该元数据没有删除，已完整移入
`.agent-tmp/CONTINUUM-MINDS-FULL-LANDING-20260811/aborted-pnpm-metadata-final-doc-check/`；
`tsc`／`vitest` 可执行链接仍存在，随后直接 Node 校验器、完整 `pnpm check` 和
`status:generate` 全部通过。该编排失败不计入产品 PASS。

### 14.6 最终测试证据

```text
git diff --check                                      PASS
@continuum/minds-adapter typecheck/test               PASS — 80/80
@continuum/colophon-seal optimized property suite     PASS — 76/76 × 3 isolated repeats
Secret Broker JS/native self-test                     PASS — 28/28; 8 operations; keyValuesRead 0; network 0
installed Broker integrity                            PASS — signatures/manifests/plist/modes; transaction a7da3c85…ec89
live-minds doctor with Broker deliberately stopped    EXPECTED FAIL-CLOSED — broker_unavailable; HTTP status 0
live-minds doctor source immutability                  PASS — DB/Anchor hashes unchanged; snapshot cleaned
root tests outside loopback-restricted sandbox        PASS — 83/83
recovery quick/full                                   PASS — current backup 2598 snapshot entries
operational smoke                                     PASS — file effect/restart/worker/concurrent open
journal-anchor verify (active pair)                   PASS — schema 13, all journals, issues 0
status:generate                                       PASS — full root gate, 358 paths, 784 tests
all workspace tests                                   PASS — 701/701 across 15 suites
test exceptions                                       failed 0 · skipped 0 · todo 0
```

15 个 workspace suite 的通过数为：
`28 + 31 + 64 + 26 + 8 + 76 + 14 + 14 + 6 + 30 + 80 + 85 + 182 + 39 + 18 = 701`；
加 root 83，总计 784。Swift 构建只有已公开的 macOS `SecKeychain*`／`SecACL*`
弃用警告，没有编译错误。

### 14.7 Minds 宿主阻塞与外部效果

当前 Broker 源码/构建支持六项固定 GET 和两项 admitted POST，且 JS↔Swift Unicode
Canonical argument hash、票据过期、参数篡改、固定 Host/path/method/body 均通过。
但是新签名没有 `MINDS_BUILDER_API_KEY` 当前 Keychain read ACL。最终复验时 Mac 已解锁，
精确 `set-trusted-app` 命令已对既有 Keychain 条目和已安装 Broker 发起；macOS 随后要求
SecurityAgent 原生所有者批准。Computer Use 的安全边界禁止智能体代替用户操作该受保护
窗口，在有界等待后命令被中止，ACL 没有改写。不能用环境变量、命令参数、`security -w`
或任意命令注入绕过。最近可验证的历史余额为
`0.26861639663261944`，低于默认 floor 1；该值本轮无法经 Broker 刷新。

当前源码构建已重新事务安装到用户级目录（transaction
`a7da3c85-7ce1-4083-9aac-dfb2dfb9ec89`，build manifest verified，Key 值读取 0）。
安装后二进制 codesign、源码/安装 manifest 逐字节一致性、LaunchAgent plist 和
700/500/600 权限均通过；LaunchAgent 未加载、Broker 进程/Socket 不存在、8787/8791
没有监听。真实 `live-minds doctor` 返回 `broker_unavailable`／HTTP status 0，证明没有
绕过 Broker。完整宿主 verifier 因服务按策略未启动而没有形成 PASS，不能把安装完整性
检查冒充运行通道验证。

实际外部效果只有：Minds 公共 Bazaar 的无凭据只读 GET、用户级 Broker 文件事务安装、
本地 SQLite/Anchor 审计写入。没有发送 Minds 消息、没有 Cognition 消耗、没有充值／
付款、没有 Equip/Circle/权限变更、没有发布、没有部署、没有 Git stage/commit/push。

### 14.8 完成裁决

当前定义的本地 Continuum 代码、活动数据、恢复、构建、测试、运行和失败关闭路径没有
发现仍阻止本地实际使用的已知问题，状态为 `OPERABLE`。用户要求的“当前版本在 Minds
完成真实对话并验证所有能力”仍被宿主 Keychain ACL（以及随后必须实时复核的余额 floor）
阻断，因此整体不得标记 `LANDED`，只能标记 `PARTIALLY_COMPLETED`。这不是代码 Mock 或
测试替代能够诚实消除的缺口。`independent_review: not_performed`。

## 15. 真实 Minds 付费对话、UNKNOWN 结算与最终落地（2026-08-11 晚）

> task_id: `CONTINUUM-MINDS-LIVE-CONVERSATION-20260811`
> remote_minds_conversation: `COMPLETED_AND_SETTLED`
> independent_review: `not_performed`

### 15.1 宿主链路打通

第 14 轮留下的唯一阻断是新签名 Broker 的 Keychain read ACL。本轮所有者在场，
`continuum-keychain-acl set-trusted-app` 触发的 macOS SecurityAgent 原生弹窗由
所有者本人批准（共两次：初次授权，以及 15.4 修复重签后再次授权）；智能体没有
操作该受保护窗口，也没有使用任何绕过。随后：

```text
launchctl bootstrap                      Broker 常驻，Socket 0600
secret-broker:verify                     PASS · problems 0 · keyValuesRead 0
live-minds doctor                        list/get/balance 全 200 · above floor
doctor 源不可变性                        DB/Anchor 哈希逐字节不变
付费前活动对快照                          CONTINUUM-MINDS-LIVE-CONVERSATION-PRESPEND-20260811-212423-7ede7f34（VERIFIED）
```

余额映射经源码核对：adapter 把 `/credits` 的 `swarm` 字段映射为 cognition
（drift 有类型防护）。充值后实测 swarm ≈ 1354.29，远高于 floor 1。

### 15.2 生产 API 真实付费调用

真实链路为生产 API 的 `bazaar/search → trust-lens/prepare → 一次性 token +
双哈希确认 → trust-lens/explain`，候选与第 14 轮相同（Animoca Minds Auth
v1.1.10）。出站 payload `sha256:122d0d21…`，请求 `req_58964f0a…`，交互
`min_5fb7e3ef…`。Broker 审计显示 `message.send` 于 13:40:45Z 返回 HTTP 200；
13:41:45Z 一次 history 轮询在传输层失败（无 HTTP 状态码），比 Mind 回复到达
（13:42:02.919Z）早 17 秒，API 按设计失败关闭。本地权威记录如实为
`STARTED + COMPLETION_UNKNOWN`（cognitionBalanceBefore 1354.24466438），没有
伪造成功，没有重复扣费。只读 history 证明回复真实存在且完全符合输出合同：
恰好一个 JSON 对象、固定 boundary 常量、`fit=insufficient_context`、
`recommendation=need_more_information`、全部引用都落在已发送 evidence/context
ID 内、如实指出 135:9 catalog 缺口、没有回显 correctExample。2026-08-06 的
长期 tenet 合同在真实平台上成立。

### 15.3 缺陷一：UNKNOWN 有合法状态、没有合法写入者

数据模型允许 `COMPLETION_UNKNOWN → COMPLETED` 向上结算（禁止向下改写为
FAILED/REJECTED），但整个代码库没有任何入口能写出这条 COMPLETED——一次瞬态
失败会让 API Ask Mind 永久卡在 dangling 门后。修复：

- 共享引用校验器移入 `@continuum/contracts`（单一权威），adapter 任务改为调用它；
- 新增 `scripts/lib/settle-unknown-explanation.ts` + `live-minds settle-unknown`：
  只读拉取 history，出站行必须 canonical 化后等于 STARTED 的 `requestSha256`，
  回复按 live 路径同一套合同深度校验（schema、fingerprint 绑定、correctExample
  回显拒绝、引用边界），通过两步精确摘要确认后，把 COMPLETED 审计与解释记录在
  单一事务内配对提交（`commitPersonalTrustLensExplanation` 的配对校验为权威）；
- 确认摘要不含时间戳，跨进程可复现；结算 0 网络写入、0 Cognition。
- 回归：`tests/settle-unknown-explanation.test.ts` 4 项（成功结算清空 dangling、
  非法回复三类拒绝且零写入、身份/状态错配拒绝、裸 STARTED 拒绝）。

### 15.4 缺陷二：Broker 凭据启发式改写了合法载荷

首次真实结算被正确拒绝（`OUTBOUND_MESSAGE_NOT_IDENTIFIED`），根因是
channel/Swift 双端的 `jwtLike` 启发式把任意「三段各 ≥10 字符的点分标识符」
当作 JWT 整体替换成 `[REDACTED_CREDENTIAL]`——Trust Lens 自身生成的
`capability.communicate.opaque_action_broker` 等 evidence ID 恰好命中，导致
Broker 无法逐字节忠实返回 Continuum 自己的载荷，破坏 requestSha 归因与
history recovery。修复：双端启发式锚定到真实 JWT 的 base64url 头前缀
`eyJ`；精确 Key 值删除与凭据字段名遮蔽保持不变；更新/新增回归后
28/28 通过；重建、事务化重装（transaction `171fa9e5-4b56-4560-b74e-204a917648f7`）、
所有者再次原生批准 ACL、宿主 verifier 重跑 PASS（problems 0）。

### 15.5 缺陷三：reconciliation 不认识 UNKNOWN

`buildCognitionUsageReport` 的 phase 枚举缺 `COMPLETION_UNKNOWN`，reconcile 在
最需要它的场景抛 ZodError。修复：扩展枚举，新增 `completionUnknownIds` 独立
跟踪（结算后清空），`live-minds reconcile` 的内联类型同步；回归 15/15。

### 15.6 结算与全链路复验

```text
settle-unknown plan                      confirmation_required · presentation sha256:ff6fb047…
settle-unknown confirm                   committed · explanation tle_6cd2b21f… · dangling 0
审计相位                                  STARTED → COMPLETION_UNKNOWN → COMPLETED(sha256:a3e80917…)
配对                                      解释行与 COMPLETED 同 interaction/同 fingerprint/同 created_at
幂等重跑                                  already_settled · 零新写入
journal-anchor verify                    verified · all_authority_journals · issues 0
API 冷重启回放                            trustLensExplanationCount 0→1 · 干净停止
reconcile                                completedByTask {explanation:1} · dangling 0 · unknown 0
余额                                      swarm 1354.29 → 1350.02（窗口内观测下降 4.36）
结算后活动对                              DB f67abf17… (606208B) · Anchor 19c7b09c… (86016B) · quick_check ok
```

平台 usage 端点窗口内无可识别行，扣费归因保持观测性陈述（LIMITATIONS 7）。
机器可读全量证据见 `docs/LIVE-MINDS-CONVERSATION-EVIDENCE-2026-08-11.json`。

### 15.7 残余披露

- live 等待路径对单次轮询传输失败仍然脆弱（本轮即由此触发）；结算工具把损害
  收敛为「事后无消费收养」，adapter 轮询重试硬化留作后续任务。
- 结算目前只支持 `explanation` 任务。
- 启发式不再匹配非 `eyJ` 前缀的点分 token 形态；该权衡已在源码注释与本报告披露。
- `independent_review: not_performed`；无生产部署、无第三方安全审查。

## 16. 付费等待轮询硬化与第二次真实付费对话（CONTINUUM-ADAPTER-POLL-HARDENING-20260812）

### 16.1 离线门禁

```
命令                                      NO_COLOR=1 corepack pnpm check
退出码                                    0
测试                                      800（root 88 + packages 712）；上一轮 789
失败／跳过／todo                          0 / 0 / 0
formal_paths_checked                     361
operational-smoke                        smoke_passed
secret-broker 自检                        self_test_passed · keyValuesRead 0 · keyExposed false
```

新增回归 12 项：轮询瞬断后恢复（broker/http/adapter 三处）、有界耗尽后如实上抛、
操作者中止立即上抛、未定型错误不吞、确定性 200 判定不自旋、真实平台用量形状投影、
STATUS 落地提交投影与漂移检测。

### 16.2 对抗探针（针对真实 dist，非测试替身）

```
方法      按 scripts/live-minds.ts 与 apps/api/src/live-trust-lens.ts 的真实接线，
          直接 import 已构建的 packages/minds-adapter/dist
探针      14 项，全部通过
P1        live 侧 createError 构造的 broker_transport_failed 确实被判定为可重试
          （跨包 instanceof 身份问题读代码无法确认，必须执行）
P2        12 项分类边界：status 0 与 429/502/503/504 可重试；aborted、
          protocol_shape(200)、credits_protocol_drift(200)、401、404、
          普通 Error 均不可重试
P3        复现 2026-08-11 真实故障：callBroker 在轮询中途死一次 → 已付费回复被恢复
          （brokerCalls=2，timedOut=false），而非被放弃
P4        传输永久中断仍以定型错误终止（不会无限等待）
```

### 16.3 真实付费运行（生产 API，两步精确确认）

```
候选                                      supabase_mcp v1.0.0（tier wild），与上一轮不同
interactionId                             min_049bba48-6b3d-41dd-9ded-5f9f7d032554
payloadSha256                             sha256:40eed728…
renderedContextSha256                     sha256:c01e3ddb…
审计相位                                  STARTED → COMPLETED    ← 只有两行
COMPLETION_UNKNOWN                        无
是否调用结算工具                          否
墙钟                                      79 秒（18:44:56Z 发起 → 18:46:15Z COMPLETED）
回复                                      schema 合规 · fit=insufficient_context ·
                                          uncertainty=high · 引用只落在已批准 ID 内 ·
                                          boundary 常量完整 · 未回显 correctExample
配对                                      tle_2dfb5201… 与 COMPLETED 审计同毫秒
journal-anchor verify                     verified · all_authority_journals · issues 0
API 冷重启回放                            2 条付费解释均可重放 · 干净停止
reconcile                                 completedByTask {explanation:2} · dangling 0 · unknown 0
平台用量                                  usageUnavailableReason null · 8 个真实按日 bucket
余额                                      swarm 1347.38 → 1342.14（含调用与前后只读探测）
运行后活动对                              DB cd7342b5… (630784B) · Anchor 7fe372f9… (94208B) ·
                                          quick_check ok · user_version 13 · 审计行 9
Keychain ACL 新批准次数                   0（本轮未重建 Broker）
```

与上一轮同一路径的直接对照：`min_5fb7e3ef…` 为
`STARTED → COMPLETION_UNKNOWN → COMPLETED`（需事后人工 `settle-unknown`），
本轮为 `STARTED → COMPLETED`（带内）。

### 16.4 本轮修复的缺陷

1. 付费等待被单次只读轮询失败中止（上一轮披露的根因）——已修复并经真实付费调用验证。
2. 本轮自己引入、并由本轮对抗审查抓到的重试分类过宽（确定性 200 判定会自旋满
   280s 付费等待）——已收窄。
3. 平台用量三层叠加缺陷（Broker 拒毫秒 ISO 致请求从未离开本机；端点只接受裸调用；
   投影 schema 形状不符）——已修复调用侧与投影，纠正了上一轮对平台的错误归因。
4. STATUS 生成被继承的颜色环境阻断——门禁子进程钉定无颜色环境。
5. STATUS 元数据在每个干净检出上都判定过期——接受落地提交投影，其余仍判 stale。

### 16.5 残余披露

- 耗尽有界重试后仍诚实落 `COMPLETION_UNKNOWN`；280s 付费等待预算不变，传输完全
  中断时现在会吸收到该上限才上抛（发送后钱已付出，为有意取舍）。
- 结算已覆盖八个 task variant 的领域写入路径；截至 2026-08-15 只有
  `probe.native_recall` 在真实付费通道上结算过一次（`docs/LIMITATIONS.md` 第 158
  条），其余变体仅有本地与 fake-provider 证据。
- Broker 的 `validISO8601` 仍拒绝小数秒，应在本来就需要重建 Broker 的轮次中放宽。
- 每次调用级扣费归因仍不成立（bucket 按日聚合且异步入账）。
- `settle-unknown` 的 history 读未接入新的有界重试（操作者驱动、可重复执行）。
- `independent_review: not_performed`；无生产部署、无第三方安全审查。

机器可读全量证据见 `docs/LIVE-MINDS-INBAND-COMPLETION-EVIDENCE-2026-08-11.json`。

## RC1-W2 测试求真轮（2026-08-25 · branch `continuum/rc1-dev` · worktree `/Users/r/Documents/ChatGPT/continuum-dev`）

> environment: macOS (Darwin 25.3.0), Node v24.16.0, corepack pnpm 11.9.0
> repository: `continuum/rc1-dev` @ `04d26f6`（W2.3 变更提交前为 dirty；本节数据全部来自真实运行日志，日志 SHA-256 见下）
> independent_review: not_performed（实现与审查为同一执行主体）

### 定向套件（W2.3，全部 exit 0）

| suite | command | passed | log sha256 |
|---|---|---|---|
| storage-sqlite | `corepack pnpm --filter @continuum/storage-sqlite test` | 166/166 | `546c5483…aaefa1` |
| controller | `corepack pnpm --filter @continuum/controller test` | 275/275 | `ce01e953…b4b6bf` |
| minds-adapter | `corepack pnpm --filter @continuum/minds-adapter test` | 107/107 | `eb3152cb…d54e47` |
| api | `corepack pnpm --filter @continuum/api test` | 67/67 | `a8ad4141…371920` |
| 根级（web/install/product-identity/receipt 等） | `node scripts/run-root-tests.ts` | 首轮 161/163（2 失败，见修复记录） | `c2e24c9e…dd12f4` |

### 根门禁（worktree，`pnpm check:dev`）

- 首轮失败 `BACKUP_POINTER_STALE`（`75a6b340…46bcf5`）→ 所有者批准 SCORE90 保留升级 `RETAIN`；
- 次轮失败 `GIT_COMMON_DIR_MISMATCH`（linked worktree 桌面构建，`bc6849c1…9902de`）→ 所有者批准 gate-build-plan 语义（四项控制）；
- 第三轮至 `status_metadata_stale` 前全绿（`9cc54c3d…f2ddb`）；
- `status:generate`（`pnpm check:dev --status`，statusGeneration 固定点模式）：**PASS，root 168 + packages 937 = 1105，failed 0 / skipped 0 / todo 0**（`352d89bc…9daa6a`），`docs/STATUS.md` 已重生成。
- worktree 门禁回执：`desktopBuildEvidence: skipped_linked_worktree`（结构性不可产出，反篡改边界；构建器覆盖来自 `tests/desktop-launcher.test.ts` 的 git-init 夹具仓库，含新增 default/override 两用例）。canonical RC 门禁（W4.3）要求 `executed` + `identitySource: default`。

### 本轮修复（全部有回归测试或钉定）

1. W2.1：`minds-task-authority.test.ts:1589/1609/1628` 断言不存在的 `projection.actionId` → `projection.preparation.actionId`；公平轮转序列 first/0 → second/0 → first/1 修复前红（AssertionError 已留证）、修复后绿；生产排序无缺陷。
2. W2.2：新增 `packages/controller/test/minds-task-expired-dispatch.test.ts`（真实临时 SQLite 权威 + 生产适配器 `mindsTaskRunnerAuthorityFromStore` + 模拟 Broker）：过期授权任务零 Provider 调用、零发送结算 `dispatch_expired`；同库新鲜任务单次发送；过期任务不再被领取。LIMITATIONS #167。
3. Seal 审查包 0.2.15/0.2.16 重冻结（store.ts、check.ts 钉定漂移，Seal 本体零变更；其余 76 钉定文件逐字节未变）。
4. `tests/installed-launcher-report.test.ts` 机器态耦合修复（BUILD_EVIDENCE_ABSENT 设计路径断言）。
5. `EV-REQUEST-JSON-20260815` 证据束重构为 verify-recovery-assets 可机器校验目录（1 文件 SHA 复验一致）。

### 未测试范围（本节诚实披露）

- linked worktree 中的桌面 bundle 构建（结构性不可产出，见上）；canonical 全量门禁将在 W4.3 以 `desktopBuildEvidence: executed` 复验。
- 真实付费路径零触达（本轮零 Minds 调用、零 Cognition 消耗；Broker 只在 W0 做过两次只读 GET）。

### C2 落地序列备注

`STATUS.md` 的 landing 语义要求「脏树上生成 → 紧接一次提交收录」；W2.3 主提交
（`a59703d`）与投影刷新（`4ca84d3`）之后，本节与最终 STATUS 在同一提交收录，
使干净检出上的 `--check-metadata` 命中 `landing_commit_projection`。最终确认门
禁日志：`dev-gate-final.log`（file-registry 投影时序，已以 `4ca84d3` 修复）、
`dev-gate-final2.log`（至 metadata 检查前全绿）与本提交后的
`dev-gate-c2.log`（预期全绿），SHA-256 清单见会话 scratchpad
`w23-logs/LOG_SHA256SUMS.txt` 并复录于 Handoff Report。

### RC1-W3/W4.1/W5/W6 落地轮（2026-08-25 晚）

W3 全弧线（模板、卡片派生、解析器、四表面）、W4.1 身份视图、W5 runbook 与 W6
评委工件登陆后的整分支验证：本节与重生成的 STATUS 在同一提交收录（landing 语义），
其后的干净检出以 `pnpm verify`（评委三命令路径）整体复验：指纹重算 + 身份一致性 +
完整根门禁。C3 dry run 回执（21 beats，零消耗）另存于会话 scratchpad 并复录于
Handoff Report。

### RC1 · R2.1-W0 re-execution（2026-08-26 凌晨 Asia/Taipei；规范检出，R2.1 §3）

| run | command | where | result | log SHA-256 |
|---|---|---|---|---|
| run1（W0 新鲜证据） | `corepack pnpm verify` | canonical @ `b17d92e`，0 dirty records | **FAIL**：身份腿 build evidence `4bf0dd4` ≠ HEAD `b17d92e`（F2）+ 根门禁 `file_registry_projection_stale`（F1，两个检出一致） | `bf9f936391962f9a7e7831db935b524e4b2596f6d9b8b05fffec42ca5891dad2` |
| dry run 再执行 | `node scripts/creator-demo-dry-run.ts` | `../continuum-dev` @ `b17d92e`，port 8791，`.agent-tmp/RC1-W3.6` | `creator_dry_run_passed`，21/21 beats，零消耗、模拟传输（E4 标注） | `9e421215e085722cdcf21a1b242034c1f9a7636063b4f7000e8ae6d23f5a138a` |
| run B（landing 门禁） | `corepack pnpm status:generate` | canonical @ `b17d92e` + 本提交暂存（按 STATUS landing 语义为脏树） | **PASS**：root 168 + packages 950 = **1118**，failed 0／skipped 0／todo 0；STATUS 重生成（`b17d92e (dirty working tree)`，442 formal paths）；规范门禁重建桌面构建证据（`desktopBuildEvidence: executed`，`sourceCommit b17d92e`）；生成器不持久化门禁转录，证据为 STATUS 投影 + 本摘要日志 | `ca034e537a1956df62937b71a2b515be267d42df3446ce850e53f10050f42d9e` |
| run C0（提交前） | `corepack pnpm verify` | canonical @ `b17d92e`，16 dirty records（本提交暂存 + 重生成 STATUS） | **PASS**：指纹腿如实报告 16 records；身份腿 PASS（构建证据已绑定 `b17d92e`）；根门禁 `check_passed`、`desktopBuildEvidence: executed` | `bf7dddf2723be7ac2989f60606f3f95ac91f7b0d5b69eb3e42aa572da5fbf451` |
| run C（提交后） | `corepack pnpm desktop:build && corepack pnpm verify` | canonical @ 本提交，干净 | 记录于会话报告（无法收录进它所验证的提交） | — |

Broker 只读：`channel.status`／`balance`／`usage` 三次 HTTP 200，`keyExposed: false`（数字见
`docs/GROUND_TRUTH_STATEMENT.md` §3）。未测试：真实付费路径（零调用）、live 重启、canary、
`secret-broker:verify`。修复：F1 投影在暂存后重生成（零检查弱化）；F2 以顺序约束记录
（LIMITATIONS #172）。

### RC1 · R3-W4 自主后续准备切片（2026-08-26 凌晨 Asia/Taipei；规范检出）

| run | command | where | result | log SHA-256 |
|---|---|---|---|---|
| controller 全套 | `corepack pnpm exec vitest run`（packages/controller） | canonical | **295/295**（含新 `followup-prepare.test.ts` 8 项：注入时钟不提前触发／到期触发一次并留下完整审计链、幂等、撤销授权拒绝→治理变化后触发、约束拒绝、依赖未结算失败、三次失败隔离、策略车道；`behavioral-ci` 新钉定：服务主体仅 `preparation` 域可自主） | `39d27c86…`（runF 汇总日志） |
| api 全套 | `corepack pnpm exec vitest run`（apps/api） | canonical | **71/71**（含新 `followup-api.test.ts`：`/creator-cards` 派生 followUp、人类 standing authorization、注入时钟、`/minds-tasks/prepared` 诚实 404） | 同上 |
| scene 2 dry run | `node scripts/creator-demo-dry-run.ts --scene 2`（= `pnpm demo:scene2`） | canonical `.agent-tmp`，端口 8791，grace 3 s | `creator_dry_run_passed`，**22/22 beats**：followup_scheduled → correction → **autonomous_prepare_fired** → fire_audit_chain（service ALLOW under grant，notifyOwner）→ **agent_manifest_includes_correction**（7 条记忆含授权后纠正，0 provider posts）→ **confirm_beat_human** → **followup_refused**（newsletter，FORBIDDEN，声明约束）→ full_stop/restart → followup_state_survives_restart → result/egress/ancestry | `6fa39564…`（receipt JSON） |
| scene 1 dry run | `node scripts/creator-demo-dry-run.ts` | 同上，grace 0 | `creator_dry_run_passed`，22/22 beats（回归） | `0633b4b7…` |
| 根级测试 | `node scripts/run-root-tests.ts` | canonical | **178/178**（Seal 审查包重冻结 0.2.19 后） | `1b1b6a22…` |
| 首次 scene 2 运行（修复前） | 同 scene 2 | 同上 | **FAIL @ beat 12**：X 后续被拒绝——`action.request` 经 HTTP 无 scope → 授权落在 `/`，grant 包含失败、newsletter 约束重叠过度适用；修复：适配器声明效果 scope（`ActionAdapter.scopePath`），门在请求无显式 scope 时采用之（D-013） | 会话 scratchpad |

Seal 审查包：`apps/api/src/server.ts`、`apps/web/index.html`、`packages/controller/src/capabilities.ts`、
`packages/controller/src/proposal-gate.ts` 四个钉定文件因本切片变更而重冻结为 `0.2.19-experimental`；
Seal 本体逐字节未变；`independent_crypto_review` 仍为 `none`。未测试：live 变体（真实 Mind 结算代理准备
的清单，待 canary）；`attention` sweep 对 effect-notice 卡片的实际发射（规则派生已由 controller 测试
覆盖）；浏览器人工走查（W4 卡片状态与「审阅代理准备的清单并确认」路径由 a11y 结构测试与 dry run 的
HTTP 路径覆盖，未在浏览器中人工点击）。

