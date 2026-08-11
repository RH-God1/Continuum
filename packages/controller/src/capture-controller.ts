import {
  ConflictResolutionOutcomeSchema,
  CanonicalTimestampSchema,
  HumanApprovalDecisionSchema,
  MemoryConflictSchema,
  ServiceIdSchema,
  SourceEventSchema,
  WorkspaceIdSchema,
  type ConflictResolutionOutcome,
  type HumanApprovalDecision,
  type MemoryCandidate,
  type MemoryConflict,
  type MemoryProposal,
  type MemoryRecord,
  type SourceEvent,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import {
  bindEvidenceToMemory,
  findPotentialConflicts,
  materializeProposal,
  transitionMemory,
} from '@continuum/memory-domain';
import {
  ContinuumSQLiteStore,
  type AppendDomainEventInput,
} from '@continuum/storage-sqlite';

import { deterministicId } from './ids.js';
import {
  CaptureSourceInputSchema,
  ResolveConflictsInputSchema,
  ReviewMemoryInputSchema,
  parseCachedCaptureExtraction,
  parseCaptureExtraction,
  parseReviewItem,
  type CaptureMemoryExtractor,
  type CaptureSourceInput,
  type CaptureToMemoryResult,
  type ConflictResolutionResult,
  type MemoryReviewItem,
  type ResolveConflictsInput,
  type ReviewMemoryInput,
} from './types.js';

const fail = (message: string): never => {
  throw new Error(message);
};

const utf8Digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;

interface PreparedCapture {
  readonly events: readonly AppendDomainEventInput[];
  readonly memoryIds: readonly string[];
}

export interface CaptureToMemoryControllerOptions {
  readonly store: ContinuumSQLiteStore;
  readonly extractor: CaptureMemoryExtractor;
  readonly controllerServiceId: string;
}

export class CaptureToMemoryController {
  readonly #store: ContinuumSQLiteStore;
  readonly #extractor: CaptureMemoryExtractor;
  readonly #controllerServiceId: string;

  constructor(options: CaptureToMemoryControllerOptions) {
    this.#store = options.store;
    this.#extractor = options.extractor;
    this.#controllerServiceId = ServiceIdSchema.parse(
      options.controllerServiceId,
    );
  }

  #sourceFromInput(input: CaptureSourceInput): SourceEvent {
    const sourceEventId = deterministicId(
      'src',
      'continuum.capture.source.v1',
      [input.workspaceId, input.requestId],
    );
    return cloneAndFreezeJson(
      SourceEventSchema.parse({
        protocol: 'continuum.source-event.v1',
        sourceEventId,
        workspaceId: input.workspaceId,
        sourceType: input.sourceType,
        authorId: input.authorId,
        rawText: input.rawText,
        rawTextSha256: utf8Digest(input.rawText),
        occurredAt: input.occurredAt,
        createdAt: input.createdAt,
      }),
    );
  }

  #sourceCapturedEvent(
    input: CaptureSourceInput,
    source: SourceEvent,
  ): AppendDomainEventInput {
    return {
      workspaceId: source.workspaceId,
      eventId: deterministicId(
        'evt',
        'continuum.capture.source-event.v1',
        [source.sourceEventId],
      ),
      operationId: deterministicId(
        'op',
        'continuum.capture.source-operation.v1',
        [input.requestId],
      ),
      actorId: source.authorId,
      eventType: 'SOURCE_CAPTURED',
      createdAt: source.createdAt,
      payload: { source },
    };
  }

  #controllerTransition(
    memory: MemoryRecord,
    toStatus:
      | 'evidence_bound'
      | 'pending_review'
      | 'conflicted'
      | 'superseded'
      | 'expired',
    occurredAt: string,
    supersededBy: string | null = null,
  ) {
    return {
      memoryId: memory.memoryId,
      expectedVersion: memory.version,
      fromStatus: memory.status,
      toStatus,
      actor: {
        kind: 'controller' as const,
        actorId: this.#controllerServiceId,
      },
      occurredAt,
      supersededBy,
    };
  }

  #humanTransition(
    memory: MemoryRecord,
    toStatus: 'active' | 'rejected' | 'retracted',
    decidedBy: string,
    occurredAt: string,
  ) {
    return {
      memoryId: memory.memoryId,
      expectedVersion: memory.version,
      fromStatus: memory.status,
      toStatus,
      actor: { kind: 'human' as const, actorId: decidedBy },
      occurredAt,
      supersededBy: null,
    };
  }

  #prepareCapture(
    source: SourceEvent,
    proposal: MemoryProposal,
    replyFingerprint: string,
    processedAt: string,
  ): PreparedCapture {
    if (proposal.sourceEventId !== source.sourceEventId) {
      fail('Minds proposal names a different source event');
    }
    if (processedAt < source.createdAt) {
      fail('memory extraction completed before the source was captured');
    }

    const candidateDigests = new Set<string>();
    const events: AppendDomainEventInput[] = [];
    const memoryIds: string[] = [];

    proposal.candidates.forEach((candidate, index) => {
      if (candidate.type === 'simulation') {
        fail('capture flow cannot promote a simulation candidate');
      }
      const candidateDigest = sha256CanonicalJson(
        cloneAndFreezeJson(candidate) as JsonValue,
      );
      if (candidateDigests.has(candidateDigest)) {
        fail('Minds proposal contains a duplicate memory candidate');
      }
      candidateDigests.add(candidateDigest);

      const memoryId = deterministicId(
        'mem',
        'continuum.capture.memory.v1',
        [source.sourceEventId, candidateDigest],
      );
      const proposed = materializeProposal({
        memoryId,
        workspaceId: source.workspaceId,
        candidate,
        createdAt: processedAt,
      });
      const evidenceBound = bindEvidenceToMemory(
        proposed,
        source,
        candidate,
        this.#controllerTransition(proposed, 'evidence_bound', processedAt),
      );
      const pendingReview = transitionMemory(
        evidenceBound.memory,
        this.#controllerTransition(
          evidenceBound.memory,
          'pending_review',
          processedAt,
        ),
      );

      const eventBase: readonly JsonValue[] = [
        source.sourceEventId,
        replyFingerprint,
        index,
        memoryId,
      ];
      events.push(
        {
          workspaceId: source.workspaceId,
          eventId: deterministicId(
            'evt',
            'continuum.capture.memory-proposed-event.v1',
            eventBase,
          ),
          operationId: deterministicId(
            'op',
            'continuum.capture.memory-proposed-operation.v1',
            eventBase,
          ),
          actorId: this.#controllerServiceId,
          eventType: 'MEMORY_PROPOSED',
          createdAt: processedAt,
          payload: {
            sourceEventId: source.sourceEventId,
            memory: proposed,
          },
        },
        {
          workspaceId: source.workspaceId,
          eventId: deterministicId(
            'evt',
            'continuum.capture.evidence-bound-event.v1',
            eventBase,
          ),
          operationId: deterministicId(
            'op',
            'continuum.capture.evidence-bound-operation.v1',
            eventBase,
          ),
          actorId: this.#controllerServiceId,
          eventType: 'EVIDENCE_BOUND',
          createdAt: processedAt,
          payload: {
            memory: evidenceBound.memory,
            binding: evidenceBound.binding,
          },
        },
        {
          workspaceId: source.workspaceId,
          eventId: deterministicId(
            'evt',
            'continuum.capture.pending-review-event.v1',
            eventBase,
          ),
          operationId: deterministicId(
            'op',
            'continuum.capture.pending-review-operation.v1',
            eventBase,
          ),
          actorId: this.#controllerServiceId,
          eventType: 'MEMORY_SUBMITTED_FOR_REVIEW',
          createdAt: processedAt,
          payload: { memory: pendingReview },
        },
      );
      memoryIds.push(memoryId);
    });

    return Object.freeze({
      events: Object.freeze(events),
      memoryIds: Object.freeze(memoryIds),
    });
  }

  #reviewItem(memoryId: string): MemoryReviewItem {
    const memory = this.#store.getMemory(memoryId);
    const source = this.#store.getProposalSourceEvent(memoryId);
    if (memory === null || source === null) {
      return fail('memory review item is missing its memory or source');
    }
    const evidence = this.#store.getEvidenceBindings(memoryId);
    if (evidence.length < 1) {
      return fail('memory review item has no verified evidence');
    }
    const unresolvedConflicts = this.#store.listConflictsForProposedMemory(
      memoryId,
      'unresolved',
    );
    return parseReviewItem({ memory, source, evidence, unresolvedConflicts });
  }

  async capture(rawInput: CaptureSourceInput): Promise<CaptureToMemoryResult> {
    const input = CaptureSourceInputSchema.parse(rawInput);
    const source = this.#sourceFromInput(input);
    this.#store.appendDomainEvent(this.#sourceCapturedEvent(input, source));

    const cached = this.#store.getValidatedExtraction(source.sourceEventId);
    if (cached === null) {
      const extraction = parseCaptureExtraction(
        await this.#extractor.extract(source),
      );
      if (extraction.completedAudit.workspaceId !== source.workspaceId) {
        fail('capture completion audit crosses the workspace boundary');
      }
      const prepared = this.#prepareCapture(
        source,
        extraction.proposal,
        extraction.replyFingerprint,
        extraction.completedAt,
      );
      const commit = this.#store.commitCaptureCompletion({
        audit: {
          interactionId: extraction.completedAudit.interactionId,
          phase: 'COMPLETED',
          task: 'capture',
          workspaceId: extraction.completedAudit.workspaceId,
          replyFingerprint: extraction.replyFingerprint,
          createdAt: extraction.completedAudit.occurredAt,
          record: extraction.completedAudit as unknown as JsonValue,
        },
        extraction: {
          sourceEventId: source.sourceEventId,
          workspaceId: source.workspaceId,
          replyFingerprint: extraction.replyFingerprint,
          proposal: extraction.proposal,
          receipt: extraction.receipt,
          createdAt: extraction.completedAt,
        },
      });
      this.#store.appendDomainEvents(prepared.events);
      return cloneAndFreezeJson({
        source,
        memories: prepared.memoryIds.map((memoryId) =>
          this.#reviewItem(memoryId),
        ),
        replyFingerprint: extraction.replyFingerprint,
        extractionDisposition:
          commit.disposition === 'committed'
            ? ('new' as const)
            : ('recovered' as const),
      });
    }

    const parsedExtraction = parseCachedCaptureExtraction(cached);
    const prepared = this.#prepareCapture(
      source,
      parsedExtraction.proposal,
      parsedExtraction.replyFingerprint,
      parsedExtraction.completedAt,
    );
    this.#store.appendDomainEvents(prepared.events);
    return cloneAndFreezeJson({
      source,
      memories: prepared.memoryIds.map((memoryId) =>
        this.#reviewItem(memoryId),
      ),
      replyFingerprint: parsedExtraction.replyFingerprint,
      extractionDisposition: 'recovered' as const,
    });
  }

  #operationExists(workspaceId: string, operationIds: readonly string[]): boolean {
    const wanted = new Set(operationIds);
    return this.#store
      .readEvents(workspaceId)
      .some((event) => wanted.has(event.operation_id));
  }

  reviewMemory(rawInput: ReviewMemoryInput): MemoryReviewItem {
    const input = ReviewMemoryInputSchema.parse(rawInput);
    const current = this.#store.getMemory(input.memoryId);
    if (current === null) return fail('memory review names an absent memory');

    const targetStatus =
      input.action === 'APPROVE'
        ? 'active'
        : input.action === 'REJECT'
          ? 'rejected'
          : 'retracted';
    const requiredStatus =
      input.action === 'RETRACT' ? 'active' : 'pending_review';
    const retryParts: readonly JsonValue[] = [
      input.requestId,
      input.memoryId,
      input.action,
    ];
    if (
      this.#operationExists(current.workspaceId, [
        deterministicId(
          'op',
          'continuum.capture.human-review-operation.v1',
          retryParts,
        ),
        deterministicId(
          'op',
          'continuum.review.conflict-detected-operation.v1',
          retryParts,
        ),
      ])
    ) {
      return this.#reviewItem(input.memoryId);
    }
    if (
      current.status !== requiredStatus ||
      current.version !== input.expectedVersion
    ) {
      if (current.status === targetStatus) {
        return fail(
          'memory review is stale or conflicts with a completed decision',
        );
      }
      return fail(
        `memory review is stale or the memory is not ${requiredStatus}`,
      );
    }

    const decision: HumanApprovalDecision = HumanApprovalDecisionSchema.parse({
      protocol: 'continuum.human-approval.v1',
      memoryId: input.memoryId,
      expectedVersion: input.expectedVersion,
      decision: input.action,
      decidedBy: input.decidedBy,
      decidedAt: input.decidedAt,
      rationale: input.rationale,
    });
    const eventParts: readonly JsonValue[] = [
      input.requestId,
      input.memoryId,
      input.action,
    ];
    try {
      this.#store.planDomainEvents((view) => {
        const memory = view.getMemory(input.memoryId);
        if (
          memory === null ||
          memory.status !== requiredStatus ||
          memory.version !== input.expectedVersion
        ) {
          return fail(
            `memory review is stale or the memory is not ${requiredStatus}`,
          );
        }
        if (input.action === 'RETRACT') {
          const retracted = transitionMemory(
            memory,
            this.#humanTransition(
              memory,
              'retracted',
              input.decidedBy,
              input.decidedAt,
            ),
          );
          return [
            {
              workspaceId: memory.workspaceId,
              eventId: deterministicId(
                'evt',
                'continuum.capture.human-review-event.v1',
                eventParts,
              ),
              operationId: deterministicId(
                'op',
                'continuum.capture.human-review-operation.v1',
                eventParts,
              ),
              actorId: input.decidedBy,
              eventType: 'MEMORY_RETRACTED',
              createdAt: input.decidedAt,
              payload: { memory: retracted, decision },
            },
          ];
        }
        if (input.action === 'REJECT') {
          const rejected = transitionMemory(
            memory,
            this.#humanTransition(
              memory,
              'rejected',
              input.decidedBy,
              input.decidedAt,
            ),
          );
          return [
            {
              workspaceId: memory.workspaceId,
              eventId: deterministicId(
                'evt',
                'continuum.capture.human-review-event.v1',
                eventParts,
              ),
              operationId: deterministicId(
                'op',
                'continuum.capture.human-review-operation.v1',
                eventParts,
              ),
              actorId: input.decidedBy,
              eventType: 'MEMORY_REJECTED',
              createdAt: input.decidedAt,
              payload: { memory: rejected, decision },
            },
          ];
        }

        const actives = view.listActiveMemoriesByConflictKey(
          memory.workspaceId,
          memory.conflictKey,
        );
        const conflicting = findPotentialConflicts(actives, memory);
        if (conflicting.length === 0) {
          const approved = transitionMemory(
            memory,
            this.#humanTransition(
              memory,
              'active',
              input.decidedBy,
              input.decidedAt,
            ),
          );
          return [
            {
              workspaceId: memory.workspaceId,
              eventId: deterministicId(
                'evt',
                'continuum.capture.human-review-event.v1',
                eventParts,
              ),
              operationId: deterministicId(
                'op',
                'continuum.capture.human-review-operation.v1',
                eventParts,
              ),
              actorId: input.decidedBy,
              eventType: 'MEMORY_APPROVED',
              createdAt: input.decidedAt,
              payload: { memory: approved, decision },
            },
          ];
        }

        const conflicted = transitionMemory(
          memory,
          this.#controllerTransition(memory, 'conflicted', input.decidedAt),
        );
        const conflicts = conflicting.map((existing) =>
          MemoryConflictSchema.parse({
            protocol: 'continuum.memory-conflict.v1',
            conflictId: deterministicId(
              'cfl',
              'continuum.conflict.v1',
              [existing.memoryId, memory.memoryId],
            ),
            workspaceId: memory.workspaceId,
            conflictKey: memory.conflictKey,
            existingMemoryId: existing.memoryId,
            proposedMemoryId: memory.memoryId,
            status: 'unresolved',
            detectedAt: input.decidedAt,
            resolution: null,
            resolvedAt: null,
            resolvedBy: null,
          }),
        );
        return [
          {
            workspaceId: memory.workspaceId,
            eventId: deterministicId(
              'evt',
              'continuum.review.conflict-detected-event.v1',
              eventParts,
            ),
            operationId: deterministicId(
              'op',
              'continuum.review.conflict-detected-operation.v1',
              eventParts,
            ),
            actorId: this.#controllerServiceId,
            eventType: 'CONFLICT_DETECTED',
            createdAt: input.decidedAt,
            payload: { memory: conflicted, conflicts },
          },
        ];
      });
    } catch (error) {
      const latest = this.#store.getMemory(input.memoryId);
      if (latest !== null && latest.status === targetStatus) {
        throw new Error(
          'memory review is stale or conflicts with a completed decision',
          { cause: error },
        );
      }
      throw error;
    }
    return this.#reviewItem(input.memoryId);
  }

  /**
   * Deterministic clock maintenance for approved, time-bounded memories.
   * Expiry is controller authority (never a Mind decision), appends one
   * immutable MEMORY_EXPIRED event, and leaves non-due or non-active records
   * untouched. The resident worker invokes this before deriving attention.
   */
  expireMemories(
    rawWorkspaceId: string,
    rawAt: string,
  ): readonly MemoryRecord[] {
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const at = CanonicalTimestampSchema.parse(rawAt);
    const due = this.#store
      .listMemories(workspaceId)
      .filter(
        (memory) =>
          memory.status === 'active' &&
          memory.validUntil !== undefined &&
          memory.validUntil <= at,
      )
      .sort((left, right) => left.memoryId.localeCompare(right.memoryId));
    const expired: MemoryRecord[] = [];

    for (const candidate of due) {
      let projected: MemoryRecord | null = null;
      try {
        this.#store.planDomainEvents((view) => {
          const current = view.getMemory(candidate.memoryId);
          if (
            current === null ||
            current.status !== 'active' ||
            current.version !== candidate.version ||
            current.validUntil === undefined ||
            current.validUntil > at
          ) {
            return fail('memory is no longer eligible for expiry');
          }
          projected = transitionMemory(
            current,
            this.#controllerTransition(current, 'expired', at),
          );
          const identity: readonly JsonValue[] = [
            current.memoryId,
            current.version,
            current.validUntil,
          ];
          return [
            {
              workspaceId,
              eventId: deterministicId(
                'evt',
                'continuum.memory-expiry-event.v1',
                identity,
              ),
              operationId: deterministicId(
                'op',
                'continuum.memory-expiry-operation.v1',
                identity,
              ),
              actorId: this.#controllerServiceId,
              eventType: 'MEMORY_EXPIRED',
              createdAt: at,
              payload: { memory: projected },
            },
          ];
        });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === 'memory is no longer eligible for expiry'
        ) {
          continue;
        }
        throw error;
      }
      if (projected !== null) expired.push(projected);
    }
    return cloneAndFreezeJson(expired);
  }

  #reconstructResolution(
    input: ResolveConflictsInput,
    workspaceId: string,
  ): ConflictResolutionResult | null {
    const operationId = deterministicId(
      'op',
      'continuum.resolution.conflict-resolved-operation.v1',
      [input.requestId, input.memoryId],
    );
    const priorEvent = this.#store
      .readEvents(workspaceId)
      .find((event) => event.operation_id === operationId);
    if (priorEvent === undefined) return null;
    const outcome = ConflictResolutionOutcomeSchema.parse(
      (priorEvent.payload as { resolution: unknown }).resolution,
    );
    const replacement =
      outcome.activatedMemoryId !== null &&
      outcome.activatedMemoryId !== outcome.proposedMemoryId
        ? this.#reviewItem(outcome.activatedMemoryId)
        : null;
    return cloneAndFreezeJson({
      outcome,
      proposed: this.#reviewItem(input.memoryId),
      replacement,
      conflicts: this.#store.listConflictsForProposedMemory(
        input.memoryId,
        'resolved',
      ),
    }) as unknown as ConflictResolutionResult;
  }

  resolveConflicts(rawInput: ResolveConflictsInput): ConflictResolutionResult {
    const input = ResolveConflictsInputSchema.parse(rawInput);
    const currentRecord = this.#store.getMemory(input.memoryId);
    if (currentRecord === null) {
      return fail('conflict resolution names an absent memory');
    }
    const priorResolution = this.#reconstructResolution(
      input,
      currentRecord.workspaceId,
    );
    if (priorResolution !== null) return priorResolution;

    let outcome: ConflictResolutionOutcome | null = null;
    let replacementMemoryId: string | null = null;

    this.#store.planDomainEvents((view) => {
      const memory = view.getMemory(input.memoryId);
      if (
        memory === null ||
        memory.status !== 'conflicted' ||
        memory.version !== input.expectedVersion
      ) {
        return fail(
          'conflict resolution is stale or the memory is not conflicted',
        );
      }
      const conflicts = view.listUnresolvedConflictsForMemory(input.memoryId);
      if (conflicts.length === 0) {
        return fail('conflicted memory has no unresolved conflict set');
      }
      const existingRecords = conflicts.map((conflict) => {
        const existing = view.getMemory(conflict.existingMemoryId);
        if (existing === null) {
          return fail('conflict set names an absent existing memory');
        }
        return existing;
      });
      const stillActive = existingRecords.filter(
        (existing) => existing.status === 'active',
      );
      const supersededIds = stillActive
        .map((existing) => existing.memoryId)
        .sort();

      const events: AppendDomainEventInput[] = [];
      const resolvedConflicts = (
        action: ConflictResolutionOutcome['action'],
      ): readonly MemoryConflict[] =>
        conflicts.map((conflict) =>
          MemoryConflictSchema.parse({
            ...conflict,
            status: 'resolved',
            resolution: action,
            resolvedAt: input.decidedAt,
            resolvedBy: input.decidedBy,
          }),
        );
      const proposedDecision = (
        action: 'APPROVE' | 'REJECT',
      ): HumanApprovalDecision =>
        HumanApprovalDecisionSchema.parse({
          protocol: 'continuum.human-approval.v1',
          memoryId: memory.memoryId,
          expectedVersion: memory.version,
          decision: action,
          decidedBy: input.decidedBy,
          decidedAt: input.decidedAt,
          rationale: input.rationale,
        });
      const resolutionEvent = (
        kind: string,
        parts: readonly JsonValue[],
        actorId: string,
        eventType: AppendDomainEventInput['eventType'],
        payload: unknown,
      ): AppendDomainEventInput => ({
        workspaceId: memory.workspaceId,
        eventId: deterministicId(
          'evt',
          `continuum.resolution.${kind}-event.v1`,
          parts,
        ),
        operationId: deterministicId(
          'op',
          `continuum.resolution.${kind}-operation.v1`,
          parts,
        ),
        actorId,
        eventType,
        createdAt: input.decidedAt,
        payload,
      });
      const supersededEvents = (replacementId: string): void => {
        for (const existing of stillActive) {
          const superseded = transitionMemory(
            existing,
            this.#controllerTransition(
              existing,
              'superseded',
              input.decidedAt,
              replacementId,
            ),
          );
          events.push(
            resolutionEvent(
              'memory-superseded',
              [input.requestId, existing.memoryId],
              this.#controllerServiceId,
              'MEMORY_SUPERSEDED',
              { memory: superseded },
            ),
          );
        }
      };
      const assertNoResidualConflicts = (activated: MemoryRecord): void => {
        const supersededSet = new Set(supersededIds);
        const remaining = view
          .listActiveMemoriesByConflictKey(
            memory.workspaceId,
            memory.conflictKey,
          )
          .filter((record) => !supersededSet.has(record.memoryId));
        const residual = findPotentialConflicts(remaining, activated);
        if (residual.length > 0) {
          fail(
            `resolution would contradict other active memories: ${residual
              .map((record) => record.memoryId)
              .join(', ')}; resolve or retract those first`,
          );
        }
      };

      let resolvedOutcome: ConflictResolutionOutcome;
      if (input.action === 'KEEP_EXISTING') {
        const rejected = transitionMemory(
          memory,
          this.#humanTransition(
            memory,
            'rejected',
            input.decidedBy,
            input.decidedAt,
          ),
        );
        events.push(
          resolutionEvent(
            'proposed-review',
            [input.requestId, memory.memoryId, 'REJECT'],
            input.decidedBy,
            'MEMORY_REJECTED',
            { memory: rejected, decision: proposedDecision('REJECT') },
          ),
        );
        resolvedOutcome = ConflictResolutionOutcomeSchema.parse({
          protocol: 'continuum.conflict-resolution-outcome.v1',
          action: input.action,
          proposedMemoryId: memory.memoryId,
          activatedMemoryId: null,
          rejectedMemoryId: memory.memoryId,
          supersededMemoryIds: [],
          correctionSourceEventId: null,
          rationale: input.rationale,
        });
      } else if (input.action === 'SUPERSEDE_EXISTING') {
        const activated = transitionMemory(
          memory,
          this.#humanTransition(
            memory,
            'active',
            input.decidedBy,
            input.decidedAt,
          ),
        );
        assertNoResidualConflicts(activated);
        events.push(
          resolutionEvent(
            'proposed-review',
            [input.requestId, memory.memoryId, 'APPROVE'],
            input.decidedBy,
            'MEMORY_APPROVED',
            { memory: activated, decision: proposedDecision('APPROVE') },
          ),
        );
        supersededEvents(memory.memoryId);
        resolvedOutcome = ConflictResolutionOutcomeSchema.parse({
          protocol: 'continuum.conflict-resolution-outcome.v1',
          action: input.action,
          proposedMemoryId: memory.memoryId,
          activatedMemoryId: memory.memoryId,
          rejectedMemoryId: null,
          supersededMemoryIds: supersededIds,
          correctionSourceEventId: null,
          rationale: input.rationale,
        });
      } else {
        const correction = input.correction;
        if (correction === undefined) {
          return fail('correction input is required for this action');
        }
        if (input.action === 'SPLIT_SCOPE') {
          if (conflicts.length !== 1 || stillActive.length !== 1) {
            return fail(
              'SPLIT_SCOPE currently requires exactly one still-active conflicting memory',
            );
          }
          const parentScope = stillActive[0]!.scopePath;
          const childScope = correction.scopePath!;
          const isStrictDescendant =
            parentScope === '/'
              ? childScope !== '/'
              : childScope.startsWith(`${parentScope}/`);
          if (!isStrictDescendant) {
            return fail(
              'SPLIT_SCOPE requires a strict descendant scope of the existing memory',
            );
          }
        }
        const scopePath = correction.scopePath ?? memory.scopePath;
        const correctionSourceEventId = deterministicId(
          'src',
          'continuum.resolution.correction-source.v1',
          [input.requestId],
        );
        const correctionSource = SourceEventSchema.parse({
          protocol: 'continuum.source-event.v1',
          sourceEventId: correctionSourceEventId,
          workspaceId: memory.workspaceId,
          sourceType: 'manual',
          authorId: input.decidedBy,
          rawText: correction.statement,
          rawTextSha256: utf8Digest(correction.statement),
          occurredAt: input.decidedAt,
          createdAt: input.decidedAt,
        });
        const candidate: MemoryCandidate = {
          type: memory.type,
          subject: memory.subject,
          canonicalClaim: correction.statement,
          conflictKey: memory.conflictKey,
          scopePath,
          epistemicMode: 'observed',
          quote: correction.statement,
          startOffset: 0,
          endOffset: correction.statement.length,
          offsetUnit: 'utf16_code_unit',
          rationale: input.rationale,
        };
        const candidateDigest = sha256CanonicalJson(
          cloneAndFreezeJson(candidate) as JsonValue,
        );
        const newMemoryId = deterministicId(
          'mem',
          'continuum.resolution.memory.v1',
          [input.requestId, candidateDigest],
        );
        const proposed = materializeProposal({
          memoryId: newMemoryId,
          workspaceId: memory.workspaceId,
          candidate,
          createdAt: input.decidedAt,
          supersedes: supersededIds,
        });
        const evidenceBound = bindEvidenceToMemory(
          proposed,
          correctionSource,
          candidate,
          this.#controllerTransition(proposed, 'evidence_bound', input.decidedAt),
        );
        const pendingReview = transitionMemory(
          evidenceBound.memory,
          this.#controllerTransition(
            evidenceBound.memory,
            'pending_review',
            input.decidedAt,
          ),
        );
        const activated = transitionMemory(
          pendingReview,
          this.#humanTransition(
            pendingReview,
            'active',
            input.decidedBy,
            input.decidedAt,
          ),
        );
        assertNoResidualConflicts(activated);
        const rejected = transitionMemory(
          memory,
          this.#humanTransition(
            memory,
            'rejected',
            input.decidedBy,
            input.decidedAt,
          ),
        );
        events.push(
          resolutionEvent(
            'correction-source',
            [input.requestId],
            input.decidedBy,
            'SOURCE_CAPTURED',
            { source: correctionSource },
          ),
          resolutionEvent(
            'memory-proposed',
            [input.requestId, newMemoryId],
            this.#controllerServiceId,
            'MEMORY_PROPOSED',
            { sourceEventId: correctionSourceEventId, memory: proposed },
          ),
          resolutionEvent(
            'evidence-bound',
            [input.requestId, newMemoryId],
            this.#controllerServiceId,
            'EVIDENCE_BOUND',
            { memory: evidenceBound.memory, binding: evidenceBound.binding },
          ),
          resolutionEvent(
            'pending-review',
            [input.requestId, newMemoryId],
            this.#controllerServiceId,
            'MEMORY_SUBMITTED_FOR_REVIEW',
            { memory: pendingReview },
          ),
          resolutionEvent(
            'replacement-review',
            [input.requestId, newMemoryId, 'APPROVE'],
            input.decidedBy,
            'MEMORY_APPROVED',
            {
              memory: activated,
              decision: HumanApprovalDecisionSchema.parse({
                protocol: 'continuum.human-approval.v1',
                memoryId: newMemoryId,
                expectedVersion: pendingReview.version,
                decision: 'APPROVE',
                decidedBy: input.decidedBy,
                decidedAt: input.decidedAt,
                rationale: input.rationale,
              }),
            },
          ),
        );
        supersededEvents(newMemoryId);
        events.push(
          resolutionEvent(
            'proposed-review',
            [input.requestId, memory.memoryId, 'REJECT'],
            input.decidedBy,
            'MEMORY_REJECTED',
            { memory: rejected, decision: proposedDecision('REJECT') },
          ),
        );
        replacementMemoryId = newMemoryId;
        resolvedOutcome = ConflictResolutionOutcomeSchema.parse({
          protocol: 'continuum.conflict-resolution-outcome.v1',
          action: input.action,
          proposedMemoryId: memory.memoryId,
          activatedMemoryId: newMemoryId,
          rejectedMemoryId: memory.memoryId,
          supersededMemoryIds: supersededIds,
          correctionSourceEventId,
          rationale: input.rationale,
        });
      }

      events.push(
        resolutionEvent(
          'conflict-resolved',
          [input.requestId, memory.memoryId],
          input.decidedBy,
          'CONFLICT_RESOLVED',
          {
            conflicts: resolvedConflicts(input.action),
            resolution: resolvedOutcome,
          },
        ),
      );
      outcome = resolvedOutcome;
      return events;
    });

    if (outcome === null) {
      return fail('conflict resolution produced no outcome');
    }
    return cloneAndFreezeJson({
      outcome,
      proposed: this.#reviewItem(input.memoryId),
      replacement:
        replacementMemoryId === null
          ? null
          : this.#reviewItem(replacementMemoryId),
      conflicts: this.#store.listConflictsForProposedMemory(
        input.memoryId,
        'resolved',
      ),
    }) as unknown as ConflictResolutionResult;
  }
}
