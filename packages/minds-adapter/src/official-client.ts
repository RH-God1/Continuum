import {
  BUILDER_API_KEY_ENV,
  createMindsClient,
  type MindsClient,
} from '@animocabrands/minds-client-lib';

import type { MindsClientPort } from './port.js';

export const PINNED_MINDS_CLIENT_VERSION = '0.1.3' as const;

const assertServerRuntime = (): void => {
  const runtime = globalThis as { window?: unknown };
  if (runtime.window !== undefined) {
    throw new Error('Minds official client is server-only');
  }
};

export class OfficialMindsClientPort implements MindsClientPort {
  readonly #client: MindsClient;

  constructor(client: MindsClient) {
    assertServerRuntime();
    this.#client = client;
  }

  getMind(mindId: string, signal?: AbortSignal) {
    return this.#client.getMind(mindId, signal);
  }

  getCognitionBalance(mindId: string, signal?: AbortSignal) {
    return this.#client.getCognitionBalance(mindId, signal);
  }

  ensureConversation(alias: string, mindId: string) {
    return this.#client.ensureConversation(alias, mindId);
  }

  getLatestHistoryFingerprint(alias: string, signal?: AbortSignal) {
    return this.#client.getLatestHistoryFingerprint(alias, signal);
  }

  sendMessage(input: { readonly alias: string; readonly messageText: string }) {
    return this.#client.sendMessage(input);
  }

  waitForReply(input: Parameters<MindsClient['waitForReply']>[0]) {
    return this.#client.waitForReply(input);
  }

  getHistory(
    alias: string,
    options: Parameters<MindsClient['getHistory']>[1] & { readonly limit: number },
  ) {
    return this.#client.getHistory(alias, options);
  }
}

export const createOfficialMindsClientFromEnvironment = (
  environment: Readonly<Record<string, string | undefined>> = process.env,
): OfficialMindsClientPort => {
  assertServerRuntime();
  const builderApiKey = environment[BUILDER_API_KEY_ENV]?.trim();
  if (builderApiKey === undefined || builderApiKey.length === 0) {
    throw new Error(`${BUILDER_API_KEY_ENV} is not configured`);
  }
  // Trimmed because whitespace is never valid in a key, and a trailing
  // newline smuggled in by shell-config quoting produces an invalid HTTP
  // header far from its cause (observed live: a multi-line .zshrc export).
  return new OfficialMindsClientPort(createMindsClient({ builderApiKey }));
};
