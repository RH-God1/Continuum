import {
  CanonicalTimestampSchema,
  RequestIdSchema,
  SimulationIdSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  type MemoryCandidate,
  type SimulationRecord,
  type SourceEvent,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import { ContinuumSQLiteStore, type AppendDomainEventInput } from '@continuum/storage-sqlite';
import { z } from 'zod';

import { deterministicId } from './ids.js';
import {
  buildManualCandidatePlan,
  type ManualCandidateNamespaces,
} from './manual-candidate.js';
import { CONTINUUM_API_CONTROLLER_SERVICE_ID } from './service-identities.js';

const fail = (message: string): never => {
  throw new Error(message);
};

export const SIMULATION_PROMOTION_CONTROLLER_SERVICE_ID =
  CONTINUUM_API_CONTROLLER_SERVICE_ID;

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
    // Promotion identity is the selected concept, not whichever request ID
    // happened to carry it, and the v1 namespaces below are frozen: changing
    // one would give a promotion already committed by an earlier build a
    // different identity, orphaning it on replay.
    return buildManualCandidatePlan(
      {
        store: options.store,
        controllerServiceId: options.controllerServiceId,
        label: 'promotion',
        namespaces: PROMOTION_NAMESPACES,
      },
      {
        workspaceId: input.workspaceId,
        at: input.at,
        source,
        candidate,
        // Simulation IDs are globally unique and the stored memory is still
        // workspace-checked on replay, so adding workspaceId to the memory
        // identity would only orphan valid historical promotions.
        memoryIdentityParts: [record.simulationId, input.conceptIndex],
        eventIdentityParts: [input.workspaceId, record.simulationId, input.conceptIndex],
      },
    );
};

/** Frozen v1 identity namespaces — see `manual-candidate-identity.test.ts`. */
const PROMOTION_NAMESPACES: ManualCandidateNamespaces = {
  memory: 'continuum.promotion.memory.v1',
  sourceEvent: 'continuum.promotion.source-event.v1',
  sourceOperation: 'continuum.promotion.source-operation.v1',
  memoryProposedEvent: 'continuum.promotion.memory-proposed-event.v1',
  memoryProposedOperation: 'continuum.promotion.memory-proposed-operation.v1',
  evidenceBoundEvent: 'continuum.promotion.evidence-bound-event.v1',
  evidenceBoundOperation: 'continuum.promotion.evidence-bound-operation.v1',
  pendingReviewEvent: 'continuum.promotion.pending-review-event.v1',
  pendingReviewOperation: 'continuum.promotion.pending-review-operation.v1',
};

const conflictKey = (
  record: SimulationRecord,
  conceptIndex: number,
): string => {
    const hex = record.simulationId.slice('sim_'.length).replaceAll('-', '');
    return `continuation.${hex.slice(0, 12)}.c${String(conceptIndex)}`;
};
