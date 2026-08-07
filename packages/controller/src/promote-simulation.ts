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
} from '@continuum/memory-kernel';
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

export const SIMULATION_PROMOTION_CONTROLLER_SERVICE_ID =
  'svc_00000000-0000-4000-8000-000000000101';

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

export interface SimulationPromotionPlanOptions {
  readonly store: ContinuumSQLiteStore;
  readonly controllerServiceId: string;
}

export interface SimulationPromotionPlan {
  readonly result: PromoteSimulationResult;
  readonly events: readonly AppendDomainEventInput[];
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
 * never impersonate a live extraction. This function only builds a plan; the
 * ProposalGate is the sole runtime path allowed to commit it with a receipt.
 * Zero Cognition.
 */
export const buildSimulationPromotionPlan = (
  options: SimulationPromotionPlanOptions,
  rawInput: PromoteSimulationInput,
): SimulationPromotionPlan => {
    const input = PromoteSimulationInputSchema.parse(rawInput);
    const record = options.store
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
      [
        input.workspaceId,
        record.simulationId,
        input.conceptIndex,
        sha256CanonicalJson(cloneAndFreezeJson(concept) as JsonValue),
      ],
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
      conflictKey: conflictKey(record, input.conceptIndex),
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
    // Keep the v1 memory identity stable for promotions already committed by
    // earlier Continuum builds. Simulation IDs are globally unique and the
    // stored memory is still workspace-checked below, so adding workspaceId
    // here would only orphan valid historical promotions on replay.
    const memoryId = deterministicId('mem', 'continuum.promotion.memory.v1', [
      record.simulationId,
      input.conceptIndex,
      candidateDigest,
    ]);

    // Promotion identity is the selected concept, not whichever request ID
    // happened to carry it. A second request therefore adopts the exact
    // existing result, while any incomplete legacy prefix is refused rather
    // than reported as a successful replay with an "unknown" memory.
    const existing = options.store.getMemory(memoryId);
    if (existing !== null) {
      if (existing.workspaceId !== input.workspaceId) {
        return fail('promotion replay crosses a workspace boundary');
      }
      const existingSource = options.store.getProposalSourceEvent(memoryId);
      if (
        existingSource === null ||
        existingSource.workspaceId !== input.workspaceId ||
        existingSource.rawText !== rawText ||
        existingSource.rawTextSha256 !== source.rawTextSha256
      ) {
        return fail('promotion replay does not match its stored source evidence');
      }
      return Object.freeze({
        result: Object.freeze({
          replayed: true,
          sourceEventId: existingSource.sourceEventId,
          memoryId,
          memoryStatus: existing.status,
        }),
        events: Object.freeze([]),
      });
    }
    if (options.store.getSource(sourceEventId) !== null) {
      return fail(
        'promotion source exists without its derived memory; integrity recovery is required',
      );
    }

    const eventBase: readonly JsonValue[] = [
      input.workspaceId,
      record.simulationId,
      input.conceptIndex,
      memoryId,
    ];
    const sourceOperationId = deterministicId(
      'op',
      'continuum.promotion.source-operation.v1',
      eventBase,
    );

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
      controllerTransition(
        options.controllerServiceId,
        proposed,
        'evidence_bound',
        input.at,
      ),
    );
    const pendingReview = transitionMemory(
      evidenceBound.memory,
      controllerTransition(
        options.controllerServiceId,
        evidenceBound.memory,
        'pending_review',
        input.at,
      ),
    );

    const events: readonly AppendDomainEventInput[] = [{
      workspaceId: input.workspaceId,
      eventId: deterministicId('evt', 'continuum.promotion.source-event.v1', [
        sourceEventId,
      ]),
      operationId: sourceOperationId,
      actorId: source.authorId,
      eventType: 'SOURCE_CAPTURED',
      createdAt: source.createdAt,
      payload: { source },
    },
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
        actorId: options.controllerServiceId,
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
        actorId: options.controllerServiceId,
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
        actorId: options.controllerServiceId,
        eventType: 'MEMORY_SUBMITTED_FOR_REVIEW',
        createdAt: input.at,
        payload: { memory: pendingReview },
      },
    ];
    return Object.freeze({
      result: Object.freeze({
        replayed: false,
        sourceEventId,
        memoryId,
        memoryStatus: pendingReview.status,
      }),
      events: Object.freeze(events),
    });
};

const conflictKey = (
  record: SimulationRecord,
  conceptIndex: number,
): string => {
    const hex = record.simulationId.slice('sim_'.length).replaceAll('-', '');
    return `continuation.${hex.slice(0, 12)}.c${String(conceptIndex)}`;
};

const controllerTransition = (
  controllerServiceId: string,
  memory: MemoryRecord,
  toStatus: 'evidence_bound' | 'pending_review',
  occurredAt: string,
): MemoryTransitionRequest => {
    return {
      memoryId: memory.memoryId,
      expectedVersion: memory.version,
      fromStatus: memory.status,
      toStatus,
      actor: {
        kind: 'controller',
        actorId: controllerServiceId,
      },
      occurredAt,
      supersededBy: null,
    };
};
