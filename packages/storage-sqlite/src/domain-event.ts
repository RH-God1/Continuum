import {
  CanonicalTimestampSchema,
  CommitmentSchema,
  ConflictResolutionOutcomeSchema,
  EvidenceBindingSchema,
  HumanApprovalDecisionSchema,
  MemoryConflictSchema,
  MemoryDomainEventTypeSchema,
  MemoryIdSchema,
  MemoryRecordSchema,
  SourceEventIdSchema,
  SourceEventSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  type MemoryRecord,
} from '@continuum/contracts';
import { cloneAndFreezeJson, type JsonValue } from '@continuum/diel-memory-kernel';
import { z } from 'zod';

const SourceCapturedPayloadSchema = z
  .object({ source: SourceEventSchema })
  .strict();

const MemoryProposedPayloadSchema = z
  .object({
    sourceEventId: SourceEventIdSchema,
    memory: MemoryRecordSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.memory.status !== 'proposed') {
      context.addIssue({
        code: 'custom',
        path: ['memory', 'status'],
        message: 'MEMORY_PROPOSED requires proposed memory',
      });
    }
  });

const EvidenceBoundPayloadSchema = z
  .object({
    memory: MemoryRecordSchema,
    binding: EvidenceBindingSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.memory.status !== 'evidence_bound' ||
      value.binding.memoryId !== value.memory.memoryId
    ) {
      context.addIssue({
        code: 'custom',
        message: 'EVIDENCE_BOUND payload is not internally bound',
      });
    }
  });

const memoryAtStatus = (status: MemoryRecord['status']) =>
  z
    .object({ memory: MemoryRecordSchema })
    .strict()
    .superRefine((value, context) => {
      if (value.memory.status !== status) {
        context.addIssue({
          code: 'custom',
          path: ['memory', 'status'],
          message: `event requires ${status} memory`,
        });
      }
    });

const memoryAtStatusWithDecision = (
  status: 'active' | 'rejected' | 'retracted',
  decision: 'APPROVE' | 'REJECT' | 'RETRACT',
) =>
  z
    .object({
      memory: MemoryRecordSchema,
      decision: HumanApprovalDecisionSchema,
    })
    .strict()
    .superRefine((value, context) => {
      if (
        value.memory.status !== status ||
        value.decision.decision !== decision ||
        value.decision.memoryId !== value.memory.memoryId ||
        value.decision.expectedVersion !== value.memory.version - 1
      ) {
        context.addIssue({
          code: 'custom',
          message: `${decision} decision does not match memory transition`,
        });
      }
    });

const ConflictDetectedPayloadSchema = z
  .object({
    memory: MemoryRecordSchema,
    conflicts: z.array(MemoryConflictSchema).min(1).max(32),
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (value.memory.status !== 'conflicted') {
      issue('CONFLICT_DETECTED requires a conflicted memory');
    }
    if (
      new Set(value.conflicts.map((conflict) => conflict.conflictId)).size !==
        value.conflicts.length ||
      new Set(value.conflicts.map((conflict) => conflict.existingMemoryId))
        .size !== value.conflicts.length
    ) {
      issue('conflict set entries must be unique');
    }
    for (const conflict of value.conflicts) {
      if (
        conflict.status !== 'unresolved' ||
        conflict.proposedMemoryId !== value.memory.memoryId ||
        conflict.workspaceId !== value.memory.workspaceId ||
        conflict.detectedAt !== value.memory.updatedAt
      ) {
        issue('CONFLICT_DETECTED payload is inconsistent');
      }
    }
  });

const ConflictResolvedPayloadSchema = z
  .object({
    conflicts: z.array(MemoryConflictSchema).min(1).max(32),
    resolution: ConflictResolutionOutcomeSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    const first = value.conflicts[0];
    if (first === undefined) return;
    if (
      new Set(value.conflicts.map((conflict) => conflict.conflictId)).size !==
      value.conflicts.length
    ) {
      issue('conflict set entries must be unique');
    }
    const existingIds = new Set(
      value.conflicts.map((conflict) => conflict.existingMemoryId),
    );
    for (const conflict of value.conflicts) {
      if (
        conflict.status !== 'resolved' ||
        conflict.resolution !== value.resolution.action ||
        conflict.proposedMemoryId !== value.resolution.proposedMemoryId ||
        conflict.workspaceId !== first.workspaceId ||
        conflict.resolvedBy !== first.resolvedBy ||
        conflict.resolvedAt !== first.resolvedAt
      ) {
        issue('CONFLICT_RESOLVED payload is inconsistent');
      }
    }
    if (
      value.resolution.supersededMemoryIds.some(
        (memoryId) => !existingIds.has(memoryId),
      )
    ) {
      issue('resolution supersedes a memory outside its conflict set');
    }
  });

const HumanSelectionPayloadSchema = z
  .object({
    workspaceId: WorkspaceIdSchema,
    simulationMemoryId: MemoryIdSchema,
    selectedBy: UserIdSchema,
    selectedAt: CanonicalTimestampSchema,
  })
  .strict();

const CommitmentCompletedPayloadSchema = z
  .object({
    workspaceId: WorkspaceIdSchema,
    commitment: CommitmentSchema,
    completedBy: UserIdSchema,
    completedAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.commitment.completionStatus !== 'completed'
    ) {
      context.addIssue({
        code: 'custom',
        message: 'COMMITMENT_COMPLETED payload is inconsistent',
      });
    }
  });

const PAYLOAD_SCHEMAS = {
  SOURCE_CAPTURED: SourceCapturedPayloadSchema,
  MEMORY_PROPOSED: MemoryProposedPayloadSchema,
  EVIDENCE_BOUND: EvidenceBoundPayloadSchema,
  MEMORY_SUBMITTED_FOR_REVIEW: memoryAtStatus('pending_review'),
  MEMORY_APPROVED: memoryAtStatusWithDecision('active', 'APPROVE'),
  MEMORY_REJECTED: memoryAtStatusWithDecision('rejected', 'REJECT'),
  CONFLICT_DETECTED: ConflictDetectedPayloadSchema,
  CONFLICT_RESOLVED: ConflictResolvedPayloadSchema,
  MEMORY_SUPERSEDED: memoryAtStatus('superseded'),
  MEMORY_RETRACTED: memoryAtStatusWithDecision('retracted', 'RETRACT'),
  MEMORY_EXPIRED: memoryAtStatus('expired'),
  HUMAN_SELECTION: HumanSelectionPayloadSchema,
  COMMITMENT_COMPLETED: CommitmentCompletedPayloadSchema,
} as const satisfies Record<
  z.infer<typeof MemoryDomainEventTypeSchema>,
  z.ZodType
>;

export type MemoryDomainEventType = z.infer<
  typeof MemoryDomainEventTypeSchema
>;

export const parseDomainEventPayload = (
  eventType: MemoryDomainEventType,
  rawPayload: unknown,
): JsonValue =>
  cloneAndFreezeJson(PAYLOAD_SCHEMAS[eventType].parse(rawPayload)) as JsonValue;

export const payloadWorkspaceId = (
  eventType: MemoryDomainEventType,
  payload: JsonValue,
): string => {
  const record = payload as Record<string, unknown>;
  if (eventType === 'SOURCE_CAPTURED') {
    return (record['source'] as { workspaceId: string }).workspaceId;
  }
  if (
    eventType === 'HUMAN_SELECTION' ||
    eventType === 'COMMITMENT_COMPLETED'
  ) {
    return record['workspaceId'] as string;
  }
  if (eventType === 'CONFLICT_RESOLVED') {
    return (record['conflicts'] as { workspaceId: string }[])[0]!.workspaceId;
  }
  return (record['memory'] as { workspaceId: string }).workspaceId;
};
