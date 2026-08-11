import { z } from 'zod';

import {
  AcquisitionCandidateIdSchema,
  ActionEventIdSchema,
  ActionIdSchema,
  AgencyEventIdSchema,
  AttentionCardIdSchema,
  BoundedLabelSchema,
  BoundedTextSchema,
  CanonicalTimestampSchema,
  CapabilityGapIdSchema,
  ConstraintIdSchema,
  ContextPackageIdSchema,
  DecisionRecordIdSchema,
  DelegationGrantIdSchema,
  GoalIdSchema,
  ImpactEdgeIdSchema,
  IntentIdSchema,
  MemoryIdSchema,
  MemoryScopePathSchema,
  NullableRationaleSchema,
  OutcomeObservationIdSchema,
  PlanTaskIdSchema,
  PrincipalIdSchema,
  ProposalIdSchema,
  RepairProposalIdSchema,
  Sha256DigestSchema,
  SourceEventIdSchema,
  UserIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';
import { PrincipalKindSchema } from './principal.js';
import { CapabilityIdSchema, PolicyVerdictSchema } from './proposal.js';

/**
 * The verifiable-agency layer's wire contracts. Every record here is
 * append-only authority data: declarations and updates travel the one
 * ProposalGate, corrections are expressed as supersession or new updates,
 * and nothing is ever rewritten in place. Idea provenance for the layer as
 * a whole: shared-action-plane concepts are video-inspired; correction
 * propagation, two-sided reliability, and gated-vs-absent gap taxonomy are
 * Continuum extensions (see docs/IDEA_PROVENANCE.md).
 */

const uniqueBoundedList = <T extends z.ZodType>(
  schema: T,
  max: number,
): z.ZodType<readonly z.infer<T>[]> =>
  z
    .array(schema)
    .max(max)
    .superRefine((values, context) => {
      if (new Set(values.map((v) => JSON.stringify(v))).size !== values.length) {
        context.addIssue({ code: 'custom', message: 'entries must be unique' });
      }
    }) as unknown as z.ZodType<readonly z.infer<T>[]>;

const uniqueMemoryIds = uniqueBoundedList(MemoryIdSchema, 64);

/** Machine-decidable statuses shared by supersedable declarations. */
export const DeclarationStatusSchema = z.enum([
  'active',
  'superseded',
  'withdrawn',
]);

// ---------------------------------------------------------------------------
// Intent Authority
// ---------------------------------------------------------------------------

/**
 * A scoped statement of what the owner is actually trying to achieve, with
 * the allowed/forbidden envelope spelled out so a later reader cannot
 * compress "X is constrained" into "everything touching X is forbidden".
 */
export const IntentRecordSchema = z
  .object({
    protocol: z.literal('continuum.intent-record.v1'),
    intentId: IntentIdSchema,
    workspaceId: WorkspaceIdSchema,
    title: BoundedLabelSchema,
    goal: BoundedTextSchema,
    scope: z
      .object({
        scopePath: MemoryScopePathSchema,
        objects: z.array(BoundedLabelSchema).max(32),
      })
      .strict(),
    allowed: z.array(BoundedTextSchema).max(32),
    forbidden: z.array(BoundedTextSchema).max(32),
    reason: BoundedTextSchema,
    evidenceMemoryIds: uniqueMemoryIds,
    sourceEventId: SourceEventIdSchema.nullable(),
    status: DeclarationStatusSchema,
    supersedesIntentId: IntentIdSchema.nullable(),
    declaredBy: PrincipalIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.supersedesIntentId === value.intentId) {
      context.addIssue({
        code: 'custom',
        message: 'an intent cannot supersede itself',
      });
    }
  });

// ---------------------------------------------------------------------------
// Constraint Graph
// ---------------------------------------------------------------------------

export const ConstraintEffectSchema = z.enum([
  'forbid',
  'require',
  'permit',
  'inform',
]);

/**
 * The machine-decidable core of a constraint. A verdict cap can only
 * TIGHTEN the policy outcome (the engine composes with strictest()), so a
 * corrupted or mistaken constraint can never loosen the gate.
 */
export const ConstraintMachineCheckSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('verdict_cap'),
      cap: z.enum(['FORBIDDEN', 'SIMULATION_ONLY', 'CONFIRM_REQUIRED']),
    })
    .strict(),
  z.object({ kind: z.literal('declarative_only') }).strict(),
]);

export const ConstraintRelationKindSchema = z.enum([
  'does_not_override',
  'refines',
  'exception_to',
  'depends_on',
]);

export const ConstraintRecordSchema = z
  .object({
    protocol: z.literal('continuum.constraint-record.v1'),
    constraintId: ConstraintIdSchema,
    workspaceId: WorkspaceIdSchema,
    statement: BoundedTextSchema,
    scope: z
      .object({
        /** Empty list = applies to every principal kind. */
        principalKinds: z.array(PrincipalKindSchema).max(4),
        capabilityIds: z.array(CapabilityIdSchema).max(32),
        /** Prefix match against capability IDs, e.g. "external." */
        capabilityPrefixes: z.array(z.string().min(1).max(128)).max(16),
        scopePath: MemoryScopePathSchema,
      })
      .strict(),
    effect: ConstraintEffectSchema,
    machineCheck: ConstraintMachineCheckSchema,
    exceptions: z
      .array(z.object({ statement: BoundedTextSchema }).strict())
      .max(16),
    relations: z
      .array(
        z
          .object({
            kind: ConstraintRelationKindSchema,
            constraintId: ConstraintIdSchema,
          })
          .strict(),
      )
      .max(16),
    intentId: IntentIdSchema.nullable(),
    evidenceMemoryIds: uniqueMemoryIds,
    sourceEventId: SourceEventIdSchema.nullable(),
    status: DeclarationStatusSchema,
    supersedesConstraintId: ConstraintIdSchema.nullable(),
    declaredBy: PrincipalIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (value.supersedesConstraintId === value.constraintId) {
      issue('a constraint cannot supersede itself');
    }
    if (value.relations.some((r) => r.constraintId === value.constraintId)) {
      issue('a constraint cannot relate to itself');
    }
    if (
      value.machineCheck.kind === 'verdict_cap' &&
      value.scope.capabilityIds.length === 0 &&
      value.scope.capabilityPrefixes.length === 0
    ) {
      issue('a verdict cap must target concrete capability IDs or prefixes');
    }
  });

// ---------------------------------------------------------------------------
// Decision Ledger
// ---------------------------------------------------------------------------

const AlternativeKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,63}$/u);

export const DecisionConfidenceSchema = z.enum(['low', 'medium', 'high']);

/**
 * Preserves not just what was chosen but what was rejected and why, so a
 * later session can answer "why did we do it this way" without re-litigating
 * — and so supersession is an explicit act, not silent drift.
 */
export const DecisionRecordSchema = z
  .object({
    protocol: z.literal('continuum.decision-record.v1'),
    decisionRecordId: DecisionRecordIdSchema,
    workspaceId: WorkspaceIdSchema,
    question: BoundedTextSchema,
    alternatives: z
      .array(
        z
          .object({
            key: AlternativeKeySchema,
            summary: BoundedTextSchema,
            whyNot: NullableRationaleSchema,
          })
          .strict(),
      )
      .min(2)
      .max(8),
    selectedKey: AlternativeKeySchema,
    reason: BoundedTextSchema,
    confidence: DecisionConfidenceSchema,
    evidenceMemoryIds: uniqueMemoryIds,
    intentIds: uniqueBoundedList(IntentIdSchema, 16),
    constraintIds: uniqueBoundedList(ConstraintIdSchema, 16),
    status: z.enum(['active', 'superseded']),
    supersedesDecisionRecordId: DecisionRecordIdSchema.nullable(),
    decidedBy: UserIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    const keys = value.alternatives.map((a) => a.key);
    if (new Set(keys).size !== keys.length) {
      issue('alternative keys must be unique');
    }
    if (!keys.includes(value.selectedKey)) {
      issue('selectedKey must name one of the alternatives');
    }
    if (value.supersedesDecisionRecordId === value.decisionRecordId) {
      issue('a decision record cannot supersede itself');
    }
  });

// ---------------------------------------------------------------------------
// Planning Engine
// ---------------------------------------------------------------------------

export const GoalStatusSchema = z.enum(['open', 'achieved', 'abandoned']);

export const GoalRecordSchema = z
  .object({
    protocol: z.literal('continuum.goal-record.v1'),
    goalId: GoalIdSchema,
    workspaceId: WorkspaceIdSchema,
    title: BoundedLabelSchema,
    objective: BoundedTextSchema,
    completionCondition: BoundedTextSchema,
    intentIds: uniqueBoundedList(IntentIdSchema, 16),
    decisionRecordIds: uniqueBoundedList(DecisionRecordIdSchema, 16),
    evidenceMemoryIds: uniqueMemoryIds,
    status: GoalStatusSchema,
    createdBy: PrincipalIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict();

export const PlanTaskStatusSchema = z.enum([
  'pending',
  'ready',
  'in_progress',
  'blocked',
  'done_unverified',
  'done_verified',
  'abandoned',
]);

export const TaskPreconditionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('capability_available'),
      capabilityId: CapabilityIdSchema,
    })
    .strict(),
  z.object({ kind: z.literal('task_done'), taskId: PlanTaskIdSchema }).strict(),
  z.object({ kind: z.literal('manual'), statement: BoundedTextSchema }).strict(),
]);

/**
 * "Code written" is not completion. done_verified is unreachable without at
 * least one outcome observation bound in completionEvidence — the schema
 * itself refuses a verified claim with no verification record.
 */
export const PlanTaskRecordSchema = z
  .object({
    protocol: z.literal('continuum.plan-task.v1'),
    taskId: PlanTaskIdSchema,
    goalId: GoalIdSchema,
    workspaceId: WorkspaceIdSchema,
    title: BoundedLabelSchema,
    detail: BoundedTextSchema,
    dependsOnTaskIds: uniqueBoundedList(PlanTaskIdSchema, 32),
    preconditions: z.array(TaskPreconditionSchema).max(16),
    requiredCapabilityIds: uniqueBoundedList(CapabilityIdSchema, 16),
    status: PlanTaskStatusSchema,
    blockers: z
      .array(
        z
          .object({
            statement: BoundedTextSchema,
            since: CanonicalTimestampSchema,
          })
          .strict(),
      )
      .max(16),
    completionEvidence: z
      .object({
        actionIds: uniqueBoundedList(ActionIdSchema, 16),
        observationIds: uniqueBoundedList(OutcomeObservationIdSchema, 16),
        statement: BoundedTextSchema,
      })
      .strict()
      .nullable(),
    createdBy: PrincipalIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (value.dependsOnTaskIds.includes(value.taskId)) {
      issue('a task cannot depend on itself');
    }
    if (
      value.preconditions.some(
        (p) => p.kind === 'task_done' && p.taskId === value.taskId,
      )
    ) {
      issue('a task precondition cannot name the task itself');
    }
    if (value.status === 'blocked' && value.blockers.length === 0) {
      issue('a blocked task must name at least one blocker');
    }
    if (value.status === 'done_verified') {
      if (
        value.completionEvidence === null ||
        value.completionEvidence.observationIds.length === 0
      ) {
        issue(
          'done_verified requires completion evidence with at least one outcome observation',
        );
      }
    }
    if (
      value.status !== 'done_verified' &&
      value.status !== 'done_unverified' &&
      value.completionEvidence !== null
    ) {
      issue('completion evidence appears exactly on done states');
    }
  });

// ---------------------------------------------------------------------------
// Delegation Authority
// ---------------------------------------------------------------------------

/**
 * Capability ≠ permission: a Mind seat holding a capability in the shared
 * manifest still cannot propose it on the action plane without a live,
 * scoped, expiring grant from the owner. Policy enforces this — the grant
 * is an input to the verdict, not documentation.
 */
export const DelegationGrantSchema = z
  .object({
    protocol: z.literal('continuum.delegation-grant.v1'),
    grantId: DelegationGrantIdSchema,
    workspaceId: WorkspaceIdSchema,
    grantedBy: UserIdSchema,
    granteePrincipalId: PrincipalIdSchema,
    granteeKind: z.enum(['mind', 'worker', 'service']),
    capabilityIds: uniqueBoundedList(CapabilityIdSchema, 16),
    scopePath: MemoryScopePathSchema,
    expiresAt: CanonicalTimestampSchema,
    maxUses: z.number().int().positive().max(1_000).nullable(),
    status: z.enum(['active', 'revoked', 'expired']),
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (value.expiresAt <= value.createdAt) {
      issue('a grant must expire strictly after creation');
    }
    if (value.capabilityIds.length === 0) {
      issue('a grant must name at least one capability');
    }
  });

// ---------------------------------------------------------------------------
// Action lifecycle (Transactional Executor + Outcome Verifier)
// ---------------------------------------------------------------------------

/** Deterministic idempotency identity for one real-world effect. */
export const EffectKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._:-]{0,199}$/u);

const boundedJsonParams = z
  .record(z.string().max(128), z.unknown())
  .superRefine((value, context) => {
    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'action params must be serializable JSON',
      });
      return;
    }
    if (serialized === undefined || serialized.length > 16_000) {
      context.addIssue({
        code: 'custom',
        message: 'action params must serialize to at most 16000 characters',
      });
    }
  });

export const ActionRequestSchema = z
  .object({
    protocol: z.literal('continuum.action-request.v1'),
    actionId: ActionIdSchema,
    workspaceId: WorkspaceIdSchema,
    capabilityId: CapabilityIdSchema,
    params: boundedJsonParams,
    effectKey: EffectKeySchema,
    /**
     * The scope this action operates in, carried on the request so every
     * later stage evaluates a scoped delegation grant against the same
     * scope the owner authorized.
     */
    scopePath: MemoryScopePathSchema.default('/'),
    goalId: GoalIdSchema.nullable(),
    taskId: PlanTaskIdSchema.nullable(),
    /** Content hash the verifier will compare the read-back against, when known up front. */
    expectedOutcomeSha256: Sha256DigestSchema.nullable(),
    requestedByPrincipalId: PrincipalIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict();

export const ActionEventKindSchema = z.enum([
  'requested',
  'authorized',
  'started',
  'settled',
  'reconciling',
  'compensation_started',
  'compensation_settled',
  'cancelled',
]);

export const ActionSettlementOutcomeSchema = z.enum([
  'succeeded',
  'failed',
  'completion_unknown',
]);

/**
 * Settlement honesty (kernel invariant 10 extended): a timeout is
 * completion_unknown, never failed — the real-world effect may already
 * exist. A succeeded settlement is inseparable from its outcome
 * observation: the schema requires the pairing id and the store commits
 * both in one transaction.
 */
export const ActionSettlementSchema = z
  .object({
    outcome: ActionSettlementOutcomeSchema,
    detail: NullableRationaleSchema,
    observationId: OutcomeObservationIdSchema.nullable(),
    /** True when this settlement was reached through reconciliation, not the original attempt. */
    reconciled: z.boolean(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.outcome === 'succeeded' && value.observationId === null) {
      context.addIssue({
        code: 'custom',
        message:
          'a succeeded settlement must bind the outcome observation that verified it',
      });
    }
  });

export const ActionEventSchema = z
  .object({
    protocol: z.literal('continuum.action-event.v1'),
    actionEventId: ActionEventIdSchema,
    actionId: ActionIdSchema,
    workspaceId: WorkspaceIdSchema,
    kind: ActionEventKindSchema,
    capabilityId: CapabilityIdSchema,
    effectKey: EffectKeySchema,
    attemptNumber: z.number().int().min(1).max(64),
    /** The full request payload; present exactly on 'requested'. */
    request: ActionRequestSchema.nullable(),
    /** Present exactly on 'settled' and 'compensation_settled'. */
    settlement: ActionSettlementSchema.nullable(),
    /** Registered adapter that performed or verified the effect. */
    adapterId: BoundedLabelSchema.nullable(),
    proposalId: ProposalIdSchema,
    actorPrincipalId: PrincipalIdSchema,
    occurredAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if ((value.kind === 'requested') !== (value.request !== null)) {
      issue('exactly the requested event carries the request payload');
    }
    const isSettlement =
      value.kind === 'settled' || value.kind === 'compensation_settled';
    if (isSettlement !== (value.settlement !== null)) {
      issue('exactly settlement events carry a settlement');
    }
    if (value.request !== null) {
      if (value.request.actionId !== value.actionId) {
        issue('request payload does not match the event actionId');
      }
      if (value.request.workspaceId !== value.workspaceId) {
        issue('request payload crosses the workspace boundary');
      }
      if (value.request.effectKey !== value.effectKey) {
        issue('request payload does not match the event effectKey');
      }
      if (value.request.capabilityId !== value.capabilityId) {
        issue('request payload does not match the event capabilityId');
      }
    }
  });

export const ActionStateSchema = z.enum([
  'requested',
  'authorized',
  'started',
  'settled_succeeded',
  'settled_failed',
  'completion_unknown',
  'reconciling',
  'compensation_started',
  'compensated',
  'cancelled',
]);

export const OutcomeObservationMethodSchema = z.enum([
  'read_back',
  'reconciliation_read',
  'operator_attested',
]);

/**
 * A tool success code is a claim; this record is the receipt. The observed
 * hash comes from an independent read of the target system, through the
 * adapter's verify path — never from the execute path's return value.
 */
export const OutcomeObservationSchema = z
  .object({
    protocol: z.literal('continuum.outcome-observation.v1'),
    observationId: OutcomeObservationIdSchema,
    actionId: ActionIdSchema,
    workspaceId: WorkspaceIdSchema,
    method: OutcomeObservationMethodSchema,
    adapterId: BoundedLabelSchema,
    matchesExpected: z.boolean(),
    expectedSha256: Sha256DigestSchema.nullable(),
    observedSha256: Sha256DigestSchema,
    observedSummary: BoundedTextSchema,
    detail: NullableRationaleSchema,
    observedAt: CanonicalTimestampSchema,
  })
  .strict();

// ---------------------------------------------------------------------------
// Impact Graph + Repair Engine
// ---------------------------------------------------------------------------

export const ImpactNodeKindSchema = z.enum([
  'memory',
  'source',
  'intent',
  'constraint',
  'decision',
  'goal',
  'task',
  'action',
  'simulation',
  'external_object',
]);

export const ImpactNodeSchema = z
  .object({
    kind: ImpactNodeKindSchema,
    id: z.string().min(1).max(256),
  })
  .strict();

export const ImpactEdgeKindSchema = z.enum([
  'depends_on',
  'derived_from',
  'produced',
  'affects',
]);

export const ImpactEdgeSchema = z
  .object({
    protocol: z.literal('continuum.impact-edge.v1'),
    impactEdgeId: ImpactEdgeIdSchema,
    workspaceId: WorkspaceIdSchema,
    from: ImpactNodeSchema,
    to: ImpactNodeSchema,
    edgeKind: ImpactEdgeKindSchema,
    detail: NullableRationaleSchema,
    proposalId: ProposalIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.from.kind === value.to.kind &&
      value.from.id === value.to.id
    ) {
      context.addIssue({
        code: 'custom',
        message: 'an impact edge cannot relate a node to itself',
      });
    }
  });

export const RepairAssessmentSchema = z.enum([
  'still_valid',
  'needs_reassessment',
  'already_executed_repair_candidate',
]);

/**
 * Correction propagation output. A repair proposal never applies itself:
 * every recommended change re-enters the gate as its own confirmed action.
 * The traversal path is preserved so the owner can see WHY each item is
 * claimed to be affected — an unexplained repair is itself unverifiable.
 */
export const RepairProposalSchema = z
  .object({
    protocol: z.literal('continuum.repair-proposal.v1'),
    repairProposalId: RepairProposalIdSchema,
    workspaceId: WorkspaceIdSchema,
    correctedRef: ImpactNodeSchema,
    correctionSummary: BoundedTextSchema,
    affected: z
      .array(
        z
          .object({
            ref: ImpactNodeSchema,
            path: z.array(ImpactNodeSchema).max(16),
            assessment: RepairAssessmentSchema,
            reason: BoundedTextSchema,
          })
          .strict(),
      )
      .max(64),
    recommendation: BoundedTextSchema,
    status: z.enum(['open', 'accepted', 'dismissed']),
    createdBy: PrincipalIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict();

// ---------------------------------------------------------------------------
// Capability Gap + Acquisition
// ---------------------------------------------------------------------------

/**
 * "gated" and "absent" are different failures needing different repairs: a
 * capability the registry knows but policy denies is a delegation/consent
 * problem; one the registry has never held is an acquisition problem.
 * Collapsing them is how systems end up faking tools.
 */
export const CapabilityAvailabilitySchema = z.enum([
  'absent',
  'gated',
  'precondition_unmet',
]);

export const CapabilityGapSchema = z
  .object({
    protocol: z.literal('continuum.capability-gap.v1'),
    gapId: CapabilityGapIdSchema,
    workspaceId: WorkspaceIdSchema,
    requiredCapabilityId: CapabilityIdSchema,
    availability: CapabilityAvailabilitySchema,
    neededForGoalId: GoalIdSchema.nullable(),
    neededForTaskId: PlanTaskIdSchema.nullable(),
    detail: BoundedTextSchema,
    status: z.enum(['open', 'acquiring', 'resolved', 'rejected']),
    createdBy: PrincipalIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict();

export const AcquisitionOriginSchema = z.enum([
  'local_adapter',
  'minds_skill',
  'operator_provided',
]);

/**
 * Acquisition ends in an adapter proposal for a developer, never in runtime
 * self-extension: the capability registry is code, and code changes travel
 * code review. 'registered' status therefore asserts a passed shadow test
 * AND that the registry now actually contains the capability.
 */
export const AcquisitionCandidateSchema = z
  .object({
    protocol: z.literal('continuum.acquisition-candidate.v1'),
    candidateId: AcquisitionCandidateIdSchema,
    workspaceId: WorkspaceIdSchema,
    gapId: CapabilityGapIdSchema,
    capabilityId: CapabilityIdSchema,
    origin: AcquisitionOriginSchema,
    riskNotes: BoundedTextSchema,
    checks: z
      .object({
        permissionsReviewed: z.boolean(),
        inputContractReviewed: z.boolean(),
        costReviewed: z.boolean(),
      })
      .strict(),
    shadowTest: z
      .object({
        testedAt: CanonicalTimestampSchema,
        inputSha256: Sha256DigestSchema,
        outputSha256: Sha256DigestSchema,
        passed: z.boolean(),
        detail: BoundedTextSchema,
      })
      .strict()
      .nullable(),
    status: z.enum(['proposed', 'shadow_tested', 'registered', 'rejected']),
    createdBy: PrincipalIdSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (
      (value.status === 'shadow_tested' || value.status === 'registered') &&
      value.shadowTest === null
    ) {
      issue('shadow_tested/registered status requires a recorded shadow test');
    }
    if (value.status === 'registered' && value.shadowTest?.passed !== true) {
      issue('registration requires a passed shadow test');
    }
  });

// ---------------------------------------------------------------------------
// Agency event envelope (append-only journal for the records above)
// ---------------------------------------------------------------------------

export const AgencyRecordKindSchema = z.enum([
  'intent',
  'constraint',
  'decision',
  'goal',
  'task',
  'delegation',
  'repair',
  'gap',
  'acquisition',
]);

export const AgencyRecordSchema = z.discriminatedUnion('protocol', [
  IntentRecordSchema,
  ConstraintRecordSchema,
  DecisionRecordSchema,
  GoalRecordSchema,
  PlanTaskRecordSchema,
  DelegationGrantSchema,
  RepairProposalSchema,
  CapabilityGapSchema,
  AcquisitionCandidateSchema,
]);

export type AgencyRecord = z.infer<typeof AgencyRecordSchema>;
export type AgencyRecordKind = z.infer<typeof AgencyRecordKindSchema>;

const AGENCY_PROTOCOL_TO_KIND: Readonly<
  Record<AgencyRecord['protocol'], AgencyRecordKind>
> = {
  'continuum.intent-record.v1': 'intent',
  'continuum.constraint-record.v1': 'constraint',
  'continuum.decision-record.v1': 'decision',
  'continuum.goal-record.v1': 'goal',
  'continuum.plan-task.v1': 'task',
  'continuum.delegation-grant.v1': 'delegation',
  'continuum.repair-proposal.v1': 'repair',
  'continuum.capability-gap.v1': 'gap',
  'continuum.acquisition-candidate.v1': 'acquisition',
};

/**
 * Exact lifecycle contract for every agency record. Keeping this beside the
 * wire schemas gives storage, controllers, migration checks, and tests one
 * source of truth; a broad "terminal statuses cannot reopen" rule is not
 * enough to reject illegal intermediate jumps.
 */
export const AGENCY_INITIAL_STATUS_BY_PROTOCOL: Readonly<
  Record<AgencyRecord['protocol'], string>
> = Object.freeze({
  'continuum.intent-record.v1': 'active',
  'continuum.constraint-record.v1': 'active',
  'continuum.decision-record.v1': 'active',
  'continuum.goal-record.v1': 'open',
  'continuum.plan-task.v1': 'pending',
  'continuum.delegation-grant.v1': 'active',
  'continuum.repair-proposal.v1': 'open',
  'continuum.capability-gap.v1': 'open',
  'continuum.acquisition-candidate.v1': 'proposed',
});

const statusTransitions = (
  entries: Readonly<Record<string, readonly string[]>>,
): Readonly<Record<string, readonly string[]>> =>
  Object.freeze(
    Object.fromEntries(
      Object.entries(entries).map(([from, to]) => [
        from,
        Object.freeze([...to]),
      ]),
    ),
  );

export const AGENCY_STATUS_TRANSITIONS_BY_PROTOCOL: Readonly<
  Record<
    AgencyRecord['protocol'],
    Readonly<Record<string, readonly string[]>>
  >
> = Object.freeze({
  'continuum.intent-record.v1': statusTransitions({
    active: ['active', 'superseded', 'withdrawn'],
    superseded: ['superseded'],
    withdrawn: ['withdrawn'],
  }),
  'continuum.constraint-record.v1': statusTransitions({
    active: ['active', 'superseded', 'withdrawn'],
    superseded: ['superseded'],
    withdrawn: ['withdrawn'],
  }),
  'continuum.decision-record.v1': statusTransitions({
    active: ['active', 'superseded'],
    superseded: ['superseded'],
  }),
  'continuum.goal-record.v1': statusTransitions({
    open: ['open', 'achieved', 'abandoned'],
    achieved: ['achieved'],
    abandoned: ['abandoned'],
  }),
  'continuum.plan-task.v1': statusTransitions({
    pending: ['pending', 'ready', 'blocked', 'abandoned'],
    ready: ['ready', 'in_progress', 'blocked', 'abandoned'],
    in_progress: [
      'in_progress',
      'blocked',
      'done_unverified',
      'done_verified',
      'abandoned',
    ],
    blocked: ['blocked', 'ready', 'in_progress', 'abandoned'],
    done_unverified: ['done_unverified', 'in_progress', 'done_verified', 'abandoned'],
    done_verified: ['done_verified'],
    abandoned: ['abandoned'],
  }),
  'continuum.delegation-grant.v1': statusTransitions({
    active: ['active', 'revoked', 'expired'],
    revoked: ['revoked'],
    expired: ['expired'],
  }),
  'continuum.repair-proposal.v1': statusTransitions({
    open: ['open', 'accepted', 'dismissed'],
    accepted: ['accepted'],
    dismissed: ['dismissed'],
  }),
  'continuum.capability-gap.v1': statusTransitions({
    open: ['open', 'acquiring', 'resolved', 'rejected'],
    acquiring: ['acquiring', 'resolved', 'rejected'],
    resolved: ['resolved'],
    rejected: ['rejected'],
  }),
  'continuum.acquisition-candidate.v1': statusTransitions({
    proposed: ['proposed', 'shadow_tested', 'rejected'],
    shadow_tested: ['shadow_tested', 'registered', 'rejected'],
    registered: ['registered'],
    rejected: ['rejected'],
  }),
});

export const agencyInitialStatus = (record: AgencyRecord): string =>
  AGENCY_INITIAL_STATUS_BY_PROTOCOL[record.protocol];

export const agencyStatusTransitionAllowed = (
  previous: AgencyRecord,
  next: AgencyRecord,
): boolean =>
  previous.protocol === next.protocol &&
  (AGENCY_STATUS_TRANSITIONS_BY_PROTOCOL[previous.protocol][previous.status] ??
    []).includes(next.status);

export const agencyRecordKind = (record: AgencyRecord): AgencyRecordKind =>
  AGENCY_PROTOCOL_TO_KIND[record.protocol];

export const agencyRecordId = (record: AgencyRecord): string => {
  switch (record.protocol) {
    case 'continuum.intent-record.v1':
      return record.intentId;
    case 'continuum.constraint-record.v1':
      return record.constraintId;
    case 'continuum.decision-record.v1':
      return record.decisionRecordId;
    case 'continuum.goal-record.v1':
      return record.goalId;
    case 'continuum.plan-task.v1':
      return record.taskId;
    case 'continuum.delegation-grant.v1':
      return record.grantId;
    case 'continuum.repair-proposal.v1':
      return record.repairProposalId;
    case 'continuum.capability-gap.v1':
      return record.gapId;
    case 'continuum.acquisition-candidate.v1':
      return record.candidateId;
  }
};

export const agencyRecordStatus = (record: AgencyRecord): string =>
  record.status;

export const AgencyEventKindSchema = z.enum(['declared', 'updated']);

/**
 * One append-only journal entry per declaration or lifecycle change. Every
 * event carries the FULL record snapshot (projection = latest snapshot per
 * recordId) and the gate proposal that authorised it — agency records are
 * gate-born, with no ungated write path.
 */
export const AgencyEventSchema = z
  .object({
    protocol: z.literal('continuum.agency-event.v1'),
    agencyEventId: AgencyEventIdSchema,
    workspaceId: WorkspaceIdSchema,
    recordKind: AgencyRecordKindSchema,
    recordId: z.string().min(1).max(256),
    kind: AgencyEventKindSchema,
    record: AgencyRecordSchema,
    /** Present exactly on 'updated': what changed and why, in one line. */
    changeSummary: BoundedLabelSchema.nullable(),
    actorPrincipalId: PrincipalIdSchema,
    proposalId: ProposalIdSchema,
    occurredAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if ((value.kind === 'updated') !== (value.changeSummary !== null)) {
      issue('exactly updated events carry a change summary');
    }
    if (agencyRecordKind(value.record) !== value.recordKind) {
      issue('record payload does not match the event recordKind');
    }
    if (agencyRecordId(value.record) !== value.recordId) {
      issue('record payload does not match the event recordId');
    }
    if (value.record.workspaceId !== value.workspaceId) {
      issue('record payload crosses the workspace boundary');
    }
  });

// ---------------------------------------------------------------------------
// Context Compiler
// ---------------------------------------------------------------------------

export const ContextExclusionReasonSchema = z.enum([
  'superseded',
  'withdrawn',
  'out_of_scope',
  'rejected',
  'expired',
  'budget',
]);

/**
 * The verified world-slice handed to any reasoning seat. Superseded and
 * out-of-scope records are excluded from the payload but listed in
 * `excluded` — the Mind cannot be contaminated by stale authority, and the
 * audit trail still shows exactly what was withheld and why. contentSha256
 * covers the package with itself blanked, so receipts can bind the exact
 * compiled slice.
 */
export const ContextPackageSchema = z
  .object({
    protocol: z.literal('continuum.context-package.v1'),
    contextId: ContextPackageIdSchema,
    workspaceId: WorkspaceIdSchema,
    purpose: BoundedTextSchema,
    scopePath: MemoryScopePathSchema,
    goalId: GoalIdSchema.nullable(),
    activeIntents: z.array(IntentRecordSchema).max(32),
    activeConstraints: z.array(ConstraintRecordSchema).max(64),
    relevantDecisions: z.array(DecisionRecordSchema).max(32),
    approvedMemories: z
      .array(
        z
          .object({
            memoryId: MemoryIdSchema,
            statement: BoundedTextSchema,
            scopePath: MemoryScopePathSchema,
          })
          .strict(),
      )
      .max(128),
    openGoals: z.array(GoalRecordSchema).max(32),
    openTasks: z.array(PlanTaskRecordSchema).max(64),
    openAttentionCardIds: z.array(AttentionCardIdSchema).max(32),
    availableCapabilities: z
      .array(
        z
          .object({
            capabilityId: CapabilityIdSchema,
            riskLevel: z.enum(['low', 'medium', 'high']),
            mindVerdictPreview: PolicyVerdictSchema,
          })
          .strict(),
      )
      .max(64),
    capabilityGaps: z.array(CapabilityGapSchema).max(32),
    unknowns: z.array(BoundedTextSchema).max(32),
    conflicts: z.array(BoundedTextSchema).max(32),
    excluded: z
      .array(
        z
          .object({
            ref: ImpactNodeSchema,
            reason: ContextExclusionReasonSchema,
          })
          .strict(),
      )
      .max(128),
    compiledAt: CanonicalTimestampSchema,
    contentSha256: Sha256DigestSchema,
  })
  .strict();

// ---------------------------------------------------------------------------
// Outcome Learning (computed projection, never stored authority)
// ---------------------------------------------------------------------------

/**
 * Two-sided by construction: verified successes and execution failures
 * price errors of action; declined/voided/unconfirmed counts price errors
 * of inaction. A reliability model that counts only one direction can only
 * ever recommend more caution — this one cannot ratchet.
 */
export const CapabilityReliabilitySchema = z
  .object({
    protocol: z.literal('continuum.capability-reliability.v1'),
    capabilityId: CapabilityIdSchema,
    windowFrom: CanonicalTimestampSchema.nullable(),
    windowTo: CanonicalTimestampSchema,
    attempts: z.number().int().nonnegative(),
    /** Successful gate executions, including capabilities with no action plane. */
    gateExecutions: z.number().int().nonnegative(),
    verifiedSuccesses: z.number().int().nonnegative(),
    unverifiedSuccesses: z.number().int().nonnegative(),
    executionFailures: z.number().int().nonnegative(),
    completionUnknown: z.number().int().nonnegative(),
    compensations: z.number().int().nonnegative(),
    declinedByPolicy: z.number().int().nonnegative(),
    voidedStale: z.number().int().nonnegative(),
    voidedExpired: z.number().int().nonnegative(),
    confirmRequiredNotExecuted: z.number().int().nonnegative(),
    userCorrections: z.number().int().nonnegative(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Idea provenance
// ---------------------------------------------------------------------------

export const IdeaOriginSchema = z.enum([
  'continuum_original',
  'video_inspired',
  'clean_room_derived',
  'minds_platform',
  'industry_standard',
  'session_derived',
]);

export type IdeaOrigin = z.infer<typeof IdeaOriginSchema>;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DeclarationStatus = z.infer<typeof DeclarationStatusSchema>;
export type IntentRecord = z.infer<typeof IntentRecordSchema>;
export type ConstraintEffect = z.infer<typeof ConstraintEffectSchema>;
export type ConstraintMachineCheck = z.infer<
  typeof ConstraintMachineCheckSchema
>;
export type ConstraintRecord = z.infer<typeof ConstraintRecordSchema>;
export type DecisionRecord = z.infer<typeof DecisionRecordSchema>;
export type GoalRecord = z.infer<typeof GoalRecordSchema>;
export type PlanTaskStatus = z.infer<typeof PlanTaskStatusSchema>;
export type TaskPrecondition = z.infer<typeof TaskPreconditionSchema>;
export type PlanTaskRecord = z.infer<typeof PlanTaskRecordSchema>;
export type DelegationGrant = z.infer<typeof DelegationGrantSchema>;
export type ActionRequest = z.infer<typeof ActionRequestSchema>;
export type ActionEventKind = z.infer<typeof ActionEventKindSchema>;
export type ActionSettlementOutcome = z.infer<
  typeof ActionSettlementOutcomeSchema
>;
export type ActionSettlement = z.infer<typeof ActionSettlementSchema>;
export type ActionEvent = z.infer<typeof ActionEventSchema>;
export type ActionState = z.infer<typeof ActionStateSchema>;
export type OutcomeObservationMethod = z.infer<
  typeof OutcomeObservationMethodSchema
>;
export type OutcomeObservation = z.infer<typeof OutcomeObservationSchema>;
export type ImpactNodeKind = z.infer<typeof ImpactNodeKindSchema>;
export type ImpactNode = z.infer<typeof ImpactNodeSchema>;
export type ImpactEdgeKind = z.infer<typeof ImpactEdgeKindSchema>;
export type ImpactEdge = z.infer<typeof ImpactEdgeSchema>;
export type RepairAssessment = z.infer<typeof RepairAssessmentSchema>;
export type RepairProposal = z.infer<typeof RepairProposalSchema>;
export type CapabilityAvailability = z.infer<
  typeof CapabilityAvailabilitySchema
>;
export type CapabilityGap = z.infer<typeof CapabilityGapSchema>;
export type AcquisitionOrigin = z.infer<typeof AcquisitionOriginSchema>;
export type AcquisitionCandidate = z.infer<typeof AcquisitionCandidateSchema>;
export type AgencyEventKind = z.infer<typeof AgencyEventKindSchema>;
export type AgencyEvent = z.infer<typeof AgencyEventSchema>;
export type ContextExclusionReason = z.infer<
  typeof ContextExclusionReasonSchema
>;
export type ContextPackage = z.infer<typeof ContextPackageSchema>;
export type CapabilityReliability = z.infer<typeof CapabilityReliabilitySchema>;
