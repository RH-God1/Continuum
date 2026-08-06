import type { SourceEvent } from '@continuum/contracts';
import type {
  MindsAdapter,
  MindsCallAuthorization,
} from '@continuum/minds-adapter';

import type {
  CaptureExtractionResult,
  CaptureMemoryExtractor,
} from './types.js';

export type CaptureAuthorizationProvider = (
  source: SourceEvent,
) => Promise<MindsCallAuthorization>;

export class MindsBackedCaptureExtractor implements CaptureMemoryExtractor {
  readonly #adapter: MindsAdapter;
  readonly #authorizationProvider: CaptureAuthorizationProvider;

  constructor(
    adapter: MindsAdapter,
    authorizationProvider: CaptureAuthorizationProvider,
  ) {
    this.#adapter = adapter;
    this.#authorizationProvider = authorizationProvider;
  }

  async extract(source: SourceEvent): Promise<CaptureExtractionResult> {
    const authorization = await this.#authorizationProvider(source);
    const result = await this.#adapter.extractMemory(source, authorization);
    return Object.freeze({
      proposal: result.value,
      receipt: result.receipt,
      completedAudit: result.completedAudit,
      replyFingerprint: result.receipt.replyFingerprint,
      completedAt: result.receipt.completedAt,
    });
  }
}
