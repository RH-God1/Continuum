/**
 * First-party HTTP transport for the Minds Builder API.
 *
 * Replaces the vendor client `@animocabrands/minds-client-lib@0.1.3`, whose
 * npm metadata is `UNLICENSED` (ADR-003). The wire facts implemented here —
 * base URL, auth header, endpoint paths, payload field names, retry/backoff
 * policy, SSE framing, and reply-detection rules — were extracted by local
 * audit of that client and confirmed against the live platform contract run
 * of 2026-08-06. The code is an independent implementation; no vendor source
 * is copied or redistributed.
 *
 * Deliberate divergences from the replaced client (both fail-closed):
 *  - `/credits` shape drift (no finite numeric `swarm`) raises a typed
 *    protocol error instead of silently coercing the balance to 0, so a true
 *    zero balance and a drifted payload are distinguishable (LIMITATIONS 7).
 *  - Mind detail payloads pass through unreshaped; Continuum reads only
 *    `mindId`/`isEnabled` and never the wallet/chain fields the vendor
 *    client rewrote.
 */

import type {
  MindsClientPort,
  MindsConversation,
  MindsMessage,
  MindsWaitOutcome,
} from './port.js';

export const MINDS_API_BASE_URL = 'https://api.build.hellominds.ai';
export const BUILDER_API_KEY_ENV = 'MINDS_BUILDER_API_KEY';
export const BUILDER_API_KEY_HEADER = 'X-Api-Key';

export interface BuilderMindSummary {
  readonly mindId: string;
  readonly isEnabled?: boolean;
}

/** Observed vendor retry cadence, kept so live behaviour does not change. */
const POST_CONFLICT_RETRY_DELAYS_MS = [200, 400, 800] as const;
const GET_BAD_GATEWAY_RETRY_DELAYS_MS = [300, 600] as const;
/**
 * Per-attempt ceiling for every plain JSON request. Without it a stalled
 * middlebox pins the one non-idempotent, Cognition-spending POST for as long
 * as undici's defaults allow, beyond the adapter's own reply deadline and
 * outside the operator's abort signal. The SSE leg has its own deadline.
 */
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_JSON_RESPONSE_BYTES = 4 * 1_024 * 1_024;
const MAX_ERROR_RESPONSE_BYTES = 64 * 1_024;
const MAX_SSE_BUFFER_BYTES = 1 * 1_024 * 1_024;
/**
 * One bounded same-request retry for idempotent GETs whose fetch itself
 * rejects (connection reset before or during the response). Observed live
 * 2026-08-07: the platform edge answered health-check GETs with immediate
 * ECONNRESET for minutes at a time while other processes reached the same
 * host. POST legs are deliberately excluded — a reset after the platform
 * accepted a message could double-send and double-spend.
 */
const GET_CONNECTION_RETRY_DELAY_MS = 250;
const HISTORY_PAGE_SIZE = 200;
const REPLY_POLL_INTERVAL_MS = 2_000;
const INTERNAL_MESSAGE_SUBJECT = '#moca#';

export class MindsApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(args: {
    readonly status: number;
    readonly code: string;
    readonly message: string;
  }) {
    super(args.message);
    this.name = 'MindsApiError';
    this.status = args.status;
    this.code = args.code;
  }
}

/**
 * Wait-loop poll resilience (live 2026-08-11): one history GET died at the
 * transport level 17 seconds before the paid reply landed, and the whole
 * in-band wait aborted into COMPLETION_UNKNOWN. Reply polls are read-only,
 * so repeating one can never re-spend, while abandoning the wait forfeits a
 * reply that is already paid for. Within the reply deadline every typed
 * Minds transport failure is therefore retried; only the operator's own
 * abort — or an untyped error, which signals a local bug rather than a
 * transport condition — surfaces immediately.
 */
/** Upstream statuses whose whole meaning is "ask again later". */
const RETRYABLE_WAIT_POLL_STATUSES = new Set([429, 502, 503, 504]);

export const isRetryableWaitPollFailure = (error: unknown): boolean => {
  if (!(error instanceof MindsApiError)) return false;
  if (error.code === 'aborted') return false;
  // status 0 means no HTTP answer was ever received — a reset, a dead
  // socket, a Broker that could not complete the round trip. Retrying is
  // the only way to learn the real outcome. Every verdict derived from a
  // response that DID arrive keeps that response's status, so deterministic
  // protocol-shape rejections (status 200) are excluded here: re-reading
  // cannot change them, and spinning on one would burn the entire paid wait
  // window before surfacing an error the old code raised in a second.
  return error.status === 0 || RETRYABLE_WAIT_POLL_STATUSES.has(error.status);
};

/**
 * Abort probe used inside wait loops. A helper (not a direct property read)
 * because an AbortSignal flips underneath `await` points and TypeScript's
 * control-flow narrowing would otherwise pin `aborted` to its loop-top value.
 */
export const waitSignalAborted = (
  signal: AbortSignal | undefined,
): boolean => signal?.aborted === true;

/**
 * After the deadline the mandatory final history pass gets this many
 * attempts before its failure surfaces as the wait's outcome. Bounded so a
 * dead transport cannot pin the wait forever once the reply budget is spent.
 */
export const WAIT_FINAL_PASS_ATTEMPTS = 3;

const RECOGNIZED_UPSTREAM_ERROR_CODES = new Set([
  'bad_alias',
  'conflict',
  'exists',
  'forbidden',
  'insufficient_credits',
  'invalid_request',
  'not_found',
  'rate_limit',
  'unauthorized',
  'validation_error',
]);
const UPSTREAM_ERROR_CODE_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u;

const safeErrorCode = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !UPSTREAM_ERROR_CODE_SHAPE.test(value)) {
    return undefined;
  }
  return RECOGNIZED_UPSTREAM_ERROR_CODES.has(value)
    ? value
    : 'unrecognized_upstream_code';
};

const boundedResponseText = async (
  response: Response,
  maximumBytes: number,
): Promise<string> => {
  const contentLength = response.headers.get('content-length');
  if (
    contentLength !== null &&
    /^[0-9]+$/u.test(contentLength) &&
    Number(contentLength) > maximumBytes
  ) {
    throw new MindsApiError({
      status: response.status,
      code: 'response_too_large',
      message: 'Minds response exceeded the local byte limit',
    });
  }
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        throw new MindsApiError({
          status: response.status,
          code: 'response_too_large',
          message: 'Minds response exceeded the local byte limit',
        });
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    try {
      await reader.cancel();
    } catch {
      // A body-limit verdict does not depend on transport teardown succeeding.
    }
  }
};

/**
 * Upstream bodies are untrusted and may reflect request headers. We extract
 * only a tightly bounded machine code; raw messages, bodies and headers are
 * never retained in the Error object or its stack.
 */
const errorFromResponse = (status: number, rawBody: string): MindsApiError => {
  let body: Record<string, unknown> = {};
  if (rawBody.length > 0) {
    try {
      const parsed: unknown = JSON.parse(rawBody);
      body =
        typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
    } catch {
      body = {};
    }
  }
  let code = 'http_error';
  const errorField = body['error'];
  if (typeof errorField === 'object' && errorField !== null) {
    const shaped = errorField as { type?: unknown; subType?: unknown };
    code = safeErrorCode(shaped.type) ?? safeErrorCode(shaped.subType) ?? code;
  } else {
    code = safeErrorCode(errorField) ?? code;
  }
  return new MindsApiError({
    status,
    code,
    message: `Minds request failed with HTTP ${String(status)}`,
  });
};

const humanIdFromBuilderApiKey = (builderApiKey: string): string | undefined => {
  const parts = builderApiKey.split('.');
  if (parts.length !== 3 || parts[1] === undefined) return undefined;
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8'),
    );
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return undefined;
    }
    const humanId = (parsed as Record<string, unknown>)['humanId'];
    return typeof humanId === 'string' && humanId.length > 0
      ? humanId
      : undefined;
  } catch {
    return undefined;
  }
};

const assertServerRuntime = (): void => {
  const runtime = globalThis as { window?: unknown };
  if (runtime.window !== undefined) {
    throw new Error('Minds HTTP client is server-only');
  }
};

export const asMindsRecord = (
  value: unknown,
  endpoint: string,
): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new MindsApiError({
      status: 200,
      code: 'protocol_shape',
      message: `Minds ${endpoint} violated the documented protocol shape (expected a JSON object)`,
    });
  }
  return value as Record<string, unknown>;
};

export const parseMindsConversation = (
  value: unknown,
  endpoint: string,
): MindsConversation => {
  const record = asMindsRecord(value, endpoint);
  const conversationId = record['conversationId'];
  if (typeof conversationId !== 'string' || conversationId.length === 0) {
    throw new MindsApiError({
      status: 200,
      code: 'protocol_shape',
      message: `Minds ${endpoint} violated the documented protocol shape (missing conversationId)`,
    });
  }
  const alias = record['alias'];
  const mindId = record['mindId'];
  return {
    conversationId,
    ...(typeof alias === 'string' || alias === null ? { alias } : {}),
    ...(typeof mindId === 'string' ? { mindId } : {}),
  };
};

export const sanitizeMindsMessageRecord = (
  raw: Record<string, unknown>,
): MindsMessage => {
  const next: Record<string, unknown> = { ...raw };
  if (
    (next['senderType'] === undefined || next['senderType'] === null) &&
    typeof raw['partyType'] === 'number'
  ) {
    next['senderType'] = raw['partyType'];
  }
  delete next['partyType'];
  if (next['subject'] === INTERNAL_MESSAGE_SUBJECT) {
    delete next['subject'];
  }
  return next as MindsMessage;
};

export const parseMindsCognitionBalance = (
  rawPayload: unknown,
): { readonly mindId: string; readonly cognition: number } => {
  if (
    typeof rawPayload !== 'object' ||
    rawPayload === null ||
    Array.isArray(rawPayload)
  ) {
    throw new MindsApiError({
      status: 200,
      code: 'credits_protocol_drift',
      message: 'Minds /credits protocol drift: payload is not a JSON object',
    });
  }
  const raw = rawPayload as Record<string, unknown>;
  const swarm = raw['swarm'];
  if (typeof swarm !== 'number' || !Number.isFinite(swarm)) {
    throw new MindsApiError({
      status: 200,
      code: 'credits_protocol_drift',
      message:
        'Minds /credits protocol drift: payload carries no finite numeric swarm field',
    });
  }
  return {
    mindId: String(raw['mindId'] ?? ''),
    cognition: swarm,
  };
};

interface ReplyDetectionContext {
  readonly alias?: string;
  readonly sentMessageText?: string;
  readonly afterFingerprint?: string;
}

/**
 * Reply detection, semantics identical to the audited vendor rules: the
 * adapter re-validates every candidate on its own, but which row this layer
 * surfaces must not change across the transport swap.
 */
export const isMindReplyEvent = (
  event: MindsMessage & { readonly senderName?: string | null },
  context: ReplyDetectionContext,
): boolean => {
  const text = event.messageText?.trim();
  if (text === undefined || text.length === 0) return false;
  if (
    context.sentMessageText !== undefined &&
    text === context.sentMessageText.trim()
  ) {
    return false;
  }
  if (
    context.alias !== undefined &&
    event.alias !== undefined &&
    event.alias !== context.alias
  ) {
    return false;
  }
  if (event.senderType === 1 || event.senderName === 'You') return false;
  if (context.afterFingerprint !== undefined) {
    if (
      typeof event.fingerprint !== 'string' ||
      event.fingerprint.length === 0 ||
      event.fingerprint <= context.afterFingerprint
    ) {
      return false;
    }
  }
  if (event.senderType === 0 || event.senderType === 2) return true;
  if (typeof event.mindId === 'string' && event.mindId.length > 0) return true;
  if (
    typeof event.senderName === 'string' &&
    event.senderName.length > 0 &&
    event.senderName !== 'You'
  ) {
    return true;
  }
  return false;
};

/** Parses one SSE frame (the text between blank-line separators). */
export const parseSseFrame = (frame: string): MindsMessage | null => {
  let data = '';
  for (const line of frame.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('data:')) {
      data += (data.length > 0 ? '\n' : '') + line.slice(5).trimStart();
    }
  }
  if (data.length === 0) return null;
  try {
    return sanitizeMindsMessageRecord(
      asMindsRecord(JSON.parse(data), 'SSE event'),
    );
  } catch {
    return null;
  }
};

export interface HttpMindsClientOptions {
  readonly builderApiKey: string;
  readonly fetchImpl?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
}

export class HttpMindsClient implements MindsClientPort {
  readonly #builderApiKey: string;
  readonly #baseUrl: string;
  readonly #fetchImpl: typeof fetch;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #now: () => number;

  constructor(options: HttpMindsClientOptions) {
    assertServerRuntime();
    const key = options.builderApiKey.trim();
    if (key.length === 0) {
      throw new Error('Minds builder API key must not be empty');
    }
    this.#builderApiKey = key;
    // The credential-bearing origin is compile-time fixed. Fetch injection is
    // sufficient for tests; a configurable base URL would turn a test seam
    // into a credential-exfiltration path for any future caller.
    this.#baseUrl = MINDS_API_BASE_URL;
    this.#fetchImpl =
      options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.#sleep =
      options.sleep ??
      ((ms: number) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms)));
    this.#now = options.now ?? (() => Date.now());
  }

  async listMinds(signal?: AbortSignal): Promise<readonly BuilderMindSummary[]> {
    const humanId = humanIdFromBuilderApiKey(this.#builderApiKey);
    if (humanId === undefined) {
      throw new MindsApiError({
        status: 400,
        code: 'missing_human_id',
        message: 'Minds account identity is unavailable from the configured credential',
      });
    }
    const raw = await this.#requestJson({
      path: `/v1/humans/${encodeURIComponent(humanId)}/minds`,
      retryBadGateway: true,
      ...(signal === undefined ? {} : { signal }),
    });
    if (!Array.isArray(raw)) {
      throw new MindsApiError({
        status: 200,
        code: 'protocol_shape',
        message:
          'Minds list violated the documented protocol shape (expected a JSON array)',
      });
    }
    return raw.map((item) => {
      const record = asMindsRecord(item, '/v1/humans/{humanId}/minds row');
      const mindId = record['mindId'];
      if (typeof mindId !== 'string' || mindId.length === 0) {
        throw new MindsApiError({
          status: 200,
          code: 'protocol_shape',
          message: 'Minds list row is missing mindId',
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
    const raw = await this.#requestJson({
      path: `/v1/minds/${encodeURIComponent(mindId)}`,
      retryBadGateway: true,
      ...(signal === undefined ? {} : { signal }),
    });
    return asMindsRecord(raw, '/v1/minds/{mindId}') as {
      readonly mindId: string;
      readonly isEnabled?: boolean;
    };
  }

  async getCognitionBalance(
    mindId: string,
    signal?: AbortSignal,
  ): Promise<{ readonly mindId: string; readonly cognition: number }> {
    const rawPayload = await this.#requestJson({
      path: `/v1/minds/${encodeURIComponent(mindId)}/credits`,
      retryBadGateway: true,
      ...(signal === undefined ? {} : { signal }),
    });
    // The vendor client silently coerced shape drift to 0. Keep the shared
    // parser fail-closed so the direct and Broker transports cannot disagree.
    return parseMindsCognitionBalance(rawPayload);
  }

  async ensureConversation(
    alias: string,
    mindId: string,
    signal?: AbortSignal,
  ): Promise<MindsConversation> {
    try {
      const created = await this.#requestJson({
        path: '/v1/messaging/conversation',
        method: 'POST',
        body: { alias, mindId },
        ...(signal === undefined ? {} : { signal }),
      });
      return parseMindsConversation(created, '/v1/messaging/conversation');
    } catch (error) {
      if (
        !(error instanceof MindsApiError) ||
        (error.status !== 409 && error.status !== 400)
      ) {
        throw error;
      }
      const existing = parseMindsConversation(
        await this.#requestJson({
          path: `/v1/messaging/conversations/${encodeURIComponent(alias)}`,
          retryBadGateway: true,
          ...(signal === undefined ? {} : { signal }),
        }),
        '/v1/messaging/conversations/{alias}',
      );
      if (
        typeof existing.mindId === 'string' &&
        existing.mindId.length > 0 &&
        existing.mindId !== mindId
      ) {
        throw new MindsApiError({
          status: 409,
          code: 'alias_mind_mismatch',
          message: `Alias "${alias}" is bound to a different Mind.`,
        });
      }
      return existing;
    }
  }

  async getLatestHistoryFingerprint(
    alias: string,
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    // Live /histories returns rows newest-first (MINDS_PROTOCOL deviation 2)
    // while the retired vendor helper assumed oldest-first and returned the
    // OLDEST row's fingerprint. This scan is order-agnostic: the watermark is
    // the maximum fingerprint over every row seen, whichever way pages sort.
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
        const fingerprint =
          typeof row.fingerprint === 'string' && row.fingerprint.length > 0
            ? row.fingerprint
            : undefined;
        if (
          fingerprint !== undefined &&
          (latest === undefined || fingerprint > latest)
        ) {
          latest = fingerprint;
          advanced = true;
        }
      }
      if (page.length < HISTORY_PAGE_SIZE) break;
      // Without a strictly advancing watermark another page request would
      // loop forever on the same rows.
      if (!advanced || latest === undefined) break;
      after = latest;
    }
    return latest;
  }

  async sendMessage(input: {
    readonly alias: string;
    readonly messageText: string;
    readonly signal?: AbortSignal;
  }): Promise<Readonly<Record<string, unknown>>> {
    const raw = asMindsRecord(
      await this.#requestJson({
        path: '/v1/messaging/message',
        method: 'POST',
        body: { alias: input.alias, messageText: input.messageText },
        retryConflict: true,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      }),
      '/v1/messaging/message',
    );
    if (raw['subject'] === INTERNAL_MESSAGE_SUBJECT) {
      const { subject: _omit, ...rest } = raw;
      return rest;
    }
    return raw;
  }

  async waitForReply(input: {
    readonly alias: string;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
    readonly sentMessageText?: string;
    readonly afterFingerprint?: string;
  }): Promise<MindsWaitOutcome> {
    const context: ReplyDetectionContext = {
      alias: input.alias,
      ...(input.sentMessageText === undefined
        ? {}
        : { sentMessageText: input.sentMessageText }),
      ...(input.afterFingerprint === undefined
        ? {}
        : { afterFingerprint: input.afterFingerprint }),
    };
    const deadline = this.#now() + input.timeoutMs;
    const remaining = (): number => Math.max(0, deadline - this.#now());

    const streamed = await this.#waitOnEventStream(input, context, remaining);
    if (streamed !== null) return streamed;

    // The contract requires at least one history pass that STARTS strictly
    // after the deadline: a reply landing in the final sub-interval window
    // must still be adopted. The loop polls while budget remains, then runs
    // the post-deadline pass and gives up. A poll whose transport fails is
    // retried — in budget for as long as the deadline allows, after the
    // deadline WAIT_FINAL_PASS_ATTEMPTS times — because the paid request is
    // already in flight and abandoning the wait forfeits its reply.
    let finalPassAttempts = 0;
    for (;;) {
      if (waitSignalAborted(input.signal)) return { timedOut: true };
      const startedAfterDeadline = remaining() <= 0;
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
      for (const row of history) {
        if (isMindReplyEvent(row, context)) {
          return { timedOut: false, reply: row };
        }
      }
      if (startedAfterDeadline) return { timedOut: true };
      if (remaining() > 0) {
        await this.#sleep(Math.min(REPLY_POLL_INTERVAL_MS, remaining()));
      }
    }
  }

  /**
   * Read-only usage rows for Step 12 billing reconciliation. Not part of
   * MindsClientPort — the adapter's invocation path never consults usage;
   * only the reconcile flow does. The report layer projects a small field
   * allowlist and a payload fingerprint; it must never print this raw value.
   */
  async getCognitionUsage(
    mindId: string,
    options: {
      readonly interval?: string;
      readonly startTime?: string;
      readonly endTime?: string;
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<unknown> {
    return this.#requestJson({
      path: `/v1/minds/${encodeURIComponent(mindId)}/cognition/usage`,
      query: {
        ...(options.interval === undefined ? {} : { interval: options.interval }),
        ...(options.startTime === undefined
          ? {}
          : { startTime: options.startTime }),
        ...(options.endTime === undefined ? {} : { endTime: options.endTime }),
      },
      retryBadGateway: true,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  }

  async getHistory(
    alias: string,
    options: {
      readonly limit: number;
      readonly after?: string;
      readonly signal?: AbortSignal;
    },
  ): Promise<readonly MindsMessage[]> {
    const raw = await this.#requestJson({
      path: `/v1/messaging/histories/${encodeURIComponent(alias)}`,
      query: {
        limit: options.limit,
        ...(options.after === undefined ? {} : { after: options.after }),
      },
      retryBadGateway: true,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!Array.isArray(raw)) {
      throw new MindsApiError({
        status: 200,
        code: 'protocol_shape',
        message:
          'Minds /v1/messaging/histories violated the documented protocol shape (expected a JSON array)',
      });
    }
    return raw.map((row) =>
      sanitizeMindsMessageRecord(
        asMindsRecord(row, '/v1/messaging/histories row'),
      ),
    );
  }

  /**
   * SSE leg of waitForReply. Returns the reply when one is detected on the
   * stream, or null when the stream ends, errors, or the deadline passes —
   * the caller then falls back to history polling, which is also what makes
   * the outcome recoverable after transient stream drops (LIMITATIONS 7).
   */
  async #waitOnEventStream(
    input: {
      readonly alias: string;
      readonly timeoutMs: number;
      readonly signal?: AbortSignal;
    },
    context: ReplyDetectionContext,
    remaining: () => number,
  ): Promise<MindsWaitOutcome | null> {
    const timeoutSignal = AbortSignal.timeout(input.timeoutMs);
    const signal =
      input.signal === undefined
        ? timeoutSignal
        : AbortSignal.any([input.signal, timeoutSignal]);
    const url = new URL(`${this.#baseUrl}/v1/messaging/events`);
    url.searchParams.set('alias', input.alias);
    let response: Response;
    try {
      response = await this.#fetchImpl(url.toString(), {
        method: 'GET',
        // A redirect could replay a paid POST on another origin and forward
        // X-Api-Key. Host changes are configuration changes, never an
        // upstream-controlled transport decision.
        redirect: 'error',
        headers: {
          Accept: 'text/event-stream',
          [BUILDER_API_KEY_HEADER]: this.#builderApiKey,
        },
        signal,
      });
    } catch {
      return null;
    }
    if (!response.ok || response.body === null) {
      return null;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // SSE permits CRLF line endings; normalising keeps the '\n\n' frame
        // scan correct even when separators arrive as '\r\n\r\n' or split
        // across chunks.
        buffer = buffer.replace(/\r\n/gu, '\n');
        if (Buffer.byteLength(buffer, 'utf8') > MAX_SSE_BUFFER_BYTES) {
          return null;
        }
        let separatorIndex: number;
        while ((separatorIndex = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, separatorIndex);
          buffer = buffer.slice(separatorIndex + 2);
          const event = parseSseFrame(frame);
          if (event !== null && isMindReplyEvent(event, context)) {
            return { timedOut: false, reply: event };
          }
        }
        if (remaining() <= 0) break;
      }
    } catch {
      return null;
    } finally {
      try {
        await reader.cancel();
      } catch {
        // Stream teardown failure is not an outcome; polling takes over.
      }
    }
    return null;
  }

  async #requestJson(request: {
    readonly path: string;
    readonly method?: 'GET' | 'POST';
    readonly body?: unknown;
    readonly query?: Readonly<Record<string, string | number | undefined>>;
    readonly signal?: AbortSignal;
    readonly retryConflict?: boolean;
    readonly retryBadGateway?: boolean;
  }): Promise<unknown> {
    const url = new URL(`${this.#baseUrl}${request.path}`);
    for (const [key, value] of Object.entries(request.query ?? {})) {
      if (value === undefined) continue;
      url.searchParams.set(key, String(value));
    }
    const method = request.method ?? 'GET';
    const headers: Record<string, string> = {
      Accept: 'application/json',
      [BUILDER_API_KEY_HEADER]: this.#builderApiKey,
    };
    const body =
      request.body === undefined ? undefined : JSON.stringify(request.body);
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const retryDelays: readonly number[] =
      request.retryConflict === true
        ? POST_CONFLICT_RETRY_DELAYS_MS
        : request.retryBadGateway === true
          ? GET_BAD_GATEWAY_RETRY_DELAYS_MS
          : [];

    let lastError: MindsApiError | undefined;
    let getConnectionRetryUsed = false;
    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      let response: Response;
      const attemptTimeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const attemptSignal =
        request.signal === undefined
          ? attemptTimeout
          : AbortSignal.any([request.signal, attemptTimeout]);
      try {
        response = await this.#fetchImpl(url.toString(), {
          method,
          redirect: 'error',
          headers,
          ...(body === undefined ? {} : { body }),
          signal: attemptSignal,
        });
      } catch (error) {
        const aborted =
          request.signal?.aborted === true ||
          (error instanceof Error &&
            (error.name === 'AbortError' || /aborted/iu.test(error.message)));
        if (!aborted && method === 'GET' && !getConnectionRetryUsed) {
          getConnectionRetryUsed = true;
          await this.#sleep(GET_CONNECTION_RETRY_DELAY_MS);
          // Re-run the same attempt slot with a fresh timeout signal.
          attempt -= 1;
          continue;
        }
        throw new MindsApiError({
          status: 0,
          code: aborted ? 'aborted' : 'network_error',
          message: aborted
            ? 'Minds request was aborted'
            : 'Minds network request failed',
        });
      }
      // A connection dropped mid-body must stay inside the typed taxonomy:
      // raw undici rejections here would bypass both retry classification
      // and the UPSTREAM/NETWORK error mapping upstream.
      if (response.ok) {
        if (response.status === 204) return undefined;
        const contentType = response.headers.get('content-type') ?? '';
        try {
          const responseText = await boundedResponseText(
            response,
            MAX_JSON_RESPONSE_BYTES,
          );
          if (contentType.includes('application/json')) {
            return JSON.parse(responseText) as unknown;
          }
          return responseText;
        } catch (error) {
          if (error instanceof MindsApiError) throw error;
          throw new MindsApiError({
            status: 0,
            code: 'network_error',
            message: 'Minds response body could not be read',
          });
        }
      }
      let errorBody: string;
      try {
        errorBody = await boundedResponseText(response, MAX_ERROR_RESPONSE_BYTES);
      } catch (error) {
        if (error instanceof MindsApiError) throw error;
        errorBody = '';
      }
      lastError = errorFromResponse(response.status, errorBody);
      const retriable =
        (response.status === 409 && request.retryConflict === true) ||
        (response.status === 502 && request.retryBadGateway === true);
      const delay = retryDelays[attempt];
      if (!retriable || delay === undefined) break;
      await this.#sleep(delay);
    }
    throw (
      lastError ??
      new MindsApiError({ status: 0, code: 'unknown_error', message: 'Request failed' })
    );
  }
}

export const createMindsClientFromEnvironment = (
  environment: Readonly<Record<string, string | undefined>> = process.env,
): HttpMindsClient => {
  assertServerRuntime();
  const builderApiKey = environment[BUILDER_API_KEY_ENV]?.trim();
  if (builderApiKey === undefined || builderApiKey.length === 0) {
    throw new Error(`${BUILDER_API_KEY_ENV} is not configured`);
  }
  // Trimmed because whitespace is never valid in a key, and a trailing
  // newline smuggled in by shell-config quoting produces an invalid HTTP
  // header far from its cause (observed live: a multi-line .zshrc export).
  return new HttpMindsClient({ builderApiKey });
};
