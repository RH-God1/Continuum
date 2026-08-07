import {
  CONTINUUM_POLICY_VERSION,
  PolicyDecisionSchema,
  ProposalEnvelopeSchema,
  type PolicyDecision,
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
 * The asymmetric half of ADR-002: contracts are symmetric across principals,
 * policy is not. Pure and deterministic — identical (proposal, decidedAt)
 * always yields the identical decision, so the gate re-derives decisions to
 * verify them instead of trusting callers.
 */
export const evaluateProposal = (
  rawProposal: ProposalEnvelope,
  decidedAtIso: string,
): PolicyDecision => {
  const proposal = ProposalEnvelopeSchema.parse(rawProposal);
  const decidedAt = CanonicalTimestampSchema.parse(decidedAtIso);
  if (decidedAt < proposal.createdAt) {
    return fail('a policy decision cannot predate its proposal');
  }
  const proposalSha256 = sha256CanonicalJson(proposal);
  const capability = findCapability(proposal.capabilityId);
  if (capability === null) {
    return fail(`unknown capability ${proposal.capabilityId} is refused outright`);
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
      reasons,
      obligations: capability.obligations,
      policyVersion: CONTINUUM_POLICY_VERSION,
      decidedAt,
      expiresAt,
    }),
  ) as PolicyDecision;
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
      reasons.push('an internal service requires human confirmation for effects');
      return 'CONFIRM_REQUIRED';
    }
  }
};
