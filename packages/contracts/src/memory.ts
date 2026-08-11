import { z } from 'zod';

import {
  BoundedLabelSchema,
  BoundedTextSchema,
  CanonicalTimestampSchema,
  ConflictIdSchema,
  ConflictKeySchema,
  MemoryIdSchema,
  MemoryScopePathSchema,
  NullableRationaleSchema,
  ServiceIdSchema,
  Sha256DigestSchema,
  SourceEventIdSchema,
  UserIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';

export const MemoryTypeSchema = z.enum([
  'decision',
  'preference',
  'constraint',
  'commitment',
  'project_state',
  'design_rationale',
  'method',
  'mistake',
  'simulation',
]);

export const MemoryStatusSchema = z.enum([
  'proposed',
  'evidence_bound',
  'pending_review',
  'conflicted',
  'active',
  'superseded',
  'retracted',
  'expired',
  'rejected',
]);

export const EpistemicModeSchema = z.enum([
  'observed',
  'human_approved',
  'simulation',
]);

export const uniqueMemoryIds = z
  .array(MemoryIdSchema)
  .max(32)
  .superRefine((values, context) => {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: 'custom', message: 'memory IDs must be unique' });
    }
  });

export const MemoryCandidateSchema = z
  .object({
    type: MemoryTypeSchema,
    subject: BoundedLabelSchema,
    canonicalClaim: BoundedTextSchema,
    conflictKey: ConflictKeySchema,
    scopePath: MemoryScopePathSchema,
    epistemicMode: z.enum(['observed', 'simulation']),
    quote: BoundedTextSchema,
    startOffset: z.number().int().nonnegative(),
    endOffset: z.number().int().positive(),
    offsetUnit: z.literal('utf16_code_unit'),
    rationale: NullableRationaleSchema,
    /** Optional business-validity boundary; the resident worker expires an
     * approved record when this instant is reached. */
    validUntil: CanonicalTimestampSchema.optional(),
    modelConfidence: z.number().min(0).max(1).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.endOffset <= value.startOffset) {
      context.addIssue({
        code: 'custom',
        path: ['endOffset'],
        message: 'endOffset must be greater than startOffset',
      });
    }
    if (value.endOffset - value.startOffset !== value.quote.length) {
      context.addIssue({
        code: 'custom',
        path: ['endOffset'],
        message: 'offset span must equal quote UTF-16 code-unit length',
      });
    }
    if (
      (value.type === 'simulation') !==
      (value.epistemicMode === 'simulation')
    ) {
      context.addIssue({
        code: 'custom',
        path: ['epistemicMode'],
        message: 'simulation type and epistemic mode must agree',
      });
    }
  });

export const MemoryProposalSchema = z
  .object({
    protocol: z.literal('continuum.memory.v1'),
    sourceEventId: SourceEventIdSchema,
    candidates: z.array(MemoryCandidateSchema).min(1).max(32),
  })
  .strict();

export const MemoryRecordSchema = z
  .object({
    protocol: z.literal('continuum.memory-record.v1'),
    memoryId: MemoryIdSchema,
    workspaceId: WorkspaceIdSchema,
    type: MemoryTypeSchema,
    status: MemoryStatusSchema,
    subject: BoundedLabelSchema,
    canonicalClaim: BoundedTextSchema,
    conflictKey: ConflictKeySchema,
    scopePath: MemoryScopePathSchema,
    epistemicMode: EpistemicModeSchema,
    validFrom: CanonicalTimestampSchema,
    validUntil: CanonicalTimestampSchema.optional(),
    supersedes: uniqueMemoryIds,
    supersededBy: MemoryIdSchema.optional(),
    version: z.number().int().positive(),
    createdAt: CanonicalTimestampSchema,
    updatedAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.validUntil !== undefined && value.validUntil <= value.validFrom) {
      context.addIssue({
        code: 'custom',
        path: ['validUntil'],
        message: 'validUntil must be later than validFrom',
      });
    }
    if (value.updatedAt < value.createdAt) {
      context.addIssue({
        code: 'custom',
        path: ['updatedAt'],
        message: 'updatedAt cannot precede createdAt',
      });
    }
    if (value.supersedes.includes(value.memoryId)) {
      context.addIssue({
        code: 'custom',
        path: ['supersedes'],
        message: 'a memory cannot supersede itself',
      });
    }
    const approvedLifecycleStatuses = new Set([
      'active',
      'superseded',
      'retracted',
      'expired',
    ]);
    if (
      approvedLifecycleStatuses.has(value.status) &&
      value.epistemicMode !== 'human_approved'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['epistemicMode'],
        message: 'authoritative lifecycle memory must be human approved',
      });
    }
    if (
      value.epistemicMode === 'human_approved' &&
      !approvedLifecycleStatuses.has(value.status)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['epistemicMode'],
        message: 'human-approved mode cannot appear before activation',
      });
    }
    if (value.status === 'superseded' && value.supersededBy === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['supersededBy'],
        message: 'superseded memory must name its replacement',
      });
    }
    if (value.status !== 'superseded' && value.supersededBy !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['supersededBy'],
        message: 'only superseded memory may name supersededBy',
      });
    }
    if (
      value.type === 'simulation' &&
      (value.epistemicMode !== 'simulation' ||
        !['proposed', 'rejected'].includes(value.status))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'simulation must remain proposed or be rejected',
      });
    }
    if (value.type !== 'simulation' && value.epistemicMode === 'simulation') {
      context.addIssue({
        code: 'custom',
        path: ['epistemicMode'],
        message: 'non-simulation memory cannot use simulation epistemic mode',
      });
    }
  });

export const EvidenceBindingSchema = z
  .object({
    protocol: z.literal('continuum.evidence-binding.v1'),
    memoryId: MemoryIdSchema,
    sourceEventId: SourceEventIdSchema,
    quote: BoundedTextSchema,
    startOffset: z.number().int().nonnegative(),
    endOffset: z.number().int().positive(),
    offsetUnit: z.literal('utf16_code_unit'),
    quoteSha256: Sha256DigestSchema,
    sourceSha256: Sha256DigestSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.endOffset <= value.startOffset ||
      value.endOffset - value.startOffset !== value.quote.length
    ) {
      context.addIssue({
        code: 'custom',
        path: ['endOffset'],
        message: 'evidence offsets must exactly span quote UTF-16 code units',
      });
    }
  });

export const TransitionActorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('human'), actorId: UserIdSchema }).strict(),
  z.object({ kind: z.literal('controller'), actorId: ServiceIdSchema }).strict(),
  z.object({ kind: z.literal('mind'), actorId: ServiceIdSchema }).strict(),
]);

export const MemoryTransitionRequestSchema = z
  .object({
    memoryId: MemoryIdSchema,
    expectedVersion: z.number().int().positive(),
    fromStatus: MemoryStatusSchema,
    toStatus: MemoryStatusSchema,
    actor: TransitionActorSchema,
    occurredAt: CanonicalTimestampSchema,
    supersededBy: MemoryIdSchema.nullable(),
  })
  .strict();

export const HumanApprovalDecisionSchema = z
  .object({
    protocol: z.literal('continuum.human-approval.v1'),
    memoryId: MemoryIdSchema,
    expectedVersion: z.number().int().positive(),
    decision: z.enum(['APPROVE', 'REJECT', 'RETRACT']),
    decidedBy: UserIdSchema,
    decidedAt: CanonicalTimestampSchema,
    rationale: NullableRationaleSchema,
  })
  .strict();

export const ConflictResolutionActionSchema = z.enum([
  'KEEP_EXISTING',
  'SUPERSEDE_EXISTING',
  'MERGE_INTO_NEW',
  'SPLIT_SCOPE',
]);

export const MemoryConflictSchema = z
  .object({
    protocol: z.literal('continuum.memory-conflict.v1'),
    conflictId: ConflictIdSchema,
    workspaceId: WorkspaceIdSchema,
    conflictKey: ConflictKeySchema,
    existingMemoryId: MemoryIdSchema,
    proposedMemoryId: MemoryIdSchema,
    status: z.enum(['unresolved', 'resolved']),
    detectedAt: CanonicalTimestampSchema,
    resolution: ConflictResolutionActionSchema.nullable(),
    resolvedAt: CanonicalTimestampSchema.nullable(),
    resolvedBy: UserIdSchema.nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    const resolvedFieldsPresent =
      value.resolution !== null &&
      value.resolvedAt !== null &&
      value.resolvedBy !== null;
    if ((value.status === 'resolved') !== resolvedFieldsPresent) {
      context.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'resolved conflicts require a complete human resolution',
      });
    }
    if (value.existingMemoryId === value.proposedMemoryId) {
      context.addIssue({
        code: 'custom',
        path: ['proposedMemoryId'],
        message: 'a memory cannot conflict with itself',
      });
    }
  });

export const ConflictResolutionOutcomeSchema = z
  .object({
    protocol: z.literal('continuum.conflict-resolution-outcome.v1'),
    action: ConflictResolutionActionSchema,
    proposedMemoryId: MemoryIdSchema,
    activatedMemoryId: MemoryIdSchema.nullable(),
    rejectedMemoryId: MemoryIdSchema.nullable(),
    supersededMemoryIds: uniqueMemoryIds,
    correctionSourceEventId: SourceEventIdSchema.nullable(),
    rationale: NullableRationaleSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (
      value.activatedMemoryId !== null &&
      value.supersededMemoryIds.includes(value.activatedMemoryId)
    ) {
      issue('an activated memory cannot also be superseded');
    }
    if (value.supersededMemoryIds.includes(value.proposedMemoryId)) {
      issue('the proposed memory is never superseded by its own resolution');
    }
    if (value.action === 'KEEP_EXISTING') {
      if (
        value.activatedMemoryId !== null ||
        value.rejectedMemoryId !== value.proposedMemoryId ||
        value.supersededMemoryIds.length !== 0 ||
        value.correctionSourceEventId !== null
      ) {
        issue('KEEP_EXISTING must only reject the proposed memory');
      }
    } else if (value.action === 'SUPERSEDE_EXISTING') {
      if (
        value.activatedMemoryId !== value.proposedMemoryId ||
        value.rejectedMemoryId !== null ||
        value.correctionSourceEventId !== null
      ) {
        issue('SUPERSEDE_EXISTING must activate exactly the proposed memory');
      }
    } else {
      if (
        value.activatedMemoryId === null ||
        value.activatedMemoryId === value.proposedMemoryId ||
        value.rejectedMemoryId !== value.proposedMemoryId ||
        value.correctionSourceEventId === null
      ) {
        issue(
          `${value.action} must activate a new correction memory, reject the proposed memory, and cite its correction source`,
        );
      }
    }
  });

export const MemoryDomainEventTypeSchema = z.enum([
  'SOURCE_CAPTURED',
  'MEMORY_PROPOSED',
  'EVIDENCE_BOUND',
  'MEMORY_SUBMITTED_FOR_REVIEW',
  'MEMORY_APPROVED',
  'MEMORY_REJECTED',
  'CONFLICT_DETECTED',
  'CONFLICT_RESOLVED',
  'MEMORY_SUPERSEDED',
  'MEMORY_RETRACTED',
  'MEMORY_EXPIRED',
  'HUMAN_SELECTION',
  'COMMITMENT_COMPLETED',
]);

export type MemoryType = z.infer<typeof MemoryTypeSchema>;
export type MemoryStatus = z.infer<typeof MemoryStatusSchema>;
export type EpistemicMode = z.infer<typeof EpistemicModeSchema>;
export type MemoryCandidate = z.infer<typeof MemoryCandidateSchema>;
export type MemoryProposal = z.infer<typeof MemoryProposalSchema>;
export type MemoryRecord = z.infer<typeof MemoryRecordSchema>;
export type EvidenceBinding = z.infer<typeof EvidenceBindingSchema>;
export type TransitionActor = z.infer<typeof TransitionActorSchema>;
export type MemoryTransitionRequest = z.infer<
  typeof MemoryTransitionRequestSchema
>;
export type HumanApprovalDecision = z.infer<
  typeof HumanApprovalDecisionSchema
>;
export type MemoryConflict = z.infer<typeof MemoryConflictSchema>;
export type ConflictResolutionAction = z.infer<
  typeof ConflictResolutionActionSchema
>;
export type ConflictResolutionOutcome = z.infer<
  typeof ConflictResolutionOutcomeSchema
>;
