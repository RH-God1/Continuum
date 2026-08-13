import {
  WorkspaceIdSchema,
  type MemoryProposal,
} from '@continuum/contracts';
import {
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
  type Sha256Digest,
} from '@continuum/memory-kernel';
import { z } from 'zod';

import type { MindsAuditSink } from './audit.js';
import type { MindsRuntimeControl } from './control.js';
import type { MindsClientPort, MindsMessage } from './port.js';
import {
  MindsEgressApprovalSchema,
  parseProposalFromMinds,
  type MindsAdapter,
  type MindsCallAuthorization,
  type MindsEgressApproval,
  type MindsInvocationResult,
  type MindsTask,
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
  | 'LEGACY_SYNC_EXECUTION_DISABLED'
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
  /** Historical test seam; the closed surface never sleeps or retries. */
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
 * Local admission boundary contract kept for the live preflight gates that
 * still consult durable audit state (StoreBackedMindsAdmission). The closed
 * adapter below never invokes it.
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
const MAX_PROMPT_UTF8_BYTES = 1_048_576;

const taskPurpose = (task: MindsTask): MindsTask => task;

export const conversationAlias = (
  workspaceId: string,
  task: MindsTask,
): string => {
  const workspace = WorkspaceIdSchema.parse(workspaceId);
  return `ctm-${sha256Utf8(workspace).slice(0, 20)}-${taskPurpose(task)}`;
};

/**
 * @deprecated Legacy synchronous egress authorization. It no longer licenses
 * any send: the only production dispatch path is a Confirmed Minds Task
 * Preparation driven by the API-owned Runner. Retained solely so historical
 * callers keep compiling until their migration to the Minds Task API; the
 * closed adapter rejects every execution attempt regardless of approval.
 */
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

const closedLegacySyncExecution = (): never => {
  throw new MindsAdapterError(
    'LEGACY_SYNC_EXECUTION_DISABLED',
    'the synchronous Minds execution surface is permanently closed; prepare and confirm a durable Minds task (POST /api/workspaces/<workspace>/minds-tasks/prepare, then /minds-tasks/confirm) so the API-owned Runner performs the single at-most-once send',
  );
};

/**
 * Closed legacy execution surface.
 *
 * Every task method used to run the synchronous engine: preflight reads, a
 * non-idempotent `message.send`, and an in-request reply wait. That engine is
 * structurally incapable of the durable STARTED-before-POST and GET-only
 * recovery contract, so it fails closed here with zero side effects: no
 * audit rows, no admission consultation, no rate-limit consumption, and no
 * transport traffic of any kind. Construction still validates configuration
 * so misconfigured historical callers fail loudly at startup rather than at
 * first use. Per-variant validation semantics moved to the durable task
 * pipeline (preparation, recovery, and the storage finalizers).
 */
export class VerifiableMindsAdapter implements MindsAdapter {
  constructor(options: VerifiableMindsAdapterOptions) {
    UUID_SCHEMA.parse(options.mindId);
    ensureBalanceFloor(options.minimumCognitionBalance);
    if (
      !Number.isSafeInteger(options.maxPromptUtf8Bytes) ||
      options.maxPromptUtf8Bytes < 1 ||
      options.maxPromptUtf8Bytes > MAX_PROMPT_UTF8_BYTES
    ) {
      throw new Error('maxPromptUtf8Bytes must be between 1 and 1048576');
    }
    ensureTimeout(options.timeoutMs);
  }

  async extractMemory(
    _source: Parameters<MindsAdapter['extractMemory']>[0],
    _authorization: MindsCallAuthorization,
  ): ReturnType<MindsAdapter['extractMemory']> {
    return closedLegacySyncExecution();
  }

  async answerWithGroundedMemory(
    _context: Parameters<MindsAdapter['answerWithGroundedMemory']>[0],
    _authorization: MindsCallAuthorization,
  ): ReturnType<MindsAdapter['answerWithGroundedMemory']> {
    return closedLegacySyncExecution();
  }

  async explainConflict(
    _context: Parameters<MindsAdapter['explainConflict']>[0],
    _authorization: MindsCallAuthorization,
  ): ReturnType<MindsAdapter['explainConflict']> {
    return closedLegacySyncExecution();
  }

  async explainBazaarCandidate(
    _context: Parameters<MindsAdapter['explainBazaarCandidate']>[0],
    _authorization: MindsCallAuthorization,
  ): ReturnType<MindsAdapter['explainBazaarCandidate']> {
    return closedLegacySyncExecution();
  }

  async continueCreativeWork(
    _context: Parameters<MindsAdapter['continueCreativeWork']>[0],
    _authorization: MindsCallAuthorization,
  ): ReturnType<MindsAdapter['continueCreativeWork']> {
    return closedLegacySyncExecution();
  }

  async draftFollowUp(
    _context: Parameters<MindsAdapter['draftFollowUp']>[0],
    _authorization: MindsCallAuthorization,
  ): ReturnType<MindsAdapter['draftFollowUp']> {
    return closedLegacySyncExecution();
  }

  async probeNativeRecall(
    _probe: Parameters<MindsAdapter['probeNativeRecall']>[0],
    _authorization: MindsCallAuthorization,
  ): ReturnType<MindsAdapter['probeNativeRecall']> {
    return closedLegacySyncExecution();
  }
}

export const proposalValue = (
  invocation: MindsInvocationResult<MemoryProposal>,
): MemoryProposal => parseProposalFromMinds(invocation.value);
