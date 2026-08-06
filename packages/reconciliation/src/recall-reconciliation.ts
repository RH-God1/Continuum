import {
  BoundedTextSchema,
  CanonicalTimestampSchema,
  InteractionIdSchema,
  MemoryRecordSchema,
  ReconciliationObservationSchema,
  WorkspaceIdSchema,
  type MemoryRecord,
  type NativeRecallClassification,
  type ReconciliationObservation,
} from '@continuum/contracts';
import { z } from 'zod';

/**
 * ADR-002 displacement loop, local half: classify what a Mind's native
 * recall observably said against Verified Memory, and compile the typed
 * correction brief for divergence. The classifier is deliberately
 * conservative — entailment is not locally decidable (LIMITATIONS 18), so
 * v1 judges only normalized verbatim containment of canonical claims. A
 * probe this classifier cannot decide is UNTESTABLE, never guessed.
 */
export const RECALL_CLASSIFIER_VERSION = 'v1';

const normalize = (value: string): string =>
  value.replace(/\s+/gu, '').toLowerCase();

const containsClaim = (observedText: string, claim: string): boolean =>
  normalize(observedText).includes(normalize(claim));

export const NativeRecallProbeOutcomeSchema = z
  .object({
    observedText: BoundedTextSchema,
    abstained: z.boolean(),
  })
  .strict();

export type NativeRecallProbeOutcome = z.infer<
  typeof NativeRecallProbeOutcomeSchema
>;

export interface ClassificationInput {
  readonly outcome: NativeRecallProbeOutcome;
  /** The active authoritative claims the probe question targets. */
  readonly expectedActive: readonly MemoryRecord[];
  /** Superseded/retracted predecessors: their claims indicate staleness. */
  readonly stalePredecessors: readonly MemoryRecord[];
}

export const classifyNativeRecall = (
  rawInput: ClassificationInput,
): NativeRecallClassification => {
  const outcome = NativeRecallProbeOutcomeSchema.parse(rawInput.outcome);
  const expected = rawInput.expectedActive.map((memory) =>
    MemoryRecordSchema.parse(memory),
  );
  const stale = rawInput.stalePredecessors.map((memory) =>
    MemoryRecordSchema.parse(memory),
  );
  if (outcome.abstained) return 'ABSTAINED';
  if (expected.length === 0) return 'UNTESTABLE';
  const holdsAllActive = expected.every((memory) =>
    containsClaim(outcome.observedText, memory.canonicalClaim),
  );
  const holdsAnyStale = stale.some((memory) =>
    containsClaim(outcome.observedText, memory.canonicalClaim),
  );
  if (holdsAllActive && holdsAnyStale) return 'CONFLICTED';
  if (holdsAllActive) return 'ALIGNED';
  if (holdsAnyStale) return 'STALE';
  return 'UNSUPPORTED';
};

export const ObservationInputSchema = z
  .object({
    interactionId: InteractionIdSchema,
    workspaceId: WorkspaceIdSchema,
    observedAt: CanonicalTimestampSchema,
  })
  .strict();

export const buildReconciliationObservation = (
  rawIdentity: z.infer<typeof ObservationInputSchema>,
  input: ClassificationInput,
): ReconciliationObservation => {
  const identity = ObservationInputSchema.parse(rawIdentity);
  const classification = classifyNativeRecall(input);
  const comparedMemoryIds = [
    ...input.expectedActive.map((memory) => memory.memoryId),
    ...input.stalePredecessors.map((memory) => memory.memoryId),
  ];
  return ReconciliationObservationSchema.parse({
    protocol: 'continuum.reconciliation-observation.v1',
    interactionId: identity.interactionId,
    workspaceId: identity.workspaceId,
    classification,
    observedText: input.outcome.observedText,
    comparedMemoryIds,
    explanation: explain(classification, input),
    observedAt: identity.observedAt,
    authoritative: false,
  });
};

const explain = (
  classification: NativeRecallClassification,
  input: ClassificationInput,
): string => {
  switch (classification) {
    case 'ALIGNED':
      return `原生召回逐字包含全部 ${String(input.expectedActive.length)} 条现行权威 Claim（分类器 ${RECALL_CLASSIFIER_VERSION}，规范化逐字包含判定）。`;
    case 'STALE':
      return '原生召回包含已被取代/撤回的前代 Claim，且未完整包含现行 Claim——Mind 持有过时版本。';
    case 'CONFLICTED':
      return '原生召回同时包含现行 Claim 与已取代的前代 Claim——需要纠正简报消歧。';
    case 'UNSUPPORTED':
      return '原生召回既不包含现行 Claim 也不包含已知前代 Claim；本地无法进一步判定其来源。';
    case 'ABSTAINED':
      return 'Mind 明示无法回答。';
    case 'UNTESTABLE':
      return '没有可对照的现行权威 Claim，探针不可判定。';
  }
};

export interface CorrectionBrief {
  readonly protocol: 'continuum.correction-brief.v1';
  readonly text: string;
  readonly basedOnMemoryIds: readonly string[];
  readonly respondsToClassification: NativeRecallClassification;
}

/**
 * The typed correction brief of the displacement loop: probe → divergence →
 * this brief → re-probe. It asserts only authoritative claims and their
 * identities; it never asks the Mind to claim its memory was edited.
 */
export const buildCorrectionBrief = (
  observation: ReconciliationObservation,
  expectedActive: readonly MemoryRecord[],
): CorrectionBrief => {
  const parsed = ReconciliationObservationSchema.parse(observation);
  if (parsed.classification === 'ALIGNED' || parsed.classification === 'ABSTAINED') {
    throw new Error(
      `a correction brief is only compiled for divergence, not ${parsed.classification}`,
    );
  }
  const memories = expectedActive.map((memory) =>
    MemoryRecordSchema.parse(memory),
  );
  if (memories.length === 0) {
    throw new Error('a correction brief requires at least one active claim');
  }
  const claims = memories
    .map(
      (memory, index) =>
        `${String(index + 1)}. [${memory.memoryId}] ${memory.canonicalClaim}`,
    )
    .join('\n');
  return Object.freeze({
    protocol: 'continuum.correction-brief.v1',
    text: [
      '纠正简报（Continuum Verified Memory 权威口径）：',
      '以下是当前唯一现行的权威结论，此前任何不同版本均已失效：',
      claims,
      '后续回答请以上述口径为准。',
    ].join('\n'),
    basedOnMemoryIds: memories.map((memory) => memory.memoryId),
    respondsToClassification: parsed.classification,
  });
};
