import {
  MemoryCandidateSchema,
  MemoryIdSchema,
  MemoryRecordSchema,
  MemoryTransitionRequestSchema,
  WorkspaceIdSchema,
  type MemoryCandidate,
  type EvidenceBinding,
  type MemoryRecord,
  type MemoryStatus,
  type MemoryTransitionRequest,
  type WorkspaceId,
} from '@continuum/contracts';
import { cloneAndFreezeJson } from '@continuum/memory-kernel';

import { buildEvidenceBinding } from './evidence.js';

const fail = (message: string): never => {
  throw new Error(message);
};

const ALLOWED_TRANSITIONS: Readonly<
  Record<MemoryStatus, readonly MemoryStatus[]>
> = Object.freeze({
  proposed: Object.freeze(['evidence_bound', 'rejected'] as const),
  evidence_bound: Object.freeze(['pending_review', 'rejected'] as const),
  pending_review: Object.freeze([
    'conflicted',
    'active',
    'rejected',
  ] as const),
  conflicted: Object.freeze(['active', 'rejected'] as const),
  active: Object.freeze(['superseded', 'retracted', 'expired'] as const),
  superseded: Object.freeze([] as const),
  retracted: Object.freeze([] as const),
  expired: Object.freeze([] as const),
  rejected: Object.freeze([] as const),
});

const HUMAN_TRANSITIONS = new Set<MemoryStatus>([
  'active',
  'rejected',
  'retracted',
]);

const CONTROLLER_TRANSITIONS = new Set<MemoryStatus>([
  'evidence_bound',
  'pending_review',
  'conflicted',
  'superseded',
  'expired',
]);

export interface MaterializeProposalInput {
  readonly memoryId: string;
  readonly workspaceId: string;
  readonly candidate: MemoryCandidate;
  readonly createdAt: string;
  readonly supersedes?: readonly string[];
}

export const materializeProposal = (
  input: MaterializeProposalInput,
): MemoryRecord => {
  const memoryId = MemoryIdSchema.parse(input.memoryId);
  const workspaceId: WorkspaceId = WorkspaceIdSchema.parse(input.workspaceId);
  const candidate = MemoryCandidateSchema.parse(input.candidate);
  const record = MemoryRecordSchema.parse({
    protocol: 'continuum.memory-record.v1',
    memoryId,
    workspaceId,
    type: candidate.type,
    status: 'proposed',
    subject: candidate.subject,
    canonicalClaim: candidate.canonicalClaim,
    conflictKey: candidate.conflictKey,
    scopePath: candidate.scopePath,
    epistemicMode: candidate.epistemicMode,
    validFrom: input.createdAt,
    ...(candidate.validUntil === undefined
      ? {}
      : { validUntil: candidate.validUntil }),
    supersedes: input.supersedes ?? [],
    version: 1,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  });
  return cloneAndFreezeJson(record);
};

const requiredActorFor = (
  status: MemoryStatus,
): 'human' | 'controller' => {
  if (HUMAN_TRANSITIONS.has(status)) return 'human';
  if (CONTROLLER_TRANSITIONS.has(status)) return 'controller';
  return fail(`no actor may transition a memory to ${status}`);
};

const transitionMemoryInternal = (
  rawMemory: unknown,
  rawRequest: MemoryTransitionRequest,
  evidenceVerified: boolean,
): MemoryRecord => {
  const memory = MemoryRecordSchema.parse(rawMemory);
  const request = MemoryTransitionRequestSchema.parse(rawRequest);
  if (request.actor.kind === 'mind') {
    fail('Mind cannot perform authoritative memory transitions');
  }
  if (request.memoryId !== memory.memoryId) {
    fail('transition request names a different memory');
  }
  if (request.expectedVersion !== memory.version) {
    fail('stale memory version');
  }
  if (request.fromStatus !== memory.status) {
    fail('transition fromStatus does not match current memory status');
  }
  if (!ALLOWED_TRANSITIONS[memory.status].includes(request.toStatus)) {
    fail(`illegal memory transition ${memory.status} -> ${request.toStatus}`);
  }
  const requiredActor = requiredActorFor(request.toStatus);
  if (request.actor.kind !== requiredActor) {
    fail(`${request.toStatus} transition requires ${requiredActor} authority`);
  }
  if (request.toStatus === 'evidence_bound' && !evidenceVerified) {
    fail('evidence_bound requires the verified evidence binding entrypoint');
  }
  if (request.occurredAt < memory.updatedAt) {
    fail('transition time cannot precede current memory state');
  }
  if (
    (request.toStatus === 'superseded') !==
    (request.supersededBy !== null)
  ) {
    fail('superseded transition must exclusively name its replacement');
  }
  if (
    request.supersededBy !== null &&
    request.supersededBy === memory.memoryId
  ) {
    fail('a memory cannot supersede itself');
  }
  if (
    memory.type === 'simulation' &&
    request.toStatus !== 'rejected'
  ) {
    fail('simulation remains isolated; selection must create a new proposal');
  }

  const next: Record<string, unknown> = {
    ...memory,
    status: request.toStatus,
    version: memory.version + 1,
    updatedAt: request.occurredAt,
    epistemicMode:
      request.toStatus === 'active'
        ? 'human_approved'
        : memory.epistemicMode,
  };
  if (request.supersededBy !== null) {
    next['supersededBy'] = request.supersededBy;
  }
  return cloneAndFreezeJson(MemoryRecordSchema.parse(next));
};

export const transitionMemory = (
  rawMemory: unknown,
  rawRequest: MemoryTransitionRequest,
): MemoryRecord => transitionMemoryInternal(rawMemory, rawRequest, false);

export interface BindEvidenceResult {
  readonly memory: MemoryRecord;
  readonly binding: EvidenceBinding;
}

export const bindEvidenceToMemory = (
  rawMemory: unknown,
  rawSource: Parameters<typeof buildEvidenceBinding>[0],
  rawCandidate: Parameters<typeof buildEvidenceBinding>[2],
  rawRequest: MemoryTransitionRequest,
): BindEvidenceResult => {
  const memory = MemoryRecordSchema.parse(rawMemory);
  const request = MemoryTransitionRequestSchema.parse(rawRequest);
  if (request.toStatus !== 'evidence_bound') {
    fail('evidence binding entrypoint only accepts evidence_bound transition');
  }
  const binding = buildEvidenceBinding(rawSource, memory, rawCandidate);
  const nextMemory = transitionMemoryInternal(memory, request, true);
  return cloneAndFreezeJson({ memory: nextMemory, binding });
};

export const allowedMemoryTransitions = (
  status: MemoryStatus,
): readonly MemoryStatus[] => ALLOWED_TRANSITIONS[status];
