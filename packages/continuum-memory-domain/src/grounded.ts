import {
  ContextNonceSchema,
  GroundedAnswerSchema,
  MemoryConflictSchema,
  RequestIdSchema,
  type GroundedAnswer,
  type GroundedMemoryReference,
} from '@continuum/contracts';
import { sha256Utf8 } from '@continuum/diel-memory-kernel';

const fail = (message: string): never => {
  throw new Error(message);
};

/**
 * Deterministic, copyable per-request correlation literal. It is embedded in
 * the grounded context and must be echoed verbatim by the Mind; the echo is
 * what binds a reply to this exact request, because reply attribution over a
 * shared conversation thread is otherwise heuristic.
 */
export const groundedContextNonce = (requestId: string): string =>
  sha256Utf8(
    `continuum.grounded-nonce.v1:${RequestIdSchema.parse(requestId)}`,
  ).slice(0, 16);

export const GROUNDED_LOCAL_ABSTENTION_TEXT =
  'Continuum has no verified memory that answers this question within the requested scope.';

/**
 * The canonical no-call answer. It is fully recomputable from the requestId,
 * which lets the storage layer re-verify local abstention receipts at every
 * open instead of trusting the row.
 */
export const buildLocalAbstentionAnswer = (
  requestId: string,
): GroundedAnswer =>
  GroundedAnswerSchema.parse({
    protocol: 'continuum.grounded-answer.v1',
    contextNonce: groundedContextNonce(requestId),
    answer: GROUNDED_LOCAL_ABSTENTION_TEXT,
    usedMemoryIds: [],
    uncertainty: 'high',
    unsupportedClaims: [],
  });

export type GroundedAnswerAssessment = 'grounded' | 'abstention';

/**
 * The single honesty gate for grounded answers, shared by the adapter's
 * output validation and the controller's independent re-validation so the two
 * copies cannot drift. Violations throw; a structurally honest zero-citation
 * reply is classified as an abstention, never as a grounded answer.
 */
export const assessGroundedAnswerHonesty = (
  rawAnswer: unknown,
  expectedContextNonce: string,
): GroundedAnswerAssessment => {
  const answer = GroundedAnswerSchema.parse(rawAnswer);
  const expected = ContextNonceSchema.parse(expectedContextNonce);
  if (answer.contextNonce !== expected) {
    fail('grounded answer does not echo this request context nonce');
  }
  if (answer.usedMemoryIds.length === 0) {
    if (answer.uncertainty !== 'high') {
      fail('an answer citing no memories must declare high uncertainty');
    }
    return 'abstention';
  }
  if (answer.unsupportedClaims.length > 0 && answer.uncertainty === 'none') {
    fail('unsupported claims are incompatible with zero uncertainty');
  }
  return 'grounded';
};

/**
 * Conflict context summaries are built from non-content fields only. The
 * proposed side of an unresolved conflict is not recall-eligible, so none of
 * its claim or quote text may enter the egress payload through the summary.
 */
export const describeConflictForContext = (rawConflict: unknown): string => {
  const conflict = MemoryConflictSchema.parse(rawConflict);
  return `Approved and proposed claims compete on ${conflict.conflictKey}; human resolution has been pending since ${conflict.detectedAt}.`;
};

export interface GroundedSelectionLimits {
  readonly maxCount: number;
  readonly byteBudget: number;
  readonly measureBytes: (
    included: readonly GroundedMemoryReference[],
  ) => number;
}

export interface GroundedSelectionResult {
  readonly included: readonly GroundedMemoryReference[];
  readonly truncated: boolean;
}

const scopeDepth = (scopePath: string): number =>
  scopePath === '/' ? 0 : scopePath.split('/').length - 1;

/**
 * Deterministic context selection: deeper (more specific) scopes first, then
 * memoryId order, greedily bounded by count and by measured canonical bytes.
 * Truncation is self-declaring via the result flag; the receipt records both
 * the eligible count and the included set.
 */
export const selectGroundedReferences = (
  references: readonly GroundedMemoryReference[],
  limits: GroundedSelectionLimits,
): GroundedSelectionResult => {
  if (
    !Number.isSafeInteger(limits.maxCount) ||
    limits.maxCount < 1 ||
    limits.maxCount > 256
  ) {
    fail('grounded selection maxCount must be between 1 and 256');
  }
  if (
    !Number.isSafeInteger(limits.byteBudget) ||
    limits.byteBudget < 1_024
  ) {
    fail('grounded selection byteBudget must be at least 1024 bytes');
  }
  const ranked = [...references].sort((left, right) => {
    const depthDelta = scopeDepth(right.scopePath) - scopeDepth(left.scopePath);
    if (depthDelta !== 0) return depthDelta;
    return left.memoryId < right.memoryId
      ? -1
      : left.memoryId > right.memoryId
        ? 1
        : 0;
  });
  const included: GroundedMemoryReference[] = [];
  for (const reference of ranked) {
    if (included.length >= limits.maxCount) break;
    const candidate = [...included, reference];
    if (limits.measureBytes(candidate) > limits.byteBudget) {
      continue;
    }
    included.push(reference);
  }
  return Object.freeze({
    included: Object.freeze(included),
    truncated: included.length < references.length,
  });
};
