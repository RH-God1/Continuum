import { randomUUID } from 'node:crypto';

import {
  GroundedAnswerSchema,
  GroundedMemoryContextSchema,
  MemoryProposalSchema,
  PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  PersonalTrustLensContextSchema,
  PersonalTrustLensExplanationSchema,
  SourceEventSchema,
  WorkspaceIdSchema,
  validatePersonalTrustLensExplanationBinding,
  type GroundedAnswer,
  type MemoryProposal,
  type PersonalTrustLensContext,
  type PersonalTrustLensExplanation,
  type SimulationProposal,
} from '@continuum/contracts';
import {
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
  type Sha256Digest,
} from '@continuum/memory-kernel';
import {
  assessGroundedAnswerHonesty,
  verifyCaptureProposal,
  verifySimulationConcepts,
} from '@continuum/memory-domain';
import { z } from 'zod';

import type { MindsAuditSink } from './audit.js';
import type { MindsRuntimeControl } from './control.js';
import {
  isRetryableWaitPollFailure,
  waitSignalAborted,
} from './http-client.js';
import { parseSingleJsonReply } from './json.js';
import type {
  MindsClientPort,
  MindsInvocationScopedClientPort,
  MindsMessage,
} from './port.js';
import {
  ConflictExplanationInputSchema,
  ConflictExplanationSchema,
  CreativeContextSchema,
  FollowUpContextSchema,
  FollowUpDraftOutputSchema,
  MindsAuditRecordSchema,
  MindsEgressApprovalSchema,
  MindsInvocationReceiptSchema,
  NativeRecallProbeResultSchema,
  NativeRecallProbeSchema,
  SimulationProposalListSchema,
  parseGroundedAnswerFromMinds,
  parseProposalFromMinds,
  type ConflictExplanation,
  type ConflictExplanationInput,
  type CreativeContext,
  type FollowUpContext,
  type MindsAdapter,
  type MindsAuditRecord,
  type MindsCallAuthorization,
  type MindsEgressApproval,
  type MindsInvocationReceipt,
  type MindsInvocationResult,
  type MindsTask,
  type NativeRecallProbe,
  type NativeRecallProbeResult,
} from './types.js';

export type MindsAdapterErrorCode =
  | 'ABORTED'
  | 'AUDIT_FAILURE'
  | 'AUTHENTICATION'
  | 'BROKER_REJECTED'
  | 'BROKER_UNAVAILABLE'
  | 'COGNITION_BUDGET'
  | 'DUPLICATE_REPLY'
  | 'EGRESS_DENIED'
  | 'HONESTY_VIOLATION'
  | 'KILL_SWITCH'
  | 'LOCAL_RATE_LIMIT'
  | 'MIND_DISABLED'
  | 'PROTOCOL_INVALID'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'UPSTREAM';

export class MindsAdapterError extends Error {
  readonly code: MindsAdapterErrorCode;
  readonly status: number | null;

  constructor(
    code: MindsAdapterErrorCode,
    message: string,
    options: { readonly status?: number } = {},
  ) {
    // Causes from an HTTP stack can retain request options and headers. The
    // Adapter exposes only its fixed taxonomy and numeric status; the raw
    // cause is deliberately discarded so Error objects cannot carry auth or
    // prompt material into a logger.
    super(message);
    this.name = 'MindsAdapterError';
    this.code = code;
    this.status = options.status ?? null;
  }
}

export interface VerifiableMindsAdapterOptions {
  readonly mindId: string;
  readonly client: MindsClientPort;
  readonly audit: MindsAuditSink;
  readonly runtimeControl: MindsRuntimeControl;
  readonly minimumCognitionBalance: number;
  readonly maxPromptUtf8Bytes: number;
  readonly timeoutMs: number;
  readonly admission: MindsInvocationAdmission;
  readonly now?: () => Date;
  readonly interactionIdFactory?: () => string;
  /** Test seam for the bounded history-recovery retry delay. */
  readonly sleep?: (milliseconds: number) => Promise<void>;
}

export interface MindsInvocationAdmissionInput {
  readonly task: MindsTask;
  readonly workspaceId: string;
  readonly privateInput: JsonValue;
  readonly egressApproval: MindsEgressApproval;
  readonly attemptedAt: string;
}

/**
 * Required local admission boundary for every metered invocation. The live
 * implementation reads durable audit state immediately before network work;
 * tests must supply an explicit test admission instead of receiving an
 * implicit permissive default.
 */
export interface MindsInvocationAdmission {
  assertCanInvoke(input: MindsInvocationAdmissionInput): Promise<void> | void;
}

export interface MindsEgressApprovalInput {
  readonly workspaceId: string;
  readonly task: MindsTask;
  readonly privateInput: unknown;
  readonly approvedBy: string;
  readonly approvedAt: string;
  readonly expiresAt: string;
}

const UUID_SCHEMA = z.string().uuid();
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 300_000;
const MAX_EGRESS_APPROVAL_MS = 60 * 60 * 1_000;
const MAX_PROMPT_UTF8_BYTES = 1_048_576;
/**
 * Post-wait history recovery is the last read before an invocation surfaces
 * COMPLETION_UNKNOWN, so a transient transport failure there gets a bounded
 * number of read-only attempts (they cannot re-spend) instead of forfeiting
 * an already-paid reply on the first failed GET.
 */
const HISTORY_RECOVERY_ATTEMPTS = 3;
const HISTORY_RECOVERY_RETRY_DELAY_MS = 2_000;

const taskPurpose = (task: MindsTask): MindsTask => task;

export const conversationAlias = (
  workspaceId: string,
  task: MindsTask,
): string => {
  const workspace = WorkspaceIdSchema.parse(workspaceId);
  return `ctm-${sha256Utf8(workspace).slice(0, 20)}-${taskPurpose(task)}`;
};

export const createMindsEgressApproval = (
  input: MindsEgressApprovalInput,
): MindsEgressApproval =>
  MindsEgressApprovalSchema.parse({
    protocol: 'continuum.minds-egress-approval.v1',
    workspaceId: input.workspaceId,
    task: input.task,
    payloadSha256: sha256CanonicalJson(input.privateInput),
    approvedBy: input.approvedBy,
    approvedAt: input.approvedAt,
    expiresAt: input.expiresAt,
  });

const safeNow = (clock: () => Date): { readonly iso: string; readonly ms: number } => {
  const date = clock();
  const ms = date.getTime();
  if (!Number.isSafeInteger(ms)) throw new Error('adapter clock is invalid');
  return { iso: date.toISOString(), ms };
};

const ensureTimeout = (timeoutMs: number): number => {
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < MIN_TIMEOUT_MS ||
    timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw new Error('Minds timeout must be between 1000 and 300000 ms');
  }
  return timeoutMs;
};

const ensureBalanceFloor = (value: number): number => {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('minimum Cognition balance must be non-negative');
  }
  return value;
};

export const replyText = (reply: MindsMessage): string => {
  const text = reply.messageText?.trim();
  if (text === undefined || text.length === 0) {
    throw new MindsAdapterError(
      'PROTOCOL_INVALID',
      'Minds reply contains no message text',
    );
  }
  return text;
};

/**
 * Continuum-side identity of one Mind reply. The COMPLETED audit and the
 * invocation receipt must carry exactly this digest; the settlement path for
 * a COMPLETION_UNKNOWN interaction recomputes it from the recovered history
 * row, so the construction lives here once.
 */
export const mindsReplyFingerprint = (
  alias: string,
  reply: MindsMessage,
  replySha256: Sha256Digest,
): Sha256Digest =>
  sha256CanonicalJson({
    alias,
    upstreamFingerprint: reply.fingerprint ?? null,
    senderId: reply.senderId ?? reply.mindId ?? null,
    replySha256,
  });

export const isMindReply = (
  reply: MindsMessage,
  mindId: string,
  alias: string,
  sentMessageText: string,
): boolean => {
  const text = reply.messageText?.trim();
  if (text === undefined || text.length === 0) return false;
  if (text === sentMessageText.trim()) return false;
  if (reply.alias !== undefined && reply.alias !== alias) return false;
  if (reply.senderType === 1) return false;
  return (
    reply.senderType === 0 ||
    reply.senderType === 2 ||
    reply.mindId === mindId ||
    reply.senderId === mindId
  );
};

const upstreamStatus = (error: unknown): number | undefined => {
  if (error === null || typeof error !== 'object') return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' ? status : undefined;
};

const normalizeError = (error: unknown): MindsAdapterError => {
  if (error instanceof MindsAdapterError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const status = upstreamStatus(error);
  if (status === 401 || status === 403) {
    return new MindsAdapterError('AUTHENTICATION', 'Minds authentication failed', {
      status,
    });
  }
  if (status === 429) {
    return new MindsAdapterError('RATE_LIMITED', 'Minds rate limit reached', {
      status,
    });
  }
  const upstreamCode =
    error !== null && typeof error === 'object'
      ? (error as { code?: unknown }).code
      : undefined;
  if (upstreamCode === 'aborted' || /aborted/iu.test(message)) {
    return new MindsAdapterError('ABORTED', 'Minds invocation was aborted');
  }
  if (
    upstreamCode === 'broker_unavailable' ||
    upstreamCode === 'broker_connection_lost' ||
    upstreamCode === 'broker_timeout' ||
    upstreamCode === 'broker_credential_unavailable' ||
    upstreamCode === 'broker_transport_failed'
  ) {
    return new MindsAdapterError(
      'BROKER_UNAVAILABLE',
      'Minds Secret Broker is unavailable or not authorized',
    );
  }
  if (/MINDS_KILL_SWITCH_ACTIVE/u.test(message)) {
    return new MindsAdapterError(
      'KILL_SWITCH',
      'Minds invocation is disabled by the local kill switch',
    );
  }
  if (/MINDS_LOCAL_RATE_LIMIT_EXCEEDED/u.test(message)) {
    return new MindsAdapterError(
      'LOCAL_RATE_LIMIT',
      'Minds local invocation rate limit reached',
    );
  }
  if (
    upstreamCode === 'broker_protocol_shape' ||
    upstreamCode === 'broker_protocol_binding' ||
    upstreamCode === 'broker_invalid_response' ||
    upstreamCode === 'broker_truncated_response' ||
    upstreamCode === 'broker_response_too_large'
  ) {
    return new MindsAdapterError(
      'PROTOCOL_INVALID',
      'Minds Broker response violated the Continuum transport contract',
    );
  }
  if (error instanceof z.ZodError || /JSON value|reply must|protocol/iu.test(message)) {
    return new MindsAdapterError(
      'PROTOCOL_INVALID',
      'Minds structured response violated the Continuum contract',
    );
  }
  if (typeof upstreamCode === 'string' && upstreamCode.startsWith('broker_')) {
    return new MindsAdapterError(
      'BROKER_REJECTED',
      'Minds Secret Broker rejected the admitted operation',
      status === undefined ? {} : { status },
    );
  }
  return new MindsAdapterError('UPSTREAM', 'Minds invocation failed', {
    ...(status === undefined ? {} : { status }),
  });
};

interface StructuredTask<Input, Output> {
  readonly task: MindsTask;
  readonly workspaceId: string;
  readonly input: Input;
  readonly inputSchema: z.ZodType<Input>;
  readonly outputSchema: z.ZodType<Output>;
  readonly example: Output;
  readonly allowedMemoryIds: readonly string[];
  readonly prohibitedMemoryIds: readonly string[];
  readonly validateOutput: (output: Output) => void;
}

interface InvocationContext<Output> {
  readonly interactionId: string;
  readonly alias: string;
  readonly requestSha256: Sha256Digest;
  readonly prompt: string;
  readonly outputSchema: z.ZodType<Output>;
  readonly validateOutput: (output: Output) => void;
  readonly task: MindsTask;
  readonly workspaceId: string;
}

type HistoryWatermark =
  | { readonly state: 'empty' }
  | { readonly state: 'watermark'; readonly value: string }
  | { readonly state: 'unusable' };

const unique = (values: readonly string[]): readonly string[] =>
  Object.freeze([...new Set(values)].sort());

const materializeJsonSchema = (schema: z.ZodType): JsonValue => {
  const encoded = JSON.stringify(z.toJSONSchema(schema));
  if (encoded === undefined) {
    throw new Error('Zod produced no JSON Schema document');
  }
  return cloneAndFreezeJson(JSON.parse(encoded) as unknown) as JsonValue;
};

const memoryIdsInCreativeContext = (
  context: CreativeContext,
): readonly string[] =>
  unique([
    ...context.activeMemories.map((memory) => memory.memoryId),
    ...context.rejectedMemories.map((memory) => memory.memoryId),
  ]);

export class VerifiableMindsAdapter implements MindsAdapter {
  readonly #mindId: string;
  readonly #client: MindsClientPort;
  readonly #audit: MindsAuditSink;
  readonly #runtimeControl: MindsRuntimeControl;
  readonly #minimumCognitionBalance: number;
  readonly #maxPromptUtf8Bytes: number;
  readonly #timeoutMs: number;
  readonly #admission: MindsInvocationAdmission;
  readonly #now: () => Date;
  readonly #interactionIdFactory: () => string;
  readonly #sleep: (milliseconds: number) => Promise<void>;

  constructor(options: VerifiableMindsAdapterOptions) {
    this.#mindId = UUID_SCHEMA.parse(options.mindId);
    this.#client = options.client;
    this.#audit = options.audit;
    this.#runtimeControl = options.runtimeControl;
    this.#minimumCognitionBalance = ensureBalanceFloor(
      options.minimumCognitionBalance,
    );
    if (
      !Number.isSafeInteger(options.maxPromptUtf8Bytes) ||
      options.maxPromptUtf8Bytes < 1 ||
      options.maxPromptUtf8Bytes > MAX_PROMPT_UTF8_BYTES
    ) {
      throw new Error('maxPromptUtf8Bytes must be between 1 and 1048576');
    }
    this.#maxPromptUtf8Bytes = options.maxPromptUtf8Bytes;
    this.#timeoutMs = ensureTimeout(options.timeoutMs);
    this.#admission = options.admission;
    this.#now = options.now ?? (() => new Date());
    this.#interactionIdFactory =
      options.interactionIdFactory ?? (() => `min_${randomUUID()}`);
    this.#sleep =
      options.sleep ??
      ((milliseconds) =>
        new Promise((resolveSleep) => setTimeout(resolveSleep, milliseconds)));
  }

  async extractMemory(
    rawSource: Parameters<MindsAdapter['extractMemory']>[0],
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<MemoryProposal>> {
    const source = SourceEventSchema.parse(rawSource);
    const exampleQuote = source.rawText.slice(0, Math.min(64, source.rawText.length));
    const example: MemoryProposal = MemoryProposalSchema.parse({
      protocol: 'continuum.memory.v1',
      sourceEventId: source.sourceEventId,
      candidates: [
        {
          type: 'decision',
          subject: 'source memory candidate',
          canonicalClaim: exampleQuote,
          conflictKey: 'source.general',
          scopePath: '/',
          epistemicMode: 'observed',
          quote: exampleQuote,
          startOffset: 0,
          endOffset: exampleQuote.length,
          offsetUnit: 'utf16_code_unit',
          rationale: null,
        },
      ],
    });
    return this.#invoke(
      {
        task: 'capture',
        workspaceId: source.workspaceId,
        input: source,
        inputSchema: SourceEventSchema,
        outputSchema: MemoryProposalSchema,
        example,
        allowedMemoryIds: [],
        prohibitedMemoryIds: [],
        validateOutput: (proposal) => {
          verifyCaptureProposal(source, proposal);
        },
      },
      authorization,
    );
  }

  async answerWithGroundedMemory(
    rawContext: Parameters<MindsAdapter['answerWithGroundedMemory']>[0],
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<GroundedAnswer>> {
    const context = GroundedMemoryContextSchema.parse(rawContext);
    const first = context.activeMemories[0];
    // The example deliberately models a hedged answer (partial uncertainty,
    // one unsupported claim) so the prompt does not prime the maximally
    // confident output shape that local validation cannot refute.
    const example = parseGroundedAnswerFromMinds({
      protocol: 'continuum.grounded-answer.v1',
      contextNonce: context.contextNonce,
      answer:
        first === undefined
          ? 'Insufficient verified memory.'
          : 'Answer grounded only in the supplied active memory; one aspect of the question is not covered.',
      usedMemoryIds: first === undefined ? [] : [first.memoryId],
      uncertainty: first === undefined ? 'high' : 'partial',
      unsupportedClaims:
        first === undefined
          ? []
          : ['One aspect of the question is not covered by any cited memory.'],
    });
    const allowed = new Set(context.activeMemories.map((memory) => memory.memoryId));
    const prohibited = new Set(context.prohibitedMemoryIds);
    return this.#invoke(
      {
        task: 'conversation',
        workspaceId: context.workspaceId,
        input: context,
        inputSchema: GroundedMemoryContextSchema,
        outputSchema: GroundedAnswerSchema,
        example,
        allowedMemoryIds: [...allowed],
        prohibitedMemoryIds: [...prohibited],
        validateOutput: (answer) => {
          try {
            assessGroundedAnswerHonesty(answer, context.contextNonce);
          } catch (error) {
            throw new MindsAdapterError(
              'HONESTY_VIOLATION',
              error instanceof Error
                ? error.message
                : 'grounded answer failed the honesty contract',
            );
          }
          if (
            answer.usedMemoryIds.some(
              (memoryId) => !allowed.has(memoryId) || prohibited.has(memoryId),
            )
          ) {
            throw new MindsAdapterError(
              'HONESTY_VIOLATION',
              'Minds answer cites a disallowed Memory ID',
            );
          }
        },
      },
      authorization,
    );
  }

  async explainConflict(
    rawContext: ConflictExplanationInput,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<ConflictExplanation>> {
    const context = ConflictExplanationInputSchema.parse(rawContext);
    const requiredIds = [
      context.existingMemory.memoryId,
      context.proposedMemory.memoryId,
    ];
    const example = ConflictExplanationSchema.parse({
      protocol: 'continuum.conflict-explanation.v1',
      summary: 'The new proposal may be a local exception to the active direction.',
      interpretation: 'LOCAL_EXCEPTION',
      usedMemoryIds: requiredIds,
      uncertainty: 'partial',
    });
    return this.#invoke(
      {
        task: 'explanation',
        workspaceId: context.workspaceId,
        input: context,
        inputSchema: ConflictExplanationInputSchema,
        outputSchema: ConflictExplanationSchema,
        example,
        allowedMemoryIds: requiredIds,
        prohibitedMemoryIds: [],
        validateOutput: (output) => {
          if (
            canonicalJson(unique(output.usedMemoryIds)) !==
            canonicalJson(unique(requiredIds))
          ) {
            throw new Error('conflict explanation must cite both supplied memories');
          }
        },
      },
      authorization,
    );
  }

  async explainBazaarCandidate(
    rawContext: PersonalTrustLensContext,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<PersonalTrustLensExplanation>> {
    const context = PersonalTrustLensContextSchema.parse(rawContext);
    const evidenceIds = new Set(
      [
        ...context.evidence.observed,
        ...context.evidence.inferred,
        ...context.evidence.unknown,
      ].map((entry) => entry.id),
    );
    const contextIds = new Set(
      context.approvedContext.map((entry) => entry.contextId),
    );
    const firstEvidenceId = [...evidenceIds][0];
    const firstContextId = [...contextIds][0];
    const example = PersonalTrustLensExplanationSchema.parse({
      protocol: 'continuum.personal-trust-lens-explanation.v1',
      candidateId: context.candidate.id,
      candidateFingerprint: context.candidate.observableSurfaceFingerprint,
      summary:
        'The catalog evidence suggests a conditional fit; review the observed capabilities and unresolved unknowns before considering equip.',
      fit: 'conditional_fit',
      recommendation: 'equip_only_with_conditions',
      benefits:
        firstEvidenceId === undefined
          ? []
          : [
              {
                text: 'One observed capability may support the stated goal.',
                evidenceIds: [firstEvidenceId],
                contextIds:
                  firstContextId === undefined ? [] : [firstContextId],
              },
            ],
      concerns: [],
      conditions: [],
      unknowns: [],
      uncertainty: 'partial',
      boundary: PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
    });
    const activeMemoryIds = context.approvedContext.flatMap((entry) =>
      entry.sourceKind === 'active_memory' && entry.sourceId !== null
        ? [entry.sourceId]
        : [],
    );
    return this.#invoke(
      {
        task: 'explanation',
        workspaceId: context.workspaceId,
        input: context,
        inputSchema: PersonalTrustLensContextSchema,
        outputSchema: PersonalTrustLensExplanationSchema,
        example,
        allowedMemoryIds: activeMemoryIds,
        prohibitedMemoryIds: [],
        validateOutput: (output) => {
          validatePersonalTrustLensExplanationBinding(context, output);
        },
      },
      authorization,
    );
  }

  async continueCreativeWork(
    rawContext: CreativeContext,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<readonly SimulationProposal[]>> {
    const context = CreativeContextSchema.parse(rawContext);
    const activeIds = context.activeMemories.map((memory) => memory.memoryId);
    const prohibitedIds = context.rejectedMemories.map((memory) => memory.memoryId);
    const example = SimulationProposalListSchema.parse({
      protocol: 'continuum.simulation-list.v1',
      concepts: [1, 2, 3].map((index) => ({
        protocol: 'continuum.simulation-proposal.v1',
        title: `Concept ${String(index)}`,
        description: 'A hypothetical direction that does not modify authority.',
        respectsMemoryIds: activeIds.slice(0, 1),
        challengesMemoryIds: [],
        constraintWarnings: [],
        simulation: true,
      })),
    });
    const allowed = new Set(memoryIdsInCreativeContext(context));
    const invocation = await this.#invoke(
      {
        task: 'creation',
        workspaceId: context.workspaceId,
        input: context,
        inputSchema: CreativeContextSchema,
        outputSchema: SimulationProposalListSchema,
        example,
        allowedMemoryIds: activeIds,
        prohibitedMemoryIds: prohibitedIds,
        validateOutput: (output) => {
          verifySimulationConcepts(output.concepts, allowed);
          // A reply may echo only SOME example concepts; each one is
          // format-template text, never a real continuation.
          const echoed = output.concepts.filter((concept) =>
            example.concepts.some(
              (item) =>
                item.title === concept.title &&
                item.description === concept.description,
            ),
          );
          if (echoed.length > 0) {
            throw new Error(
              `concept(s) ${echoed
                .map((concept) => JSON.stringify(concept.title))
                .join(', ')} echo the format-only example`,
            );
          }
        },
      },
      authorization,
    );
    return cloneAndFreezeJson({
      value: invocation.value.concepts,
      receipt: invocation.receipt,
      completedAudit: invocation.completedAudit,
    });
  }

  async draftFollowUp(
    rawContext: FollowUpContext,
    authorization: MindsCallAuthorization,
  ) {
    const context = FollowUpContextSchema.parse(rawContext);
    const allowed = new Set([
      ...context.commitments.map((commitment) => commitment.memoryId),
      ...context.activeMemories.map((memory) => memory.memoryId),
    ]);
    const firstCommitment = context.commitments[0];
    if (firstCommitment === undefined) {
      throw new Error('follow-up requires at least one commitment');
    }
    const example = FollowUpDraftOutputSchema.parse({
      protocol: 'continuum.follow-up-draft.v1',
      text: 'A contextual reminder based on the supplied commitment.',
      basedOnMemoryIds: [firstCommitment.memoryId],
      proposedAt: context.now,
      rationale: 'The commitment is due or requires explicit attention.',
    });
    return this.#invoke(
      {
        task: 'followup',
        workspaceId: context.workspaceId,
        input: context,
        inputSchema: FollowUpContextSchema,
        outputSchema: FollowUpDraftOutputSchema,
        example,
        allowedMemoryIds: [...allowed],
        prohibitedMemoryIds: [],
        validateOutput: (output) => {
          if (output.basedOnMemoryIds.some((memoryId) => !allowed.has(memoryId))) {
            throw new Error('follow-up cites an unknown Memory ID');
          }
        },
      },
      authorization,
    );
  }

  async probeNativeRecall(
    rawProbe: NativeRecallProbe,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<NativeRecallProbeResult>> {
    const probe = NativeRecallProbeSchema.parse(rawProbe);
    const example = NativeRecallProbeResultSchema.parse({
      protocol: 'continuum.native-recall-probe-result.v1',
      observedText: 'I do not have enough memory to answer.',
      abstained: true,
    });
    return this.#invoke(
      {
        task: 'probe',
        workspaceId: probe.workspaceId,
        input: probe,
        inputSchema: NativeRecallProbeSchema,
        outputSchema: NativeRecallProbeResultSchema,
        example,
        allowedMemoryIds: [],
        prohibitedMemoryIds: [],
        validateOutput: () => undefined,
      },
      authorization,
    );
  }

  async #invoke<Input, Output>(
    task: StructuredTask<Input, Output>,
    authorization: MindsCallAuthorization,
  ): Promise<MindsInvocationResult<Output>> {
    const parsedInput = task.inputSchema.parse(task.input);
    const parsedExample = task.outputSchema.parse(task.example);
    // Live 2026-08-06: the Mind returned the embedded correctExample verbatim
    // for a creation task and it passed schema + citation checks. The example
    // is format-only; an echo is a non-compliant reply (FAILED, no COMPLETED).
    const exampleSha256 = sha256CanonicalJson(
      cloneAndFreezeJson(parsedExample) as JsonValue,
    );
    const alias = conversationAlias(task.workspaceId, task.task);
    const privateInput = cloneAndFreezeJson(parsedInput) as JsonValue;
    const promptPayload = cloneAndFreezeJson({
      protocol: 'continuum.minds-task.v1',
      task: task.task,
      instruction:
        'Return exactly one JSON object matching outputSchema. Do not approve memory, invent IDs, or add prose. correctExample shows format only: returning its text (in whole or per item) violates the contract.',
      allowedMemoryIds: unique(task.allowedMemoryIds),
      prohibitedMemoryIds: unique(task.prohibitedMemoryIds),
      privateInput,
      outputSchema: materializeJsonSchema(task.outputSchema),
      correctExample: cloneAndFreezeJson(parsedExample) as JsonValue,
    });
    const prompt = canonicalJson(promptPayload);
    const requestSha256 = sha256CanonicalJson(promptPayload);
    const interactionId = this.#interactionIdFactory();
    const invocation: InvocationContext<Output> = {
      interactionId,
      alias,
      requestSha256,
      prompt,
      outputSchema: task.outputSchema,
      validateOutput: task.validateOutput,
      task: task.task,
      workspaceId: task.workspaceId,
    };

    let started = false;
    let remoteSubmissionAttempted = false;
    let cognitionBalanceBefore: number | null = null;
    let observedReplySha256: Sha256Digest | null = null;
    try {
      const now = safeNow(this.#now);
      this.#verifyEgressApproval(
        authorization.egressApproval,
        task.workspaceId,
        task.task,
        privateInput,
        now.ms,
      );
      await this.#admission.assertCanInvoke({
        task: task.task,
        workspaceId: task.workspaceId,
        privateInput,
        egressApproval: authorization.egressApproval,
        attemptedAt: now.iso,
      });
      if (new TextEncoder().encode(prompt).byteLength > this.#maxPromptUtf8Bytes) {
        throw new MindsAdapterError(
          'COGNITION_BUDGET',
          'Minds prompt exceeds the configured byte budget',
        );
      }
      this.#runtimeControl.authorizeAttempt(now.ms);
      await this.#appendAudit(
        this.#auditRecord(invocation, 'STARTED', now.iso, {
          cognitionBalanceBefore: null,
        }),
      );
      started = true;

      const client = this.#invocationClient({
        interactionId,
        workspaceId: task.workspaceId,
        task: task.task,
        requestSha256,
        egressApproval: authorization.egressApproval,
      });

      const signal = authorization.signal;
      const mind = await client.getMind(this.#mindId, signal);
      if (mind.mindId !== this.#mindId || mind.isEnabled !== true) {
        throw new MindsAdapterError(
          'MIND_DISABLED',
          'Configured Mind is absent, mismatched, or disabled',
        );
      }
      const balance = await client.getCognitionBalance(
        this.#mindId,
        signal,
      );
      if (
        balance.mindId !== this.#mindId ||
        !Number.isFinite(balance.cognition) ||
        balance.cognition < 0
      ) {
        throw new MindsAdapterError(
          'PROTOCOL_INVALID',
          'Minds returned an invalid Cognition balance',
        );
      }
      cognitionBalanceBefore = balance.cognition;
      if (balance.cognition < this.#minimumCognitionBalance) {
        throw new MindsAdapterError(
          'COGNITION_BUDGET',
          'Cognition balance is below the configured invocation floor',
        );
      }

      const conversation = await client.ensureConversation(
        alias,
        this.#mindId,
        signal,
      );
      if (
        conversation.mindId !== undefined &&
        conversation.mindId !== this.#mindId
      ) {
        throw new MindsAdapterError(
          'PROTOCOL_INVALID',
          'Minds alias is bound to a different Mind',
        );
      }
      // Live 2026-08-06: /histories returned rows newest-first even though
      // the CLI documentation reads oldest-first, and the SDK's
      // getLatestHistoryFingerprint helper shares that assumption. The
      // pre-send watermark is therefore sampled locally (max fingerprint —
      // a zero-padded sortable timestamp prefix), and only replies strictly
      // newer than it are ever attributed to this invocation, on both the
      // SSE path and the recovery path. Without this, a silent Mind caused
      // the previous thread reply to be misattributed to the new prompt.
      const historyWatermark = await this.#historyWatermark(
        client,
        alias,
        signal,
      );
      if (historyWatermark.state === 'unusable') {
        throw new MindsAdapterError(
          'PROTOCOL_INVALID',
          'Minds history contains rows but no usable freshness fingerprint; refusing to send',
        );
      }
      const before =
        historyWatermark.state === 'watermark'
          ? historyWatermark.value
          : undefined;
      const freshEnough = (row: MindsMessage): boolean => {
        if (historyWatermark.state === 'empty') return true;
        const fingerprint =
          typeof row.fingerprint === 'string' && row.fingerprint.length > 0
            ? row.fingerprint
            : undefined;
        return (
          fingerprint !== undefined &&
          fingerprint > historyWatermark.value
        );
      };
      // Once dispatch begins, a transport error cannot prove that the remote
      // service did not accept and spend the request. Any later no-reply path
      // is therefore COMPLETION_UNKNOWN, never a retry-safe FAILED terminal.
      remoteSubmissionAttempted = true;
      await client.sendMessage({
        alias,
        messageText: prompt,
        ...(signal === undefined ? {} : { signal }),
      });
      const wait = await client.waitForReply({
        alias,
        timeoutMs: this.#timeoutMs,
        ...(signal === undefined ? {} : { signal }),
        sentMessageText: prompt,
        ...(before === undefined ? {} : { afterFingerprint: before }),
      });

      let reply: MindsMessage | undefined;
      let deliveryPath: 'wait_for_reply' | 'history_recovery';
      if (
        !wait.timedOut &&
        isMindReply(wait.reply, this.#mindId, alias, prompt) &&
        freshEnough(wait.reply)
      ) {
        reply = wait.reply;
        deliveryPath = 'wait_for_reply';
      } else {
        const history = await this.#recoverHistoryAfterWait(
          client,
          alias,
          before,
          signal,
        );
        const candidates = history.filter(
          (row) =>
            isMindReply(row, this.#mindId, alias, prompt) && freshEnough(row),
        );
        const fingerprinted = candidates.filter(
          (row) =>
            typeof row.fingerprint === 'string' && row.fingerprint.length > 0,
        );
        reply =
          fingerprinted.length > 0
            ? [...fingerprinted]
                .sort((left, right) =>
                  (left.fingerprint as string) < (right.fingerprint as string)
                    ? -1
                    : 1,
                )
                .at(-1)
            : before === undefined
              ? candidates.at(-1)
              : undefined;
        deliveryPath = 'history_recovery';
      }
      if (reply === undefined) {
        throw new MindsAdapterError(
          'TIMEOUT',
          'Minds produced no valid reply before timeout/history recovery',
        );
      }

      const rawReply = replyText(reply);
      const replySha256 = `sha256:${sha256Utf8(rawReply)}` as Sha256Digest;
      observedReplySha256 = replySha256;
      let output: Output;
      try {
        const parsedReply = parseSingleJsonReply(rawReply);
        output = task.outputSchema.parse(parsedReply);
        if (
          sha256CanonicalJson(cloneAndFreezeJson(output) as JsonValue) ===
          exampleSha256
        ) {
          throw new Error(
            'reply echoes the embedded correctExample verbatim; the example is format-only and never acceptable output',
          );
        }
        task.validateOutput(output);
      } catch (error) {
        if (error instanceof MindsAdapterError) throw error;
        throw new MindsAdapterError(
          'PROTOCOL_INVALID',
          'Minds reply failed the Continuum output contract',
        );
      }
      const replyFingerprint = mindsReplyFingerprint(alias, reply, replySha256);
      const completedAt = safeNow(this.#now).iso;
      const receipt: MindsInvocationReceipt = MindsInvocationReceiptSchema.parse({
        protocol: 'continuum.minds-invocation-receipt.v1',
        interactionId,
        task: task.task,
        alias,
        requestSha256,
        replySha256,
        replyFingerprint,
        deliveryPath,
        historyFingerprintBefore: before ?? null,
        cognitionBalanceBefore,
        completedAt,
      });
      const completedAudit = this.#auditRecord(
        invocation,
        'COMPLETED',
        completedAt,
        {
          replySha256,
          replyFingerprint,
          deliveryPath,
          cognitionBalanceBefore,
        },
      );
      return cloneAndFreezeJson({ value: output, receipt, completedAudit });
    } catch (rawError) {
      const error = normalizeError(rawError);
      const failedAt = safeNow(this.#now).iso;
      try {
        await this.#appendAudit(
          this.#auditRecord(
            invocation,
            started
              ? remoteSubmissionAttempted && observedReplySha256 === null
                ? 'COMPLETION_UNKNOWN'
                : 'FAILED'
              : 'REJECTED',
            failedAt,
            {
              ...(observedReplySha256 === null
                ? {}
                : { replySha256: observedReplySha256 }),
              cognitionBalanceBefore,
              errorCode: error.code,
            },
          ),
        );
      } catch {
        throw new MindsAdapterError(
          'AUDIT_FAILURE',
          'Minds failure could not be written to the audit sink',
        );
      }
      throw error;
    }
  }

  /**
   * One bounded-retry read of post-send history. Retries only the typed
   * transient transport failures (isRetryableWaitPollFailure); an operator
   * abort or an untyped local error surfaces immediately, and exhausting the
   * attempts surfaces the last failure — which the invocation then records
   * honestly as COMPLETION_UNKNOWN.
   */
  async #recoverHistoryAfterWait(
    client: MindsClientPort,
    alias: string,
    before: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<readonly MindsMessage[]> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await client.getHistory(alias, {
          limit: 50,
          ...(before === undefined ? {} : { after: before }),
          ...(signal === undefined ? {} : { signal }),
        });
      } catch (error) {
        if (
          waitSignalAborted(signal) ||
          attempt >= HISTORY_RECOVERY_ATTEMPTS ||
          !isRetryableWaitPollFailure(error)
        ) {
          throw error;
        }
        await this.#sleep(HISTORY_RECOVERY_RETRY_DELAY_MS);
      }
    }
  }

  #invocationClient(
    context: Parameters<MindsInvocationScopedClientPort['forInvocation']>[0],
  ): MindsClientPort {
    const candidate = this.#client as Partial<MindsInvocationScopedClientPort>;
    return typeof candidate.forInvocation === 'function'
      ? candidate.forInvocation(context)
      : this.#client;
  }

  async #historyWatermark(
    client: MindsClientPort,
    alias: string,
    signal: AbortSignal | undefined,
  ): Promise<HistoryWatermark> {
    const rows = await client.getHistory(alias, {
      limit: 50,
      ...(signal === undefined ? {} : { signal }),
    });
    if (rows.length === 0) return { state: 'empty' };
    let max: string | undefined;
    for (const row of rows) {
      const fingerprint = row.fingerprint;
      if (typeof fingerprint !== 'string' || fingerprint.length === 0) continue;
      if (max === undefined || fingerprint > max) max = fingerprint;
    }
    return max === undefined
      ? { state: 'unusable' }
      : { state: 'watermark', value: max };
  }

  #verifyEgressApproval(
    rawApproval: MindsEgressApproval,
    workspaceId: string,
    task: MindsTask,
    privateInput: JsonValue,
    nowMs: number,
  ): void {
    let approval: MindsEgressApproval;
    try {
      approval = MindsEgressApprovalSchema.parse(rawApproval);
    } catch {
      throw new MindsAdapterError(
        'EGRESS_DENIED',
        'Minds egress approval is invalid',
      );
    }
    const approvedAt = Date.parse(approval.approvedAt);
    const expiresAt = Date.parse(approval.expiresAt);
    if (
      approval.workspaceId !== workspaceId ||
      approval.task !== task ||
      approval.payloadSha256 !== sha256CanonicalJson(privateInput) ||
      approvedAt > nowMs ||
      expiresAt <= nowMs ||
      expiresAt - approvedAt > MAX_EGRESS_APPROVAL_MS
    ) {
      throw new MindsAdapterError(
        'EGRESS_DENIED',
        'Minds egress approval does not match this exact payload and time window',
      );
    }
  }

  #auditRecord<Output>(
    invocation: InvocationContext<Output>,
    phase: MindsAuditRecord['phase'],
    occurredAt: string,
    fields: {
      readonly replySha256?: Sha256Digest;
      readonly replyFingerprint?: Sha256Digest;
      readonly deliveryPath?: 'wait_for_reply' | 'history_recovery';
      readonly cognitionBalanceBefore: number | null;
      readonly errorCode?: string;
    },
  ): MindsAuditRecord {
    return MindsAuditRecordSchema.parse({
      protocol: 'continuum.minds-audit.v1',
      interactionId: invocation.interactionId,
      phase,
      task: invocation.task,
      workspaceId: invocation.workspaceId,
      alias: invocation.alias,
      requestSha256: invocation.requestSha256,
      replySha256: fields.replySha256 ?? null,
      replyFingerprint: fields.replyFingerprint ?? null,
      deliveryPath: fields.deliveryPath ?? (phase === 'STARTED' ? 'none' : null),
      cognitionBalanceBefore: fields.cognitionBalanceBefore,
      errorCode: fields.errorCode ?? null,
      occurredAt,
    });
  }

  async #appendAudit(record: MindsAuditRecord): Promise<void> {
    await this.#audit.append(record);
  }
}

export const proposalValue = (
  invocation: MindsInvocationResult<MemoryProposal>,
): MemoryProposal => parseProposalFromMinds(invocation.value);
