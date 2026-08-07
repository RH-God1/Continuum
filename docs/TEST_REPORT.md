# Continuum Test Report

> status: VERIFIABLE_AGENCY_SLICE_LANDED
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

结果：退出码 0；正式结构路径 203；根级测试 21 + 包级
23+53+14+49+61+23+113+10+6+16 = 368，总计 **389 项全部通过**。机器投影见
`docs/STATUS.md`（由 `pnpm status:generate` 在收尾时重新生成）。

对比继承树：281 → 389（新增 108 项）。新增覆盖分布：

| suite | 新增 | 覆盖 |
|---|---|---|
| `@continuum/contracts` | +30 | agency 合同正负边界 |
| `@continuum/storage-sqlite` | +11 | v6 提交、状态机、投影重建、篡改拒绝 |
| `@continuum/agency` | +23 | 约束图、上下文编译、计划、授权、影响、可靠性 |
| `@continuum/controller` | +37 | 行动平面 18 项 + 行为回归 16 项 + 声明碰撞 |
| `@continuum/worker` | +6 | 有界扫描器 |
| `@continuum/api` | +4 | HTTP 端到端智能体回路 |

## 2. 本任务发现并修复的缺陷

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
- 常驻 Worker 只有扫描逻辑的单元证据，没有进程管理、开机自启或告警；
- 未做突然断电、磁盘写缓存失效、文件系统损坏、跨进程并发或部署重挂载测试；
- `CapabilityReliability.userCorrections` 恒为 0（缺少数据源，不代表未发生纠正）；
- 影响图只含被显式声明的边，修复提案覆盖范围以此为限并在截断时上报。
