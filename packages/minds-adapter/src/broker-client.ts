/**
 * MindsClientPort over the agent-opaque native Keychain Broker.
 *
 * The caller supplies one fixed-operation invoker; this module never accepts
 * an origin, path, HTTP method, header, Keychain service, or credential.  A
 * metered/state-changing operation additionally needs an immutable invocation
 * context created by VerifiableMindsAdapter only after durable admission.
 */
import {
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';

import {
  MindsApiError,
  WAIT_FINAL_PASS_ATTEMPTS,
  asMindsRecord,
  isMindReplyEvent,
  isRetryableWaitPollFailure,
  parseMindsCognitionBalance,
  parseMindsConversation,
  sanitizeMindsMessageRecord,
  waitSignalAborted,
  type BuilderMindSummary,
} from './http-client.js';
import type {
  MindsClientPort,
  MindsConversation,
  MindsInvocationScopedClientPort,
  MindsInvocationTransportContext,
  MindsMessage,
  MindsWaitOutcome,
} from './port.js';

export const MINDS_BROKER_EXECUTION_PROTOCOL =
  'continuum.minds-broker-execution.v2' as const;

export interface MindsBrokerExecutionAuthorization {
  readonly protocol: typeof MINDS_BROKER_EXECUTION_PROTOCOL;
  readonly actionId: string;
  readonly preparationId: string;
  readonly interactionId: string;
  readonly workspaceId: string;
  readonly task: string;
  readonly requestSha256: string;
  readonly egressPayloadSha256: string;
  readonly argumentsSha256: string;
  readonly approvedBy: string;
  readonly approvedAt: string;
  readonly expiresAt: string;
}

export interface MindsBrokerInvocation {
  readonly operation:
    | 'list'
    | 'get'
    | 'balance'
    | 'usage'
    | 'history'
    | 'conversation.get'
    | 'conversation.create'
    | 'message.send';
  readonly effect: 'read_only' | 'external_effect';
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly authorization?: MindsBrokerExecutionAuthorization;
  readonly signal?: AbortSignal;
}

export interface MindsBrokerResult {
  readonly statusCode: number;
  readonly data: unknown;
}

export type MindsBrokerInvoker = (
  invocation: MindsBrokerInvocation,
) => Promise<MindsBrokerResult>;

export interface BrokerMindsClientOptions {
  readonly invoke: MindsBrokerInvoker;
  readonly sleep?: (milliseconds: number) => Promise<void>;
  readonly now?: () => number;
  readonly invocationContext?: MindsInvocationTransportContext;
}

const HISTORY_PAGE_SIZE = 200;
const REPLY_POLL_INTERVAL_MS = 4_000;
const INTERNAL_MESSAGE_SUBJECT = '#moca#';

const aborted = (): MindsApiError =>
  new MindsApiError({
    status: 0,
    code: 'aborted',
    message: 'Minds Broker request was aborted',
  });

const authorizationMissing = (): MindsApiError =>
  new MindsApiError({
    status: 0,
    code: 'broker_authorization_missing',
    message:
      'Minds external-effect Broker request has no invocation-scoped authorization',
  });

const durableAuthorizationMissing = (): MindsApiError =>
  new MindsApiError({
    status: 0,
    code: 'broker_durable_authorization_required',
    message:
      'Minds external-effect Broker request is not bound to a durable Action and Preparation',
  });

const assertNotAborted = (signal: AbortSignal | undefined): void => {
  if (signal?.aborted === true) throw aborted();
};

const invocationArgumentsDigest = (
  arguments_: Readonly<Record<string, unknown>>,
): string => sha256CanonicalJson(arguments_ as unknown as JsonValue);

export class BrokerMindsClient implements MindsInvocationScopedClientPort {
  readonly #invoke: MindsBrokerInvoker;
  readonly #sleep: (milliseconds: number) => Promise<void>;
  readonly #now: () => number;
  readonly #context: MindsInvocationTransportContext | null;

  constructor(options: BrokerMindsClientOptions) {
    this.#invoke = options.invoke;
    this.#sleep =
      options.sleep ??
      ((milliseconds) =>
        new Promise((resolveWait) => setTimeout(resolveWait, milliseconds)));
    this.#now = options.now ?? (() => Date.now());
    this.#context = options.invocationContext ?? null;
  }

  forInvocation(
    context: MindsInvocationTransportContext,
  ): MindsClientPort {
    return new BrokerMindsClient({
      invoke: this.#invoke,
      sleep: this.#sleep,
      now: this.#now,
      invocationContext: context,
    });
  }

  async listMinds(signal?: AbortSignal): Promise<readonly BuilderMindSummary[]> {
    const raw = await this.#read('list', {}, signal);
    if (!Array.isArray(raw)) {
      throw new MindsApiError({
        status: 200,
        code: 'protocol_shape',
        message: 'Minds Broker list returned a non-array payload',
      });
    }
    return raw.map((item) => {
      const record = asMindsRecord(item, 'Broker minds.list row');
      const mindId = record['mindId'];
      if (typeof mindId !== 'string' || mindId.length === 0) {
        throw new MindsApiError({
          status: 200,
          code: 'protocol_shape',
          message: 'Minds Broker list row is missing mindId',
        });
      }
      return {
        mindId,
        ...(typeof record['isEnabled'] === 'boolean'
          ? { isEnabled: record['isEnabled'] }
          : {}),
      };
    });
  }

  async getMind(
    mindId: string,
    signal?: AbortSignal,
  ): Promise<{ readonly mindId: string; readonly isEnabled?: boolean }> {
    const record = asMindsRecord(
      await this.#read('get', { mindId }, signal),
      'Broker minds.get',
    );
    const returnedMindId = record['mindId'];
    if (typeof returnedMindId !== 'string' || returnedMindId.length === 0) {
      throw new MindsApiError({
        status: 200,
        code: 'protocol_shape',
        message: 'Minds Broker get returned no mindId',
      });
    }
    return {
      mindId: returnedMindId,
      ...(typeof record['isEnabled'] === 'boolean'
        ? { isEnabled: record['isEnabled'] }
        : {}),
    };
  }

  async getCognitionBalance(
    mindId: string,
    signal?: AbortSignal,
  ): Promise<{ readonly mindId: string; readonly cognition: number }> {
    return parseMindsCognitionBalance(
      await this.#read('balance', { mindId }, signal),
    );
  }

  async ensureConversation(
    alias: string,
    mindId: string,
    signal?: AbortSignal,
  ): Promise<MindsConversation> {
    try {
      return parseMindsConversation(
        await this.#execute('conversation.create', { alias, mindId }, signal),
        'Broker conversation.create',
      );
    } catch (error) {
      if (
        !(error instanceof MindsApiError) ||
        (error.status !== 400 && error.status !== 409)
      ) {
        throw error;
      }
      const existing = parseMindsConversation(
        await this.#read('conversation.get', { alias }, signal),
        'Broker conversation.get',
      );
      if (
        typeof existing.mindId === 'string' &&
        existing.mindId.length > 0 &&
        existing.mindId !== mindId
      ) {
        throw new MindsApiError({
          status: 409,
          code: 'alias_mind_mismatch',
          message: 'Minds alias is bound to a different Mind',
        });
      }
      return existing;
    }
  }

  async getLatestHistoryFingerprint(
    alias: string,
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    let after: string | undefined;
    let latest: string | undefined;
    for (;;) {
      const page = await this.getHistory(alias, {
        limit: HISTORY_PAGE_SIZE,
        ...(after === undefined ? {} : { after }),
        ...(signal === undefined ? {} : { signal }),
      });
      if (page.length === 0) break;
      let advanced = false;
      for (const row of page) {
        const fingerprint = row.fingerprint;
        if (
          typeof fingerprint === 'string' &&
          fingerprint.length > 0 &&
          (latest === undefined || fingerprint > latest)
        ) {
          latest = fingerprint;
          advanced = true;
        }
      }
      if (page.length < HISTORY_PAGE_SIZE || !advanced || latest === undefined) {
        break;
      }
      after = latest;
    }
    return latest;
  }

  async sendMessage(input: {
    readonly alias: string;
    readonly messageText: string;
    readonly signal?: AbortSignal;
  }): Promise<Readonly<Record<string, unknown>>> {
    if (
      this.#context !== null &&
      `sha256:${sha256Utf8(input.messageText)}` !==
        this.#context.requestSha256
    ) {
      throw new MindsApiError({
        status: 0,
        code: 'broker_request_binding',
        message: 'Minds message bytes do not match the admitted request digest',
      });
    }
    // message.send is non-idempotent and Cognition-spending. Any 409,
    // timeout, reset, or ambiguous response is returned to the durable task
    // runner as completion_unknown; this transport must never manufacture a
    // second POST in an attempt to clarify the first one.
    const raw = asMindsRecord(
      await this.#execute(
        'message.send',
        { alias: input.alias, messageText: input.messageText },
        input.signal,
      ),
      'Broker message.send',
    );
    if (raw['subject'] !== INTERNAL_MESSAGE_SUBJECT) return raw;
    const { subject: _omitted, ...safe } = raw;
    return safe;
  }

  async waitForReply(input: {
    readonly alias: string;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
    readonly sentMessageText?: string;
    readonly afterFingerprint?: string;
  }): Promise<MindsWaitOutcome> {
    const deadline = this.#now() + input.timeoutMs;
    // A failed poll is retried instead of aborting the wait (live
    // 2026-08-11: one transport-failed history GET turned an already-paid,
    // about-to-land reply into COMPLETION_UNKNOWN). Polls are read-only and
    // cannot re-spend; the deadline bounds in-budget retries and the final
    // post-deadline pass gets WAIT_FINAL_PASS_ATTEMPTS before the failure
    // surfaces as the wait's outcome. Operator aborts and untyped errors
    // are never swallowed.
    let finalPassAttempts = 0;
    for (;;) {
      if (waitSignalAborted(input.signal)) return { timedOut: true };
      const startedAfterDeadline = this.#now() >= deadline;
      let history: readonly MindsMessage[];
      try {
        history = await this.getHistory(input.alias, {
          limit: 50,
          ...(input.afterFingerprint === undefined
            ? {}
            : { after: input.afterFingerprint }),
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        });
      } catch (error) {
        if (
          waitSignalAborted(input.signal) ||
          !isRetryableWaitPollFailure(error)
        ) {
          throw error;
        }
        if (startedAfterDeadline) {
          finalPassAttempts += 1;
          if (finalPassAttempts >= WAIT_FINAL_PASS_ATTEMPTS) throw error;
        }
        await this.#sleep(REPLY_POLL_INTERVAL_MS);
        continue;
      }
      const reply = history.find((row) =>
        isMindReplyEvent(row, {
          alias: input.alias,
          ...(input.sentMessageText === undefined
            ? {}
            : { sentMessageText: input.sentMessageText }),
          ...(input.afterFingerprint === undefined
            ? {}
            : { afterFingerprint: input.afterFingerprint }),
        }),
      );
      if (reply !== undefined) return { timedOut: false, reply };
      if (startedAfterDeadline) return { timedOut: true };
      await this.#sleep(
        Math.min(REPLY_POLL_INTERVAL_MS, Math.max(0, deadline - this.#now())),
      );
    }
  }

  async getCognitionUsage(
    mindId: string,
    options: {
      readonly interval?: string;
      readonly startTime?: string;
      readonly endTime?: string;
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<unknown> {
    return this.#read(
      'usage',
      {
        mindId,
        ...(options.interval === undefined
          ? {}
          : { interval: options.interval }),
        ...(options.startTime === undefined
          ? {}
          : { startTime: options.startTime }),
        ...(options.endTime === undefined ? {} : { endTime: options.endTime }),
      },
      options.signal,
    );
  }

  async getHistory(
    alias: string,
    options: {
      readonly limit: number;
      readonly after?: string;
      readonly signal?: AbortSignal;
    },
  ): Promise<readonly MindsMessage[]> {
    const raw = await this.#read(
      'history',
      {
        alias,
        limit: options.limit,
        ...(options.after === undefined ? {} : { after: options.after }),
      },
      options.signal,
    );
    if (!Array.isArray(raw)) {
      throw new MindsApiError({
        status: 200,
        code: 'protocol_shape',
        message: 'Minds Broker history returned a non-array payload',
      });
    }
    return raw.map((row) =>
      sanitizeMindsMessageRecord(
        asMindsRecord(row, 'Broker messaging history row'),
      ),
    );
  }

  async #read(
    operation: MindsBrokerInvocation['operation'],
    arguments_: Readonly<Record<string, unknown>>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    assertNotAborted(signal);
    const result = await this.#invoke({
      operation,
      effect: 'read_only',
      arguments: arguments_,
      ...(signal === undefined ? {} : { signal }),
    });
    assertNotAborted(signal);
    return result.data;
  }

  async #execute(
    operation: 'conversation.create' | 'message.send',
    arguments_: Readonly<Record<string, unknown>>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    assertNotAborted(signal);
    const context = this.#context;
    if (context === null) throw authorizationMissing();
    if (
      typeof context.actionId !== 'string' ||
      !/^acn_[0-9a-f-]{36}$/u.test(context.actionId) ||
      typeof context.preparationId !== 'string' ||
      !/^mtp_[0-9a-f-]{36}$/u.test(context.preparationId)
    ) {
      throw durableAuthorizationMissing();
    }
    const result = await this.#invoke({
      operation,
      effect: 'external_effect',
      arguments: arguments_,
      authorization: {
        protocol: MINDS_BROKER_EXECUTION_PROTOCOL,
        actionId: context.actionId,
        preparationId: context.preparationId,
        interactionId: context.interactionId,
        workspaceId: context.workspaceId,
        task: context.task,
        requestSha256: context.requestSha256,
        egressPayloadSha256: context.egressApproval.payloadSha256,
        argumentsSha256: invocationArgumentsDigest(arguments_),
        approvedBy: context.egressApproval.approvedBy,
        approvedAt: context.egressApproval.approvedAt,
        expiresAt: context.egressApproval.expiresAt,
      },
      ...(signal === undefined ? {} : { signal }),
    });
    assertNotAborted(signal);
    return result.data;
  }
}
