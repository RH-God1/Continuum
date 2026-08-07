import {
  CanonicalTimestampSchema,
  GROUNDED_SELECTION_POLICY,
  GroundedAnswerSchema,
  GroundedContextReceiptSchema,
  GroundedMemoryContextSchema,
  GroundedMemoryReferenceSchema,
  MemoryScopePathSchema,
  RequestIdSchema,
  WorkspaceIdSchema,
  type GroundedAnswer,
  type GroundedAnswerOrigin,
  type GroundedContextReceipt,
  type GroundedMemoryContext,
  type GroundedMemoryReference,
  type MemoryConflict,
  type MemoryRecord,
  type RecallExclusionEntry,
} from '@continuum/contracts';
import {
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import {
  assessGroundedAnswerHonesty,
  assessRecallEligibility,
  buildLocalAbstentionAnswer,
  describeConflictForContext,
  groundedContextNonce,
  scopesOverlap,
  selectGroundedReferences,
  verifyEvidenceBinding,
} from '@continuum/memory-domain';
import {
  MindsAuditRecordSchema,
  MindsInvocationReceiptSchema,
  type MindsAuditRecord,
} from '@continuum/minds-adapter';
import {
  ContinuumSQLiteStore,
  type GroundedCommitResult,
  type GroundedSnapshot,
  type StoredGroundedReceipt,
} from '@continuum/storage-sqlite';
import { z } from 'zod';

import { deterministicId } from './ids.js';

const fail = (message: string): never => {
  throw new Error(message);
};

const utf8Digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;

export const GroundedRecallInputSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    question: z.string().min(1).max(8_000),
    scopePath: MemoryScopePathSchema.optional(),
    askedAt: CanonicalTimestampSchema,
  })
  .strict();

export type GroundedRecallInput = z.infer<typeof GroundedRecallInputSchema>;

export interface GroundedAnswerProviderResult {
  readonly value: unknown;
  readonly receipt: unknown;
  readonly completedAudit: unknown;
}

export interface GroundedAnswerProvider {
  answer(
    context: GroundedMemoryContext,
  ): Promise<GroundedAnswerProviderResult>;
}

export interface GroundedRecallResult {
  readonly disposition: 'answered' | 'replayed';
  readonly answerOrigin: GroundedAnswerOrigin;
  readonly answer: GroundedAnswer;
  readonly receipt: GroundedContextReceipt;
  /**
   * Replay-path annotation computed at read time: memories the persisted
   * answer was grounded in that are no longer active at that exact version.
   * Always empty for freshly answered requests.
   */
  readonly staleMemoryIds: readonly string[];
}

/**
 * Cross-validates a provider result the way parseCaptureExtraction does for
 * capture: full receipt/audit field equality plus the honesty gate, so a
 * mis-wired provider cannot seal an incoherent pair into the receipts table.
 */
export const parseGroundedAnswerResult = (
  raw: GroundedAnswerProviderResult,
  expected: { readonly workspaceId: string; readonly contextNonce: string },
): {
  readonly answer: GroundedAnswer;
  readonly receipt: z.infer<typeof MindsInvocationReceiptSchema>;
  readonly completedAudit: MindsAuditRecord;
  readonly assessment: 'grounded' | 'abstention';
} => {
  const answer = GroundedAnswerSchema.parse(raw.value);
  const receipt = MindsInvocationReceiptSchema.parse(raw.receipt);
  const completedAudit = MindsAuditRecordSchema.parse(raw.completedAudit);
  if (receipt.task !== 'conversation') {
    fail('grounded answer receipt does not come from the conversation task');
  }
  if (
    completedAudit.phase !== 'COMPLETED' ||
    completedAudit.task !== 'conversation' ||
    completedAudit.interactionId !== receipt.interactionId ||
    completedAudit.alias !== receipt.alias ||
    completedAudit.requestSha256 !== receipt.requestSha256 ||
    completedAudit.replySha256 !== receipt.replySha256 ||
    completedAudit.replyFingerprint !== receipt.replyFingerprint ||
    completedAudit.deliveryPath !== receipt.deliveryPath ||
    completedAudit.occurredAt !== receipt.completedAt
  ) {
    fail('grounded completion audit does not match its invocation receipt');
  }
  if (completedAudit.workspaceId !== expected.workspaceId) {
    fail('grounded completion audit crosses the workspace boundary');
  }
  const assessment = assessGroundedAnswerHonesty(
    answer,
    expected.contextNonce,
  );
  return Object.freeze({ answer, receipt, completedAudit, assessment });
};

interface ContextAssembly {
  readonly context: GroundedMemoryContext;
  readonly eligibleMemoryCount: number;
  readonly exclusionSummary: readonly RecallExclusionEntry[];
}

export interface GroundedRecallControllerOptions {
  readonly store: ContinuumSQLiteStore;
  readonly provider: GroundedAnswerProvider;
  readonly maxContextMemories?: number;
  readonly contextByteBudget?: number;
}

export class GroundedRecallController {
  readonly #store: ContinuumSQLiteStore;
  readonly #provider: GroundedAnswerProvider;
  readonly #maxContextMemories: number;
  readonly #contextByteBudget: number;

  constructor(options: GroundedRecallControllerOptions) {
    this.#store = options.store;
    this.#provider = options.provider;
    this.#maxContextMemories = options.maxContextMemories ?? 32;
    this.#contextByteBudget = options.contextByteBudget ?? 200_000;
  }

  async answerGrounded(
    rawInput: GroundedRecallInput,
  ): Promise<GroundedRecallResult> {
    const input = GroundedRecallInputSchema.parse(rawInput);
    const scopePath = input.scopePath ?? '/';

    const status = this.#store.status();
    if (
      status.mode !== 'READ_WRITE' ||
      status.authorityIntegrity !== 'verified'
    ) {
      fail(
        `grounded recall refused: authority integrity is not verified (${
          status.issues.join('; ') || status.mode
        })`,
      );
    }

    const existing = this.#store.getGroundedReceiptByRequestId(input.requestId);
    if (existing !== null) {
      return this.#replayed(existing, input, scopePath);
    }

    const contextNonce = groundedContextNonce(input.requestId);
    const snapshot = this.#store.readGroundedSnapshot(input.workspaceId);
    const assembly = this.#assembleContext(
      input,
      scopePath,
      contextNonce,
      snapshot,
    );
    if (
      assembly.context.activeMemories.length === 0 &&
      assembly.eligibleMemoryCount > 0
    ) {
      fail(
        `grounded context byte budget (${String(this.#contextByteBudget)} bytes) is too small for any of the ${String(assembly.eligibleMemoryCount)} eligible memories; raise contextByteBudget instead of answering without context`,
      );
    }

    if (assembly.context.activeMemories.length === 0) {
      const answer = buildLocalAbstentionAnswer(input.requestId);
      const receipt = this.#buildReceipt({
        input,
        scopePath,
        contextNonce,
        assembly,
        snapshot,
        answer,
        answerOrigin: 'local_abstention',
        interactionId: null,
        replyFingerprint: null,
        aliasHistoryFingerprintBefore: null,
        createdAt: input.askedAt,
      });
      return this.#fromCommit(
        this.#store.saveLocalAbstentionReceipt({ receipt, answer }),
        input,
        scopePath,
      );
    }

    const provided = parseGroundedAnswerResult(
      await this.#provider.answer(assembly.context),
      { workspaceId: input.workspaceId, contextNonce },
    );
    const allowedIds = new Set(
      assembly.context.activeMemories.map((entry) => entry.memoryId),
    );
    if (
      provided.answer.usedMemoryIds.some((memoryId) => !allowedIds.has(memoryId))
    ) {
      this.#recordProviderRejection(provided.completedAudit);
      fail('grounded answer cites a memory outside the supplied context');
    }

    const receipt = this.#buildReceipt({
      input,
      scopePath,
      contextNonce,
      assembly,
      snapshot,
      answer: provided.answer,
      answerOrigin:
        provided.assessment === 'grounded' ? 'mind' : 'mind_abstention',
      interactionId: provided.completedAudit.interactionId,
      replyFingerprint: provided.receipt.replyFingerprint,
      aliasHistoryFingerprintBefore:
        provided.receipt.historyFingerprintBefore,
      createdAt: provided.receipt.completedAt,
    });
    const commit = this.#store.commitGroundedCompletion({
      audit: {
        interactionId: provided.completedAudit.interactionId,
        phase: 'COMPLETED',
        task: 'conversation',
        workspaceId: provided.completedAudit.workspaceId,
        replyFingerprint: provided.completedAudit.replyFingerprint,
        createdAt: provided.completedAudit.occurredAt,
        record: provided.completedAudit as unknown as JsonValue,
      },
      artifact: { receipt, answer: provided.answer },
    });
    return this.#fromCommit(commit, input, scopePath);
  }

  #recordProviderRejection(completedAudit: MindsAuditRecord): void {
    const failedRecord = MindsAuditRecordSchema.parse({
      ...completedAudit,
      phase: 'FAILED',
      replyFingerprint: null,
      deliveryPath: null,
      errorCode: 'CONTROLLER_REJECTED',
    });
    this.#store.appendMindsAuditRecord({
      interactionId: failedRecord.interactionId,
      phase: 'FAILED',
      task: failedRecord.task,
      workspaceId: failedRecord.workspaceId,
      replyFingerprint: null,
      createdAt: failedRecord.occurredAt,
      record: failedRecord,
    });
  }

  #replayed(
    stored: StoredGroundedReceipt,
    input: GroundedRecallInput,
    scopePath: string,
  ): GroundedRecallResult {
    const receipt = stored.receipt;
    if (receipt.workspaceId !== input.workspaceId) {
      fail('grounded request identity drift: workspace differs from the prior use of this request ID');
    }
    if (receipt.questionSha256 !== utf8Digest(input.question)) {
      fail('grounded request identity drift: question differs from the prior use of this request ID');
    }
    if (receipt.scopePath !== scopePath) {
      fail('grounded request identity drift: scope differs from the prior use of this request ID');
    }
    return cloneAndFreezeJson({
      disposition: 'replayed' as const,
      answerOrigin: receipt.answerOrigin,
      answer: stored.answer,
      receipt,
      staleMemoryIds: this.#staleMemoryIds(receipt),
    }) as GroundedRecallResult;
  }

  #staleMemoryIds(receipt: GroundedContextReceipt): readonly string[] {
    return receipt.activeMemoryVersions
      .filter((entry) => {
        const current = this.#store.getMemory(entry.memoryId);
        return (
          current === null ||
          current.status !== 'active' ||
          current.version !== entry.version
        );
      })
      .map((entry) => entry.memoryId);
  }

  #fromCommit(
    commit: GroundedCommitResult,
    input: GroundedRecallInput,
    scopePath: string,
  ): GroundedRecallResult {
    if (commit.disposition === 'committed') {
      return cloneAndFreezeJson({
        disposition: 'answered' as const,
        answerOrigin: commit.stored.receipt.answerOrigin,
        answer: commit.stored.answer,
        receipt: commit.stored.receipt,
        staleMemoryIds: [],
      }) as GroundedRecallResult;
    }
    return this.#replayed(commit.stored, input, scopePath);
  }

  #assembleContext(
    input: GroundedRecallInput,
    scopePath: string,
    contextNonce: string,
    snapshot: GroundedSnapshot,
  ): ContextAssembly {
    const evidenceComplete = new Set<string>();
    const evidenceOverflow = new Set<string>();
    const referencesById = new Map<string, GroundedMemoryReference>();

    for (const memory of snapshot.memories) {
      if (memory.status !== 'active') continue;
      const bindings = snapshot.evidenceByMemoryId[memory.memoryId] ?? [];
      if (bindings.length === 0) continue;
      let allVerified = true;
      const sourceIds = new Set<string>();
      for (const binding of bindings) {
        const source = snapshot.sourcesById[binding.sourceEventId];
        if (source === undefined) {
          allVerified = false;
          break;
        }
        try {
          verifyEvidenceBinding(source, memory, binding);
        } catch {
          allVerified = false;
          break;
        }
        sourceIds.add(binding.sourceEventId);
      }
      if (!allVerified) continue;
      evidenceComplete.add(memory.memoryId);
      if (sourceIds.size > 32) {
        evidenceOverflow.add(memory.memoryId);
        continue;
      }
      referencesById.set(
        memory.memoryId,
        GroundedMemoryReferenceSchema.parse({
          memoryId: memory.memoryId,
          version: memory.version,
          type: memory.type,
          canonicalClaim: memory.canonicalClaim,
          scopePath: memory.scopePath,
          memoryDigest: sha256CanonicalJson(
            cloneAndFreezeJson(memory) as JsonValue,
          ),
          sourceEventIds: [...sourceIds].sort(),
        }),
      );
    }

    const eligibilityOptions = {
      now: input.askedAt,
      workspaceId: input.workspaceId,
      scopePath,
      integrityVerified: snapshot.integrityVerified,
      evidenceCompleteMemoryIds: evidenceComplete,
      evidenceOverflowMemoryIds: evidenceOverflow,
    };
    const exclusionCounts = new Map<string, number>();
    const eligible: MemoryRecord[] = [];
    for (const memory of snapshot.memories) {
      const verdict = assessRecallEligibility(memory, eligibilityOptions);
      if (verdict.eligible) {
        eligible.push(memory);
        continue;
      }
      for (const reason of verdict.reasons) {
        exclusionCounts.set(reason, (exclusionCounts.get(reason) ?? 0) + 1);
      }
    }
    const references = eligible
      .map((memory) => referencesById.get(memory.memoryId))
      .filter((entry): entry is GroundedMemoryReference => entry !== undefined);

    const eligibleIds = new Set(eligible.map((memory) => memory.memoryId));
    const prohibitedMemoryIds = snapshot.memories
      .filter((memory) => !eligibleIds.has(memory.memoryId))
      .map((memory) => memory.memoryId)
      .sort()
      .slice(0, 64);

    const scopedMemories = new Map(
      snapshot.memories.map((memory) => [memory.memoryId, memory]),
    );
    const conflictInScope = (conflict: MemoryConflict): boolean => {
      const sides = [
        scopedMemories.get(conflict.existingMemoryId),
        scopedMemories.get(conflict.proposedMemoryId),
      ];
      return sides.some(
        (memory) =>
          memory !== undefined && scopesOverlap(memory.scopePath, scopePath),
      );
    };
    const unresolvedConflicts = snapshot.unresolvedConflicts
      .filter(conflictInScope)
      .slice(0, 128)
      .map((conflict) => ({
        conflictId: conflict.conflictId,
        existingMemoryId: conflict.existingMemoryId,
        proposedMemoryId: conflict.proposedMemoryId,
        summary: describeConflictForContext(conflict),
      }));

    const contextFor = (
      included: readonly GroundedMemoryReference[],
    ): GroundedMemoryContext =>
      GroundedMemoryContextSchema.parse({
        protocol: 'continuum.grounded-context.v1',
        workspaceId: input.workspaceId,
        contextNonce,
        question: input.question,
        scopePath,
        activeMemories: included,
        unresolvedConflicts,
        prohibitedMemoryIds,
      });
    const selection = selectGroundedReferences(references, {
      maxCount: this.#maxContextMemories,
      byteBudget: this.#contextByteBudget,
      measureBytes: (included) =>
        new TextEncoder().encode(canonicalJson(contextFor(included)))
          .byteLength,
    });

    const exclusionSummary: RecallExclusionEntry[] = [...exclusionCounts.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((left, right) => (left.reason < right.reason ? -1 : 1)) as RecallExclusionEntry[];

    return Object.freeze({
      context: contextFor(selection.included),
      eligibleMemoryCount: references.length,
      exclusionSummary: Object.freeze(exclusionSummary),
    });
  }

  #buildReceipt(parts: {
    readonly input: GroundedRecallInput;
    readonly scopePath: string;
    readonly contextNonce: string;
    readonly assembly: ContextAssembly;
    readonly snapshot: GroundedSnapshot;
    readonly answer: GroundedAnswer;
    readonly answerOrigin: GroundedAnswerOrigin;
    readonly interactionId: string | null;
    readonly replyFingerprint: string | null;
    readonly aliasHistoryFingerprintBefore: string | null;
    readonly createdAt: string;
  }): GroundedContextReceipt {
    const { input, assembly } = parts;
    return GroundedContextReceiptSchema.parse({
      protocol: 'continuum.grounded-context-receipt.v1',
      receiptId: deterministicId('gcr', 'continuum.grounded.receipt.v1', [
        input.workspaceId,
        input.requestId,
      ]),
      requestId: input.requestId,
      workspaceId: input.workspaceId,
      scopePath: parts.scopePath,
      askedAt: input.askedAt,
      contextNonce: parts.contextNonce,
      questionSha256: utf8Digest(input.question),
      contextSha256: sha256CanonicalJson(
        cloneAndFreezeJson(assembly.context) as JsonValue,
      ),
      answerSha256: sha256CanonicalJson(
        cloneAndFreezeJson(parts.answer) as JsonValue,
      ),
      answerOrigin: parts.answerOrigin,
      interactionId: parts.interactionId,
      replyFingerprint: parts.replyFingerprint,
      aliasHistoryFingerprintBefore: parts.aliasHistoryFingerprintBefore,
      journalSequence: parts.snapshot.head.sequence,
      journalHeadDigest: parts.snapshot.head.digest,
      eligibleMemoryCount: assembly.eligibleMemoryCount,
      selectionPolicy: GROUNDED_SELECTION_POLICY,
      exclusionSummary: assembly.exclusionSummary,
      activeMemoryVersions: assembly.context.activeMemories.map((entry) => ({
        memoryId: entry.memoryId,
        version: entry.version,
        memoryDigest: entry.memoryDigest,
      })),
      prohibitedMemoryIds: assembly.context.prohibitedMemoryIds,
      unresolvedConflictIds: assembly.context.unresolvedConflicts.map(
        (entry) => entry.conflictId,
      ),
      createdAt: parts.createdAt,
    });
  }
}
