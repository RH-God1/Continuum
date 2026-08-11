import {
  CanonicalTimestampSchema,
  ConflictResolutionActionSchema,
  EvidenceBindingSchema,
  MemoryConflictSchema,
  MemoryIdSchema,
  MemoryProposalSchema,
  MemoryRecordSchema,
  MemoryScopePathSchema,
  NullableRationaleSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  SourceEventSchema,
  SourceTypeSchema,
  ServiceIdSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  type ConflictResolutionOutcome,
  type EvidenceBinding,
  type MemoryConflict,
  type MemoryProposal,
  type MemoryRecord,
  type SourceEvent,
} from '@continuum/contracts';
import { cloneAndFreezeJson, type JsonValue } from '@continuum/memory-kernel';
import {
  MindsAuditRecordSchema,
  MindsInvocationReceiptSchema,
  type MindsAuditRecord,
} from '@continuum/minds-adapter';
import { z } from 'zod';

export const CaptureSourceInputSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    sourceType: SourceTypeSchema,
    authorId: z.union([UserIdSchema, ServiceIdSchema]),
    rawText: z.string().min(1).max(100_000),
    occurredAt: CanonicalTimestampSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.createdAt < value.occurredAt) {
      context.addIssue({
        code: 'custom',
        path: ['createdAt'],
        message: 'createdAt cannot precede occurredAt',
      });
    }
  });

export const ReviewMemoryInputSchema = z
  .object({
    requestId: RequestIdSchema,
    memoryId: MemoryIdSchema,
    expectedVersion: z.number().int().positive(),
    action: z.enum(['APPROVE', 'REJECT', 'RETRACT']),
    decidedBy: UserIdSchema,
    decidedAt: CanonicalTimestampSchema,
    rationale: NullableRationaleSchema,
  })
  .strict();

export const ConflictCorrectionInputSchema = z
  .object({
    statement: z.string().min(1).max(8_000),
    scopePath: MemoryScopePathSchema.optional(),
  })
  .strict();

export const ResolveConflictsInputSchema = z
  .object({
    requestId: RequestIdSchema,
    memoryId: MemoryIdSchema,
    expectedVersion: z.number().int().positive(),
    action: ConflictResolutionActionSchema,
    decidedBy: UserIdSchema,
    decidedAt: CanonicalTimestampSchema,
    rationale: NullableRationaleSchema,
    correction: ConflictCorrectionInputSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const needsCorrection =
      value.action === 'MERGE_INTO_NEW' || value.action === 'SPLIT_SCOPE';
    if (needsCorrection !== (value.correction !== undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['correction'],
        message:
          'a human correction is required exactly for MERGE_INTO_NEW and SPLIT_SCOPE',
      });
    }
    if (
      value.action === 'SPLIT_SCOPE' &&
      value.correction !== undefined &&
      value.correction.scopePath === undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['correction', 'scopePath'],
        message: 'SPLIT_SCOPE requires an explicit narrower scopePath',
      });
    }
  });

export interface CaptureExtractionResult {
  readonly proposal: unknown;
  readonly receipt: unknown;
  readonly completedAudit: unknown;
  readonly replyFingerprint: string;
  readonly completedAt: string;
}

export interface CaptureMemoryExtractor {
  extract(source: SourceEvent): Promise<CaptureExtractionResult>;
}

export interface MemoryReviewItem {
  readonly memory: MemoryRecord;
  readonly source: SourceEvent;
  readonly evidence: readonly EvidenceBinding[];
  readonly unresolvedConflicts: readonly MemoryConflict[];
}

export interface ConflictResolutionResult {
  readonly outcome: ConflictResolutionOutcome;
  readonly proposed: MemoryReviewItem;
  readonly replacement: MemoryReviewItem | null;
  readonly conflicts: readonly MemoryConflict[];
}

export interface CaptureToMemoryResult {
  readonly source: SourceEvent;
  readonly memories: readonly MemoryReviewItem[];
  readonly replyFingerprint: string;
  readonly extractionDisposition: 'new' | 'recovered';
}

export type CaptureSourceInput = z.infer<typeof CaptureSourceInputSchema>;
export type ReviewMemoryInput = z.infer<typeof ReviewMemoryInputSchema>;
export type ConflictCorrectionInput = z.infer<
  typeof ConflictCorrectionInputSchema
>;
export type ResolveConflictsInput = z.infer<typeof ResolveConflictsInputSchema>;

export const parseCaptureExtraction = (
  raw: CaptureExtractionResult,
): {
  readonly proposal: MemoryProposal;
  readonly receipt: JsonValue;
  readonly completedAudit: MindsAuditRecord;
  readonly replyFingerprint: string;
  readonly completedAt: string;
} => {
  const proposal = MemoryProposalSchema.parse(raw.proposal);
  const parsedReceipt = MindsInvocationReceiptSchema.parse(raw.receipt);
  const completedAudit = MindsAuditRecordSchema.parse(raw.completedAudit);
  const replyFingerprint = Sha256DigestSchema.parse(raw.replyFingerprint);
  const completedAt = CanonicalTimestampSchema.parse(raw.completedAt);
  if (
    parsedReceipt.task !== 'capture' ||
    parsedReceipt.replyFingerprint !== replyFingerprint ||
    parsedReceipt.completedAt !== completedAt
  ) {
    throw new Error('capture extraction metadata does not match its receipt');
  }
  if (
    completedAudit.phase !== 'COMPLETED' ||
    completedAudit.task !== 'capture' ||
    completedAudit.interactionId !== parsedReceipt.interactionId ||
    completedAudit.alias !== parsedReceipt.alias ||
    completedAudit.requestSha256 !== parsedReceipt.requestSha256 ||
    completedAudit.replySha256 !== parsedReceipt.replySha256 ||
    completedAudit.replyFingerprint !== replyFingerprint ||
    completedAudit.deliveryPath !== parsedReceipt.deliveryPath ||
    completedAudit.occurredAt !== completedAt
  ) {
    throw new Error(
      'capture completion audit does not match its invocation receipt',
    );
  }
  return Object.freeze({
    proposal,
    receipt: cloneAndFreezeJson(parsedReceipt) as JsonValue,
    completedAudit: cloneAndFreezeJson(completedAudit) as MindsAuditRecord,
    replyFingerprint,
    completedAt,
  });
};

/**
 * Re-validates a validated_extractions row on the recovery path. The row was
 * committed atomically with its completion audit, so no audit re-parse is
 * required here; the storage layer re-verifies the pairing at every open.
 */
export const parseCachedCaptureExtraction = (cached: {
  readonly proposal: unknown;
  readonly receipt: unknown;
  readonly replyFingerprint: string;
  readonly createdAt: string;
}): {
  readonly proposal: MemoryProposal;
  readonly replyFingerprint: string;
  readonly completedAt: string;
} => {
  const proposal = MemoryProposalSchema.parse(cached.proposal);
  const receipt = MindsInvocationReceiptSchema.parse(cached.receipt);
  const replyFingerprint = Sha256DigestSchema.parse(cached.replyFingerprint);
  const completedAt = CanonicalTimestampSchema.parse(cached.createdAt);
  if (
    receipt.task !== 'capture' ||
    receipt.replyFingerprint !== replyFingerprint ||
    receipt.completedAt !== completedAt
  ) {
    throw new Error('cached capture extraction does not match its receipt');
  }
  return Object.freeze({ proposal, replyFingerprint, completedAt });
};

export const parseReviewItem = (raw: MemoryReviewItem): MemoryReviewItem =>
  cloneAndFreezeJson({
    memory: MemoryRecordSchema.parse(raw.memory),
    source: SourceEventSchema.parse(raw.source),
    evidence: raw.evidence.map((entry) => EvidenceBindingSchema.parse(entry)),
    unresolvedConflicts: raw.unresolvedConflicts.map((entry) =>
      MemoryConflictSchema.parse(entry),
    ),
  }) as unknown as MemoryReviewItem;
