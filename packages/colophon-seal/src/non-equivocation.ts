import type { KeyObject } from 'node:crypto';

import { cloneAndFreezeJson, type JsonValue } from '@continuum/memory-kernel';

import { checkpointLifecycleFor } from './assurance.js';
import { assertSealBundleIntegrity } from './bundle.js';
import { NON_EQUIVOCATION_RECEIPT_PROTOCOL } from './constants.js';
import { assertCheckpointSuccessor } from './evidence.js';
import {
  canonicalObjectDigest,
  compareCanonicalStrings,
  type Sha256Digest,
} from './encoding.js';
import {
  NonEquivocationPolicySchema,
  NonEquivocationReceiptPayloadSchema,
  NonEquivocationVerificationInputSchema,
  SignedNonEquivocationReceiptSchema,
  type NonEquivocationAssessment,
  type NonEquivocationPolicy,
  type NonEquivocationReceiptPayload,
  type NonEquivocationVerificationInput,
  type SealBundle,
  type SignedNonEquivocationReceipt,
  type SignatureEvidence,
  type TrustKey,
  type TrustStore,
} from './schemas.js';
import {
  assertTrustStoreIntegrity,
  signSignatureEvidence,
  verifySignatureEvidence,
} from './signatures.js';

const fail = (message: string): never => {
  throw new Error(message);
};

export interface NonEquivocationFailure {
  readonly code: string;
  readonly detail: string;
}

export interface NonEquivocationEvaluation {
  readonly assessment: NonEquivocationAssessment;
  readonly failures: readonly NonEquivocationFailure[];
}

export const nonEquivocationPolicyDigest = (raw: unknown): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon.non-equivocation-policy.v1',
    NonEquivocationPolicySchema.parse(raw) as unknown as JsonValue,
  );

export const workAnchorId = (workSubjectCommitment: string): Sha256Digest =>
  canonicalObjectDigest('continuum.colophon.work-anchor-id.v1', {
    work_subject_commitment: workSubjectCommitment,
  });

export const consistencyEvidenceDigest = (
  rawProof: unknown,
): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon.consistency-evidence.v1',
    rawProof as JsonValue,
  );

export const nonEquivocationReceiptPayloadDigest = (
  raw: unknown,
): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon.non-equivocation-receipt.v1',
    NonEquivocationReceiptPayloadSchema.parse(raw) as unknown as JsonValue,
  );

const signatureIntentForReceipt = (
  receipt: NonEquivocationReceiptPayload,
): {
  readonly evidenceType: SignatureEvidence['evidence_type'];
  readonly signerRole: SignatureEvidence['signer_role'];
} => {
  switch (receipt.receipt_kind) {
    case 'witness':
      return {
        evidenceType: 'non_equivocation_witness_signature',
        signerRole: 'witness',
      };
    case 'public_anchor':
      return {
        evidenceType: 'non_equivocation_anchor_signature',
        signerRole: 'anchor_service',
      };
    case 'monitor':
      return {
        evidenceType: 'non_equivocation_monitor_signature',
        signerRole: 'monitor',
      };
  }
};

const signNonEquivocationReceipt = (input: {
  readonly payload: NonEquivocationReceiptPayload;
  readonly signedAt: string;
  readonly privateKey: KeyObject;
}): SignedNonEquivocationReceipt => {
  const payload = NonEquivocationReceiptPayloadSchema.parse(input.payload);
  const payloadDigest = nonEquivocationReceiptPayloadDigest(payload);
  const intent = signatureIntentForReceipt(payload);
  return cloneAndFreezeJson(
    SignedNonEquivocationReceiptSchema.parse({
      payload,
      payload_digest: payloadDigest,
      signature: signSignatureEvidence(
        {
          evidenceType: intent.evidenceType,
          subjectDigest: payloadDigest,
          signerPrincipalId: payload.principal_id,
          signerRole: intent.signerRole,
          signedAt: input.signedAt,
        },
        input.privateKey,
      ),
    }),
  ) as SignedNonEquivocationReceipt;
};

/**
 * Safe producer path: a witness/anchor cannot supply protected checkpoint
 * fields or a `consistency_validated` assertion. They are derived only after
 * the complete bundle and, for successors, the compact consistency proof
 * have been verified locally.
 */
export const createConsistencyValidatedNonEquivocationReceipt = (input: {
  readonly bundle: unknown;
  readonly policy: unknown;
  readonly trustStore: unknown;
  readonly receiptId: string;
  readonly receiptKind: 'witness' | 'public_anchor' | 'monitor';
  readonly principalId: string;
  readonly observedAt: string;
  readonly validUntil: string;
  readonly signedAt: string;
  readonly privateKey: KeyObject;
}): SignedNonEquivocationReceipt => {
  const bundle = assertSealBundleIntegrity(input.bundle);
  const policy = NonEquivocationPolicySchema.parse(input.policy);
  const trustStore = assertTrustStoreIntegrity(input.trustStore);
  const checkpoint = bundle.payload.checkpoint;
  if (policy.policy_version !== checkpoint.checkpoint.policy_version) {
    fail('NEQ_PRODUCER_POLICY_VERSION_MISMATCH');
  }
  const checkpointSignature = verifySignatureEvidence(
    bundle.payload.checkpoint_signature,
    trustStore,
  );
  if (
    !checkpointSignature.valid ||
    checkpointSignature.key === null ||
    bundle.payload.checkpoint_signature.signed_at > input.observedAt ||
    (checkpointSignature.key.compromised_at !== null &&
      checkpointSignature.key.compromised_at <= input.observedAt) ||
    (checkpointSignature.key.revoked_at !== null &&
      checkpointSignature.key.revoked_at <= input.observedAt)
  ) {
    fail('NEQ_PRODUCER_OPERATOR_CHECKPOINT_SIGNATURE_INVALID');
  }
  if (input.receiptKind === 'monitor') {
    if (!policy.monitor_principal_ids.includes(input.principalId)) {
      fail('NEQ_PRODUCER_MONITOR_NOT_AUTHORIZED');
    }
  } else {
    const requiredKind =
      policy.anchor_mode === 'public_anchor' ? 'public_anchor' : 'witness';
    if (input.receiptKind !== requiredKind) {
      fail('NEQ_PRODUCER_RECEIPT_KIND_MISMATCH');
    }
    if (!policy.witness_principal_ids.includes(input.principalId)) {
      fail('NEQ_PRODUCER_WITNESS_NOT_AUTHORIZED');
    }
  }
  if (bundle.payload.previous_checkpoint === null) {
    if (
      checkpoint.checkpoint.checkpoint_sequence !== 1 ||
      checkpoint.checkpoint.previous_checkpoint_digest !== null ||
      bundle.payload.consistency_proof !== null
    ) {
      fail('NEQ_PRODUCER_GENESIS_CONSISTENCY_INVALID');
    }
  } else {
    if (bundle.payload.consistency_proof === null) {
      fail('NEQ_PRODUCER_CONSISTENCY_PROOF_MISSING');
    }
    assertCheckpointSuccessor(
      bundle.payload.previous_checkpoint,
      checkpoint,
      bundle.payload.consistency_proof,
    );
  }
  const consistencyProofDigest =
    bundle.payload.consistency_proof === null
      ? null
      : consistencyEvidenceDigest(
          bundle.payload.consistency_proof as unknown as JsonValue,
        );
  return signNonEquivocationReceipt({
    payload: {
      protocol: NON_EQUIVOCATION_RECEIPT_PROTOCOL,
      receipt_id: input.receiptId,
      receipt_kind: input.receiptKind,
      principal_id: input.principalId,
      policy_id: policy.policy_id,
      policy_digest: nonEquivocationPolicyDigest(policy),
      work_anchor_id: workAnchorId(
        checkpoint.checkpoint.work_subject_commitment,
      ),
      checkpoint_sequence: checkpoint.checkpoint.checkpoint_sequence,
      checkpoint_digest: checkpoint.checkpoint_digest,
      previous_checkpoint_digest:
        checkpoint.checkpoint.previous_checkpoint_digest,
      tree_size: checkpoint.checkpoint.tree_size,
      merkle_root: checkpoint.checkpoint.merkle_root,
      profile_version: checkpoint.checkpoint.policy_version,
      operator_key_id: checkpoint.checkpoint.signing_key_id,
      consistency_proof_digest: consistencyProofDigest,
      consistency_validated: true,
      observed_at: input.observedAt,
      valid_until: input.validUntil,
    },
    signedAt: input.signedAt,
    privateKey: input.privateKey,
  });
};

export const assertNonEquivocationReceiptIntegrity = (
  raw: unknown,
): SignedNonEquivocationReceipt => {
  const receipt = SignedNonEquivocationReceiptSchema.parse(raw);
  const intent = signatureIntentForReceipt(receipt.payload);
  if (
    receipt.payload_digest !==
    nonEquivocationReceiptPayloadDigest(receipt.payload)
  ) {
    fail('NEQ_RECEIPT_PAYLOAD_DIGEST_MISMATCH');
  }
  if (
    receipt.signature.evidence_type !== intent.evidenceType ||
    receipt.signature.signer_role !== intent.signerRole ||
    receipt.signature.signer_principal_id !== receipt.payload.principal_id ||
    receipt.signature.subject_digest !== receipt.payload_digest
  ) {
    fail('NEQ_RECEIPT_SIGNATURE_BINDING_INVALID');
  }
  return cloneAndFreezeJson(receipt) as SignedNonEquivocationReceipt;
};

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
      reason: 'witness key is compromised at verification time',
    };
  }
  if (
    verification.key.revoked_at !== null &&
    verification.key.revoked_at <= verifiedAt
  ) {
    return {
      ...verification,
      valid: false,
      reason: 'witness key is revoked at verification time',
    };
  }
  return verification;
};

const unknownBoundary = (key: TrustKey): boolean =>
  key.trust_boundary_id === undefined ||
  key.trust_boundary_id === 'unknown-trust-boundary';

const emptyInput = (): NonEquivocationVerificationInput => ({
  expected_policy_digest: null,
  policy: null,
  receipts: [],
});

const baseAssessment = (input: {
  readonly level: NonEquivocationAssessment['level'];
  readonly policy: NonEquivocationPolicy | null;
  readonly policyDigest: Sha256Digest | null;
  readonly qualifyingReceiptIds: readonly string[];
  readonly qualifyingMonitorIds: readonly string[];
  readonly trustBoundaries: readonly string[];
  readonly consistencyValidated: boolean;
  readonly externalAnchorObserved: boolean;
  readonly anchorStatusFresh: boolean;
  readonly detail: string;
}): NonEquivocationAssessment =>
  cloneAndFreezeJson({
    level: input.level,
    checkpoint_lifecycle: checkpointLifecycleFor(input.level),
    policy_id: input.policy?.policy_id ?? null,
    policy_digest: input.policyDigest,
    qualifying_receipt_ids: [...input.qualifyingReceiptIds].sort(
      compareCanonicalStrings,
    ),
    qualifying_monitor_ids: [...input.qualifyingMonitorIds].sort(
      compareCanonicalStrings,
    ),
    distinct_witness_trust_boundaries: [...input.trustBoundaries].sort(
      compareCanonicalStrings,
    ),
    consistency_validated: input.consistencyValidated,
    external_anchor_observed: input.externalAnchorObserved,
    anchor_status_fresh: input.anchorStatusFresh,
    detail: input.detail,
  }) as NonEquivocationAssessment;

export const assessNonEquivocation = (input: {
  readonly bundle: SealBundle;
  readonly trustStore: TrustStore;
  readonly verifiedAt: string;
  readonly legacyTransparencyReceiptCount: number;
  readonly verificationInput?: unknown;
}): NonEquivocationEvaluation => {
  const failures: NonEquivocationFailure[] = [];
  let support: NonEquivocationVerificationInput;
  try {
    support =
      input.verificationInput === undefined
        ? emptyInput()
        : NonEquivocationVerificationInputSchema.parse(input.verificationInput);
  } catch (error) {
    failures.push({
      code: 'NEQ_INPUT_SCHEMA_INVALID',
      detail: error instanceof Error ? error.message : String(error),
    });
    return {
      assessment: baseAssessment({
        level:
          input.legacyTransparencyReceiptCount > 0
            ? 'N1_externally_published'
            : 'N0_operator_only',
        policy: null,
        policyDigest: null,
        qualifyingReceiptIds: [],
        qualifyingMonitorIds: [],
        trustBoundaries: [],
        consistencyValidated: false,
        externalAnchorObserved: input.legacyTransparencyReceiptCount > 0,
        anchorStatusFresh: false,
        detail: 'The separately supplied non-equivocation input was rejected.',
      }),
      failures,
    };
  }

  if (support.policy === null) {
    if (support.receipts.length > 0) {
      failures.push({
        code: 'NEQ_RECEIPTS_WITHOUT_TRUSTED_POLICY',
        detail:
          'Non-equivocation receipts cannot select their own threshold policy.',
      });
    }
    const external = input.legacyTransparencyReceiptCount > 0;
    return {
      assessment: baseAssessment({
        level: external ? 'N1_externally_published' : 'N0_operator_only',
        policy: null,
        policyDigest: null,
        qualifyingReceiptIds: [],
        qualifyingMonitorIds: [],
        trustBoundaries: [],
        consistencyValidated: false,
        externalAnchorObserved: external,
        anchorStatusFresh: false,
        detail: external
          ? 'A legacy external receipt publishes a comparison point, but no separately pinned k-of-n consistency policy was supplied.'
          : 'Only the operator-controlled checkpoint is available.',
      }),
      failures,
    };
  }

  const policy = support.policy;
  const policyDigest = nonEquivocationPolicyDigest(policy);
  if (policyDigest !== support.expected_policy_digest) {
    failures.push({
      code: 'NEQ_POLICY_DIGEST_MISMATCH',
      detail: 'The supplied policy does not match the independently expected digest.',
    });
  }
  const checkpoint = input.bundle.payload.checkpoint.checkpoint;
  if (policy.policy_version !== checkpoint.policy_version) {
    failures.push({
      code: 'NEQ_POLICY_VERSION_MISMATCH',
      detail: 'The non-equivocation policy version does not match the checkpoint.',
    });
  }
  const operatorKey = input.trustStore.keys.find(
    (key) => key.key_id === checkpoint.signing_key_id,
  );
  if (operatorKey === undefined || unknownBoundary(operatorKey)) {
    failures.push({
      code: 'NEQ_OPERATOR_TRUST_BOUNDARY_UNKNOWN',
      detail:
        'The separately installed Trust Store does not identify the operator control boundary.',
    });
  }

  const expectedWorkAnchorId = workAnchorId(
    checkpoint.work_subject_commitment,
  );
  const expectedConsistencyDigest =
    input.bundle.payload.consistency_proof === null
      ? null
      : consistencyEvidenceDigest(
          input.bundle.payload.consistency_proof as unknown as JsonValue,
        );
  const validWitnesses: Array<{
    readonly receipt: SignedNonEquivocationReceipt;
    readonly key: TrustKey;
  }> = [];
  const validMonitors: Array<{
    readonly receipt: SignedNonEquivocationReceipt;
    readonly key: TrustKey;
  }> = [];

  for (const rawReceipt of support.receipts) {
    let receipt: SignedNonEquivocationReceipt;
    try {
      receipt = assertNonEquivocationReceiptIntegrity(rawReceipt);
    } catch (error) {
      failures.push({
        code: 'NEQ_RECEIPT_INTEGRITY_INVALID',
        detail: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const payload = receipt.payload;
    const bindingValid =
      payload.policy_id === policy.policy_id &&
      payload.policy_digest === policyDigest &&
      payload.work_anchor_id === expectedWorkAnchorId &&
      payload.checkpoint_sequence === checkpoint.checkpoint_sequence &&
      payload.checkpoint_digest ===
        input.bundle.payload.checkpoint.checkpoint_digest &&
      payload.previous_checkpoint_digest ===
        checkpoint.previous_checkpoint_digest &&
      payload.tree_size === checkpoint.tree_size &&
      payload.merkle_root === checkpoint.merkle_root &&
      payload.profile_version === checkpoint.policy_version &&
      payload.operator_key_id === checkpoint.signing_key_id;
    if (!bindingValid) {
      failures.push({
        code: 'NEQ_RECEIPT_CHECKPOINT_BINDING_INVALID',
        detail: `${payload.receipt_id} does not bind every protected checkpoint field.`,
      });
      continue;
    }
    if (payload.consistency_proof_digest !== expectedConsistencyDigest) {
      failures.push({
        code: 'NEQ_CONSISTENCY_EVIDENCE_MISMATCH',
        detail: `${payload.receipt_id} does not bind the exact consistency evidence.`,
      });
      continue;
    }
    if (
      payload.observed_at < checkpoint.created_at_bucket ||
      payload.observed_at > input.verifiedAt ||
      receipt.signature.signed_at < payload.observed_at ||
      receipt.signature.signed_at > payload.valid_until
    ) {
      failures.push({
        code: 'NEQ_RECEIPT_TIME_INVALID',
        detail: `${payload.receipt_id} has an invalid observation, signature, or validity interval.`,
      });
      continue;
    }
    const verification = verifySignatureAt(
      receipt.signature,
      input.trustStore,
      input.verifiedAt,
    );
    if (!verification.valid || verification.key === null) {
      failures.push({
        code: 'NEQ_RECEIPT_SIGNATURE_INVALID',
        detail: `${payload.receipt_id}: ${verification.reason}`,
      });
      continue;
    }
    if (unknownBoundary(verification.key)) {
      failures.push({
        code: 'NEQ_RECEIPT_TRUST_BOUNDARY_UNKNOWN',
        detail: `${payload.receipt_id} has no independently installed control-boundary identity.`,
      });
      continue;
    }
    if (
      operatorKey !== undefined &&
      verification.key.trust_boundary_id === operatorKey.trust_boundary_id
    ) {
      failures.push({
        code: 'NEQ_RECEIPT_NOT_INDEPENDENT',
        detail: `${payload.receipt_id} is controlled by the operator trust boundary.`,
      });
      continue;
    }

    if (payload.receipt_kind === 'monitor') {
      if (!policy.monitor_principal_ids.includes(payload.principal_id)) {
        failures.push({
          code: 'NEQ_MONITOR_NOT_AUTHORIZED',
          detail: `${payload.receipt_id} is not from a configured monitor.`,
        });
        continue;
      }
      validMonitors.push({ receipt, key: verification.key });
      continue;
    }

    const requiredKind =
      policy.anchor_mode === 'public_anchor' ? 'public_anchor' : 'witness';
    if (payload.receipt_kind !== requiredKind) {
      failures.push({
        code: 'NEQ_RECEIPT_KIND_MISMATCH',
        detail: `${payload.receipt_id} does not match policy anchor_mode.`,
      });
      continue;
    }
    if (!policy.witness_principal_ids.includes(payload.principal_id)) {
      failures.push({
        code: 'NEQ_WITNESS_NOT_AUTHORIZED',
        detail: `${payload.receipt_id} is not from a configured witness/anchor service.`,
      });
      continue;
    }
    validWitnesses.push({ receipt, key: verification.key });
  }

  const selectedWitnesses: typeof validWitnesses = [];
  const witnessPrincipals = new Set<string>();
  const witnessBoundaries = new Set<string>();
  for (const candidate of validWitnesses.sort((left, right) =>
    compareCanonicalStrings(
      left.receipt.payload.receipt_id,
      right.receipt.payload.receipt_id,
    ),
  )) {
    const boundary = candidate.key.trust_boundary_id!;
    if (
      witnessPrincipals.has(candidate.receipt.payload.principal_id) ||
      witnessBoundaries.has(boundary)
    ) {
      continue;
    }
    witnessPrincipals.add(candidate.receipt.payload.principal_id);
    witnessBoundaries.add(boundary);
    selectedWitnesses.push(candidate);
  }

  const selectedMonitors: typeof validMonitors = [];
  const monitorPrincipals = new Set<string>();
  const monitorBoundaries = new Set<string>();
  for (const candidate of validMonitors.sort((left, right) =>
    compareCanonicalStrings(
      left.receipt.payload.receipt_id,
      right.receipt.payload.receipt_id,
    ),
  )) {
    const boundary = candidate.key.trust_boundary_id!;
    if (
      monitorPrincipals.has(candidate.receipt.payload.principal_id) ||
      monitorBoundaries.has(boundary) ||
      witnessBoundaries.has(boundary)
    ) {
      continue;
    }
    monitorPrincipals.add(candidate.receipt.payload.principal_id);
    monitorBoundaries.add(boundary);
    selectedMonitors.push(candidate);
  }

  const modernExternal = selectedWitnesses.length > 0;
  const n2 =
    failures.length === 0 &&
    selectedWitnesses.length >= policy.witness_threshold;
  const n3 =
    n2 &&
    policy.monitor_threshold > 0 &&
    selectedMonitors.length >= policy.monitor_threshold;
  const level = n3
    ? 'N3_independently_monitored'
    : n2
      ? 'N2_consistency_validated_and_anchored'
      : modernExternal || input.legacyTransparencyReceiptCount > 0
        ? 'N1_externally_published'
        : 'N0_operator_only';
  const freshWitnessCount = selectedWitnesses.filter(
    (entry) => input.verifiedAt <= entry.receipt.payload.valid_until,
  ).length;
  const anchorStatusFresh =
    n2 && freshWitnessCount >= policy.witness_threshold;

  return {
    assessment: baseAssessment({
      level,
      policy,
      policyDigest,
      qualifyingReceiptIds: selectedWitnesses.map(
        (entry) => entry.receipt.payload.receipt_id,
      ),
      qualifyingMonitorIds: selectedMonitors.map(
        (entry) => entry.receipt.payload.receipt_id,
      ),
      trustBoundaries: [...witnessBoundaries],
      consistencyValidated: n2,
      externalAnchorObserved:
        modernExternal || input.legacyTransparencyReceiptCount > 0,
      anchorStatusFresh,
      detail: n3
        ? `N3: ${String(selectedWitnesses.length)} qualifying anchor receipt(s) and ${String(selectedMonitors.length)} independent monitor receipt(s) satisfy the separately pinned policy.`
        : n2
          ? `N2: ${String(selectedWitnesses.length)} qualifying consistency-validating receipt(s) satisfy the separately pinned k-of-n policy.`
          : modernExternal || input.legacyTransparencyReceiptCount > 0
            ? 'N1: an external publication point exists, but the full consistency-validating threshold and monitor policy is not established.'
            : 'N0: no qualifying external publication evidence is available.',
    }),
    failures: Object.freeze(failures),
  };
};
