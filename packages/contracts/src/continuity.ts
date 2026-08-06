import { z } from 'zod';

import {
  BoundedLabelSchema,
  BoundedTextSchema,
  CanonicalTimestampSchema,
  InteractionIdSchema,
  MemoryIdSchema,
  NullableRationaleSchema,
  WorkspaceIdSchema,
} from './primitives.js';

const uniqueMemoryIds = z
  .array(MemoryIdSchema)
  .max(128)
  .superRefine((values, context) => {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: 'custom', message: 'memory IDs must be unique' });
    }
  });

export const SimulationProposalSchema = z
  .object({
    protocol: z.literal('continuum.simulation-proposal.v1'),
    title: BoundedLabelSchema,
    description: BoundedTextSchema,
    respectsMemoryIds: uniqueMemoryIds,
    challengesMemoryIds: uniqueMemoryIds,
    constraintWarnings: z.array(BoundedTextSchema).max(32),
    simulation: z.literal(true),
  })
  .strict()
  .superRefine((value, context) => {
    const challenged = new Set(value.challengesMemoryIds);
    if (value.respectsMemoryIds.some((memoryId) => challenged.has(memoryId))) {
      context.addIssue({
        code: 'custom',
        path: ['challengesMemoryIds'],
        message: 'a simulation cannot both respect and challenge one memory',
      });
    }
  });

export const CommitmentSchema = z
  .object({
    protocol: z.literal('continuum.commitment.v1'),
    memoryId: MemoryIdSchema,
    dueAt: CanonicalTimestampSchema.optional(),
    completionStatus: z.enum([
      'open',
      'completed',
      'cancelled',
      'snoozed',
    ]),
  })
  .strict();

export const FollowUpDraftSchema = z
  .object({
    protocol: z.literal('continuum.follow-up-draft.v1'),
    text: BoundedTextSchema,
    basedOnMemoryIds: uniqueMemoryIds,
    proposedAt: CanonicalTimestampSchema,
    rationale: NullableRationaleSchema,
  })
  .strict();

export const NativeRecallClassificationSchema = z.enum([
  'ALIGNED',
  'STALE',
  'UNSUPPORTED',
  'CONFLICTED',
  'ABSTAINED',
  'UNTESTABLE',
]);

export const ReconciliationObservationSchema = z
  .object({
    protocol: z.literal('continuum.reconciliation-observation.v1'),
    interactionId: InteractionIdSchema,
    workspaceId: WorkspaceIdSchema,
    classification: NativeRecallClassificationSchema,
    observedText: BoundedTextSchema,
    comparedMemoryIds: uniqueMemoryIds,
    explanation: BoundedTextSchema,
    observedAt: CanonicalTimestampSchema,
    authoritative: z.literal(false),
  })
  .strict();

export type SimulationProposal = z.infer<typeof SimulationProposalSchema>;
export type Commitment = z.infer<typeof CommitmentSchema>;
export type FollowUpDraft = z.infer<typeof FollowUpDraftSchema>;
export type NativeRecallClassification = z.infer<
  typeof NativeRecallClassificationSchema
>;
export type ReconciliationObservation = z.infer<
  typeof ReconciliationObservationSchema
>;
