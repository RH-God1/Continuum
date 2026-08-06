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

/** Observed vendor retry cadence, kept so live behaviour does not change. */
const POST_CONFLICT_RETRY_DELAYS_MS = [200, 400, 800] as const;
const GET_BAD_GATEWAY_RETRY_DELAYS_MS = [300, 600] as const;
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

const errorFromResponse = (status: number, rawBody: string): MindsApiError => {
  let body: Record<string, unknown> = {};
  if (rawBody.length > 0) {
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      body = { message: rawBody.slice(0, 500) };
    }
  }
  let code = 'http_error';
  let message = `HTTP ${String(status)}`;
  const errorField = body['error'];
  if (typeof errorField === 'object' && errorField !== null) {
    const shaped = errorField as { type?: unknown; subType?: unknown; message?: unknown };
    if (typeof shaped.type === 'string') code = shaped.type;
    else if (typeof shaped.subType === 'string') code = shaped.subType;
    if (typeof shaped.message === 'string') message = shaped.message;
  } else if (typeof errorField === 'string') {
    code = errorField;
  }
  if (typeof body['message'] === 'string') message = body['message'];
  return new MindsApiError({ status, code, message });
};

const assertServerRuntime = (): void => {
  const runtime = globalThis as { window?: unknown };
  if (runtime.window !== undefined) {
    throw new Error('Minds HTTP client is server-only');
  }
};

const asRecord = (value: unknown, endpoint: string): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new MindsApiError({
      status: 200,
      code: 'protocol_shape',
      message: `Minds ${endpoint} violated the documented protocol shape (expected a JSON object)`,
    });
  }
  return value as Record<string, unknown>;
};

const asConversation = (value: unknown, endpoint: string): MindsConversation => {
  const record = asRecord(value, endpoint);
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

const sanitizeMessageRecord = (raw: Record<string, unknown>): MindsMessage => {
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
    return sanitizeMessageRecord(asRecord(JSON.parse(data), 'SSE event'));
  } catch {
    return null;
  }
};

export interface HttpMindsClientOptions {
  readonly builderApiKey: string;
  readonly baseUrl?: string;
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
    this.#baseUrl = (options.baseUrl ?? MINDS_API_BASE_URL).replace(/\/$/u, '');
    this.#fetchImpl =
      options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.#sleep =
      options.sleep ??
      ((ms: number) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms)));
    this.#now = options.now ?? (() => Date.now());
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
    return asRecord(raw, '/v1/minds/{mindId}') as {
      readonly mindId: string;
      readonly isEnabled?: boolean;
    };
  }

  async getCognitionBalance(
    mindId: string,
    signal?: AbortSignal,
  ): Promise<{ readonly mindId: string; readonly cognition: number }> {
    const raw = asRecord(
      await this.#requestJson({
        path: `/v1/minds/${encodeURIComponent(mindId)}/credits`,
        retryBadGateway: true,
        ...(signal === undefined ? {} : { signal }),
      }),
      '/v1/minds/{mindId}/credits',
    );
    const swarm = raw['swarm'];
    if (typeof swarm !== 'number' || !Number.isFinite(swarm)) {
      // The vendor client silently coerced this drift to a balance of 0;
      // Continuum instead refuses, so "genuinely 0" stays distinguishable
      // from "the payload no longer carries a numeric swarm field".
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
  }

  async ensureConversation(
    alias: string,
    mindId: string,
  ): Promise<MindsConversation> {
    try {
      const created = await this.#requestJson({
        path: '/v1/messaging/conversation',
        method: 'POST',
        body: { alias, mindId },
      });
      return asConversation(created, '/v1/messaging/conversation');
    } catch (error) {
      if (
        !(error instanceof MindsApiError) ||
        (error.status !== 409 && error.status !== 400)
      ) {
        throw error;
      }
      const existing = asConversation(
        await this.#requestJson({
          path: `/v1/messaging/conversations/${encodeURIComponent(alias)}`,
          retryBadGateway: true,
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
    let after: string | undefined;
    let latest: string | undefined;
    for (;;) {
      const page = await this.getHistory(alias, {
        limit: HISTORY_PAGE_SIZE,
        ...(after === undefined ? {} : { after }),
        ...(signal === undefined ? {} : { signal }),
      });
      if (page.length === 0) break;
      latest = page[page.length - 1]?.fingerprint;
      if (page.length < HISTORY_PAGE_SIZE || latest === undefined) break;
      after = latest;
    }
    return latest;
  }

  async sendMessage(input: {
    readonly alias: string;
    readonly messageText: string;
  }): Promise<Readonly<Record<string, unknown>>> {
    const raw = asRecord(
      await this.#requestJson({
        path: '/v1/messaging/message',
        method: 'POST',
        body: { alias: input.alias, messageText: input.messageText },
        retryConflict: true,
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

    let historyPasses = 0;
    while (remaining() > 0 || historyPasses === 0) {
      if (input.signal?.aborted === true) return { timedOut: true };
      historyPasses += 1;
      const history = await this.getHistory(input.alias, {
        limit: 50,
        ...(input.afterFingerprint === undefined
          ? {}
          : { after: input.afterFingerprint }),
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
      for (const row of history) {
        if (isMindReplyEvent(row, context)) {
          return { timedOut: false, reply: row };
        }
      }
      if (remaining() <= 0) break;
      await this.#sleep(Math.min(REPLY_POLL_INTERVAL_MS, remaining()));
    }
    return { timedOut: true };
  }

  /**
   * Read-only usage rows for Step 12 billing reconciliation. Not part of
   * MindsClientPort — the adapter's invocation path never consults usage;
   * only the reconcile flow does, and it passes the payload through
   * unreshaped because the report layer owns interpretation.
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
      sanitizeMessageRecord(asRecord(row, '/v1/messaging/histories row')),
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
    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      let response: Response;
      try {
        response = await this.#fetchImpl(url.toString(), {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
          ...(request.signal === undefined ? {} : { signal: request.signal }),
        });
      } catch (error) {
        throw new MindsApiError({
          status: 0,
          code: 'network_error',
          message: `Network error: ${
            error instanceof Error ? error.message : String(error)
          }`,
        });
      }
      if (response.ok) {
        if (response.status === 204) return undefined;
        const contentType = response.headers.get('content-type') ?? '';
        if (contentType.includes('application/json')) return response.json();
        return response.text();
      }
      lastError = errorFromResponse(response.status, await response.text());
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
