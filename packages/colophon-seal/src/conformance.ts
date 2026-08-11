import { assertPlainJsonData, cloneAndFreezeJson, type JsonValue } from '@continuum/memory-kernel';
import { z } from 'zod';

import {
  REJECT_COVERAGE_MATRIX_PROTOCOL,
  VECTOR_MANIFEST_PROTOCOL,
  VECTOR_PROVENANCE_CLASSES,
} from './constants.js';
import { canonicalObjectDigest, compareCanonicalStrings, type Sha256Digest } from './encoding.js';

const bounded = (maximum: number) => z.string().min(1).max(maximum);
const OpaqueId = bounded(160).regex(/^[A-Za-z0-9][A-Za-z0-9._~-]*$/u);
const RuleId = bounded(96).regex(/^[A-Z][A-Z0-9-]*$/u);
const FileReference = bounded(512).refine(
  (value) => !value.startsWith('/') && !value.includes('..') && !value.includes('\\'),
  'must be a repository-relative forward-slash path',
);
const JsonData = z.custom<JsonValue>((value) => {
  try {
    assertPlainJsonData(value);
    return true;
  } catch {
    return false;
  }
});
const sortedUnique = (values: readonly string[], context: z.core.$RefinementCtx) => {
  for (let index = 1; index < values.length; index += 1) {
    if (values[index - 1]! >= values[index]!) {
      context.addIssue({ code: 'custom', message: 'must be strictly sorted and unique' });
      return;
    }
  }
};

export const CONFORMANCE_DEFINING_PROVENANCE = Object.freeze([
  'normative_spec_vector',
  'independent_oracle_vector',
  'adversarial_reject_vector',
] as const);

export const REQUIRED_REJECT_RULE_IDS = Object.freeze([
  'CSE-ANCHOR-001',
  'CSE-AUDIENCE-001',
  'CSE-BUNDLE-001',
  'CSE-CHECKPOINT-001',
  'CSE-COMMIT-001',
  'CSE-DISAGREE-001',
  'CSE-ENCODING-001',
  'CSE-ENCODING-002',
  'CSE-LEAKAGE-001',
  'CSE-MERKLE-001',
  'CSE-NEQ-001',
  'CSE-NONCLAIM-001',
  'CSE-POLICY-001',
  'CSE-PROOF-GENERATION-001',
  'CSE-PROOF-VERIFICATION-001',
  'CSE-SIGNATURE-001',
  'CSE-STATUS-001',
  'CSE-SUPERSESSION-001',
  'CSE-TRUST-001',
] as const);

export const ConformanceVectorSchema = z
  .object({
    vector_id: OpaqueId,
    provenance: z.enum(VECTOR_PROVENANCE_CLASSES),
    conformance_defining: z.boolean(),
    target: z.enum([
      'canonical_bytes',
      'content_commitment',
      'merkle_root',
      'inclusion_proof',
      'checkpoint_link',
      'supersession_state',
      'bundle_verifier',
      'non_equivocation',
      'verifier_disagreement',
    ]),
    expected_disposition: z.enum(['accept', 'reject']),
    expected_error_code: bounded(96).nullable(),
    rule_ids: z.array(RuleId).min(1).max(16).superRefine(sortedUnique),
    input: JsonData,
    expected_output: JsonData.nullable(),
    source_note: bounded(1_024),
  })
  .strict()
  .superRefine((vector, context) => {
    const definesConformance = (
      CONFORMANCE_DEFINING_PROVENANCE as readonly string[]
    ).includes(vector.provenance);
    if (vector.conformance_defining !== definesConformance) {
      context.addIssue({
        code: 'custom',
        path: ['conformance_defining'],
        message: 'must be derived exclusively from the provenance class',
      });
    }
    if (
      vector.expected_disposition === 'reject' &&
      vector.expected_error_code === null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['expected_error_code'],
        message: 'is required for reject vectors',
      });
    }
  });

export const ConformanceVectorManifestSchema = z
  .object({
    protocol: z.literal(VECTOR_MANIFEST_PROTOCOL),
    profile_version: z.literal('0.2'),
    generated_at: z.string().datetime({ offset: true }),
    conformance_rule:
      z.literal('only_normative_oracle_and_adversarial_vectors_define_conformance'),
    vectors: z.array(ConformanceVectorSchema).min(1).max(512),
  })
  .strict()
  .superRefine((manifest, context) => {
    sortedUnique(
      manifest.vectors.map((vector) => vector.vector_id),
      context,
    );
  });

export const RejectCoverageRowSchema = z
  .object({
    rule_id: RuleId,
    protected_surface: z.enum([
      'producer_encoding',
      'commitment_construction',
      'proof_generation',
      'proof_verification',
      'bundle_verification',
      'checkpoint_lifecycle',
      'supersession_state',
      'non_equivocation',
      'verifier_disagreement',
    ]),
    reject_vector_ids: z.array(OpaqueId).min(1).max(64).superRefine(sortedUnique),
    test_references: z.array(FileReference).min(1).max(32).superRefine(sortedUnique),
    closure_status: z.literal('covered'),
    residual_risk: bounded(1_024),
  })
  .strict();

export const RejectCoverageMatrixSchema = z
  .object({
    protocol: z.literal(REJECT_COVERAGE_MATRIX_PROTOCOL),
    profile_version: z.literal('0.2'),
    completeness_rule: z.literal('exact_required_rule_set_with_conformance_reject_vectors'),
    rows: z.array(RejectCoverageRowSchema).min(1).max(256),
  })
  .strict()
  .superRefine((matrix, context) => {
    sortedUnique(
      matrix.rows.map((row) => row.rule_id),
      context,
    );
  });

export type ConformanceVectorManifest = z.infer<typeof ConformanceVectorManifestSchema>;
export type RejectCoverageMatrix = z.infer<typeof RejectCoverageMatrixSchema>;

export const assertRejectCoverageComplete = (input: {
  readonly manifest: unknown;
  readonly matrix: unknown;
}): {
  readonly manifest: ConformanceVectorManifest;
  readonly matrix: RejectCoverageMatrix;
} => {
  const manifest = ConformanceVectorManifestSchema.parse(input.manifest);
  const matrix = RejectCoverageMatrixSchema.parse(input.matrix);
  const actualRules = matrix.rows.map((row) => row.rule_id);
  if (
    actualRules.join('\0') !==
    [...REQUIRED_REJECT_RULE_IDS].sort(compareCanonicalStrings).join('\0')
  ) {
    throw new Error('REJECT_MATRIX_REQUIRED_RULE_SET_MISMATCH');
  }
  const vectors = new Map(
    manifest.vectors.map((vector) => [vector.vector_id, vector] as const),
  );
  for (const row of matrix.rows) {
    for (const vectorId of row.reject_vector_ids) {
      const vector = vectors.get(vectorId);
      if (
        vector === undefined ||
        vector.expected_disposition !== 'reject' ||
        !vector.conformance_defining ||
        !vector.rule_ids.includes(row.rule_id)
      ) {
        throw new Error(`REJECT_MATRIX_VECTOR_REFERENCE_INVALID: ${row.rule_id}/${vectorId}`);
      }
    }
  }
  return cloneAndFreezeJson({ manifest, matrix }) as {
    readonly manifest: ConformanceVectorManifest;
    readonly matrix: RejectCoverageMatrix;
  };
};

export const conformanceCorpusDigest = (input: {
  readonly manifest: unknown;
  readonly matrix: unknown;
}): Sha256Digest => {
  const checked = assertRejectCoverageComplete(input);
  return canonicalObjectDigest('continuum.colophon.conformance-corpus.v1', {
    manifest: checked.manifest,
    reject_coverage_matrix: checked.matrix,
  });
};
