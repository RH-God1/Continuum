import { cloneAndFreezeJson, type JsonValue } from '@continuum/memory-kernel';

import {
  ASSURANCE_PROGRAM_PROTOCOL,
  ASSURANCE_LEVELS,
  DEFECT_ASSURANCE_LEVELS,
  NON_EQUIVOCATION_LEVELS,
  TRUST_INDEPENDENCE_LEVELS,
} from './constants.js';
import {
  canonicalObjectDigest,
  compareCanonicalStrings,
  type Sha256Digest,
} from './encoding.js';
import {
  AssuranceProgramSchema,
  DigestSchema,
  OpaqueIdSchema,
  type AssuranceLevel,
  type AssuranceProgram,
  type CheckpointLifecycleState,
  type DefectAssuranceAssessment,
  type DefectAssuranceLevel,
  type IndependentCryptoReviewLevel,
  type NonEquivocationLevel,
  type ProductionGateAssessment,
  type TrustIndependenceAssessment,
  type TrustIndependenceLevel,
} from './schemas.js';

const fail = (message: string): never => {
  throw new Error(message);
};

/**
 * This digest is pinned by the conformance-corpus test. It identifies the
 * machine-readable vector manifest and Reject Coverage Matrix, not a claim
 * that an independent party has reviewed either artifact.
 */
export const LOCAL_CONFORMANCE_CORPUS_DIGEST =
  'sha256:59d03f252b60e893c3d2c5b6732721a24ab5322e6e5e35c22ff5afb00f5eb9f3' as const;

export const LOCAL_ASSURANCE_PROGRAM: AssuranceProgram =
  AssuranceProgramSchema.parse({
    protocol: ASSURANCE_PROGRAM_PROTOCOL,
    program_id: 'colophon-seal-assurance-program-v0.2',
    corpus_digest: LOCAL_CONFORMANCE_CORPUS_DIGEST,
    normative_accept_and_reject_vectors: true,
    reject_coverage_matrix_complete: true,
    naive_oracles: true,
    property_testing: true,
    structure_aware_fuzzing: true,
    independently_reviewed_spec: false,
    independently_reviewed_corpus: false,
    independent_spec_implementation: false,
    public_spec: false,
    public_verifier: false,
    independently_buildable_verifier: false,
    externally_maintained_implementation: false,
    independent_crypto_review: 'none',
  });

const rank = <Value extends string>(
  ordered: readonly Value[],
  value: Value,
): number => ordered.indexOf(value);

export const evidenceAtLeast = (
  actual: AssuranceLevel | null,
  required: AssuranceLevel,
): boolean =>
  actual !== null && rank(ASSURANCE_LEVELS, actual) >= rank(ASSURANCE_LEVELS, required);

export const nonEquivocationAtLeast = (
  actual: NonEquivocationLevel,
  required: NonEquivocationLevel,
): boolean =>
  rank(NON_EQUIVOCATION_LEVELS, actual) >=
  rank(NON_EQUIVOCATION_LEVELS, required);

export const defectAssuranceAtLeast = (
  actual: DefectAssuranceLevel,
  required: DefectAssuranceLevel,
): boolean =>
  rank(DEFECT_ASSURANCE_LEVELS, actual) >=
  rank(DEFECT_ASSURANCE_LEVELS, required);

export const trustIndependenceAtLeast = (
  actual: TrustIndependenceLevel,
  required: TrustIndependenceLevel,
): boolean =>
  rank(TRUST_INDEPENDENCE_LEVELS, actual) >=
  rank(TRUST_INDEPENDENCE_LEVELS, required);

const reviewAtLeast = (
  actual: IndependentCryptoReviewLevel,
  required: IndependentCryptoReviewLevel,
): boolean => {
  const levels: readonly IndependentCryptoReviewLevel[] = [
    'none',
    'design',
    'implementation',
  ];
  return rank(levels, actual) >= rank(levels, required);
};

export const deriveDefectAssurance = (
  rawProgram: unknown,
): DefectAssuranceAssessment => {
  const program = AssuranceProgramSchema.parse(rawProgram);
  let level: DefectAssuranceLevel = 'D0_basic_examples';
  if (
    program.normative_accept_and_reject_vectors &&
    program.reject_coverage_matrix_complete
  ) {
    level = 'D1_normative_accept_and_reject_vectors';
  }
  if (
    level === 'D1_normative_accept_and_reject_vectors' &&
    program.naive_oracles &&
    program.property_testing &&
    program.structure_aware_fuzzing
  ) {
    level = 'D2_naive_oracles_property_testing_fuzzing';
  }
  if (
    defectAssuranceAtLeast(level, 'D2_naive_oracles_property_testing_fuzzing') &&
    program.independently_reviewed_spec &&
    program.independently_reviewed_corpus &&
    reviewAtLeast(program.independent_crypto_review, 'design')
  ) {
    level = 'D3_independently_reviewed_spec_and_corpus';
  }
  if (
    level === 'D3_independently_reviewed_spec_and_corpus' &&
    program.independent_spec_implementation &&
    reviewAtLeast(program.independent_crypto_review, 'implementation')
  ) {
    level = 'D4_independent_spec_implementation';
  }
  return cloneAndFreezeJson({
    level,
    program_id: program.program_id,
    corpus_digest: program.corpus_digest,
    evidence_status: 'local_gate_recorded_not_independent',
  }) as DefectAssuranceAssessment;
};

export const deriveTrustIndependence = (
  rawProgram: unknown,
): TrustIndependenceAssessment => {
  const program = AssuranceProgramSchema.parse(rawProgram);
  let level: TrustIndependenceLevel = 'T0_official_binary_only';
  if (program.public_spec && program.public_verifier) {
    level = 'T1_open_spec_and_open_verifier';
  }
  if (
    level === 'T1_open_spec_and_open_verifier' &&
    program.independently_buildable_verifier
  ) {
    level = 'T2_independently_buildable_verifier';
  }
  if (
    level === 'T2_independently_buildable_verifier' &&
    program.externally_maintained_implementation
  ) {
    level = 'T3_externally_maintained_implementation';
  }
  return cloneAndFreezeJson({
    level,
    public_spec: program.public_spec,
    public_verifier: program.public_verifier,
    independently_buildable_verifier: program.independently_buildable_verifier,
    independent_spec_implementation: program.independent_spec_implementation,
    externally_maintained_implementation:
      program.externally_maintained_implementation,
    detail:
      level === 'T0_official_binary_only'
        ? 'The current CLI and API share the official core; no independent build or external implementation receipt is installed.'
        : 'Trust independence is derived only from the separately verified release program fields shown here.',
  }) as TrustIndependenceAssessment;
};

export interface StatusFreshnessEvidence {
  readonly supersessionFresh: boolean;
  readonly keyStatusFresh: boolean;
  readonly anchorStatusFresh: boolean;
}

export interface ProductionGateInput {
  readonly evidenceLevel: AssuranceLevel | null;
  readonly nonEquivocationLevel: NonEquivocationLevel;
  readonly defectAssuranceLevel: DefectAssuranceLevel;
  readonly trustIndependenceLevel: TrustIndependenceLevel;
  readonly independentCryptoReview: IndependentCryptoReviewLevel;
  readonly statusFreshness: StatusFreshnessEvidence;
}

const gate = (
  target: ProductionGateAssessment['target'],
  blockers: readonly string[],
): ProductionGateAssessment => ({
  target,
  eligible: blockers.length === 0,
  blockers: [...blockers].sort(compareCanonicalStrings),
});

export const evaluateProductionGates = (
  input: ProductionGateInput,
): readonly ProductionGateAssessment[] => {
  if (
    typeof input.statusFreshness.supersessionFresh !== 'boolean' ||
    typeof input.statusFreshness.keyStatusFresh !== 'boolean' ||
    typeof input.statusFreshness.anchorStatusFresh !== 'boolean'
  ) {
    fail('PRODUCTION_GATE_FRESHNESS_INPUT_INVALID');
  }
  const a3Blockers: string[] = [];
  if (!evidenceAtLeast(input.evidenceLevel, 'A3_transparency_anchored')) {
    a3Blockers.push('EVIDENCE_BELOW_A3');
  }
  if (
    !nonEquivocationAtLeast(
      input.nonEquivocationLevel,
      'N2_consistency_validated_and_anchored',
    )
  ) {
    a3Blockers.push('NON_EQUIVOCATION_BELOW_N2');
  }
  if (
    !defectAssuranceAtLeast(
      input.defectAssuranceLevel,
      'D2_naive_oracles_property_testing_fuzzing',
    )
  ) {
    a3Blockers.push('DEFECT_ASSURANCE_BELOW_D2');
  }
  if (!reviewAtLeast(input.independentCryptoReview, 'design')) {
    a3Blockers.push('INDEPENDENT_DESIGN_REVIEW_NOT_COMPLETED');
  }

  const a4Blockers = [...a3Blockers].filter(
    (blocker) => blocker !== 'EVIDENCE_BELOW_A3',
  );
  if (!evidenceAtLeast(input.evidenceLevel, 'A4_current_status_checked')) {
    a4Blockers.push('EVIDENCE_BELOW_A4');
  }
  if (
    !defectAssuranceAtLeast(
      input.defectAssuranceLevel,
      'D4_independent_spec_implementation',
    )
  ) {
    a4Blockers.push('DEFECT_ASSURANCE_BELOW_D4');
  }
  if (
    !trustIndependenceAtLeast(
      input.trustIndependenceLevel,
      'T2_independently_buildable_verifier',
    )
  ) {
    a4Blockers.push('TRUST_INDEPENDENCE_BELOW_T2');
  }
  if (!reviewAtLeast(input.independentCryptoReview, 'implementation')) {
    a4Blockers.push('INDEPENDENT_IMPLEMENTATION_REVIEW_NOT_COMPLETED');
  }
  if (!input.statusFreshness.supersessionFresh) {
    a4Blockers.push('SUPERSESSION_STATUS_NOT_FRESH');
  }
  if (!input.statusFreshness.keyStatusFresh) {
    a4Blockers.push('KEY_STATUS_NOT_FRESH');
  }
  if (!input.statusFreshness.anchorStatusFresh) {
    a4Blockers.push('ANCHOR_STATUS_NOT_FRESH');
  }

  const crossOrgBlockers = [...a3Blockers];
  if (
    !trustIndependenceAtLeast(
      input.trustIndependenceLevel,
      'T2_independently_buildable_verifier',
    )
  ) {
    crossOrgBlockers.push('TRUST_INDEPENDENCE_BELOW_T2');
  }

  return Object.freeze([
    gate('A3_external', a3Blockers),
    gate('A4_external', a4Blockers),
    gate('cross_org_untrusted', crossOrgBlockers),
  ]);
};

export const checkpointLifecycleFor = (
  level: NonEquivocationLevel,
): CheckpointLifecycleState => {
  if (
    nonEquivocationAtLeast(
      level,
      'N2_consistency_validated_and_anchored',
    )
  ) {
    return 'usable';
  }
  if (level === 'N1_externally_published') return 'externally_anchored';
  return 'pending_non_equivocation';
};

const allowedLifecycleTransitions: Readonly<
  Record<CheckpointLifecycleState, readonly CheckpointLifecycleState[]>
> = Object.freeze({
  constructed: Object.freeze<CheckpointLifecycleState[]>(['locally_verified']),
  locally_verified: Object.freeze<CheckpointLifecycleState[]>([
    'pending_non_equivocation',
  ]),
  pending_non_equivocation: Object.freeze<CheckpointLifecycleState[]>([
    'externally_anchored',
  ]),
  externally_anchored: Object.freeze<CheckpointLifecycleState[]>(['usable']),
  usable: Object.freeze<CheckpointLifecycleState[]>([
    'superseded',
    'disputed',
    'key_compromised',
  ]),
  superseded: Object.freeze<CheckpointLifecycleState[]>([]),
  disputed: Object.freeze<CheckpointLifecycleState[]>(['superseded']),
  key_compromised: Object.freeze<CheckpointLifecycleState[]>(['superseded']),
});

export const assertCheckpointLifecycleTransition = (input: {
  readonly from: CheckpointLifecycleState;
  readonly to: CheckpointLifecycleState;
  readonly nonEquivocationLevel: NonEquivocationLevel;
}): void => {
  if (!allowedLifecycleTransitions[input.from].includes(input.to)) {
    fail(`CHECKPOINT_LIFECYCLE_TRANSITION_INVALID: ${input.from} -> ${input.to}`);
  }
  if (
    input.to === 'externally_anchored' &&
    !nonEquivocationAtLeast(
      input.nonEquivocationLevel,
      'N1_externally_published',
    )
  ) {
    fail('CHECKPOINT_EXTERNAL_ANCHOR_EVIDENCE_MISSING');
  }
  if (
    input.to === 'usable' &&
    !nonEquivocationAtLeast(
      input.nonEquivocationLevel,
      'N2_consistency_validated_and_anchored',
    )
  ) {
    fail('CHECKPOINT_USABLE_RECEIPT_POLICY_UNSATISFIED');
  }
};

export interface VerifierDecisionIdentity {
  readonly verifierId: string;
  readonly implementationId: string;
  readonly decisionTranscriptDigest: Sha256Digest;
}

export interface VerifierDisagreementDisposition {
  readonly status: 'aligned' | 'quarantined';
  readonly manual_override: 'prohibited';
  readonly majority_vote: 'prohibited';
  readonly prefer_official: 'prohibited';
  readonly clarification_required: boolean;
  readonly divergent_transcript_digests: readonly Sha256Digest[];
  readonly issue_digest: Sha256Digest;
}

export const classifyVerifierDisagreement = (
  rawDecisions: readonly VerifierDecisionIdentity[],
): VerifierDisagreementDisposition => {
  if (rawDecisions.length < 2) {
    fail('VERIFIER_DISAGREEMENT_REQUIRES_AT_LEAST_TWO_REPORTS');
  }
  const decisions = rawDecisions
    .map((decision) => ({
      verifierId: OpaqueIdSchema.parse(decision.verifierId),
      implementationId: OpaqueIdSchema.parse(decision.implementationId),
      decisionTranscriptDigest: DigestSchema.parse(
        decision.decisionTranscriptDigest,
      ) as Sha256Digest,
    }))
    .sort((left, right) =>
      compareCanonicalStrings(left.verifierId, right.verifierId),
    );
  const identities = new Set(decisions.map((entry) => entry.verifierId));
  if (identities.size !== decisions.length) {
    fail('VERIFIER_ID_DUPLICATE');
  }
  const transcripts = [
    ...new Set(decisions.map((entry) => entry.decisionTranscriptDigest)),
  ].sort(compareCanonicalStrings);
  const status = transcripts.length === 1 ? 'aligned' : 'quarantined';
  const issueDigest = canonicalObjectDigest(
    'continuum.colophon.verifier-disagreement.v1',
    decisions as unknown as JsonValue,
  );
  return cloneAndFreezeJson({
    status,
    manual_override: 'prohibited',
    majority_vote: 'prohibited',
    prefer_official: 'prohibited',
    clarification_required: status === 'quarantined',
    divergent_transcript_digests: transcripts,
    issue_digest: issueDigest,
  }) as VerifierDisagreementDisposition;
};
