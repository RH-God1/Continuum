import {
  CanonicalTimestampSchema,
  MemoryScopePathSchema,
  MemoryTypeSchema,
  RequestIdSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  type MemoryCandidate,
  type SourceEvent,
} from '@continuum/contracts';
import { sha256Utf8 } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { z } from 'zod';

import { deterministicId } from './ids.js';
import {
  buildManualCandidatePlan,
  type ManualCandidateNamespaces,
  type ManualCandidatePlan,
} from './manual-candidate.js';

export const CaptureNoteInputSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    /** What the owner is asserting, in their own words. */
    claim: z.string().trim().min(1).max(2_000),
    /** What the claim is about; also the conflict key's subject. */
    subject: z.string().trim().min(1).max(250),
    type: MemoryTypeSchema,
    scopePath: MemoryScopePathSchema,
    /** Why it matters — kept as the candidate rationale, never inferred. */
    note: z.string().trim().max(1_000).nullable(),
    capturedBy: UserIdSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export type CaptureNoteInput = z.input<typeof CaptureNoteInputSchema>;

export interface CaptureNotePlanOptions {
  readonly store: ContinuumSQLiteStore;
  readonly controllerServiceId: string;
}

/** Frozen v1 identity namespaces — see `manual-candidate-identity.test.ts`. */
const NOTE_NAMESPACES: ManualCandidateNamespaces = {
  memory: 'continuum.note.memory.v1',
  sourceEvent: 'continuum.note.source-event.v1',
  sourceOperation: 'continuum.note.source-operation.v1',
  memoryProposedEvent: 'continuum.note.memory-proposed-event.v1',
  memoryProposedOperation: 'continuum.note.memory-proposed-operation.v1',
  evidenceBoundEvent: 'continuum.note.evidence-bound-event.v1',
  evidenceBoundOperation: 'continuum.note.evidence-bound-operation.v1',
  pendingReviewEvent: 'continuum.note.pending-review-event.v1',
  pendingReviewOperation: 'continuum.note.pending-review-operation.v1',
};

/**
 * The owner writing something down.
 *
 * Every other desk surface — review, conflicts, attention, receipts — is
 * downstream of a candidate, and until this existed the only local way to
 * produce one was to adopt a simulation concept. This is the direct path: the
 * owner's text becomes a manual SourceEvent and a single candidate that waits
 * in `pending_review` for the same approval as everything else. Writing it
 * down is not the same as believing it, so a note does not become authority
 * on its own.
 *
 * Zero Cognition, zero third party, no Minds audit rows. The claim is quoted
 * verbatim from the raw text so the evidence binding cites the owner's own
 * words rather than a paraphrase.
 */
export const buildNoteCapturePlan = (
  options: CaptureNotePlanOptions,
  rawInput: CaptureNoteInput,
): ManualCandidatePlan => {
  const input = CaptureNoteInputSchema.parse(rawInput);
  const rawText = [
    input.subject,
    '',
    input.claim,
    ...(input.note === null || input.note === '' ? [] : ['', `(备注: ${input.note})`]),
  ].join('\n');
  // Every field that can make two notes different must be in the identity.
  // Leaving scopePath and type out made a note filed under /desk replay the
  // one filed under / — two distinct records collapsed into one.
  const sourceEventId = deterministicId('src', 'continuum.note.source.v1', [
    input.workspaceId,
    input.scopePath,
    input.type,
    input.subject,
    input.claim,
    input.note ?? '',
  ]);
  const source: SourceEvent = {
    protocol: 'continuum.source-event.v1',
    sourceEventId,
    workspaceId: input.workspaceId,
    sourceType: 'manual',
    authorId: input.capturedBy,
    rawText,
    rawTextSha256: `sha256:${sha256Utf8(rawText)}`,
    occurredAt: input.at,
    createdAt: input.at,
  };

  const startOffset = rawText.indexOf(input.claim);
  const candidate: MemoryCandidate = {
    type: input.type,
    subject: input.subject,
    canonicalClaim: input.claim,
    // Two notes about the same subject in the same scope are the same
    // question asked twice; letting them collide is what surfaces the
    // contradiction for review instead of silently keeping both.
    conflictKey: `note.${sha256Utf8(`${input.scopePath}\u0000${input.subject}`).slice(0, 16)}`,
    scopePath: input.scopePath,
    epistemicMode: 'observed',
    quote: input.claim,
    startOffset,
    endOffset: startOffset + input.claim.length,
    offsetUnit: 'utf16_code_unit',
    rationale: input.note ?? '由所有者在连续性工作台直接记录。',
  };

  return buildManualCandidatePlan(
    {
      store: options.store,
      controllerServiceId: options.controllerServiceId,
      label: 'note',
      namespaces: NOTE_NAMESPACES,
    },
    {
      workspaceId: input.workspaceId,
      at: input.at,
      source,
      candidate,
      memoryIdentityParts: [input.workspaceId, sourceEventId],
      eventIdentityParts: [input.workspaceId, sourceEventId],
    },
  );
};
