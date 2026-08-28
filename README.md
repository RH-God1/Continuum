# Continuum — Persistent Creator Continuity Agent

**For a creator who works with a persistent Mind, Continuum is the memory the
Mind cannot own.** Memory lives outside the model as an append-only local
SQLite authority; the Mind can only propose. Every outbound call carries an
exact, human-confirmed manifest of which memories leave the machine — versions
and hashes, nothing else. Close the page, kill the process, restart: the tasks,
the boundaries, and the follow-up are still there. Jam vertical: **Track 2,
content repurposing across platforms** — one long-form piece becomes a LinkedIn
post and an X thread through task cards that remember your style, your rules,
and what you rejected. Colophon is the verifiable proof layer over all of it.

> **Verified release object: `rc7.2-elevation` (`984956f571f3610a23dd4876aa1eee7688d9d173`)** — the exact-tag-gated code tree (`docs/phase-h/exact-tag/rc7.2-elevation/`); it succeeds `rc7.1-elevation` (`fda92e977159e0118b12050bd9f0887330b8abba`) and `rc7-elevation` (`140dc8567f7ff52634ceb0b6c17c732cb05652f2`), both retained as history, with the English SAMPLE fixture and deterministic presentation, the scene-2 preparer authorizations in the seed, the preparer's English brief label, the empty-state copy and the project-wide "Remember this" scope fix — semantics unchanged (`docs/phase-h/PHASE_H_AMENDMENTS.md` R-H7). Commits after the tag on the default branch are governance/evidence documents only (`docs/`, `README.md`, `.gitignore`) and are not part of the verified code tree.
>
> **Never reconstruct your creative state.** Continuum preserves creator decisions across repurposing sessions, so every new platform adaptation begins with the lessons of the previous one. Minds provides the persistent agent; Continuum turns persistence into trustworthy, creator-controlled behavioral change — and proves the behavior changed (`docs/phase-h/`).

## Verify it yourself (three commands, ~60 seconds to start)

```bash
git clone <this repository> && cd <it>
corepack pnpm install
corepack pnpm verify
```

`verify` recomputes the working-tree fingerprint, checks build/installed/
runtime identity consistency, and runs the full root gate (structure, boundary,
types, every suite, smoke), printing one PASS/FAIL summary. A fresh clone runs
everything except producing desktop build evidence for a live identity it does
not have — and says so machine-readably instead of pretending. Clone under your home directory
(not `/tmp`, `/private` or `$TMPDIR`): on macOS those prefixes resolve through symlinks and the Keychain
Broker's build self-test refuses a non-canonical path, so `verify` would stop at `pnpm run build`
(`docs/LIMITATIONS.md` #178).

## Quickstart — run the three scenes (zero Minds-side cost)

```bash
corepack pnpm install
corepack pnpm -r --workspace-concurrency=1 build   # packages + apps/api (the scenes run the built API in-process)
corepack pnpm demo:scene1        # continuity: seed → airlock → confirm → settle → card opens itself → correction → full stop → restart → confirm → result + receipt → ancestry
corepack pnpm demo:scene2        # autonomy: one standing authorization → clock-fired prepare through the gate → human confirm → a refused follow-up → restart
corepack pnpm demo:scene3 -- --base http://127.0.0.1:8787 --workspace <wsp_…> --latest   # ancestry of any output on a running instance (read-only)
```

Scenes 1–2 start a throw-away dev instance on port 8791 with an in-process **deterministic engine** (disclosed in
their receipts: `zeroSpend: true`, simulated seat binding). The retained live canary evidence covers the real-Mind
draft path and two owner-confirmed sends; the standing-authorization preparation and refusal remain demonstrated by
scene 2, not by the live canary (`docs/EVIDENCE_PACKET_PUBLIC_20260826.md`). Node ≥ 24 (the scripts run as TypeScript
under Node's type stripping).

## The three requirements, demonstrated

The jam requires all three (verbatim text and the conjunctive ruling:
`docs/JAM_REQUIREMENTS_VERBATIM.md`):

| Requirement | How Continuum demonstrates it | Where to look |
|---|---|---|
| **Memory** — remembers context across sessions | Style, hard constraints, rejected patterns, project facts and open tasks are human-approved records in an append-only local authority; each paid call binds the exact records + versions disclosed | 权威记忆 panel · airlock egress manifest · `packages/storage-sqlite` |
| **Narrative continuity** — continues where it left off | The card flow continues the same long-form piece across sessions and a full restart; a correction recorded after session A is automatically part of session B's confirm-time manifest | creator cards · `scripts/creator-demo-dry-run.ts` (scripted proof incl. restart) |
| **Autonomous follow-up actions** — acts without constant reminders | When a task settles, the dependent card flips to ready **by derivation over authority** (zero human input, zero extra calls, provenance recorded, restart-proof); and under a one-time standing authorization the agent **prepares the follow-up itself at the derived due time** — context assembled from current memory, exact manifest rendered, everything gated — then stops at the human confirmation; a follow-up a declared rule forbids is refused by the gate | the X-thread card's autonomous flip · `packages/controller/src/creator-cards.ts` · the follow-up preparer · `packages/controller/src/followup-prepare.ts` · `corepack pnpm demo:scene2` |

**Governance thesis — autonomy of initiative, never autonomy of spend.**
Continuum derives when the next task becomes eligible and prepares it autonomously; the Mind drafts; you confirm anything that leaves.
One confirmed manifest permits at most one send; STARTED is durable before the
effect, and recovery after uncertainty is GET-only.

## Want to inspect the safety boundary?

Every live send passes one final choke point before the provider is contacted (`packages/controller/src/minds-task-safety.ts`): the human's exact confirmation → the credential-wide **rolling 24-hour attempted-send cap** (`maxAttemptedSendsPerWindow`; the installed instance runs with 3) → one send. At the cap the provider is **not contacted**, spend is 0, and a refusal is appended (`ROLLING_ATTEMPT_CAP`, "rolling 24-hour attempted-send cap reached") — there is no "confirm anyway", no admin bypass, no in-flow override; raising it is a configuration change by the owner for later sessions only. Automatic recovery never re-sends (GET-only history recovery). The ordinary UI names the engine as **`Engine: Minds — Live`** (Studio mode strip) and never shows a raw Mind ID; the proof drawer holds the controlled provenance. Phase H bindings and the open cap ruling: `docs/phase-h/INTERIM_CHECKPOINT.md` §7.

## Architecture in 90 seconds

One local process, no cloud: a **127.0.0.1 API** serves a single-file web
surface. The **SQLite append-only event log** is the only memory authority
(projections rebuild from it; a repo-external journal anchor detects head
rollback). Models — persistent Minds via a Keychain-holding native **Broker**
(the API process never sees a credential), or a labeled zero-spend stub — only
produce **proposals**; a human gate turns proposals into authority. Paid work
travels one durable protocol: prepare (zero writes) → exact confirm → an
in-process **Runner** with at-most-once send and crash-safe recovery →
settlement → readable results with their egress receipts. `Colophon` renders
the machine-verifiable contribution lineage — including what was never shared.


## Runnable scenes (a reviewer runs what the video shows)

| scene | command | what it executes | engine |
|---|---|---|---|
| 1 · continuity | `corepack pnpm demo:scene1` | seed → airlock → exact confirm → settle → the dependent card opens itself (derived) → correction → **full stop → restart** → card still ready, correction in the manifest → confirm → result + egress receipt → credits → one-command ancestry; prints a machine-readable receipt (`creator_dry_run_passed`, 22 beats) | deterministic in-process engine on a dev instance, **disclosed** (`zeroSpend: true`; the seat binding declares itself simulated) |
| 2 · autonomy with confirm + refusal | `corepack pnpm demo:scene2` | the human authorizes the follow-up **once, in advance** (an ordinary confirmed `action.request`) → LinkedIn settles → the follow-up preparer (a delegated service principal) fires at the **derived** due time and prepares the X thread through the same gate **from current authority** (a correction recorded after the authorization is in its manifest; STARTED-before-effect, independent read-back) → the human confirms the agent's manifest (the only step that could spend) → the newsletter follow-up is **refused** by a declared constraint → full stop → restart: every follow-up state is derived, nothing was scheduled in memory; `creator_dry_run_passed`, scene 2 | deterministic in-process engine, **disclosed**; scene 2 stays removable at the cut checkpoint |
| 3 · ancestry | `corepack pnpm demo:scene3 -- --base http://127.0.0.1:8787 --workspace <wsp_…> --latest` (or `--action <acn_…>`, `--json`) | given any output ID: the open-task intent, exactly which memories left (versions + record hashes), payload/manifest hashes, the gate verdict and the human confirmation receipt, the single send and settlement, the stored result, **what never left**, and the seat binding (simulated or live) — seven read-only GETs, zero writes | whatever instance answers; the report says which |

On 2026-08-26 the live creation canary completed with a real Mind: two owner-confirmed sends both settled through GET-only history recovery, and the dependent X-thread card became ready by derivation with zero additional call (`docs/EVIDENCE_PACKET_PUBLIC_20260826.md`). The standing-authorization preparer and refusal remain deterministic scene evidence; scene commands never spend.

---

以下为完整中文深度文档（历史演进、能力边界、验证入口与阅读顺序）。

Continuum 是一个完全独立的连续性记忆产品。它以模型外、只追加的 SQLite
事件日志作为记忆权威，以严格合同、人工审批、证据绑定和可验证回执约束
Minds 或其他生成主体。ADR-004 规定本产品与任何前身项目零关系；
`verify:boundary` 在机器门禁中强制该边界。

## 当前状态

`COLOPHON_MVP_LOCAL_OPERABLE` + `COLOPHON_SEAL_ASSURANCE_V0_2_LOCAL_OPERABLE` +
`VERIFIABLE_AGENCY_SLICE_LOCAL_OPERABLE` +
`MINDS_DURABLE_TASK_PATH_LANDED_FIRST_PAID_DELIVERY_LIVE_PATH_PROBED_20260815`（此前状态
`BAZAAR_TRUST_LENS_V0_1_LOCAL_OPERABLE`、`CONTINUITY_DESK_LANDED` 与
`DESKTOP_SLICE_LANDED_LIVE_RECALL_REVERIFIED` 全部保持）

本轮刻意**不**使用 `LANDED`：该阶段没有部署验证，行动平面只有一个本机适配器，
常驻 Worker 没有守护、重启策略或告警。按 `docs/INVARIANTS.md` 的事实等级，
`LOCAL_OPERABLE` 是当前证据支持的最高等级。

当前代码已经形成可在本机运行和重启恢复的产品切片。当前唯一参赛产品主线是
`Continuum Colophon — Verifiable Lineage for Persistent Minds`；Contribution Airlock
是它的内嵌内核，不是第二个产品：

- Continuum Colophon：Creator 用 Contribution Capsule 明确允许任务、最小上下文、
  排除项和 Context Lease；每次人工交接、观察到的贡献、Artifact 派生、人类审批、
  争议、外部发布记录、边界复核与零上下文 recall 核对进入模型外只追加谱系；
  产品只声明 `Machine-verifiable Observed Contribution Lineage`，不认证法律作者身份；
- Colophon Seal 实验 Trust Core：项目所有者已决定用交易对手共同确认、独立透明度锚、
  Supersession/Status 和独立 Trusted Verifier 替换面向外部的运营方中心信任核心，
  同时保留 Claim Compiler、Proof Airlock、Audience Binding、泄漏报告与 Non-claims。
  当前已按 ADR-010/ADR-011 实现实验 JSON/Ed25519 Profile、A/N/D/T 正交保证、
  k-of-n Non-equivocation Receipt、Reject Coverage Matrix、朴素 Oracle、P1—P8、
  离线 CLI、Schema v11 只追加验证记录、Schema v12 Anchor 准入、Proposal Gate、API 与
  Web Seal Laboratory；
  它们可在本地真实运行，当前为 D2/T0、`independent_crypto_review=none`、
  `production_security_approval=false`。该 Profile 不是 WebAuthn/COSE/SCITT，现有
  Gate/Journal Anchor 也不能冒充交易对手共同签名或独立 Transparency Receipt；
- Policy-constrained Context Minimization：父→子 Capsule 的非公开 creator context
  只能保留原摘要或带排除理由地减少，不能新增、变形或复活；Controller 在可复制
  预览形成前检查，重放时再次检查；
- 诚实的人工交接边界：本轮没有自动发送 Capsule。Disclosure Receipt 固定记录
  `retention_status=provider_unknown`、`propagation_status=unknown`、
  `lease_enforcement=not_enforceable_externally`；Mind 输出与 recall 只记为
  `operator_attested`，没有伪装成第一方 Adapter 实际观察；

- 第一方 Memory Kernel：严格 Plain JSON、Canonical JSON、SHA-256、只追加事件链；
- Zod 合同与 Memory Domain：Source、Proposal、Evidence、Memory、Grounding、
  Simulation、Commitment、Conflict 与 Reconciliation；
- SQLite Schema v14：权威事件、投影重放、Minds 审计、Grounded 回执、Gate
  回执、模拟、注意力事件、可信时钟限速账本、不可变实例身份，以及与
  `COMPLETED explanation` 审计原子配对的只追加 Personal Trust Lens 解释记录；
  v9 将可重建的 agency 最新态投影主键收窄到 Workspace，避免跨 Workspace
  存在性泄露；v10 增加 `colophon_lineage_events` 只追加权威、可重建
  `colophon_projects` 投影，以及与成功 Gate Receipt 的精确批次配对校验；v11 新增
  `colophon_seal_verifications` 只追加验证观察，保存 Bundle/报告与外部 Trust Store
  身份摘要，不把结果升级成项目真相；v12 新增外部 Journal Anchor 绑定的只追加
  准入记录，数据库一旦显式绑定就不能在省略 Anchor 时继续写入；v13 新增独立于
  Minds 座席的 Workspace 操作者只追加绑定链，并收紧可重建 agency 投影的状态约束；
  v14 新增耐久 Minds 任务四表（不可变 Preparation、append-only 控制事件、终态
  通知 outbox、操作性结果）与 durable-task creation 的 impact-lineage 开库
  不变量，保留 v13 兼容读并提供显式 v13→v14 迁移；
- 仓库外日志头锚点：真实本地库已绑定到
  `/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite`，
  每次最外层权威事务与锚点在同一 SQLite 事务边界内推进；
- Controller：Capture-to-Memory、人工审阅、冲突裁决、Grounded Recall、
  Continue Work、注意力台、本地采纳、真实调用门禁；
- 第一方 Minds HTTP Transport 与 Adapter：严格协议解析、只读 Mind 清单／详情／
  余额健康检查、出站批准、预算与 Kill Switch、AbortSignal 传播、历史水位线、
  回声防误归因以及错误对象降敏；
- Bazaar Trust Lens v0.1：无 Key 的公开 Bazaar `search`／`inspect`、六维能力暴露、
  Blast Radius、六类保守 signals、Observed／Inferred／Unknown 证据账本、稳定
  observable-surface fingerprint、本地报告 delta，以及无脚本/无外部资源的独立
  HTML 报告；它不 Equip、不批准能力，也不是安全认证；
- Personal Trust Lens：在上述确定性报告之后，由所有者选择同 Workspace 的 active
  human-approved 记忆和本次临时陈述；付费解释经耐久 Minds 任务两步完成——
  `/minds-tasks/prepare` 展示精确出站清单与摘要，`/minds-tasks/confirm` 回显四个
  摘要 + `authorityHead` + 单次 token 后，由 API 内 Runner 执行**应用侧至多一次**
  （at-most-once，可能为零）的 `message.send`：一条 Action 只能落一条 STARTED
  （`beginConfirmedMindsTaskAttempt` 的 CAS + `attemptNumber=1`），STARTED 之后
  永不重发 POST，任何异常一律进入 `completion_unknown` 并只以 GET-only 恢复归属；
  发送窗口耗尽即零发送终态 `dispatch_expired`。结果进入 Task Inbox，已结算任务可在
  收件箱内直接读回完整结果。结构化 Mind 结果只引用
  已发送 evidence/context，作为非权威解释原子入库并按 requestId 回放；不 Equip、
  不审批记忆、不改变确定性报告；
- 127.0.0.1 API 与无外部依赖 Web 产品面：Host/Origin/JSON 媒体类型防护，
  所有权威写入仍经过 Proposal Gate；状态响应不含数据库／锚点绝对路径；公开
  Trust Lens 无 Key 可用；Ask Mind 面板不再按 Key 配置隐藏，可用性在 prepare 时
  发现（缺 Mind／操作者／Broker 等前置时以诚实的 503 code 说明）；
  Colophon 的准备缓存有界且只驻留进程内，执行时重验 Workspace、展示摘要、
  确认期限和权威状态切片；
- 用量与原生记忆置换对账的本地半环；
- 桌面启动器 `Continuum.app`（`apps/desktop` + `scripts/build-desktop-app.ts`）：
  指向规范仓库的薄壳，从非秘密身份记录读取配置，启动／打开／优雅停止本地
  产品面；不接触 API Key，不复制仓库或数据库；
- Agent-opaque Keychain API Channel（`apps/secret-broker` + ADR-007）：Codex 与
  Claude Code 通过同一个无 Key MCP 选择编译期 provider/operation，由原生
  Broker 从 Keychain 读 Key 并完成 API 调用；Agent 不能指定任意路由或得到
  Key。当前 provider 为 Minds：六项固定只读 GET 与两项受短期、参数摘要绑定票据
  约束的 `conversation.create`／`message.send`；读／外部效果通道互不借用。Equip、
  Circle、账户权限、付款、充值和任意消息仍不存在。Shell 的 `minds` 兼容入口只经
  同一 Broker 执行只读命令，不向父 Shell 或任意子进程注入 Key；
- 可验证智能体层（v6）：意图、约束、决策、目标／任务、授权、能力缺口、修复提案
  以只追加 `agency_events` 记录并投影为最新快照；约束图按 scope／主体／能力前缀
  解析且只能收紧裁决；上下文编译器把被排除的记录连同原因一起返回；计划的
  `done_verified` 在合同层就必须绑定验证记录；
- 行动平面（v6）：`action.request` 占用 effectKey，`export.continuity.brief` 产生
  真实本机效果并按「尝试先于效果 → 执行 → 独立读回 → 结算与观察同事务」四步落地；
  超时结算为 `completion_unknown` 而非失败；读回不一致的成功声明被拒绝；
- 影响图与修复引擎：纠正沿已登记依赖边传播，保留到每个受影响项的路径，已执行
  效果只标记为需要所有者决定的修复候选，永不自动改动；
- 双向能力可靠性：拒绝、作废与未执行的确认与失败同等计数，样本不足时明确拒绝
  下结论；
- 常驻扫描进程（`apps/worker`）：确定性 pass、latch 停止、最小间隔、错误上报，
  具备真实进程入口与 SIGTERM 优雅退出（`corepack pnpm worker:start`）；
- 恢复路径：`action.reconcile` 按真实世界状态结算未确定的动作，
  `action.compensate` 以「目标不再匹配原始预期」证明撤销确实发生；
- 获取与批评：能力获取止于适配器提案（运行期不自我扩展注册表），
  独立批评器输出五种裁决且恒不自称独立审查；
- Creator Colophon Page + Continuity Desk（`apps/web`）：首屏是纸张、墨色与朱红
  印记的创作谱系面，使用真实同源 API 完成项目、Capsule、贡献、审批、边界、争议、
  发布观察与 recall 核对；原有事件/意图驱动的连续性工作台继续保留——「现在需要你」
  卡片流（触发原因、涉及记忆与证据、动作后果、事后回执）、模拟空间、权威
  记忆、AI 座席授权面板与审计轨迹；按钮自述来自与 Mind 座席共用的能力目录
  （`GET /api/capabilities`，风险等级由注册表推导）；
- Schema v5 持久 `MindsPrincipalBinding`：座席 ↔ Workspace ↔ 操作者、任务
  别名、introduce tenet 摘要与哈希（证据等级如实区分 audited/attested）、
  协议/策略/清单版本与允许出站范围；CLI `binding` 登记与展示，开库校验
  supersession 链。六合同映射见 `docs/CAPABILITY_GAP_MAP.md`。

本轮修复后，Gate 会把 Proposal、Decision、Execution 的精确输入摘要相互绑定，
执行时重新推导证据污点；审阅／冲突的权威事件与成功回执在同一事务提交；
Worker 只能发出注册规则确定性派生的卡片；Workspace 隔离同时覆盖召回、重放、
延续和采纳。当前测试数量和结构路径以机器生成的 `docs/STATUS.md` 为准。

## 能力边界

以下结论必须严格区分：

- `COLOPHON_MVP_LOCAL_OPERABLE`：contracts、Airlock、Schema v10、Gate、API 与
  Creator Web surface 已接入真实本地路径；隔离浏览器验证走完创建→人工交接回执→
  贡献/派生→审批→边界暂停/复核→发布观察→recall→争议，并完成移动端与 a11y 检查；
  本轮 live Minds 调用、Cognition 消耗和外部发布均为 0；
- `COLOPHON_SEAL_EXPERIMENTAL_LOCAL_OPERABLE`：严格纯数据 Bundle、分离 Trust Store、
  角色感知 A0—A4、N0—N3、D2/T0、Checkpoint/Merkle、签名 Receipt/Status、
  Reject Coverage Matrix、Oracle/属性/fuzz、离线 CLI、Gate/API/Web 与 Schema v12
  路径已本地实现并回归（Seal 记录始于 v11，Anchor 准入为 v12）；它不代表真实交易对手签名、现实外部 Witness/Monitor、
  WebAuthn/COSE/SCITT 合规、独立审查、生产安全批准或部署；

- `OPERABLE_LOCAL_SLICE`：本地 API/Web、SQLite 重放、stub Continue Work 和人工
  审阅路径可运行并有集成测试；桌面启动器完成真实启动→探测→优雅停止循环；
- `LIVE_CONTRACT_VERIFIED_ONCE`：2026-08-06 曾在用户明确授权下完成一次极小
  范围的真实 Minds capture／审批／grounded recall 闭环；
- `AGENCY_LOCAL_VERIFIED`：2026-08-08 的可验证智能体层有本机自动化证据——
  根级门禁全部通过（数量见 `docs/STATUS.md`），含一次真实本机文件导出并由独立读回路径复验；v5→v6 迁移已先在隔离副本演练、
  再在**真实 live 库**上有人值守执行并复验（完整性与锚点 verified，8 条权威事件
  不变）；本轮**没有**发生任何付费 Minds 调用；
- `BAZAAR_TRUST_LENS_READONLY_LIVE_VERIFIED`：2026-08-08 在显式移除 Key 环境变量后，
  对公开 Bazaar 的 Gmail 完整版、Gmail 只读版与一个 Skill 执行真实 GET；完整版
  如实暴露 list 60／detail 30 的矛盾，只读版没有观察到写／删／外发，缺工具表面的
  Skill 返回 `INDETERMINATE`。这不是运行时行为、OAuth scope 或安全验证；
- `PERSONAL_TRUST_LENS_PUBLIC_RUNTIME_VERIFIED`：真实 live Schema v7→v8 纯追加迁移、
  座席绑定 v1→v2（新增 `explanation` 授权）、DB/Anchor 成对重开以及本地 Web 的
  搜索→真实公开候选→六维报告→选择一条 active human-approved 记忆→prepare 均已
  实际运行。Animoca Minds Auth 的 135/9 工具矛盾和通用 `ExecuteAction` 使首版分类
  缺陷暴露并已修正。2026-08-11 又把生产 API 接到无 Key 原生 Broker，加入独立
  Workspace 操作者、座席、持久 STARTED、预算、双摘要/单次 token 和执行期 context
  守卫；API 进程会删除旧 Key 环境变量。所有者已于 2026-08-14 在 macOS
  SecurityAgent 原生批准当前 Broker 签名的 Keychain read ACL，`secret-broker:verify`
  以 problems 0 通过；live explanation 记录与 Cognition 消耗均已非零（证据见
  `docs/CLAIMS.md` 的 2026-08-11 与 2026-08-15 两节）；
- `LIVE_RECALL_REVERIFIED_POST_FIX`：2026-08-07 晚，在所有者按
  doctor→consent 顺序的明确授权下，修复后的发送路径完成第二次窄范围付费
  闭环（单次 grounded recall）：出站清单以当轮 payload SHA-256 绑定双同意，
  Mind 引用恰好一条注入记忆并如实标注未覆盖部分，回执与审计在库内 2/2
  配对，锚点复验通过，约消耗 2.90 Cognition；capture／continue-work／
  introduce 的付费路径未在本轮重发；
- `NOT_DEPLOYED`：没有生产部署、持久卷、远程认证、多进程写入或发布证据；
- `INDEPENDENT_REVIEW_NOT_PERFORMED`：本轮是同一执行主体的实现与自审查，
  不是第三方安全或发布认证。

2026-08-07 白天曾执行 GET-only 复验（官方清单成功、官方 doctor 构建服务探测
未通过、Adapter 三项只读全部成功）。晚间桌面落地任务另发现并修复：纯
corepack 环境下门禁静默死亡（嵌套 pnpm ENOENT 且 spawn 错误未上报）与
`/api/status` 泄露锚点绝对路径两项缺陷；并观测到平台边缘间歇 `ECONNRESET`，
Transport 为幂等 GET 增加单次有界连接重试（POST 明确排除以防重复计费）。
认证材料始终未进入仓库、数据库或应用输出。常驻 Worker 调度形态、followup
的 live 生成以及生产部署仍未实现。

## 验证入口

```bash
corepack pnpm check
corepack pnpm status:generate
corepack pnpm docs:capabilities
corepack pnpm secret-broker:build
corepack pnpm secret-broker:verify
corepack pnpm --filter @continuum/bazaar-trust-lens build
node packages/bazaar-trust-lens/dist/src/cli.js search gmail --kind all
```

桌面应用构建与安装（薄壳启动器，详见 `apps/desktop/README.md`）：

```bash
corepack pnpm desktop:build
corepack pnpm desktop:install   # 复制到 ~/Desktop/Continuum.app
```

`pnpm check` 依次验证结构清单、Git／仓库边界、根级负向测试，以及每个实现包的
类型检查、测试和构建。根级 runner 先把 `tests/*.test.ts` 发现结果解析为具体文件
列表，空目录失败关闭，不把可能零匹配的 shell 通配符当成成功。

真实数据库的锚点只读复验：

```bash
CONTINUUM_DB_PATH=/absolute/path/to/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/path/to/continuum-anchor.sqlite \
pnpm journal-anchor:verify
```

## 阅读顺序

1. `AGENTS.md`
2. `PROJECT_STRUCTURE.md`
3. `docs/ARCHITECTURE.md`
4. `docs/INVARIANTS.md`
5. `docs/adr/ADR-004-total-severance.md`
6. `docs/adr/ADR-008-continuum-colophon.md`
7. `docs/adr/ADR-009-colophon-seal-trust-core.md`
8. `docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md`
9. `docs/COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md`
10. `docs/COLOPHON_TRACEABILITY.md`
11. `docs/adr/ADR-005-bazaar-trust-lens-boundary.md`
12. `docs/MINDS_PROTOCOL.md`
13. `docs/CLAIMS.md`
14. `docs/LIMITATIONS.md`
15. `docs/IDEA_PROVENANCE.md`
16. `docs/TEST_REPORT.md`

执行权威与决策记录（2026-08-26 起）：`docs/EXECUTION_PLAN_R3.md`（Moon 签发的合并执行计划，唯一约束权威；
`docs/EXECUTION_PLAN_R2.1.md` 已标注 SUPERSEDED，仅作历史）、`DECISIONS.md`（决策与 D1/D2/D3 偏离分类，Moon 裁定带署名）、
`BACKLOG.md`（延期项）、`docs/JAM-RULES.md`（比赛规则的仓库内权威，表头待 Moon 签署）、
`docs/GROUND_TRUTH_STATEMENT.md`（R2.1 W0 事实陈述）。`docs/CLAUDE_CODE_WORK_ORDER.md` 已标注
SUPERSEDED，仅作 RC1 历史记录。
