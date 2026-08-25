import type { PrincipalKind } from '@continuum/contracts';
import {
  CONTINUUM_POLICY_VERSION,
  PolicyDecisionSchema,
  PolicyStoredContextSchema,
  ProposalEnvelopeSchema,
  type PolicyDecision,
  type PolicyStoredContext,
  type PolicyVerdict,
  type ProposalEnvelope,
} from '@continuum/contracts';
import {
  CanonicalTimestampSchema,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
} from '@continuum/memory-kernel';

import { findCapability, type CapabilityDefinition } from './capabilities.js';
import { deterministicId } from './ids.js';

const fail = (message: string): never => {
  throw new Error(message);
};

const VERDICT_SEVERITY: Readonly<Record<PolicyVerdict, number>> = {
  ALLOW: 0,
  CONFIRM_REQUIRED: 1,
  SIMULATION_ONLY: 2,
  FORBIDDEN: 3,
};

const strictest = (
  left: PolicyVerdict,
  right: PolicyVerdict,
): PolicyVerdict =>
  VERDICT_SEVERITY[left] >= VERDICT_SEVERITY[right] ? left : right;

/**
 * Effect domains where a non-human principal needs an explicit delegation
 * grant. Simulation and attention are excluded by design: simulation space
 * is already the sandbox that makes autonomous reasoning safe, and a worker
 * is already pinned to a registered deterministic rule.
 */
const DELEGATION_GATED_DOMAINS: ReadonlySet<string> = new Set([
  'memory_authority',
  'external_egress',
  'agency_authority',
  'lineage_authority',
  'local_effect',
  'preparation',
]);

/**
 * Whether this principal needs a delegation grant for this effect domain.
 * Exported so surfaces that PREVIEW reachability ask the policy instead of
 * re-implementing the rule — the previous copy demanded a grant even for
 * simulation, which policy exempts.
 */
export const delegationRequiredFor = (
  effectDomain: string,
  principalKind: PrincipalKind,
): boolean =>
  principalKind !== 'human' && DELEGATION_GATED_DOMAINS.has(effectDomain);

/**
 * Stored-state inputs the policy weighs beyond the proposal itself. The
 * gate computes this from authority, hashes the exact slice, and the
 * decision carries it — so execution can re-derive the identical decision
 * and void it if the constraint set or grant moved in between.
 */
export interface PolicyStoredInputs {
  /** Applicable constraint caps, already resolved against this proposal. */
  readonly constraintCap: PolicyVerdict | null;
  readonly appliedConstraintIds: readonly string[];
  /** Delegation outcome for non-human principals. */
  readonly delegation: {
    readonly granted: boolean;
    readonly grantId: string | null;
    readonly reason: string;
  };
  /** Hash of the exact stored slice these inputs were derived from. */
  readonly sliceSha256: string;
}

/**
 * A decision made with no stored context at all. Kept explicit rather than
 * defaulted: a caller that skips constraint resolution should have to say
 * so, not get an empty set silently.
 */
export const emptyStoredInputs = (): PolicyStoredInputs => ({
  constraintCap: null,
  appliedConstraintIds: [],
  delegation: {
    granted: true,
    grantId: null,
    reason: 'no delegation check applies to this proposal',
  },
  sliceSha256: sha256CanonicalJson({
    constraints: [],
    delegation: null,
  }),
});

/**
 * The asymmetric half of ADR-002: contracts are symmetric across principals,
 * policy is not. Pure and deterministic — identical (proposal, decidedAt,
 * storedInputs) always yields the identical decision, so the gate re-derives
 * decisions to verify them instead of trusting callers.
 *
 * Composition is one-directional: constraints and delegation can only make
 * the verdict stricter. A constraint cannot authorise something the base
 * policy refuses, and a delegation grant cannot lift a human-confirmation
 * requirement — it only decides whether a non-human principal may propose
 * at all.
 */
export const evaluateProposal = (
  rawProposal: ProposalEnvelope,
  decidedAtIso: string,
  storedInputs: PolicyStoredInputs = emptyStoredInputs(),
  options: { readonly effectiveCapabilityId?: string } = {},
): PolicyDecision => {
  const proposal = ProposalEnvelopeSchema.parse(rawProposal);
  const decidedAt = CanonicalTimestampSchema.parse(decidedAtIso);
  if (decidedAt < proposal.createdAt) {
    return fail('a policy decision cannot predate its proposal');
  }
  const proposalSha256 = sha256CanonicalJson(proposal);
  const capabilityId = options.effectiveCapabilityId ?? proposal.capabilityId;
  const capability = findCapability(capabilityId);
  if (capability === null) {
    return fail(`unknown capability ${capabilityId} is refused outright`);
  }
  const reasons: string[] = [];
  let verdict = baseVerdict(proposal, capability, reasons);
  if (
    capability.taintSensitive &&
    proposal.evidenceTaint === 'external_untrusted'
  ) {
    // Recorded even when the verdict already sits at the cap: a decision
    // over tainted evidence must say so, or the audit trail understates
    // what the policy actually weighed.
    verdict = strictest(verdict, capability.taintCap);
    reasons.push(
      `evidence includes external_untrusted content; capability caps at ${capability.taintCap}`,
    );
  }
  if (
    proposal.principal.kind !== 'human' &&
    DELEGATION_GATED_DOMAINS.has(capability.effectDomain)
  ) {
    // A grant is required to touch authority or the world — not to think.
    // Simulation is already the sandbox, and a worker is already bound to
    // its registered rule; demanding grants there would add ceremony
    // without adding a boundary.
    if (!storedInputs.delegation.granted) {
      verdict = 'FORBIDDEN';
      reasons.push(`delegation refused: ${storedInputs.delegation.reason}`);
    } else if (storedInputs.delegation.grantId !== null) {
      reasons.push(
        `delegation grant ${storedInputs.delegation.grantId} admits this principal`,
      );
    }
  }
  if (storedInputs.constraintCap !== null) {
    verdict = strictest(verdict, storedInputs.constraintCap);
    reasons.push(
      `declared constraints (${storedInputs.appliedConstraintIds.join(', ')}) cap this capability at ${storedInputs.constraintCap}`,
    );
  }
  const policyContext: PolicyStoredContext = PolicyStoredContextSchema.parse({
    sliceSha256: storedInputs.sliceSha256,
    appliedConstraintIds: [...storedInputs.appliedConstraintIds].sort(),
    delegationGrantId: storedInputs.delegation.grantId,
  });
  const expiresAt = new Date(
    Date.parse(decidedAt) + capability.obligations.decisionTtlMs,
  ).toISOString();
  return cloneAndFreezeJson(
    PolicyDecisionSchema.parse({
      protocol: 'continuum.policy-decision.v1',
      decisionId: deterministicId('pdc', 'continuum.policy-decision.v1', [
        proposal.proposalId,
        proposalSha256,
        CONTINUUM_POLICY_VERSION,
        decidedAt,
        policyContext.sliceSha256,
      ]),
      proposalId: proposal.proposalId,
      proposalSha256,
      verdict,
      axes: {
        effectDomain: capability.effectDomain,
        reversibility: capability.reversibility,
        requiredApprover: capability.requiredApprover,
      },
      evidenceTaint: proposal.evidenceTaint,
      reasons: reasons.slice(0, 16),
      obligations: capability.obligations,
      policyContext,
      policyVersion: CONTINUUM_POLICY_VERSION,
      decidedAt,
      expiresAt,
    }),
  ) as PolicyDecision;
};

/**
 * The base verdict for a principal on a capability, before stored context.
 * Exported so surfaces that PREVIEW what a principal may ask for read the
 * same function the gate decides with — a second hand-written copy drifts,
 * and a preview that disagrees with the gate is worse than no preview.
 */
export const previewBaseVerdict = (
  capabilityId: string,
  principalKind: PrincipalKind,
): PolicyVerdict => {
  const capability = findCapability(capabilityId);
  if (capability === null) return 'FORBIDDEN';
  return baseVerdict(
    {
      capabilityId,
      principal: { kind: principalKind, ruleId: null, ruleVersion: null },
    } as unknown as ProposalEnvelope,
    capability,
    [],
  );
};

const baseVerdict = (
  proposal: ProposalEnvelope,
  capability: CapabilityDefinition,
  reasons: string[],
): PolicyVerdict => {
  const kind = proposal.principal.kind;
  if (!capability.allowedPrincipals.includes(kind)) {
    reasons.push(
      `principal kind ${kind} is not an allowed principal for ${capability.capabilityId}`,
    );
    return 'FORBIDDEN';
  }
  switch (kind) {
    case 'human': {
      if (
        capability.requiredApprover === 'none' &&
        capability.reversibility === 'reversible'
      ) {
        reasons.push('human owner may self-approve reversible low-risk actions');
        return 'ALLOW';
      }
      reasons.push('effectful action requires explicit human confirmation');
      return 'CONFIRM_REQUIRED';
    }
    case 'mind': {
      if (capability.effectDomain === 'simulation') {
        reasons.push('a mind may act autonomously only in simulation space');
        return 'SIMULATION_ONLY';
      }
      reasons.push('a mind can self-approve nothing outside simulation space');
      return 'CONFIRM_REQUIRED';
    }
    case 'worker': {
      if (
        capability.effectDomain === 'attention' &&
        capability.requiredApprover === 'none'
      ) {
        reasons.push(
          `worker rule ${proposal.principal.ruleId ?? 'unknown'}@${proposal.principal.ruleVersion ?? '?'} emits within its registered attention surface`,
        );
        return 'ALLOW';
      }
      reasons.push('a worker may only emit its registered attention items');
      return 'FORBIDDEN';
    }
    case 'service': {
      if (capability.effectDomain === 'simulation') {
        reasons.push('an internal service may act autonomously only in simulation space');
        return 'SIMULATION_ONLY';
      }
      /**
       * Autonomy of initiative, never of spend (A11 / Invariants 22, 80): a
       * delegated internal service may self-execute a PREPARATION — an
       * in-process, zero-spend, expiring step whose registry entry names no
       * approver; preparing a follow-up up to the spend line is the
       * canonical case. Delegation (a live, in-scope, unexhausted grant) and
       * declared constraints are weighed after this base verdict and can
       * only tighten it. Every world-touching domain (external_egress,
       * local_effect, memory_authority, lineage_authority) and every
       * capability with an owner-human approver stays CONFIRM_REQUIRED for
       * a service exactly as before.
       */
      if (
        capability.effectDomain === 'preparation' &&
        capability.requiredApprover === 'none'
      ) {
        reasons.push(
          'a delegated internal service may self-execute a zero-spend preparation whose registry entry names no approver; delegation and constraints are weighed separately',
        );
        return 'ALLOW';
      }
      reasons.push('an internal service requires human confirmation for effects');
      return 'CONFIRM_REQUIRED';
    }
  }
};
