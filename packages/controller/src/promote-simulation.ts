import {
  CanonicalTimestampSchema,
  RequestIdSchema,
  SimulationIdSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  type MemoryCandidate,
  type MemoryRecord,
  type MemoryTransitionRequest,
  type SimulationRecord,
  type SourceEvent,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/diel-memory-kernel';
import {
  bindEvidenceToMemory,
  materializeProposal,
  transitionMemory,
  verifyCaptureProposal,
} from '@continuum/memory-domain';
import {
  ContinuumSQLiteStore,
  type AppendDomainEventInput,
} from '@continuum/storage-sqlite';
import { z } from 'zod';

import { deterministicId } from './ids.js';

const fail = (message: string): never => {
  throw new Error(message);
};

export const PromoteSimulationInputSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    simulationId: SimulationIdSchema,
    conceptIndex: z.number().int().min(0).max(2),
    promotedBy: UserIdSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export type PromoteSimulationInput = z.input<
  typeof PromoteSimulationInputSchema
>;

export interface PromoteSimulationResult {
  readonly replayed: boolean;
  readonly sourceEventId: string;
  readonly memoryId: string;
  readonly memoryStatus: string;
}

export interface SimulationPromotionOptions {
  readonly store: ContinuumSQLiteStore;
  readonly controllerServiceId: string;
}

const trimmedLabel = (value: string, max = 250): string =>
  value.length <= max ? value : `${value.slice(0, max)}…`;

/**
 * Step 12: adopting a simulation concept into the authority pipeline —
 * entirely locally. The adoption becomes a user-authored manual SourceEvent
 * (the owner's own act, so taint is user_authored by construction) and a
 * deterministic single-candidate proposal that travels the exact same
 * evidence-bound → pending_review path as a Minds extraction, then waits
 * for the same human review gate. No Minds artifacts are fabricated: this
 * pipeline never touches the Minds audit tables, so a local promotion can
 * never impersonate a live extraction. Zero Cognition.
 */
export class SimulationPromotionController {
  readonly #store: ContinuumSQLiteStore;
  readonly #controllerServiceId: string;

  constructor(options: SimulationPromotionOptions) {
    this.#store = options.store;
    this.#controllerServiceId = options.controllerServiceId;
  }

  promote(rawInput: PromoteSimulationInput): PromoteSimulationResult {
    const input = PromoteSimulationInputSchema.parse(rawInput);
    const record = this.#store
      .listSimulationRecords(input.workspaceId)
      .find((entry) => entry.simulationId === input.simulationId);
    if (record === undefined) {
      return fail('promotion names an absent simulation record');
    }
    const concept = record.concepts[input.conceptIndex];
    if (concept === undefined) {
      return fail('promotion names an absent concept index');
    }

    const rawText = [
      `采纳延续概念:${concept.title}`,
      '',
      concept.description,
      '',
      `(来源: ${record.provider} 模拟 ${record.simulationId} 概念 ${String(input.conceptIndex + 1)}, 简报「${record.brief}」)`,
    ].join('\n');
    const sourceEventId = deterministicId(
      'src',
      'continuum.promotion.source.v1',
      [record.simulationId, input.conceptIndex, input.requestId],
    );
    const source: SourceEvent = {
      protocol: 'continuum.source-event.v1',
      sourceEventId,
      workspaceId: input.workspaceId,
      sourceType: 'manual',
      authorId: input.promotedBy,
      rawText,
      rawTextSha256: `sha256:${sha256Utf8(rawText)}`,
      occurredAt: input.at,
      createdAt: input.at,
    };

    const quote = concept.title;
    const startOffset = rawText.indexOf(quote);
    const candidate: MemoryCandidate = {
      type: 'decision',
      subject: trimmedLabel(concept.title),
      canonicalClaim: `采纳延续方向:${trimmedLabel(concept.title, 200)}`,
      conflictKey: this.#conflictKey(record, input.conceptIndex),
      scopePath: record.scopePath,
      epistemicMode: 'observed',
      quote,
      startOffset,
      endOffset: startOffset + quote.length,
      offsetUnit: 'utf16_code_unit',
      rationale: `由所有者采纳自 ${record.provider} 模拟 ${record.simulationId}(概念 ${String(input.conceptIndex + 1)})`,
    };
    // The same deep validator the Minds path uses guards the local path.
    verifyCaptureProposal(source, {
      protocol: 'continuum.memory.v1',
      sourceEventId,
      candidates: [candidate],
    });

    const candidateDigest = sha256CanonicalJson(
      cloneAndFreezeJson(candidate) as JsonValue,
    );
    const memoryId = deterministicId('mem', 'continuum.promotion.memory.v1', [
      record.simulationId,
      input.conceptIndex,
      candidateDigest,
    ]);
    const eventBase: readonly JsonValue[] = [
      record.simulationId,
      input.conceptIndex,
      input.requestId,
      memoryId,
    ];
    const sourceOperationId = deterministicId(
      'op',
      'continuum.promotion.source-operation.v1',
      [input.requestId],
    );
    if (this.#operationExists(input.workspaceId, sourceOperationId)) {
      const existing = this.#store.getMemory(memoryId);
      return Object.freeze({
        replayed: true,
        sourceEventId,
        memoryId,
        memoryStatus: existing?.status ?? 'unknown',
      });
    }

    const proposed = materializeProposal({
      memoryId,
      workspaceId: input.workspaceId,
      candidate,
      createdAt: input.at,
    });
    const evidenceBound = bindEvidenceToMemory(
      proposed,
      source,
      candidate,
      this.#controllerTransition(proposed, 'evidence_bound', input.at),
    );
    const pendingReview = transitionMemory(
      evidenceBound.memory,
      this.#controllerTransition(evidenceBound.memory, 'pending_review', input.at),
    );

    this.#store.appendDomainEvent({
      workspaceId: input.workspaceId,
      eventId: deterministicId('evt', 'continuum.promotion.source-event.v1', [
        sourceEventId,
      ]),
      operationId: sourceOperationId,
      actorId: source.authorId,
      eventType: 'SOURCE_CAPTURED',
      createdAt: source.createdAt,
      payload: { source },
    });
    this.#store.appendDomainEvents([
      {
        workspaceId: input.workspaceId,
        eventId: deterministicId(
          'evt',
          'continuum.promotion.memory-proposed-event.v1',
          eventBase,
        ),
        operationId: deterministicId(
          'op',
          'continuum.promotion.memory-proposed-operation.v1',
          eventBase,
        ),
        actorId: this.#controllerServiceId,
        eventType: 'MEMORY_PROPOSED',
        createdAt: input.at,
        payload: { sourceEventId, memory: proposed },
      },
      {
        workspaceId: input.workspaceId,
        eventId: deterministicId(
          'evt',
          'continuum.promotion.evidence-bound-event.v1',
          eventBase,
        ),
        operationId: deterministicId(
          'op',
          'continuum.promotion.evidence-bound-operation.v1',
          eventBase,
        ),
        actorId: this.#controllerServiceId,
        eventType: 'EVIDENCE_BOUND',
        createdAt: input.at,
        payload: {
          memory: evidenceBound.memory,
          binding: evidenceBound.binding,
        },
      },
      {
        workspaceId: input.workspaceId,
        eventId: deterministicId(
          'evt',
          'continuum.promotion.pending-review-event.v1',
          eventBase,
        ),
        operationId: deterministicId(
          'op',
          'continuum.promotion.pending-review-operation.v1',
          eventBase,
        ),
        actorId: this.#controllerServiceId,
        eventType: 'MEMORY_SUBMITTED_FOR_REVIEW',
        createdAt: input.at,
        payload: { memory: pendingReview },
      },
    ]);
    return Object.freeze({
      replayed: false,
      sourceEventId,
      memoryId,
      memoryStatus: pendingReview.status,
    });
  }

  #conflictKey(record: SimulationRecord, conceptIndex: number): string {
    const hex = record.simulationId.slice('sim_'.length).replaceAll('-', '');
    return `continuation.${hex.slice(0, 12)}.c${String(conceptIndex)}`;
  }

  #controllerTransition(
    memory: MemoryRecord,
    toStatus: 'evidence_bound' | 'pending_review',
    occurredAt: string,
  ): MemoryTransitionRequest {
    return {
      memoryId: memory.memoryId,
      expectedVersion: memory.version,
      fromStatus: memory.status,
      toStatus,
      actor: {
        kind: 'controller',
        actorId: this.#controllerServiceId,
      },
      occurredAt,
      supersededBy: null,
    };
  }

  #operationExists(workspaceId: string, operationId: string): boolean {
    return this.#store
      .readEvents(workspaceId)
      .some((event) => event.operation_id === operationId);
  }
}
