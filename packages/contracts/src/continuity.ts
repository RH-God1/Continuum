import { z } from 'zod';

import { PrincipalBindingSchema } from './principal.js';
import {
  AttentionCardIdSchema,
  AttentionEventIdSchema,
  BoundedLabelSchema,
  BoundedTextSchema,
  CanonicalTimestampSchema,
  InteractionIdSchema,
  MemoryIdSchema,
  MemoryScopePathSchema,
  NullableRationaleSchema,
  PrincipalIdSchema,
  ProposalIdSchema,
  RequestIdSchema,
  RuleIdSchema,
  RuleVersionSchema,
  SimulationIdSchema,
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

/**
 * A commitment is a memory of type `commitment`; this DTO carries only the
 * closure state the product can actually express.
 *
 * `dueAt` was declared here, never written by anything, and never read — so
 * the attention card claimed 「到期」 about a date that did not exist.
 * `snoozed` duplicated a mechanism that is already implemented and persisted
 * on the attention card itself (capability `attention.dismiss`), not on the
 * commitment. Both are removed rather than left standing as promises.
 *
 * `completed` and `cancelled` stay because `COMMITMENT_COMPLETED` is a
 * registered domain event — but neither has a writer, so closing a commitment
 * is not a shipped capability. Narrowing this DTO is free only while that
 * remains true: the first closure event freezes the shape into the
 * append-only journal. See docs/LIMITATIONS.md #160.
 */
export const CommitmentSchema = z
  .object({
    protocol: z.literal('continuum.commitment.v1'),
    memoryId: MemoryIdSchema,
    completionStatus: z.enum(['open', 'completed', 'cancelled']),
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

/**
 * Step 10 (ADR-002): who actually generated a simulation batch. 'stub' is the
 * deterministic scripted principal of the zero-spend harness; 'mind' is a
 * persistent platform Mind; 'stateless' is a fresh alias holding only the
 * grounded projection (displacement arm); 'human' is the owner drafting
 * directly. Recorded provenance — a stub result can never pass as a Mind's.
 */
export const SimulationProviderSchema = z.enum([
  'stub',
  'mind',
  'human',
  'stateless',
]);

export const SimulationRecordSchema = z
  .object({
    protocol: z.literal('continuum.simulation-record.v1'),
    simulationId: SimulationIdSchema,
    requestId: RequestIdSchema,
    proposalId: ProposalIdSchema,
    workspaceId: WorkspaceIdSchema,
    provider: SimulationProviderSchema,
    principal: PrincipalBindingSchema,
    brief: BoundedTextSchema,
    scopePath: MemoryScopePathSchema,
    concepts: z.array(SimulationProposalSchema).length(3),
    /** Remote invocation that generated this batch; exactly for remote providers. */
    interactionId: InteractionIdSchema.nullable(),
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (value.principal.workspaceId !== value.workspaceId) {
      issue('simulation principal crosses the workspace boundary');
    }
    const remoteProvider =
      value.provider === 'mind' || value.provider === 'stateless';
    if (remoteProvider !== (value.interactionId !== null)) {
      issue('exactly a remote provider binds an interactionId');
    }
  });

/** Step 11 (ADR-002): the attention surface's card vocabulary. */
export const AttentionCardKindSchema = z.enum([
  'review_pending',
  'conflict_open',
  'commitment_due',
  'simulation_ready',
  'dangling_interaction',
  'followup_draft',
  /** A capability whose policy obligation says the owner must be told. */
  'effect_notice',
  /** An action whose real-world outcome is not established. */
  'action_unsettled',
  /** A plan needs a capability the system does not have or cannot reach. */
  'capability_gap',
  /** A correction produced repair candidates awaiting an owner decision. */
  'repair_open',
]);

export const AttentionCardSchema = z
  .object({
    protocol: z.literal('continuum.attention-card.v1'),
    cardId: AttentionCardIdSchema,
    workspaceId: WorkspaceIdSchema,
    kind: AttentionCardKindSchema,
    title: BoundedLabelSchema,
    body: BoundedTextSchema,
    relatedMemoryIds: uniqueMemoryIds,
    relatedSimulationId: SimulationIdSchema.nullable(),
    ruleId: RuleIdSchema,
    ruleVersion: RuleVersionSchema,
    /** Stable rule+target identity: one open card per underlying condition. */
    dedupeKey: z.string().min(1).max(256),
    /** Higher surfaces earlier; the push budget cuts strictly by rank. */
    pushPriority: z.number().int().min(0).max(100),
    createdAt: CanonicalTimestampSchema,
    /** TTL: past this instant the card decays out of the pushed set. */
    expiresAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.expiresAt <= value.createdAt) {
      context.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'an attention card must expire strictly after creation',
      });
    }
  });

export const AttentionEventKindSchema = z.enum([
  'emitted',
  'surfaced',
  'viewed',
  'dismissed',
  'snoozed',
  'acted',
  'expired',
]);

/** Card lifecycle as events (ADR-002); the items table is a projection. */
export const AttentionLifecycleEventSchema = z
  .object({
    protocol: z.literal('continuum.attention-event.v1'),
    attentionEventId: AttentionEventIdSchema,
    workspaceId: WorkspaceIdSchema,
    cardId: AttentionCardIdSchema,
    kind: AttentionEventKindSchema,
    /** Null exactly for system transitions (expiry). */
    actorPrincipalId: PrincipalIdSchema.nullable(),
    /** The full card payload; present exactly on 'emitted'. */
    card: AttentionCardSchema.nullable(),
    snoozedUntil: CanonicalTimestampSchema.nullable(),
    /** Gate linkage when the transition travelled the proposal gate. */
    proposalId: ProposalIdSchema.nullable(),
    occurredAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if ((value.kind === 'emitted') !== (value.card !== null)) {
      issue('exactly the emitted event carries the card payload');
    }
    if ((value.kind === 'snoozed') !== (value.snoozedUntil !== null)) {
      issue('exactly the snoozed event carries snoozedUntil');
    }
    if (value.kind === 'expired' && value.actorPrincipalId !== null) {
      issue('expiry is a system transition without an acting principal');
    }
    if (value.kind !== 'expired' && value.actorPrincipalId === null) {
      issue('every non-expiry attention event names its acting principal');
    }
    const gateBorn = new Set([
      'emitted',
      'viewed',
      'dismissed',
      'snoozed',
      'acted',
    ]).has(value.kind);
    if (gateBorn !== (value.proposalId !== null)) {
      issue('gate-born attention events require a proposal; maintenance events forbid one');
    }
    if (value.card !== null) {
      if (value.card.cardId !== value.cardId) {
        issue('emitted card payload does not match the event cardId');
      }
      if (value.card.workspaceId !== value.workspaceId) {
        issue('emitted card crosses the workspace boundary');
      }
    }
  });

export type SimulationProposal = z.infer<typeof SimulationProposalSchema>;
export type SimulationProvider = z.infer<typeof SimulationProviderSchema>;
export type SimulationRecord = z.infer<typeof SimulationRecordSchema>;
export type AttentionCardKind = z.infer<typeof AttentionCardKindSchema>;
export type AttentionCard = z.infer<typeof AttentionCardSchema>;
export type AttentionEventKind = z.infer<typeof AttentionEventKindSchema>;
export type AttentionLifecycleEvent = z.infer<
  typeof AttentionLifecycleEventSchema
>;
export type Commitment = z.infer<typeof CommitmentSchema>;
export type FollowUpDraft = z.infer<typeof FollowUpDraftSchema>;
export type NativeRecallClassification = z.infer<
  typeof NativeRecallClassificationSchema
>;
export type ReconciliationObservation = z.infer<
  typeof ReconciliationObservationSchema
>;
