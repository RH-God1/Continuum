import { z } from 'zod';

import {
  BoundedTextSchema,
  CanonicalTimestampSchema,
  InteractionIdSchema,
  MemoryIdSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  TrustLensExplanationIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';

/**
 * Cross-system wire contracts for the Personal Trust Lens path.
 *
 * The public Bazaar package owns catalog normalization and the deterministic
 * Candidate Capability Report. These contracts describe the smaller,
 * explicitly approved projection that may be sent to a Mind and the result
 * that may be persisted. A Mind explanation is commentary over these facts;
 * it is never the report, an equip decision, or authoritative memory.
 */

export const TrustLensBazaarKindSchema = z.enum(['app', 'skill']);
export const TrustLensEvidenceKindSchema = z.enum([
  'observed',
  'inferred',
  'unknown',
]);
export const TrustLensCapabilityDimensionSchema = z.enum([
  'read',
  'write',
  'delete',
  'communicate',
  'financial',
  'authority',
]);
export const TrustLensExposureLevelSchema = z.enum([
  'none_observed',
  'low',
  'medium',
  'high',
  'unknown',
]);
export const TrustLensBlastRadiusSchema = z.enum([
  'local',
  'personal',
  'team',
  'public',
  'financial',
  'account_wide',
  'unknown',
]);
export const TrustLensSignalTypeSchema = z.enum([
  'name_capability_mismatch',
  'declared_observed_scope_mismatch',
  'sensitive_action',
  'external_side_effect',
  'source_transparency',
  'incomplete_evidence',
]);
export const TrustLensSignalFindingSchema = z.enum([
  'detected',
  'not_detected',
  'indeterminate',
]);
export const TrustLensExposureLabelSchema = z.enum([
  'LIMITED_OBSERVED_CAPABILITY_SURFACE',
  'MATERIAL_OBSERVED_CAPABILITY_SURFACE',
  'BROAD_OBSERVED_CAPABILITY_SURFACE',
  'INDETERMINATE',
]);

const BazaarIdentifierSchema = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u);
const EvidenceIdSchema = z.string().min(1).max(128);
const ContextFactIdSchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^ctx\.(?:memory|operator)\.[A-Za-z0-9._:-]+$/u);

const uniqueArray = <T extends z.ZodType>(schema: T, maximum: number) =>
  z
    .array(schema)
    .max(maximum)
    .superRefine((values, context) => {
      if (new Set(values as readonly unknown[]).size !== values.length) {
        context.addIssue({ code: 'custom', message: 'identifiers must be unique' });
      }
    });

const EvidenceIdListSchema = uniqueArray(EvidenceIdSchema, 2_048);
const ContextFactIdListSchema = uniqueArray(ContextFactIdSchema, 64);

export const PersonalTrustLensEvidenceSchema = z
  .object({
    id: EvidenceIdSchema,
    kind: TrustLensEvidenceKindSchema,
    statement: z.string().min(1).max(16_000),
    sourceField: z.string().min(1).max(512),
    toolName: z.string().min(1).max(512).nullable(),
  })
  .strict();

export const PersonalTrustLensContextFactSchema = z
  .object({
    contextId: ContextFactIdSchema,
    sourceKind: z.enum(['active_memory', 'operator_statement']),
    sourceId: MemoryIdSchema.nullable(),
    statement: BoundedTextSchema,
    sourceDigest: Sha256DigestSchema.nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    const isMemory = value.sourceKind === 'active_memory';
    if (
      isMemory !== (value.sourceId !== null) ||
      isMemory !== (value.sourceDigest !== null)
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'exactly an active-memory context fact must carry a memory ID and digest',
      });
    }
    if (
      isMemory !== value.contextId.startsWith('ctx.memory.') ||
      (!isMemory && !value.contextId.startsWith('ctx.operator.'))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['contextId'],
        message: 'context fact ID prefix must match its source kind',
      });
    }
  });

export const PersonalTrustLensContextSchema = z
  .object({
    protocol: z.literal('continuum.personal-trust-lens-context.v1'),
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    question: BoundedTextSchema,
    reportSha256: Sha256DigestSchema,
    candidate: z
      .object({
        kind: TrustLensBazaarKindSchema,
        id: BazaarIdentifierSchema,
        name: z.string().min(1).max(300),
        provider: z.string().min(1).max(300).nullable(),
        version: z.string().min(1).max(300).nullable(),
        observableSurfaceFingerprint: Sha256DigestSchema,
      })
      .strict(),
    evidenceCompleteness: z.enum(['limited', 'partial']),
    assessment: z
      .object({
        label: TrustLensExposureLabelSchema,
        summary: z.string().min(1).max(16_000),
      })
      .strict(),
    capabilityExposure: z
      .array(
        z
          .object({
            dimension: TrustLensCapabilityDimensionSchema,
            level: TrustLensExposureLevelSchema,
            basis: TrustLensEvidenceKindSchema,
            summary: z.string().min(1).max(16_000),
            evidenceIds: EvidenceIdListSchema,
          })
          .strict(),
      )
      .length(6),
    blastRadius: z
      .array(
        z
          .object({
            radius: TrustLensBlastRadiusSchema,
            basis: TrustLensEvidenceKindSchema,
            summary: z.string().min(1).max(16_000),
            evidenceIds: EvidenceIdListSchema,
          })
          .strict(),
      )
      .max(7),
    signals: z
      .array(
        z
          .object({
            type: TrustLensSignalTypeSchema,
            finding: TrustLensSignalFindingSchema,
            summary: z.string().min(1).max(16_000),
            evidenceIds: EvidenceIdListSchema,
          })
          .strict(),
      )
      .max(6),
    evidence: z
      .object({
        observed: z.array(PersonalTrustLensEvidenceSchema).max(2_048),
        inferred: z.array(PersonalTrustLensEvidenceSchema).max(2_048),
        unknown: z.array(PersonalTrustLensEvidenceSchema).max(2_048),
      })
      .strict(),
    approvedContext: z.array(PersonalTrustLensContextFactSchema).max(64),
    preparedAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const dimensions = value.capabilityExposure.map((entry) => entry.dimension);
    if (new Set(dimensions).size !== 6) {
      context.addIssue({
        code: 'custom',
        path: ['capabilityExposure'],
        message: 'the six capability dimensions must each appear exactly once',
      });
    }
    const evidenceIds = [
      ...value.evidence.observed,
      ...value.evidence.inferred,
      ...value.evidence.unknown,
    ].map((entry) => entry.id);
    const availableEvidence = new Set(evidenceIds);
    if (availableEvidence.size !== evidenceIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['evidence'],
        message: 'evidence IDs must be unique across all evidence classes',
      });
    }
    const cited = [
      ...value.capabilityExposure.flatMap((entry) => entry.evidenceIds),
      ...value.blastRadius.flatMap((entry) => entry.evidenceIds),
      ...value.signals.flatMap((entry) => entry.evidenceIds),
    ];
    if (cited.some((id) => !availableEvidence.has(id))) {
      context.addIssue({
        code: 'custom',
        path: ['evidence'],
        message: 'every deterministic finding must cite supplied evidence',
      });
    }
    const contextIds = value.approvedContext.map((entry) => entry.contextId);
    if (new Set(contextIds).size !== contextIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['approvedContext'],
        message: 'approved context IDs must be unique',
      });
    }
  });

export const PersonalTrustLensExplanationPointSchema = z
  .object({
    text: BoundedTextSchema,
    evidenceIds: EvidenceIdListSchema,
    contextIds: ContextFactIdListSchema,
  })
  .strict();

export const PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY =
  'This explanation does not alter the deterministic Candidate Capability Report or make an equip decision.' as const;

export const PersonalTrustLensExplanationSchema = z
  .object({
    protocol: z.literal('continuum.personal-trust-lens-explanation.v1'),
    candidateId: BazaarIdentifierSchema,
    candidateFingerprint: Sha256DigestSchema,
    summary: BoundedTextSchema,
    fit: z.enum([
      'good_fit',
      'conditional_fit',
      'poor_fit',
      'insufficient_context',
    ]),
    recommendation: z.enum([
      'consider_equipping',
      'equip_only_with_conditions',
      'do_not_equip_yet',
      'need_more_information',
    ]),
    benefits: z.array(PersonalTrustLensExplanationPointSchema).max(16),
    concerns: z.array(PersonalTrustLensExplanationPointSchema).max(16),
    conditions: z.array(PersonalTrustLensExplanationPointSchema).max(16),
    unknowns: z.array(PersonalTrustLensExplanationPointSchema).max(16),
    uncertainty: z.enum(['none', 'partial', 'high']),
    boundary: z.literal(PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY),
  })
  .strict();

/**
 * Binding validation between an explanation and the exact context that was
 * (or will be) sent to the Mind. This is the single authority for the rule;
 * the live adapter task and the completion-unknown settlement path must both
 * call it rather than restating it.
 */
export const validatePersonalTrustLensExplanationBinding = (
  context: z.infer<typeof PersonalTrustLensContextSchema>,
  explanation: z.infer<typeof PersonalTrustLensExplanationSchema>,
): void => {
  if (
    explanation.candidateId !== context.candidate.id ||
    explanation.candidateFingerprint !==
      context.candidate.observableSurfaceFingerprint
  ) {
    throw new Error(
      'personal Trust Lens explanation names a different candidate surface',
    );
  }
  const evidenceIds = new Set(
    [
      ...context.evidence.observed,
      ...context.evidence.inferred,
      ...context.evidence.unknown,
    ].map((entry) => entry.id),
  );
  const contextIds = new Set(
    context.approvedContext.map((entry) => entry.contextId),
  );
  const points = [
    ...explanation.benefits,
    ...explanation.concerns,
    ...explanation.conditions,
    ...explanation.unknowns,
  ];
  if (
    points.some(
      (point) =>
        point.evidenceIds.some((id) => !evidenceIds.has(id)) ||
        point.contextIds.some((id) => !contextIds.has(id)),
    )
  ) {
    throw new Error(
      'personal Trust Lens explanation cites evidence or context outside the approved payload',
    );
  }
  if (
    evidenceIds.size > 0 &&
    !points.some((point) => point.evidenceIds.length > 0)
  ) {
    throw new Error(
      'personal Trust Lens explanation must cite supplied deterministic evidence',
    );
  }
  if (
    contextIds.size > 0 &&
    !points.some((point) => point.contextIds.length > 0)
  ) {
    throw new Error(
      'personal Trust Lens explanation must use at least one approved personal context fact',
    );
  }
};

export const PersonalTrustLensInvocationReceiptSchema = z
  .object({
    protocol: z.literal('continuum.minds-invocation-receipt.v1'),
    interactionId: InteractionIdSchema,
    task: z.literal('explanation'),
    alias: z.string().min(1).max(96),
    requestSha256: Sha256DigestSchema,
    replySha256: Sha256DigestSchema,
    replyFingerprint: Sha256DigestSchema,
    deliveryPath: z.enum(['wait_for_reply', 'history_recovery']),
    historyFingerprintBefore: z.string().min(1).max(256).nullable(),
    cognitionBalanceBefore: z.number().finite().nonnegative(),
    completedAt: CanonicalTimestampSchema,
  })
  .strict();

export const PersonalTrustLensExplanationReceiptSchema = z
  .object({
    protocol: z.literal('continuum.personal-trust-lens-receipt.v1'),
    explanationId: TrustLensExplanationIdSchema,
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    candidateKind: TrustLensBazaarKindSchema,
    candidateId: BazaarIdentifierSchema,
    candidateFingerprint: Sha256DigestSchema,
    reportSha256: Sha256DigestSchema,
    contextSha256: Sha256DigestSchema,
    explanationSha256: Sha256DigestSchema,
    interactionId: InteractionIdSchema,
    replyFingerprint: Sha256DigestSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict();

export const PersonalTrustLensExplanationRecordSchema = z
  .object({
    protocol: z.literal('continuum.personal-trust-lens-record.v1'),
    context: PersonalTrustLensContextSchema,
    explanation: PersonalTrustLensExplanationSchema,
    invocationReceipt: PersonalTrustLensInvocationReceiptSchema,
    receipt: PersonalTrustLensExplanationReceiptSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const receipt = value.receipt;
    if (
      receipt.requestId !== value.context.requestId ||
      receipt.workspaceId !== value.context.workspaceId ||
      receipt.candidateKind !== value.context.candidate.kind ||
      receipt.candidateId !== value.context.candidate.id ||
      receipt.candidateFingerprint !==
        value.context.candidate.observableSurfaceFingerprint ||
      receipt.reportSha256 !== value.context.reportSha256 ||
      receipt.candidateId !== value.explanation.candidateId ||
      receipt.candidateFingerprint !== value.explanation.candidateFingerprint ||
      receipt.interactionId !== value.invocationReceipt.interactionId ||
      receipt.replyFingerprint !== value.invocationReceipt.replyFingerprint ||
      receipt.createdAt !== value.invocationReceipt.completedAt
    ) {
      context.addIssue({
        code: 'custom',
        message: 'personal Trust Lens record is not internally bound',
      });
    }
  });

/**
 * v2: the durable Minds task settlement record. The legacy v1 record embeds
 * the full synchronous PersonalTrustLensContext; the task flow confirmed a
 * bounded disclosure instead (candidate identity plus the public-evidence
 * digest), and its receipt's contextSha256 equals the confirmed
 * Preparation's payloadSha256, binding the stored explanation to the exact
 * approved egress bytes without duplicating them.
 */
export const PersonalTrustLensTaskDisclosureSchema = z
  .object({
    candidateKind: TrustLensBazaarKindSchema,
    candidateId: BazaarIdentifierSchema,
    candidateFingerprint: Sha256DigestSchema,
    publicEvidenceSha256: Sha256DigestSchema,
  })
  .strict();

export const PersonalTrustLensTaskRecordSchema = z
  .object({
    protocol: z.literal('continuum.personal-trust-lens-record.v2'),
    disclosure: PersonalTrustLensTaskDisclosureSchema,
    explanation: PersonalTrustLensExplanationSchema,
    invocationReceipt: PersonalTrustLensInvocationReceiptSchema,
    receipt: PersonalTrustLensExplanationReceiptSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const receipt = value.receipt;
    if (
      receipt.candidateKind !== value.disclosure.candidateKind ||
      receipt.candidateId !== value.disclosure.candidateId ||
      receipt.candidateFingerprint !== value.disclosure.candidateFingerprint ||
      receipt.reportSha256 !== value.disclosure.publicEvidenceSha256 ||
      receipt.candidateId !== value.explanation.candidateId ||
      receipt.candidateFingerprint !== value.explanation.candidateFingerprint ||
      receipt.interactionId !== value.invocationReceipt.interactionId ||
      receipt.replyFingerprint !== value.invocationReceipt.replyFingerprint ||
      receipt.createdAt !== value.invocationReceipt.completedAt ||
      value.invocationReceipt.deliveryPath !== 'history_recovery'
    ) {
      context.addIssue({
        code: 'custom',
        message: 'personal Trust Lens task record is not internally bound',
      });
    }
  });

/** Every stored trust_lens_explanations row parses as exactly one of these. */
export const AnyPersonalTrustLensRecordSchema = z.union([
  PersonalTrustLensExplanationRecordSchema,
  PersonalTrustLensTaskRecordSchema,
]);

export type PersonalTrustLensContext = z.infer<
  typeof PersonalTrustLensContextSchema
>;
export type PersonalTrustLensContextFact = z.infer<
  typeof PersonalTrustLensContextFactSchema
>;
export type PersonalTrustLensExplanation = z.infer<
  typeof PersonalTrustLensExplanationSchema
>;
export type PersonalTrustLensExplanationReceipt = z.infer<
  typeof PersonalTrustLensExplanationReceiptSchema
>;
export type PersonalTrustLensExplanationRecord = z.infer<
  typeof PersonalTrustLensExplanationRecordSchema
>;
export type PersonalTrustLensTaskRecord = z.infer<
  typeof PersonalTrustLensTaskRecordSchema
>;
export type AnyPersonalTrustLensRecord = z.infer<
  typeof AnyPersonalTrustLensRecordSchema
>;
