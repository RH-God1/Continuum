import {
  BoundedTextSchema,
  CanonicalTimestampSchema,
  CommitmentSchema,
  GroundedAnswerSchema,
  InteractionIdSchema,
  MemoryConflictSchema,
  MemoryIdSchema,
  MemoryProposalSchema,
  MemoryRecordSchema,
  PersonalTrustLensContextSchema,
  PersonalTrustLensExplanationSchema,
  Sha256DigestSchema,
  SimulationProposalSchema,
  SourceEventSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  type FollowUpDraft,
  type GroundedAnswer,
  type GroundedMemoryContext,
  type MemoryProposal,
  type PersonalTrustLensContext,
  type PersonalTrustLensExplanation,
  type SimulationProposal,
  type SourceEvent,
} from '@continuum/contracts';
import { z } from 'zod';

export const MindsTaskSchema = z.enum([
  'capture',
  'conversation',
  'creation',
  'explanation',
  'followup',
  'probe',
]);

export const MindsEgressApprovalSchema = z
  .object({
    protocol: z.literal('continuum.minds-egress-approval.v1'),
    workspaceId: WorkspaceIdSchema,
    task: MindsTaskSchema,
    payloadSha256: Sha256DigestSchema,
    approvedBy: UserIdSchema,
    approvedAt: CanonicalTimestampSchema,
    expiresAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.expiresAt <= value.approvedAt) {
      context.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'egress approval must expire after it is granted',
      });
    }
  });

export const ConflictExplanationInputSchema = z
  .object({
    workspaceId: WorkspaceIdSchema,
    conflict: MemoryConflictSchema,
    existingMemory: MemoryRecordSchema,
    proposedMemory: MemoryRecordSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.conflict.workspaceId !== value.workspaceId ||
      value.existingMemory.workspaceId !== value.workspaceId ||
      value.proposedMemory.workspaceId !== value.workspaceId ||
      value.conflict.existingMemoryId !== value.existingMemory.memoryId ||
      value.conflict.proposedMemoryId !== value.proposedMemory.memoryId
    ) {
      context.addIssue({
        code: 'custom',
        message: 'conflict explanation context is not internally bound',
      });
    }
  });

export const ConflictExplanationSchema = z
  .object({
    protocol: z.literal('continuum.conflict-explanation.v1'),
    summary: BoundedTextSchema,
    interpretation: z.enum([
      'GLOBAL_DIRECTION_CHANGE',
      'LOCAL_EXCEPTION',
      'POTENTIAL_MERGE',
      'INSUFFICIENT_CONTEXT',
    ]),
    usedMemoryIds: z.array(MemoryIdSchema).min(2).max(8),
    uncertainty: z.enum(['none', 'partial', 'high']),
  })
  .strict();

export const CreativeContextSchema = z
  .object({
    workspaceId: WorkspaceIdSchema,
    brief: BoundedTextSchema,
    activeMemories: z.array(MemoryRecordSchema).max(128),
    rejectedMemories: z.array(MemoryRecordSchema).max(64),
    unresolvedConflicts: z.array(MemoryConflictSchema).max(64),
  })
  .strict();

export const SimulationProposalListSchema = z
  .object({
    protocol: z.literal('continuum.simulation-list.v1'),
    concepts: z.array(SimulationProposalSchema).length(3),
  })
  .strict();

export const FollowUpContextSchema = z
  .object({
    workspaceId: WorkspaceIdSchema,
    now: CanonicalTimestampSchema,
    commitments: z.array(CommitmentSchema).min(1).max(64),
    activeMemories: z.array(MemoryRecordSchema).max(128),
  })
  .strict();

export const FollowUpDraftOutputSchema = z
  .object({
    protocol: z.literal('continuum.follow-up-draft.v1'),
    text: BoundedTextSchema,
    basedOnMemoryIds: z.array(MemoryIdSchema).min(1).max(128),
    proposedAt: CanonicalTimestampSchema,
    rationale: z.string().min(1).max(8_000).nullable(),
  })
  .strict();

export const NativeRecallProbeSchema = z
  .object({
    workspaceId: WorkspaceIdSchema,
    question: BoundedTextSchema,
    isolationMode: z.literal('NO_VERIFIED_MEMORY_INJECTED'),
  })
  .strict();

export const NativeRecallProbeResultSchema = z
  .object({
    protocol: z.literal('continuum.native-recall-probe-result.v1'),
    observedText: BoundedTextSchema,
    abstained: z.boolean(),
  })
  .strict();

export const MindsAuditPhaseSchema = z.enum([
  'STARTED',
  'COMPLETION_UNKNOWN',
  'COMPLETED',
  'FAILED',
  'REJECTED',
]);

export const MindsAuditRecordSchema = z
  .object({
    protocol: z.literal('continuum.minds-audit.v1'),
    interactionId: InteractionIdSchema,
    phase: MindsAuditPhaseSchema,
    task: MindsTaskSchema,
    workspaceId: WorkspaceIdSchema,
    alias: z.string().regex(/^ctm-[0-9a-f]{20}-(?:capture|conversation|creation|explanation|followup|probe)$/u),
    requestSha256: Sha256DigestSchema,
    replySha256: Sha256DigestSchema.nullable(),
    replyFingerprint: Sha256DigestSchema.nullable(),
    deliveryPath: z
      .enum(['none', 'wait_for_reply', 'history_recovery'])
      .nullable(),
    cognitionBalanceBefore: z.number().finite().nonnegative().nullable(),
    errorCode: z.string().min(1).max(128).nullable(),
    occurredAt: CanonicalTimestampSchema,
  })
  .strict();

export const MindsInvocationReceiptSchema = z
  .object({
    protocol: z.literal('continuum.minds-invocation-receipt.v1'),
    interactionId: InteractionIdSchema,
    task: MindsTaskSchema,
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

export interface MindsCallAuthorization {
  readonly egressApproval: MindsEgressApproval;
  readonly signal?: AbortSignal;
}

export interface MindsInvocationResult<Value> {
  readonly value: Value;
  readonly receipt: MindsInvocationReceipt;
  /**
   * COMPLETED audit record handed off, not persisted, by the adapter.
   * The caller must commit it atomically with the invocation's downstream
   * result; until that commit the interaction remains STARTED-only.
   */
  readonly completedAudit: MindsAuditRecord;
}

export interface MindsAdapter {
  extractMemory(
    source: SourceEvent,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<MemoryProposal>>;

  answerWithGroundedMemory(
    context: GroundedMemoryContext,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<GroundedAnswer>>;

  explainConflict(
    context: ConflictExplanationInput,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<ConflictExplanation>>;

  explainBazaarCandidate(
    context: PersonalTrustLensContext,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<PersonalTrustLensExplanation>>;

  continueCreativeWork(
    context: CreativeContext,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<readonly SimulationProposal[]>>;

  draftFollowUp(
    context: FollowUpContext,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<FollowUpDraft>>;

  probeNativeRecall(
    probe: NativeRecallProbe,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<NativeRecallProbeResult>>;
}

export type MindsTask = z.infer<typeof MindsTaskSchema>;
export type MindsEgressApproval = z.infer<typeof MindsEgressApprovalSchema>;
export type ConflictExplanationInput = z.infer<
  typeof ConflictExplanationInputSchema
>;
export type ConflictExplanation = z.infer<typeof ConflictExplanationSchema>;
export {
  PersonalTrustLensContextSchema,
  PersonalTrustLensExplanationSchema,
};
export type { PersonalTrustLensContext, PersonalTrustLensExplanation };
export type CreativeContext = z.infer<typeof CreativeContextSchema>;
export type FollowUpContext = z.infer<typeof FollowUpContextSchema>;
export type NativeRecallProbe = z.infer<typeof NativeRecallProbeSchema>;
export type NativeRecallProbeResult = z.infer<
  typeof NativeRecallProbeResultSchema
>;
export type MindsAuditRecord = z.infer<typeof MindsAuditRecordSchema>;
export type MindsInvocationReceipt = z.infer<
  typeof MindsInvocationReceiptSchema
>;

export const parseSourceForMinds = (raw: unknown): SourceEvent =>
  SourceEventSchema.parse(raw);
export const parseProposalFromMinds = (raw: unknown): MemoryProposal =>
  MemoryProposalSchema.parse(raw);
export const parseGroundedAnswerFromMinds = (raw: unknown): GroundedAnswer =>
  GroundedAnswerSchema.parse(raw);
