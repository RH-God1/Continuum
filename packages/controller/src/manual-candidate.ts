import type { MemoryCandidate, MemoryRecord, MemoryTransitionRequest, SourceEvent } from '@continuum/contracts';
import { cloneAndFreezeJson, sha256CanonicalJson, type JsonValue } from '@continuum/memory-kernel';
import {
  bindEvidenceToMemory,
  materializeProposal,
  transitionMemory,
  verifyCaptureProposal,
} from '@continuum/memory-domain';
import type { AppendDomainEventInput, ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { deterministicId } from './ids.js';

const fail = (message: string): never => {
  throw new Error(message);
};

/**
 * Deterministic-id namespaces, supplied by each caller rather than derived
 * here. They are frozen per pipeline: changing one would give an already
 * committed record a different identity, so a historical replay would stop
 * recognising its own memory. `manual-candidate-identity.test.ts` pins them.
 */
export interface ManualCandidateNamespaces {
  readonly memory: string;
  readonly sourceEvent: string;
  readonly sourceOperation: string;
  readonly memoryProposedEvent: string;
  readonly memoryProposedOperation: string;
  readonly evidenceBoundEvent: string;
  readonly evidenceBoundOperation: string;
  readonly pendingReviewEvent: string;
  readonly pendingReviewOperation: string;
}

export interface ManualCandidatePlanOptions {
  readonly store: ContinuumSQLiteStore;
  readonly controllerServiceId: string;
  readonly namespaces: ManualCandidateNamespaces;
  /** Names this pipeline in its own failure messages ("promotion", "note"). */
  readonly label: string;
}

export interface ManualCandidateInput {
  readonly workspaceId: string;
  readonly at: string;
  readonly source: SourceEvent;
  readonly candidate: MemoryCandidate;
  /** Identity parts placed before the candidate digest in the memory id. */
  readonly memoryIdentityParts: readonly JsonValue[];
  /** Identity parts shared by every event and operation id in the plan. */
  readonly eventIdentityParts: readonly JsonValue[];
}

export interface ManualCandidateResult {
  readonly replayed: boolean;
  readonly sourceEventId: string;
  readonly memoryId: string;
  readonly memoryStatus: string;
}

export interface ManualCandidatePlan {
  readonly result: ManualCandidateResult;
  readonly events: readonly AppendDomainEventInput[];
}

const controllerTransition = (
  controllerServiceId: string,
  memory: MemoryRecord,
  toStatus: 'evidence_bound' | 'pending_review',
  occurredAt: string,
): MemoryTransitionRequest => ({
  memoryId: memory.memoryId,
  expectedVersion: memory.version,
  fromStatus: memory.status,
  toStatus,
  actor: { kind: 'controller', actorId: controllerServiceId },
  occurredAt,
  supersededBy: null,
});

/**
 * The one local path from owner-authored text to a candidate awaiting review.
 *
 * Both callers — adopting a simulation concept and capturing a note — are the
 * owner's own act, so the source is `manual` and the taint is user_authored by
 * construction. Neither touches the Minds audit tables, so a local candidate
 * can never impersonate a live extraction. This builds a plan only; the
 * ProposalGate is the sole runtime path allowed to commit it with a receipt.
 * Zero Cognition.
 *
 * Identity is the content, not the request that carried it: a second request
 * for the same content adopts the existing result instead of creating a
 * duplicate, and a source without its derived memory is refused rather than
 * reported as a successful replay.
 */
export const buildManualCandidatePlan = (
  options: ManualCandidatePlanOptions,
  input: ManualCandidateInput,
): ManualCandidatePlan => {
  const { namespaces, label } = options;
  const { source, candidate } = input;

  // The same deep validator the Minds path uses guards the local path.
  verifyCaptureProposal(source, {
    protocol: 'continuum.memory.v1',
    sourceEventId: source.sourceEventId,
    candidates: [candidate],
  });

  const memoryId = deterministicId('mem', namespaces.memory, [
    ...input.memoryIdentityParts,
    sha256CanonicalJson(cloneAndFreezeJson(candidate) as JsonValue),
  ]);

  const existing = options.store.getMemory(memoryId);
  if (existing !== null) {
    if (existing.workspaceId !== input.workspaceId) {
      return fail(`${label} replay crosses a workspace boundary`);
    }
    const existingSource = options.store.getProposalSourceEvent(memoryId);
    if (
      existingSource === null ||
      existingSource.workspaceId !== input.workspaceId ||
      existingSource.rawText !== source.rawText ||
      existingSource.rawTextSha256 !== source.rawTextSha256
    ) {
      return fail(`${label} replay does not match its stored source evidence`);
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
  if (options.store.getSource(source.sourceEventId) !== null) {
    return fail(
      `${label} source exists without its derived memory; integrity recovery is required`,
    );
  }

  const parts = [...input.eventIdentityParts, memoryId];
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
    controllerTransition(options.controllerServiceId, proposed, 'evidence_bound', input.at),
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

  const events: readonly AppendDomainEventInput[] = [
    {
      workspaceId: input.workspaceId,
      eventId: deterministicId('evt', namespaces.sourceEvent, [source.sourceEventId]),
      operationId: deterministicId('op', namespaces.sourceOperation, parts),
      actorId: source.authorId,
      eventType: 'SOURCE_CAPTURED',
      createdAt: source.createdAt,
      payload: { source },
    },
    {
      workspaceId: input.workspaceId,
      eventId: deterministicId('evt', namespaces.memoryProposedEvent, parts),
      operationId: deterministicId('op', namespaces.memoryProposedOperation, parts),
      actorId: options.controllerServiceId,
      eventType: 'MEMORY_PROPOSED',
      createdAt: input.at,
      payload: { sourceEventId: source.sourceEventId, memory: proposed },
    },
    {
      workspaceId: input.workspaceId,
      eventId: deterministicId('evt', namespaces.evidenceBoundEvent, parts),
      operationId: deterministicId('op', namespaces.evidenceBoundOperation, parts),
      actorId: options.controllerServiceId,
      eventType: 'EVIDENCE_BOUND',
      createdAt: input.at,
      payload: { memory: evidenceBound.memory, binding: evidenceBound.binding },
    },
    {
      workspaceId: input.workspaceId,
      eventId: deterministicId('evt', namespaces.pendingReviewEvent, parts),
      operationId: deterministicId('op', namespaces.pendingReviewOperation, parts),
      actorId: options.controllerServiceId,
      eventType: 'MEMORY_SUBMITTED_FOR_REVIEW',
      createdAt: input.at,
      payload: { memory: pendingReview },
    },
  ];

  return Object.freeze({
    result: Object.freeze({
      replayed: false,
      sourceEventId: source.sourceEventId,
      memoryId,
      memoryStatus: pendingReview.status,
    }),
    events: Object.freeze(events),
  });
};
