import {
  CapabilityReliabilitySchema,
  type ActionEvent,
  type CapabilityReliability,
  type ExecutionReceipt,
} from '@continuum/contracts';
import { cloneAndFreezeJson } from '@continuum/memory-kernel';

/**
 * Outcome learning — system-level experience, not model weights.
 *
 * The design constraint that shapes this file: a reliability model that
 * counts only errors of ACTION (failures, bad outcomes) can only ever
 * recommend more caution, because nothing in it ever gets cheaper. So every
 * counter here has a counterpart on the other side of the ledger: refusals,
 * expiries, and confirmations that never got executed are recorded exactly
 * like failures are. `interpretReliability` reads both directions and will
 * say "this gate is costing more than it saves" as readily as it says
 * "this capability is unreliable".
 *
 * Idea provenance: continuum_original (the two-sided ledger); "track tool
 * success rates" alone is industry_standard.
 */

export interface ReliabilityInput {
  readonly capabilityId: string;
  readonly actionEvents: readonly ActionEvent[];
  readonly gateReceipts: readonly {
    readonly capabilityId: string;
    readonly outcome: ExecutionReceipt['outcome'];
    readonly completedAt: string;
    readonly verdict: string;
  }[];
  /** Verified observation ids, so successes are counted from evidence. */
  readonly verifiedObservationIds: readonly string[];
  /** Corrections the owner made to results this capability produced. */
  readonly userCorrectionCount: number;
  readonly windowTo: string;
}

export const computeCapabilityReliability = (
  input: ReliabilityInput,
): CapabilityReliability => {
  const verified = new Set(input.verifiedObservationIds);
  const events = input.actionEvents.filter(
    (event) => event.capabilityId === input.capabilityId,
  );
  const receipts = input.gateReceipts.filter(
    (receipt) => receipt.capabilityId === input.capabilityId,
  );

  let attempts = 0;
  let verifiedSuccesses = 0;
  let unverifiedSuccesses = 0;
  let executionFailures = 0;
  let completionUnknown = 0;
  let compensations = 0;

  for (const event of events) {
    if (event.kind === 'started') attempts += 1;
    if (event.kind === 'compensation_settled') compensations += 1;
    if (event.kind !== 'settled') continue;
    const settlement = event.settlement;
    if (settlement === null) continue;
    if (settlement.outcome === 'succeeded') {
      if (
        settlement.observationId !== null &&
        verified.has(settlement.observationId)
      ) {
        verifiedSuccesses += 1;
      } else {
        unverifiedSuccesses += 1;
      }
    } else if (settlement.outcome === 'failed') {
      executionFailures += 1;
    } else {
      completionUnknown += 1;
    }
  }

  // The other side of the ledger: what the gate refused, voided, or asked
  // for and never got. These price the cost of caution.
  let declinedByPolicy = 0;
  let voidedStale = 0;
  let voidedExpired = 0;
  let confirmRequiredNotExecuted = 0;
  /**
   * Successful gate executions. Most capabilities have no action plane at
   * all, so counting only action attempts left their denominator empty and
   * made every refusal look like the whole story — the ratchet this file
   * exists to prevent, running in reverse.
   */
  let gateExecutions = 0;
  const timestamps: string[] = [];
  for (const receipt of receipts) {
    timestamps.push(receipt.completedAt);
    switch (receipt.outcome) {
      case 'executed':
      case 'confirmed_executed':
        gateExecutions += 1;
        break;
      case 'rejected_forbidden':
        declinedByPolicy += 1;
        break;
      case 'void_stale':
        voidedStale += 1;
        break;
      case 'void_expired':
        voidedExpired += 1;
        if (receipt.verdict === 'CONFIRM_REQUIRED') {
          confirmRequiredNotExecuted += 1;
        }
        break;
      case 'simulated':
        if (receipt.verdict === 'SIMULATION_ONLY') declinedByPolicy += 1;
        break;
      default:
        break;
    }
  }
  for (const event of events) timestamps.push(event.occurredAt);
  timestamps.sort();

  return CapabilityReliabilitySchema.parse({
    protocol: 'continuum.capability-reliability.v1',
    capabilityId: input.capabilityId,
    windowFrom: timestamps[0] ?? null,
    windowTo: input.windowTo,
    attempts,
    gateExecutions,
    verifiedSuccesses,
    unverifiedSuccesses,
    executionFailures,
    completionUnknown,
    compensations,
    declinedByPolicy,
    voidedStale,
    voidedExpired,
    confirmRequiredNotExecuted,
    userCorrections: input.userCorrectionCount,
  });
};

export interface ReliabilityReading {
  readonly capabilityId: string;
  /** Verified successes over attempts; null when there is no evidence yet. */
  readonly verifiedSuccessRate: number | null;
  /** Refusals+voids over all gate outcomes; the cost of caution. */
  readonly frictionRate: number | null;
  readonly sampleSize: number;
  readonly findings: readonly string[];
  /** Never a policy change — a statement of what the evidence supports. */
  readonly suggestion:
    | 'insufficient_evidence'
    | 'operating_normally'
    | 'reliability_concern'
    | 'verification_gap'
    | 'friction_concern';
}

const MINIMUM_SAMPLE = 5;

/**
 * Read the ledger honestly, including refusing to read it. Below the
 * minimum sample, the answer is 'insufficient_evidence' — not a cautious
 * default, which would be the ratchet wearing a different hat.
 */
export const interpretReliability = (
  reliability: CapabilityReliability,
): ReliabilityReading => {
  const findings: string[] = [];
  const attempts = reliability.attempts;
  const refusals =
    reliability.declinedByPolicy +
    reliability.voidedStale +
    reliability.voidedExpired;
  // Successes belong in the denominator. Counting only attempts made a
  // capability that executed 200 times and was voided 5 read as 100%
  // friction.
  const gateOutcomes = refusals + Math.max(attempts, reliability.gateExecutions);
  const verifiedSuccessRate =
    attempts === 0 ? null : reliability.verifiedSuccesses / attempts;
  const frictionRate = gateOutcomes === 0 ? null : refusals / gateOutcomes;
  const sampleSize = gateOutcomes;

  if (sampleSize < MINIMUM_SAMPLE) {
    return cloneAndFreezeJson({
      capabilityId: reliability.capabilityId,
      verifiedSuccessRate,
      frictionRate,
      sampleSize,
      findings: [
        `only ${String(sampleSize)} recorded outcome(s); below the ${String(MINIMUM_SAMPLE)}-sample floor this ledger supports no conclusion in either direction`,
      ],
      suggestion: 'insufficient_evidence',
    }) as ReliabilityReading;
  }

  if (reliability.completionUnknown > 0) {
    findings.push(
      `${String(reliability.completionUnknown)} attempt(s) ended in completion_unknown and still need reconciliation before their real-world state is known`,
    );
  }
  if (reliability.unverifiedSuccesses > 0) {
    findings.push(
      `${String(reliability.unverifiedSuccesses)} success(es) were claimed without a matching verified read-back`,
    );
  }
  if (reliability.userCorrections > 0) {
    findings.push(
      `the owner corrected ${String(reliability.userCorrections)} result(s) this capability produced`,
    );
  }
  if (
    reliability.voidedStale + reliability.voidedExpired > 0 ||
    reliability.confirmRequiredNotExecuted > 0
  ) {
    findings.push(
      `${String(reliability.voidedStale)} stale and ${String(reliability.voidedExpired)} expired decision(s) were discarded before execution; ${String(reliability.confirmRequiredNotExecuted)} of those had already asked the owner to confirm`,
    );
  }

  const failureRate =
    attempts === 0
      ? 0
      : (reliability.executionFailures + reliability.completionUnknown) /
        attempts;

  let suggestion: ReliabilityReading['suggestion'] = 'operating_normally';
  if (failureRate > 0.34) {
    suggestion = 'reliability_concern';
    findings.push(
      'more than a third of attempts failed or ended unknown; this capability needs repair before it is relied on',
    );
  } else if (
    reliability.unverifiedSuccesses > reliability.verifiedSuccesses &&
    reliability.unverifiedSuccesses > 0
  ) {
    suggestion = 'verification_gap';
    findings.push(
      'most successes are unverified: the verify path, not the execute path, is what needs attention',
    );
  } else if (frictionRate !== null && frictionRate > 0.5) {
    // The anti-ratchet branch: caution is being priced too.
    suggestion = 'friction_concern';
    findings.push(
      'over half of this capability’s gate outcomes were refusals or voided decisions rather than executions; the constraint, TTL, or slice definition may be mis-scoped rather than the capability being unsafe',
    );
  }
  if (findings.length === 0) {
    findings.push(
      'attempts, verifications, and refusals are all within normal ranges for this window',
    );
  }

  return cloneAndFreezeJson({
    capabilityId: reliability.capabilityId,
    verifiedSuccessRate,
    frictionRate,
    sampleSize,
    findings,
    suggestion,
  }) as ReliabilityReading;
};
