# Mind 能力缺口 → Continuum 架构映射

> status: design_map_authoritative_for_roadmap_rationale
> recorded_at: 2026-08-06（2026-08-15 更新：六合同映射中两处 followup 付费能力已由耐久任务路径建成并入册）
> source: 用户提供的 Mind 自述（七项架构性缺口），与官方 Minds 文档（Documentation / API Reference / Changelog / Client Library / CLI / Building Skills / Circles，2026-08-06 复读）交叉核对

Mind 自述了七项自身架构缺口。本文件把每一项映射到 Continuum 的对应机制，并标注该机制处于冻结实施顺序中的哪一步。这既是产品定位声明，也是后续步骤不偏航的锚：Continuum 的价值恰好是把这些缺口做成可验证的外部系统，而不是等平台内建。

| # | Mind 自述缺口 | Continuum 对应机制 | 实施位置 | 状态标签 |
|---|---|---|---|---|
| 1 | 持久上下文有限，旧内容被推出窗口，"没有真正的自动记忆" | SQLite 只追加事件权威 + Validated Extraction + 人工审批后的 Active Memory；记忆不靠上下文窗口，靠可重放事件 | Step 5—8（已完成） | `BUILD_NOW`（已建成） |
| 2 | 没有主动在场能力，两次交互之间"睡着"，不能主动发现 | Attention 规则、预算、TTL、复浮、用户关闭路径与显式 sweep 已建成；`followup` live 生成和常驻调度仍后置 | Step 11—13 + `apps/worker/` | `FOUNDATION_NOW`（规则已建，daemon 后置） |
| 3 | 垂直领域深度有上限，需要外部注入 | Grounded Recall：把审批过的领域记忆作为唯一引用集注入；平台侧 Skill 不进入权威层 | Step 9—10（已完成本地集成） | `BUILD_NOW`（本地闭环已建） |
| 4 | 没有持续运行的 watcher，自动化受限 | 注册规则的确定性 Attention sweep 已建成并由 CLI/API 显式触发；未来 Worker 只负责有界周期调度，不能自由生成 Card | Step 11 + `apps/worker/` | `FOUNDATION_NOW`（规则已建，进程后置） |
| 5 | 无法自我验证，"另一个 LLM 的视角不是 ground truth" | Controller 权威边界：Source/Quote/Offset 逐字符验证、人工审批、冲突准入、`modelConfidence` 无权重；Mind 只解释（`explainConflict`），从不裁决 | Step 7—8（已完成） | `BUILD_NOW`（已建成） |
| 6 | 实时音视频等多模态不可靠 | 不在 Continuum 当前范围。官方 `sendMessage` 支持 URL/Base64 附件与 Artifact 回传，未来可作为 Source 类型扩展；须先有证据再扩展 | 未排期 | `NOT_APPLICABLE`（本阶段） |
| 7 | 跨会话成长靠显式记录、每次由记录重建 | Capture → Evidence → Approval → Conflict/Supersession → Grounded Recall 已形成可验证、可纠正、可回放链；Reconciliation 本地半环观察原生记忆漂移 | Step 5—12 | `BUILD_NOW`（本地核心已建成） |

Mind 同时列出的"需要用户提供的东西"（明确信息、交互量、记录节奏、反馈回路、专业 Skill、时间）映射为产品层要求：

- 记录节奏 → Capture 入口、Pending Review 队列和本地 Web 审阅面（已建成；生产认证未建）；
- 反馈回路 → 人工审批、Reject 理由与 Step 8 纠正动作（KEEP / SUPERSEDE / MERGE / SPLIT）；
- 专业 Skill → 平台侧 equip（Bazaar API 已公开），Continuum 不复制该职责；
- 时间与交互量 → 事件日志天然累积，重放即重建。

本文件不新增实施范围，只固定"为什么按这个顺序建"的证据链。当前状态以
`docs/ARCHITECTURE.md`、`docs/STATUS.md` 与真实运行证据为准；任何步骤重排都必须
先更新此映射。

---

## 六合同 → 实现映射（2026-08-07 Continuity Desk 任务）

所有者提出的六份 Minds 集成合同与本仓库实现的对应关系；名称不同处以语义为准。

| 建议合同 | 实现 | 位置 | 状态 |
|---|---|---|---|
| `MindsPrincipalBinding` | `MindsPrincipalBindingSchema` + Schema v5 append-only `minds_principal_bindings`（座席、Workspace、操作者、任务别名、introduce tenet 摘要+哈希+证据等级、协议/策略/清单版本、允许出站范围；开库逐条 digest 与 supersession 链校验） | `contracts/src/minds-binding.ts`、`storage-sqlite`、CLI `binding`、`GET /api/workspaces/:id/binding`、桌面「AI 座席与授权」 | `BUILD_NOW`（已建成，live 已登记 v1） |
| `ContinuumCapabilityManifest` | 生成式注册表补齐输入/输出合同、前置状态、预期持久记录、幂等、失败恢复、`mind 可否请求`（allowedPrincipals）与推导风险等级；同一份目录驱动策略门、属性测试、生成文档与人类界面按钮自述 | `controller/src/capabilities.ts`、`GET /api/capabilities`、`docs/CAPABILITIES.md` | `BUILD_NOW`（已建成） |
| `MindIntentProposal` | `ProposalEnvelope`：人类点击、Mind 意图、Worker 发射走同一信封；requestId=幂等键、证据 Memory/Source 引用、CAS 投影游标=预期状态绑定；污点由事实重推导（riskHint 不可洗白）；不确定性/理由在任务级结构化输出（concepts 的尊重/挑战/警告、回答的 uncertainty/unsupportedClaims） | `contracts/src/proposal.ts` + 各 Provider 输出合同 | `BUILD_NOW`（既有实现，本轮补映射说明） |
| `PolicyDecision` | 四裁决 `ALLOW`(≈READ_ONLY_AUTO)/`CONFIRM_REQUIRED`(≈HUMAN_CONFIRMATION_REQUIRED)/`SIMULATION_ONLY`/`FORBIDDEN`；激活记忆/裁决冲突需 owner_human，出站走 CLI 双同意，改权限/装配 Skill/App/加入 Circle/写外部系统没有任何实现路径（结构性禁止） | `contracts/src/proposal.ts`、`controller/src/policy.ts` | `BUILD_NOW`（既有实现） |
| `ActionOutcomeReceipt` | `ExecutionReceipt` + `gate_receipts`：提案/决策/执行三段摘要绑定、批准内容哈希（渲染上下文）、附加事件清单、失败/作废结果、执行时游标；「把结果回传给 Alias 的受控反馈」已建成为耐久任务变体 `followup.operator_message`（能力 `minds.followup.operator-message`），经 `/minds-tasks/prepare → confirm` 与付费尝试上限门执行 | `contracts`、`storage-sqlite`、桌面回执区 | `BUILD_NOW`（反馈回传已建成并入册；付费仍逐次由所有者授权） |
| `ContinuityAttentionItem` | 注册规则确定性派生（review/conflict、commitment_due、simulation_ready、dangling_interaction），经门发射、预算/TTL/复浮/回流排序；卡片触发事实来自事件与规则；`followup` Alias 的草稿生成已建成为耐久任务变体 `followup.commitment_draft`（能力 `minds.followup.commitment-draft`），经 `/minds-tasks/prepare → confirm` 与付费尝试上限门执行 | `controller/src/attention-rules.ts` + 桌面「现在需要你」 | `BUILD_NOW`（followup 草稿已建成并入册；付费仍逐次由所有者授权） |

连续性原则核对：检索先于推理（先装配权限过滤的证据投影再调用 Mind）✓；模拟先于权威（Simulation/Draft → 采纳 → 人工审批）✓；错误成为持久反馈（FAILED 审计、失败回执、拒绝理由、supersession 纠正）✓；「明天继续」由事件驱动（无日历调度器；恢复来自未闭合状态/Commitment/事件链，commitment_due 卡）✓；Mind 是持续认知层而非真相库（事件日志唯一权威；原生记忆只被 Probe 观察）✓。
