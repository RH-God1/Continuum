/**
 * Continuity engine (Phase G2) — pure decisions over records:
 *   Outcome  ← settled task + prepare-time resolution + generated text (INV-5)
 *   Proposal ← settled outcome that makes a dependent lane worth attention
 *              (INV-2: abstention is the default; the worthiness predicate,
 *              the suppressing-constraint check and the attention budget must
 *              all pass, otherwise an Abstention record is produced instead)
 *   Validation ← Proposal + Authorization objects ONLY (INV-1)
 * The server persists what these return; nothing here touches storage.
 */
import { checkHardConstraints, type AppliedConstraint, type Resolution, type ResolvableRecord } from './resolver.js';
import type { AbstentionRecord, AuthorizationRecord, OutcomeRecord, ProposalRecord } from './store.js';

export const ATTENTION_BUDGET = 3;
export const PROPOSAL_SUPPRESS_SUBJECT_PREFIX = 'proposal.suppress:';

// ---------------------------------------------------------------- Outcome
export const buildOutcome = (input: {
  readonly workspaceId: string;
  readonly actionId: string;
  readonly requestId: string;
  readonly scopePath: string;
  readonly settledAt: string;
  readonly resolution: Resolution | null;
  readonly hardRecords: readonly Pick<ResolvableRecord, 'memoryId' | 'type' | 'canonicalClaim'>[];
  readonly generatedTexts: readonly { readonly where: string; readonly text: string }[];
  readonly regenerated: number;
}): Omit<OutcomeRecord, 'createdAt'> => {
  const violations = checkHardConstraints(input.generatedTexts, input.hardRecords);
  return {
    outcomeId: `out_${input.actionId.replace(/^acn_/u, '')}`,
    workspaceId: input.workspaceId,
    actionId: input.actionId,
    requestId: input.requestId,
    scopePath: input.scopePath,
    status: violations.length === 0 ? 'ok' : 'blocked',
    reason: violations.length === 0 ? null : `HARD_CONSTRAINT_VIOLATION: ${violations.map((v) => `${v.memoryId} "${v.phrase}" in ${v.where}`).join('; ')}`,
    resolution: input.resolution,
    violations,
    regenerated: input.regenerated,
    settledAt: input.settledAt,
  };
};

// --------------------------------------------------------------- Proposal
export interface ProposalCandidateLane {
  readonly platform: string;
  readonly scopePath: string;
  readonly dependsOnPlatform: string | null;
  readonly state: string;
  readonly hasOpenProposal: boolean;
  readonly reliesOn: readonly string[];
}

export type ProposeDecision =
  | { readonly kind: 'proposal'; readonly proposal: Omit<ProposalRecord, 'status' | 'decision' | 'createdAt' | 'updatedAt' | 'validation'> }
  | { readonly kind: 'abstention'; readonly abstention: Omit<AbstentionRecord, 'createdAt'> };

/**
 * INV-2 ABSTAIN_DEFAULT. Emits a proposal only when every field of the
 * worthiness predicate is populated from real data, no suppressing constraint
 * matches, and the attention budget has room. Every other path is an
 * Abstention with its trigger and reason (and the suppressing constraint when
 * that is the cause).
 */
export const proposeFromOutcome = (input: {
  readonly workspaceId: string;
  readonly outcome: Pick<OutcomeRecord, 'outcomeId' | 'actionId' | 'scopePath' | 'status' | 'settledAt'>;
  readonly settledPlatform: string;
  readonly lanes: readonly ProposalCandidateLane[];
  readonly constraints: readonly Pick<ResolvableRecord, 'memoryId' | 'subject' | 'canonicalClaim' | 'scopePath' | 'status' | 'validUntil' | 'workspaceId'>[];
  readonly attentionItemsNow: number;
  readonly now: string;
  readonly graceMs: number;
  /** Phase H invariant B: the constraint ids governing the candidate lane right now (resolver output); every one is cited in `reliesOn`. */
  readonly governing?: readonly string[];
  /** Phase H: a proposal re-issued after the governing set changed carries a revision so the Day-2 object is distinct from the superseded one. */
  readonly revision?: number;
}): ProposeDecision => {
  const trigger = { settledOutcomeRef: input.outcome.outcomeId, scopePath: input.outcome.scopePath };
  const abstain = (reason: AbstentionRecord['reason'], detail: string, ref: string | null = null): ProposeDecision => ({
    kind: 'abstention',
    abstention: { abstentionId: `abs_${input.outcome.actionId.replace(/^acn_/u, '')}_${reason}`, workspaceId: input.workspaceId, trigger, reason, detail, suppressingConstraintRef: ref },
  });
  if (input.outcome.status !== 'ok') return abstain('no_candidate', `settled outcome is ${input.outcome.status}; nothing worth proposing on a blocked output`);
  const candidate = input.lanes.find((lane) => lane.dependsOnPlatform === input.settledPlatform && lane.state === 'ready');
  if (candidate === undefined) return abstain('no_candidate', `no lane became ready because ${input.settledPlatform} settled`);
  if (candidate.hasOpenProposal) return abstain('already_proposed', `${candidate.platform} already has an open proposal`);
  // suppressing constraint: an active, unexpired memory whose subject is
  // `proposal.suppress:<platform>` (or `proposal.suppress:*`) in scope.
  const suppressing = input.constraints.find((c) =>
    c.workspaceId === input.workspaceId &&
    c.status === 'active' &&
    (c.validUntil === undefined || c.validUntil > input.now) &&
    (c.subject === `${PROPOSAL_SUPPRESS_SUBJECT_PREFIX}${candidate.platform}` || c.subject === `${PROPOSAL_SUPPRESS_SUBJECT_PREFIX}*`) &&
    (candidate.scopePath === c.scopePath || candidate.scopePath.startsWith(`${c.scopePath.replace(/\/+$/u, '')}/`)),
  );
  if (suppressing !== undefined) {
    return abstain('suppressing_constraint', `a declined-derived constraint suppresses proposals for ${candidate.platform}: ${suppressing.canonicalClaim}`, suppressing.memoryId);
  }
  if (input.attentionItemsNow >= ATTENTION_BUDGET) {
    return abstain('attention_budget_exhausted', `Today already holds ${String(input.attentionItemsNow)} attention items (budget ${String(ATTENTION_BUDGET)})`);
  }
  const whyThis = `${candidate.platform} continues the same piece and became ready because ${input.settledPlatform} settled`;
  const whyNow = `due ${String(Math.round(input.graceMs / 1000))}s after the ${input.settledPlatform} settlement at ${input.outcome.settledAt}`;
  const reliesOn = [...new Set([input.outcome.outcomeId, ...candidate.reliesOn, ...(input.governing ?? [])])];
  const worthAttentionBecause = 'preparing it costs nothing and holds at your confirmation; leaving it idle stalls the piece';
  if (whyThis.length === 0 || whyNow.length === 0 || reliesOn.length === 0 || worthAttentionBecause.length === 0) {
    return abstain('not_worthy', 'worthiness predicate incomplete');
  }
  return {
    kind: 'proposal',
    proposal: {
      proposalId: `prp2_${input.outcome.actionId.replace(/^acn_/u, '')}_${candidate.platform}${(input.revision ?? 0) > 0 ? `_r${String(input.revision)}` : ''}`,
      workspaceId: input.workspaceId,
      trigger,
      proposedAction: { capabilityId: 'creation.followup.prepare', scopePath: candidate.scopePath, platform: candidate.platform, class: 'prepare' },
      whyThis,
      whyNow,
      reliesOn,
      worthAttentionBecause,
      expectedCost: { spend: 0, attentionItems: 1 },
      proposedTime: new Date(Date.parse(input.outcome.settledAt) + input.graceMs).toISOString(),
      authorizationRef: null,
    },
  };
};

// ------------------------------------------------------------- Validator
export interface ValidationVerdict {
  readonly verdict: 'auto_approved' | 'human_required' | 'rejected';
  readonly reasons: readonly string[];
  readonly authorizationRef: string | null;
}

/**
 * INV-1 MEMORY_NEVER_AUTHORITY: this function's only autonomy input is the
 * list of Authorization objects. It has no parameter for memories or
 * constraints — authorization-shaped text in a memory row cannot reach it.
 */
export const validateProposal = (input: {
  readonly proposal: Pick<ProposalRecord, 'proposedAction' | 'workspaceId' | 'expectedCost'>;
  readonly authorizations: readonly AuthorizationRecord[];
  readonly now: string;
  readonly usesToday: (authorizationId: string) => number;
}): ValidationVerdict => {
  const reasons: string[] = [];
  if (input.proposal.expectedCost.spend !== 0) reasons.push('cost_cap: proposals with spend are never auto-approvable');
  if (input.proposal.proposedAction.class !== 'prepare') reasons.push('class: only prepare-class actions may be auto-approved; outbound/send needs human confirmation');
  if (reasons.length > 0) return { verdict: 'human_required', reasons, authorizationRef: null };
  const matching = input.authorizations.filter((auth) =>
    auth.workspaceId === input.proposal.workspaceId &&
    auth.status === 'active' &&
    auth.class === 'prepare' &&
    auth.expiresAt > input.now &&
    (input.proposal.proposedAction.scopePath === auth.scopePath || input.proposal.proposedAction.scopePath.startsWith(`${auth.scopePath.replace(/\/+$/u, '')}/`)),
  );
  if (matching.length === 0) {
    return { verdict: 'human_required', reasons: ['no_authorization_object: no active prepare-class Authorization covers this scope (memory text is not authority)'], authorizationRef: null };
  }
  const usable = matching.find((auth) =>
    (auth.limits.maxPerDay === null || input.usesToday(auth.authorizationId) < auth.limits.maxPerDay),
  );
  if (usable === undefined) {
    return { verdict: 'rejected', reasons: ['limit_exhausted: every matching Authorization has used its daily limit'], authorizationRef: matching[0]?.authorizationId ?? null };
  }
  return { verdict: 'auto_approved', reasons: [`authorized by ${usable.authorizationId} (prepare, scope ${usable.scopePath}, expires ${usable.expiresAt})`], authorizationRef: usable.authorizationId };
};

/** D5 chip: which applied constraints shaped this outcome, by correction ordinal. */
export const shapedBy = (
  applied: readonly AppliedConstraint[] | undefined,
  ordinals: ReadonlyMap<string, number>,
): readonly { readonly memoryId: string; readonly ordinal: number | null; readonly class: 'hard' | 'soft'; readonly statement: string }[] =>
  Object.freeze((applied ?? []).map((entry) => ({ memoryId: entry.memoryId, ordinal: ordinals.get(entry.memoryId) ?? null, class: entry.class, statement: entry.statement })));
