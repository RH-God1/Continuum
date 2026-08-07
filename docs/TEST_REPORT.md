# Continuum Test Report

> status: VERIFIABLE_AGENCY_SLICE_LOCAL_OPERABLE
> recorded_at: 2026-08-08（可验证智能体阶段）
> environment: macOS 26.3, Node v24.16.0, corepack pnpm 11.9.0（本机无独立 pnpm）
> repository: `main@7aeeba6` + 本任务收尾提交
> task: CONTINUUM-AGENCY-20260808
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
- `CapabilityReliability.userCorrections` 恒为 0（缺少数据源，不代表未发生纠正）；
- 影响图只含被显式声明的边（声明证据边、目标→意图、任务→目标、动作→任务/目标），
  修复提案覆盖范围以此为限并在截断时上报；
- `beginActionAttempt` 不校验 `proposalId` 对应真实提案（此时回执尚不存在）；
  伪造的尝试会以未结算动作出现，可由 `reconcileAction` 清除；
- `requireSuccessfulReceipt` 只校验回执存在且成功，不校验其对应同一能力。
