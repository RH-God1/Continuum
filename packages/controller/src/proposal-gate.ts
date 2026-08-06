import {
  AttentionCardIdSchema,
  AttentionCardSchema,
  BoundedTextSchema,
  CanonicalTimestampSchema,
  ConflictResolutionActionSchema,
  ExecutionReceiptSchema,
  InteractionIdSchema,
  MemoryScopePathSchema,
  NullableRationaleSchema,
  MemoryIdSchema,
  PolicyDecisionSchema,
  PrincipalBindingSchema,
  ProposalEnvelopeSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  SimulationProposalSchema,
  SimulationProviderSchema,
  SimulationRecordSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  type ExecutionReceipt,
  type PolicyDecision,
  type PrincipalBinding,
  type ProjectionCursor,
  type AttentionCard,
  type AttentionLifecycleEvent,
  type ProposalEnvelope,
  type ProvenanceLabel,
  type SimulationRecord,
  type SourceEvent,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';
import { combineTaint, sourceProvenance } from '@continuum/memory-domain';
import {
  ContinuumSQLiteStore,
  type AppendMindsAuditInput,
} from '@continuum/storage-sqlite';
import { z } from 'zod';

import { findCapability } from './capabilities.js';
import { CaptureToMemoryController } from './capture-controller.js';
import { assembleCreativeSlice } from './creative-slice.js';
import { deterministicId } from './ids.js';
import { evaluateProposal } from './policy.js';

const fail = (message: string): never => {
  throw new Error(message);
};

const unique = (values: readonly string[]): readonly string[] =>
  Object.freeze([...new Set(values)].sort());

const dayBefore = (nowIso: string): string =>
  new Date(Date.parse(nowIso) - 24 * 60 * 60 * 1_000).toISOString();

export const GateReviewRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    memoryId: MemoryIdSchema,
    expectedVersion: z.number().int().positive(),
    action: z.enum(['APPROVE', 'REJECT']),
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
    if ((value.provider === 'mind') !== (value.interactionId !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'exactly the mind provider binds a Minds interactionId',
      });
    }
  });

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
    if (
      value.principal.kind === 'worker' &&
      (value.principal.ruleId !== value.card.ruleId ||
        value.principal.ruleVersion !== value.card.ruleVersion)
    ) {
      issue('a worker may only emit cards of its own registered rule');
    }
  });

export const AttentionActionKindSchema = z.enum([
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
export type GateAttentionEmissionRequest = z.infer<
  typeof GateAttentionEmissionRequestSchema
>;
export type GateAttentionActionRequest = z.infer<
  typeof GateAttentionActionRequestSchema
>;

export interface CompiledProposal {
  readonly proposal: ProposalEnvelope;
  readonly input: JsonValue;
}

export const GateConfirmationSchema = z
  .object({
    confirmedBy: UserIdSchema,
    confirmedAt: CanonicalTimestampSchema,
    renderedContextSha256: Sha256DigestSchema.nullable(),
  })
  .strict();

export type GateConfirmation = z.infer<typeof GateConfirmationSchema>;

export interface GateExecution {
  readonly receipt: ExecutionReceipt;
  readonly result: unknown;
}

export interface ProposalGateOptions {
  readonly store: ContinuumSQLiteStore;
  readonly controller: CaptureToMemoryController;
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

  constructor(options: ProposalGateOptions) {
    this.#store = options.store;
    this.#controller = options.controller;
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
          : 'memory.review.reject',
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

  /** Step 11: a worker emission compiles into the same envelope. */
  compileAttentionEmission(
    rawRequest: GateAttentionEmissionRequest,
  ): CompiledProposal {
    const request = GateAttentionEmissionRequestSchema.parse(rawRequest);
    const evidence = this.#continuationEvidence(
      request.workspaceId,
      request.card.relatedMemoryIds,
    );
    const input = cloneAndFreezeJson({
      kind: 'attention.emit',
      requestId: request.requestId,
      card: request.card,
    }) as JsonValue;
    return this.#compile({
      request,
      capabilityId: 'attention.emit',
      input,
      evidenceMemoryIds: request.card.relatedMemoryIds,
      evidence,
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
      kind: 'attention.dismiss',
      requestId: request.requestId,
      cardId: request.cardId,
      action: request.action,
      snoozedUntil: request.snoozedUntil,
    }) as JsonValue;
    return this.#compile({
      request,
      capabilityId: 'attention.dismiss',
      input,
      evidenceMemoryIds: item.card.relatedMemoryIds,
      evidence,
    });
  }

  decide(compiled: CompiledProposal, decidedAtIso: string): PolicyDecision {
    const proposal = ProposalEnvelopeSchema.parse(compiled.proposal);
    if (sha256CanonicalJson(compiled.input) !== proposal.inputSha256) {
      fail('proposal input does not match its committed input hash');
    }
    const rederived = this.#currentTaint(proposal);
    if (rederived !== proposal.evidenceTaint) {
      fail(
        `proposal taint ${proposal.evidenceTaint} does not re-derive from stored evidence (${rederived})`,
      );
    }
    return evaluateProposal(proposal, decidedAtIso);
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
    const proposal = ProposalEnvelopeSchema.parse(compiled.proposal);
    const decision = PolicyDecisionSchema.parse(rawDecision);
    const now = CanonicalTimestampSchema.parse(options.now);
    if (decision.proposalId !== proposal.proposalId) {
      fail('decision does not belong to this proposal');
    }
    const rederived = evaluateProposal(proposal, decision.decidedAt);
    if (sha256CanonicalJson(rederived) !== sha256CanonicalJson(decision)) {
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
      result: unknown = null,
    ): GateExecution => {
      this.#store.appendGateReceipt({ proposal, decision, receipt: built });
      return { receipt: built, result };
    };

    const isSimulationDispatch =
      proposal.capabilityId === 'simulation.continue';

    if (decision.verdict === 'FORBIDDEN') {
      return finish(
        receipt('rejected_forbidden', decision.reasons.at(-1) ?? null),
      );
    }
    if (decision.verdict === 'SIMULATION_ONLY' && !isSimulationDispatch) {
      return finish(
        receipt(
          'simulated',
          'verdict permits simulation space only; no simulation dispatch exists for this capability yet',
        ),
      );
    }
    if (now > decision.expiresAt) {
      return finish(
        receipt(
          'void_expired',
          `decision expired at ${decision.expiresAt}; re-derive the proposal`,
        ),
      );
    }
    let confirmation: GateConfirmation | null = null;
    if (decision.verdict === 'CONFIRM_REQUIRED') {
      if (options.confirmation === null) {
        fail('this verdict requires an explicit human confirmation');
      }
      confirmation = GateConfirmationSchema.parse(options.confirmation);
      if (
        decision.obligations.requireRenderedContextHash &&
        confirmation.renderedContextSha256 === null
      ) {
        fail(
          'policy obliges a rendered-context hash: record what the confirming human saw',
        );
      }
    }

    if (
      this.#sliceForProposal(proposal, compiled.input) !== proposal.sliceSha256
    ) {
      return finish(
        receipt(
          'void_stale',
          'the state slice this proposal reasoned over has advanced; re-derive against the current projection',
        ),
      );
    }

    if (isSimulationDispatch) {
      return this.#dispatchSimulation({
        proposal,
        decision,
        input: compiled.input,
        now,
        receipt,
        finish,
        completedAudit: options.continuation?.completedAudit ?? null,
      });
    }
    if (
      proposal.capabilityId === 'attention.emit' ||
      proposal.capabilityId === 'attention.dismiss'
    ) {
      return this.#dispatchAttention({
        proposal,
        decision,
        input: compiled.input,
        now,
        confirmation,
        receipt,
        finish,
      });
    }

    const cursorBefore = this.#cursor(proposal.workspaceId);
    try {
      const result = this.#dispatch(proposal, compiled.input, confirmation);
      const eventIds = this.#store
        .readEvents(proposal.workspaceId)
        .filter((event) => event.sequence > cursorBefore.sequence)
        .map((event) => event.event_id);
      return finish(
        receipt(
          decision.verdict === 'CONFIRM_REQUIRED'
            ? 'confirmed_executed'
            : 'executed',
          null,
          eventIds,
        ),
        result,
      );
    } catch (error) {
      return finish(
        receipt(
          'failed',
          error instanceof Error ? error.message.slice(0, 1_024) : 'dispatch failed',
        ),
      );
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
    const cap = decision.obligations.rateLimitPerDay;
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
    try {
      this.#store.commitSimulationRecord({
        record,
        proposal,
        decision,
        receipt: built,
        completedAudit: parts.completedAudit,
        // Enforced inside the commit transaction: a concurrent commit cannot
        // slip past a count taken outside it.
        dailyCap: cap === null ? null : { cap, sinceIso: dayBefore(now) },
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
    const emissionCap =
      proposal.capabilityId === 'attention.emit' &&
      decision.obligations.rateLimitPerDay !== null
        ? {
            cap: decision.obligations.rateLimitPerDay,
            sinceIso: dayBefore(now),
          }
        : null;
    if (proposal.capabilityId === 'attention.emit') {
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
      const action = record['action'] as 'dismissed' | 'snoozed' | 'acted';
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
        emissionCap,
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

  #dispatch(
    proposal: ProposalEnvelope,
    input: JsonValue,
    confirmation: GateConfirmation | null,
  ): unknown {
    const record = input as Record<string, unknown>;
    if (
      proposal.capabilityId === 'memory.review.approve' ||
      proposal.capabilityId === 'memory.review.reject'
    ) {
      if (confirmation === null) {
        throw new Error('memory review dispatch requires confirmation');
      }
      return this.#controller.reviewMemory({
        requestId: record['requestId'] as string,
        memoryId: record['memoryId'] as string,
        expectedVersion: record['expectedVersion'] as number,
        action: record['action'] as 'APPROVE' | 'REJECT',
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
    return Object.freeze({ proposal, input: parts.input });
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
    if (proposal.capabilityId === 'simulation.continue') {
      return this.#sliceForContinuation(
        proposal.workspaceId,
        record['scopePath'] as string,
      );
    }
    if (proposal.capabilityId === 'attention.emit') {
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
    if (proposal.capabilityId === 'attention.dismiss') {
      const item = this.#store.getAttentionItem(record['cardId'] as string);
      return sha256CanonicalJson(
        cloneAndFreezeJson(
          (item ?? { absent: record['cardId'] }) as unknown as JsonValue,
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

  #currentTaint(proposal: ProposalEnvelope): ProvenanceLabel {
    const sources = proposal.evidenceSourceIds
      .map((sourceEventId) => this.#store.getSource(sourceEventId))
      .filter((source): source is SourceEvent => source !== null);
    if (sources.length !== proposal.evidenceSourceIds.length) {
      fail('proposal cites evidence sources that are absent from authority');
    }
    return combineTaint(sources.map((source) => sourceProvenance(source)));
  }
}
