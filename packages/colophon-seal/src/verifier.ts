import { cloneAndFreezeJson, type JsonValue } from '@continuum/memory-kernel';

import {
  ASSURANCE_LEVELS,
  REQUIRED_NON_CLAIMS,
  VERIFIER_PROTOCOL,
  VERIFIER_VERSION,
} from './constants.js';
import {
  LOCAL_ASSURANCE_PROGRAM,
  deriveDefectAssurance,
  deriveTrustIndependence,
  evaluateProductionGates,
  nonEquivocationAtLeast,
  type StatusFreshnessEvidence,
} from './assurance.js';
import { assertSealBundleIntegrity, bundleManifestDigest } from './bundle.js';
import { verifyInclusionProof } from './merkle.js';
import {
  canonicalObjectDigest,
  compareCanonicalStrings,
} from './encoding.js';
import { assessNonEquivocation } from './non-equivocation.js';
import {
  assertPolicyMatchesClaim,
  isSignerRoleEligibleForClaimType,
  requiredSignerPrincipalCount,
  requiredSignerPairs,
  signerPair,
} from './policy.js';
import {
  CanonicalTimestampSchema,
  NonEquivocationVerificationInputSchema,
  VerifierReportSchema,
  type AssuranceLevel,
  type ClaimType,
  type NonEquivocationAssessment,
  type SealBundle,
  type SignatureEvidence,
  type TrustStore,
  type VerifierReportRecord,
} from './schemas.js';
import {
  assertTrustStoreIntegrity,
  trustStoreDigest,
  verifySignatureEvidence,
} from './signatures.js';

export type CheckResult =
  | 'PASS'
  | 'FAIL'
  | 'PARTIAL'
  | 'STALE'
  | 'NOT_PROVEN';

export interface VerifierCheck {
  readonly property: string;
  readonly result: CheckResult;
  readonly detail: string;
  readonly rule_id: string | null;
  readonly error_code: string | null;
}

export type VerifierReport = VerifierReportRecord;

export interface VerificationContext {
  readonly expectedAudience: string;
  readonly expectedPurpose: string;
  readonly expectedNonce: string;
  readonly verifiedAt: string;
  /**
   * Separately supplied, pure-data witness/anchor policy and receipts. The
   * Bundle cannot install its own policy. Omission honestly yields N0/N1.
   */
  readonly nonEquivocationInput?: unknown;
}

export const verificationContextDigest = (
  context: VerificationContext,
): `sha256:${string}` =>
  canonicalObjectDigest('continuum.colophon-seal.verification-context.v1', {
    expected_audience: context.expectedAudience,
    expected_purpose: context.expectedPurpose,
    expected_nonce: context.expectedNonce,
    verified_at: CanonicalTimestampSchema.parse(context.verifiedAt),
    non_equivocation_input: NonEquivocationVerificationInputSchema.parse(
      context.nonEquivocationInput ?? {
        expected_policy_digest: null,
        policy: null,
        receipts: [],
      },
    ) as unknown as JsonValue,
  });

const requiredNonClaims = Object.freeze(
  [...REQUIRED_NON_CLAIMS].sort(compareCanonicalStrings),
);

const assuranceRank = (level: AssuranceLevel): number =>
  ASSURANCE_LEVELS.indexOf(level);

const report = (input: {
  readonly bundle: SealBundle | null;
  readonly verifiedAt: string;
  readonly overall: CheckResult;
  readonly achieved: AssuranceLevel | null;
  readonly checks: readonly VerifierCheck[];
  readonly securityProperties: readonly VerifierCheck[];
  readonly credentialControlVerified: boolean;
  readonly warnings: readonly string[];
  readonly trustStore?: TrustStore;
  readonly verificationContextDigest?: `sha256:${string}`;
  readonly nonEquivocation?: NonEquivocationAssessment;
  readonly statusFreshness?: StatusFreshnessEvidence;
}): VerifierReport =>
  (() => {
    const defectAssurance = deriveDefectAssurance(LOCAL_ASSURANCE_PROGRAM);
    const trustIndependence = deriveTrustIndependence(
      LOCAL_ASSURANCE_PROGRAM,
    );
    const nonEquivocation =
      input.nonEquivocation ??
      ({
        level: 'N0_operator_only',
        checkpoint_lifecycle: 'pending_non_equivocation',
        policy_id: null,
        policy_digest: null,
        qualifying_receipt_ids: [],
        qualifying_monitor_ids: [],
        distinct_witness_trust_boundaries: [],
        consistency_validated: false,
        external_anchor_observed: false,
        anchor_status_fresh: false,
        detail: 'No verified external checkpoint publication evidence is available.',
      } satisfies NonEquivocationAssessment);
    const productionGates = evaluateProductionGates({
      evidenceLevel: input.achieved,
      nonEquivocationLevel: nonEquivocation.level,
      defectAssuranceLevel: defectAssurance.level,
      trustIndependenceLevel: trustIndependence.level,
      independentCryptoReview:
        LOCAL_ASSURANCE_PROGRAM.independent_crypto_review,
      statusFreshness:
        input.statusFreshness ?? {
          supersessionFresh: false,
          keyStatusFresh: false,
          anchorStatusFresh: false,
        },
    });
    const reportPayload = {
      protocol: VERIFIER_PROTOCOL,
      verifier_version: VERIFIER_VERSION,
      profile_status: 'experimental_not_for_production',
      independent_crypto_review:
        LOCAL_ASSURANCE_PROGRAM.independent_crypto_review,
      production_security_approval: false,
      production_status: 'experimental',
      bundle_id: input.bundle?.payload.bundle_id ?? null,
      selected_claim_digest:
        input.bundle?.payload.selected_claim_digest ?? null,
      trust_store_id: input.trustStore?.store_id ?? null,
      trust_store_digest:
        input.trustStore === undefined
          ? null
          : trustStoreDigest(input.trustStore),
      verification_context_digest:
        input.verificationContextDigest ?? null,
      verified_at: input.verifiedAt,
      overall_result: input.overall,
      required_assurance:
        input.bundle?.payload.audience_binding.required_assurance ?? null,
      achieved_assurance: input.achieved,
      evidence_level: input.achieved,
      non_equivocation: nonEquivocation,
      defect_assurance: defectAssurance,
      trust_independence: trustIndependence,
      production_gates: productionGates,
      disagreement_status: 'none',
      statement:
        input.overall === 'PASS'
          ? 'Selected cryptographic checks passed within the experimental profile.'
          : 'Selected cryptographic checks did not all pass within the experimental profile.',
      checks: input.checks,
      security_properties: input.securityProperties,
      identity_qualifiers: {
        credential_control_verified: input.credentialControlVerified,
        account_identity_verified: 'unknown',
        legal_identity_verified: 'unknown',
        credential_registration_anchored: 'not_proven',
      },
      non_claims: input.bundle?.payload.non_claims ?? requiredNonClaims,
      warnings: input.warnings,
    };
    return cloneAndFreezeJson(
      VerifierReportSchema.parse({
        ...reportPayload,
        decision_transcript_digest: canonicalObjectDigest(
          'continuum.colophon.verifier-decision-transcript.v1',
          reportPayload,
        ),
      }),
    ) as VerifierReport;
  })();

export const assertVerifierReportIntegrity = (raw: unknown): VerifierReport => {
  const parsed = VerifierReportSchema.parse(raw);
  const { decision_transcript_digest: actualDigest, ...payload } = parsed;
  const expectedDigest = canonicalObjectDigest(
    'continuum.colophon.verifier-decision-transcript.v1',
    payload,
  );
  if (actualDigest !== expectedDigest) {
    throw new Error('VERIFIER_DECISION_TRANSCRIPT_DIGEST_MISMATCH');
  }
  return cloneAndFreezeJson(parsed) as VerifierReport;
};

const boundedDetail = (raw: string): string => {
  const detail = raw.toWellFormed();
  if (detail.length <= 2_048) return detail;
  return `${detail.slice(0, 2_030).toWellFormed()}… [truncated]`;
};

const check = (
  property: string,
  result: CheckResult,
  detail: string,
  ruleId: string | null = null,
  errorCode: string | null = null,
): VerifierCheck => ({
  property,
  result,
  detail: boundedDetail(detail),
  rule_id: ruleId,
  error_code: errorCode,
});

const signatureTimesAreOrdered = (
  signature: SignatureEvidence,
  earliest: string,
  latest: string,
): boolean => signature.signed_at >= earliest && signature.signed_at <= latest;

/**
 * `signed_at` is signer-controlled in this experimental profile. Until a
 * trusted timestamp profile binds each attestation, a credential already
 * compromised or revoked at verification time cannot safely authenticate a
 * supposedly older signature.
 */
const verifySignatureAt = (
  signature: SignatureEvidence,
  trustStore: TrustStore,
  verifiedAt: string,
): ReturnType<typeof verifySignatureEvidence> => {
  const verification = verifySignatureEvidence(signature, trustStore);
  if (!verification.valid || verification.key === null) return verification;
  if (
    verification.key.compromised_at !== null &&
    verification.key.compromised_at <= verifiedAt
  ) {
    return {
      ...verification,
      valid: false,
      reason:
        'trusted key is compromised at verification time and no trusted attestation timestamp is present',
    };
  }
  if (
    verification.key.revoked_at !== null &&
    verification.key.revoked_at <= verifiedAt
  ) {
    return {
      ...verification,
      valid: false,
      reason:
        'trusted key is revoked at verification time and no trusted attestation timestamp is present',
    };
  }
  return verification;
};

export const verifySealBundle = (
  rawBundle: unknown,
  rawTrustStore: unknown,
  context: VerificationContext,
): VerifierReport => {
  const checks: VerifierCheck[] = [];
  const warnings: string[] = [
    'This verifier profile is experimental, JSON-based, and not independently reviewed.',
    'A PASS result does not prove legal authorship, originality, ownership, or complete history.',
  ];
  let verifiedAt: string;
  try {
    verifiedAt = CanonicalTimestampSchema.parse(context.verifiedAt);
  } catch (error) {
    const invalidTimeSentinel = '1970-01-01T00:00:00.000Z';
    warnings.push(
      'The supplied verification time was invalid; the report timestamp is a non-authoritative error sentinel.',
    );
    checks.push(
      check(
        'verification_context',
        'FAIL',
        `verified_at rejected: ${error instanceof Error ? error.message : String(error)}`,
        'CSE-AUDIENCE-001',
        'VERIFICATION_TIME_INVALID',
      ),
    );
    return report({
      bundle: null,
      verifiedAt: invalidTimeSentinel,
      overall: 'FAIL',
      achieved: null,
      checks,
      securityProperties: [],
      credentialControlVerified: false,
      warnings,
    });
  }

  let exactVerificationContextDigest: `sha256:${string}` | null = null;
  try {
    exactVerificationContextDigest = verificationContextDigest(context);
  } catch {
    // The non-equivocation evaluator below emits the bounded schema failure.
    // A failed report deliberately carries no context binding.
  }

  let bundle: SealBundle;
  try {
    bundle = assertSealBundleIntegrity(rawBundle);
    checks.push(
      check(
        'container_and_manifest',
        'PASS',
        'Strict bundle schema, payload digest, object descriptors, lengths, and internal digests match.',
      ),
    );
  } catch (error) {
    checks.push(
      check(
        'container_and_manifest',
        'FAIL',
        error instanceof Error ? error.message : String(error),
        'CSE-BUNDLE-001',
        'BUNDLE_INTEGRITY_INVALID',
      ),
    );
    return report({
      bundle: null,
      verifiedAt,
      overall: 'FAIL',
      achieved: null,
      checks,
      securityProperties: [
        check('tamper_evidence', 'FAIL', 'Bundle integrity was not established.'),
        check('real_world_correspondence', 'NOT_PROVEN', 'Outside cryptographic scope.'),
        check('history_completeness', 'NOT_PROVEN', 'No complete-history oracle exists.'),
      ],
      credentialControlVerified: false,
      warnings,
    });
  }

  let trustStore: TrustStore;
  try {
    trustStore = assertTrustStoreIntegrity(rawTrustStore);
    if (trustStore.created_at > verifiedAt) {
      throw new Error('trust store was created after verification time');
    }
    checks.push(
      check(
        'external_trust_store',
        'PASS',
        'Separately supplied trust store and every Ed25519 SPKI/key identifier are internally consistent.',
      ),
    );
  } catch (error) {
    checks.push(
      check(
        'external_trust_store',
        'FAIL',
        error instanceof Error ? error.message : String(error),
        'CSE-TRUST-001',
        'TRUST_STORE_INVALID',
      ),
    );
    return report({
      bundle,
      verifiedAt,
      overall: 'FAIL',
      achieved: null,
      checks,
      securityProperties: [
        check('tamper_evidence', 'FAIL', 'No valid independent trust input was available.'),
        check('real_world_correspondence', 'NOT_PROVEN', 'Outside cryptographic scope.'),
        check('history_completeness', 'NOT_PROVEN', 'No complete-history oracle exists.'),
      ],
      credentialControlVerified: false,
      warnings,
    });
  }

  let hardFailure = false;
  const hard = (
    property: string,
    detail: string,
    ruleId: string | null = null,
    errorCode: string | null = null,
  ): void => {
    hardFailure = true;
    checks.push(check(property, 'FAIL', detail, ruleId, errorCode));
  };

  const compilerVerification = verifySignatureAt(
    bundle.compiler_signature,
    trustStore,
    verifiedAt,
  );
  const compilerTimeValid = signatureTimesAreOrdered(
    bundle.compiler_signature,
    bundle.payload.generated_at,
    verifiedAt,
  );
  if (!compilerVerification.valid || !compilerTimeValid) {
    hard(
      'compiler_signature',
      compilerVerification.valid
        ? 'compiler signature time is outside generated_at..expires_at'
        : compilerVerification.reason,
      'CSE-SIGNATURE-001',
      'COMPILER_SIGNATURE_INVALID',
    );
  } else {
    checks.push(
      check(
        'compiler_signature',
        'PASS',
        `Trusted controller signature binds manifest ${bundleManifestDigest(bundle.manifest)}.`,
      ),
    );
  }

  const binding = bundle.payload.audience_binding;
  const audienceValid =
    binding.audience === context.expectedAudience &&
    binding.purpose === context.expectedPurpose &&
    binding.challenge_nonce === context.expectedNonce &&
    binding.issued_at <= bundle.payload.generated_at &&
    bundle.payload.generated_at <= binding.expires_at &&
    bundle.payload.generated_at <= verifiedAt &&
    binding.status_as_of <= bundle.payload.generated_at &&
    verifiedAt >= binding.issued_at &&
    verifiedAt <= binding.expires_at;
  if (!audienceValid) {
    hard(
      'audience_purpose_and_expiry',
      'Expected audience, purpose, nonce, issue time, status time, or expiry does not match.',
      'CSE-AUDIENCE-001',
      'AUDIENCE_BINDING_MISMATCH',
    );
  } else {
    checks.push(
      check(
        'audience_purpose_and_expiry',
        'PASS',
        'Audience, purpose, challenge nonce, generation time, status time, and expiry are bound by the compiler signature.',
      ),
    );
  }

  const selected = bundle.payload.claims.find(
    (record) => record.claim_digest === bundle.payload.selected_claim_digest,
  )!;
  const selectedClaimNotYetValid =
    selected.claim.valid_from_bucket !== null &&
    verifiedAt < selected.claim.valid_from_bucket;
  const selectedClaimExpired =
    selected.claim.valid_until_bucket !== null &&
    verifiedAt > selected.claim.valid_until_bucket;
  checks.push(
    check(
      'selected_claim_validity',
      selectedClaimExpired
        ? 'STALE'
        : selectedClaimNotYetValid
          ? 'PARTIAL'
          : 'PASS',
      selectedClaimExpired
        ? `Selected claim validity ended at ${selected.claim.valid_until_bucket}.`
        : selectedClaimNotYetValid
          ? `Selected claim validity begins at ${selected.claim.valid_from_bucket}.`
          : 'Selected claim is within its declared validity interval.',
    ),
  );
  let policyValid = true;
  let requiredPairs: readonly string[] = [];
  try {
    assertPolicyMatchesClaim(selected.claim, bundle.payload.signer_policy);
    requiredPairs = requiredSignerPairs(bundle.payload.signer_policy);
    checks.push(
      check(
        'signer_authority_matrix',
        'PASS',
        'Policy version, claim type, roles, and affected principals match exactly.',
      ),
    );
  } catch (error) {
    policyValid = false;
    const message = error instanceof Error ? error.message : String(error);
    hard(
      'signer_authority_matrix',
      message,
      'CSE-POLICY-001',
      message.startsWith('SIGNER_ROLE_NOT_AUTHORIZED_FOR_CLAIM_TYPE:')
        ? 'SIGNER_ROLE_NOT_AUTHORIZED_FOR_CLAIM_TYPE'
        : 'SIGNER_POLICY_MISMATCH',
    );
  }

  const claimsByDigest = new Map(
    bundle.payload.claims.map((record) => [record.claim_digest, record] as const),
  );
  const negativeClaimTypes: ReadonlySet<ClaimType> = new Set([
    'claim_corrected',
    'dispute_opened',
    'attestation_withdrawn',
    'key_compromised',
  ] as const);
  const disclosedNegativeClaims = bundle.payload.claims.filter(
    (record) =>
      record.claim.prior_claim_digest === selected.claim_digest &&
      negativeClaimTypes.has(record.claim.claim_type),
  );
  const disclosedNegativeDigests = new Set(
    disclosedNegativeClaims.map((record) => record.claim_digest),
  );
  const supportingObservationDigests = new Set(
    selected.claim.claim_type === 'controller_observation'
      ? [selected.claim_digest]
      : selected.claim.evidence_refs.filter(
          (digest) =>
            claimsByDigest.get(digest)?.claim.claim_type ===
            'controller_observation',
        ),
  );
  const validSelectedPairs = new Set<string>();
  const validObservationDigests = new Set<string>();
  const seenSubjectPairs = new Set<string>();
  const directSignatureFailures: string[] = [];
  for (const signature of bundle.payload.signatures) {
    const subject = claimsByDigest.get(signature.subject_digest);
    if (subject === undefined) {
      directSignatureFailures.push(
        `${signature.evidence_id}: signature subject is not disclosed`,
      );
      continue;
    }
    const verification = verifySignatureAt(signature, trustStore, verifiedAt);
    if (!verification.valid) {
      directSignatureFailures.push(
        `${signature.evidence_id}: ${verification.reason}`,
      );
      continue;
    }
    if (
      !signatureTimesAreOrdered(
        signature,
        subject.claim.created_at_bucket,
        bundle.payload.generated_at,
      )
    ) {
      directSignatureFailures.push(
        `${signature.evidence_id}: signature time is outside claim creation..verification`,
      );
      continue;
    }
    const pair = signerPair(signature.signer_role, signature.signer_principal_id);
    const subjectPair = `${signature.subject_digest}\0${pair}`;
    if (seenSubjectPairs.has(subjectPair)) {
      directSignatureFailures.push(
        `${signature.evidence_id}: duplicate signer/role evidence for one claim`,
      );
      continue;
    }
    seenSubjectPairs.add(subjectPair);

    if (signature.subject_digest === selected.claim_digest) {
      const expectedType =
        signature.signer_role === 'controller'
          ? 'controller_attestation'
          : 'steward_attestation';
      if (
        !requiredPairs.includes(pair) ||
        signature.evidence_type !== expectedType
      ) {
        directSignatureFailures.push(
          `${signature.evidence_id}: signer pair or evidence type is not required by selected policy`,
        );
        continue;
      }
      validSelectedPairs.add(pair);
      if (
        subject.claim.claim_type === 'controller_observation' &&
        signature.signer_role === 'controller'
      ) {
        validObservationDigests.add(subject.claim_digest);
      }
      continue;
    }

    if (
      supportingObservationDigests.has(signature.subject_digest) &&
      subject.claim.claim_type === 'controller_observation' &&
      signature.evidence_type === 'controller_attestation' &&
      signature.signer_role === 'controller' &&
      subject.claim.required_signer_roles.includes('controller') &&
      subject.claim.affected_principals.includes(signature.signer_principal_id)
    ) {
      validObservationDigests.add(subject.claim_digest);
      continue;
    }
    if (disclosedNegativeDigests.has(signature.subject_digest)) {
      const expectedType =
        signature.signer_role === 'controller'
          ? 'controller_attestation'
          : 'steward_attestation';
      if (
        signature.evidence_type !== expectedType ||
        !subject.claim.required_signer_roles.includes(signature.signer_role) ||
        !subject.claim.affected_principals.includes(
          signature.signer_principal_id,
        ) ||
        !isSignerRoleEligibleForClaimType(
          subject.claim.claim_type,
          signature.signer_role,
        )
      ) {
        directSignatureFailures.push(
          `${signature.evidence_id}: disclosed negative-status signature is not authorized by its claim`,
        );
      }
      // Valid disclosed negative evidence is not a selected-claim signature
      // and never raises assurance. Its presence is evaluated below as a
      // current-status downgrade instead of being misreported as tampering.
      continue;
    }
    directSignatureFailures.push(
      `${signature.evidence_id}: unrelated or unauthorized claim signature`,
    );
  }

  if (directSignatureFailures.length > 0) {
    hard(
      'included_signature_evidence',
      directSignatureFailures.join('; '),
      'CSE-SIGNATURE-001',
      'CLAIM_SIGNATURE_EVIDENCE_INVALID',
    );
  } else {
    checks.push(
      check(
        'included_signature_evidence',
        'PASS',
        `${String(bundle.payload.signatures.length)} included claim signatures are cryptographically valid and authorized.`,
      ),
    );
  }

  const a0 =
    supportingObservationDigests.size > 0 &&
    [...supportingObservationDigests].some((digest) =>
      validObservationDigests.has(digest),
    );
  checks.push(
    check(
      'controller_observation',
      a0 ? 'PASS' : 'NOT_PROVEN',
      a0
        ? 'A disclosed, selected-or-referenced Controller Observation has a valid controller attestation.'
        : 'No selected-or-referenced Controller Observation with valid controller attestation was established.',
    ),
  );

  const a1 = policyValid && validSelectedPairs.size > 0;
  const distinctRequiredPrincipals = policyValid
    ? requiredSignerPrincipalCount(bundle.payload.signer_policy)
    : 0;
  const a2 =
    policyValid &&
    distinctRequiredPrincipals >= 2 &&
    requiredPairs.length > 0 &&
    requiredPairs.every((pair) => validSelectedPairs.has(pair)) &&
    validSelectedPairs.size === requiredPairs.length;
  checks.push(
    check(
      'required_counterparty_signatures',
      a2 ? 'PASS' : a1 ? 'PARTIAL' : 'NOT_PROVEN',
      a2
        ? `Every exact role/principal pair required by policy signed the selected claim digest across ${String(distinctRequiredPrincipals)} distinct principals.`
        : a1
          ? distinctRequiredPrincipals < 2
            ? 'Required signatures do not establish mutual attestation because fewer than two distinct principals are required.'
            : 'At least one, but not every, required role/principal pair signed the selected claim digest.'
          : 'No required signer pair was established for the selected claim.',
    ),
  );

  const checkpoint = bundle.payload.checkpoint.checkpoint;
  const inclusionValid =
    checkpoint.work_subject_commitment ===
      selected.claim.work_subject_commitment &&
    bundle.payload.inclusion_proof.leaf_digest === selected.claim_digest &&
    bundle.payload.inclusion_proof.tree_size === checkpoint.tree_size &&
    verifyInclusionProof(
      bundle.payload.inclusion_proof,
      checkpoint.merkle_root,
    );
  if (!inclusionValid) {
    hard(
      'work_tree_inclusion',
      'Selected claim, work subject, tree size, or RFC9162-style inclusion path does not match checkpoint.',
      'CSE-MERKLE-001',
      'INCLUSION_PROOF_INVALID',
    );
  } else {
    checks.push(
      check(
        'work_tree_inclusion',
        'PASS',
        'Selected claim is included in the signed work checkpoint root.',
      ),
    );
  }
  /**
   * RFC 9162 inclusion binds a leaf to a root under a DECLARED size, but a
   * bare sibling hash does not reveal how many leaves its subtree contains.
   * Therefore the exact count is checkpoint-attested, not independently
   * derivable from this proof. Do not collapse leaf inclusion and count
   * assurance into one PASS claim.
   */
  checks.push(
    check(
      'tree_size_binding',
      'NOT_PROVEN',
      'The checkpoint and inclusion proof agree on the declared tree_size, but this RFC9162-style proof does not independently prove the exact leaf count. A versioned size-binding profile or complete-tree evidence is required.',
      'CSE-MERKLE-002',
      null,
    ),
  );
  warnings.push(
    'Exact work-tree size is operator-attested and may be countersigned, but is not independently proven by the current RFC9162-style inclusion path.',
  );

  const checkpointVerification = verifySignatureAt(
    bundle.payload.checkpoint_signature,
    trustStore,
    verifiedAt,
  );
  const checkpointTimeValid =
    checkpoint.created_at_bucket <=
      bundle.payload.checkpoint_signature.signed_at &&
    bundle.payload.checkpoint_signature.signed_at <= bundle.payload.generated_at &&
    checkpoint.created_at_bucket <= bundle.payload.generated_at &&
    checkpoint.policy_version === selected.claim.policy_version;
  if (!checkpointVerification.valid || !checkpointTimeValid) {
    hard(
      'checkpoint_signature',
      checkpointVerification.valid
        ? 'checkpoint time or policy version is inconsistent'
        : checkpointVerification.reason,
      'CSE-CHECKPOINT-001',
      'CHECKPOINT_SIGNATURE_INVALID',
    );
  } else {
    checks.push(
      check(
        'checkpoint_signature',
        'PASS',
        'Trusted controller key signed the exact checkpoint digest.',
      ),
    );
  }

  const hasKnownPredecessor = bundle.payload.previous_checkpoint !== null;
  checks.push(
    check(
      'append_only_from_known_checkpoint',
      hasKnownPredecessor ? 'PASS' : 'NOT_PROVEN',
      hasKnownPredecessor
        ? 'Signed successor binds the previous checkpoint digest and a valid consistency proof.'
        : 'This is a genesis checkpoint; no earlier known checkpoint is present.',
    ),
  );

  let receiptsValid = true;
  let independentExternalReceiptCount = 0;
  const receiptFailures: string[] = [];
  for (const receipt of bundle.payload.transparency_receipts) {
    const verification = verifySignatureAt(
      receipt.signature,
      trustStore,
      verifiedAt,
    );
    const valid =
      verification.valid &&
      receipt.payload.checkpoint_digest ===
        bundle.payload.checkpoint.checkpoint_digest &&
      receipt.payload.service_id === receipt.signature.signer_principal_id &&
      receipt.payload.policy_version === selected.claim.policy_version &&
      receipt.payload.registration_time >= checkpoint.created_at_bucket &&
      receipt.signature.signed_at >= receipt.payload.registration_time &&
      receipt.signature.signed_at <= bundle.payload.generated_at &&
      receipt.signature.signer_principal_id !==
        bundle.compiler_signature.signer_principal_id &&
      receipt.signature.key_id !== bundle.compiler_signature.key_id;
    if (!valid) {
      receiptsValid = false;
      receiptFailures.push(
        `${receipt.payload.receipt_id}: ${verification.valid ? 'receipt binding, time, policy, or independence failed' : verification.reason}`,
      );
    } else if (
      verification.key !== null &&
      checkpointVerification.key !== null &&
      verification.key.trust_boundary_id !== undefined &&
      checkpointVerification.key.trust_boundary_id !== undefined &&
      verification.key.trust_boundary_id !== 'unknown-trust-boundary' &&
      checkpointVerification.key.trust_boundary_id !==
        'unknown-trust-boundary' &&
      verification.key.trust_boundary_id !==
        checkpointVerification.key.trust_boundary_id
    ) {
      independentExternalReceiptCount += 1;
    }
  }
  if (!receiptsValid) {
    hard(
      'external_transparency_receipt',
      receiptFailures.join('; '),
      'CSE-ANCHOR-001',
      'TRANSPARENCY_RECEIPT_INVALID',
    );
  } else if (bundle.payload.transparency_receipts.length === 0) {
    checks.push(
      check(
        'external_transparency_receipt',
        'NOT_PROVEN',
        'No external transparency receipt is included.',
      ),
    );
  } else if (independentExternalReceiptCount === 0) {
    checks.push(
      check(
        'external_transparency_receipt',
        'NOT_PROVEN',
        'No valid receipt is controlled by a known Trust Store boundary distinct from the checkpoint signer.',
      ),
    );
  } else {
    checks.push(
      check(
        'external_transparency_receipt',
        'PASS',
        `${String(independentExternalReceiptCount)} independently controlled service receipt(s) bind the checkpoint.`,
      ),
    );
  }
  const a3 =
    a0 &&
    a2 &&
    inclusionValid &&
    checkpointVerification.valid &&
    checkpointTimeValid &&
    receiptsValid &&
    independentExternalReceiptCount > 0;

  const nonEquivocationEvaluation = assessNonEquivocation({
    bundle,
    trustStore,
    verifiedAt,
    legacyTransparencyReceiptCount: receiptsValid
      ? independentExternalReceiptCount
      : 0,
    ...(context.nonEquivocationInput === undefined
      ? {}
      : { verificationInput: context.nonEquivocationInput }),
  });
  if (nonEquivocationEvaluation.failures.length > 0) {
    const firstFailure = nonEquivocationEvaluation.failures[0]!;
    hard(
      'non_equivocation_runtime_invariant',
      `${String(nonEquivocationEvaluation.failures.length)} non-equivocation failure(s): ${nonEquivocationEvaluation.failures.map((failure) => `${failure.code}: ${failure.detail}`).join('; ')}`,
      'CSE-NEQ-001',
      firstFailure.code,
    );
  }
  checks.push(
    check(
      'non_equivocation_runtime_invariant',
      nonEquivocationAtLeast(
        nonEquivocationEvaluation.assessment.level,
        'N2_consistency_validated_and_anchored',
      )
        ? 'PASS'
        : nonEquivocationEvaluation.assessment.level ===
            'N1_externally_published'
          ? 'PARTIAL'
          : 'NOT_PROVEN',
      nonEquivocationEvaluation.assessment.detail,
      'CSE-NEQ-002',
      nonEquivocationAtLeast(
        nonEquivocationEvaluation.assessment.level,
        'N2_consistency_validated_and_anchored',
      )
        ? null
        : 'NON_EQUIVOCATION_THRESHOLD_UNSATISFIED',
    ),
  );

  let statusesValid = true;
  const statusFailures: string[] = [];
  for (const snapshot of bundle.payload.status_snapshots) {
    const verification = verifySignatureAt(
      snapshot.signature,
      trustStore,
      verifiedAt,
    );
    const valid =
      verification.valid &&
      snapshot.payload.claim_digest === selected.claim_digest &&
      snapshot.payload.authority_id === snapshot.signature.signer_principal_id &&
      snapshot.payload.policy_version === selected.claim.policy_version &&
      snapshot.signature.signed_at >= snapshot.payload.status_as_of &&
      snapshot.signature.signed_at <= snapshot.payload.valid_until &&
      snapshot.signature.signed_at <= bundle.payload.generated_at;
    if (!valid) {
      statusesValid = false;
      statusFailures.push(
        `${snapshot.payload.snapshot_id}: ${verification.valid ? 'status binding, time, authority, or policy failed' : verification.reason}`,
      );
    }
  }
  if (!statusesValid) {
    hard(
      'current_supersession_status',
      statusFailures.join('; '),
      'CSE-STATUS-001',
      'STATUS_EVIDENCE_INVALID',
    );
  }
  const latestStatus = [...bundle.payload.status_snapshots].sort((left, right) =>
    compareCanonicalStrings(
      right.payload.status_as_of,
      left.payload.status_as_of,
    ),
  )[0];
  const duplicateLatestStatus =
    latestStatus !== undefined &&
    bundle.payload.status_snapshots.filter(
      (snapshot) =>
        snapshot.payload.status_as_of === latestStatus.payload.status_as_of,
    ).length > 1;
  if (duplicateLatestStatus) {
    statusesValid = false;
    hard(
      'current_supersession_status',
      'Multiple status snapshots occupy the same latest status time.',
      'CSE-STATUS-001',
      'STATUS_LATEST_SLOT_AMBIGUOUS',
    );
  }
  if (latestStatus !== undefined) {
    const expectedStatusHeadDigest = canonicalObjectDigest(
      'continuum.colophon.status-head.v1',
      {
        claim_digest: selected.claim_digest,
        status: latestStatus.payload.status,
      },
    );
    if (checkpoint.status_head_digest !== expectedStatusHeadDigest) {
      statusesValid = false;
      hard(
        'checkpoint_status_head',
        'The signed checkpoint status head does not commit to the latest disclosed status snapshot.',
        'CSE-STATUS-001',
        'STATUS_HEAD_MISMATCH',
      );
    } else {
      checks.push(
        check(
          'checkpoint_status_head',
          'PASS',
          'The signed checkpoint status head commits to the latest disclosed status snapshot.',
        ),
      );
    }
  } else {
    checks.push(
      check(
        'checkpoint_status_head',
        'NOT_PROVEN',
        'No disclosed status snapshot is available to verify the signed checkpoint status head.',
      ),
    );
  }
  const statusBound =
    latestStatus !== undefined &&
    latestStatus.payload.status_as_of === binding.status_as_of;
  const statusFresh =
    statusesValid &&
    statusBound &&
    latestStatus !== undefined &&
    latestStatus.payload.status_as_of <= verifiedAt &&
    verifiedAt <= latestStatus.payload.valid_until;
  const selectedSupersededInBundle = disclosedNegativeClaims.some(
    (record) => record.claim.claim_type === 'claim_corrected',
  );
  const statusActive =
    statusFresh &&
    latestStatus?.payload.status === 'active' &&
    disclosedNegativeClaims.length === 0;
  const actualFreshness =
    latestStatus === undefined
      ? 'not_checked'
      : statusFresh
        ? 'fresh'
        : 'stale';
  if (bundle.payload.leakage_report.status_freshness !== actualFreshness) {
    hard(
      'metadata_leakage_report',
      'Declared status_freshness does not match verified status evidence.',
      'CSE-LEAKAGE-001',
      'STATUS_FRESHNESS_UNDERSTATED',
    );
  } else {
    checks.push(
      check(
        'metadata_leakage_report',
        'PASS',
        `Compiler-normalized leakage report matches the disclosed bundle: ` +
          `time precision ${bundle.payload.leakage_report.time_precision}, ` +
          `tree size disclosed ${String(bundle.payload.leakage_report.work_tree_size_disclosed)}, ` +
          `log position disclosed ${String(bundle.payload.leakage_report.transparency_log_position_disclosed)}.`,
      ),
    );
  }
  if (statusesValid && !duplicateLatestStatus) {
    const disclosedNegativeDetail = disclosedNegativeClaims
      .map((record) => `${record.claim.claim_type}:${record.claim_digest}`)
      .join(', ');
    checks.push(
      check(
        'current_supersession_status',
        disclosedNegativeClaims.length > 0
          ? selectedSupersededInBundle
            ? 'STALE'
            : 'PARTIAL'
          : latestStatus === undefined
          ? 'NOT_PROVEN'
          : !statusFresh
            ? 'STALE'
            : statusActive
              ? 'PASS'
              : 'PARTIAL',
        disclosedNegativeClaims.length > 0
          ? `The bundle itself discloses negative status evidence that references the selected claim: ${disclosedNegativeDetail}. A signed active snapshot cannot override evidence disclosed in the same bundle.`
          : latestStatus === undefined
          ? 'No signed status snapshot is included.'
          : !statusFresh
            ? 'Latest signed status is missing the bound status time or is outside its freshness interval.'
            : statusActive
              ? `Status is active as of ${latestStatus.payload.status_as_of}.`
              : `Status is ${latestStatus.payload.status} as of ${latestStatus.payload.status_as_of}.`,
      ),
    );
  }
  const a4 = a3 && statusActive;

  const nonClaimsValid =
    bundle.payload.non_claims.join('\0') === requiredNonClaims.join('\0') &&
    bundle.payload.leakage_report.unproven_claims.join('\0') ===
      requiredNonClaims.join('\0');
  if (!nonClaimsValid) {
    hard(
      'non_claims_and_leakage',
      'Required non-claims are missing or hidden.',
      'CSE-NONCLAIM-001',
      'MANDATORY_NON_CLAIMS_MISSING',
    );
  } else {
    checks.push(
      check(
        'non_claims_and_leakage',
        'PASS',
        'All mandatory non-claims are visible and match the leakage report.',
      ),
    );
  }

  let achieved: AssuranceLevel | null = null;
  if (a0) achieved = 'A0_observed';
  if (a0 && a1) achieved = 'A1_unilateral_attested';
  if (a0 && a2) achieved = 'A2_mutually_attested';
  if (a3) achieved = 'A3_transparency_anchored';
  if (a4) achieved = 'A4_current_status_checked';

  const required = binding.required_assurance;
  const assuranceSatisfied =
    achieved !== null && assuranceRank(achieved) >= assuranceRank(required);
  let overall: CheckResult;
  if (hardFailure) {
    overall = 'FAIL';
  } else if (assuranceSatisfied) {
    overall = selectedClaimExpired
      ? 'STALE'
      : selectedClaimNotYetValid
        ? 'PARTIAL'
        : 'PASS';
  } else if (selectedSupersededInBundle) {
    overall = 'STALE';
  } else if (
    assuranceRank(required) >= assuranceRank('A4_current_status_checked') &&
    latestStatus !== undefined &&
    !statusFresh
  ) {
    overall = 'STALE';
  } else if (latestStatus !== undefined && statusFresh && !statusActive) {
    overall = 'PARTIAL';
  } else if (achieved === null) {
    overall = 'NOT_PROVEN';
  } else {
    overall = 'PARTIAL';
  }
  checks.push(
    check(
      'required_assurance',
      assuranceSatisfied && !selectedClaimExpired && !selectedClaimNotYetValid
        ? 'PASS'
        : overall,
      `Required ${required}; achieved ${achieved ?? 'none'}; declared claim validity is ${selectedClaimExpired ? 'expired' : selectedClaimNotYetValid ? 'not_yet_active' : 'active'}.`,
    ),
  );

  const localDefectAssurance = deriveDefectAssurance(
    LOCAL_ASSURANCE_PROGRAM,
  );
  const localTrustIndependence = deriveTrustIndependence(
    LOCAL_ASSURANCE_PROGRAM,
  );
  checks.push(
    check(
      'defect_assurance_program',
      'PASS',
      `${localDefectAssurance.level} is backed by this build's pinned local vector, Oracle, property, and structure-aware fuzz gate; it is not independent review.`,
      'CSE-DEFECT-001',
      null,
    ),
    check(
      'trust_independent_verification_profile',
      localTrustIndependence.level === 'T0_official_binary_only'
        ? 'NOT_PROVEN'
        : 'PASS',
      localTrustIndependence.detail,
      'CSE-TRUST-002',
      localTrustIndependence.level === 'T0_official_binary_only'
        ? 'TRUST_INDEPENDENCE_NOT_ESTABLISHED'
        : null,
    ),
    check(
      'independent_cryptographic_review',
      LOCAL_ASSURANCE_PROGRAM.independent_crypto_review === 'none'
        ? 'NOT_PROVEN'
        : 'PASS',
      LOCAL_ASSURANCE_PROGRAM.independent_crypto_review === 'none'
        ? 'No named independent design or implementation review receipt is installed.'
        : `Independent cryptographic review level is ${LOCAL_ASSURANCE_PROGRAM.independent_crypto_review}.`,
      'CSE-REVIEW-001',
      LOCAL_ASSURANCE_PROGRAM.independent_crypto_review === 'none'
        ? 'INDEPENDENT_CRYPTO_REVIEW_NOT_PERFORMED'
        : null,
    ),
    check(
      'key_status_freshness',
      'NOT_PROVEN',
      'The experimental Trust Store carries key state fields but no separately fresh, completeness-proven key-status receipt.',
      'CSE-STATUS-003',
      'KEY_STATUS_FRESHNESS_NOT_PROVEN',
    ),
  );

  const securityProperties: VerifierCheck[] = [
    check(
      'tamper_evidence',
      hardFailure ? 'FAIL' : 'PASS',
      hardFailure
        ? 'One or more signed or hashed bindings failed.'
        : 'Conditional on the installed trust store and experimental primitives.',
    ),
    check(
      'append_only_from_known_checkpoint',
      hasKnownPredecessor ? 'PASS' : 'NOT_PROVEN',
      hasKnownPredecessor
        ? 'Valid predecessor binding and consistency proof are present.'
        : 'No predecessor checkpoint was supplied for this genesis record.',
    ),
    check(
      'equivocation_detectability',
      nonEquivocationAtLeast(
        nonEquivocationEvaluation.assessment.level,
        'N2_consistency_validated_and_anchored',
      )
        ? 'PASS'
        : nonEquivocationEvaluation.assessment.level ===
            'N1_externally_published'
          ? 'PARTIAL'
          : 'NOT_PROVEN',
      nonEquivocationEvaluation.assessment.detail,
    ),
    check(
      'real_world_correspondence',
      'NOT_PROVEN',
      'Signatures prove credential actions, not real-world truth or legal identity.',
    ),
    check(
      'history_completeness',
      'NOT_PROVEN',
      'The bundle cannot prove absence of hidden events or alternate genesis subjects.',
    ),
    check(
      'historical_integrity',
      a3 ? 'PASS' : hardFailure ? 'FAIL' : 'PARTIAL',
      a3
        ? 'Claim, required attestations, checkpoint, inclusion, and receipt align.'
        : 'The complete A3 evidence chain was not established.',
    ),
    check(
      'current_status',
      latestStatus === undefined
        ? 'NOT_PROVEN'
        : !statusFresh
          ? 'STALE'
          : statusActive
            ? 'PASS'
            : 'PARTIAL',
      latestStatus === undefined
        ? 'No signed status was supplied.'
        : `Latest supplied status is ${latestStatus.payload.status}.`,
    ),
    check(
      'current_status_freshness',
      latestStatus === undefined
        ? 'NOT_PROVEN'
        : statusFresh
          ? 'PASS'
          : 'STALE',
      `Verifier evaluated status at ${verifiedAt}.`,
    ),
  ];

  return report({
    bundle,
    verifiedAt,
    overall,
    achieved,
    checks,
    securityProperties,
    credentialControlVerified: a2 && !hardFailure,
    warnings,
    trustStore,
    ...(exactVerificationContextDigest === null
      ? {}
      : { verificationContextDigest: exactVerificationContextDigest }),
    nonEquivocation: nonEquivocationEvaluation.assessment,
    statusFreshness: {
      supersessionFresh: statusFresh,
      keyStatusFresh: false,
      anchorStatusFresh:
        nonEquivocationEvaluation.assessment.anchor_status_fresh,
    },
  });
};
