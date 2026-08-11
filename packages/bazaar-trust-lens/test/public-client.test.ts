import { afterEach, describe, expect, it } from 'vitest';

import {
  BazaarPublicApiError,
  PublicBazaarClient,
} from '../src/index.js';
import { FULL_GMAIL_APP_ID, OBSERVED_AT } from './fixtures.js';

interface RecordedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: BodyInit | null | undefined;
  readonly redirect: RequestRedirect | undefined;
}

class RecordedFetch {
  readonly requests: RecordedRequest[] = [];
  readonly #responses: Response[];

  constructor(responses: readonly Response[]) {
    this.#responses = [...responses];
  }

  readonly fetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    this.requests.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body: init?.body,
      redirect: init?.redirect,
    });
    const response = this.#responses.shift();
    if (response === undefined) throw new Error('test response queue exhausted');
    return response;
  };
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const previousBuilderKey = process.env['MINDS_BUILDER_API_KEY'];

afterEach(() => {
  if (previousBuilderKey === undefined) {
    delete process.env['MINDS_BUILDER_API_KEY'];
  } else {
    process.env['MINDS_BUILDER_API_KEY'] = previousBuilderKey;
  }
});

describe('public Bazaar transport boundary', () => {
  it('uses the fixed public GET endpoint and never sends a configured API key', async () => {
    process.env['MINDS_BUILDER_API_KEY'] = 'must-not-leave-process';
    const recorded = new RecordedFetch([
      jsonResponse({
        totalCount: 1,
        page: 1,
        pageSize: 5,
        items: [
          {
            appId: FULL_GMAIL_APP_ID,
            appName: 'Gmail',
            toolCount: 30,
          },
        ],
      }),
    ]);
    const client = new PublicBazaarClient({
      fetchImpl: recorded.fetch as typeof fetch,
    });

    const page = await client.searchApps({
      query: 'Gmail read',
      max: 5,
      tier: 'community',
    });

    expect(page.items[0]?.id).toBe(FULL_GMAIL_APP_ID);
    expect(recorded.requests).toHaveLength(1);
    expect(recorded.requests[0]).toMatchObject({
      url: 'https://api.build.hellominds.ai/v1/bazaar/apps?search=Gmail+read&page=1&pageSize=5&tier=community',
      method: 'GET',
      body: undefined,
      redirect: 'error',
    });
    expect(recorded.requests[0]?.headers).toEqual({
      accept: 'application/json',
    });
    expect(JSON.stringify(recorded.requests[0])).not.toContain(
      'must-not-leave-process',
    );
    expect(Object.getOwnPropertyNames(Object.getPrototypeOf(client))).not.toContain(
      'equip',
    );
  });

  it('normalizes an app detail and stamps the injected observation time', async () => {
    const recorded = new RecordedFetch([
      jsonResponse({
        appId: FULL_GMAIL_APP_ID,
        appName: 'Gmail',
        tools: [],
      }),
    ]);
    const client = new PublicBazaarClient({
      fetchImpl: recorded.fetch as typeof fetch,
      now: () => new Date(OBSERVED_AT),
    });
    const candidate = await client.inspectApp(FULL_GMAIL_APP_ID);
    expect(candidate.observedAt).toBe(OBSERVED_AT);
    expect(recorded.requests[0]?.url).toBe(
      `https://api.build.hellominds.ai/v1/bazaar/apps/${FULL_GMAIL_APP_ID}`,
    );
    expect(recorded.requests[0]?.method).toBe('GET');
  });

  it('uses the same contradiction-preserving summary merge as the CLI path', async () => {
    const detail = {
      appId: FULL_GMAIL_APP_ID,
      appName: 'Gmail detail',
      provider: 'detail-provider',
      tier: 'community',
      version: 'detail-v1',
      toolCount: 2,
      tools: [],
    };
    const summary = {
      kind: 'app' as const,
      id: FULL_GMAIL_APP_ID,
      name: 'Gmail list',
      description: null,
      provider: 'list-provider',
      tier: 'verified',
      source: null,
      version: 'list-v2',
      createdAt: null,
      equippedCount: null,
      declaredToolCount: 60,
      normalizationIssues: [],
    };
    const client = new PublicBazaarClient({
      fetchImpl: new RecordedFetch([jsonResponse(detail)]).fetch as typeof fetch,
      now: () => new Date(OBSERVED_AT),
    });
    const candidate = await client.inspectApp(FULL_GMAIL_APP_ID, { summary });
    expect(candidate.declaredToolCount).toBe(2);
    expect(candidate.normalizationIssues).toEqual(
      expect.arrayContaining([
        'list_detail_mismatch:name',
        'list_detail_mismatch:provider',
        'list_detail_mismatch:tier',
        'list_detail_mismatch:version',
        'list_detail_mismatch:toolCount:60:2',
        'declared_tool_count_mismatch:60:0',
      ]),
    );
  });

  it('rejects non-JSON and oversized responses before parsing', async () => {
    const invalidType = new PublicBazaarClient({
      fetchImpl: new RecordedFetch([
        new Response('<html>not json</html>', {
          headers: { 'content-type': 'text/html' },
        }),
      ]).fetch as typeof fetch,
    });
    await expect(
      invalidType.searchSkills({ query: 'mail' }),
    ).rejects.toMatchObject({ code: 'invalid_content_type' });

    const oversized = new PublicBazaarClient({
      maxResponseBytes: 8,
      fetchImpl: new RecordedFetch([
        new Response('{"long":"value"}', {
          headers: {
            'content-type': 'application/json',
            'content-length': '16',
          },
        }),
      ]).fetch as typeof fetch,
    });
    await expect(
      oversized.searchSkills({ query: 'mail' }),
    ).rejects.toMatchObject({ code: 'response_too_large' });
  });

  it('does not echo an upstream error body into the local error', async () => {
    const client = new PublicBazaarClient({
      fetchImpl: new RecordedFetch([
        jsonResponse({ secret: 'upstream-sensitive-detail' }, 500),
      ]).fetch as typeof fetch,
    });
    const failure = await client
      .searchApps({ query: 'mail' })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(BazaarPublicApiError);
    expect((failure as Error).message).toBe(
      'Bazaar request failed with HTTP 500',
    );
    expect((failure as Error).message).not.toContain('upstream-sensitive-detail');
  });

  it('retries one connection-level GET failure without adding auth or a body', async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async (_input, init) => {
      calls += 1;
      expect(init?.method).toBe('GET');
      expect(init?.body).toBeUndefined();
      expect(new Headers(init?.headers).get('authorization')).toBeNull();
      if (calls === 1) throw new TypeError('transient connection reset');
      return jsonResponse({ totalCount: 0, page: 1, pageSize: 20, items: [] });
    };
    const client = new PublicBazaarClient({ fetchImpl });

    await expect(client.searchApps({ query: 'mail' })).resolves.toMatchObject({
      totalCount: 0,
      items: [],
    });
    expect(calls).toBe(2);
  });

  it('maps caller cancellation while reading the response body', async () => {
    const caller = new AbortController();
    const fetchImpl: typeof fetch = async (_input, init) => {
      let streamController: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
          controller.enqueue(new TextEncoder().encode('{'));
        },
      });
      init?.signal?.addEventListener('abort', () => {
        streamController.error(new DOMException('aborted', 'AbortError'));
      });
      return new Response(stream, {
        headers: { 'content-type': 'application/json' },
      });
    };
    const client = new PublicBazaarClient({ fetchImpl });
    const pending = client.searchApps({ query: 'mail', signal: caller.signal });
    caller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
  });
});
