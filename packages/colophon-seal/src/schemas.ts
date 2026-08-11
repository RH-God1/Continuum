import { assertPlainJsonData, type JsonValue } from '@continuum/memory-kernel';
import { z } from 'zod';

import {
  ASSURANCE_PROGRAM_PROTOCOL,
  ASSURANCE_LEVELS,
  BUNDLE_MANIFEST_PROTOCOL,
  BUNDLE_PROTOCOL,
  CHECKPOINT_LIFECYCLE_STATES,
  CHECKPOINT_PROTOCOL,
  CLAIM_PROTOCOL,
  CLAIM_STATUSES,
  CLAIM_TYPES,
  CONSISTENCY_PROOF_PROTOCOL,
  DEFECT_ASSURANCE_LEVELS,
  INDEPENDENT_CRYPTO_REVIEW_LEVELS,
  INCLUSION_PROOF_PROTOCOL,
  MAX_BUNDLE_OBJECTS,
  MAX_TREE_LEAVES,
  MERKLE_PROFILE,
  NON_EQUIVOCATION_LEVELS,
  NON_EQUIVOCATION_POLICY_PROTOCOL,
  NON_EQUIVOCATION_RECEIPT_PROTOCOL,
  PRODUCTION_STATUSES,
  SIGNATURE_EVIDENCE_PROTOCOL,
  SIGNATURE_EVIDENCE_TYPES,
  SIGNATURE_PROFILE,
  SIGNER_POLICY_PROTOCOL,
  SIGNER_ROLES,
  STATUS_SNAPSHOT_PROTOCOL,
  STORED_SEAL_VERIFICATION_PROTOCOL,
  TRANSPARENCY_RECEIPT_PROTOCOL,
  TRUST_INDEPENDENCE_LEVELS,
  TRUST_STORE_PROTOCOL,
  VECTOR_PROVENANCE_CLASSES,
  VERIFIER_PROTOCOL,
  VERIFIER_VERSION,
} from './constants.js';

const wellFormed = (value: string): boolean => value.isWellFormed();
const boundedString = (maximum: number) =>
  z.string().min(1).max(maximum).refine(wellFormed, 'must be well-formed UTF-16');

export const OpaqueIdSchema = boundedString(160).regex(
  /^[A-Za-z0-9][A-Za-z0-9._~-]*$/u,
  'must use the opaque identifier grammar',
);
export const DigestSchema = z
  .string()
  .regex(/^sha256:[0-9a-f]{64}$/u, 'must be a lowercase SHA-256 digest');
export const Base64UrlSchema = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^[A-Za-z0-9_-]+$/u, 'must be unpadded base64url');
export const BundleObjectIdSchema = boundedString(256).regex(
  /^(?:[A-Za-z0-9][A-Za-z0-9._~-]*)(?:\/(?:[A-Za-z0-9][A-Za-z0-9._~-]*))*$/u,
  'must be a normalized relative object identifier',
);
export const CanonicalTimestampSchema = z
  .string()
  .refine((value) => {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
  }, 'must be a canonical UTC ISO-8601 timestamp');

const JsonValueSchema = z.custom<JsonValue>((value) => {
  try {
    assertPlainJsonData(value);
    const pending: unknown[] = [value];
    while (pending.length > 0) {
      const current = pending.pop();
      if (typeof current === 'number' && !Number.isSafeInteger(current)) {
        return false;
      }
      if (Array.isArray(current)) pending.push(...current);
      else if (current !== null && typeof current === 'object') {
        pending.push(...Object.values(current));
      }
    }
    return true;
  } catch {
    return false;
  }
}, 'must be plain JSON data containing only safe integer numbers');

const sortedUnique = (
  values: readonly string[],
  context: z.core.$RefinementCtx,
): void => {
  for (let index = 1; index < values.length; index += 1) {
    if (values[index - 1]! >= values[index]!) {
      context.addIssue({
        code: 'custom',
        message: 'must be strictly sorted and unique',
      });
      return;
    }
  }
};

const SortedOpaqueIdsSchema = z
  .array(OpaqueIdSchema)
  .max(128)
  .superRefine(sortedUnique);
const NonEmptySortedOpaqueIdsSchema = z
  .array(OpaqueIdSchema)
  .min(1)
  .max(128)
  .superRefine(sortedUnique);
const SortedDigestsSchema = z
  .array(DigestSchema)
  .max(256)
  .superRefine(sortedUnique);
const NonEmptySortedRolesSchema = z
  .array(z.enum(SIGNER_ROLES))
  .min(1)
  .max(SIGNER_ROLES.length)
  .superRefine(sortedUnique);

export const ClaimTypeSchema = z.enum(CLAIM_TYPES);
export const SignerRoleSchema = z.enum(SIGNER_ROLES);
export const AssuranceLevelSchema = z.enum(ASSURANCE_LEVELS);
export const NonEquivocationLevelSchema = z.enum(NON_EQUIVOCATION_LEVELS);
export const DefectAssuranceLevelSchema = z.enum(DEFECT_ASSURANCE_LEVELS);
export const TrustIndependenceLevelSchema = z.enum(TRUST_INDEPENDENCE_LEVELS);
export const IndependentCryptoReviewLevelSchema = z.enum(
  INDEPENDENT_CRYPTO_REVIEW_LEVELS,
);
export const ProductionStatusSchema = z.enum(PRODUCTION_STATUSES);
export const CheckpointLifecycleStateSchema = z.enum(
  CHECKPOINT_LIFECYCLE_STATES,
);
export const VectorProvenanceClassSchema = z.enum(VECTOR_PROVENANCE_CLASSES);
export const CheckResultSchema = z.enum([
  'PASS',
  'FAIL',
  'PARTIAL',
  'STALE',
  'NOT_PROVEN',
]);

export const CanonicalClaimSchema = z
  .object({
    protocol: z.literal(CLAIM_PROTOCOL),
    claim_id: OpaqueIdSchema,
    workspace_id: OpaqueIdSchema,
    project_id: OpaqueIdSchema,
    work_subject_commitment: DigestSchema,
    claim_type: ClaimTypeSchema,
    claim_version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    predicate: JsonValueSchema,
    subject_refs: SortedOpaqueIdsSchema,
    object_commitments: SortedDigestsSchema,
    evidence_refs: SortedDigestsSchema,
    affected_principals: NonEmptySortedOpaqueIdsSchema,
    required_signer_roles: NonEmptySortedRolesSchema,
    policy_version: OpaqueIdSchema,
    created_at_bucket: CanonicalTimestampSchema,
    valid_from_bucket: CanonicalTimestampSchema.nullable(),
    valid_until_bucket: CanonicalTimestampSchema.nullable(),
    prior_claim_digest: DigestSchema.nullable(),
  })
  .strict()
  .superRefine((claim, context) => {
    if (
      claim.valid_from_bucket !== null &&
      claim.valid_until_bucket !== null &&
      claim.valid_from_bucket > claim.valid_until_bucket
    ) {
      context.addIssue({
        code: 'custom',
        path: ['valid_until_bucket'],
        message: 'must not precede valid_from_bucket',
      });
    }
  });

export const ClaimRecordSchema = z
  .object({
    claim: CanonicalClaimSchema,
    claim_digest: DigestSchema,
  })
  .strict();

export const SignerRequirementSchema = z
  .object({
    role: SignerRoleSchema,
    principal_ids: NonEmptySortedOpaqueIdsSchema,
  })
  .strict();

export const SignerPolicySchema = z
  .object({
    protocol: z.literal(SIGNER_POLICY_PROTOCOL),
    policy_version: OpaqueIdSchema,
    claim_type: ClaimTypeSchema,
    requirements: z.array(SignerRequirementSchema).min(1).max(SIGNER_ROLES.length),
  })
  .strict()
  .superRefine((policy, context) => {
    sortedUnique(
      policy.requirements.map((requirement) => requirement.role),
      context,
    );
  });

export const SignatureEvidenceSchema = z
  .object({
    protocol: z.literal(SIGNATURE_EVIDENCE_PROTOCOL),
    evidence_id: OpaqueIdSchema,
    evidence_type: z.enum(SIGNATURE_EVIDENCE_TYPES),
    subject_digest: DigestSchema,
    signer_principal_id: OpaqueIdSchema,
    signer_role: SignerRoleSchema,
    key_id: OpaqueIdSchema,
    signature_profile: z.literal(SIGNATURE_PROFILE),
    signed_at: CanonicalTimestampSchema,
    signature_base64url: Base64UrlSchema,
  })
  .strict();
export const UnsignedSignatureEvidenceSchema = SignatureEvidenceSchema.omit({
  signature_base64url: true,
});

export const TrustKeySchema = z
  .object({
    key_id: OpaqueIdSchema,
    principal_id: OpaqueIdSchema,
    roles: NonEmptySortedRolesSchema,
    signature_profile: z.literal(SIGNATURE_PROFILE),
    public_key_spki_base64url: Base64UrlSchema,
    valid_from: CanonicalTimestampSchema,
    valid_until: CanonicalTimestampSchema,
    compromised_at: CanonicalTimestampSchema.nullable(),
    revoked_at: CanonicalTimestampSchema.nullable(),
    /**
     * Organizational/control boundary is an assertion of the separately
     * installed Trust Store. Absence or `unknown-trust-boundary` can verify a
     * signature, but can never establish N2/N3 independence.
     */
    trust_boundary_id: OpaqueIdSchema.optional(),
  })
  .strict()
  .superRefine((key, context) => {
    if (key.valid_from > key.valid_until) {
      context.addIssue({
        code: 'custom',
        path: ['valid_until'],
        message: 'must not precede valid_from',
      });
    }
  });

export const TrustStoreSchema = z
  .object({
    protocol: z.literal(TRUST_STORE_PROTOCOL),
    store_id: OpaqueIdSchema,
    created_at: CanonicalTimestampSchema,
    keys: z.array(TrustKeySchema).min(1).max(256),
  })
  .strict()
  .superRefine((store, context) => {
    sortedUnique(
      store.keys.map((key) => key.key_id),
      context,
    );
  });

export const WorkCheckpointSchema = z
  .object({
    protocol: z.literal(CHECKPOINT_PROTOCOL),
    work_subject_commitment: DigestSchema,
    checkpoint_sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    previous_checkpoint_digest: DigestSchema.nullable(),
    tree_size: z.number().int().positive().max(MAX_TREE_LEAVES),
    merkle_root: DigestSchema,
    status_head_digest: DigestSchema,
    policy_version: OpaqueIdSchema,
    created_at_bucket: CanonicalTimestampSchema,
    signing_key_id: OpaqueIdSchema,
    crypto_suite_id: z.literal(SIGNATURE_PROFILE),
    merkle_profile: z.literal(MERKLE_PROFILE),
  })
  .strict();

export const CheckpointRecordSchema = z
  .object({
    checkpoint: WorkCheckpointSchema,
    checkpoint_digest: DigestSchema,
  })
  .strict();

export const InclusionProofSchema = z
  .object({
    protocol: z.literal(INCLUSION_PROOF_PROTOCOL),
    leaf_digest: DigestSchema,
    leaf_index: z.number().int().nonnegative().max(MAX_TREE_LEAVES - 1),
    tree_size: z.number().int().positive().max(MAX_TREE_LEAVES),
    audit_path: z.array(DigestSchema).max(64),
  })
  .strict()
  .superRefine((proof, context) => {
    if (proof.leaf_index >= proof.tree_size) {
      context.addIssue({
        code: 'custom',
        path: ['leaf_index'],
        message: 'leaf_index must be smaller than tree_size',
      });
    }
  });

export const ConsistencyProofSchema = z
  .object({
    protocol: z.literal(CONSISTENCY_PROOF_PROTOCOL),
    old_tree_size: z.number().int().positive().max(MAX_TREE_LEAVES),
    new_tree_size: z.number().int().positive().max(MAX_TREE_LEAVES),
    path: z.array(DigestSchema).max(64),
  })
  .strict()
  .superRefine((proof, context) => {
    if (proof.old_tree_size > proof.new_tree_size) {
      context.addIssue({
        code: 'custom',
        path: ['new_tree_size'],
        message: 'must not be smaller than old_tree_size',
      });
    }
  });

export const TransparencyReceiptPayloadSchema = z
  .object({
    protocol: z.literal(TRANSPARENCY_RECEIPT_PROTOCOL),
    receipt_id: OpaqueIdSchema,
    service_id: OpaqueIdSchema,
    anchor_slot_id: DigestSchema,
    checkpoint_digest: DigestSchema,
    registration_time: CanonicalTimestampSchema,
    policy_version: OpaqueIdSchema,
  })
  .strict();

export const SignedTransparencyReceiptSchema = z
  .object({
    payload: TransparencyReceiptPayloadSchema,
    payload_digest: DigestSchema,
    signature: SignatureEvidenceSchema,
  })
  .strict();

export const StatusSnapshotPayloadSchema = z
  .object({
    protocol: z.literal(STATUS_SNAPSHOT_PROTOCOL),
    snapshot_id: OpaqueIdSchema,
    claim_digest: DigestSchema,
    status: z.enum(CLAIM_STATUSES),
    superseded_by: DigestSchema.nullable(),
    status_as_of: CanonicalTimestampSchema,
    valid_until: CanonicalTimestampSchema,
    authority_id: OpaqueIdSchema,
    policy_version: OpaqueIdSchema,
  })
  .strict()
  .superRefine((snapshot, context) => {
    if (snapshot.status_as_of > snapshot.valid_until) {
      context.addIssue({
        code: 'custom',
        path: ['valid_until'],
        message: 'must not precede status_as_of',
      });
    }
    if (snapshot.status === 'superseded' && snapshot.superseded_by === null) {
      context.addIssue({
        code: 'custom',
        path: ['superseded_by'],
        message: 'is required for superseded status',
      });
    }
    if (snapshot.status !== 'superseded' && snapshot.superseded_by !== null) {
      context.addIssue({
        code: 'custom',
        path: ['superseded_by'],
        message: 'must be null unless status is superseded',
      });
    }
  });

export const SignedStatusSnapshotSchema = z
  .object({
    payload: StatusSnapshotPayloadSchema,
    payload_digest: DigestSchema,
    signature: SignatureEvidenceSchema,
  })
  .strict();

export const NonEquivocationPolicySchema = z
  .object({
    protocol: z.literal(NON_EQUIVOCATION_POLICY_PROTOCOL),
    policy_id: OpaqueIdSchema,
    policy_version: OpaqueIdSchema,
    anchor_mode: z.enum(['witness_threshold', 'public_anchor']),
    witness_principal_ids: NonEmptySortedOpaqueIdsSchema,
    witness_threshold: z.number().int().positive().max(32),
    monitor_principal_ids: SortedOpaqueIdsSchema,
    monitor_threshold: z.number().int().nonnegative().max(32),
    require_consistency_validation: z.literal(true),
  })
  .strict()
  .superRefine((policy, context) => {
    if (policy.witness_threshold > policy.witness_principal_ids.length) {
      context.addIssue({
        code: 'custom',
        path: ['witness_threshold'],
        message: 'must not exceed the configured witness population',
      });
    }
    if (policy.monitor_threshold > policy.monitor_principal_ids.length) {
      context.addIssue({
        code: 'custom',
        path: ['monitor_threshold'],
        message: 'must not exceed the configured monitor population',
      });
    }
  });

export const NonEquivocationReceiptPayloadSchema = z
  .object({
    protocol: z.literal(NON_EQUIVOCATION_RECEIPT_PROTOCOL),
    receipt_id: OpaqueIdSchema,
    receipt_kind: z.enum(['witness', 'public_anchor', 'monitor']),
    principal_id: OpaqueIdSchema,
    policy_id: OpaqueIdSchema,
    policy_digest: DigestSchema,
    work_anchor_id: DigestSchema,
    checkpoint_sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    checkpoint_digest: DigestSchema,
    previous_checkpoint_digest: DigestSchema.nullable(),
    tree_size: z.number().int().positive().max(MAX_TREE_LEAVES),
    merkle_root: DigestSchema,
    profile_version: OpaqueIdSchema,
    operator_key_id: OpaqueIdSchema,
    consistency_proof_digest: DigestSchema.nullable(),
    consistency_validated: z.literal(true),
    observed_at: CanonicalTimestampSchema,
    valid_until: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((receipt, context) => {
    if (receipt.observed_at > receipt.valid_until) {
      context.addIssue({
        code: 'custom',
        path: ['valid_until'],
        message: 'must not precede observed_at',
      });
    }
  });

export const SignedNonEquivocationReceiptSchema = z
  .object({
    payload: NonEquivocationReceiptPayloadSchema,
    payload_digest: DigestSchema,
    signature: SignatureEvidenceSchema,
  })
  .strict();

export const NonEquivocationVerificationInputSchema = z
  .object({
    expected_policy_digest: DigestSchema.nullable(),
    policy: NonEquivocationPolicySchema.nullable(),
    receipts: z
      .array(SignedNonEquivocationReceiptSchema)
      .max(MAX_BUNDLE_OBJECTS)
      .superRefine((receipts, context) => {
        sortedUnique(
          receipts.map((receipt) => receipt.payload.receipt_id),
          context,
        );
      }),
  })
  .strict()
  .superRefine((input, context) => {
    if ((input.policy === null) !== (input.expected_policy_digest === null)) {
      context.addIssue({
        code: 'custom',
        message:
          'policy and independently expected policy digest must either both be present or both be absent',
      });
    }
  });

export const AssuranceProgramSchema = z
  .object({
    protocol: z.literal(ASSURANCE_PROGRAM_PROTOCOL),
    program_id: OpaqueIdSchema,
    corpus_digest: DigestSchema,
    normative_accept_and_reject_vectors: z.boolean(),
    reject_coverage_matrix_complete: z.boolean(),
    naive_oracles: z.boolean(),
    property_testing: z.boolean(),
    structure_aware_fuzzing: z.boolean(),
    independently_reviewed_spec: z.boolean(),
    independently_reviewed_corpus: z.boolean(),
    independent_spec_implementation: z.boolean(),
    public_spec: z.boolean(),
    public_verifier: z.boolean(),
    independently_buildable_verifier: z.boolean(),
    externally_maintained_implementation: z.boolean(),
    independent_crypto_review: IndependentCryptoReviewLevelSchema,
  })
  .strict();

export const AudienceBindingSchema = z
  .object({
    audience: boundedString(256),
    purpose: boundedString(512),
    challenge_nonce: OpaqueIdSchema,
    issued_at: CanonicalTimestampSchema,
    expires_at: CanonicalTimestampSchema,
    status_as_of: CanonicalTimestampSchema,
    required_assurance: AssuranceLevelSchema,
    compiler_policy_version: OpaqueIdSchema,
  })
  .strict()
  .superRefine((binding, context) => {
    if (binding.issued_at > binding.expires_at) {
      context.addIssue({
        code: 'custom',
        path: ['expires_at'],
        message: 'must not precede issued_at',
      });
    }
  });

export const MetadataLeakageReportSchema = z
  .object({
    disclosed_claim_count: z.number().int().nonnegative().max(MAX_BUNDLE_OBJECTS),
    disclosed_event_count: z.number().int().nonnegative().max(MAX_BUNDLE_OBJECTS),
    time_precision: z.enum(['exact', 'minute', 'hour', 'day', 'unknown']),
    work_tree_size_disclosed: z.boolean(),
    transparency_log_position_disclosed: z.boolean(),
    stable_identity_linkability: z.enum(['none', 'within_work', 'cross_work', 'unknown']),
    cross_bundle_linkability: z.enum(['none', 'possible', 'explicit', 'unknown']),
    cross_work_linkability: z.enum(['none', 'possible', 'explicit', 'unknown']),
    work_relationships_disclosed: z.boolean(),
    content_openings_disclosed: z.number().int().nonnegative().max(MAX_BUNDLE_OBJECTS),
    summary_openings_disclosed: z.number().int().nonnegative().max(MAX_BUNDLE_OBJECTS),
    hidden_content_commitments_count: z
      .number()
      .int()
      .nonnegative()
      .max(MAX_BUNDLE_OBJECTS),
    unproven_claims: z
      .array(boundedString(96))
      .min(1)
      .max(64)
      .superRefine(sortedUnique),
    status_freshness: z.enum(['fresh', 'stale', 'not_checked']),
  })
  .strict();

export const BundlePayloadSchema = z
  .object({
    bundle_id: OpaqueIdSchema,
    generated_at: CanonicalTimestampSchema,
    selected_claim_digest: DigestSchema,
    claims: z.array(ClaimRecordSchema).min(1).max(MAX_BUNDLE_OBJECTS),
    signer_policy: SignerPolicySchema,
    signatures: z.array(SignatureEvidenceSchema).max(MAX_BUNDLE_OBJECTS),
    checkpoint: CheckpointRecordSchema,
    previous_checkpoint: CheckpointRecordSchema.nullable(),
    checkpoint_signature: SignatureEvidenceSchema,
    inclusion_proof: InclusionProofSchema,
    consistency_proof: ConsistencyProofSchema.nullable(),
    transparency_receipts: z
      .array(SignedTransparencyReceiptSchema)
      .max(MAX_BUNDLE_OBJECTS),
    status_snapshots: z.array(SignedStatusSnapshotSchema).max(MAX_BUNDLE_OBJECTS),
    audience_binding: AudienceBindingSchema,
    leakage_report: MetadataLeakageReportSchema,
    non_claims: z.array(boundedString(96)).min(1).max(64).superRefine(sortedUnique),
  })
  .strict()
  .superRefine((payload, context) => {
    sortedUnique(
      payload.claims.map((record) => record.claim_digest),
      context,
    );
    sortedUnique(
      payload.signatures.map((signature) => signature.evidence_id),
      context,
    );
    sortedUnique(
      payload.transparency_receipts.map(
        (receipt) => receipt.payload.receipt_id,
      ),
      context,
    );
    sortedUnique(
      payload.status_snapshots.map((snapshot) => snapshot.payload.snapshot_id),
      context,
    );
    if (
      !payload.claims.some(
        (record) => record.claim_digest === payload.selected_claim_digest,
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['selected_claim_digest'],
        message: 'must identify a disclosed claim',
      });
    }
    const selected = payload.claims.find(
      (record) => record.claim_digest === payload.selected_claim_digest,
    );
    if (selected !== undefined) {
      for (const [index, record] of payload.claims.entries()) {
        if (
          record.claim.workspace_id !== selected.claim.workspace_id ||
          record.claim.project_id !== selected.claim.project_id ||
          record.claim.work_subject_commitment !==
            selected.claim.work_subject_commitment
        ) {
          context.addIssue({
            code: 'custom',
            path: ['claims', index],
            message:
              'every disclosed claim must stay within the selected Workspace, project, and work subject',
          });
        }
        if (record.claim.created_at_bucket > payload.generated_at) {
          context.addIssue({
            code: 'custom',
            path: ['claims', index, 'claim', 'created_at_bucket'],
            message: 'must not be later than bundle generation',
          });
        }
      }
    }
    if (payload.checkpoint.checkpoint.created_at_bucket > payload.generated_at) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint', 'checkpoint', 'created_at_bucket'],
        message: 'must not be later than bundle generation',
      });
    }
    const evidenceTimes = [
      ...payload.signatures.map((signature) => ({
        path: ['signatures'] as const,
        signedAt: signature.signed_at,
      })),
      {
        path: ['checkpoint_signature'] as const,
        signedAt: payload.checkpoint_signature.signed_at,
      },
      ...payload.transparency_receipts.map((receipt) => ({
        path: ['transparency_receipts'] as const,
        signedAt: receipt.signature.signed_at,
      })),
      ...payload.status_snapshots.map((snapshot) => ({
        path: ['status_snapshots'] as const,
        signedAt: snapshot.signature.signed_at,
      })),
    ];
    for (const evidence of evidenceTimes) {
      if (evidence.signedAt > payload.generated_at) {
        context.addIssue({
          code: 'custom',
          path: [...evidence.path],
          message: 'signed evidence must not postdate bundle generation',
        });
      }
    }
    if (payload.leakage_report.disclosed_claim_count !== payload.claims.length) {
      context.addIssue({
        code: 'custom',
        path: ['leakage_report', 'disclosed_claim_count'],
        message: 'must equal claims.length',
      });
    }
    if (
      payload.leakage_report.unproven_claims.join('\0') !==
      payload.non_claims.join('\0')
    ) {
      context.addIssue({
        code: 'custom',
        path: ['leakage_report', 'unproven_claims'],
        message: 'must exactly match non_claims',
      });
    }
    const objectCount =
      payload.claims.length +
      payload.signatures.length +
      payload.transparency_receipts.length +
      payload.status_snapshots.length +
      7 +
      (payload.previous_checkpoint === null ? 0 : 1) +
      (payload.consistency_proof === null ? 0 : 1);
    if (objectCount > MAX_BUNDLE_OBJECTS) {
      context.addIssue({
        code: 'custom',
        message: `logical object count must not exceed ${String(MAX_BUNDLE_OBJECTS)}`,
      });
    }
  });

export const BundleObjectDescriptorSchema = z
  .object({
    object_id: BundleObjectIdSchema,
    media_type: boundedString(160),
    sha256: DigestSchema,
    byte_length: z.number().int().nonnegative().max(4 * 1024 * 1024),
  })
  .strict();

export const BundleManifestSchema = z
  .object({
    protocol: z.literal(BUNDLE_MANIFEST_PROTOCOL),
    payload_sha256: DigestSchema,
    payload_byte_length: z.number().int().positive().max(4 * 1024 * 1024),
    object_count: z.number().int().positive().max(MAX_BUNDLE_OBJECTS),
    objects: z.array(BundleObjectDescriptorSchema).min(1).max(MAX_BUNDLE_OBJECTS),
  })
  .strict()
  .superRefine((manifest, context) => {
    if (manifest.object_count !== manifest.objects.length) {
      context.addIssue({
        code: 'custom',
        path: ['object_count'],
        message: 'must equal objects.length',
      });
    }
    sortedUnique(
      manifest.objects.map((entry) => entry.object_id),
      context,
    );
  });

export const SealBundleSchema = z
  .object({
    protocol: z.literal(BUNDLE_PROTOCOL),
    manifest: BundleManifestSchema,
    payload: BundlePayloadSchema,
    compiler_signature: SignatureEvidenceSchema,
  })
  .strict();

export const VerifierCheckSchema = z
  .object({
    property: boundedString(128),
    result: CheckResultSchema,
    detail: boundedString(2_048),
    rule_id: boundedString(96).nullable(),
    error_code: boundedString(96).nullable(),
  })
  .strict();

export const NonEquivocationAssessmentSchema = z
  .object({
    level: NonEquivocationLevelSchema,
    checkpoint_lifecycle: CheckpointLifecycleStateSchema,
    policy_id: OpaqueIdSchema.nullable(),
    policy_digest: DigestSchema.nullable(),
    qualifying_receipt_ids: SortedOpaqueIdsSchema,
    qualifying_monitor_ids: SortedOpaqueIdsSchema,
    distinct_witness_trust_boundaries: SortedOpaqueIdsSchema,
    consistency_validated: z.boolean(),
    external_anchor_observed: z.boolean(),
    anchor_status_fresh: z.boolean(),
    detail: boundedString(2_048),
  })
  .strict()
  .superRefine((assessment, context) => {
    const expectedLifecycle =
      assessment.level === 'N0_operator_only'
        ? 'pending_non_equivocation'
        : assessment.level === 'N1_externally_published'
          ? 'externally_anchored'
          : 'usable';
    if (assessment.checkpoint_lifecycle !== expectedLifecycle) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint_lifecycle'],
        message: 'must be derived from the non-equivocation level',
      });
    }
    const thresholdEstablished =
      assessment.level === 'N2_consistency_validated_and_anchored' ||
      assessment.level === 'N3_independently_monitored';
    if (assessment.consistency_validated !== thresholdEstablished) {
      context.addIssue({
        code: 'custom',
        path: ['consistency_validated'],
        message: 'must match whether the N2 threshold is established',
      });
    }
    if (
      assessment.external_anchor_observed !==
      (assessment.level !== 'N0_operator_only')
    ) {
      context.addIssue({
        code: 'custom',
        path: ['external_anchor_observed'],
        message: 'must match the externally observed level',
      });
    }
    if (assessment.anchor_status_fresh && !thresholdEstablished) {
      context.addIssue({
        code: 'custom',
        path: ['anchor_status_fresh'],
        message: 'cannot be true below N2',
      });
    }
  });

export const DefectAssuranceAssessmentSchema = z
  .object({
    level: DefectAssuranceLevelSchema,
    program_id: OpaqueIdSchema,
    corpus_digest: DigestSchema,
    evidence_status: z.literal('local_gate_recorded_not_independent'),
  })
  .strict();

export const TrustIndependenceAssessmentSchema = z
  .object({
    level: TrustIndependenceLevelSchema,
    public_spec: z.boolean(),
    public_verifier: z.boolean(),
    independently_buildable_verifier: z.boolean(),
    independent_spec_implementation: z.boolean(),
    externally_maintained_implementation: z.boolean(),
    detail: boundedString(2_048),
  })
  .strict();

export const ProductionGateAssessmentSchema = z
  .object({
    target: z.enum(['A3_external', 'A4_external', 'cross_org_untrusted']),
    eligible: z.boolean(),
    blockers: z.array(boundedString(128)).max(32).superRefine(sortedUnique),
  })
  .strict();

export const VerifierReportSchema = z
  .object({
    protocol: z.literal(VERIFIER_PROTOCOL),
    verifier_version: z.literal(VERIFIER_VERSION),
    profile_status: z.literal('experimental_not_for_production'),
    independent_crypto_review: z.literal('none'),
    production_security_approval: z.literal(false),
    production_status: z.literal('experimental'),
    bundle_id: OpaqueIdSchema.nullable(),
    selected_claim_digest: DigestSchema.nullable(),
    trust_store_id: OpaqueIdSchema.nullable(),
    trust_store_digest: DigestSchema.nullable(),
    verification_context_digest: DigestSchema.nullable(),
    verified_at: CanonicalTimestampSchema,
    overall_result: CheckResultSchema,
    required_assurance: AssuranceLevelSchema.nullable(),
    achieved_assurance: AssuranceLevelSchema.nullable(),
    evidence_level: AssuranceLevelSchema.nullable(),
    non_equivocation: NonEquivocationAssessmentSchema,
    defect_assurance: DefectAssuranceAssessmentSchema,
    trust_independence: TrustIndependenceAssessmentSchema,
    production_gates: z.array(ProductionGateAssessmentSchema).length(3),
    disagreement_status: z.enum(['none', 'quarantined']),
    decision_transcript_digest: DigestSchema,
    statement: boundedString(512),
    checks: z.array(VerifierCheckSchema).max(160),
    security_properties: z.array(VerifierCheckSchema).max(48),
    identity_qualifiers: z
      .object({
        credential_control_verified: z.boolean(),
        account_identity_verified: z.literal('unknown'),
        legal_identity_verified: z.literal('unknown'),
        credential_registration_anchored: z.literal('not_proven'),
      })
      .strict(),
    non_claims: z.array(boundedString(96)).min(1).max(64).superRefine(sortedUnique),
    warnings: z.array(boundedString(1_024)).max(32),
  })
  .strict()
  .superRefine((report, context) => {
    if (report.evidence_level !== report.achieved_assurance) {
      context.addIssue({
        code: 'custom',
        path: ['evidence_level'],
        message: 'must equal achieved_assurance in verifier report v2',
      });
    }
    if (
      report.defect_assurance.level !==
      'D2_naive_oracles_property_testing_fuzzing'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['defect_assurance', 'level'],
        message: 'current verifier version is pinned to the local D2 program',
      });
    }
    if (
      report.trust_independence.level !== 'T0_official_binary_only'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['trust_independence', 'level'],
        message: 'current verifier version is pinned to T0',
      });
    }
    const expectedTargets = [
      'A3_external',
      'A4_external',
      'cross_org_untrusted',
    ] as const;
    for (const [index, target] of expectedTargets.entries()) {
      const gate = report.production_gates[index];
      if (gate?.target !== target) {
        context.addIssue({
          code: 'custom',
          path: ['production_gates', index, 'target'],
          message: `must be ${target}`,
        });
      }
      if (gate?.eligible === true) {
        context.addIssue({
          code: 'custom',
          path: ['production_gates', index, 'eligible'],
          message: 'cannot be true while independent review is none',
        });
      }
    }
  });

export const StoredSealVerificationSchema = z
  .object({
    protocol: z.literal(STORED_SEAL_VERIFICATION_PROTOCOL),
    verification_id: OpaqueIdSchema,
    authority_event_id: OpaqueIdSchema,
    proposal_id: OpaqueIdSchema,
    workspace_id: OpaqueIdSchema,
    project_id: OpaqueIdSchema,
    bundle: SealBundleSchema,
    bundle_digest: DigestSchema,
    trust_store: TrustStoreSchema,
    trust_store_id: OpaqueIdSchema,
    trust_store_digest: DigestSchema,
    verification_context: z
      .object({
        expected_audience: boundedString(256),
        expected_purpose: boundedString(512),
        expected_nonce: OpaqueIdSchema,
        verified_at: CanonicalTimestampSchema,
        non_equivocation_input: NonEquivocationVerificationInputSchema,
      })
      .strict(),
    report: VerifierReportSchema,
    imported_by: OpaqueIdSchema,
    prepared_at: CanonicalTimestampSchema,
  })
  .strict();

export type CanonicalClaim = z.infer<typeof CanonicalClaimSchema>;
export type ClaimRecord = z.infer<typeof ClaimRecordSchema>;
export type ClaimType = z.infer<typeof ClaimTypeSchema>;
export type SignerRole = z.infer<typeof SignerRoleSchema>;
export type SignerPolicy = z.infer<typeof SignerPolicySchema>;
export type SignatureEvidence = z.infer<typeof SignatureEvidenceSchema>;
export type UnsignedSignatureEvidence = z.infer<
  typeof UnsignedSignatureEvidenceSchema
>;
export type TrustKey = z.infer<typeof TrustKeySchema>;
export type TrustStore = z.infer<typeof TrustStoreSchema>;
export type NonEquivocationLevel = z.infer<
  typeof NonEquivocationLevelSchema
>;
export type DefectAssuranceLevel = z.infer<typeof DefectAssuranceLevelSchema>;
export type TrustIndependenceLevel = z.infer<
  typeof TrustIndependenceLevelSchema
>;
export type IndependentCryptoReviewLevel = z.infer<
  typeof IndependentCryptoReviewLevelSchema
>;
export type CheckpointLifecycleState = z.infer<
  typeof CheckpointLifecycleStateSchema
>;
export type WorkCheckpoint = z.infer<typeof WorkCheckpointSchema>;
export type CheckpointRecord = z.infer<typeof CheckpointRecordSchema>;
export type InclusionProof = z.infer<typeof InclusionProofSchema>;
export type ConsistencyProof = z.infer<typeof ConsistencyProofSchema>;
export type TransparencyReceiptPayload = z.infer<
  typeof TransparencyReceiptPayloadSchema
>;
export type SignedTransparencyReceipt = z.infer<
  typeof SignedTransparencyReceiptSchema
>;
export type StatusSnapshotPayload = z.infer<typeof StatusSnapshotPayloadSchema>;
export type SignedStatusSnapshot = z.infer<typeof SignedStatusSnapshotSchema>;
export type NonEquivocationPolicy = z.infer<
  typeof NonEquivocationPolicySchema
>;
export type NonEquivocationReceiptPayload = z.infer<
  typeof NonEquivocationReceiptPayloadSchema
>;
export type SignedNonEquivocationReceipt = z.infer<
  typeof SignedNonEquivocationReceiptSchema
>;
export type NonEquivocationVerificationInput = z.infer<
  typeof NonEquivocationVerificationInputSchema
>;
export type AssuranceProgram = z.infer<typeof AssuranceProgramSchema>;
export type NonEquivocationAssessment = z.infer<
  typeof NonEquivocationAssessmentSchema
>;
export type DefectAssuranceAssessment = z.infer<
  typeof DefectAssuranceAssessmentSchema
>;
export type TrustIndependenceAssessment = z.infer<
  typeof TrustIndependenceAssessmentSchema
>;
export type ProductionGateAssessment = z.infer<
  typeof ProductionGateAssessmentSchema
>;
export type AudienceBinding = z.infer<typeof AudienceBindingSchema>;
export type MetadataLeakageReport = z.infer<typeof MetadataLeakageReportSchema>;
export type BundlePayload = z.infer<typeof BundlePayloadSchema>;
export type BundleManifest = z.infer<typeof BundleManifestSchema>;
export type SealBundle = z.infer<typeof SealBundleSchema>;
export type AssuranceLevel = z.infer<typeof AssuranceLevelSchema>;
export type VerifierCheckRecord = z.infer<typeof VerifierCheckSchema>;
export type VerifierReportRecord = z.infer<typeof VerifierReportSchema>;
export type StoredSealVerification = z.infer<
  typeof StoredSealVerificationSchema
>;
