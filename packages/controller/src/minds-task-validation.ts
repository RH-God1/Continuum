import {
  GroundedAnswerSchema,
  GroundedMemoryContextSchema,
  MemoryProposalSchema,
  PersonalTrustLensExplanationSchema,
  SourceEventSchema,
  SourceTypeSchema,
  type ConfirmedMindsTaskPreparation,
} from '@continuum/contracts';
import {
  assessGroundedAnswerHonesty,
  verifyCaptureProposal,
  verifySimulationConcepts,
} from '@continuum/memory-domain';
import {
  ConflictExplanationSchema,
  FollowUpDraftOutputSchema,
  NativeRecallProbeResultSchema,
  OperatorMessageReplySchema,
  SimulationProposalListSchema,
} from '@continuum/minds-adapter';
import { sha256Utf8 } from '@continuum/memory-kernel';
import { z } from 'zod';

import { mindsTaskResultSchemaFor } from './minds-task-preparation.js';

/**
 * The single home of deep per-variant Minds result validation.
 *
 * The legacy synchronous adapter carried these checks inline next to its
 * send loop; that engine is closed, and every durable settlement now runs
 * exactly this module: once in the recovery layer before any terminal
 * commit, and once more inside the Store finalizer transaction. A reply
 * that fails here is a deterministic protocol violation — the task settles
 * `settled_failed`, never `completion_unknown` and never a partial success.
 */

export type MindsTaskDomainValidation =
  | { readonly disposition: 'valid' }
  | { readonly disposition: 'invalid'; readonly code: string };

const invalid = (code: string): MindsTaskDomainValidation => ({
  disposition: 'invalid',
  code,
});

const VALID: MindsTaskDomainValidation = { disposition: 'valid' };

const CaptureTaskInputSchema = z
  .object({
    rawText: z.string().min(1),
    sourceType: SourceTypeSchema,
    scopePath: z.string().min(1),
    sourceEventId: z.string().min(1),
  })
  .strict();

const WrappedPrivateInputSchema = z
  .object({
    taskInput: z.record(z.string(), z.unknown()),
    selectedMemories: z.array(z.record(z.string(), z.unknown())),
  })
  .strict();

const TrustLensPersonalContextEntrySchema = z.discriminatedUnion('kind', [
  z
    .object({
      contextId: z.literal('ctx.operator.question'),
      kind: z.literal('question'),
      text: z.string().min(1),
    })
    .strict(),
  z
    .object({
      contextId: z.literal('ctx.operator.statement'),
      kind: z.literal('temporary_context'),
      text: z.string().min(1),
    })
    .strict(),
  z
    .object({
      contextId: z.string().regex(/^ctx\.memory\..+$/u),
      kind: z.literal('personal_memory'),
      memoryId: z.string().min(1),
      version: z.number().int().positive(),
      type: z.string().min(1),
      subject: z.string().min(1),
      canonicalClaim: z.string().min(1),
      scopePath: z.string().min(1),
    })
    .strict(),
]);

const TrustLensPrivateInputSchema = z
  .object({
    candidateKind: z.enum(['app', 'skill']),
    candidateId: z.string().min(1),
    candidateFingerprint: z.string().min(1),
    publicEvidence: z.record(z.string(), z.unknown()),
    /** Absent on pre-restoration preparations, which carried no personal layer. */
    personalContext: z.array(TrustLensPersonalContextEntrySchema).optional(),
  })
  .strict();

const ConflictPrivateInputSchema = z
  .object({
    conflictId: z.string().min(1),
    existingMemory: z.object({ memoryId: z.string().min(1) }).loose(),
    proposedMemory: z.object({ memoryId: z.string().min(1) }).loose(),
  })
  .strict();

const evidenceEntryIds = (rawEvidence: unknown): ReadonlySet<string> => {
  const parsed = z
    .object({
      evidence: z
        .object({
          observed: z.array(z.object({ id: z.string() }).loose()),
          inferred: z.array(z.object({ id: z.string() }).loose()),
          unknown: z.array(z.object({ id: z.string() }).loose()),
        })
        .loose(),
    })
    .loose()
    .parse(rawEvidence);
  return new Set(
    [
      ...parsed.evidence.observed,
      ...parsed.evidence.inferred,
      ...parsed.evidence.unknown,
    ].map((entry) => entry.id),
  );
};

class MindsTaskPreparationCorruptError extends Error {
  constructor(detail: string) {
    super(`Minds task Preparation private input is corrupt: ${detail}`);
    this.name = 'MindsTaskPreparationCorruptError';
  }
}

/**
 * Deep-validate a schema-parsed task result against the exact confirmed
 * Preparation. Never throws for a bad reply — a deterministic violation is a
 * classification (`invalid`), because the money is spent either way and only
 * a terminal settled_failed keeps the record honest. It DOES throw when the
 * Preparation's own private input fails its variant contract: that is a
 * corrupt authority record, not a bad reply, and settling the task failed on
 * it would blame the Provider for local corruption. Callers must map the
 * throw to an authority-integrity outcome, never to a settlement.
 */
export const validateMindsTaskDomainResult = (
  preparation: ConfirmedMindsTaskPreparation,
  rawResult: unknown,
): MindsTaskDomainValidation => {
  const request = preparation.canonicalProviderRequest;
  const allowed = new Set(request.allowedMemoryIds);
  const parsedResult = mindsTaskResultSchemaFor(
    preparation.taskVariant,
  ).safeParse(rawResult);
  if (!parsedResult.success) return invalid('RESULT_SCHEMA_INVALID');
  const result = parsedResult.data;

  switch (preparation.taskVariant) {
    case 'capture.memory_extraction': {
      const wrapped = WrappedPrivateInputSchema.safeParse(request.privateInput);
      if (!wrapped.success) throw new MindsTaskPreparationCorruptError('capture task input does not match its contract');
      const taskInput = CaptureTaskInputSchema.safeParse(
        wrapped.data.taskInput,
      );
      if (!taskInput.success) throw new MindsTaskPreparationCorruptError('capture task input does not match its contract');
      const source = SourceEventSchema.safeParse({
        protocol: 'continuum.source-event.v1',
        sourceEventId: taskInput.data.sourceEventId,
        workspaceId: preparation.workspaceId,
        sourceType: taskInput.data.sourceType,
        authorId: preparation.confirmedBy,
        rawText: taskInput.data.rawText,
        rawTextSha256: `sha256:${sha256Utf8(taskInput.data.rawText)}`,
        occurredAt: preparation.confirmedAt,
        createdAt: preparation.confirmedAt,
      });
      if (!source.success) throw new MindsTaskPreparationCorruptError('capture task input does not match its contract');
      try {
        verifyCaptureProposal(
          source.data,
          MemoryProposalSchema.parse(result),
        );
      } catch {
        return invalid('CAPTURE_BINDING_INVALID');
      }
      return VALID;
    }
    case 'conversation.grounded_recall': {
      const context = GroundedMemoryContextSchema.safeParse(
        request.privateInput,
      );
      if (!context.success) throw new MindsTaskPreparationCorruptError('grounded context does not match its contract');
      const answer = GroundedAnswerSchema.parse(result);
      try {
        assessGroundedAnswerHonesty(answer, context.data.contextNonce);
      } catch {
        return invalid('GROUNDED_HONESTY_INVALID');
      }
      const contextAllowed = new Set(
        context.data.activeMemories.map((memory) => memory.memoryId),
      );
      const prohibited = new Set(context.data.prohibitedMemoryIds);
      if (
        answer.usedMemoryIds.some(
          (memoryId) =>
            !contextAllowed.has(memoryId) ||
            !allowed.has(memoryId) ||
            prohibited.has(memoryId),
        )
      ) {
        return invalid('GROUNDED_CITATION_INVALID');
      }
      return VALID;
    }
    case 'creation.continue_work': {
      const list = SimulationProposalListSchema.parse(result);
      try {
        verifySimulationConcepts(list.concepts, allowed);
      } catch {
        return invalid('CREATION_CITATION_INVALID');
      }
      return VALID;
    }
    case 'explanation.personal_trust_lens': {
      const input = TrustLensPrivateInputSchema.safeParse(
        request.privateInput,
      );
      if (!input.success) throw new MindsTaskPreparationCorruptError('trust lens disclosure does not match its contract');
      // The personal disclosure entries are our own preparation output:
      // duplicate contextIds, a memory contextId that does not encode its
      // memoryId, or a memory outside the confirmed allowlist are local
      // authority corruption, never a Provider fault.
      const personalContext = input.data.personalContext ?? [];
      const contextIds = personalContext.map((entry) => entry.contextId);
      const allowedContextIds = new Set(contextIds);
      if (
        allowedContextIds.size !== contextIds.length ||
        personalContext.some(
          (entry) =>
            entry.kind === 'personal_memory' &&
            (entry.contextId !== `ctx.memory.${entry.memoryId}` ||
              !allowed.has(entry.memoryId)),
        )
      ) {
        throw new MindsTaskPreparationCorruptError('trust lens disclosure does not match its contract');
      }
      const explanation = PersonalTrustLensExplanationSchema.parse(result);
      if (
        explanation.candidateId !== input.data.candidateId ||
        explanation.candidateFingerprint !== input.data.candidateFingerprint
      ) {
        return invalid('TRUST_LENS_CANDIDATE_INVALID');
      }
      let evidenceIds: ReadonlySet<string>;
      try {
        evidenceIds = evidenceEntryIds(input.data.publicEvidence);
      } catch {
        throw new MindsTaskPreparationCorruptError('trust lens disclosure does not match its contract');
      }
      const points = [
        ...explanation.benefits,
        ...explanation.concerns,
        ...explanation.conditions,
        ...explanation.unknowns,
      ];
      if (
        points.some(
          (point) =>
            point.evidenceIds.some((id) => !evidenceIds.has(id)) ||
            // A cited contextId must name one of the confirmed personal
            // disclosure entries; anything else invents provenance. Legacy
            // zero-personal preparations therefore still refuse every
            // contextId, exactly as before the restoration.
            point.contextIds.some((id) => !allowedContextIds.has(id)),
        )
      ) {
        return invalid('TRUST_LENS_CITATION_INVALID');
      }
      return VALID;
    }
    case 'explanation.memory_conflict': {
      const input = ConflictPrivateInputSchema.safeParse(request.privateInput);
      if (!input.success) throw new MindsTaskPreparationCorruptError('conflict disclosure does not match its contract');
      const explanation = ConflictExplanationSchema.parse(result);
      const required = [
        input.data.existingMemory.memoryId,
        input.data.proposedMemory.memoryId,
      ].sort();
      const cited = [...new Set(explanation.usedMemoryIds)].sort();
      if (
        required.length !== cited.length ||
        required.some((memoryId, index) => memoryId !== cited[index])
      ) {
        return invalid('CONFLICT_CITATION_INVALID');
      }
      return VALID;
    }
    case 'followup.operator_message': {
      const wrapped = WrappedPrivateInputSchema.safeParse(request.privateInput);
      if (!wrapped.success) throw new MindsTaskPreparationCorruptError('operator message input does not match its contract');
      const messageText = z
        .object({ messageText: z.string().min(1) })
        .strict()
        .safeParse(wrapped.data.taskInput);
      if (!messageText.success) throw new MindsTaskPreparationCorruptError('operator message input does not match its contract');
      const reply = OperatorMessageReplySchema.parse(result);
      if (
        reply.text.trim().length === 0 ||
        reply.text.trim() === messageText.data.messageText.trim()
      ) {
        return invalid('OPERATOR_ECHO_INVALID');
      }
      return VALID;
    }
    case 'followup.commitment_draft': {
      const draft = FollowUpDraftOutputSchema.parse(result);
      if (
        draft.basedOnMemoryIds.some((memoryId) => !allowed.has(memoryId))
      ) {
        return invalid('FOLLOWUP_CITATION_INVALID');
      }
      return VALID;
    }
    case 'probe.native_recall': {
      NativeRecallProbeResultSchema.parse(result);
      return VALID;
    }
  }
};
