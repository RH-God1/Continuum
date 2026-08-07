import type {
  EffectDomain,
  PolicyObligations,
  PolicyVerdict,
  PrincipalKind,
  RequiredApprover,
  Reversibility,
} from '@continuum/contracts';

/**
 * ADR-002: the capability manifest is generative, not documentary. This
 * registry is the single source that drives the policy engine's gate table,
 * the generated docs/CAPABILITIES.md, and the per-capability property tests.
 * Hand-maintained copies of any of those are forbidden — they drift.
 */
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
   * dedicated-flow: implemented behind its own hardened entry (egress
   *   consent flows); proposal compilation lands when those flows migrate.
   * declared: contract reserved for a frozen-order step not yet built.
   */
  readonly dispatch: 'gate' | 'dedicated-flow' | 'declared';
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1_000;

const obligations = (
  overrides: Partial<PolicyObligations> = {},
): PolicyObligations => ({
  decisionTtlMs: FIFTEEN_MINUTES_MS,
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
    obligations: obligations({ notifyOwner: true }),
    dispatch: 'dedicated-flow',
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
    taintCap: 'SIMULATION_ONLY',
    obligations: obligations({ notifyOwner: true }),
    dispatch: 'dedicated-flow',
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
    obligations: obligations({ rateLimitPerDay: 7, notifyOwner: true }),
    dispatch: 'gate',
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
