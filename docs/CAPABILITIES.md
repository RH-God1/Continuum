# Continuum Capabilities

> GENERATED — do not edit. Source: `packages/controller/src/capabilities.ts`.
> Regenerate with `pnpm docs:capabilities` after changing the registry.
> manifest version: `continuum.capabilities.v1`

同一注册表同时驱动策略引擎的 gate 表、按能力展开的属性测试、生成文档与
人类界面的按钮自述（`GET /api/capabilities`）——人类前端与 Mind 座席读取
同一份目录并走同一道门（ADR-002：生成式清单）。裁决线格式为 ALLOW /
CONFIRM_REQUIRED / SIMULATION_ONLY / FORBIDDEN，由 效果域 × 所需批准者 ×
可逆性 三条正交轴推导，污点封顶后附带义务；正式风险等级由同一注册表推导，
任何调用方的 riskHint 都不进入决策。

| capability | risk | effect domain | reversibility | approver | principals | taint cap | decision TTL | rate/day | dispatch |
|---|---|---|---|---|---|---|---|---|---|
| `memory.review.approve` | high | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `memory.review.reject` | high | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `memory.retract` | high | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `conflict.resolve` | high | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `source.capture` | high | external_egress | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | deferred-action |
| `recall.answer` | high | external_egress | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | deferred-action |
| `minds.creation.continue-work` | high | external_egress | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | deferred-action |
| `minds.explanation.personal-trust-lens` | high | external_egress | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | deferred-action |
| `minds.explanation.memory-conflict` | high | external_egress | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | deferred-action |
| `minds.followup.operator-message` | high | external_egress | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | deferred-action |
| `minds.followup.commitment-draft` | high | external_egress | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | deferred-action |
| `minds.probe.native-recall` | high | external_egress | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | deferred-action |
| `simulation.continue` | low | simulation | reversible | none | human, mind | — | 15m | 64 | gate |
| `memory.note.capture` | high | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `simulation.promote` | high | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `attention.emit` | low | attention | reversible | none | worker | SIMULATION_ONLY | 15m | 7 | gate |
| `attention.effectnotice.emit` | low | attention | reversible | none | worker | SIMULATION_ONLY | 15m | — | gate |
| `attention.dismiss` | low | attention | reversible | none | human | — | 15m | — | gate |
| `attention.view` | low | attention | reversible | none | human | — | 15m | — | gate |
| `colophon.project.create` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.capsule.disclose` | high | lineage_authority | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.contribution.record` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.project.approve` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.project.dispute` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.project.dispute.resolve` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.project.publish` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.boundary.change` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.boundary.resolve` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.recall.reconcile` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `colophon.seal.import` | high | lineage_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `agency.declare` | medium | agency_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `agency.repair.propose` | low | agency_authority | reversible | none | human, service | CONFIRM_REQUIRED | 15m | 32 | gate |
| `action.request` | medium | agency_authority | reversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `action.cancel` | medium | agency_authority | reversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `action.reconcile` | medium | agency_authority | reversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `action.compensate` | medium | local_effect | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | 24 | gate |
| `export.continuity.brief` | medium | local_effect | compensable | owner_human | human, mind, service | CONFIRM_REQUIRED | 15m | 24 | gate |
| `creation.followup.prepare` | low | preparation | compensable | none | service, human | CONFIRM_REQUIRED | 15m | 24 | gate |

## `memory.review.approve` — 批准候选记忆

把 pending_review/conflicted 候选提升为权威 Active 记忆（经冲突准入）。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileReview — { memoryId, expectedVersion, action: "APPROVE", rationale }
- 输出合同：ExecutionReceipt + 更新后的 MemoryRecord（active）
- 前置状态：候选处于 pending_review/conflicted；expectedVersion 与当前版本一致；确认哈希等于服务端渲染的展示摘要
- 预期持久记录：memory_events：审阅批准事件批（含冲突准入结果）；gate_receipts：confirmed_executed
- 幂等规则：提案身份由 workspace+requestId 确定；版本漂移以 void_stale 作废。门本身没有 requestId 重放分支：重复提交会产生第二份回执，由 expectedVersion 与 CAS 切片阻止重复生效
- 失败与恢复：效果与成功回执同事务——失败只追加失败回执，不留半个权威事件；重新加载候选后重试
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `memory.review.reject` — 拒绝候选记忆

把候选记忆置为 rejected 终态。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileReview — { memoryId, expectedVersion, action: "REJECT", rationale }
- 输出合同：ExecutionReceipt + 更新后的 MemoryRecord（rejected）
- 前置状态：候选处于 pending_review/conflicted；expectedVersion 与当前版本一致；确认哈希等于服务端渲染的展示摘要
- 预期持久记录：memory_events：审阅拒绝事件；gate_receipts：confirmed_executed
- 幂等规则：提案身份由 workspace+requestId 确定；版本漂移以 void_stale 作废。门本身没有 requestId 重放分支：重复提交会产生第二份回执，由 expectedVersion 与 CAS 切片阻止重复生效
- 失败与恢复：同审阅批准：失败零权威事件，仅失败回执
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `memory.retract` — 撤回权威记忆

由 Workspace 所有者把 Active 权威记忆置为 retracted 终态。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileReview — { memoryId, expectedVersion, action: "RETRACT", rationale }
- 输出合同：ExecutionReceipt + 更新后的 MemoryRecord（retracted）
- 前置状态：记忆处于 active；expectedVersion 与当前版本一致；确认哈希等于服务端渲染的展示摘要
- 预期持久记录：memory_events：MEMORY_RETRACTED；gate_receipts：confirmed_executed
- 幂等规则：提案身份由 workspace+requestId 确定；版本漂移以 void_stale 作废；同一 requestId 的控制器操作可安全重放
- 失败与恢复：撤回事件与成功回执同事务；失败只追加失败回执，原 Active 记忆保持不变
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `conflict.resolve` — 裁决冲突集

KEEP / SUPERSEDE / MERGE / SPLIT 四种人工整组裁决。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileResolution — { conflictIds, outcome: KEEP|SUPERSEDE|MERGE|SPLIT, … }
- 输出合同：ExecutionReceipt + 裁决后的记忆状态（supersession 链）
- 前置状态：冲突集开放且整组一致；裁决输入与当前冲突投影一致
- 预期持久记录：memory_events：裁决事件批；gate_receipts：confirmed_executed
- 幂等规则：提案身份由 workspace+requestId 确定；门没有 requestId 重放分支，重复提交由冲突集状态与 CAS 切片阻止重复生效
- 失败与恢复：原子批：失败零事件；纠正永远以新的关联事件表达，不改写历史
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `source.capture` — 抓取来源并提取候选

把 SourceEvent 出站给 Mind 提取记忆候选；出站批准绑定精确 Payload。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：CaptureToMemoryController.capture — { workspaceId, rawText, sourceType, egress 批准（绑定 payload 哈希）}
- 输出合同：ValidatedExtraction + pending_review 候选记忆
- 前置状态：双同意（Cognition 消耗 + 出站批准）；无未确认的悬空 STARTED；每日上限有余量
- 预期持久记录：source_events + memory_events：候选批；mind_audit_events：STARTED/COMPLETED；validated_extractions（与 COMPLETED 同事务配对）
- 幂等规则：同 requestId 不重复抓取；COMPLETED 与提取物原子配对
- 失败与恢复：STARTED 后绝不自动重发 POST；不确定结果进入 completion_unknown，由 Task Inbox 仅用 GET 恢复。
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `recall.answer` — 有依据回答

把已验证记忆投影出站给 Mind 生成 Nonce 绑定的有依据回答。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：GroundedRecallController.answerGrounded — { workspaceId, question, scopePath? }
- 输出合同：GroundedAnswer（引用、不确定性、未支持断言）+ GroundedContextReceipt
- 前置状态：权限过滤后的证据投影可装配（为空则本地弃答，零消耗）；双同意且出站清单哈希被当轮批准
- 预期持久记录：grounded_receipts；mind_audit_events：STARTED/COMPLETED
- 幂等规则：同 requestId 精确重放已存回答，不再出站
- 失败与恢复：STARTED 后绝不自动重发 POST；不确定结果进入 completion_unknown，由 Task Inbox 仅用 GET 恢复。
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `minds.creation.continue-work` — Minds 创作延续

确认精确上下文后创建一个可恢复的付费创作任务。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ConfirmedMindsTaskPreparation — creation.continue_work
- 输出合同：MindsOperationalResult + Action settlement + notification event
- 前置状态：精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送
- 预期持久记录：action_events；mind_audit_events；minds_operational_results；minds_task_notification_events
- 幂等规则：taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复
- 失败与恢复：非幂等 POST 不重试；未知完成状态留在 Task Inbox
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `minds.explanation.personal-trust-lens` — Minds 个人信任解释

确认精确证据后生成个人信任解释，并以任务方式恢复。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ConfirmedMindsTaskPreparation — explanation.personal_trust_lens
- 输出合同：Trust Lens explanation + Action settlement + notification event
- 前置状态：精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送
- 预期持久记录：action_events；mind_audit_events；trust_lens_explanations；minds_task_notification_events
- 幂等规则：taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复
- 失败与恢复：非幂等 POST 不重试；未知完成状态留在 Task Inbox
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `minds.explanation.memory-conflict` — Minds 记忆冲突解释

在不代替所有者裁决的前提下解释一组记忆冲突。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ConfirmedMindsTaskPreparation — explanation.memory_conflict
- 输出合同：Non-authoritative explanation + Action settlement + notification event
- 前置状态：精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送
- 预期持久记录：action_events；mind_audit_events；minds_operational_results；minds_task_notification_events
- 幂等规则：taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复
- 失败与恢复：非幂等 POST 不重试；未知完成状态留在 Task Inbox
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `minds.followup.operator-message` — Minds 操作者消息草稿

生成给操作者审阅的后续消息，不自行发送给第三方。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ConfirmedMindsTaskPreparation — followup.operator_message
- 输出合同：Non-authoritative draft + Action settlement + notification event
- 前置状态：精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送
- 预期持久记录：action_events；mind_audit_events；minds_operational_results；minds_task_notification_events
- 幂等规则：taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复
- 失败与恢复：非幂等 POST 不重试；未知完成状态留在 Task Inbox
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `minds.followup.commitment-draft` — Minds 承诺跟进草稿

按已确认承诺生成可审阅草稿，不产生外部发送效果。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ConfirmedMindsTaskPreparation — followup.commitment_draft
- 输出合同：Non-authoritative draft + Action settlement + notification event
- 前置状态：精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送
- 预期持久记录：action_events；mind_audit_events；minds_operational_results；minds_task_notification_events
- 幂等规则：taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复
- 失败与恢复：非幂等 POST 不重试；未知完成状态留在 Task Inbox
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `minds.probe.native-recall` — Minds 原生回忆探针

发送不注入 verified memory 的隔离探针，并记录非权威观察。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ConfirmedMindsTaskPreparation — probe.native_recall
- 输出合同：MindsOperationalResult + Action settlement + notification event
- 前置状态：精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送
- 预期持久记录：action_events；mind_audit_events；minds_operational_results；minds_task_notification_events
- 幂等规则：taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复
- 失败与恢复：非幂等 POST 不重试；未知完成状态留在 Task Inbox
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `simulation.continue` — 创作延续（Simulation）

Step 10：在模拟空间生成延续草稿；永不触及权威记忆。

- 风险等级：low（由效果域/可逆性/批准者推导）
- 输入合同：ContinueWorkController.continueWork — { brief, scopePath, principal(stub/mind) }
- 输出合同：SimulationRecord（三个 concept，各自声明尊重/挑战的记忆）+ simulated 回执
- 前置状态：Workspace 存在；创作切片 CAS 新鲜；provider=mind 时需 CLI 双同意
- 预期持久记录：simulation_records；gate_receipts：simulated；provider=mind 时 mind_audit_events：STARTED/COMPLETED
- 幂等规则：同 workspace+requestId 命中重放，返回既有记录
- 失败与恢复：失败不产生记录；stub 零成本重试，live 重试重新计费
- 义务：决策 TTL 15 分钟；每日上限 64
- 污点：不敏感（本能力不消费证据内容）

## `memory.note.capture` — 记录一条候选记忆

所有者在工作台直接写下一条记忆：本机、零 Cognition、无第三方；进入 pending_review，仍需另一轮人工审批。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileNoteCapture — { subject, claim, type, scopePath, note }
- 输出合同：四事件原子批 + pending_review 候选（写下不等于相信）
- 前置状态：确认哈希等于服务端渲染的这条笔记原文；同 scope 同 subject 的冲突键会与既有记忆碰撞并进入冲突裁决
- 预期持久记录：memory_events：manual source + proposed + evidence_bound + pending_review；gate_receipts：confirmed_executed
- 幂等规则：确定性记忆身份来自 workspace + 内容：同一条笔记重复提交命中重放，零新事件
- 失败与恢复：原子批：要么四事件全部落地，要么零事件
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `simulation.promote` — 采纳模拟概念为候选记忆

Step 12：把一个明确选择的模拟概念送入 evidence_bound → pending_review；不直接取得权威状态。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileSimulationPromotion — { simulationId, conceptIndex: 0..2 }
- 输出合同：四事件原子批 + pending_review 候选（仍需另一轮人工审阅）
- 前置状态：模拟记录存在于同一 Workspace；概念索引合法；确认哈希绑定实际展示
- 预期持久记录：memory_events：manual source + proposed + evidence_bound + pending_review；gate_receipts：confirmed_executed
- 幂等规则：确定性记忆身份：同概念重复采纳命中重放，零新事件
- 失败与恢复：原子批：要么四事件全部落地，要么零事件
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `attention.emit` — 发出注意力条目

Step 11：确定性 Worker 按注册规则发出 AttentionItem，受注意力预算约束。

- 风险等级：low（由效果域/可逆性/批准者推导）
- 输入合同：AttentionDeskController.sweep — 注册规则（ruleId@version）确定性派生的 AttentionCard
- 输出合同：attention_items 投影中的新卡片 + 回执
- 前置状态：卡片与注册规则确定性推导逐字段一致；开放去重键唯一；可信时钟每日预算有余量
- 预期持久记录：attention_events：emitted；gate_receipts；rate_limit_consumptions（与成功回执配对）
- 幂等规则：开放去重键抑制重复发射；handled 卡不重复发射
- 失败与恢复：被拒发射只留拒绝回执；下一次 sweep 从当前状态重新推导
- 义务：决策 TTL 15 分钟；每日上限 7
- 污点：external_untrusted 证据封顶 SIMULATION_ONLY

## `attention.effectnotice.emit` — 发出不可过期的效果告知

把已成功回执中的 notifyOwner 义务变成可查询的 AttentionItem；这是责任记录，不与一般建议卡竞争每日发射预算。

- 风险等级：low（由效果域/可逆性/批准者推导）
- 输入合同：AttentionDeskController.sweep — attention.effect-notice 规则从尚未处理的成功 Gate 回执确定性派生的 effect_notice
- 输出合同：attention_items 投影中的效果告知 + Gate 回执
- 前置状态：源回执声明 notifyOwner，结果为成功，且稳定去重键未被打开或处理
- 预期持久记录：attention_events：emitted；gate_receipts
- 幂等规则：每个源 Proposal 的 effect_notice 去重键唯一
- 失败与恢复：不会因时间窗口或一般卡预算丢失；后续 sweep 继续派生，直到成功落库或已处理
- 义务：决策 TTL 15 分钟
- 污点：external_untrusted 证据封顶 SIMULATION_ONLY

## `attention.dismiss` — 处理注意力卡片

Step 11：人类对卡片的 dismissed/snoozed/acted 生命周期动作。

- 风险等级：low（由效果域/可逆性/批准者推导）
- 输入合同：AttentionDeskController.act — { cardId, action: dismissed|snoozed|acted, snoozedUntil? }
- 输出合同：生命周期事件 + 更新后的卡片状态
- 前置状态：卡片存在且处于可操作状态（active/snoozed）
- 预期持久记录：attention_events：dismissed/snoozed/acted；gate_receipts
- 幂等规则：终态卡片拒绝再次操作；门没有 requestId 重放分支
- 失败与恢复：失败不改变卡片状态；重新读取卡片后重试
- 义务：决策 TTL 15 分钟
- 污点：不敏感（本能力不消费证据内容）

## `attention.view` — 确认已查看注意力卡片

记录人类确实查看过仍处于 Active 的卡片；不关闭、不延后，也不提升卡片内容的权威。

- 风险等级：low（由效果域/可逆性/批准者推导）
- 输入合同：AttentionDeskController.act — { cardId, action: viewed, snoozedUntil: null }
- 输出合同：attention_events：viewed；卡片保持 active
- 前置状态：卡片存在并处于 active
- 预期持久记录：attention_events：viewed；gate_receipts：executed
- 幂等规则：每次显式查看均可追加独立事件；网页在首次记录后显示已阅而不重复提示
- 失败与恢复：事件与回执同事务；失败时不声称已阅
- 义务：决策 TTL 15 分钟
- 污点：不敏感（本能力不消费证据内容）

## `colophon.project.create` — 创建 Colophon 项目

创建创作者项目和第一份内容制品；只声明可机器验证的观察式贡献谱系，不认证法律作者身份。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — created project + initial artifact event draft
- 输出合同：ColophonProjectProjection + ExecutionReceipt
- 前置状态：项目身份在该 Workspace 中不存在；确认哈希绑定完整项目和首份制品
- 预期持久记录：colophon_lineage_events：created；gate_receipts：confirmed_executed
- 幂等规则：requestId 确定项目、制品和事件身份；项目只允许 created 一次
- 失败与恢复：项目事件、投影和 Gate 回执同一 SQLite 事务，失败零落盘
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.capsule.disclose` — 确认 Contribution Capsule 已披露

在用户完成精确的人工交接后，记录最小上下文胶囊与披露回执；不由 Continuum 静默发送。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — capsule_approved + operator-mediated DisclosureReceipt
- 输出合同：更新后的 ColophonProjectProjection + ExecutionReceipt
- 前置状态：项目 active 且未暂停；用户已把预览中的精确 Capsule 人工交给目标 Mind；租约仍有效
- 预期持久记录：colophon_lineage_events：capsule_approved；gate_receipts：confirmed_executed
- 幂等规则：一个 capsuleId 只能记录一次；重复或过期胶囊失败关闭
- 失败与恢复：本地事务失败不会生成披露回执；外部人工披露无法撤回，需显式重试并保留真实时间
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.contribution.record` — 记录观察式贡献

把操作者粘贴回来的 Mind 输出记录为 observed contribution，并由模型外 Controller 添加派生关系。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — contributed + controller-derived event batch
- 输出合同：ObservedContribution + output artifact + derivation + ExecutionReceipt
- 前置状态：项目 active；Capsule 已有披露回执且未被使用；输出内容由操作者确认，证据级别为 operator_attested
- 预期持久记录：colophon_lineage_events：contributed + derived；gate_receipts：confirmed_executed
- 幂等规则：一个 Capsule 只能授权一个 observed contribution
- 失败与恢复：两条谱系事件、投影和回执原子提交，失败不留下孤立输出
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.project.approve` — 批准最终制品

由创作者从项目制品中选择一个并记录 Approved；Mind 不能替代批准。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — approved event
- 输出合同：selectedArtifactId + approved state + ExecutionReceipt
- 前置状态：项目 active，至少一条 observed contribution，目标制品属于本项目
- 预期持久记录：colophon_lineage_events：approved；gate_receipts：confirmed_executed
- 幂等规则：状态机只允许 active → approved
- 失败与恢复：原子事务失败保持原项目状态
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.project.dispute` — 提出谱系争议

保留原历史并追加 Disputed 事件；绝不静默改写既有贡献。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — disputed event
- 输出合同：open LineageDispute + disputed state + ExecutionReceipt
- 前置状态：目标 observed contribution 存在且 disputeId 未使用
- 预期持久记录：colophon_lineage_events：disputed；gate_receipts：confirmed_executed
- 幂等规则：争议身份唯一；纠正继续使用新事件表达
- 失败与恢复：失败不改变项目；既有历史始终保留
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.project.dispute.resolve` — 解决谱系争议

追加同一争议的 resolved 视图，保留 open 事件，并恢复提出争议前的 active／approved／published 状态。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — disputed event carrying the resolved view of an existing open dispute
- 输出合同：resolved LineageDispute projection + restored pre-dispute project state + ExecutionReceipt
- 前置状态：项目处于 disputed；disputeId 精确指向唯一 open 争议；解决者是独立 Workspace 操作员
- 预期持久记录：colophon_lineage_events：disputed(status=resolved)；gate_receipts：confirmed_executed
- 幂等规则：resolved 争议不能再次解决；同一 disputeId 只有一个当前投影视图
- 失败与恢复：失败保持 disputed；open 事件和既有谱系不被改写
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.project.publish` — 记录发布观察

记录创作者已在 Continuum 之外发布获批制品；此能力本身不上传、不发布、不联系第三方。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — published observation event
- 输出合同：published state + local publication reference + ExecutionReceipt
- 前置状态：项目 approved；目标等于创作者选中的制品；外部发布已由人完成
- 预期持久记录：colophon_lineage_events：published；gate_receipts：confirmed_executed
- 幂等规则：状态机只允许 approved → published；不会重复执行外部发布
- 失败与恢复：只记录本地事实；失败不产生任何外部副作用
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.boundary.change` — 记录边界变化并暂停交接

边界变化不破坏既有谱系；原子追加 boundary_changed、future_handoffs_paused、review_required。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — three-event boundary batch
- 输出合同：review_required projection with future handoffs paused
- 前置状态：项目不处于未解决的 review_required
- 预期持久记录：colophon_lineage_events：boundary_changed + future_handoffs_paused + review_required；gate_receipts：confirmed_executed
- 幂等规则：未解决的边界审查阻止再次开启
- 失败与恢复：三事件和回执原子提交；过去的贡献历史不被删除
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.boundary.resolve` — 解决边界审查

由创作者确认新边界并恢复暂停前的精确项目状态。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — review_resolved event
- 输出合同：恢复 stateBeforeReview 并解除未来交接暂停
- 前置状态：项目处于 review_required 且保存了暂停前状态
- 预期持久记录：colophon_lineage_events：review_resolved；gate_receipts：confirmed_executed
- 幂等规则：解决后同一 review 不能再次解决
- 失败与恢复：失败继续保持暂停和 review_required
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.recall.reconcile` — 记录贡献回忆对账

对零谱系上下文的 Mind 自述与 Controller ledger 做保守分类；结果永远 non-authoritative。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileColophonMutation — recall_reconciled event
- 输出合同：memory_match|partial|conflict|unknown 非权威对账记录
- 前置状态：项目存在；输入明确 contextInjected=false；operator_attested 不伪装 API 审计
- 预期持久记录：colophon_lineage_events：recall_reconciled；gate_receipts：confirmed_executed
- 幂等规则：每次观察有独立 reconciliationId；不改写任何贡献事件
- 失败与恢复：失败不改变项目状态，也不把模型自述提升为权威事实
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `colophon.seal.import` — 导入实验性 Colophon Seal 验证记录

用独立提供的公开信任库重新验证纯数据 Seal；只追加保存 bundle、报告和信任库摘要，不将结果提升为法律作者身份或项目真相。

- 风险等级：high（由效果域/可逆性/批准者推导）
- 输入合同：ColophonSealController.prepareImport → ProposalGate.compileColophonSealImport；输入绑定独立 trust store、audience、purpose、nonce 与验证时间
- 输出合同：append-only StoredSealVerification + confirmed ExecutionReceipt；不保存 trust store 公钥或任何私钥
- 前置状态：项目存在；实验性验证器结果不是 FAIL；信任库由 bundle 之外独立提供；命名加密学审查尚未完成
- 预期持久记录：colophon_seal_verifications：完整 bundle + 验证报告 + trust store identity/digest；gate_receipts：confirmed_executed
- 幂等规则：验证身份由 workspace、project、bundle digest、trust-store digest 和完整验证上下文确定；重复导入失败关闭
- 失败与恢复：Seal 记录、Gate 回执和 Journal Anchor 在同一 SQLite 事务中推进；失败零权威落盘，且没有外部副作用
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `agency.declare` — 声明意图／约束／决策／计划／授权

把 Intent、Constraint、Decision、Goal、Task、Delegation、Gap、Acquisition 声明写入只追加的 agency 日志；纠正表达为 update 或 supersession，永不改写。

- 风险等级：medium（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileAgencyDeclaration — { record, kind: declared|updated, changeSummary? }；影响边由记录自身确定性派生，不接受调用方提供
- 输出合同：ExecutionReceipt + agency_records 投影中的新／更新记录
- 前置状态：声明的记录尚未存在（更新则必须已存在且身份不变）；supersession 必须在同一批次内翻转旧记录；确认哈希等于服务端渲染摘要
- 预期持久记录：agency_events：declared/updated（含完整记录快照）；impact_edges：声明附带的依赖边；gate_receipts：confirmed_executed
- 幂等规则：逐字节相同的重复声明命中重放（零新事件）；同 recordId 不同内容失败关闭。门没有 requestId 重放分支
- 失败与恢复：事件、投影、影响边与成功回执同事务：失败只留失败回执，不留半个声明
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `agency.repair.propose` — 生成修复提案

在事实、决策或约束被纠正后遍历影响图，生成 RepairProposal；只提出，不自行修改任何下游内容。

- 风险等级：low（由效果域/可逆性/批准者推导）
- 输入合同：RepairEngine.proposeRepair — { correctedRef, correctionSummary }
- 输出合同：RepairProposal 记录（open）+ 回执；受影响项均附遍历路径
- 前置状态：被纠正对象存在于同一 Workspace；影响图可读
- 预期持久记录：agency_events：repair 声明；gate_receipts
- 幂等规则：提案身份包含纠正对象与时间，因此每次提出都是新提案；逐字节相同的重复声明才命中重放
- 失败与恢复：失败不产生提案；影响图与被纠正记录均未改变
- 义务：决策 TTL 15 分钟；每日上限 32
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `action.request` — 请求真实动作

把一个带 effectKey 的真实动作请求写入行动平面并授权；同一 effectKey 同时只允许一个未结算动作。

- 风险等级：medium（由效果域/可逆性/批准者推导）
- 输入合同：ActionPlane.compileRequest — { capabilityId, params, effectKey, goalId?, taskId? }
- 输出合同：ExecutionReceipt + action_state（authorized）
- 前置状态：目标能力已注册；effectKey 上没有未结算动作；确认哈希绑定实际展示
- 预期持久记录：action_events：requested + authorized；gate_receipts：confirmed_executed
- 幂等规则：同 effectKey 的进行中动作阻止重复请求——这是真正的幂等边界；门本身没有 requestId 重放分支
- 失败与恢复：请求与授权同事务；失败零动作状态
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `action.cancel` — 取消尚未执行的真实动作

释放一个仍处于 authorized 的动作与 effectKey；不会调用适配器，也不会伪装成补偿。

- 风险等级：medium（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileActionCancellation — { actionId }
- 输出合同：ExecutionReceipt + action_state（cancelled）
- 前置状态：动作处于 authorized，尚未写入 started；确认哈希绑定服务端渲染的完整动作请求与当前状态
- 预期持久记录：action_events：cancelled；gate_receipts：confirmed_executed
- 幂等规则：cancelled 为终态；状态切片与 SQLite 转移约束阻止重复取消或取消已开始动作
- 失败与恢复：取消事件与回执同事务；失败时动作保持 authorized，effectKey 继续被占用
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `action.reconcile` — 对账未确定的动作

对 completion_unknown 或中断在 started 的动作重新执行独立读回，按真实世界状态结算；读回仍不可用时拒绝猜测。

- 风险等级：medium（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileActionReconciliation — { actionId }
- 输出合同：ExecutionReceipt + action_events（reconciling? + settled）+ OutcomeObservation（读回一致时）
- 前置状态：动作处于 completion_unknown 或 started；其能力有已注册适配器；确认哈希绑定服务端渲染的动作状态
- 预期持久记录：action_events：reconciling（自 completion_unknown 时）与 settled；outcome_observations：method=reconciliation_read（读回一致时与结算同事务）；gate_receipts
- 幂等规则：按当前状态推导；已结算的动作被拒绝，不会重复结算
- 失败与恢复：读回路径仍不可用时只留失败回执，动作保持未结算并继续占用 effectKey，可稍后再对账
- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `action.compensate` — 撤销已验证的真实动作

对一个已验证成功的动作执行适配器声明的补偿路径，并以独立读回确认补偿本身真的落地；补偿失败或读回不一致时原效果仍视为存在。

- 风险等级：medium（由效果域/可逆性/批准者推导）
- 输入合同：ProposalGate.compileActionCompensation — { actionId }
- 输出合同：ExecutionReceipt + action_events（compensation_started + compensation_settled）+ OutcomeObservation
- 前置状态：动作处于 settled_succeeded；其能力的适配器声明了 compensate；确认哈希绑定服务端渲染
- 预期持久记录：action_events：compensation_started（先于效果，回执尚不可知）、compensation_settled；outcome_observations：补偿后的独立读回（与结算同事务）；rate_limit_consumptions；gate_receipts
- 幂等规则：同一动作只能补偿一次（compensation_started 只能离开 settled_succeeded）
- 失败与恢复：补偿失败或读回不一致时状态回到 settled_succeeded：原效果仍然存在，不得当作已撤销；读回路径本身不可用时结算为 completion_unknown，同样按「原效果仍存在」处理
- 义务：决策 TTL 15 分钟；每日上限 24；通知所有者；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `export.continuity.brief` — 导出连续性简报（真实本机效果）

把当前 Workspace 的连续性简报写入本机文件；执行后由独立读回路径验证，只有读回一致才记为 VERIFIED_SUCCESS。

- 风险等级：medium（由效果域/可逆性/批准者推导）
- 输入合同：ActionPlane.compileExecution — { actionId }（动作必须已 authorized）
- 输出合同：ExecutionReceipt + action_events（started + settled）+ OutcomeObservation
- 前置状态：动作处于 authorized 或 settled_failed（重试）；Mind/service 主体还需持有未过期、范围包含、次数未用尽的 DelegationGrant
- 预期持久记录：action_events：started、settled；outcome_observations：独立读回结果（与结算同事务）；rate_limit_consumptions；gate_receipts
- 幂等规则：effectKey 决定目标文件；同一动作重放读回既有文件；重试递增 attemptNumber
- 失败与恢复：写入超时或不确定时结算为 completion_unknown（绝不当作失败），进入 reconciling 由读回决定真实状态；读回不匹配的成功声明被拒绝
- 义务：决策 TTL 15 分钟；每日上限 24；通知所有者；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `creation.followup.prepare` — 自主准备后续创作任务（零消耗，待人工确认）

依赖任务结算且到期后，由本机服务主体在授权范围内自主运行确认时刻的 Prepare：装配上下文、渲染精确出站清单、生成一次性确认挑战。不发送、不消耗 Cognition；付费调用仍只能由人工确认（不变量 22 / A11）。

- 风险等级：low（由效果域/可逆性/批准者推导）
- 输入合同：ActionPlane.compileActionRequest — { capabilityId: creation.followup.prepare, params: FollowUpPrepareParams, scopePath }，随后 compileActionExecution { actionId }
- 输出合同：ExecutionReceipt + action_events（requested/authorized/started/settled）+ OutcomeObservation（独立读回进程内挑战）；成功回执经 attention.effect-notice 派生「已准备，待确认」卡片
- 前置状态：依赖平台任务已结算且 dueAt 已到；服务主体持有未过期、范围包含、次数未用尽的 DelegationGrant；同 effectKey 无未结算动作；同 requestId 无仍有效的挑战
- 预期持久记录：action_events：requested、authorized、started、settled；outcome_observations：独立读回挑战（与结算同事务）；rate_limit_consumptions；delegation_uses；gate_receipts；attention_events：effect_notice（由注册规则派生）
- 幂等规则：effectKey = followup-prepare:<scopePath>:<dependencySimulationId>；同键同时最多一个未结算动作；挑战有效期内不重复准备；挑战过期或进程重启后以新的 generation 重新准备并留下新回执
- 失败与恢复：准备失败结算为 settled_failed 并留下回执；适配器超时报告 unknown 时结算为 completion_unknown（挑战可能已存在），只由独立读回决定后续；被拒绝（rejected_forbidden）时动作保持 authorized，治理记录变化后才再次尝试；三次失败后隔离为 failed；人工随时可经气闸自行准备
- 义务：决策 TTL 15 分钟；每日上限 24；通知所有者
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED
