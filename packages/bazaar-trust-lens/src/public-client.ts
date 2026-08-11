/**
 * Fixed-host, GET-only transport for the public Minds Bazaar catalog.
 *
 * It never reads a Builder API key, never sends an authentication header and
 * exposes no equip or mutation method. Catalog strings are untrusted data and
 * are normalized before they reach reporting code.
 */

import {
  attachBazaarSearchSummary,
  assertBazaarIdentifier,
  BazaarShapeError,
  normalizeBazaarCandidate,
  normalizeBazaarSearchPage,
  sanitizeCatalogText,
} from './normalize.js';
import type {
  BazaarCandidate,
  BazaarSearchItem,
  BazaarSearchPage,
} from './types.js';

export const PUBLIC_BAZAAR_BASE_URL = 'https://api.build.hellominds.ai';
export const DEFAULT_BAZAAR_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

const MAX_SEARCH_LENGTH = 200;
const MAX_PAGE_SIZE = 50;

export type BazaarPublicApiErrorCode =
  | 'aborted'
  | 'http_error'
  | 'invalid_content_type'
  | 'invalid_json'
  | 'network_error'
  | 'response_too_large'
  | 'timeout'
  | 'unexpected_redirect';

export class BazaarPublicApiError extends Error {
  readonly code: BazaarPublicApiErrorCode;
  readonly status: number;

  constructor(args: {
    readonly code: BazaarPublicApiErrorCode;
    readonly status: number;
    readonly message: string;
  }) {
    super(args.message);
    this.name = 'BazaarPublicApiError';
    this.code = args.code;
    this.status = args.status;
  }
}

export interface BazaarSearchOptions {
  readonly query: string;
  readonly max?: number;
  readonly signal?: AbortSignal;
}

export interface BazaarAppSearchOptions extends BazaarSearchOptions {
  readonly tier?: string;
}

export interface BazaarInspectOptions {
  readonly signal?: AbortSignal;
  readonly summary?: BazaarSearchItem;
}

export interface PublicBazaarClientOptions {
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly maxResponseBytes?: number;
  readonly now?: () => Date;
}

const positiveInteger = (
  value: number,
  label: string,
  maximum: number,
): number => {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new RangeError(`${label} must be an integer from 1 to ${String(maximum)}`);
  }
  return value;
};

const readBoundedText = async (
  response: Response,
  maximumBytes: number,
): Promise<string> => {
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null) {
    const parsed = Number(contentLength);
    if (Number.isFinite(parsed) && parsed > maximumBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new BazaarPublicApiError({
        code: 'response_too_large',
        status: response.status,
        message: 'Bazaar response exceeds the configured size limit',
      });
    }
  }
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteCount = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    byteCount += next.value.byteLength;
    if (byteCount > maximumBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BazaarPublicApiError({
        code: 'response_too_large',
        status: response.status,
        message: 'Bazaar response exceeds the configured size limit',
      });
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks).toString('utf8');
};

export class PublicBazaarClient {
  readonly #fetchImpl: typeof fetch;
  readonly #timeoutMs: number;
  readonly #maxResponseBytes: number;
  readonly #now: () => Date;

  constructor(options: PublicBazaarClientOptions = {}) {
    this.#fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.#timeoutMs = positiveInteger(
      options.timeoutMs ?? DEFAULT_BAZAAR_TIMEOUT_MS,
      'timeoutMs',
      120_000,
    );
    this.#maxResponseBytes = positiveInteger(
      options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
      'maxResponseBytes',
      16 * 1024 * 1024,
    );
    this.#now = options.now ?? (() => new Date());
  }

  async searchApps(options: BazaarAppSearchOptions): Promise<BazaarSearchPage> {
    const query = this.#searchQuery(options.query);
    const maximum = positiveInteger(options.max ?? 20, 'max', MAX_PAGE_SIZE);
    const url = this.#url('/v1/bazaar/apps', {
      search: query,
      page: '1',
      pageSize: String(maximum),
      ...(options.tier === undefined
        ? {}
        : {
            tier: sanitizeCatalogText(options.tier, 64, 'tier'),
          }),
    });
    const raw = await this.#requestJson(url, options.signal);
    return normalizeBazaarSearchPage('app', raw);
  }

  async searchSkills(options: BazaarSearchOptions): Promise<BazaarSearchPage> {
    const query = this.#searchQuery(options.query);
    const maximum = positiveInteger(options.max ?? 20, 'max', MAX_PAGE_SIZE);
    const url = this.#url('/v1/bazaar/skills', {
      search: query,
      page: '1',
      pageSize: String(maximum),
    });
    const raw = await this.#requestJson(url, options.signal);
    return normalizeBazaarSearchPage('skill', raw);
  }

  async inspectApp(
    appId: string,
    options: BazaarInspectOptions = {},
  ): Promise<BazaarCandidate> {
    const id = assertBazaarIdentifier(appId, 'appId');
    const path = `/v1/bazaar/apps/${encodeURIComponent(id)}`;
    const url = this.#url(path);
    const raw = await this.#requestJson(url, options.signal);
    const candidate = normalizeBazaarCandidate('app', raw, {
      sourceEndpoint: url.toString(),
      observedAt: this.#now().toISOString(),
    });
    return options.summary === undefined
      ? candidate
      : attachBazaarSearchSummary(candidate, options.summary);
  }

  async inspectSkill(
    skillId: string,
    options: BazaarInspectOptions = {},
  ): Promise<BazaarCandidate> {
    const id = assertBazaarIdentifier(skillId, 'skillId');
    const path = `/v1/bazaar/skills/${encodeURIComponent(id)}`;
    const url = this.#url(path);
    const raw = await this.#requestJson(url, options.signal);
    const candidate = normalizeBazaarCandidate('skill', raw, {
      sourceEndpoint: url.toString(),
      observedAt: this.#now().toISOString(),
    });
    return options.summary === undefined
      ? candidate
      : attachBazaarSearchSummary(candidate, options.summary);
  }

  #searchQuery(value: string): string {
    const query = sanitizeCatalogText(value, MAX_SEARCH_LENGTH, 'query');
    if (query.length === 0) {
      throw new BazaarShapeError(
        'empty_search_query',
        'Bazaar search query cannot be empty',
      );
    }
    return query;
  }

  #url(path: string, query: Readonly<Record<string, string>> = {}): URL {
    const url = new URL(path, `${PUBLIC_BAZAAR_BASE_URL}/`);
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, value);
    }
    return url;
  }

  async #requestJson(url: URL, signal: AbortSignal | undefined): Promise<unknown> {
    // Every public Bazaar operation in this client is a fixed-host GET. A
    // transient connection reset before an HTTP response therefore has no
    // external effect to duplicate. Retry that one narrow failure once; do
    // not retry timeouts, HTTP failures, invalid bodies, or caller aborts.
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        return await this.#requestJsonOnce(url, signal);
      } catch (error) {
        if (
          attempt === 2 ||
          !(error instanceof BazaarPublicApiError) ||
          error.code !== 'network_error' ||
          signal?.aborted === true
        ) {
          throw error;
        }
      }
    }
    throw new Error('unreachable Bazaar GET retry state');
  }

  async #requestJsonOnce(
    url: URL,
    signal: AbortSignal | undefined,
  ): Promise<unknown> {
    const timeoutController = new AbortController();
    const timeoutHandle = setTimeout(
      () => timeoutController.abort(),
      this.#timeoutMs,
    );
    timeoutHandle.unref();
    const combinedSignal =
      signal === undefined
        ? timeoutController.signal
        : AbortSignal.any([signal, timeoutController.signal]);
    try {
      let response: Response;
      try {
        response = await this.#fetchImpl(url, {
          method: 'GET',
          redirect: 'error',
          headers: { Accept: 'application/json' },
          signal: combinedSignal,
        });
      } catch (error) {
        if (timeoutController.signal.aborted && !signal?.aborted) {
          throw new BazaarPublicApiError({
            code: 'timeout',
            status: 0,
            message: 'Bazaar request timed out',
          });
        }
        if (signal?.aborted) {
          throw new BazaarPublicApiError({
            code: 'aborted',
            status: 0,
            message: 'Bazaar request was aborted by the caller',
          });
        }
        throw new BazaarPublicApiError({
          code: 'network_error',
          status: 0,
          message: `Bazaar request failed before an HTTP response (${error instanceof Error ? error.name : 'unknown_error'})`,
        });
      }
      if (
        response.redirected ||
        (response.url.length > 0 && response.url !== url.toString())
      ) {
        await response.body?.cancel().catch(() => undefined);
        throw new BazaarPublicApiError({
          code: 'unexpected_redirect',
          status: response.status,
          message: 'Bazaar response did not come from the requested fixed endpoint',
        });
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new BazaarPublicApiError({
          code: 'http_error',
          status: response.status,
          message: `Bazaar request failed with HTTP ${String(response.status)}`,
        });
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.toLowerCase().includes('application/json')) {
        await response.body?.cancel().catch(() => undefined);
        throw new BazaarPublicApiError({
          code: 'invalid_content_type',
          status: response.status,
          message: 'Bazaar response did not declare application/json',
        });
      }
      const rawText = await readBoundedText(response, this.#maxResponseBytes);
      try {
        return JSON.parse(rawText) as unknown;
      } catch {
        throw new BazaarPublicApiError({
          code: 'invalid_json',
          status: response.status,
          message: 'Bazaar response was not valid JSON',
        });
      }
    } catch (error) {
      if (error instanceof BazaarPublicApiError) throw error;
      if (timeoutController.signal.aborted && !signal?.aborted) {
        throw new BazaarPublicApiError({
          code: 'timeout',
          status: 0,
          message: 'Bazaar request timed out',
        });
      }
      if (signal?.aborted) {
        throw new BazaarPublicApiError({
          code: 'aborted',
          status: 0,
          message: 'Bazaar request was aborted by the caller',
        });
      }
      throw new BazaarPublicApiError({
        code: 'network_error',
        status: 0,
        message: `Bazaar response stream failed (${error instanceof Error ? error.name : 'unknown_error'})`,
      });
    } finally {
      clearTimeout(timeoutHandle);
    }
  }
}
