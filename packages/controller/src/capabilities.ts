import type {
  EffectDomain,
  PolicyObligations,
  PolicyVerdict,
  PrincipalKind,
  RequiredApprover,
  Reversibility,
} from '@continuum/contracts';
export { mindsCapabilityIdForVariant } from '@continuum/contracts';

/**
 * ADR-002: the capability manifest is generative, not documentary. This
 * registry is the single source that drives the policy engine's gate table,
 * the generated docs/CAPABILITIES.md, the per-capability property tests, AND
 * the human UI's self-description (`GET /api/capabilities`) — the human
 * frontend and the Mind seat read the same catalogue and invoke the same
 * gate. Hand-maintained copies of any of those are forbidden — they drift.
 */
export const CAPABILITY_MANIFEST_VERSION = 'continuum.capabilities.v1';

export interface CapabilityDefinition {
  readonly capabilityId: string;
  readonly title: string;
  readonly summary: string;
  readonly effectDomain: EffectDomain;
  readonly reversibility: Reversibility;
  readonly requiredApprover: RequiredApprover;
  readonly allowedPrincipals: readonly PrincipalKind[];
  /** Whether external_untrusted evidence caps the verdict for this capability. */
  readonly taintSensitive: boolean;
  /** The ceiling applied when taint bites; must be at least CONFIRM_REQUIRED. */
  readonly taintCap: Extract<
    PolicyVerdict,
    'CONFIRM_REQUIRED' | 'SIMULATION_ONLY'
  >;
  readonly obligations: PolicyObligations;
  /**
   * gate: dispatched through the ProposalGate today.
   * deferred-action: admitted through an Action-backed preparation and
   *   executed later by the durable API-owned runner.
   * dedicated-flow: legacy hardened entry while a flow is migrated.
   * declared: contract reserved for a frozen-order step not yet built.
   */
  readonly dispatch:
    | 'gate'
    | 'deferred-action'
    | 'dedicated-flow'
    | 'declared';
  /** The exact code contract this capability consumes. */
  readonly inputContract: string;
  /** What a successful dispatch returns and persists. */
  readonly outputContract: string;
  /** State that must already hold before the gate will execute. */
  readonly prerequisiteState: string;
  /** Durable records a successful dispatch appends. */
  readonly expectedEvents: readonly string[];
  /** How replays and retries behave. */
  readonly idempotencyRule: string;
  /** What a failure leaves behind and how to recover. */
  readonly failureRecovery: string;
}

/**
 * The formal risk level is derived from the declared axes — never stored and
 * never caller-supplied. A Mind may offer a riskHint in conversation; this
 * function is the single authority every surface (policy, docs, UI) uses.
 */
export type CapabilityRiskLevel = 'low' | 'medium' | 'high';

export const deriveCapabilityRiskLevel = (
  definition: CapabilityDefinition,
): CapabilityRiskLevel =>
  definition.effectDomain === 'external_egress' ||
  definition.effectDomain === 'memory_authority' ||
  definition.effectDomain === 'lineage_authority' ||
  definition.reversibility === 'irreversible'
    ? 'high'
    : definition.requiredApprover === 'owner_human'
      ? 'medium'
      : 'low';

/**
 * One confirmation decision window across gate-dispatched and dedicated
 * Minds flows. Exported so the adapter admission boundary cannot drift from
 * the registry that describes the owner's decision.
 */
export const DEFAULT_DECISION_TTL_MS = 15 * 60 * 1_000;

const obligations = (
  overrides: Partial<PolicyObligations> = {},
): PolicyObligations => ({
  decisionTtlMs: DEFAULT_DECISION_TTL_MS,
  rateLimitPerDay: null,
  notifyOwner: false,
  requireRenderedContextHash: false,
  ...overrides,
});

export const CAPABILITY_REGISTRY: readonly CapabilityDefinition[] = [
  {
    capabilityId: 'memory.review.approve',
    title: '批准候选记忆',
    summary: '把 pending_review/conflicted 候选提升为权威 Active 记忆（经冲突准入）。',
    effectDomain: 'memory_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileReview — { memoryId, expectedVersion, action: "APPROVE", rationale }',
    outputContract: 'ExecutionReceipt + 更新后的 MemoryRecord（active）',
    prerequisiteState:
      '候选处于 pending_review/conflicted；expectedVersion 与当前版本一致；确认哈希等于服务端渲染的展示摘要',
    expectedEvents: [
      'memory_events：审阅批准事件批（含冲突准入结果）',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule:
      '提案身份由 workspace+requestId 确定；版本漂移以 void_stale 作废。门本身没有 requestId 重放分支：重复提交会产生第二份回执，由 expectedVersion 与 CAS 切片阻止重复生效',
    failureRecovery:
      '效果与成功回执同事务——失败只追加失败回执，不留半个权威事件；重新加载候选后重试',
  },
  {
    capabilityId: 'memory.review.reject',
    title: '拒绝候选记忆',
    summary: '把候选记忆置为 rejected 终态。',
    effectDomain: 'memory_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileReview — { memoryId, expectedVersion, action: "REJECT", rationale }',
    outputContract: 'ExecutionReceipt + 更新后的 MemoryRecord（rejected）',
    prerequisiteState:
      '候选处于 pending_review/conflicted；expectedVersion 与当前版本一致；确认哈希等于服务端渲染的展示摘要',
    expectedEvents: ['memory_events：审阅拒绝事件', 'gate_receipts：confirmed_executed'],
    idempotencyRule:
      '提案身份由 workspace+requestId 确定；版本漂移以 void_stale 作废。门本身没有 requestId 重放分支：重复提交会产生第二份回执，由 expectedVersion 与 CAS 切片阻止重复生效',
    failureRecovery: '同审阅批准：失败零权威事件，仅失败回执',
  },
  {
    capabilityId: 'memory.retract',
    title: '撤回权威记忆',
    summary: '由 Workspace 所有者把 Active 权威记忆置为 retracted 终态。',
    effectDomain: 'memory_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileReview — { memoryId, expectedVersion, action: "RETRACT", rationale }',
    outputContract: 'ExecutionReceipt + 更新后的 MemoryRecord（retracted）',
    prerequisiteState:
      '记忆处于 active；expectedVersion 与当前版本一致；确认哈希等于服务端渲染的展示摘要',
    expectedEvents: ['memory_events：MEMORY_RETRACTED', 'gate_receipts：confirmed_executed'],
    idempotencyRule:
      '提案身份由 workspace+requestId 确定；版本漂移以 void_stale 作废；同一 requestId 的控制器操作可安全重放',
    failureRecovery:
      '撤回事件与成功回执同事务；失败只追加失败回执，原 Active 记忆保持不变',
  },
  {
    capabilityId: 'conflict.resolve',
    title: '裁决冲突集',
    summary: 'KEEP / SUPERSEDE / MERGE / SPLIT 四种人工整组裁决。',
    effectDomain: 'memory_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileResolution — { conflictIds, outcome: KEEP|SUPERSEDE|MERGE|SPLIT, … }',
    outputContract: 'ExecutionReceipt + 裁决后的记忆状态（supersession 链）',
    prerequisiteState: '冲突集开放且整组一致；裁决输入与当前冲突投影一致',
    expectedEvents: ['memory_events：裁决事件批', 'gate_receipts：confirmed_executed'],
    idempotencyRule:
      '提案身份由 workspace+requestId 确定；门没有 requestId 重放分支，重复提交由冲突集状态与 CAS 切片阻止重复生效',
    failureRecovery: '原子批：失败零事件；纠正永远以新的关联事件表达，不改写历史',
  },
  {
    capabilityId: 'source.capture',
    title: '抓取来源并提取候选',
    summary: '把 SourceEvent 出站给 Mind 提取记忆候选；出站批准绑定精确 Payload。',
    effectDomain: 'external_egress',
    reversibility: 'irreversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    /**
     * No notifyOwner here, deliberately. The obligation is discharged by an
     * attention rule that derives notices from gate receipts, and a
     * `dedicated-flow` capability never produces one — so declaring it made
     * a promise that could not fire for any input, ever. This is a
     * foreground flow the owner initiates and watches anyway; a push about
     * what they just did is noise, not accountability. Background effects
     * (export, compensation) keep the obligation, and it is enforced there.
     */
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'deferred-action',
    inputContract:
      'CaptureToMemoryController.capture — { workspaceId, rawText, sourceType, egress 批准（绑定 payload 哈希）}',
    outputContract: 'ValidatedExtraction + pending_review 候选记忆',
    prerequisiteState:
      '双同意（Cognition 消耗 + 出站批准）；无未确认的悬空 STARTED；每日上限有余量',
    expectedEvents: [
      'source_events + memory_events：候选批',
      'mind_audit_events：STARTED/COMPLETED',
      'validated_extractions（与 COMPLETED 同事务配对）',
    ],
    idempotencyRule: '同 requestId 不重复抓取；COMPLETED 与提取物原子配对',
    failureRecovery:
      'STARTED 后绝不自动重发 POST；不确定结果进入 completion_unknown，由 Task Inbox 仅用 GET 恢复。',
  },
  {
    capabilityId: 'recall.answer',
    title: '有依据回答',
    summary: '把已验证记忆投影出站给 Mind 生成 Nonce 绑定的有依据回答。',
    effectDomain: 'external_egress',
    reversibility: 'irreversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    // Recall is a real egress, not a simulation. External-derived memories
    // may leave only after the independent Workspace operator approves the
    // exact current egress manifest; adapter-level admission enforces it.
    taintCap: 'CONFIRM_REQUIRED',
    /**
     * No notifyOwner here, deliberately. The obligation is discharged by an
     * attention rule that derives notices from gate receipts, and a
     * `dedicated-flow` capability never produces one — so declaring it made
     * a promise that could not fire for any input, ever. This is a
     * foreground flow the owner initiates and watches anyway; a push about
     * what they just did is noise, not accountability. Background effects
     * (export, compensation) keep the obligation, and it is enforced there.
     */
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'deferred-action',
    inputContract:
      'GroundedRecallController.answerGrounded — { workspaceId, question, scopePath? }',
    outputContract: 'GroundedAnswer（引用、不确定性、未支持断言）+ GroundedContextReceipt',
    prerequisiteState:
      '权限过滤后的证据投影可装配（为空则本地弃答，零消耗）；双同意且出站清单哈希被当轮批准',
    expectedEvents: ['grounded_receipts', 'mind_audit_events：STARTED/COMPLETED'],
    idempotencyRule: '同 requestId 精确重放已存回答，不再出站',
    failureRecovery:
      'STARTED 后绝不自动重发 POST；不确定结果进入 completion_unknown，由 Task Inbox 仅用 GET 恢复。',
  },
  {
    capabilityId: 'minds.creation.continue-work',
    title: 'Minds 创作延续',
    summary: '确认精确上下文后创建一个可恢复的付费创作任务。',
    effectDomain: 'external_egress',
    reversibility: 'irreversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'deferred-action',
    inputContract: 'ConfirmedMindsTaskPreparation — creation.continue_work',
    outputContract: 'MindsOperationalResult + Action settlement + notification event',
    prerequisiteState: '精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送',
    expectedEvents: ['action_events', 'mind_audit_events', 'minds_operational_results', 'minds_task_notification_events'],
    idempotencyRule: 'taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复',
    failureRecovery: '非幂等 POST 不重试；未知完成状态留在 Task Inbox',
  },
  {
    capabilityId: 'minds.explanation.personal-trust-lens',
    title: 'Minds 个人信任解释',
    summary: '确认精确证据后生成个人信任解释，并以任务方式恢复。',
    effectDomain: 'external_egress',
    reversibility: 'irreversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'deferred-action',
    inputContract: 'ConfirmedMindsTaskPreparation — explanation.personal_trust_lens',
    outputContract: 'Trust Lens explanation + Action settlement + notification event',
    prerequisiteState: '精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送',
    expectedEvents: ['action_events', 'mind_audit_events', 'trust_lens_explanations', 'minds_task_notification_events'],
    idempotencyRule: 'taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复',
    failureRecovery: '非幂等 POST 不重试；未知完成状态留在 Task Inbox',
  },
  {
    capabilityId: 'minds.explanation.memory-conflict',
    title: 'Minds 记忆冲突解释',
    summary: '在不代替所有者裁决的前提下解释一组记忆冲突。',
    effectDomain: 'external_egress',
    reversibility: 'irreversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'deferred-action',
    inputContract: 'ConfirmedMindsTaskPreparation — explanation.memory_conflict',
    outputContract: 'Non-authoritative explanation + Action settlement + notification event',
    prerequisiteState: '精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送',
    expectedEvents: ['action_events', 'mind_audit_events', 'minds_operational_results', 'minds_task_notification_events'],
    idempotencyRule: 'taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复',
    failureRecovery: '非幂等 POST 不重试；未知完成状态留在 Task Inbox',
  },
  {
    capabilityId: 'minds.followup.operator-message',
    title: 'Minds 操作者消息草稿',
    summary: '生成给操作者审阅的后续消息，不自行发送给第三方。',
    effectDomain: 'external_egress',
    reversibility: 'irreversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'deferred-action',
    inputContract: 'ConfirmedMindsTaskPreparation — followup.operator_message',
    outputContract: 'Non-authoritative draft + Action settlement + notification event',
    prerequisiteState: '精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送',
    expectedEvents: ['action_events', 'mind_audit_events', 'minds_operational_results', 'minds_task_notification_events'],
    idempotencyRule: 'taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复',
    failureRecovery: '非幂等 POST 不重试；未知完成状态留在 Task Inbox',
  },
  {
    capabilityId: 'minds.followup.commitment-draft',
    title: 'Minds 承诺跟进草稿',
    summary: '按已确认承诺生成可审阅草稿，不产生外部发送效果。',
    effectDomain: 'external_egress',
    reversibility: 'irreversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'deferred-action',
    inputContract: 'ConfirmedMindsTaskPreparation — followup.commitment_draft',
    outputContract: 'Non-authoritative draft + Action settlement + notification event',
    prerequisiteState: '精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送',
    expectedEvents: ['action_events', 'mind_audit_events', 'minds_operational_results', 'minds_task_notification_events'],
    idempotencyRule: 'taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复',
    failureRecovery: '非幂等 POST 不重试；未知完成状态留在 Task Inbox',
  },
  {
    capabilityId: 'minds.probe.native-recall',
    title: 'Minds 原生回忆探针',
    summary: '发送不注入 verified memory 的隔离探针，并记录非权威观察。',
    effectDomain: 'external_egress',
    reversibility: 'irreversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'deferred-action',
    inputContract: 'ConfirmedMindsTaskPreparation — probe.native_recall',
    outputContract: 'MindsOperationalResult + Action settlement + notification event',
    prerequisiteState: '精确 Preparation 已确认；sendBy 新鲜；消费与 unresolved 熔断允许发送',
    expectedEvents: ['action_events', 'mind_audit_events', 'minds_operational_results', 'minds_task_notification_events'],
    idempotencyRule: 'taskId 等于 Action ID；STARTED 后 effect key 只允许 GET 恢复',
    failureRecovery: '非幂等 POST 不重试；未知完成状态留在 Task Inbox',
  },
  {
    capabilityId: 'simulation.continue',
    title: '创作延续（Simulation）',
    summary: 'Step 10：在模拟空间生成延续草稿；永不触及权威记忆。',
    effectDomain: 'simulation',
    reversibility: 'reversible',
    requiredApprover: 'none',
    allowedPrincipals: ['human', 'mind'],
    taintSensitive: false,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ rateLimitPerDay: 64 }),
    dispatch: 'gate',
    inputContract:
      'ContinueWorkController.continueWork — { brief, scopePath, principal(stub/mind) }',
    outputContract: 'SimulationRecord（三个 concept，各自声明尊重/挑战的记忆）+ simulated 回执',
    prerequisiteState:
      'Workspace 存在；创作切片 CAS 新鲜；provider=mind 时需 CLI 双同意',
    expectedEvents: [
      'simulation_records',
      'gate_receipts：simulated',
      'provider=mind 时 mind_audit_events：STARTED/COMPLETED',
    ],
    idempotencyRule: '同 workspace+requestId 命中重放，返回既有记录',
    failureRecovery: '失败不产生记录；stub 零成本重试，live 重试重新计费',
  },
  {
    capabilityId: 'memory.note.capture',
    title: '记录一条候选记忆',
    summary:
      '所有者在工作台直接写下一条记忆：本机、零 Cognition、无第三方；进入 pending_review，仍需另一轮人工审批。',
    effectDomain: 'memory_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    // The owner's own words carry no external taint by construction, but the
    // ceiling stays declared so a future non-human caller cannot slip past it.
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileNoteCapture — { subject, claim, type, scopePath, note }',
    outputContract: '四事件原子批 + pending_review 候选（写下不等于相信）',
    prerequisiteState: '确认哈希等于服务端渲染的这条笔记原文；同 scope 同 subject 的冲突键会与既有记忆碰撞并进入冲突裁决',
    expectedEvents: [
      'memory_events：manual source + proposed + evidence_bound + pending_review',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule:
      '确定性记忆身份来自 workspace + 内容：同一条笔记重复提交命中重放，零新事件',
    failureRecovery: '原子批：要么四事件全部落地，要么零事件',
  },
  {
    capabilityId: 'simulation.promote',
    title: '采纳模拟概念为候选记忆',
    summary:
      'Step 12：把一个明确选择的模拟概念送入 evidence_bound → pending_review；不直接取得权威状态。',
    effectDomain: 'memory_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileSimulationPromotion — { simulationId, conceptIndex: 0..2 }',
    outputContract: '四事件原子批 + pending_review 候选（仍需另一轮人工审阅）',
    prerequisiteState: '模拟记录存在于同一 Workspace；概念索引合法；确认哈希绑定实际展示',
    expectedEvents: [
      'memory_events：manual source + proposed + evidence_bound + pending_review',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule: '确定性记忆身份：同概念重复采纳命中重放，零新事件',
    failureRecovery: '原子批：要么四事件全部落地，要么零事件',
  },
  {
    capabilityId: 'attention.emit',
    title: '发出注意力条目',
    summary: 'Step 11：确定性 Worker 按注册规则发出 AttentionItem，受注意力预算约束。',
    effectDomain: 'attention',
    reversibility: 'reversible',
    requiredApprover: 'none',
    allowedPrincipals: ['worker'],
    // Card title/body can render memory-derived text on a pushed surface.
    // External-untrusted evidence therefore cannot be auto-emitted.
    taintSensitive: true,
    taintCap: 'SIMULATION_ONLY',
    // The card is itself the notice. Marking it notifyOwner created a
    // recursive obligation that the derivation layer then had to suppress.
    obligations: obligations({ rateLimitPerDay: 7, notifyOwner: false }),
    dispatch: 'gate',
    inputContract:
      'AttentionDeskController.sweep — 注册规则（ruleId@version）确定性派生的 AttentionCard',
    outputContract: 'attention_items 投影中的新卡片 + 回执',
    prerequisiteState:
      '卡片与注册规则确定性推导逐字段一致；开放去重键唯一；可信时钟每日预算有余量',
    expectedEvents: [
      'attention_events：emitted',
      'gate_receipts',
      'rate_limit_consumptions（与成功回执配对）',
    ],
    idempotencyRule: '开放去重键抑制重复发射；handled 卡不重复发射',
    failureRecovery: '被拒发射只留拒绝回执；下一次 sweep 从当前状态重新推导',
  },
  {
    capabilityId: 'attention.effectnotice.emit',
    title: '发出不可过期的效果告知',
    summary:
      '把已成功回执中的 notifyOwner 义务变成可查询的 AttentionItem；这是责任记录，不与一般建议卡竞争每日发射预算。',
    effectDomain: 'attention',
    reversibility: 'reversible',
    requiredApprover: 'none',
    allowedPrincipals: ['worker'],
    taintSensitive: true,
    taintCap: 'SIMULATION_ONLY',
    obligations: obligations({ notifyOwner: false }),
    dispatch: 'gate',
    inputContract:
      'AttentionDeskController.sweep — attention.effect-notice 规则从尚未处理的成功 Gate 回执确定性派生的 effect_notice',
    outputContract: 'attention_items 投影中的效果告知 + Gate 回执',
    prerequisiteState:
      '源回执声明 notifyOwner，结果为成功，且稳定去重键未被打开或处理',
    expectedEvents: ['attention_events：emitted', 'gate_receipts'],
    idempotencyRule: '每个源 Proposal 的 effect_notice 去重键唯一',
    failureRecovery:
      '不会因时间窗口或一般卡预算丢失；后续 sweep 继续派生，直到成功落库或已处理',
  },
  {
    capabilityId: 'attention.dismiss',
    title: '处理注意力卡片',
    summary: 'Step 11：人类对卡片的 dismissed/snoozed/acted 生命周期动作。',
    effectDomain: 'attention',
    reversibility: 'reversible',
    requiredApprover: 'none',
    allowedPrincipals: ['human'],
    // Closing/snoozing a card does not let its content gain authority or a
    // wider surface. The dangerous direction is emission, not user escape.
    taintSensitive: false,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations(),
    dispatch: 'gate',
    inputContract:
      'AttentionDeskController.act — { cardId, action: dismissed|snoozed|acted, snoozedUntil? }',
    outputContract: '生命周期事件 + 更新后的卡片状态',
    prerequisiteState: '卡片存在且处于可操作状态（active/snoozed）',
    expectedEvents: ['attention_events：dismissed/snoozed/acted', 'gate_receipts'],
    idempotencyRule: '终态卡片拒绝再次操作；门没有 requestId 重放分支',
    failureRecovery: '失败不改变卡片状态；重新读取卡片后重试',
  },
  {
    capabilityId: 'attention.view',
    title: '确认已查看注意力卡片',
    summary:
      '记录人类确实查看过仍处于 Active 的卡片；不关闭、不延后，也不提升卡片内容的权威。',
    effectDomain: 'attention',
    reversibility: 'reversible',
    requiredApprover: 'none',
    allowedPrincipals: ['human'],
    taintSensitive: false,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations(),
    dispatch: 'gate',
    inputContract:
      'AttentionDeskController.act — { cardId, action: viewed, snoozedUntil: null }',
    outputContract: 'attention_events：viewed；卡片保持 active',
    prerequisiteState: '卡片存在并处于 active',
    expectedEvents: ['attention_events：viewed', 'gate_receipts：executed'],
    idempotencyRule:
      '每次显式查看均可追加独立事件；网页在首次记录后显示已阅而不重复提示',
    failureRecovery: '事件与回执同事务；失败时不声称已阅',
  },
  {
    capabilityId: 'colophon.project.create',
    title: '创建 Colophon 项目',
    summary:
      '创建创作者项目和第一份内容制品；只声明可机器验证的观察式贡献谱系，不认证法律作者身份。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileColophonMutation — created project + initial artifact event draft',
    outputContract: 'ColophonProjectProjection + ExecutionReceipt',
    prerequisiteState: '项目身份在该 Workspace 中不存在；确认哈希绑定完整项目和首份制品',
    expectedEvents: [
      'colophon_lineage_events：created',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule: 'requestId 确定项目、制品和事件身份；项目只允许 created 一次',
    failureRecovery: '项目事件、投影和 Gate 回执同一 SQLite 事务，失败零落盘',
  },
  {
    capabilityId: 'colophon.capsule.disclose',
    title: '确认 Contribution Capsule 已披露',
    summary:
      '在用户完成精确的人工交接后，记录最小上下文胶囊与披露回执；不由 Continuum 静默发送。',
    effectDomain: 'lineage_authority',
    reversibility: 'irreversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileColophonMutation — capsule_approved + operator-mediated DisclosureReceipt',
    outputContract: '更新后的 ColophonProjectProjection + ExecutionReceipt',
    prerequisiteState:
      '项目 active 且未暂停；用户已把预览中的精确 Capsule 人工交给目标 Mind；租约仍有效',
    expectedEvents: [
      'colophon_lineage_events：capsule_approved',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule: '一个 capsuleId 只能记录一次；重复或过期胶囊失败关闭',
    failureRecovery:
      '本地事务失败不会生成披露回执；外部人工披露无法撤回，需显式重试并保留真实时间',
  },
  {
    capabilityId: 'colophon.contribution.record',
    title: '记录观察式贡献',
    summary:
      '把操作者粘贴回来的 Mind 输出记录为 observed contribution，并由模型外 Controller 添加派生关系。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileColophonMutation — contributed + controller-derived event batch',
    outputContract: 'ObservedContribution + output artifact + derivation + ExecutionReceipt',
    prerequisiteState:
      '项目 active；Capsule 已有披露回执且未被使用；输出内容由操作者确认，证据级别为 operator_attested',
    expectedEvents: [
      'colophon_lineage_events：contributed + derived',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule: '一个 Capsule 只能授权一个 observed contribution',
    failureRecovery: '两条谱系事件、投影和回执原子提交，失败不留下孤立输出',
  },
  {
    capabilityId: 'colophon.project.approve',
    title: '批准最终制品',
    summary: '由创作者从项目制品中选择一个并记录 Approved；Mind 不能替代批准。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract: 'ProposalGate.compileColophonMutation — approved event',
    outputContract: 'selectedArtifactId + approved state + ExecutionReceipt',
    prerequisiteState: '项目 active，至少一条 observed contribution，目标制品属于本项目',
    expectedEvents: ['colophon_lineage_events：approved', 'gate_receipts：confirmed_executed'],
    idempotencyRule: '状态机只允许 active → approved',
    failureRecovery: '原子事务失败保持原项目状态',
  },
  {
    capabilityId: 'colophon.project.dispute',
    title: '提出谱系争议',
    summary: '保留原历史并追加 Disputed 事件；绝不静默改写既有贡献。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract: 'ProposalGate.compileColophonMutation — disputed event',
    outputContract: 'open LineageDispute + disputed state + ExecutionReceipt',
    prerequisiteState: '目标 observed contribution 存在且 disputeId 未使用',
    expectedEvents: ['colophon_lineage_events：disputed', 'gate_receipts：confirmed_executed'],
    idempotencyRule: '争议身份唯一；纠正继续使用新事件表达',
    failureRecovery: '失败不改变项目；既有历史始终保留',
  },
  {
    capabilityId: 'colophon.project.dispute.resolve',
    title: '解决谱系争议',
    summary:
      '追加同一争议的 resolved 视图，保留 open 事件，并恢复提出争议前的 active／approved／published 状态。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileColophonMutation — disputed event carrying the resolved view of an existing open dispute',
    outputContract:
      'resolved LineageDispute projection + restored pre-dispute project state + ExecutionReceipt',
    prerequisiteState:
      '项目处于 disputed；disputeId 精确指向唯一 open 争议；解决者是独立 Workspace 操作员',
    expectedEvents: [
      'colophon_lineage_events：disputed(status=resolved)',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule: 'resolved 争议不能再次解决；同一 disputeId 只有一个当前投影视图',
    failureRecovery: '失败保持 disputed；open 事件和既有谱系不被改写',
  },
  {
    capabilityId: 'colophon.project.publish',
    title: '记录发布观察',
    summary:
      '记录创作者已在 Continuum 之外发布获批制品；此能力本身不上传、不发布、不联系第三方。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract: 'ProposalGate.compileColophonMutation — published observation event',
    outputContract: 'published state + local publication reference + ExecutionReceipt',
    prerequisiteState: '项目 approved；目标等于创作者选中的制品；外部发布已由人完成',
    expectedEvents: ['colophon_lineage_events：published', 'gate_receipts：confirmed_executed'],
    idempotencyRule: '状态机只允许 approved → published；不会重复执行外部发布',
    failureRecovery: '只记录本地事实；失败不产生任何外部副作用',
  },
  {
    capabilityId: 'colophon.boundary.change',
    title: '记录边界变化并暂停交接',
    summary:
      '边界变化不破坏既有谱系；原子追加 boundary_changed、future_handoffs_paused、review_required。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract: 'ProposalGate.compileColophonMutation — three-event boundary batch',
    outputContract: 'review_required projection with future handoffs paused',
    prerequisiteState: '项目不处于未解决的 review_required',
    expectedEvents: [
      'colophon_lineage_events：boundary_changed + future_handoffs_paused + review_required',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule: '未解决的边界审查阻止再次开启',
    failureRecovery: '三事件和回执原子提交；过去的贡献历史不被删除',
  },
  {
    capabilityId: 'colophon.boundary.resolve',
    title: '解决边界审查',
    summary: '由创作者确认新边界并恢复暂停前的精确项目状态。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract: 'ProposalGate.compileColophonMutation — review_resolved event',
    outputContract: '恢复 stateBeforeReview 并解除未来交接暂停',
    prerequisiteState: '项目处于 review_required 且保存了暂停前状态',
    expectedEvents: ['colophon_lineage_events：review_resolved', 'gate_receipts：confirmed_executed'],
    idempotencyRule: '解决后同一 review 不能再次解决',
    failureRecovery: '失败继续保持暂停和 review_required',
  },
  {
    capabilityId: 'colophon.recall.reconcile',
    title: '记录贡献回忆对账',
    summary:
      '对零谱系上下文的 Mind 自述与 Controller ledger 做保守分类；结果永远 non-authoritative。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract: 'ProposalGate.compileColophonMutation — recall_reconciled event',
    outputContract: 'memory_match|partial|conflict|unknown 非权威对账记录',
    prerequisiteState: '项目存在；输入明确 contextInjected=false；operator_attested 不伪装 API 审计',
    expectedEvents: ['colophon_lineage_events：recall_reconciled', 'gate_receipts：confirmed_executed'],
    idempotencyRule: '每次观察有独立 reconciliationId；不改写任何贡献事件',
    failureRecovery: '失败不改变项目状态，也不把模型自述提升为权威事实',
  },
  {
    capabilityId: 'colophon.seal.import',
    title: '导入实验性 Colophon Seal 验证记录',
    summary:
      '用独立提供的公开信任库重新验证纯数据 Seal；只追加保存 bundle、报告和信任库摘要，不将结果提升为法律作者身份或项目真相。',
    effectDomain: 'lineage_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ColophonSealController.prepareImport → ProposalGate.compileColophonSealImport；输入绑定独立 trust store、audience、purpose、nonce 与验证时间',
    outputContract:
      'append-only StoredSealVerification + confirmed ExecutionReceipt；不保存 trust store 公钥或任何私钥',
    prerequisiteState:
      '项目存在；实验性验证器结果不是 FAIL；信任库由 bundle 之外独立提供；命名加密学审查尚未完成',
    expectedEvents: [
      'colophon_seal_verifications：完整 bundle + 验证报告 + trust store identity/digest',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule:
      '验证身份由 workspace、project、bundle digest、trust-store digest 和完整验证上下文确定；重复导入失败关闭',
    failureRecovery:
      'Seal 记录、Gate 回执和 Journal Anchor 在同一 SQLite 事务中推进；失败零权威落盘，且没有外部副作用',
  },
  {
    capabilityId: 'agency.declare',
    title: '声明意图／约束／决策／计划／授权',
    summary:
      '把 Intent、Constraint、Decision、Goal、Task、Delegation、Gap、Acquisition 声明写入只追加的 agency 日志；纠正表达为 update 或 supersession，永不改写。',
    effectDomain: 'agency_authority',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ProposalGate.compileAgencyDeclaration — { record, kind: declared|updated, changeSummary? }；影响边由记录自身确定性派生，不接受调用方提供',
    outputContract: 'ExecutionReceipt + agency_records 投影中的新／更新记录',
    prerequisiteState:
      '声明的记录尚未存在（更新则必须已存在且身份不变）；supersession 必须在同一批次内翻转旧记录；确认哈希等于服务端渲染摘要',
    expectedEvents: [
      'agency_events：declared/updated（含完整记录快照）',
      'impact_edges：声明附带的依赖边',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule:
      '逐字节相同的重复声明命中重放（零新事件）；同 recordId 不同内容失败关闭。门没有 requestId 重放分支',
    failureRecovery:
      '事件、投影、影响边与成功回执同事务：失败只留失败回执，不留半个声明',
  },
  {
    capabilityId: 'agency.repair.propose',
    title: '生成修复提案',
    summary:
      '在事实、决策或约束被纠正后遍历影响图，生成 RepairProposal；只提出，不自行修改任何下游内容。',
    effectDomain: 'agency_authority',
    reversibility: 'reversible',
    requiredApprover: 'none',
    allowedPrincipals: ['human', 'service'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ rateLimitPerDay: 32 }),
    dispatch: 'gate',
    inputContract:
      'RepairEngine.proposeRepair — { correctedRef, correctionSummary }',
    outputContract: 'RepairProposal 记录（open）+ 回执；受影响项均附遍历路径',
    prerequisiteState: '被纠正对象存在于同一 Workspace；影响图可读',
    expectedEvents: ['agency_events：repair 声明', 'gate_receipts'],
    idempotencyRule:
      '提案身份包含纠正对象与时间，因此每次提出都是新提案；逐字节相同的重复声明才命中重放',
    failureRecovery: '失败不产生提案；影响图与被纠正记录均未改变',
  },
  {
    capabilityId: 'action.request',
    title: '请求真实动作',
    summary:
      '把一个带 effectKey 的真实动作请求写入行动平面并授权；同一 effectKey 同时只允许一个未结算动作。',
    effectDomain: 'agency_authority',
    reversibility: 'reversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract:
      'ActionPlane.compileRequest — { capabilityId, params, effectKey, goalId?, taskId? }',
    outputContract: 'ExecutionReceipt + action_state（authorized）',
    prerequisiteState:
      '目标能力已注册；effectKey 上没有未结算动作；确认哈希绑定实际展示',
    expectedEvents: [
      'action_events：requested + authorized',
      'gate_receipts：confirmed_executed',
    ],
    idempotencyRule:
      '同 effectKey 的进行中动作阻止重复请求——这是真正的幂等边界；门本身没有 requestId 重放分支',
    failureRecovery: '请求与授权同事务；失败零动作状态',
  },
  {
    capabilityId: 'action.cancel',
    title: '取消尚未执行的真实动作',
    summary:
      '释放一个仍处于 authorized 的动作与 effectKey；不会调用适配器，也不会伪装成补偿。',
    effectDomain: 'agency_authority',
    reversibility: 'reversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract: 'ProposalGate.compileActionCancellation — { actionId }',
    outputContract: 'ExecutionReceipt + action_state（cancelled）',
    prerequisiteState:
      '动作处于 authorized，尚未写入 started；确认哈希绑定服务端渲染的完整动作请求与当前状态',
    expectedEvents: ['action_events：cancelled', 'gate_receipts：confirmed_executed'],
    idempotencyRule:
      'cancelled 为终态；状态切片与 SQLite 转移约束阻止重复取消或取消已开始动作',
    failureRecovery:
      '取消事件与回执同事务；失败时动作保持 authorized，effectKey 继续被占用',
  },
  {
    capabilityId: 'action.reconcile',
    title: '对账未确定的动作',
    summary:
      '对 completion_unknown 或中断在 started 的动作重新执行独立读回，按真实世界状态结算；读回仍不可用时拒绝猜测。',
    effectDomain: 'agency_authority',
    reversibility: 'reversible',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ requireRenderedContextHash: true }),
    dispatch: 'gate',
    inputContract: 'ProposalGate.compileActionReconciliation — { actionId }',
    outputContract:
      'ExecutionReceipt + action_events（reconciling? + settled）+ OutcomeObservation（读回一致时）',
    prerequisiteState:
      '动作处于 completion_unknown 或 started；其能力有已注册适配器；确认哈希绑定服务端渲染的动作状态',
    expectedEvents: [
      'action_events：reconciling（自 completion_unknown 时）与 settled',
      'outcome_observations：method=reconciliation_read（读回一致时与结算同事务）',
      'gate_receipts',
    ],
    idempotencyRule:
      '按当前状态推导；已结算的动作被拒绝，不会重复结算',
    failureRecovery:
      '读回路径仍不可用时只留失败回执，动作保持未结算并继续占用 effectKey，可稍后再对账',
  },
  {
    capabilityId: 'action.compensate',
    title: '撤销已验证的真实动作',
    summary:
      '对一个已验证成功的动作执行适配器声明的补偿路径，并以独立读回确认补偿本身真的落地；补偿失败或读回不一致时原效果仍视为存在。',
    effectDomain: 'local_effect',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({
      rateLimitPerDay: 24,
      notifyOwner: true,
      requireRenderedContextHash: true,
    }),
    dispatch: 'gate',
    inputContract: 'ProposalGate.compileActionCompensation — { actionId }',
    outputContract:
      'ExecutionReceipt + action_events（compensation_started + compensation_settled）+ OutcomeObservation',
    prerequisiteState:
      '动作处于 settled_succeeded；其能力的适配器声明了 compensate；确认哈希绑定服务端渲染',
    expectedEvents: [
      'action_events：compensation_started（先于效果，回执尚不可知）、compensation_settled',
      'outcome_observations：补偿后的独立读回（与结算同事务）',
      'rate_limit_consumptions',
      'gate_receipts',
    ],
    idempotencyRule:
      '同一动作只能补偿一次（compensation_started 只能离开 settled_succeeded）',
    failureRecovery:
      '补偿失败或读回不一致时状态回到 settled_succeeded：原效果仍然存在，不得当作已撤销；读回路径本身不可用时结算为 completion_unknown，同样按「原效果仍存在」处理',
  },
  {
    capabilityId: 'export.continuity.brief',
    title: '导出连续性简报（真实本机效果）',
    summary:
      '把当前 Workspace 的连续性简报写入本机文件；执行后由独立读回路径验证，只有读回一致才记为 VERIFIED_SUCCESS。',
    effectDomain: 'local_effect',
    reversibility: 'compensable',
    requiredApprover: 'owner_human',
    allowedPrincipals: ['human', 'mind', 'service'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({
      rateLimitPerDay: 24,
      notifyOwner: true,
      requireRenderedContextHash: true,
    }),
    dispatch: 'gate',
    inputContract:
      'ActionPlane.compileExecution — { actionId }（动作必须已 authorized）',
    outputContract:
      'ExecutionReceipt + action_events（started + settled）+ OutcomeObservation',
    prerequisiteState:
      '动作处于 authorized 或 settled_failed（重试）；Mind/service 主体还需持有未过期、范围包含、次数未用尽的 DelegationGrant',
    expectedEvents: [
      'action_events：started、settled',
      'outcome_observations：独立读回结果（与结算同事务）',
      'rate_limit_consumptions',
      'gate_receipts',
    ],
    idempotencyRule:
      'effectKey 决定目标文件；同一动作重放读回既有文件；重试递增 attemptNumber',
    failureRecovery:
      '写入超时或不确定时结算为 completion_unknown（绝不当作失败），进入 reconciling 由读回决定真实状态；读回不匹配的成功声明被拒绝',
  },
  {
    capabilityId: 'creation.followup.prepare',
    title: '自主准备后续创作任务（零消耗，待人工确认）',
    summary:
      '依赖任务结算且到期后，由本机服务主体在授权范围内自主运行确认时刻的 Prepare：装配上下文、渲染精确出站清单、生成一次性确认挑战。不发送、不消耗 Cognition；付费调用仍只能由人工确认（不变量 22 / A11）。',
    effectDomain: 'preparation',
    reversibility: 'compensable',
    requiredApprover: 'none',
    allowedPrincipals: ['service', 'human'],
    taintSensitive: true,
    taintCap: 'CONFIRM_REQUIRED',
    obligations: obligations({ rateLimitPerDay: 24, notifyOwner: true }),
    dispatch: 'gate',
    inputContract:
      'ActionPlane.compileActionRequest — { capabilityId: creation.followup.prepare, params: FollowUpPrepareParams, scopePath }，随后 compileActionExecution { actionId }',
    outputContract:
      'ExecutionReceipt + action_events（requested/authorized/started/settled）+ OutcomeObservation（独立读回进程内挑战）；成功回执经 attention.effect-notice 派生「已准备，待确认」卡片',
    prerequisiteState:
      '依赖平台任务已结算且 dueAt 已到；服务主体持有未过期、范围包含、次数未用尽的 DelegationGrant；同 effectKey 无未结算动作；同 requestId 无仍有效的挑战',
    expectedEvents: [
      'action_events：requested、authorized、started、settled',
      'outcome_observations：独立读回挑战（与结算同事务）',
      'rate_limit_consumptions',
      'delegation_uses',
      'gate_receipts',
      'attention_events：effect_notice（由注册规则派生）',
    ],
    idempotencyRule:
      'effectKey = followup-prepare:<scopePath>:<dependencySimulationId>；同键同时最多一个未结算动作；挑战有效期内不重复准备；挑战过期或进程重启后以新的 generation 重新准备并留下新回执',
    failureRecovery:
      '准备失败结算为 settled_failed 并留下回执；适配器超时报告 unknown 时结算为 completion_unknown（挑战可能已存在），只由独立读回决定后续；被拒绝（rejected_forbidden）时动作保持 authorized，治理记录变化后才再次尝试；三次失败后隔离为 failed；人工随时可经气闸自行准备',
  },
];

const REGISTRY_INDEX = new Map(
  CAPABILITY_REGISTRY.map((entry) => [entry.capabilityId, entry]),
);

if (REGISTRY_INDEX.size !== CAPABILITY_REGISTRY.length) {
  throw new Error('capability registry contains duplicate capability IDs');
}

export const findCapability = (
  capabilityId: string,
): CapabilityDefinition | null => REGISTRY_INDEX.get(capabilityId) ?? null;
