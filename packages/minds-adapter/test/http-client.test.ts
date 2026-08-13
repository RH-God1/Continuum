import { describe, expect, it } from 'vitest';

import {
  BUILDER_API_KEY_HEADER,
  HttpMindsClient,
  MindsApiError,
  isMindReplyEvent,
  parseSseFrame,
  type HttpMindsClientOptions,
} from '../src/index.js';

interface RecordedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string | undefined;
  readonly redirect: RequestRedirect | undefined;
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const textResponse = (body: string, status: number): Response =>
  new Response(body, { status, headers: { 'content-type': 'text/plain' } });

const sseResponse = (chunks: readonly string[], status = 200): Response => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'content-type': 'text/event-stream' },
  });
};

/** Deterministic time: sleeping advances the clock, nothing else does. */
class FakeTime {
  #nowMs = 0;
  readonly sleeps: number[] = [];

  readonly now = (): number => this.#nowMs;

  readonly sleep = (ms: number): Promise<void> => {
    this.sleeps.push(ms);
    this.#nowMs += ms;
    return Promise.resolve();
  };
}

class ScriptedFetch {
  readonly requests: RecordedRequest[] = [];
  readonly #queue: Array<Response | Error>;

  constructor(script: ReadonlyArray<Response | Error>) {
    this.#queue = [...script];
  }

  readonly fetch = (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    this.requests.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers: { ...((init?.headers ?? {}) as Record<string, string>) },
      body: typeof init?.body === 'string' ? init.body : undefined,
      redirect: init?.redirect,
    });
    const next = this.#queue.shift();
    if (next === undefined) {
      throw new Error(`ScriptedFetch exhausted at request ${String(this.requests.length)}`);
    }
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve(next);
  };
}

const client = (
  script: ReadonlyArray<Response | Error>,
  overrides: Partial<HttpMindsClientOptions> = {},
): { readonly port: HttpMindsClient; readonly scripted: ScriptedFetch; readonly time: FakeTime } => {
  const scripted = new ScriptedFetch(script);
  const time = new FakeTime();
  const port = new HttpMindsClient({
    builderApiKey: 'test-key-1',
    fetchImpl: scripted.fetch as typeof fetch,
    sleep: time.sleep,
    now: time.now,
    ...overrides,
  });
  return { port, scripted, time };
};

const MIND_ID = '11111111-1111-4111-8111-111111111111';
const HUMAN_ID = '22222222-2222-4222-8222-222222222222';
const builderKeyForHuman = (humanId: string): string =>
  [
    Buffer.from('{}').toString('base64url'),
    Buffer.from(JSON.stringify({ humanId })).toString('base64url'),
    'test-signature',
  ].join('.');

describe('request shape and authentication', () => {
  it('sends the trimmed key in X-Api-Key with a JSON Accept header', async () => {
    const { port, scripted } = client([jsonResponse({ mindId: MIND_ID })], {
      builderApiKey: '  padded-key\n',
    });
    await port.getMind(MIND_ID);
    const request = scripted.requests[0];
    expect(request?.url).toBe(
      `https://api.build.hellominds.ai/v1/minds/${MIND_ID}`,
    );
    expect(request?.headers[BUILDER_API_KEY_HEADER]).toBe('padded-key');
    expect(request?.headers['Accept']).toBe('application/json');
    expect(request?.method).toBe('GET');
    expect(request?.redirect).toBe('error');
  });

  it('refuses an empty key at construction', () => {
    expect(
      () => new HttpMindsClient({ builderApiKey: '   ' }),
    ).toThrow(/must not be empty/u);
  });

  it('URL-encodes path parameters', async () => {
    const { port, scripted } = client([jsonResponse([])]);
    await port.getHistory('alias/with?chars', { limit: 5 });
    expect(scripted.requests[0]?.url).toBe(
      'https://api.build.hellominds.ai/v1/messaging/histories/alias%2Fwith%3Fchars?limit=5',
    );
  });

  it('lists the configured account Minds with a GET and returns only safe summary fields', async () => {
    const { port, scripted } = client(
      [
        jsonResponse([
          {
            mindId: MIND_ID,
            isEnabled: true,
            name: 'not retained by the read-only health boundary',
            walletAddress: 'not retained',
          },
        ]),
      ],
      { builderApiKey: builderKeyForHuman(HUMAN_ID) },
    );
    await expect(port.listMinds()).resolves.toEqual([
      { mindId: MIND_ID, isEnabled: true },
    ]);
    expect(scripted.requests).toHaveLength(1);
    expect(scripted.requests[0]?.method).toBe('GET');
    expect(scripted.requests[0]?.url).toBe(
      `https://api.build.hellominds.ai/v1/humans/${HUMAN_ID}/minds`,
    );
    expect(scripted.requests[0]?.body).toBeUndefined();
  });

  it('fails closed when list identity cannot be resolved from the credential', async () => {
    const { port, scripted } = client([], { builderApiKey: 'opaque-test-key' });
    await expect(port.listMinds()).rejects.toMatchObject({
      code: 'missing_human_id',
      status: 400,
    });
    expect(scripted.requests).toHaveLength(0);
  });
});

describe('error surfaces', () => {
  it('maps only a bounded structured error code and discards upstream text', async () => {
    const { port } = client([
      jsonResponse({ error: { type: 'not_found', message: 'Mind missing' } }, 404),
    ]);
    const failure = await port.getMind(MIND_ID).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MindsApiError);
    expect((failure as MindsApiError).status).toBe(404);
    expect((failure as MindsApiError).code).toBe('not_found');
    expect((failure as MindsApiError).message).toBe(
      'Minds request failed with HTTP 404',
    );
  });

  it('maps safe string error fields without retaining top-level messages', async () => {
    const { port } = client([
      jsonResponse({ error: 'bad_alias', message: 'Alias rejected' }, 422),
    ]);
    const failure = await port.getMind(MIND_ID).catch((error: unknown) => error);
    expect((failure as MindsApiError).code).toBe('bad_alias');
    expect((failure as MindsApiError).message).toBe(
      'Minds request failed with HTTP 422',
    );
  });

  it('never exposes a merely well-shaped upstream string as a local error code', async () => {
    const canary = 'sk-live-CANARY0123456789abcdefXYZ';
    const { port } = client([jsonResponse({ error: canary }, 500)]);
    const failure = await port.getMind(MIND_ID).catch((error: unknown) => error);
    expect((failure as MindsApiError).code).toBe(
      'unrecognized_upstream_code',
    );
    expect(JSON.stringify(failure)).not.toContain(canary);
    expect(String(failure)).not.toContain(canary);
  });

  it('never retains non-JSON error bodies', async () => {
    const { port } = client([textResponse('gateway exploded', 500)]);
    const failure = await port.getMind(MIND_ID).catch((error: unknown) => error);
    expect((failure as MindsApiError).status).toBe(500);
    expect((failure as MindsApiError).code).toBe('http_error');
    expect((failure as MindsApiError).message).toBe(
      'Minds request failed with HTTP 500',
    );
  });

  it('wraps transport rejections without retaining their original text', async () => {
    // Two scripted rejections: the transport's single idempotent-GET
    // connection retry must also fail before the typed error surfaces.
    const { port, scripted } = client([
      new TypeError('fetch failed'),
      new TypeError('fetch failed'),
    ]);
    const failure = await port.getMind(MIND_ID).catch((error: unknown) => error);
    expect((failure as MindsApiError).status).toBe(0);
    expect((failure as MindsApiError).code).toBe('network_error');
    expect((failure as MindsApiError).message).toBe(
      'Minds network request failed',
    );
    expect(scripted.requests).toHaveLength(2);
  });

  it('preserves abort wording so the adapter can classify ABORTED', async () => {
    const { port } = client([new Error('This operation was aborted')]);
    const failure = await port.getMind(MIND_ID).catch((error: unknown) => error);
    expect((failure as MindsApiError).code).toBe('aborted');
    expect((failure as MindsApiError).message).toMatch(/aborted/iu);
  });

  it('does not retain reflected credentials, header names, or raw causes in errors', async () => {
    const secretSentinel = 'test-only-secret-sentinel';
    const reflected = client(
      [
        jsonResponse(
          {
            error: {
              type: `X-Api-Key:${secretSentinel}`,
              message: `X-Api-Key: ${secretSentinel}`,
            },
            message: secretSentinel,
          },
          401,
        ),
      ],
      { builderApiKey: secretSentinel },
    );
    let failure!: MindsApiError;
    try {
      await reflected.port.getMind(MIND_ID);
      throw new Error('expected reflected response to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(MindsApiError);
      failure = error as MindsApiError;
    }
    const inspectable = [
      failure.message,
      failure.stack ?? '',
      failure.code,
      ...Object.getOwnPropertyNames(failure),
    ].join('\n');
    expect(inspectable).not.toContain(secretSentinel);
    expect(inspectable).not.toContain(BUILDER_API_KEY_HEADER);
    expect(failure.code).toBe('http_error');
    expect('cause' in failure).toBe(false);
  });
});

describe('response byte limits', () => {
  it('rejects an oversized successful JSON body before parsing it', async () => {
    const oversized = JSON.stringify({ payload: 'x'.repeat(4 * 1_024 * 1_024) });
    const { port } = client([
      new Response(oversized, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ]);
    await expect(port.getMind(MIND_ID)).rejects.toMatchObject({
      code: 'response_too_large',
      status: 200,
    });
  });

  it('rejects an oversized error body without retaining its content', async () => {
    const sentinel = 'oversized-sensitive-upstream-body';
    const { port } = client([
      textResponse(`${sentinel}${'x'.repeat(64 * 1_024)}`, 500),
    ]);
    const failure = await port.getMind(MIND_ID).catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: 'response_too_large', status: 500 });
    expect(String(failure)).not.toContain(sentinel);
  });
});

describe('retry policy', () => {
  it('retries GET on 502 with the audited backoff and then succeeds', async () => {
    const { port, scripted, time } = client([
      textResponse('bad gateway', 502),
      textResponse('bad gateway', 502),
      jsonResponse({ mindId: MIND_ID, isEnabled: true }),
    ]);
    const mind = await port.getMind(MIND_ID);
    expect(mind.isEnabled).toBe(true);
    expect(scripted.requests).toHaveLength(3);
    expect(time.sleeps).toEqual([300, 600]);
  });

  it('gives up GET 502 after two retries', async () => {
    const { port, scripted } = client([
      textResponse('bad gateway', 502),
      textResponse('bad gateway', 502),
      textResponse('bad gateway', 502),
    ]);
    const failure = await port.getMind(MIND_ID).catch((error: unknown) => error);
    expect((failure as MindsApiError).status).toBe(502);
    expect(scripted.requests).toHaveLength(3);
  });

  it('retries a connection-level GET failure once and then succeeds', async () => {
    const { port, scripted, time } = client([
      new TypeError('fetch failed'),
      jsonResponse({ mindId: MIND_ID, isEnabled: true }),
    ]);
    const mind = await port.getMind(MIND_ID);
    expect(mind.isEnabled).toBe(true);
    expect(scripted.requests).toHaveLength(2);
    expect(time.sleeps).toEqual([250]);
  });

  it('never retries a POST whose connection failed', async () => {
    const { port, scripted, time } = client([new TypeError('fetch failed')]);
    const failure = await port
      .sendMessage({ alias: 'a', messageText: 'x' })
      .catch((error: unknown) => error);
    expect((failure as MindsApiError).code).toBe('network_error');
    expect(scripted.requests).toHaveLength(1);
    expect(time.sleeps).toEqual([]);
  });

  it('a caller abort is never retried', async () => {
    const { port, scripted } = client([new Error('This operation was aborted')]);
    const failure = await port.getMind(MIND_ID).catch((error: unknown) => error);
    expect((failure as MindsApiError).code).toBe('aborted');
    expect(scripted.requests).toHaveLength(1);
  });

  it('never retries a non-idempotent message POST on 409 or 502', async () => {
    const conflict = jsonResponse({ error: { type: 'conflict' } }, 409);
    const ok = jsonResponse({ alias: 'a', messageText: 'x' });
    const first = client([conflict, ok]);
    const conflictFailure = await first.port
      .sendMessage({ alias: 'a', messageText: 'x' })
      .catch((error: unknown) => error);
    expect((conflictFailure as MindsApiError).status).toBe(409);
    expect(first.scripted.requests).toHaveLength(1);
    expect(first.time.sleeps).toEqual([]);

    const second = client([textResponse('bad gateway', 502)]);
    const failure = await second.port
      .sendMessage({ alias: 'a', messageText: 'x' })
      .catch((error: unknown) => error);
    expect((failure as MindsApiError).status).toBe(502);
    expect(second.scripted.requests).toHaveLength(1);
    expect(second.time.sleeps).toEqual([]);
  });
});

describe('cognition balance protocol', () => {
  it('returns the finite swarm number, including a true zero', async () => {
    const { port } = client([
      jsonResponse({ mindId: MIND_ID, swarm: 12.75 }),
      jsonResponse({ mindId: MIND_ID, swarm: 0 }),
    ]);
    expect((await port.getCognitionBalance(MIND_ID)).cognition).toBe(12.75);
    expect((await port.getCognitionBalance(MIND_ID)).cognition).toBe(0);
  });

  it('fails typed on shape drift instead of coercing to zero', async () => {
    const { port } = client([
      jsonResponse({ mindId: MIND_ID, swarm: '3' }),
      jsonResponse({ mindId: MIND_ID }),
    ]);
    for (let index = 0; index < 2; index += 1) {
      const failure = await port
        .getCognitionBalance(MIND_ID)
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(MindsApiError);
      expect((failure as MindsApiError).code).toBe('credits_protocol_drift');
      expect((failure as MindsApiError).message).toMatch(/protocol drift/u);
    }
  });

  it('coerces a missing mindId to an empty string so callers fail closed on mismatch', async () => {
    const { port } = client([jsonResponse({ swarm: 1 })]);
    expect((await port.getCognitionBalance(MIND_ID)).mindId).toBe('');
  });
});

describe('conversation management', () => {
  it('returns the created conversation directly', async () => {
    const { port, scripted } = client([
      jsonResponse({ conversationId: 'c1', alias: 'a', mindId: MIND_ID }),
    ]);
    const conversation = await port.ensureConversation('a', MIND_ID);
    expect(conversation.conversationId).toBe('c1');
    expect(scripted.requests[0]?.method).toBe('POST');
    expect(JSON.parse(scripted.requests[0]?.body ?? '{}')).toEqual({
      alias: 'a',
      mindId: MIND_ID,
    });
  });

  it('falls back to the existing conversation on 409/400 when the Mind matches', async () => {
    for (const status of [409, 400]) {
      const { port, scripted } = client([
        jsonResponse({ error: { type: 'exists' } }, status),
        jsonResponse({ conversationId: 'c1', alias: 'a', mindId: MIND_ID }),
      ]);
      const conversation = await port.ensureConversation('a', MIND_ID);
      expect(conversation.conversationId).toBe('c1');
      expect(scripted.requests[1]?.url).toContain('/v1/messaging/conversations/a');
    }
  });

  it('refuses an alias bound to a different Mind', async () => {
    const { port } = client([
      jsonResponse({ error: { type: 'exists' } }, 409),
      jsonResponse({ conversationId: 'c1', alias: 'a', mindId: 'other-mind' }),
    ]);
    const failure = await port
      .ensureConversation('a', MIND_ID)
      .catch((error: unknown) => error);
    expect((failure as MindsApiError).code).toBe('alias_mind_mismatch');
    expect((failure as MindsApiError).status).toBe(409);
  });

  it('rethrows non-conflict creation failures without a lookup', async () => {
    const { port, scripted } = client([textResponse('down', 500)]);
    const failure = await port
      .ensureConversation('a', MIND_ID)
      .catch((error: unknown) => error);
    expect((failure as MindsApiError).status).toBe(500);
    expect(scripted.requests).toHaveLength(1);
  });
});

describe('message sanitisation', () => {
  it('strips the internal subject from send receipts and keeps real subjects', async () => {
    const { port } = client([
      jsonResponse({ alias: 'a', subject: '#moca#', delivered: true }),
      jsonResponse({ alias: 'a', subject: 'greeting' }),
    ]);
    expect(await port.sendMessage({ alias: 'a', messageText: 'x' })).toEqual({
      alias: 'a',
      delivered: true,
    });
    expect(await port.sendMessage({ alias: 'a', messageText: 'x' })).toEqual({
      alias: 'a',
      subject: 'greeting',
    });
  });

  it('normalises history rows: partyType becomes senderType, internal subject drops', async () => {
    const { port, scripted } = client([
      jsonResponse([
        { messageText: 'hi', partyType: 2, fingerprint: 'f2', subject: '#moca#' },
        { messageText: 'ho', senderType: 1, fingerprint: 'f3' },
      ]),
    ]);
    const rows = await port.getHistory('a', { limit: 50, after: 'f1' });
    expect(rows[0]).toEqual({ messageText: 'hi', senderType: 2, fingerprint: 'f2' });
    expect(rows[1]?.senderType).toBe(1);
    expect(scripted.requests[0]?.url).toContain('limit=50');
    expect(scripted.requests[0]?.url).toContain('after=f1');
  });

  it('rejects a non-array history payload', async () => {
    const { port } = client([jsonResponse({ rows: [] })]);
    const failure = await port
      .getHistory('a', { limit: 5 })
      .catch((error: unknown) => error);
    expect((failure as MindsApiError).code).toBe('protocol_shape');
  });
});

describe('cognition usage (reconciliation read)', () => {
  it('queries the usage endpoint with window parameters for downstream projection', async () => {
    const { port, scripted } = client([
      jsonResponse({ data: [{ interval: 'day', total: 3 }] }),
    ]);
    const usage = await port.getCognitionUsage(MIND_ID, {
      interval: 'day',
      startTime: '2026-08-01T00:00:00.000Z',
      endTime: '2026-08-06T00:00:00.000Z',
    });
    expect(usage).toEqual({ data: [{ interval: 'day', total: 3 }] });
    const url = scripted.requests[0]?.url ?? '';
    expect(url).toContain(`/v1/minds/${MIND_ID}/cognition/usage`);
    expect(url).toContain('interval=day');
    expect(url).toContain('startTime=2026-08-01');
  });
});

describe('latest history fingerprint', () => {
  it('pages through full pages and returns the final fingerprint', async () => {
    const fullPage = Array.from({ length: 200 }, (_, index) => ({
      messageText: 'm',
      fingerprint: `f${String(index).padStart(3, '0')}`,
    }));
    const lastPage = [
      { messageText: 'm', fingerprint: 'f200' },
      { messageText: 'm', fingerprint: 'f201' },
    ];
    const { port, scripted } = client([
      jsonResponse(fullPage),
      jsonResponse(lastPage),
    ]);
    expect(await port.getLatestHistoryFingerprint('a')).toBe('f201');
    expect(scripted.requests[1]?.url).toContain('after=f199');
  });

  it('returns undefined for an empty thread', async () => {
    const { port } = client([jsonResponse([])]);
    expect(await port.getLatestHistoryFingerprint('a')).toBeUndefined();
  });
});

describe('SSE frame parsing and reply detection', () => {
  it('parses data lines, ignores comments, and survives malformed frames', () => {
    expect(parseSseFrame(': keep-alive')).toBeNull();
    expect(parseSseFrame('data: not-json')).toBeNull();
    expect(
      parseSseFrame('data: {"messageText":"hi","partyType":2,"fingerprint":"f9"}'),
    ).toEqual({ messageText: 'hi', senderType: 2, fingerprint: 'f9' });
  });

  it('applies the audited reply rules', () => {
    const base = { messageText: 'answer', fingerprint: 'f5', senderType: 2 };
    expect(isMindReplyEvent(base, {})).toBe(true);
    expect(isMindReplyEvent({ ...base, messageText: '  ' }, {})).toBe(false);
    expect(
      isMindReplyEvent(base, { sentMessageText: ' answer ' }),
    ).toBe(false);
    expect(
      isMindReplyEvent({ ...base, alias: 'other' }, { alias: 'mine' }),
    ).toBe(false);
    expect(isMindReplyEvent({ ...base, senderType: 1 }, {})).toBe(false);
    expect(isMindReplyEvent(base, { afterFingerprint: 'f5' })).toBe(false);
    expect(isMindReplyEvent(base, { afterFingerprint: 'f4' })).toBe(true);
    expect(
      isMindReplyEvent(
        { messageText: 'x', senderType: null, senderName: 'Mindful' },
        {},
      ),
    ).toBe(true);
    expect(
      isMindReplyEvent({ messageText: 'x', senderType: null }, {}),
    ).toBe(false);
  });
});

describe('waitForReply', () => {
  it('returns the first valid reply from the event stream without touching history', async () => {
    const frames = [
      ': ping\n\n',
      'data: {"messageText":"prompt echo","senderType":1,"fingerprint":"f6"}\n\n',
      'data: {"messageText":"stale","senderType":2,"fingerprint":"f3"}\n\n',
      'data: {"messageText":"the answer","sen',
      'derType":2,"fingerprint":"f7"}\n\ndata: {"messageText":"later","senderType":2,"fingerprint":"f8"}\n\n',
    ];
    const { port, scripted } = client([sseResponse(frames)]);
    const outcome = await port.waitForReply({
      alias: 'a',
      timeoutMs: 60_000,
      sentMessageText: 'prompt echo',
      afterFingerprint: 'f5',
    });
    expect(outcome.timedOut).toBe(false);
    if (!outcome.timedOut) {
      expect(outcome.reply.messageText).toBe('the answer');
      expect(outcome.reply.fingerprint).toBe('f7');
    }
    expect(scripted.requests).toHaveLength(1);
    expect(scripted.requests[0]?.url).toContain('/v1/messaging/events?alias=a');
    expect(scripted.requests[0]?.headers['Accept']).toBe('text/event-stream');
    expect(scripted.requests[0]?.redirect).toBe('error');
  });

  it('falls back to history polling when the stream fails, then finds the reply', async () => {
    const { port, scripted, time } = client([
      textResponse('stream down', 500),
      jsonResponse([{ messageText: 'prompt', senderType: 1, fingerprint: 'f6' }]),
      jsonResponse([
        { messageText: 'prompt', senderType: 1, fingerprint: 'f6' },
        { messageText: 'the answer', partyType: 2, fingerprint: 'f7' },
      ]),
    ]);
    const outcome = await port.waitForReply({
      alias: 'a',
      timeoutMs: 10_000,
      sentMessageText: 'prompt',
      afterFingerprint: 'f5',
    });
    expect(outcome.timedOut).toBe(false);
    if (!outcome.timedOut) expect(outcome.reply.fingerprint).toBe('f7');
    expect(scripted.requests).toHaveLength(3);
    expect(time.sleeps).toEqual([2_000]);
  });

  it('runs at least one history pass after the deadline and then reports timeout', async () => {
    const { port, scripted } = client([
      textResponse('stream down', 500),
      jsonResponse([]),
    ]);
    const outcome = await port.waitForReply({ alias: 'a', timeoutMs: 0 });
    expect(outcome).toEqual({ timedOut: true });
    expect(scripted.requests).toHaveLength(2);
  });

  it('abandons an unterminated oversized SSE frame and falls back safely', async () => {
    const { port, scripted } = client([
      sseResponse([`data: ${'x'.repeat(1 * 1_024 * 1_024)}`]),
      jsonResponse([]),
    ]);
    await expect(
      port.waitForReply({ alias: 'a', timeoutMs: 0 }),
    ).resolves.toEqual({ timedOut: true });
    expect(scripted.requests).toHaveLength(2);
  });

  it('retries a failed in-budget poll instead of aborting the paid wait', async () => {
    // Each transport-level getHistory failure consumes two scripted fetches:
    // the rejected attempt plus the client's single same-slot connection
    // retry. The wait loop must then absorb the surfaced network_error and
    // poll again rather than forfeiting the already-paid reply.
    const { port, scripted, time } = client([
      textResponse('stream down', 500),
      jsonResponse([]),
      new Error('connection reset'),
      new Error('connection reset'),
      jsonResponse([
        { messageText: 'the answer', partyType: 2, fingerprint: 'f7' },
      ]),
    ]);
    const outcome = await port.waitForReply({
      alias: 'a',
      timeoutMs: 10_000,
      sentMessageText: 'prompt',
      afterFingerprint: 'f5',
    });
    expect(outcome.timedOut).toBe(false);
    if (!outcome.timedOut) expect(outcome.reply.fingerprint).toBe('f7');
    expect(scripted.requests).toHaveLength(5);
    expect(time.sleeps).toEqual([2_000, 250, 2_000]);
  });

  it('bounds post-deadline poll retries and surfaces the transport failure', async () => {
    const { port, scripted } = client([
      textResponse('stream down', 500),
      ...Array.from({ length: 6 }, () => new Error('connection reset')),
    ]);
    await expect(
      port.waitForReply({ alias: 'a', timeoutMs: 0 }),
    ).rejects.toMatchObject({ code: 'network_error', status: 0 });
    // SSE leg + 3 post-deadline getHistory attempts × 2 fetches each.
    expect(scripted.requests).toHaveLength(7);
  });

  it('honours an aborted caller signal in the polling loop', async () => {
    const controller = new AbortController();
    controller.abort();
    const { port, scripted } = client([textResponse('stream down', 500)]);
    const outcome = await port.waitForReply({
      alias: 'a',
      timeoutMs: 5_000,
      signal: controller.signal,
    });
    expect(outcome).toEqual({ timedOut: true });
    expect(scripted.requests).toHaveLength(1);
  });
});
