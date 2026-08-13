import { z } from 'zod';

import {
  BoundedTextSchema,
  CanonicalTimestampSchema,
  ConflictIdSchema,
  GroundedContextReceiptIdSchema,
  InteractionIdSchema,
  MemoryIdSchema,
  MemoryScopePathSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  SourceEventIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';
import { MemoryTypeSchema } from './memory.js';

const uniqueMemoryIds = z
  .array(MemoryIdSchema)
  .max(256)
  .superRefine((values, context) => {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: 'custom', message: 'memory IDs must be unique' });
    }
  });

const uniqueSourceIds = z
  .array(SourceEventIdSchema)
  .min(1)
  .max(32)
  .superRefine((values, context) => {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: 'custom', message: 'source IDs must be unique' });
    }
  });

export const GroundedMemoryReferenceSchema = z
  .object({
    memoryId: MemoryIdSchema,
    version: z.number().int().positive(),
    type: MemoryTypeSchema.exclude(['simulation']),
    canonicalClaim: BoundedTextSchema,
    scopePath: MemoryScopePathSchema,
    memoryDigest: Sha256DigestSchema,
    sourceEventIds: uniqueSourceIds,
  })
  .strict();

export const UnresolvedConflictContextSchema = z
  .object({
    conflictId: ConflictIdSchema,
    existingMemoryId: MemoryIdSchema,
    proposedMemoryId: MemoryIdSchema,
    summary: BoundedTextSchema,
  })
  .strict();

export const ContextNonceSchema = z.string().regex(/^[0-9a-f]{16}$/u);

export const RecallExclusionReasonSchema = z.enum([
  'integrity_not_verified',
  'status_not_active',
  'not_human_approved',
  'simulation',
  'not_yet_valid',
  'expired',
  'scope_mismatch',
  'evidence_incomplete',
  'evidence_overflow',
]);

export const RecallExclusionEntrySchema = z
  .object({
    reason: RecallExclusionReasonSchema,
    count: z.number().int().positive(),
  })
  .strict();

export const GroundedAnswerOriginSchema = z.enum([
  'mind',
  'mind_abstention',
  'local_abstention',
]);

export const GROUNDED_SELECTION_POLICY =
  'continuum.grounded-selection.scope-depth-then-memory-id.v1' as const;

/**
 * Selection identity for receipts produced by the durable Minds task path,
 * where the disclosed context is the exact user-confirmed egress selection
 * rather than the local recall walk. A receipt must name the policy that
 * actually chose its memories; reusing the recall literal here would forge
 * a selection that never ran.
 */
export const GROUNDED_TASK_SELECTION_POLICY =
  'continuum.grounded-selection.confirmed-minds-task.v1' as const;

export const GroundedMemoryContextSchema = z
  .object({
    protocol: z.literal('continuum.grounded-context.v1'),
    workspaceId: WorkspaceIdSchema,
    contextNonce: ContextNonceSchema,
    question: BoundedTextSchema,
    scopePath: MemoryScopePathSchema,
    activeMemories: z.array(GroundedMemoryReferenceSchema).max(256),
    unresolvedConflicts: z.array(UnresolvedConflictContextSchema).max(128),
    prohibitedMemoryIds: uniqueMemoryIds,
  })
  .strict()
  .superRefine((value, context) => {
    const ids = value.activeMemories.map((entry) => entry.memoryId);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: 'custom',
        path: ['activeMemories'],
        message: 'active memory context IDs must be unique',
      });
    }
  });

export const GroundedAnswerSchema = z
  .object({
    protocol: z.literal('continuum.grounded-answer.v1'),
    contextNonce: ContextNonceSchema,
    answer: BoundedTextSchema,
    usedMemoryIds: uniqueMemoryIds,
    uncertainty: z.enum(['none', 'partial', 'high']),
    unsupportedClaims: z.array(BoundedTextSchema).max(64),
  })
  .strict();

export const GroundedContextReceiptSchema = z
  .object({
    protocol: z.literal('continuum.grounded-context-receipt.v1'),
    receiptId: GroundedContextReceiptIdSchema,
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    scopePath: MemoryScopePathSchema,
    askedAt: CanonicalTimestampSchema,
    contextNonce: ContextNonceSchema,
    questionSha256: Sha256DigestSchema,
    contextSha256: Sha256DigestSchema,
    answerSha256: Sha256DigestSchema,
    answerOrigin: GroundedAnswerOriginSchema,
    interactionId: InteractionIdSchema.nullable(),
    replyFingerprint: Sha256DigestSchema.nullable(),
    aliasHistoryFingerprintBefore: z.string().min(1).max(256).nullable(),
    journalSequence: z.number().int().nonnegative(),
    journalHeadDigest: Sha256DigestSchema,
    eligibleMemoryCount: z.number().int().nonnegative(),
    selectionPolicy: z.enum([
      GROUNDED_SELECTION_POLICY,
      GROUNDED_TASK_SELECTION_POLICY,
    ]),
    exclusionSummary: z.array(RecallExclusionEntrySchema).max(16),
    activeMemoryVersions: z
      .array(
        z
          .object({
            memoryId: MemoryIdSchema,
            version: z.number().int().positive(),
            memoryDigest: Sha256DigestSchema,
          })
          .strict(),
      )
      .max(256),
    prohibitedMemoryIds: uniqueMemoryIds,
    unresolvedConflictIds: z.array(ConflictIdSchema).max(128),
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (path: string, message: string): void => {
      context.addIssue({ code: 'custom', path: [path], message });
    };
    const memoryIds = value.activeMemoryVersions.map((entry) => entry.memoryId);
    if (new Set(memoryIds).size !== memoryIds.length) {
      issue('activeMemoryVersions', 'receipt memory IDs must be unique');
    }
    if (
      new Set(value.unresolvedConflictIds).size !==
      value.unresolvedConflictIds.length
    ) {
      issue('unresolvedConflictIds', 'receipt conflict IDs must be unique');
    }
    const reasons = value.exclusionSummary.map((entry) => entry.reason);
    if (new Set(reasons).size !== reasons.length) {
      issue('exclusionSummary', 'exclusion reasons must be unique');
    }
    const isLocal = value.answerOrigin === 'local_abstention';
    if (
      isLocal !== (value.interactionId === null) ||
      isLocal !== (value.replyFingerprint === null)
    ) {
      issue(
        'answerOrigin',
        'exactly the local abstention origin must lack interaction and fingerprint',
      );
    }
    if (isLocal && value.aliasHistoryFingerprintBefore !== null) {
      issue(
        'aliasHistoryFingerprintBefore',
        'a local abstention never observed the Minds thread',
      );
    }
    if (isLocal && value.activeMemoryVersions.length > 0) {
      issue(
        'activeMemoryVersions',
        'a local abstention receipt cannot carry context memories',
      );
    }
    if (value.activeMemoryVersions.length > value.eligibleMemoryCount) {
      issue(
        'eligibleMemoryCount',
        'included memories cannot exceed the eligible count',
      );
    }
  });

export type GroundedMemoryReference = z.infer<
  typeof GroundedMemoryReferenceSchema
>;
export type GroundedMemoryContext = z.infer<typeof GroundedMemoryContextSchema>;
export type GroundedAnswer = z.infer<typeof GroundedAnswerSchema>;
export type GroundedAnswerOrigin = z.infer<typeof GroundedAnswerOriginSchema>;
export type RecallExclusionReasonValue = z.infer<
  typeof RecallExclusionReasonSchema
>;
export type RecallExclusionEntry = z.infer<typeof RecallExclusionEntrySchema>;
export type GroundedContextReceipt = z.infer<
  typeof GroundedContextReceiptSchema
>;
