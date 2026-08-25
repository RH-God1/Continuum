import {
  AgencyRecordSchema,
  AttentionCardIdSchema,
  ImpactEdgeSchema,
  AttentionCardSchema,
  BoundedTextSchema,
  CanonicalTimestampSchema,
  ColophonProjectIdSchema,
  ConflictResolutionActionSchema,
  ExecutionReceiptSchema,
  InteractionIdSchema,
  MANUAL_CANDIDATE_RECEIPT_VERBS,
  MemoryScopePathSchema,
  MemoryTypeSchema,
  NullableRationaleSchema,
  MemoryIdSchema,
  MindsTaskGateExecutionReferenceSchema,
  ConfirmedMindsTaskPreparationSchema,
  PolicyDecisionSchema,
  PrincipalBindingSchema,
  ProposalEnvelopeSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  SimulationIdSchema,
  SimulationProposalSchema,
  SimulationProviderSchema,
  SimulationRecordSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  agencyRecordId,
  agencyRecordKind,
  mindsCapabilityIdForVariant,
  type ActionEvent,
  type AgencyRecord,
  type ConstraintRecord,
  type DelegationGrant,
  type ExecutionReceipt,
  type ImpactEdge,
  type OutcomeObservation,
  type PolicyDecision,
  type PrincipalBinding,
  type ProjectionCursor,
  type AttentionCard,
  type AttentionLifecycleEvent,
  type ProposalEnvelope,
  type ProvenanceLabel,
  type SimulationRecord,
  type SourceEvent,
  type ConfirmedMindsTaskPreparation,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
  type Sha256Digest,
} from '@continuum/memory-kernel';
import { combineTaint, sourceProvenance } from '@continuum/memory-domain';
import { resolveConstraints, resolveDelegation } from '@continuum/agency';
import {
  ContinuumSQLiteStore,
  type AppendMindsAuditInput,
} from '@continuum/storage-sqlite';
import { z } from 'zod';

import {
  ActionAdapterRegistry,
  type ActionAdapter,
} from './action-adapters.js';
import {
  buildAgencyDeclarationPlan,
  derivedEdgesForRecord,
} from './agency-declarations.js';
import { assertCorrectedRefExists } from './agency-desk.js';
import { CAPABILITY_REGISTRY, findCapability } from './capabilities.js';
import {
  attentionRuleAllowsCardKind,
  findAttentionRule,
  materializeAttentionCard,
} from './attention-rules.js';
import { CaptureToMemoryController } from './capture-controller.js';
import {
  COLOPHON_CAPABILITY_IDS,
  colophonMutationPresentation,
  colophonProjectSliceSha256,
  parseColophonMutationPlan,
  type ColophonMutationPlan,
} from './colophon-controller.js';
import {
  COLOPHON_SEAL_IMPORT_CAPABILITY_ID,
  colophonSealImportPresentation,
  parseColophonSealImportPlan,
  type ColophonSealImportPlan,
} from './colophon-seal-controller.js';
import { assembleCreativeSlice } from './creative-slice.js';
import { buildNoteCapturePlan } from './capture-note.js';
import { deterministicId } from './ids.js';
import { buildMindsTaskConfirmationPresentation } from './minds-task-coordinator.js';
import type { MindsTaskPreparationPreview } from './minds-task-preparation.js';
import { NOTE_CAPTURE_CONTROLLER_SERVICE_ID } from './service-identities.js';
import { evaluateProposal, type PolicyStoredInputs } from './policy.js';
import {
  actionExecutionPresentation,
  actionRequestPresentation,
  agencyDeclarationPresentation,
  conflictResolutionPresentation,
  noteCapturePresentation,
  reviewPresentation,
  simulationPromotionPresentation,
  type ConfirmationPresentation,
} from './presentations.js';
import {
  SIMULATION_PROMOTION_CONTROLLER_SERVICE_ID,
  buildSimulationPromotionPlan,
} from './promote-simulation.js';

const fail = (message: string): never => {
  throw new Error(message);
};

export type GatePersistenceRecovery =
  | 'retry_after_storage_recovers'
  | 'reconcile_action';

interface GatePersistenceContext {
  readonly actionId: string | null;
  readonly effectStatus: 'not_started' | 'unknown';
  readonly recovery: GatePersistenceRecovery;
}

const NO_EFFECT_PERSISTENCE: GatePersistenceContext = Object.freeze({
  actionId: null,
  effectStatus: 'not_started',
  recovery: 'retry_after_storage_recovers',
});

/**
 * A gate result is not a receipt until the authoritative store accepts it.
 * This error is deliberately structured so HTTP/CLI callers can distinguish
 * storage unavailability from a rejected proposal without pretending that an
 * in-memory receipt was persisted.
 */
export class GatePersistenceUnavailableError extends Error {
  readonly code = 'GATE_PERSISTENCE_UNAVAILABLE' as const;
  readonly workspaceId: string;
  readonly proposalId: string;
  readonly capabilityId: string;
  readonly actionId: string | null;
  readonly effectStatus: 'not_started' | 'unknown';
  readonly recovery: GatePersistenceRecovery;

  constructor(input: {
    readonly workspaceId: string;
    readonly proposalId: string;
    readonly capabilityId: string;
    readonly actionId: string | null;
    readonly effectStatus: 'not_started' | 'unknown';
    readonly recovery: GatePersistenceRecovery;
  }) {
    super(
      input.recovery === 'reconcile_action'
        ? 'the gate could not persist the outcome; the action must be reconciled before any retry'
        : 'the gate could not persist its receipt; retry only after storage recovers',
    );
    this.name = 'GatePersistenceUnavailableError';
    this.workspaceId = input.workspaceId;
    this.proposalId = input.proposalId;
    this.capabilityId = input.capabilityId;
    this.actionId = input.actionId;
    this.effectStatus = input.effectStatus;
    this.recovery = input.recovery;
  }
}

const unique = (values: readonly string[]): readonly string[] =>
  Object.freeze([...new Set(values)].sort());

/**
 * Capabilities whose dispatch performs a real effect through an adapter.
 * They run only through executeAction(), never the synchronous execute()
 * path — an effect that could be triggered from two entry points would
 * eventually be triggered from the one with fewer checks.
 */
/**
 * Derived from the registry, never hand-listed. ADR-002 forbids a
 * hand-maintained copy of anything the registry already states, because
 * the copy drifts — and here the drift would be a real effect reachable
 * from the synchronous path that skips the whole async honesty chain.
 */
export const ADAPTER_BACKED_CAPABILITY_IDS: ReadonlySet<string> = new Set(
  CAPABILITY_REGISTRY.filter(
    (capability) =>
      (capability.effectDomain === 'local_effect' ||
        capability.effectDomain === 'preparation') &&
      capability.dispatch === 'gate' &&
      // Operations ON an action are not themselves adapter-backed effects.
      !capability.capabilityId.startsWith('action.'),
  ).map((capability) => capability.capabilityId),
);
const ADAPTER_BACKED_CAPABILITIES = ADAPTER_BACKED_CAPABILITY_IDS;

/** Operations ON an action, as opposed to the action's own capability. */
const COMPENSATION_CAPABILITY = 'action.compensate';
const RECONCILE_CAPABILITY = 'action.reconcile';
const CANCEL_CAPABILITY = 'action.cancel';
const COLOPHON_CAPABILITIES: ReadonlySet<string> = new Set(
  COLOPHON_CAPABILITY_IDS,
);

/** Memory evidence a declaration cites, for taint re-derivation. */
const agencyEvidenceMemoryIds = (record: AgencyRecord): readonly string[] => {
  switch (record.protocol) {
    case 'continuum.intent-record.v1':
    case 'continuum.constraint-record.v1':
    case 'continuum.decision-record.v1':
    case 'continuum.goal-record.v1':
      return record.evidenceMemoryIds;
    default:
      return [];
  }
};

/** The record a declaration supersedes, for CAS slice computation. */
const supersededIdOf = (record: AgencyRecord): string | null => {
  switch (record.protocol) {
    case 'continuum.intent-record.v1':
      return record.supersedesIntentId;
    case 'continuum.constraint-record.v1':
      return record.supersedesConstraintId;
    case 'continuum.decision-record.v1':
      return record.supersedesDecisionRecordId;
    default:
      return null;
  }
};

/** The scope a declaration governs, for constraint and delegation matching. */
const agencyRecordScopePath = (record: AgencyRecord): string => {
  switch (record.protocol) {
    case 'continuum.intent-record.v1':
      return record.scope.scopePath;
    case 'continuum.constraint-record.v1':
      return record.scope.scopePath;
    case 'continuum.delegation-grant.v1':
      return record.scopePath;
    default:
      return '/';
  }
};

export const GateReviewRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    memoryId: MemoryIdSchema,
    expectedVersion: z.number().int().positive(),
    action: z.enum(['APPROVE', 'REJECT', 'RETRACT']),
    rationale: NullableRationaleSchema,
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export const GateResolutionRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    memoryId: MemoryIdSchema,
    expectedVersion: z.number().int().positive(),
    action: ConflictResolutionActionSchema,
    rationale: NullableRationaleSchema,
    correction: z
      .object({
        statement: z.string().min(1).max(8_000),
        scopePath: z.string().optional(),
      })
      .strict()
      .optional(),
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export const GateContinuationRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    brief: BoundedTextSchema,
    scopePath: MemoryScopePathSchema,
    provider: SimulationProviderSchema,
    concepts: z.array(SimulationProposalSchema).length(3),
    interactionId: InteractionIdSchema.nullable(),
    /**
     * Hash of the creative slice the concepts were GENERATED from, computed
     * before generation started. The gate stamps it verbatim so execution's
     * CAS check covers the whole generation window — recomputing here would
     * bless concepts generated against a slice that has since moved.
     */
    sliceSha256: Sha256DigestSchema,
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const remoteProvider =
      value.provider === 'mind' || value.provider === 'stateless';
    if (remoteProvider !== (value.interactionId !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'exactly a remote provider binds an interactionId',
      });
    }
  });

export const GateSimulationPromotionRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    simulationId: SimulationIdSchema,
    conceptIndex: z.number().int().min(0).max(2),
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export const GateNoteCaptureRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    note: z
      .object({
        subject: z.string().trim().min(1).max(250),
        claim: z.string().trim().min(1).max(2_000),
        type: MemoryTypeSchema.exclude(['simulation']),
        scopePath: MemoryScopePathSchema,
        note: z.string().trim().max(1_000).nullable(),
      })
      .strict(),
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export const GateAttentionEmissionRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    card: AttentionCardSchema,
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (value.card.workspaceId !== value.workspaceId) {
      issue('attention card crosses the workspace boundary');
    }
    const registered = findAttentionRule(
      value.card.ruleId,
      value.card.ruleVersion,
    );
    if (registered === null) {
      issue('attention card names an unregistered rule identity');
    } else if (
      !attentionRuleAllowsCardKind(
        value.card.ruleId,
        value.card.ruleVersion,
        value.card.kind,
      )
    ) {
      issue(
        `attention rule ${value.card.ruleId}@${value.card.ruleVersion} is not authorized for card kind ${value.card.kind}`,
      );
    }
    if (
      value.principal.kind === 'worker' &&
      (value.principal.ruleId !== value.card.ruleId ||
        value.principal.ruleVersion !== value.card.ruleVersion)
    ) {
      issue('a worker may only emit cards of its own registered rule');
    }
  });

export const AttentionActionKindSchema = z.enum([
  'viewed',
  'dismissed',
  'snoozed',
  'acted',
]);

export const GateAttentionActionRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    cardId: AttentionCardIdSchema,
    action: AttentionActionKindSchema,
    snoozedUntil: CanonicalTimestampSchema.nullable(),
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.action === 'snoozed') !== (value.snoozedUntil !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'exactly the snoozed action carries snoozedUntil',
      });
    }
  });

export type GateReviewRequest = z.infer<typeof GateReviewRequestSchema>;
export type GateResolutionRequest = z.infer<typeof GateResolutionRequestSchema>;
export type GateContinuationRequest = z.infer<
  typeof GateContinuationRequestSchema
>;
export type GateSimulationPromotionRequest = z.infer<
  typeof GateSimulationPromotionRequestSchema
>;
export type GateNoteCaptureRequest = z.infer<
  typeof GateNoteCaptureRequestSchema
>;
export type GateAttentionEmissionRequest = z.infer<
  typeof GateAttentionEmissionRequestSchema
>;
export type GateAttentionActionRequest = z.infer<
  typeof GateAttentionActionRequestSchema
>;

export interface CompiledProposal {
  readonly proposal: ProposalEnvelope;
  readonly input: JsonValue;
  /** Exact controller-rendered object the human must see before execution. */
  readonly confirmationPresentation: ConfirmationPresentation | null;
  /** Convenience digest; execution re-derives it and never trusts this field. */
  readonly confirmationPresentationSha256: Sha256Digest | null;
}

export const GateConfirmationSchema = z
  .object({
    confirmedBy: UserIdSchema,
    confirmedAt: CanonicalTimestampSchema,
    renderedContextSha256: Sha256DigestSchema.nullable(),
  })
  .strict();

export type GateConfirmation = z.infer<typeof GateConfirmationSchema>;

const GateDeferredMindsActionRequestSchema = z
  .object({
    current: z.unknown(),
    preparation: ConfirmedMindsTaskPreparationSchema,
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export interface GateDeferredMindsActionRequest {
  readonly current: MindsTaskPreparationPreview;
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly principal: PrincipalBinding;
  readonly at: string;
}

export interface GateExecution {
  readonly receipt: ExecutionReceipt;
  readonly result: unknown;
}

type ReceiptFactory = (
  outcome: ExecutionReceipt['outcome'],
  detail: string | null,
  eventIds?: readonly string[],
) => ExecutionReceipt;

type FinishFactory = (
  built: ExecutionReceipt,
  result: unknown,
  persistenceContext: GatePersistenceContext,
) => GateExecution;

type BeforeEffectFinishFactory = (
  built: ExecutionReceipt,
  result?: unknown,
) => GateExecution;

/** Either a terminal (already-receipted) outcome or a verified go-ahead. */
type GatePreflight =
  | { readonly terminal: GateExecution }
  | {
      readonly terminal: null;
      readonly proposal: ProposalEnvelope;
      readonly decision: PolicyDecision;
      readonly now: string;
      readonly executionInput: JsonValue;
      readonly confirmation: GateConfirmation | null;
      readonly receipt: ReceiptFactory;
      readonly finish: FinishFactory;
      readonly finishBeforeEffect: BeforeEffectFinishFactory;
    };

export const GateAgencyDeclarationRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    record: AgencyRecordSchema,
    kind: z.enum(['declared', 'updated']),
    changeSummary: z.string().min(1).max(256).nullable(),
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.kind === 'updated') !== (value.changeSummary !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'exactly an update carries a change summary',
      });
    }
  });

export const GateActionRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    capabilityId: z.string().min(1).max(128),
    params: z.record(z.string().max(128), z.unknown()),
    goalId: z.string().min(1).max(128).nullable(),
    taskId: z.string().min(1).max(128).nullable(),
    /**
     * The scope this action operates in. Without it every action was
     * evaluated at '/', and a grant scoped to anything narrower could
     * never authorize one — inverting the containment property scoped
     * grants exist to provide.
     */
    scopePath: MemoryScopePathSchema.default('/'),
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export const GateActionExecutionRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    actionId: z.string().min(1).max(128),
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export type GateAgencyDeclarationRequest = z.infer<
  typeof GateAgencyDeclarationRequestSchema
>;
export type GateActionRequest = z.input<typeof GateActionRequestSchema>;
export type GateActionExecutionRequest = z.infer<
  typeof GateActionExecutionRequestSchema
>;

export interface ProposalGateOptions {
  readonly store: ContinuumSQLiteStore;
  readonly controller: CaptureToMemoryController;
  /** Adapters backing local/external effects; absent means no action plane. */
  readonly adapters?: ActionAdapterRegistry;
}

/**
 * The first Controller gate of the principal system (ADR-002). One codepath
 * for every principal: compile → decide (deterministic policy) → execute
 * (decision re-derivation, expiry, confirmation obligations, CAS freshness
 * against the slice the proposal reasoned over, dispatch, receipt).
 * Verdicts are never trusted from the caller — the gate re-derives them.
 */
export class ProposalGate {
  readonly #store: ContinuumSQLiteStore;
  readonly #controller: CaptureToMemoryController;
  readonly #adapters: ActionAdapterRegistry | null;

  constructor(options: ProposalGateOptions) {
    this.#store = options.store;
    this.#controller = options.controller;
    this.#adapters = options.adapters ?? null;
  }

  /** Capability IDs this gate can actually dispatch right now. */
  reachableCapabilityIds(): readonly string[] {
    return [
      ...CAPABILITY_REGISTRY.filter((entry) => entry.dispatch === 'gate')
        .map((entry) => entry.capabilityId)
        .filter(
          (capabilityId) =>
            !ADAPTER_BACKED_CAPABILITIES.has(capabilityId) ||
            this.#adapters?.find(capabilityId) != null,
        ),
    ].sort();
  }

  /**
   * The stored-state inputs policy weighs beyond the proposal: declared
   * constraints and (for non-human principals) delegation. Hashing the
   * exact slice lets execution detect that the governing rules moved
   * between decide and execute and void the decision instead of acting on
   * a stale reading of authority.
   */
  #storedInputs(
    proposal: {
      readonly proposalId: string;
      readonly workspaceId: string;
      readonly capabilityId: string;
      readonly principal: PrincipalBinding;
    },
    scopePath: string,
    now: string,
  ): PolicyStoredInputs {
    const constraints = this.#store
      .listAgencyRecords(proposal.workspaceId, { kinds: ['constraint'] })
      .map((entry) => entry.record)
      .filter(
        (record): record is ConstraintRecord =>
          record.protocol === 'continuum.constraint-record.v1',
      );
    const grants = this.#store
      .listAgencyRecords(proposal.workspaceId, { kinds: ['delegation'] })
      .map((entry) => entry.record)
      .filter(
        (record): record is DelegationGrant =>
          record.protocol === 'continuum.delegation-grant.v1',
      );
    const resolution = resolveConstraints(constraints, {
      capabilityId: proposal.capabilityId,
      principalKind: proposal.principal.kind,
      scopePath,
    });
    // Humans hold no grants, so the lookup is pure cost on the common path.
    const usesByGrantId =
      proposal.principal.kind === 'human'
        ? {}
        : this.#store.delegationUsesByGrantIdExcludingProposal(
            proposal.workspaceId,
            proposal.proposalId,
          );
    const delegation = resolveDelegation(grants, {
      principalId: proposal.principal.principalId,
      principalKind: proposal.principal.kind,
      capabilityId: proposal.capabilityId,
      scopePath,
      now,
      usesByGrantId,
    });
    return {
      constraintCap: resolution.cap,
      appliedConstraintIds: resolution.applied.map(
        (entry) => entry.constraintId,
      ),
      delegation: {
        granted: delegation.granted,
        grantId: delegation.grantId,
        reason: delegation.reason,
      },
      sliceSha256: sha256CanonicalJson(
        cloneAndFreezeJson({
          constraints: constraints
            .map((constraint) => ({
              constraintId: constraint.constraintId,
              status: constraint.status,
              scope: constraint.scope,
              machineCheck: constraint.machineCheck,
            }))
            .sort((left, right) =>
              left.constraintId.localeCompare(right.constraintId),
            ),
          grants: grants
            .map((grant) => ({
              grantId: grant.grantId,
              status: grant.status,
              capabilityIds: grant.capabilityIds,
              scopePath: grant.scopePath,
              expiresAt: grant.expiresAt,
              granteePrincipalId: grant.granteePrincipalId,
              maxUses: grant.maxUses,
              used: usesByGrantId[grant.grantId] ?? 0,
            }))
            .sort((left, right) => left.grantId.localeCompare(right.grantId)),
          principalKind: proposal.principal.kind,
          principalId: proposal.principal.principalId,
          capabilityId: proposal.capabilityId,
          scopePath,
          // Grant expiry is time-dependent, so the slice must move when the
          // delegation verdict moves; otherwise an expired grant would still
          // re-derive to the decision that was made while it was live.
          delegationGranted: delegation.granted,
        } as unknown as JsonValue) as JsonValue,
      ),
    };
  }

  /**
   * The Workspace's registered human operator, from the independent local
   * authority chain. Null when no operator has ever been bound — in which case a non-human
   * principal has nobody to confirm on behalf of, and the gate says so
   * rather than accepting an unverifiable id.
   */
  #registeredOperator(workspaceId: string): string | null {
    return (
      this.#store.getActiveWorkspaceOperatorBinding(workspaceId)
        ?.operatorUserId ?? null
    );
  }

  /**
   * The scope a proposal governs, for constraint and delegation matching.
   * Capabilities that name a scope carry it in their input; the rest are
   * evaluated at the workspace root, which is the conservative reading for
   * restrictive constraints and the strictest one for permissive grants.
   */
  #scopeForProposal(input: JsonValue): string {
    const record = input as Record<string, unknown>;
    const scopePath = record['scopePath'];
    return typeof scopePath === 'string' && scopePath.startsWith('/')
      ? scopePath
      : '/';
  }

  compileReview(rawRequest: GateReviewRequest): CompiledProposal {
    const request = GateReviewRequestSchema.parse(rawRequest);
    const evidence = this.#reviewEvidence(request.workspaceId, request.memoryId);
    const input = cloneAndFreezeJson({
      kind: 'memory.review',
      requestId: request.requestId,
      memoryId: request.memoryId,
      expectedVersion: request.expectedVersion,
      action: request.action,
      rationale: request.rationale,
    }) as JsonValue;
    return this.#compile({
      request,
      capabilityId:
        request.action === 'APPROVE'
          ? 'memory.review.approve'
          : request.action === 'REJECT'
            ? 'memory.review.reject'
            : 'memory.retract',
      input,
      evidenceMemoryIds: [request.memoryId],
      evidence,
    });
  }

  compileResolution(rawRequest: GateResolutionRequest): CompiledProposal {
    const request = GateResolutionRequestSchema.parse(rawRequest);
    const evidence = this.#resolutionEvidence(
      request.workspaceId,
      request.memoryId,
    );
    const input = cloneAndFreezeJson({
      kind: 'conflict.resolve',
      requestId: request.requestId,
      memoryId: request.memoryId,
      expectedVersion: request.expectedVersion,
      action: request.action,
      rationale: request.rationale,
      correction: request.correction ?? null,
    }) as JsonValue;
    return this.#compile({
      request,
      capabilityId: 'conflict.resolve',
      input,
      evidenceMemoryIds: evidence.memoryIds,
      evidence,
    });
  }

  /**
   * Step 10: a continuation batch (already generated, by any provider)
   * compiles into the same envelope as every other principal action. The
   * committed input binds the exact concepts, brief, provider, and — for a
   * live Mind — the upstream interactionId, so the input hash covers the
   * full generation identity.
   */
  compileContinuation(rawRequest: GateContinuationRequest): CompiledProposal {
    const request = GateContinuationRequestSchema.parse(rawRequest);
    const citedMemoryIds = unique(
      request.concepts.flatMap((concept) => [
        ...concept.respectsMemoryIds,
        ...concept.challengesMemoryIds,
      ]),
    );
    const evidence = this.#continuationEvidence(
      request.workspaceId,
      citedMemoryIds,
    );
    const input = cloneAndFreezeJson({
      kind: 'simulation.continue',
      requestId: request.requestId,
      brief: request.brief,
      scopePath: request.scopePath,
      provider: request.provider,
      interactionId: request.interactionId,
      concepts: request.concepts,
    }) as JsonValue;
    return this.#compile({
      request,
      capabilityId: 'simulation.continue',
      input,
      evidenceMemoryIds: citedMemoryIds,
      evidence,
      sliceSha256Override: request.sliceSha256,
    });
  }

  /** Step 12: adopting one simulation concept is an authority-affecting gate action. */
  compileSimulationPromotion(
    rawRequest: GateSimulationPromotionRequest,
  ): CompiledProposal {
    const request = GateSimulationPromotionRequestSchema.parse(rawRequest);
    const simulation = this.#store
      .listSimulationRecords(request.workspaceId)
      .find((record) => record.simulationId === request.simulationId);
    if (simulation === undefined) {
      return fail('promotion names an absent or cross-workspace simulation');
    }
    const concept = simulation.concepts[request.conceptIndex];
    if (concept === undefined) {
      return fail('promotion names an absent concept index');
    }
    const evidenceMemoryIds = unique([
      ...concept.respectsMemoryIds,
      ...concept.challengesMemoryIds,
    ]);
    const storedEvidence = this.#continuationEvidence(
      request.workspaceId,
      evidenceMemoryIds,
    );
    const evidence = {
      sourceIds: storedEvidence.sourceIds,
      taint:
        simulation.provider === 'mind' || simulation.provider === 'stateless'
          ? ('external_untrusted' as const)
          : storedEvidence.taint,
    };
    const input = cloneAndFreezeJson({
      kind: 'simulation.promote',
      requestId: request.requestId,
      simulationId: request.simulationId,
      conceptIndex: request.conceptIndex,
    }) as JsonValue;
    return this.#compile({
      request,
      capabilityId: 'simulation.promote',
      input,
      evidenceMemoryIds,
      evidence,
    });
  }

  /**
   * The owner writing something down. No cited memories, so no evidence to
   * inherit taint from: the source is the owner's own act, which is
   * user_authored by construction.
   */
  compileNoteCapture(rawRequest: GateNoteCaptureRequest): CompiledProposal {
    const request = GateNoteCaptureRequestSchema.parse(rawRequest);
    const input = cloneAndFreezeJson({
      kind: 'memory.note.capture',
      requestId: request.requestId,
      ...request.note,
    }) as JsonValue;
    return this.#compile({
      request,
      capabilityId: 'memory.note.capture',
      input,
      evidenceMemoryIds: [],
      evidence: { sourceIds: [], taint: 'user_authored' },
    });
  }

  /** Step 11: a worker emission compiles into the same envelope. */
  compileAttentionEmission(
    rawRequest: GateAttentionEmissionRequest,
  ): CompiledProposal {
    const request = GateAttentionEmissionRequestSchema.parse(rawRequest);
    const rule = findAttentionRule(
      request.card.ruleId,
      request.card.ruleVersion,
    );
    if (rule === null) {
      return fail('attention card names an unregistered rule identity');
    }
    const context = {
      store: this.#store,
      workspaceId: request.workspaceId,
      nowIso: request.at,
    };
    const matchingSeeds = rule
      .derive(context)
      .filter((seed) => seed.dedupeKey === request.card.dedupeKey);
    if (
      matchingSeeds.length !== 1 ||
      sha256CanonicalJson(
        materializeAttentionCard(context, rule, matchingSeeds[0]!),
      ) !== sha256CanonicalJson(request.card)
    ) {
      return fail(
        `attention card does not match the current deterministic derivation for ${rule.ruleId}@${rule.ruleVersion}`,
      );
    }
    const evidence = this.#continuationEvidence(
      request.workspaceId,
      request.card.relatedMemoryIds,
    );
    const attentionTaint = combineTaint([
      evidence.taint,
      this.#simulationRecordTaint(
        request.workspaceId,
        request.card.relatedSimulationId,
      ),
    ]);
    const input = cloneAndFreezeJson({
      kind: 'attention.emit',
      requestId: request.requestId,
      card: request.card,
    }) as JsonValue;
    return this.#compile({
      request,
      capabilityId:
        request.card.kind === 'effect_notice'
          ? 'attention.effectnotice.emit'
          : 'attention.emit',
      input,
      evidenceMemoryIds: request.card.relatedMemoryIds,
      evidence: { sourceIds: evidence.sourceIds, taint: attentionTaint },
    });
  }

  /** Step 11: a human lifecycle action on a card travels the gate too. */
  compileAttentionAction(
    rawRequest: GateAttentionActionRequest,
  ): CompiledProposal {
    const request = GateAttentionActionRequestSchema.parse(rawRequest);
    const item = this.#store.getAttentionItem(request.cardId);
    if (item === null || item.card.workspaceId !== request.workspaceId) {
      return fail('attention action names an absent or cross-workspace card');
    }
    const evidence = this.#continuationEvidence(
      request.workspaceId,
      item.card.relatedMemoryIds,
    );
    const input = cloneAndFreezeJson({
      kind: request.action === 'viewed' ? 'attention.view' : 'attention.dismiss',
      requestId: request.requestId,
      cardId: request.cardId,
      action: request.action,
      snoozedUntil: request.snoozedUntil,
    }) as JsonValue;
    return this.#compile({
      request,
      capabilityId:
        request.action === 'viewed' ? 'attention.view' : 'attention.dismiss',
      input,
      evidenceMemoryIds: item.card.relatedMemoryIds,
      evidence,
    });
  }

  /**
   * An intent, constraint, decision, plan item, grant, gap, or repair
   * proposal compiles into the same envelope as everything else. The
   * committed input binds the full record, so the confirming human's
   * decision is bound to the exact text that will govern later behaviour.
   */
  compileAgencyDeclaration(
    rawRequest: GateAgencyDeclarationRequest,
  ): CompiledProposal {
    const request = GateAgencyDeclarationRequestSchema.parse(rawRequest);
    if (request.record.workspaceId !== request.workspaceId) {
      fail('agency declaration crosses the workspace boundary');
    }
    if (request.record.protocol === 'continuum.repair-proposal.v1') {
      assertCorrectedRefExists(
        this.#store,
        request.workspaceId,
        request.record.correctedRef,
      );
    }
    const evidenceMemoryIds = agencyEvidenceMemoryIds(request.record);
    const evidence = this.#continuationEvidence(
      request.workspaceId,
      evidenceMemoryIds,
    );
    const input = cloneAndFreezeJson({
      kind: 'agency.declare',
      requestId: request.requestId,
      recordKind: agencyRecordKind(request.record),
      recordId: agencyRecordId(request.record),
      declarationKind: request.kind,
      changeSummary: request.changeSummary,
      record: request.record,
      scopePath: agencyRecordScopePath(request.record),
    } as unknown as JsonValue) as JsonValue;
    return this.#compile({
      request,
      capabilityId:
        request.record.protocol === 'continuum.repair-proposal.v1'
          ? 'agency.repair.propose'
          : 'agency.declare',
      input,
      evidenceMemoryIds,
      evidence,
    });
  }

  /** Requesting a real action: reserves the effect key and authorizes it. */
  compileActionRequest(rawRequest: GateActionRequest): CompiledProposal {
    const request = GateActionRequestSchema.parse(rawRequest);
    const adapter =
      this.#adapters?.find(request.capabilityId) ??
      fail(
        `capability ${request.capabilityId} has no registered execution adapter; it is absent, not merely gated`,
      );
    const adapterInput = {
      store: this.#store,
      workspaceId: request.workspaceId,
      params: request.params,
      now: request.at,
    };
    const effectKey = adapter.effectKey(adapterInput);
    // The scope grants must contain and constraints overlap: explicit from
    // the caller when given, otherwise the adapter's own reading of its
    // parameters, otherwise the root. An HTTP action request carries no
    // scope, so without the adapter's word a scoped grant could never
    // authorize it and a narrower constraint would over-apply.
    const explicitScope =
      typeof (rawRequest as { readonly scopePath?: unknown }).scopePath === 'string';
    const scopePath = explicitScope
      ? request.scopePath
      : MemoryScopePathSchema.parse(
          adapter.scopePath?.(adapterInput) ?? request.scopePath,
        );
    const actionId = deterministicId('acn', 'continuum.action-request.v1', [
      request.workspaceId,
      request.requestId,
    ]);
    const input = cloneAndFreezeJson({
      kind: 'action.request',
      requestId: request.requestId,
      actionId,
      capabilityId: request.capabilityId,
      params: request.params as unknown as JsonValue,
      effectKey,
      goalId: request.goalId,
      taskId: request.taskId,
      scopePath,
    } as unknown as JsonValue) as JsonValue;
    return this.#compile({
      request,
      capabilityId: 'action.request',
      input,
      evidenceMemoryIds: [],
      evidence: { sourceIds: [], taint: combineTaint([]) },
    });
  }

  /**
   * Compile one already confirmed Minds Preparation into the generic Action
   * plane without putting its private Provider request into Gate authority.
   */
  compileDeferredMindsActionRequest(
    rawRequest: GateDeferredMindsActionRequest,
  ): CompiledProposal {
    const request = GateDeferredMindsActionRequestSchema.parse(rawRequest);
    const preparation = request.preparation;
    const current = request.current as MindsTaskPreparationPreview;
    const capability =
      findCapability(
        mindsCapabilityIdForVariant(preparation.taskVariant),
      ) ?? fail('deferred Minds target capability is absent');
    if (
      capability.dispatch !== 'deferred-action' ||
      capability.effectDomain !== 'external_egress' ||
      capability.requiredApprover !== 'owner_human' ||
      !capability.allowedPrincipals.includes('human')
    ) {
      fail('deferred Minds target capability is not admissible');
    }
    if (
      request.principal.kind !== 'human' ||
      request.principal.workspaceId !== preparation.workspaceId ||
      current.workspaceId !== preparation.workspaceId ||
      current.requestId !== preparation.requestId ||
      current.taskVariant !== preparation.taskVariant ||
      current.requestSha256 !== preparation.requestSha256 ||
      request.at !== preparation.confirmedAt
    ) {
      fail('deferred Minds request does not bind the exact confirmed Preparation');
    }
    const input = MindsTaskGateExecutionReferenceSchema.parse({
      kind: 'action.request',
      requestId: preparation.requestId,
      actionId: preparation.actionId,
      capabilityId: capability.capabilityId,
      params: {
        protocol: 'continuum.minds-task-action-params.v1',
        preparationId: preparation.preparationId,
        preparationSha256: sha256CanonicalJson(preparation),
        transportTask: preparation.transportTask,
        taskVariant: preparation.taskVariant,
        payloadSha256: preparation.payloadSha256,
        prepareRequestSha256: preparation.prepareRequestSha256,
        requestSha256: preparation.requestSha256,
        renderedManifestSha256: preparation.renderedManifestSha256,
        sendBy: preparation.sendBy,
      },
      effectKey: `minds-task:${preparation.actionId}`,
      goalId: null,
      taskId: null,
      scopePath: '/',
    });
    const evidenceMemoryIds = preparation.selectedMemoryBindings.map(
      ({ memoryId }) => memoryId,
    );
    const evidence = this.#continuationEvidence(
      preparation.workspaceId,
      evidenceMemoryIds,
    );
    const compiled = this.#compile({
      request: {
        requestId: preparation.requestId,
        workspaceId: preparation.workspaceId,
        principal: request.principal,
        at: request.at,
      },
      capabilityId: 'action.request',
      input: input as unknown as JsonValue,
      evidenceMemoryIds,
      evidence,
    });
    const confirmationPresentation = buildMindsTaskConfirmationPresentation({
      current,
      safetyPolicy: preparation.safetyPolicy,
    }) as unknown as ConfirmationPresentation;
    const confirmationPresentationSha256 = sha256CanonicalJson(
      confirmationPresentation,
    );
    if (
      confirmationPresentationSha256 !== preparation.renderedManifestSha256 ||
      sha256CanonicalJson(
        (confirmationPresentation as unknown as {
          readonly runtimeAuthorization: JsonValue;
        }).runtimeAuthorization,
      ) !== sha256CanonicalJson(preparation.runtimeAuthorization)
    ) {
      fail('deferred Minds request does not bind the exact confirmation presentation');
    }
    return Object.freeze({
      ...compiled,
      confirmationPresentation,
      confirmationPresentationSha256,
    });
  }

  /** Executing an authorized action: attempt, effect, independent verify. */
  compileActionExecution(
    rawRequest: GateActionExecutionRequest,
  ): CompiledProposal {
    const request = GateActionExecutionRequestSchema.parse(rawRequest);
    const state =
      this.#store.getActionState(request.actionId) ??
      fail(`action ${request.actionId} has not been requested`);
    if (state.workspaceId !== request.workspaceId) {
      fail('action execution crosses the workspace boundary');
    }
    if (this.#adapters?.find(state.capabilityId) == null) {
      fail(
        `capability ${state.capabilityId} has no registered execution adapter`,
      );
    }
    const input = cloneAndFreezeJson({
      kind: 'action.execute',
      requestId: request.requestId,
      actionId: request.actionId,
      capabilityId: state.capabilityId,
      effectKey: state.effectKey,
      attemptNumber: state.attemptNumber + 1,
      // Carried forward from the authorized request so a scoped grant is
      // evaluated against the same scope at every stage.
      scopePath: storedScopePath(state.request),
    } as unknown as JsonValue) as JsonValue;
    return this.#compile({
      request,
      capabilityId: state.capabilityId,
      input,
      evidenceMemoryIds: [],
      evidence: { sourceIds: [], taint: combineTaint([]) },
    });
  }

  /** Cancel an authorized action before any adapter attempt starts. */
  compileActionCancellation(
    rawRequest: GateActionExecutionRequest,
  ): CompiledProposal {
    const request = GateActionExecutionRequestSchema.parse(rawRequest);
    const state =
      this.#store.getActionState(request.actionId) ??
      fail(`action ${request.actionId} has not been requested`);
    if (state.workspaceId !== request.workspaceId) {
      fail('action cancellation crosses the workspace boundary');
    }
    if (state.state !== 'authorized') {
      fail(
        `action ${request.actionId} is ${state.state}; only an authorized action can be cancelled`,
      );
    }
    const input = cloneAndFreezeJson({
      kind: 'action.cancel',
      requestId: request.requestId,
      actionId: request.actionId,
      capabilityId: state.capabilityId,
      effectKey: state.effectKey,
      attemptNumber: Math.max(state.attemptNumber, 1),
      scopePath: storedScopePath(state.request),
    } as unknown as JsonValue) as JsonValue;
    return this.#compile({
      request,
      capabilityId: CANCEL_CAPABILITY,
      input,
      evidenceMemoryIds: [],
      evidence: { sourceIds: [], taint: combineTaint([]) },
    });
  }

  /**
   * Reconciling an unresolved action. Compiled like any other proposal so
   * the recovery path is as gated and as auditable as the effect it is
   * recovering from.
   */
  compileActionReconciliation(
    rawRequest: GateActionExecutionRequest,
  ): CompiledProposal {
    const request = GateActionExecutionRequestSchema.parse(rawRequest);
    const state =
      this.#store.getActionState(request.actionId) ??
      fail(`action ${request.actionId} has not been requested`);
    if (state.workspaceId !== request.workspaceId) {
      fail('action reconciliation crosses the workspace boundary');
    }
    // Same set the dispatch path accepts: an interrupted compensation is an
    // unresolved action holding an effect key, and reconciliation is the
    // only capability that can go look at what is actually true.
    if (
      state.state !== 'completion_unknown' &&
      state.state !== 'started' &&
      state.state !== 'compensation_started'
    ) {
      fail(
        `action ${request.actionId} is ${state.state}; only an unresolved action can be reconciled`,
      );
    }
    if (this.#adapters?.find(state.capabilityId) == null) {
      fail(
        `capability ${state.capabilityId} has no registered execution adapter`,
      );
    }
    const input = cloneAndFreezeJson({
      kind: 'action.reconcile',
      requestId: request.requestId,
      actionId: request.actionId,
      capabilityId: state.capabilityId,
      effectKey: state.effectKey,
      attemptNumber: Math.max(state.attemptNumber, 1),
      scopePath: storedScopePath(state.request),
    } as unknown as JsonValue) as JsonValue;
    return this.#compile({
      request,
      capabilityId: 'action.reconcile',
      input,
      evidenceMemoryIds: [],
      evidence: { sourceIds: [], taint: combineTaint([]) },
    });
  }

  /** Compensating a verified action is itself a real effect, so it is gated. */
  compileActionCompensation(
    rawRequest: GateActionExecutionRequest,
  ): CompiledProposal {
    const request = GateActionExecutionRequestSchema.parse(rawRequest);
    const state =
      this.#store.getActionState(request.actionId) ??
      fail(`action ${request.actionId} has not been requested`);
    if (state.workspaceId !== request.workspaceId) {
      fail('action compensation crosses the workspace boundary');
    }
    if (state.state !== 'settled_succeeded') {
      fail(
        `action ${request.actionId} is ${state.state}; only a verified success can be compensated`,
      );
    }
    const adapter =
      this.#adapters?.find(state.capabilityId) ??
      fail(
        `capability ${state.capabilityId} has no registered execution adapter`,
      );
    if (adapter.compensate === undefined) {
      fail(
        `adapter ${adapter.adapterId} declares no compensation path; this effect cannot be reversed by Continuum`,
      );
    }
    const input = cloneAndFreezeJson({
      kind: 'action.compensate',
      requestId: request.requestId,
      actionId: request.actionId,
      capabilityId: state.capabilityId,
      effectKey: state.effectKey,
      attemptNumber: state.attemptNumber,
      scopePath: storedScopePath(state.request),
    } as unknown as JsonValue) as JsonValue;
    return this.#compile({
      request,
      capabilityId: 'action.compensate',
      input,
      evidenceMemoryIds: [],
      evidence: { sourceIds: [], taint: combineTaint([]) },
    });
  }

  /**
   * Compiles a complete model-external Colophon event plan. The plan is
   * already bound to the deterministic proposal ID and a server-rendered
   * presentation hash; execution rechecks both the project slice and the
   * exact presentation before it can append authority.
   */
  compileColophonMutation(
    rawPlan: ColophonMutationPlan,
    rawPrincipal: PrincipalBinding,
  ): CompiledProposal {
    const plan = parseColophonMutationPlan(rawPlan);
    const principal = PrincipalBindingSchema.parse(rawPrincipal);
    if (
      principal.kind !== 'human' ||
      principal.workspaceId !== plan.workspaceId
    ) {
      fail('Colophon authority plans require the human Workspace principal');
    }
    const input = cloneAndFreezeJson(plan as unknown as JsonValue) as JsonValue;
    const externallyObserved =
      plan.capabilityId === 'colophon.contribution.record' ||
      plan.capabilityId === 'colophon.recall.reconcile';
    return this.#compile({
      request: {
        requestId: plan.requestId,
        workspaceId: plan.workspaceId,
        principal,
        at: plan.preparedAt,
      },
      capabilityId: plan.capabilityId,
      input,
      evidenceMemoryIds: [],
      evidence: {
        sourceIds: [],
        taint: externallyObserved ? 'external_untrusted' : 'user_authored',
      },
      sliceSha256Override: plan.projectSliceSha256,
    });
  }

  /**
   * Compiles an already-verified experimental Seal import. The trust store
   * itself is deliberately absent from the plan: verification happens in
   * ColophonSealController and the persisted authority record keeps only
   * the independently supplied store identity and digest.
   */
  compileColophonSealImport(
    rawPlan: ColophonSealImportPlan,
    rawPrincipal: PrincipalBinding,
  ): CompiledProposal {
    const plan = parseColophonSealImportPlan(rawPlan);
    const principal = PrincipalBindingSchema.parse(rawPrincipal);
    if (
      principal.kind !== 'human' ||
      principal.workspaceId !== plan.workspaceId
    ) {
      fail('Colophon Seal imports require the human Workspace principal');
    }
    const input = cloneAndFreezeJson(plan as unknown as JsonValue) as JsonValue;
    return this.#compile({
      request: {
        requestId: plan.requestId,
        workspaceId: plan.workspaceId,
        principal,
        at: plan.preparedAt,
      },
      capabilityId: COLOPHON_SEAL_IMPORT_CAPABILITY_ID,
      input,
      evidenceMemoryIds: [],
      evidence: { sourceIds: [], taint: 'external_untrusted' },
      sliceSha256Override: plan.projectSliceSha256,
    });
  }

  decide(compiled: CompiledProposal, decidedAtIso: string): PolicyDecision {
    const proposal = ProposalEnvelopeSchema.parse(compiled.proposal);
    if (sha256CanonicalJson(compiled.input) !== proposal.inputSha256) {
      fail('proposal input does not match its committed input hash');
    }
    const rederived = this.#currentTaint(proposal, compiled.input);
    if (rederived !== proposal.evidenceTaint) {
      fail(
        `proposal taint ${proposal.evidenceTaint} does not re-derive from stored evidence (${rederived})`,
      );
    }
    const effectiveCapabilityId = this.#effectivePolicyCapabilityId(
      proposal,
      compiled.input,
    );
    return evaluateProposal(
      proposal,
      decidedAtIso,
      this.#storedInputs(
        { ...proposal, capabilityId: effectiveCapabilityId },
        this.#scopeForProposal(compiled.input),
        decidedAtIso,
      ),
      { effectiveCapabilityId },
    );
  }

  /**
   * Every validation an execution must pass before any effect is allowed to
   * happen, in one place. Returns either a terminal GateExecution (already
   * receipted) or the verified execution context. The async action plane
   * and the synchronous dispatches share this exact code — a second copy of
   * these checks is how one path silently becomes weaker than the other.
   */
  #preflight(
    compiled: CompiledProposal,
    rawDecision: PolicyDecision,
    options: {
      readonly now: string;
      readonly confirmation: GateConfirmation | null;
    },
  ): GatePreflight {
    const proposal = ProposalEnvelopeSchema.parse(compiled.proposal);
    const decision = PolicyDecisionSchema.parse(rawDecision);
    const now = CanonicalTimestampSchema.parse(options.now);
    const executionInput = cloneAndFreezeJson(compiled.input) as JsonValue;
    const executionInputSha256 = sha256CanonicalJson(executionInput);
    if (executionInputSha256 !== proposal.inputSha256) {
      fail(
        'execution input does not match the input hash committed by the proposal',
      );
    }
    const currentTaint = this.#currentTaint(proposal, executionInput);
    if (currentTaint !== proposal.evidenceTaint) {
      fail(
        `execution taint ${proposal.evidenceTaint} does not re-derive from stored evidence (${currentTaint})`,
      );
    }
    if (decision.proposalId !== proposal.proposalId) {
      fail('decision does not belong to this proposal');
    }
    if (decision.proposalSha256 !== sha256CanonicalJson(proposal)) {
      fail('decision does not bind the exact proposal envelope');
    }
    if (now < decision.decidedAt) {
      fail('gate execution cannot predate its policy decision');
    }
    /**
     * Re-derive against the CURRENT governing state, not the state that
     * existed at decide time. A constraint declared, a grant revoked, or a
     * grant expired in between must void the decision rather than let an
     * action run under a reading of authority that no longer holds. This is
     * ordinary operational drift, so it voids (re-derivable) instead of
     * throwing (corruption).
     */
    const effectiveCapabilityId = this.#effectivePolicyCapabilityId(
      proposal,
      executionInput,
    );
    const currentStoredInputs = this.#storedInputs(
      { ...proposal, capabilityId: effectiveCapabilityId },
      this.#scopeForProposal(executionInput),
      now,
    );
    const rederived = evaluateProposal(
      proposal,
      decision.decidedAt,
      currentStoredInputs,
      { effectiveCapabilityId },
    );
    /**
     * Drift and forgery are different failures and must stay distinguishable.
     * A decision whose stored-context slice no longer matches authority is
     * ordinary drift — it voids, and the caller re-derives. A decision whose
     * slice DOES match but which still fails to re-derive was altered after
     * the fact; that is tampering and fails hard.
     */
    const governingStateMoved =
      (decision.policyContext?.sliceSha256 ?? null) !==
      currentStoredInputs.sliceSha256;
    if (
      !governingStateMoved &&
      sha256CanonicalJson(rederived) !== sha256CanonicalJson(decision)
    ) {
      fail('decision does not re-derive under the current policy version');
    }

    const receipt = (
      outcome: ExecutionReceipt['outcome'],
      detail: string | null,
      eventIds: readonly string[] = [],
    ): ExecutionReceipt =>
      ExecutionReceiptSchema.parse({
        protocol: 'continuum.execution-receipt.v1',
        proposalId: proposal.proposalId,
        decisionId: decision.decisionId,
        outcome,
        executionInputSha256,
        cursorAtExecution: this.#cursor(proposal.workspaceId),
        renderedContextSha256:
          options.confirmation?.renderedContextSha256 ?? null,
        eventIds: [...eventIds],
        detail,
        completedAt: now,
      });
    /**
     * Every receipt persists to the durable gate trail. The simulation
     * dispatch instead commits record + receipt in one store transaction,
     * so its success path must not double-append here.
     */
    const finish = (
      built: ExecutionReceipt,
      result: unknown,
      persistenceContext: GatePersistenceContext,
    ): GateExecution => {
      try {
        this.#store.appendGateReceipt({
          proposal,
          decision,
          receipt: built,
          executionInput,
        });
      } catch {
        throw new GatePersistenceUnavailableError({
          workspaceId: proposal.workspaceId,
          proposalId: proposal.proposalId,
          capabilityId: proposal.capabilityId,
          ...persistenceContext,
        });
      }
      return { receipt: built, result };
    };
    const finishBeforeEffect: BeforeEffectFinishFactory = (
      built,
      result = null,
    ) => finish(built, result, NO_EFFECT_PERSISTENCE);

    const isSimulationDispatch =
      proposal.capabilityId === 'simulation.continue';

    if (governingStateMoved) {
      return {
        terminal: finish(
          receipt(
            'void_stale',
            'the constraints, delegation, or policy governing this proposal changed after the decision; re-derive against current authority',
          ),
          null,
          NO_EFFECT_PERSISTENCE,
        ),
      };
    }
    if (decision.verdict === 'FORBIDDEN') {
      return {
        terminal: finish(
          receipt('rejected_forbidden', decision.reasons.at(-1) ?? null),
          null,
          NO_EFFECT_PERSISTENCE,
        ),
      };
    }
    if (decision.verdict === 'SIMULATION_ONLY' && !isSimulationDispatch) {
      return {
        terminal: finishBeforeEffect(
          receipt(
            'simulated',
            'verdict permits simulation space only; no simulation dispatch exists for this capability yet',
          ),
        ),
      };
    }
    if (now > decision.expiresAt) {
      return {
        terminal: finishBeforeEffect(
          receipt(
            'void_expired',
            `decision expired at ${decision.expiresAt}; re-derive the proposal`,
          ),
        ),
      };
    }
    if (
      this.#sliceForProposal(proposal, executionInput) !== proposal.sliceSha256
    ) {
      return {
        terminal: finishBeforeEffect(
          receipt(
            'void_stale',
            'the state slice this proposal reasoned over has advanced; re-derive against the current projection',
          ),
        ),
      };
    }
    let confirmation: GateConfirmation | null = null;
    if (decision.verdict === 'CONFIRM_REQUIRED') {
      if (options.confirmation === null) {
        fail('this verdict requires an explicit human confirmation');
      }
      confirmation = GateConfirmationSchema.parse(options.confirmation);
      if (
        confirmation.confirmedAt < decision.decidedAt ||
        confirmation.confirmedAt > now
      ) {
        fail(
          'human confirmation must occur at or after the decision and no later than execution',
        );
      }
      if (proposal.principal.kind === 'human') {
        if (confirmation.confirmedBy !== proposal.principal.principalId) {
          fail('human confirmation does not match the proposing principal');
        }
      } else {
        /**
         * A non-human principal cannot confirm on a human's behalf. Without
         * this, a seat could supply any syntactically valid usr_ id — one
         * that need not exist — and the receipt would permanently record a
         * human confirmation that never happened. The confirming identity
         * must be the workspace's registered operator.
         */
        const operator = this.#registeredOperator(proposal.workspaceId);
        if (operator === null) {
          fail(
            'no registered operator exists for this workspace, so a non-human principal cannot carry a human confirmation',
          );
        }
        if (confirmation.confirmedBy !== operator) {
          fail(
            'confirmation for a non-human principal must name the workspace operator',
          );
        }
      }
      if (
        decision.obligations.requireRenderedContextHash &&
        confirmation.renderedContextSha256 === null
      ) {
        fail(
          'policy obliges a rendered-context hash: record what the confirming human saw',
        );
      }
      if (decision.obligations.requireRenderedContextHash) {
        const currentPresentation = this.#confirmationPresentation(
          proposal,
          executionInput,
        );
        if (currentPresentation === null) {
          fail(
            `capability ${proposal.capabilityId} requires a presentation but has no controller renderer`,
          );
        }
        const expectedPresentationSha256 =
          sha256CanonicalJson(currentPresentation);
        if (
          confirmation.renderedContextSha256 !== expectedPresentationSha256
        ) {
          fail(
            'confirmation hash does not match the controller-rendered presentation',
          );
        }
      }
    }

    return {
      terminal: null,
      proposal,
      decision,
      now,
      executionInput,
      confirmation,
      receipt,
      finish,
      finishBeforeEffect,
    };
  }

  execute(
    compiled: CompiledProposal,
    rawDecision: PolicyDecision,
    options: {
      readonly now: string;
      readonly confirmation: GateConfirmation | null;
      /** Live-generation side payload; exactly for a mind-provider continuation. */
      readonly continuation?: {
        readonly completedAudit: AppendMindsAuditInput | null;
      };
    },
  ): GateExecution {
    const preflight = this.#preflight(compiled, rawDecision, options);
    if (preflight.terminal !== null) return preflight.terminal;
    const {
      proposal,
      decision,
      now,
      executionInput,
      confirmation,
      receipt,
      finishBeforeEffect,
    } = preflight;

    if (ADAPTER_BACKED_CAPABILITIES.has(proposal.capabilityId)) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `capability ${proposal.capabilityId} performs a real effect and must run through executeAction()`,
        ),
      );
    }
    if (proposal.capabilityId === 'simulation.continue') {
      return this.#dispatchSimulation({
        proposal,
        decision,
        input: executionInput,
        now,
        receipt,
        finish: finishBeforeEffect,
        completedAudit: options.continuation?.completedAudit ?? null,
      });
    }
    if (
      proposal.capabilityId === 'agency.declare' ||
      proposal.capabilityId === 'agency.repair.propose'
    ) {
      return this.#dispatchAgencyDeclaration({
        proposal,
        decision,
        input: executionInput,
        confirmation,
        receipt,
        finish: finishBeforeEffect,
      });
    }
    if (proposal.capabilityId === 'action.request') {
      return this.#dispatchActionRequest({
        proposal,
        decision,
        input: executionInput,
        now,
        receipt,
        finish: finishBeforeEffect,
      });
    }
    if (proposal.capabilityId === CANCEL_CAPABILITY) {
      return this.#dispatchActionCancellation({
        proposal,
        decision,
        input: executionInput,
        now,
        receipt,
        finish: finishBeforeEffect,
      });
    }
    if (
      proposal.capabilityId === 'simulation.promote' ||
      proposal.capabilityId === 'memory.note.capture'
    ) {
      return this.#dispatchManualCandidate({
        proposal,
        decision,
        input: executionInput,
        confirmation,
        receipt,
        finish: finishBeforeEffect,
      });
    }
    if (
      proposal.capabilityId === 'attention.emit' ||
      proposal.capabilityId === 'attention.effectnotice.emit' ||
      proposal.capabilityId === 'attention.dismiss' ||
      proposal.capabilityId === 'attention.view'
    ) {
      return this.#dispatchAttention({
        proposal,
        decision,
        input: executionInput,
        now,
        confirmation,
        receipt,
        finish: finishBeforeEffect,
      });
    }
    if (proposal.capabilityId === COLOPHON_SEAL_IMPORT_CAPABILITY_ID) {
      return this.#dispatchColophonSealImport({
        proposal,
        decision,
        input: executionInput,
        confirmation,
        receipt,
        finish: finishBeforeEffect,
      });
    }
    if (COLOPHON_CAPABILITIES.has(proposal.capabilityId)) {
      return this.#dispatchColophon({
        proposal,
        decision,
        input: executionInput,
        confirmation,
        receipt,
        finish: finishBeforeEffect,
      });
    }

    try {
      const committed = this.#store.commitAuthorityMutationWithGateReceipt({
        proposal,
        decision,
        executionInput,
        execute: () =>
          this.#dispatch(proposal, executionInput, confirmation),
        buildReceipt: (eventIds) =>
          receipt(
            decision.verdict === 'CONFIRM_REQUIRED'
              ? 'confirmed_executed'
              : 'executed',
            null,
            eventIds,
          ),
      });
      return { receipt: committed.receipt, result: committed.result };
    } catch (error) {
      return finishBeforeEffect(
        receipt(
          'failed',
          error instanceof Error ? error.message.slice(0, 1_024) : 'dispatch failed',
        ),
      );
    }
  }

  /**
   * The async half of the plane. A real effect cannot ride the synchronous
   * dispatch path, and it must not be wrapped in a database transaction:
   * there is no distributed atomicity between a filesystem (or a remote
   * service) and SQLite. So the sequence is deliberate and its honesty
   * survives a crash at any point:
   *
   *   1. record the attempt durably, BEFORE the effect (no receipt yet —
   *      the receipt is not knowable until settlement);
   *   2. perform the effect;
   *   3. read the target back through the adapter's independent verify path;
   *   4. commit settlement + observation + receipt in one transaction.
   *
   * A crash between 1 and 4 leaves a visible 'started' action for
   * reconciliation, never a silent real-world change. A timeout settles as
   * completion_unknown, never failed.
   */
  async executeAction(
    compiled: CompiledProposal,
    rawDecision: PolicyDecision,
    options: {
      readonly now: string;
      readonly confirmation: GateConfirmation | null;
      /** Settlement timestamp; defaults to `now` when the effect is instant. */
      readonly settledAt?: string;
      /** Wall-clock bound per adapter call; tests shorten it. */
      readonly adapterTimeoutMs?: number;
    },
  ): Promise<GateExecution> {
    const preflight = this.#preflight(compiled, rawDecision, options);
    if (preflight.terminal !== null) return preflight.terminal;
    const {
      proposal,
      decision,
      now,
      executionInput,
      receipt,
      finish,
      finishBeforeEffect,
    } = preflight;
    const settledAt = CanonicalTimestampSchema.parse(options.settledAt ?? now);
    const record = executionInput as Record<string, unknown>;
    const actionId = record['actionId'] as string;

    if (!ADAPTER_BACKED_CAPABILITIES.has(proposal.capabilityId)) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `capability ${proposal.capabilityId} is not an adapter-backed effect and must run through execute()`,
        ),
      );
    }
    if (typeof actionId !== 'string' || actionId.length === 0) {
      return finishBeforeEffect(
        receipt('failed', 'action execution input names no action'),
      );
    }
    const state = this.#store.getActionState(actionId);
    if (state === null) {
      return finishBeforeEffect(
        receipt('failed', `action ${actionId} is not authorized`),
      );
    }
    const adapter = this.#adapters?.find(state.capabilityId) ?? null;
    if (adapter === null) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `capability ${state.capabilityId} has no registered execution adapter`,
        ),
      );
    }

    const adapterInput = {
      store: this.#store,
      workspaceId: proposal.workspaceId,
      params: (state.request as { params?: Record<string, unknown> }).params ?? {},
      now,
    };
    const attemptNumber = state.attemptNumber + 1;
    const started: ActionEvent = {
      protocol: 'continuum.action-event.v1',
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        proposal.proposalId,
        'started',
        String(attemptNumber),
      ]),
      actionId,
      workspaceId: proposal.workspaceId,
      kind: 'started',
      capabilityId: state.capabilityId,
      effectKey: state.effectKey,
      attemptNumber,
      request: null,
      settlement: null,
      adapterId: adapter.adapterId,
      proposalId: proposal.proposalId,
      actorPrincipalId: proposal.principal.principalId,
      occurredAt: now,
    };

    let expected: { sha256: string; summary: string };
    let preparedProvenanceEdges: readonly ImpactEdge[];
    try {
      expected = adapter.expectedOutcome(adapterInput);
      // Provenance is part of admission, not a best-effort afterthought.
      // Build and validate every edge before the durable attempt marker and
      // before any external effect can run.
      preparedProvenanceEdges = this.#buildProvenanceEdges(
        adapter,
        adapterInput,
        proposal,
        actionId,
        settledAt,
      );
      // Durable before the effect, and the budget/grant reservation lands
      // in the same transaction. If either is exhausted this throws and
      // nothing has happened yet — the alternative was running the effect
      // and then rolling back the record of it.
      this.#store.beginActionAttempt(started, {
        proposalId: proposal.proposalId,
        capabilityId: proposal.capabilityId,
        rateLimitPerDay: decision.obligations.rateLimitPerDay,
        delegationGrantId: decision.policyContext?.delegationGrantId ?? null,
      });
    } catch (error) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `attempt refused before any effect ran: ${errorDetail(error)}`,
        ),
      );
    }

    const timeoutMs = options.adapterTimeoutMs ?? ADAPTER_TIMEOUT_MS;
    const effect = await runEffect(adapter, adapterInput, timeoutMs);
    const verified = await runVerify(adapter, adapterInput, timeoutMs);

    /**
     * A verify path that could not run proves nothing in EITHER direction.
     * Recording it as a definite failure would release the effect key and
     * let a retry run the effect a second time — the classic double-send.
     * Unverifiable is unknown.
     */
    const verifyUnavailable = verified === null;
    const matches =
      verified !== null && verified.observedSha256 === expected.sha256;
    const observation: OutcomeObservation | null =
      verified === null
        ? null
        : {
            protocol: 'continuum.outcome-observation.v1',
            observationId: deterministicId(
              'obs',
              'continuum.outcome-observation.v1',
              [proposal.proposalId, String(attemptNumber)],
            ),
            actionId,
            workspaceId: proposal.workspaceId,
            method: 'read_back',
            adapterId: adapter.adapterId,
            matchesExpected: matches,
            expectedSha256: expected.sha256,
            observedSha256: verified.observedSha256,
            observedSummary: verified.observedSummary,
            detail: verified.detail,
            observedAt: settledAt,
          };

    /**
     * The outcome table. 'unknown' from the adapter stays unknown even when
     * the read-back matches — a matching read could be a previous attempt's
     * artifact, and claiming success from it is exactly the double-send
     * mistake this state exists to prevent. Reconciliation resolves it.
     */
    const outcome: 'succeeded' | 'failed' | 'completion_unknown' =
      effect.disposition === 'unknown' || verifyUnavailable
        ? 'completion_unknown'
        : matches
          ? 'succeeded'
          : 'failed';
    const detail =
      outcome === 'succeeded'
        ? `${effect.detail}; verified: ${observation?.observedSummary ?? 'n/a'}`
        : outcome === 'failed'
          ? `${effect.detail}; read-back did not match the expected outcome (${observation?.observedSummary ?? 'no read-back'})`
          : verifyUnavailable
            ? `${effect.detail}; the verify path could not run, so completion is unknown and must be reconciled`
            : `${effect.detail}; completion is unknown and must be reconciled`;

    const settled: ActionEvent = {
      ...started,
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        proposal.proposalId,
        'settled',
        String(attemptNumber),
      ]),
      kind: 'settled',
      settlement: {
        outcome,
        detail: detail.slice(0, 8_000),
        observationId:
          outcome === 'succeeded' ? (observation?.observationId ?? null) : null,
        reconciled: false,
      },
      occurredAt: settledAt,
    };

    /**
     * The receipt records what the GATE did — it dispatched, an attempt was
     * recorded, and a settlement landed. What happened in the world lives in
     * the settlement and the action state. Collapsing the two would make a
     * verified failure indistinguishable from a gate malfunction, and would
     * leave the settlement uncommitted (the store requires a successful
     * receipt to pair with), losing the very record that says it failed.
     */
    const built = receipt(
      decision.verdict === 'CONFIRM_REQUIRED' ? 'confirmed_executed' : 'executed',
      `action ${actionId} settled ${outcome}`,
    );
    const persistenceFailureReceipt = receipt(
      'failed',
      `action ${actionId} settlement could not be persisted; the real-world effect may have landed and must be reconciled before any retry`,
    );
    /**
     * Record what the effect actually consumed and produced. Without these
     * edges, correcting a memory the export asserted traverses the plan,
     * finds nothing executed, and reports "no already-executed effects were
     * found downstream" while the stale artifact sits on disk.
     */
    const provenanceEdges =
      outcome === 'succeeded'
        ? preparedProvenanceEdges
        : [];
    try {
      this.#store.commitActionTransition({
        events: [settled],
        observation: outcome === 'succeeded' ? observation : null,
        impactEdges: provenanceEdges,
        proposal,
        decision,
        receipt: built,
        executionInput,
      });
      return {
        receipt: built,
        result: {
          actionId,
          outcome,
          verified: outcome === 'succeeded',
          observation,
        },
      };
    } catch {
      return finish(
        persistenceFailureReceipt,
        null,
        {
          actionId,
          effectStatus: 'unknown',
          recovery: 'reconcile_action',
        },
      );
    }
  }

  /**
   * Resolve an action whose real-world outcome was never established.
   * Without this, `completion_unknown` (and a crash-orphaned `started`) is
   * a permanent wedge: the effect key stays held, the retry path refuses to
   * leave the state, and the honest "we do not know" becomes a dead end
   * rather than a queue item.
   *
   * The resolution is not a guess. It re-runs the adapter's independent
   * verify path and settles on what is actually there: matching read-back
   * settles succeeded (with its observation), a definite absence settles
   * failed, and a verify path that still cannot run leaves the action
   * unresolved for a later attempt.
   */
  async reconcileAction(
    compiled: CompiledProposal,
    rawDecision: PolicyDecision,
    options: {
      readonly now: string;
      readonly confirmation: GateConfirmation | null;
      readonly settledAt?: string;
      /** Wall-clock bound per adapter call; tests shorten it. */
      readonly adapterTimeoutMs?: number;
    },
  ): Promise<GateExecution> {
    const preflight = this.#preflight(compiled, rawDecision, options);
    if (preflight.terminal !== null) return preflight.terminal;
    const {
      proposal,
      decision,
      now,
      executionInput,
      receipt,
      finish,
      finishBeforeEffect,
    } = preflight;
    const settledAt = CanonicalTimestampSchema.parse(options.settledAt ?? now);
    const record = executionInput as Record<string, unknown>;
    const actionId = record['actionId'];
    // Validate the shape BEFORE touching storage: a proposal for another
    // capability carries no actionId, and reading it blind throws out of
    // the async gate with no receipt at all.
    if (proposal.capabilityId !== RECONCILE_CAPABILITY) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `capability ${proposal.capabilityId} is not a reconciliation and must run through its own path`,
        ),
      );
    }
    if (typeof actionId !== 'string' || actionId.length === 0) {
      return finishBeforeEffect(
        receipt('failed', 'reconciliation input names no action'),
      );
    }

    const state = this.#store.getActionState(actionId);
    if (state === null) {
      return finishBeforeEffect(
        receipt('failed', `action ${actionId} does not exist`),
      );
    }
    /**
     * `compensation_started` belongs here too. A single transient
     * SQLITE_BUSY at the compensation settlement — no crash — left the
     * action in that state with the reversal already applied to the real
     * world and unrecorded, and every exit refused it: compensate wanted a
     * verified success, reconcile wanted an unresolved action, re-execute
     * refused the state, and a fresh request hit the effect key the wedged
     * action still held. Reconciliation is precisely the capability for
     * "go look at what is actually true", so it must be able to look here.
     */
    const RECONCILABLE_STATES = new Set([
      'completion_unknown',
      'started',
      'compensation_started',
    ]);
    if (!RECONCILABLE_STATES.has(state.state)) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `action ${actionId} is ${state.state}; only an unresolved action can be reconciled`,
        ),
      );
    }
    const reconcilingCompensation = state.state === 'compensation_started';
    const adapter = this.#adapters?.find(state.capabilityId) ?? null;
    if (adapter === null) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `capability ${state.capabilityId} has no registered execution adapter`,
        ),
      );
    }

    const adapterInput = {
      store: this.#store,
      workspaceId: proposal.workspaceId,
      params:
        (state.request as { params?: Record<string, unknown> }).params ?? {},
      now,
    };
    let expected: { sha256: string; summary: string };
    let preparedProvenanceEdges: readonly ImpactEdge[];
    try {
      expected = adapter.expectedOutcome(adapterInput);
      preparedProvenanceEdges = reconcilingCompensation
        ? []
        : this.#buildProvenanceEdges(
            adapter,
            adapterInput,
            proposal,
            actionId,
            settledAt,
          );
    } catch (error) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `expected outcome or provenance unavailable: ${errorDetail(error)}`,
        ),
      );
    }
    const verified = await runVerify(
      adapter,
      adapterInput,
      options.adapterTimeoutMs ?? ADAPTER_TIMEOUT_MS,
    );
    if (verified === null) {
      return finishBeforeEffect(
        receipt(
          'failed',
          'the verify path still cannot run; the action stays unresolved for a later reconciliation',
        ),
      );
    }

    const base = {
      protocol: 'continuum.action-event.v1' as const,
      actionId,
      workspaceId: proposal.workspaceId,
      capabilityId: state.capabilityId,
      effectKey: state.effectKey,
      attemptNumber: Math.max(state.attemptNumber, 1),
      request: null,
      adapterId: adapter.adapterId,
      proposalId: proposal.proposalId,
      actorPrincipalId: proposal.principal.principalId,
    };
    const events: ActionEvent[] = [];
    if (state.state === 'completion_unknown') {
      events.push({
        ...base,
        actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
          proposal.proposalId,
          'reconciling',
        ]),
        kind: 'reconciling',
        settlement: null,
        occurredAt: now,
      });
    }
    /**
     * What counts as success depends on WHICH interruption is being
     * resolved. Reconciling a forward attempt asks "did the effect land?"
     * — the referent is the expected outcome. Reconciling an interrupted
     * compensation asks the opposite question, "is the forward effect
     * gone?" — and its referent is what the forward effect actually wrote,
     * for the same reason the compensation path itself uses it: a
     * recomputed expectation has already moved by then.
     */
    const forwardObserved = (() => {
      const observations = this.#store.listOutcomeObservations(actionId);
      for (let index = observations.length - 1; index >= 0; index -= 1) {
        const candidate = observations[index];
        if (candidate !== undefined && candidate.matchesExpected) {
          return candidate.observedSha256;
        }
      }
      return null;
    })();
    const matches = reconcilingCompensation
      ? forwardObserved !== null && verified.observedSha256 !== forwardObserved
      : verified.observedSha256 === expected.sha256;
    const observation: OutcomeObservation = {
      protocol: 'continuum.outcome-observation.v1',
      observationId: deterministicId('obs', 'continuum.outcome-observation.v1', [
        proposal.proposalId,
        'reconcile',
      ]),
      actionId,
      workspaceId: proposal.workspaceId,
      method: 'reconciliation_read',
      adapterId: adapter.adapterId,
      matchesExpected: matches,
      expectedSha256: reconcilingCompensation
        ? forwardObserved
        : expected.sha256,
      observedSha256: verified.observedSha256,
      observedSummary: verified.observedSummary,
      detail: verified.detail,
      observedAt: settledAt,
    };
    events.push({
      ...base,
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        proposal.proposalId,
        reconcilingCompensation ? 'compensation_settled' : 'settled',
      ]),
      kind: reconcilingCompensation ? 'compensation_settled' : 'settled',
      settlement: {
        outcome: matches
          ? 'succeeded'
          : reconcilingCompensation && forwardObserved === null
            ? 'completion_unknown'
            : 'failed',
        detail: reconcilingCompensation
          ? `reconciled an interrupted compensation: ${
              forwardObserved === null
                ? 'no settled read-back of the forward effect exists, so the reversal cannot be proven either way'
                : matches
                  ? `the target no longer reads as what the forward effect wrote (${verified.observedSummary})`
                  : `the target still reads as what the forward effect wrote, so it was NOT reversed (${verified.observedSummary})`
            }`
          : `reconciled from ${state.state}: ${verified.observedSummary}`,
        observationId: matches ? observation.observationId : null,
        reconciled: true,
      },
      occurredAt: settledAt,
    });

    const built = receipt(
      decision.verdict === 'CONFIRM_REQUIRED' ? 'confirmed_executed' : 'executed',
      `action ${actionId} reconciled ${matches ? 'succeeded' : 'failed'}`,
    );
    const persistenceFailureReceipt = receipt(
      'failed',
      `action ${actionId} reconciliation could not be persisted; the action remains unresolved and reconciliation must be retried after storage recovers`,
    );
    try {
      this.#store.commitActionTransition({
        events,
        observation: matches ? observation : null,
        impactEdges:
          matches && !reconcilingCompensation
            ? preparedProvenanceEdges
            : [],
        proposal,
        decision,
        receipt: built,
        executionInput,
      });
      return {
        receipt: built,
        result: { actionId, reconciled: true, verified: matches },
      };
    } catch {
      return finish(
        persistenceFailureReceipt,
        null,
        {
          actionId,
          effectStatus: 'unknown',
          recovery: 'reconcile_action',
        },
      );
    }
  }

  /**
   * Run the adapter's compensation and prove it landed. Same four steps as
   * a forward effect — marker before the effect, effect, INDEPENDENT
   * read-back, settlement committed with its observation — because a
   * reversal that is merely attempted is not a reversal.
   *
   * The asymmetry that matters: if compensation fails or cannot be
   * verified, the action returns to settled_succeeded. The original effect
   * is still out there, and saying otherwise would be the worst possible
   * lie for a repair path to tell.
   */
  async compensateAction(
    compiled: CompiledProposal,
    rawDecision: PolicyDecision,
    options: {
      readonly now: string;
      readonly confirmation: GateConfirmation | null;
      readonly settledAt?: string;
      /** Wall-clock bound per adapter call; tests shorten it. */
      readonly adapterTimeoutMs?: number;
    },
  ): Promise<GateExecution> {
    const preflight = this.#preflight(compiled, rawDecision, options);
    if (preflight.terminal !== null) return preflight.terminal;
    const {
      proposal,
      decision,
      now,
      executionInput,
      receipt,
      finish,
      finishBeforeEffect,
    } = preflight;
    const settledAt = CanonicalTimestampSchema.parse(options.settledAt ?? now);
    const record = executionInput as Record<string, unknown>;
    const actionId = record['actionId'];
    if (proposal.capabilityId !== COMPENSATION_CAPABILITY) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `capability ${proposal.capabilityId} is not a compensation and must run through its own path`,
        ),
      );
    }
    if (typeof actionId !== 'string' || actionId.length === 0) {
      return finishBeforeEffect(
        receipt('failed', 'compensation input names no action'),
      );
    }
    const state = this.#store.getActionState(actionId);
    if (state === null || state.workspaceId !== proposal.workspaceId) {
      return finishBeforeEffect(
        receipt('failed', `action ${actionId} does not exist here`),
      );
    }
    if (state.state !== 'settled_succeeded') {
      return finishBeforeEffect(
        receipt(
          'failed',
          `action ${actionId} is ${state.state}; only a verified success can be compensated`,
        ),
      );
    }
    const adapter = this.#adapters?.find(state.capabilityId) ?? null;
    if (adapter?.compensate === undefined) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `capability ${state.capabilityId} has no compensation path`,
        ),
      );
    }

    const adapterInput = {
      store: this.#store,
      workspaceId: proposal.workspaceId,
      params:
        (state.request as { params?: Record<string, unknown> }).params ?? {},
      now,
    };
    const base = {
      protocol: 'continuum.action-event.v1' as const,
      actionId,
      workspaceId: proposal.workspaceId,
      capabilityId: state.capabilityId,
      effectKey: state.effectKey,
      attemptNumber: state.attemptNumber,
      request: null,
      adapterId: adapter.adapterId,
      proposalId: proposal.proposalId,
      actorPrincipalId: proposal.principal.principalId,
    };
    const marker: ActionEvent = {
      ...base,
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        proposal.proposalId,
        'compensation_started',
      ]),
      kind: 'compensation_started',
      settlement: null,
      occurredAt: now,
    };
    // Durable before the reversal runs, exactly like a forward attempt.
    try {
      this.#store.beginActionAttempt(marker, {
        proposalId: proposal.proposalId,
        capabilityId: proposal.capabilityId,
        rateLimitPerDay: decision.obligations.rateLimitPerDay,
        delegationGrantId: decision.policyContext?.delegationGrantId ?? null,
      });
    } catch (error) {
      return finishBeforeEffect(
        receipt(
          'failed',
          `compensation marker could not be recorded, so nothing was attempted: ${errorDetail(error)}`,
        ),
      );
    }

    const compensationTimeoutMs = options.adapterTimeoutMs ?? ADAPTER_TIMEOUT_MS;
    const effect = await runEffect(
      { ...adapter, execute: adapter.compensate } as ActionAdapter,
      adapterInput,
      compensationTimeoutMs,
    );
    const verified = await runVerify(
      adapter,
      adapterInput,
      compensationTimeoutMs,
    );
    /**
     * Prove the reversal against what the FORWARD effect actually wrote.
     *
     * This used to re-derive `adapter.expectedOutcome(...)` from current
     * store state and call the reversal verified whenever the read-back
     * differed from it. But compensation's whole trigger is that the facts
     * changed, so the recomputed expectation had always already moved —
     * making `reversed` true unconditionally. A no-op `compensate` that
     * touched nothing settled `succeeded` with the detail "reversal
     * verified", while the file on disk was byte-identical. The check only
     * ever fired when compensation had been unnecessary.
     *
     * The action's own settled observation is the honest referent: it
     * records the bytes the forward effect really produced.
     */
    const forwardObserved = (() => {
      try {
        const observations = this.#store.listOutcomeObservations(actionId);
        for (let index = observations.length - 1; index >= 0; index -= 1) {
          const candidate = observations[index];
          if (candidate !== undefined && candidate.matchesExpected) {
            return candidate.observedSha256;
          }
        }
        return null;
      } catch {
        return null;
      }
    })();
    const expected = (() => {
      try {
        return adapter.expectedOutcome(adapterInput);
      } catch {
        return null;
      }
    })();

    /**
     * Reversal means the target no longer reads as what the forward effect
     * wrote. With no forward observation to compare against there is
     * nothing to prove, and the settlement below reports
     * `completion_unknown` rather than claiming a reversal it cannot show.
     */
    const reversed =
      verified !== null &&
      forwardObserved !== null &&
      verified.observedSha256 !== forwardObserved;
    const succeeded = effect.disposition === 'applied' && reversed;
    const observation: OutcomeObservation | null =
      verified === null
        ? null
        : {
            protocol: 'continuum.outcome-observation.v1',
            observationId: deterministicId(
              'obs',
              'continuum.outcome-observation.v1',
              [proposal.proposalId, 'compensation'],
            ),
            actionId,
            workspaceId: proposal.workspaceId,
            method: 'read_back',
            adapterId: adapter.adapterId,
            matchesExpected: succeeded,
            expectedSha256: expected?.sha256 ?? null,
            observedSha256: verified.observedSha256,
            observedSummary: verified.observedSummary,
            detail: verified.detail,
            observedAt: settledAt,
          };

    const settled: ActionEvent = {
      ...base,
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        proposal.proposalId,
        'compensation_settled',
      ]),
      kind: 'compensation_settled',
      settlement: {
        outcome: succeeded
          ? 'succeeded'
          : verified === null || forwardObserved === null
            ? 'completion_unknown'
            : 'failed',
        detail: succeeded
          ? `${effect.detail}; reversal verified against what the forward effect wrote: ${observation?.observedSummary ?? 'n/a'}`
          : verified === null
            ? `${effect.detail}; the verify path could not run, so the original effect must be assumed to still exist`
            : forwardObserved === null
              ? `${effect.detail}; this action has no settled read-back of the forward effect, so the reversal cannot be proven either way`
              : `${effect.detail}; the target still reads as what the forward effect wrote, so the effect was NOT reversed`,
        observationId: succeeded ? (observation?.observationId ?? null) : null,
        reconciled: false,
      },
      occurredAt: settledAt,
    };

    const built = receipt(
      decision.verdict === 'CONFIRM_REQUIRED' ? 'confirmed_executed' : 'executed',
      `action ${actionId} compensation ${succeeded ? 'verified' : 'not verified'}`,
    );
    const persistenceFailureReceipt = receipt(
      'failed',
      `action ${actionId} compensation result could not be persisted; the reversal status is unknown and must be reconciled before any retry`,
    );
    try {
      this.#store.commitActionTransition({
        events: [settled],
        observation: succeeded ? observation : null,
        impactEdges: [],
        proposal,
        decision,
        receipt: built,
        executionInput,
      });
      return {
        receipt: built,
        result: { actionId, compensated: succeeded, observation },
      };
    } catch {
      return finish(
        persistenceFailureReceipt,
        null,
        {
          actionId,
          effectStatus: 'unknown',
          recovery: 'reconcile_action',
        },
      );
    }
  }

  /**
   * Edges from a verified effect: the action points at every memory it
   * consumed (so correcting one reaches the action) and at the object it
   * wrote (so a repair proposal can name the artifact).
   */
  #buildProvenanceEdges(
    adapter: ActionAdapter,
    adapterInput: Parameters<ActionAdapter['provenance']>[0],
    proposal: ProposalEnvelope,
    actionId: string,
    at: string,
  ): readonly ImpactEdge[] {
    const provenance = adapter.provenance(adapterInput);
    const edge = (
      to: ImpactEdge['to'],
      edgeKind: ImpactEdge['edgeKind'],
      detail: string,
      key: string,
    ): ImpactEdge =>
      ImpactEdgeSchema.parse({
        protocol: 'continuum.impact-edge.v1',
        impactEdgeId: deterministicId('ime', 'continuum.impact-edge.v1', [
          proposal.proposalId,
          key,
        ]),
        workspaceId: proposal.workspaceId,
        from: { kind: 'action', id: actionId },
        to,
        edgeKind,
        detail,
        proposalId: proposal.proposalId,
        createdAt: at,
      });
    /**
     * The consumed set is capped because the whole settlement commits in
     * one bounded transaction. Silently dropping the tail made a memory
     * that WAS consumed indistinguishable from one that was not — a
     * correction to memory #49 traverses, finds nothing, and reports the
     * artifact clean. So the cap is stated on the produced edge, where a
     * traversal is guaranteed to see it.
     */
    const consumedCap = 48;
    const consumed = provenance.consumedMemoryIds;
    const truncated = Math.max(0, consumed.length - consumedCap);
    const edges: ImpactEdge[] = [
      edge(
        { kind: 'external_object', id: provenance.producedObjectId },
        'produced',
        truncated === 0
          ? 'the action wrote this object outside Continuum'
          : `the action wrote this object outside Continuum; ${String(truncated)} of ${String(consumed.length)} consumed memories are NOT recorded as edges (cap ${String(consumedCap)}) — traversal from this action is incomplete`,
        'produced',
      ),
    ];
    for (const memoryId of consumed.slice(0, consumedCap)) {
      edges.push(
        edge(
          { kind: 'memory', id: memoryId },
          'depends_on',
          'the effect asserted this memory',
          `consumed:${memoryId}`,
        ),
      );
    }
    return edges;
  }

  /** Agency declarations: events, derived impact edges, and receipt as one. */
  #dispatchAgencyDeclaration(parts: {
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly input: JsonValue;
    readonly confirmation: GateConfirmation | null;
    readonly receipt: ReceiptFactory;
    readonly finish: BeforeEffectFinishFactory;
  }): GateExecution {
    const record = parts.input as Record<string, unknown>;
    const declaration = AgencyRecordSchema.parse(record['record']);
    try {
      const plan = buildAgencyDeclarationPlan(
        this.#store,
        {
          requestId: record['requestId'] as string,
          workspaceId: parts.proposal.workspaceId,
          record: declaration,
          kind: record['declarationKind'] as 'declared' | 'updated',
          changeSummary: (record['changeSummary'] as string | null) ?? null,
          actorPrincipalId:
            parts.confirmation?.confirmedBy ??
            parts.proposal.principal.principalId,
          at: parts.proposal.createdAt,
          impactEdges: derivedEdgesForRecord(declaration),
        },
        parts.proposal.proposalId,
      );
      const built = parts.receipt(
        parts.decision.verdict === 'CONFIRM_REQUIRED'
          ? 'confirmed_executed'
          : 'executed',
        `${plan.replayed ? 'replayed' : 'declared'} ${agencyRecordKind(declaration)} ${plan.recordId}`,
      );
      if (plan.replayed) {
        return parts.finish(built, { recordId: plan.recordId, replayed: true });
      }
      this.#store.commitAgencyTransition({
        events: plan.events,
        impactEdges: plan.impactEdges,
        proposal: parts.proposal,
        decision: parts.decision,
        receipt: built,
        executionInput: parts.input,
      });
      return {
        receipt: built,
        result: { recordId: plan.recordId, replayed: false },
      };
    } catch (error) {
      return parts.finish(
        parts.receipt('failed', errorDetail(error)),
      );
    }
  }

  #dispatchColophon(parts: {
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly input: JsonValue;
    readonly confirmation: GateConfirmation | null;
    readonly receipt: ReceiptFactory;
    readonly finish: BeforeEffectFinishFactory;
  }): GateExecution {
    try {
      const plan = parseColophonMutationPlan(parts.input);
      if (
        plan.capabilityId !== parts.proposal.capabilityId ||
        plan.workspaceId !== parts.proposal.workspaceId ||
        parts.confirmation?.renderedContextSha256 !==
          plan.presentationSha256
      ) {
        fail(
          'Colophon confirmation does not bind the exact server-rendered plan',
        );
      }
      const built = parts.receipt(
        'confirmed_executed',
        `Colophon ${plan.capabilityId} committed locally; no external send or publication was performed`,
        plan.events.map((event) => event.eventId),
      );
      const committed = this.#store.commitColophonLineageWithGateReceipt({
        events: plan.events,
        proposal: parts.proposal,
        decision: parts.decision,
        receipt: built,
        executionInput: parts.input,
      });
      return { receipt: built, result: committed };
    } catch (error) {
      return parts.finish(parts.receipt('failed', errorDetail(error)));
    }
  }

  #dispatchColophonSealImport(parts: {
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly input: JsonValue;
    readonly confirmation: GateConfirmation | null;
    readonly receipt: ReceiptFactory;
    readonly finish: BeforeEffectFinishFactory;
  }): GateExecution {
    try {
      const plan = parseColophonSealImportPlan(parts.input);
      if (
        plan.capabilityId !== parts.proposal.capabilityId ||
        plan.workspaceId !== parts.proposal.workspaceId ||
        parts.confirmation?.renderedContextSha256 !==
          plan.presentationSha256
      ) {
        fail(
          'Colophon Seal confirmation does not bind the exact server-rendered verification report',
        );
      }
      const built = parts.receipt(
        'confirmed_executed',
        `Experimental Colophon Seal verification ${plan.verification.verification_id} stored locally; no project truth upgrade or external effect was performed`,
        [plan.verification.authority_event_id],
      );
      const committed =
        this.#store.commitColophonSealVerificationWithGateReceipt({
          verification: plan.verification,
          proposal: parts.proposal,
          decision: parts.decision,
          receipt: built,
          executionInput: parts.input,
        });
      return { receipt: built, result: committed };
    } catch (error) {
      return parts.finish(parts.receipt('failed', errorDetail(error)));
    }
  }

  /** Reserving an effect key: request and authorization in one transaction. */
  #dispatchActionRequest(parts: {
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly input: JsonValue;
    readonly now: string;
    readonly receipt: ReceiptFactory;
    readonly finish: BeforeEffectFinishFactory;
  }): GateExecution {
    const record = parts.input as Record<string, unknown>;
    const actionId = record['actionId'] as string;
    const capabilityId = record['capabilityId'] as string;
    const effectKey = record['effectKey'] as string;
    const base = {
      protocol: 'continuum.action-event.v1' as const,
      actionId,
      workspaceId: parts.proposal.workspaceId,
      capabilityId,
      effectKey,
      attemptNumber: 1,
      settlement: null,
      adapterId: null,
      proposalId: parts.proposal.proposalId,
      actorPrincipalId: parts.proposal.principal.principalId,
      occurredAt: parts.now,
    };
    const requested: ActionEvent = {
      ...base,
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        parts.proposal.proposalId,
        'requested',
      ]),
      kind: 'requested',
      request: {
        protocol: 'continuum.action-request.v1',
        actionId,
        workspaceId: parts.proposal.workspaceId,
        capabilityId,
        params: record['params'] as Record<string, unknown>,
        effectKey,
        scopePath: (record['scopePath'] as string | undefined) ?? '/',
        goalId: (record['goalId'] as string | null) ?? null,
        taskId: (record['taskId'] as string | null) ?? null,
        expectedOutcomeSha256: null,
        requestedByPrincipalId: parts.proposal.principal.principalId,
        createdAt: parts.proposal.createdAt,
      },
    };
    const authorized: ActionEvent = {
      ...base,
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        parts.proposal.proposalId,
        'authorized',
      ]),
      kind: 'authorized',
      request: null,
    };
    const built = parts.receipt(
      parts.decision.verdict === 'CONFIRM_REQUIRED'
        ? 'confirmed_executed'
        : 'executed',
      `action ${actionId} authorized on effect key ${effectKey}`,
    );
    /**
     * Bind the action to the plan item it serves. Without this edge a
     * correction to a goal or task would not reach the actions taken to
     * satisfy it — the repair would look contained while the real-world
     * effects built on the corrected plan stayed invisible.
     */
    const planEdges: ImpactEdge[] = [];
    const goalId = (record['goalId'] as string | null) ?? null;
    const taskId = (record['taskId'] as string | null) ?? null;
    for (const [kind, id] of [
      ['task', taskId],
      ['goal', goalId],
    ] as const) {
      if (id === null) continue;
      planEdges.push(
        ImpactEdgeSchema.parse({
          protocol: 'continuum.impact-edge.v1',
          impactEdgeId: deterministicId('ime', 'continuum.impact-edge.v1', [
            parts.proposal.proposalId,
            'action-plan',
            kind,
            id,
          ]),
          workspaceId: parts.proposal.workspaceId,
          from: { kind: 'action', id: actionId },
          to: { kind, id },
          edgeKind: 'derived_from',
          detail: `action requested to satisfy this ${kind}`,
          proposalId: parts.proposal.proposalId,
          createdAt: parts.now,
        }),
      );
    }
    try {
      this.#store.commitActionTransition({
        events: [requested, authorized],
        observation: null,
        impactEdges: planEdges,
        proposal: parts.proposal,
        decision: parts.decision,
        receipt: built,
        executionInput: parts.input,
      });
      return { receipt: built, result: { actionId, effectKey } };
    } catch (error) {
      return parts.finish(parts.receipt('failed', errorDetail(error)));
    }
  }

  /** Close a reserved effect key without ever invoking its adapter. */
  #dispatchActionCancellation(parts: {
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly input: JsonValue;
    readonly now: string;
    readonly receipt: ReceiptFactory;
    readonly finish: BeforeEffectFinishFactory;
  }): GateExecution {
    const record = parts.input as Record<string, unknown>;
    const actionId = record['actionId'] as string;
    const state = this.#store.getActionState(actionId);
    if (
      state === null ||
      state.workspaceId !== parts.proposal.workspaceId ||
      state.state !== 'authorized'
    ) {
      return parts.finish(
        parts.receipt(
          'failed',
          `action ${actionId} is absent, cross-workspace, or no longer authorized`,
        ),
      );
    }
    const cancelled: ActionEvent = {
      protocol: 'continuum.action-event.v1',
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        parts.proposal.proposalId,
        'cancelled',
      ]),
      actionId,
      workspaceId: parts.proposal.workspaceId,
      kind: 'cancelled',
      capabilityId: state.capabilityId,
      effectKey: state.effectKey,
      attemptNumber: Math.max(state.attemptNumber, 1),
      request: null,
      settlement: null,
      adapterId: null,
      proposalId: parts.proposal.proposalId,
      actorPrincipalId: parts.proposal.principal.principalId,
      occurredAt: parts.now,
    };
    const built = parts.receipt(
      parts.decision.verdict === 'CONFIRM_REQUIRED'
        ? 'confirmed_executed'
        : 'executed',
      `action ${actionId} cancelled before execution`,
    );
    try {
      this.#store.commitActionTransition({
        events: [cancelled],
        observation: null,
        impactEdges: [],
        proposal: parts.proposal,
        decision: parts.decision,
        receipt: built,
        executionInput: parts.input,
      });
      return {
        receipt: built,
        result: { actionId, state: 'cancelled', effectKey: state.effectKey },
      };
    } catch (error) {
      return parts.finish(parts.receipt('failed', errorDetail(error)));
    }
  }

  /**
   * SIMULATION_ONLY is itself a write into simulation space (ADR-002): the
   * dispatched effect is the durable simulation record, committed atomically
   * with its gate receipt (and, for a live Mind, its creation completion
   * audit). Outcome still reflects the policy path that authorised it.
   */
  #dispatchSimulation(parts: {
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly input: JsonValue;
    readonly now: string;
    readonly receipt: (
      outcome: ExecutionReceipt['outcome'],
      detail: string | null,
      eventIds?: readonly string[],
    ) => ExecutionReceipt;
    readonly finish: (
      built: ExecutionReceipt,
      result?: unknown,
    ) => GateExecution;
    readonly completedAudit: AppendMindsAuditInput | null;
  }): GateExecution {
    const { proposal, decision, input, now } = parts;
    const record_ = input as Record<string, unknown>;
    const outcome: ExecutionReceipt['outcome'] =
      decision.verdict === 'SIMULATION_ONLY'
        ? 'simulated'
        : decision.verdict === 'CONFIRM_REQUIRED'
          ? 'confirmed_executed'
          : 'executed';
    const record: SimulationRecord = SimulationRecordSchema.parse({
      protocol: 'continuum.simulation-record.v1',
      simulationId: deterministicId('sim', 'continuum.simulation-record.v1', [
        proposal.workspaceId,
        proposal.requestId,
      ]),
      requestId: proposal.requestId,
      proposalId: proposal.proposalId,
      workspaceId: proposal.workspaceId,
      provider: record_['provider'],
      principal: proposal.principal,
      brief: record_['brief'],
      scopePath: record_['scopePath'],
      concepts: record_['concepts'],
      interactionId: record_['interactionId'],
      createdAt: now,
    } as unknown as SimulationRecord);
    const built = parts.receipt(outcome, `simulation ${record.simulationId}`);
    const citedMemoryIds = [
      ...new Set(
        record.concepts.flatMap((concept) => [
          ...concept.respectsMemoryIds,
          ...concept.challengesMemoryIds,
        ]),
      ),
    ].sort((left, right) => left.localeCompare(right));
    if (citedMemoryIds.length > 64) {
      return parts.finish(
        parts.receipt(
          'failed',
          `simulation cites ${String(citedMemoryIds.length)} memories; the exact impact lineage limit is 64 and citations cannot be truncated`,
        ),
      );
    }
    const impactEdges = citedMemoryIds.map((memoryId) =>
      ImpactEdgeSchema.parse({
        protocol: 'continuum.impact-edge.v1',
        impactEdgeId: deterministicId('ime', 'continuum.impact-edge.v1', [
          proposal.proposalId,
          'simulation-memory',
          record.simulationId,
          memoryId,
        ]),
        workspaceId: proposal.workspaceId,
        from: { kind: 'simulation', id: record.simulationId },
        to: { kind: 'memory', id: memoryId },
        edgeKind: 'depends_on',
        detail: 'the simulation explicitly cited this active memory',
        proposalId: proposal.proposalId,
        createdAt: now,
      }),
    );
    try {
      this.#store.commitSimulationRecord({
        record,
        impactEdges,
        proposal,
        decision,
        receipt: built,
        executionInput: input,
        completedAudit: parts.completedAudit,
      });
      return { receipt: built, result: record };
    } catch (error) {
      return parts.finish(
        parts.receipt(
          'failed',
          error instanceof Error
            ? error.message.slice(0, 1_024)
            : 'simulation commit failed',
        ),
      );
    }
  }

  /**
   * Attention transitions are gate-dispatched effects on the attention
   * surface: the lifecycle event(s) and the gate receipt commit in one
   * store transaction. Worker emissions additionally honour the declared
   * daily emission cap.
   */
  #dispatchAttention(parts: {
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly input: JsonValue;
    readonly now: string;
    readonly confirmation: GateConfirmation | null;
    readonly receipt: (
      outcome: ExecutionReceipt['outcome'],
      detail: string | null,
      eventIds?: readonly string[],
    ) => ExecutionReceipt;
    readonly finish: (
      built: ExecutionReceipt,
      result?: unknown,
    ) => GateExecution;
  }): GateExecution {
    const { proposal, decision, input, now } = parts;
    const record = input as Record<string, unknown>;
    const attentionEventId = deterministicId(
      'ate',
      'continuum.attention-event.v1',
      [proposal.proposalId],
    );
    let event: AttentionLifecycleEvent;
    if (
      proposal.capabilityId === 'attention.emit' ||
      proposal.capabilityId === 'attention.effectnotice.emit'
    ) {
      const card = AttentionCardSchema.parse(record['card']);
      event = {
        protocol: 'continuum.attention-event.v1',
        attentionEventId,
        workspaceId: proposal.workspaceId,
        cardId: card.cardId,
        kind: 'emitted',
        actorPrincipalId: proposal.principal.principalId,
        card,
        snoozedUntil: null,
        proposalId: proposal.proposalId,
        occurredAt: now,
      };
    } else {
      const action = record['action'] as
        | 'viewed'
        | 'dismissed'
        | 'snoozed'
        | 'acted';
      event = {
        protocol: 'continuum.attention-event.v1',
        attentionEventId,
        workspaceId: proposal.workspaceId,
        cardId: record['cardId'] as string,
        kind: action,
        actorPrincipalId:
          parts.confirmation?.confirmedBy ?? proposal.principal.principalId,
        card: null,
        snoozedUntil:
          action === 'snoozed' ? (record['snoozedUntil'] as string) : null,
        proposalId: proposal.proposalId,
        occurredAt: now,
      };
    }
    const outcome: ExecutionReceipt['outcome'] =
      decision.verdict === 'CONFIRM_REQUIRED' ? 'confirmed_executed' : 'executed';
    const built = parts.receipt(outcome, `attention ${event.cardId}`);
    try {
      this.#store.commitAttentionTransition({
        events: [event],
        proposal,
        decision,
        receipt: built,
        executionInput: input,
      });
      return { receipt: built, result: event };
    } catch (error) {
      return parts.finish(
        parts.receipt(
          'failed',
          error instanceof Error
            ? error.message.slice(0, 1_024)
            : 'attention commit failed',
        ),
      );
    }
  }

  /** Promotion authority events and their receipt land in one transaction. */
  /**
   * The two local paths from the owner's own text to a candidate awaiting
   * review — adopting a simulation concept, and writing a note. Both build a
   * plan first and commit it in one atomic batch beside the receipt, so a
   * failure leaves zero events rather than half a candidate.
   */
  #dispatchManualCandidate(parts: {
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly input: JsonValue;
    readonly confirmation: GateConfirmation | null;
    readonly receipt: (
      outcome: ExecutionReceipt['outcome'],
      detail: string | null,
      eventIds?: readonly string[],
    ) => ExecutionReceipt;
    readonly finish: (
      built: ExecutionReceipt,
      result?: unknown,
    ) => GateExecution;
  }): GateExecution {
    const isNote = parts.proposal.capabilityId === 'memory.note.capture';
    const what = isNote ? 'note capture' : 'simulation promotion';
    if (parts.confirmation === null) {
      return fail(`${what} dispatch requires confirmation`);
    }
    const record = parts.input as Record<string, unknown>;
    try {
      const plan = isNote
        ? buildNoteCapturePlan(
            {
              store: this.#store,
              controllerServiceId: NOTE_CAPTURE_CONTROLLER_SERVICE_ID,
            },
            {
              requestId: record['requestId'] as string,
              workspaceId: parts.proposal.workspaceId,
              subject: record['subject'] as string,
              claim: record['claim'] as string,
              type: record['type'] as 'decision',
              scopePath: record['scopePath'] as string,
              note: record['note'] as string | null,
              capturedBy: parts.confirmation.confirmedBy,
              at: parts.confirmation.confirmedAt,
            },
          )
        : buildSimulationPromotionPlan(
            {
              store: this.#store,
              controllerServiceId: SIMULATION_PROMOTION_CONTROLLER_SERVICE_ID,
            },
            {
              requestId: record['requestId'] as string,
              workspaceId: parts.proposal.workspaceId,
              simulationId: record['simulationId'] as string,
              conceptIndex: record['conceptIndex'] as number,
              promotedBy: parts.confirmation.confirmedBy,
              at: parts.confirmation.confirmedAt,
            },
          );
      const eventIds = plan.events.map((event) => event.eventId);
      const verbs =
        MANUAL_CANDIDATE_RECEIPT_VERBS[parts.proposal.capabilityId] ??
        fail(`${what} has no receipt vocabulary`);
      const built = parts.receipt(
        'confirmed_executed',
        `${plan.result.replayed ? verbs.replayed : verbs.fresh} ${plan.result.memoryId}`,
        eventIds,
      );
      if (plan.events.length === 0) {
        const expectedRelationships = [
          {
            from: { kind: 'memory', id: plan.result.memoryId },
            to: { kind: 'source', id: plan.result.sourceEventId },
            edgeKind: 'derived_from',
          },
          ...(isNote
            ? []
            : [
                {
                  from: { kind: 'source', id: plan.result.sourceEventId },
                  to: {
                    kind: 'simulation',
                    id: record['simulationId'] as string,
                  },
                  edgeKind: 'derived_from',
                },
              ]),
        ] as const;
        const storedEdges = this.#store.listImpactEdges(
          parts.proposal.workspaceId,
        );
        for (const expected of expectedRelationships) {
          const matches = storedEdges.filter(
            (edge) =>
              edge.from.kind === expected.from.kind &&
              edge.from.id === expected.from.id &&
              edge.to.kind === expected.to.kind &&
              edge.to.id === expected.to.id &&
              edge.edgeKind === expected.edgeKind,
          );
          if (matches.length !== 1) {
            return fail(
              `${what} replay is missing its exact impact lineage; integrity recovery is required`,
            );
          }
        }
        return parts.finish(built, plan.result);
      }
      const impactEdges: ImpactEdge[] = [
        ImpactEdgeSchema.parse({
          protocol: 'continuum.impact-edge.v1',
          impactEdgeId: deterministicId('ime', 'continuum.impact-edge.v1', [
            parts.proposal.proposalId,
            'manual-memory-source',
            plan.result.memoryId,
            plan.result.sourceEventId,
          ]),
          workspaceId: parts.proposal.workspaceId,
          from: { kind: 'memory', id: plan.result.memoryId },
          to: { kind: 'source', id: plan.result.sourceEventId },
          edgeKind: 'derived_from',
          detail: 'the memory candidate is derived from this owner-authored source',
          proposalId: parts.proposal.proposalId,
          createdAt: built.completedAt,
        }),
      ];
      if (!isNote) {
        impactEdges.push(
          ImpactEdgeSchema.parse({
            protocol: 'continuum.impact-edge.v1',
            impactEdgeId: deterministicId('ime', 'continuum.impact-edge.v1', [
              parts.proposal.proposalId,
              'promotion-source-simulation',
              plan.result.sourceEventId,
              record['simulationId'] as string,
            ]),
            workspaceId: parts.proposal.workspaceId,
            from: { kind: 'source', id: plan.result.sourceEventId },
            to: {
              kind: 'simulation',
              id: record['simulationId'] as string,
            },
            edgeKind: 'derived_from',
            detail: 'the owner-authored source adopts a concept from this simulation',
            proposalId: parts.proposal.proposalId,
            createdAt: built.completedAt,
          }),
        );
      }
      this.#store.commitDomainEventsWithGateReceipt({
        events: plan.events,
        impactEdges,
        proposal: parts.proposal,
        decision: parts.decision,
        receipt: built,
        executionInput: parts.input,
      });
      return { receipt: built, result: plan.result };
    } catch (error) {
      return parts.finish(
        parts.receipt(
          'failed',
          error instanceof Error
            ? error.message.slice(0, 1_024)
            : `${what} failed`,
        ),
      );
    }
  }

  #dispatch(
    proposal: ProposalEnvelope,
    input: JsonValue,
    confirmation: GateConfirmation | null,
  ): unknown {
    const record = input as Record<string, unknown>;
    if (
      proposal.capabilityId === 'memory.review.approve' ||
      proposal.capabilityId === 'memory.review.reject' ||
      proposal.capabilityId === 'memory.retract'
    ) {
      if (confirmation === null) {
        throw new Error('memory review dispatch requires confirmation');
      }
      return this.#controller.reviewMemory({
        requestId: record['requestId'] as string,
        memoryId: record['memoryId'] as string,
        expectedVersion: record['expectedVersion'] as number,
        action: record['action'] as 'APPROVE' | 'REJECT' | 'RETRACT',
        decidedBy: confirmation.confirmedBy,
        decidedAt: confirmation.confirmedAt,
        rationale: record['rationale'] as string | null,
      });
    }
    if (proposal.capabilityId === 'conflict.resolve') {
      if (confirmation === null) {
        throw new Error('conflict resolution dispatch requires confirmation');
      }
      const correction = record['correction'] as
        | { statement: string; scopePath?: string }
        | null;
      return this.#controller.resolveConflicts({
        requestId: record['requestId'] as string,
        memoryId: record['memoryId'] as string,
        expectedVersion: record['expectedVersion'] as number,
        action: record['action'] as never,
        decidedBy: confirmation.confirmedBy,
        decidedAt: confirmation.confirmedAt,
        rationale: record['rationale'] as string | null,
        ...(correction === null ? {} : { correction }),
      });
    }
    return fail(
      `capability ${proposal.capabilityId} has no gate dispatch (declared or dedicated-flow)`,
    );
  }

  #compile(parts: {
    readonly request: { requestId: string; workspaceId: string; principal: PrincipalBinding; at: string };
    readonly capabilityId: string;
    readonly input: JsonValue;
    readonly evidenceMemoryIds: readonly string[];
    readonly evidence: { sourceIds: readonly string[]; taint: ProvenanceLabel };
    /** Pre-generation slice hash; when present it is stamped verbatim. */
    readonly sliceSha256Override?: string;
  }): CompiledProposal {
    const { request } = parts;
    if (findCapability(parts.capabilityId) === null) {
      fail(`capability ${parts.capabilityId} is not in the registry`);
    }
    if (request.principal.workspaceId !== request.workspaceId) {
      fail('principal binding crosses the workspace boundary');
    }
    const proposal = ProposalEnvelopeSchema.parse({
      protocol: 'continuum.proposal.v1',
      proposalId: deterministicId('prp', 'continuum.proposal.v1', [
        request.workspaceId,
        request.requestId,
      ]),
      requestId: request.requestId,
      workspaceId: request.workspaceId,
      capabilityId: parts.capabilityId,
      principal: request.principal,
      inputSha256: sha256CanonicalJson(parts.input),
      evidenceMemoryIds: [...parts.evidenceMemoryIds].sort(),
      evidenceSourceIds: [...parts.evidence.sourceIds].sort(),
      evidenceTaint: parts.evidence.taint,
      basedOnProjectionCursor: this.#cursor(request.workspaceId),
      sliceSha256:
        parts.sliceSha256Override ??
        this.#sliceForProposal(
          { capabilityId: parts.capabilityId, workspaceId: request.workspaceId },
          parts.input,
        ),
      protocolVersion: 'continuum.protocol.v1',
      policyVersion: 'continuum.policy.v1',
      createdAt: request.at,
    });
    const confirmationPresentation = this.#confirmationPresentation(
      proposal,
      parts.input,
    );
    return Object.freeze({
      proposal,
      input: parts.input,
      confirmationPresentation,
      confirmationPresentationSha256:
        confirmationPresentation === null
          ? null
          : sha256CanonicalJson(confirmationPresentation),
    });
  }

  /**
   * One presentation renderer for every capability that declares the
   * rendered-context obligation. API, CLI and direct callers may display the
   * copy on CompiledProposal, but execution always re-renders from current
   * authority here so a fabricated CompiledProposal cannot bless a hash.
   */
  #confirmationPresentation(
    proposal: ProposalEnvelope,
    input: JsonValue,
  ): ConfirmationPresentation | null {
    const capability =
      findCapability(proposal.capabilityId) ??
      fail(`capability ${proposal.capabilityId} is not in the registry`);
    if (!capability.obligations.requireRenderedContextHash) return null;

    const record = input as Record<string, unknown>;
    if (
      proposal.capabilityId === 'memory.review.approve' ||
      proposal.capabilityId === 'memory.review.reject' ||
      proposal.capabilityId === 'memory.retract'
    ) {
      const memory =
        this.#store.getMemory(MemoryIdSchema.parse(record['memoryId'])) ??
        fail('review presentation names an absent memory');
      return reviewPresentation(
        memory,
        record['action'] as 'APPROVE' | 'REJECT' | 'RETRACT',
        record['rationale'] as string | null,
      );
    }
    if (proposal.capabilityId === 'conflict.resolve') {
      const memoryId = MemoryIdSchema.parse(record['memoryId']);
      const memory =
        this.#store.getMemory(memoryId) ??
        fail('conflict presentation names an absent memory');
      const conflicts = this.#store.listConflictsForProposedMemory(
        memoryId,
        'unresolved',
      );
      const existingMemories = conflicts
        .map((conflict) => this.#store.getMemory(conflict.existingMemoryId))
        .filter((entry) => entry !== null);
      return conflictResolutionPresentation({
        memory,
        conflicts,
        existingMemories,
        expectedVersion: record['expectedVersion'] as number,
        action: record['action'] as string,
        rationale: record['rationale'] as string | null,
        correction: (record['correction'] ?? null) as JsonValue | null,
      });
    }
    if (proposal.capabilityId === 'memory.note.capture') {
      return noteCapturePresentation({
        claim: record['claim'] as string,
        subject: record['subject'] as string,
        type: record['type'] as string,
        scopePath: record['scopePath'] as string,
        note: record['note'] as string | null,
      });
    }
    if (proposal.capabilityId === 'simulation.promote') {
      const simulation = this.#store
        .listSimulationRecords(proposal.workspaceId)
        .find((entry) => entry.simulationId === record['simulationId']);
      if (simulation === undefined) {
        return fail('promotion presentation names an absent simulation');
      }
      return simulationPromotionPresentation(
        simulation,
        record['conceptIndex'] as number,
      );
    }
    if (proposal.capabilityId === 'agency.declare') {
      return agencyDeclarationPresentation(
        AgencyRecordSchema.parse(record['record']),
        record['declarationKind'] as 'declared' | 'updated',
        record['changeSummary'] as string | null,
      );
    }
    if (proposal.capabilityId === 'action.request') {
      return actionRequestPresentation(
        record['capabilityId'] as string,
        record['params'] as Readonly<Record<string, unknown>>,
        record['goalId'] as string | null,
        record['taskId'] as string | null,
      );
    }
    if (
      ADAPTER_BACKED_CAPABILITIES.has(proposal.capabilityId) ||
      proposal.capabilityId === RECONCILE_CAPABILITY ||
      proposal.capabilityId === COMPENSATION_CAPABILITY ||
      proposal.capabilityId === CANCEL_CAPABILITY
    ) {
      const state =
        this.#store.getActionState(record['actionId'] as string) ??
        fail('action presentation names an absent action');
      const operation =
        proposal.capabilityId === RECONCILE_CAPABILITY
          ? 'reconcile'
          : proposal.capabilityId === COMPENSATION_CAPABILITY
            ? 'compensate'
            : proposal.capabilityId === CANCEL_CAPABILITY
              ? 'cancel'
              : 'execute';
      return actionExecutionPresentation(state, operation);
    }
    if (
      COLOPHON_CAPABILITIES.has(proposal.capabilityId) ||
      proposal.capabilityId === COLOPHON_SEAL_IMPORT_CAPABILITY_ID
    ) {
      if (proposal.capabilityId === COLOPHON_SEAL_IMPORT_CAPABILITY_ID) {
        return colophonSealImportPresentation(
          parseColophonSealImportPlan(record),
        );
      }
      return colophonMutationPresentation(
        parseColophonMutationPlan(record),
      );
    }
    return fail(
      `capability ${proposal.capabilityId} requires a presentation but has no controller renderer`,
    );
  }

  #cursor(workspaceId: string): ProjectionCursor {
    const head = this.#store.getWorkspaceJournalHead(workspaceId);
    return { workspaceId, sequence: head.sequence, digest: head.digest };
  }

  /**
   * The CAS slice: the exact projection fragment the proposal reasoned over.
   * Reviews hash the target memory record; resolutions hash the conflicted
   * record, its unresolved conflict set, and every referenced existing
   * record; continuations hash the full creative slice (active + rejected
   * memories and open conflicts in scope) they were generated from.
   * Unrelated events advancing the journal do not void a decision — only
   * movement inside the slice does.
   */
  #sliceForProposal(
    proposal: { readonly capabilityId: string; readonly workspaceId: string },
    input: JsonValue,
  ): string {
    const record = input as Record<string, unknown>;
    if (proposal.capabilityId === COLOPHON_SEAL_IMPORT_CAPABILITY_ID) {
      const projectId = ColophonProjectIdSchema.parse(record['projectId']);
      return colophonProjectSliceSha256(
        projectId,
        this.#store.getColophonProject(proposal.workspaceId, projectId),
      );
    }
    if (COLOPHON_CAPABILITIES.has(proposal.capabilityId)) {
      const projectId = ColophonProjectIdSchema.parse(record['projectId']);
      const project = this.#store.getColophonProject(
        proposal.workspaceId,
        projectId,
      );
      return colophonProjectSliceSha256(projectId, project);
    }
    if (proposal.capabilityId === 'simulation.continue') {
      return this.#sliceForContinuation(
        proposal.workspaceId,
        record['scopePath'] as string,
      );
    }
    if (
      proposal.capabilityId === 'attention.emit' ||
      proposal.capabilityId === 'attention.effectnotice.emit'
    ) {
      const card = record['card'] as AttentionCard;
      // The emission's slice: whether an open card already occupies the
      // dedupe key, plus the referenced memory records. Reviewing a related
      // memory (or a racing emission) between derive and emit voids stale.
      return sha256CanonicalJson(
        cloneAndFreezeJson({
          cardsEverForDedupe: this.#store.countAttentionCardsByDedupe(
            proposal.workspaceId,
            card.dedupeKey,
          ),
          related: card.relatedMemoryIds.map((memoryId) =>
            this.#store.getMemory(memoryId),
          ),
        } as unknown as JsonValue) as JsonValue,
      );
    }
    if (
      proposal.capabilityId === 'attention.dismiss' ||
      proposal.capabilityId === 'attention.view'
    ) {
      const item = this.#store.getAttentionItem(record['cardId'] as string);
      return sha256CanonicalJson(
        cloneAndFreezeJson(
          (item ?? { absent: record['cardId'] }) as unknown as JsonValue,
        ) as JsonValue,
      );
    }
    if (
      proposal.capabilityId === 'agency.declare' ||
      proposal.capabilityId === 'agency.repair.propose'
    ) {
      // A declaration's slice is the record it targets and the record it
      // supersedes: unrelated agency traffic must not void it, but a
      // competing edit of the same declaration must.
      const recordId = record['recordId'] as string;
      const declaration = record['record'] as AgencyRecord;
      const superseded = supersededIdOf(declaration);
      return sha256CanonicalJson(
        cloneAndFreezeJson({
          target: this.#store.getAgencyRecord(proposal.workspaceId, recordId),
          superseded:
            superseded === null
              ? null
              : this.#store.getAgencyRecord(
                  proposal.workspaceId,
                  superseded,
                ),
        } as unknown as JsonValue) as JsonValue,
      );
    }
    if (proposal.capabilityId === 'action.request') {
      // Whether the effect key is free is the whole precondition.
      const effectKey = record['effectKey'] as string;
      return sha256CanonicalJson(
        cloneAndFreezeJson({
          openOnEffectKey: this.#store
            .listActionStates(proposal.workspaceId)
            .filter(
              (state) =>
                state.effectKey === effectKey &&
                state.state !== 'settled_failed' &&
                state.state !== 'cancelled',
            )
            .map((state) => state.actionId),
        } as unknown as JsonValue) as JsonValue,
      );
    }
    if (
      ADAPTER_BACKED_CAPABILITIES.has(proposal.capabilityId) ||
      proposal.capabilityId === COMPENSATION_CAPABILITY ||
      proposal.capabilityId === RECONCILE_CAPABILITY ||
      proposal.capabilityId === CANCEL_CAPABILITY
    ) {
      const state = this.#store.getActionState(record['actionId'] as string);
      return sha256CanonicalJson(
        cloneAndFreezeJson(
          (state === null
            ? { absent: record['actionId'] }
            : {
                state: state.state,
                attemptNumber: state.attemptNumber,
                effectKey: state.effectKey,
                capabilityId: state.capabilityId,
              }) as unknown as JsonValue,
        ) as JsonValue,
      );
    }
    if (proposal.capabilityId === 'memory.note.capture') {
      // A note cites nothing, so the only stored state its decision depends
      // on is whether an identical note already landed — which is exactly
      // what makes a repeat a replay rather than a duplicate.
      return sha256CanonicalJson(
        cloneAndFreezeJson({
          subject: record['subject'],
          claim: record['claim'],
          scopePath: record['scopePath'],
        } as unknown as JsonValue) as JsonValue,
      );
    }
    if (proposal.capabilityId === 'simulation.promote') {
      const simulation = this.#store
        .listSimulationRecords(proposal.workspaceId)
        .find((entry) => entry.simulationId === record['simulationId']);
      return sha256CanonicalJson(
        cloneAndFreezeJson(
          (simulation === undefined
            ? { absent: record['simulationId'] }
            : {
                simulation,
                conceptIndex: record['conceptIndex'],
              }) as unknown as JsonValue,
        ) as JsonValue,
      );
    }
    return this.#sliceForMemory(
      proposal.capabilityId,
      record['memoryId'] as string,
    );
  }

  #sliceForContinuation(workspaceId: string, scopePath: string): string {
    const slice = assembleCreativeSlice(this.#store, workspaceId, scopePath);
    return sha256CanonicalJson(
      cloneAndFreezeJson(slice as unknown as JsonValue) as JsonValue,
    );
  }

  #continuationEvidence(
    workspaceId: string,
    citedMemoryIds: readonly string[],
  ): { sourceIds: readonly string[]; taint: ProvenanceLabel } {
    const sources = new Map<string, SourceEvent>();
    for (const memoryId of citedMemoryIds) {
      const memory = this.#store.getMemory(memoryId);
      if (memory === null || memory.workspaceId !== workspaceId) {
        fail('proposal names an absent or cross-workspace memory');
      }
      for (const source of this.#memorySources(memoryId)) {
        sources.set(source.sourceEventId, source);
      }
    }
    const list = [...sources.values()];
    return {
      sourceIds: list.map((source) => source.sourceEventId),
      taint: combineTaint(list.map((source) => sourceProvenance(source))),
    };
  }

  #sliceForMemory(capabilityId: string, memoryId: string): string {
    const memory = this.#store.getMemory(MemoryIdSchema.parse(memoryId));
    if (memory === null) return sha256CanonicalJson({ absent: memoryId });
    if (capabilityId === 'conflict.resolve') {
      const conflicts = this.#store.listConflictsForProposedMemory(
        memoryId,
        'unresolved',
      );
      const existing = conflicts
        .map((conflict) => this.#store.getMemory(conflict.existingMemoryId))
        .filter((entry) => entry !== null);
      return sha256CanonicalJson(
        cloneAndFreezeJson({
          memory,
          conflicts,
          existing,
        } as unknown as JsonValue) as JsonValue,
      );
    }
    return sha256CanonicalJson(cloneAndFreezeJson(memory) as JsonValue);
  }

  #reviewEvidence(
    workspaceId: string,
    memoryId: string,
  ): { sourceIds: readonly string[]; taint: ProvenanceLabel } {
    const memory = this.#store.getMemory(memoryId);
    if (memory === null || memory.workspaceId !== workspaceId) {
      fail('proposal names an absent or cross-workspace memory');
    }
    const sources = this.#memorySources(memoryId);
    return {
      sourceIds: sources.map((source) => source.sourceEventId),
      taint: combineTaint(sources.map((source) => sourceProvenance(source))),
    };
  }

  #resolutionEvidence(
    workspaceId: string,
    memoryId: string,
  ): {
    sourceIds: readonly string[];
    taint: ProvenanceLabel;
    memoryIds: readonly string[];
  } {
    const memory = this.#store.getMemory(memoryId);
    if (memory === null || memory.workspaceId !== workspaceId) {
      fail('proposal names an absent or cross-workspace memory');
    }
    const conflicts = this.#store.listConflictsForProposedMemory(
      memoryId,
      'unresolved',
    );
    const memoryIds = [
      memoryId,
      ...conflicts.map((conflict) => conflict.existingMemoryId),
    ];
    const sources = new Map<string, SourceEvent>();
    for (const id of memoryIds) {
      for (const source of this.#memorySources(id)) {
        sources.set(source.sourceEventId, source);
      }
    }
    const list = [...sources.values()];
    return {
      sourceIds: list.map((source) => source.sourceEventId),
      taint: combineTaint(list.map((source) => sourceProvenance(source))),
      memoryIds,
    };
  }

  #memorySources(memoryId: string): readonly SourceEvent[] {
    const sources = new Map<string, SourceEvent>();
    const proposalSource = this.#store.getProposalSourceEvent(memoryId);
    if (proposalSource !== null) {
      sources.set(proposalSource.sourceEventId, proposalSource);
    }
    for (const binding of this.#store.getEvidenceBindings(memoryId)) {
      if (!sources.has(binding.sourceEventId)) {
        const source = this.#store.getSource(binding.sourceEventId);
        if (source !== null) sources.set(source.sourceEventId, source);
      }
    }
    if (sources.size === 0) {
      fail(`memory ${memoryId} has no traceable evidence sources`);
    }
    return [...sources.values()];
  }

  #currentTaint(
    proposal: ProposalEnvelope,
    input: JsonValue,
  ): ProvenanceLabel {
    const sources = proposal.evidenceSourceIds
      .map((sourceEventId) => this.#store.getSource(sourceEventId))
      .filter((source): source is SourceEvent => source !== null);
    if (sources.length !== proposal.evidenceSourceIds.length) {
      fail('proposal cites evidence sources that are absent from authority');
    }
    const sourceTaint = combineTaint(
      sources.map((source) => sourceProvenance(source)),
    );
    if (proposal.capabilityId === COLOPHON_SEAL_IMPORT_CAPABILITY_ID) {
      return 'external_untrusted';
    }
    if (COLOPHON_CAPABILITIES.has(proposal.capabilityId)) {
      return proposal.capabilityId === 'colophon.contribution.record' ||
        proposal.capabilityId === 'colophon.recall.reconcile'
        ? 'external_untrusted'
        : 'user_authored';
    }
    if (
      proposal.capabilityId === 'attention.emit' ||
      proposal.capabilityId === 'attention.effectnotice.emit'
    ) {
      const card = (input as Record<string, unknown>)['card'] as AttentionCard;
      return combineTaint([
        sourceTaint,
        this.#simulationRecordTaint(
          proposal.workspaceId,
          card.relatedSimulationId,
        ),
      ]);
    }
    if (proposal.capabilityId !== 'simulation.promote') return sourceTaint;
    const record = input as Record<string, unknown>;
    const simulation = this.#store
      .listSimulationRecords(proposal.workspaceId)
      .find((entry) => entry.simulationId === record['simulationId']);
    if (simulation === undefined) {
      return fail('promotion taint cannot re-derive an absent simulation');
    }
    return simulation.provider === 'mind' || simulation.provider === 'stateless'
      ? 'external_untrusted'
      : sourceTaint;
  }

  #effectivePolicyCapabilityId(
    proposal: ProposalEnvelope,
    input: JsonValue,
  ): string {
    if (proposal.capabilityId !== 'action.request') {
      return proposal.capabilityId;
    }
    const deferred = MindsTaskGateExecutionReferenceSchema.safeParse(input);
    if (!deferred.success) return proposal.capabilityId;
    const target = findCapability(deferred.data.capabilityId);
    if (target === null) {
      return fail('bounded deferred Minds Action names an absent capability');
    }
    if (
      target.dispatch !== 'deferred-action' ||
      target.effectDomain !== 'external_egress'
    ) {
      fail('bounded deferred Minds Action names an inadmissible capability');
    }
    return target.capabilityId;
  }

  #simulationRecordTaint(
    workspaceId: string,
    simulationId: string | null,
  ): ProvenanceLabel {
    if (simulationId === null) return 'system_derived';
    const simulation = this.#store
      .listSimulationRecords(workspaceId)
      .find((entry) => entry.simulationId === simulationId);
    if (simulation === undefined) {
      return fail('attention card cites an absent or cross-workspace simulation');
    }
    return simulation.provider === 'mind' || simulation.provider === 'stateless'
      ? 'external_untrusted'
      : 'system_derived';
  }
}

/** The scope recorded on an action's request, defaulting to the root. */
const storedScopePath = (request: JsonValue): string => {
  const scopePath = (request as { scopePath?: unknown } | null)?.scopePath;
  return typeof scopePath === 'string' && scopePath.startsWith('/')
    ? scopePath
    : '/';
};

const errorDetail = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).slice(0, 1_024);

/**
 * An adapter that throws is a failed effect; an adapter that reports
 * 'unknown' is an unresolved one. Both are recorded — neither is allowed to
 * propagate out of the plane and abort the settlement that documents it.
 */
/**
 * Wall-clock bound for a single adapter call. An adapter that never
 * returns would otherwise hold the gate — and, for a real effect, hold the
 * effect key — forever with no record of why.
 */
const ADAPTER_TIMEOUT_MS = 30_000;

const withTimeout = async <T>(
  work: Promise<T>,
  timeoutMs: number,
  onTimeout?: () => void,
): Promise<{ ok: true; value: T } | { ok: false; timedOut: true }> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ ok: false; timedOut: true }>((resolve) => {
    timer = setTimeout(() => {
      onTimeout?.();
      resolve({ ok: false, timedOut: true });
    }, timeoutMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([
      work.then((value) => ({ ok: true as const, value })),
      timeout,
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
};

const runEffect = async (
  adapter: ActionAdapter,
  input: Parameters<ActionAdapter['execute']>[0],
  timeoutMs: number = ADAPTER_TIMEOUT_MS,
): Promise<{ disposition: 'applied' | 'unknown'; detail: string }> => {
  try {
    const controller = new AbortController();
    const raced = await withTimeout(
      adapter.execute({ ...input, signal: controller.signal }),
      timeoutMs,
      () => controller.abort(),
    );
    if (!raced.ok) {
      // A timeout is the canonical unknown: the effect may well have
      // landed, so calling it a failure is how a retry double-sends.
      return {
        disposition: 'unknown',
        detail: `adapter did not return within ${String(timeoutMs)}ms; the effect may or may not have happened`,
      };
    }
    return raced.value;
  } catch (error) {
    return {
      disposition: 'unknown',
      detail: `adapter threw before reporting a disposition: ${errorDetail(error)}`,
    };
  }
};

/**
 * A verify path that itself fails proves nothing either way, so it yields
 * null and the settlement cannot claim success.
 */
const runVerify = async (
  adapter: ActionAdapter,
  input: Parameters<ActionAdapter['verify']>[0],
  timeoutMs: number = ADAPTER_TIMEOUT_MS,
): Promise<Awaited<ReturnType<ActionAdapter['verify']>> | null> => {
  try {
    const controller = new AbortController();
    const raced = await withTimeout(
      adapter.verify({ ...input, signal: controller.signal }),
      timeoutMs,
      () => controller.abort(),
    );
    // A verify that hangs proves nothing, exactly like one that throws.
    return raced.ok ? raced.value : null;
  } catch {
    return null;
  }
};
