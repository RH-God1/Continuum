import type { GroundedMemoryContext } from '@continuum/contracts';
import type {
  MindsAdapter,
  MindsCallAuthorization,
} from '@continuum/minds-adapter';

import type {
  GroundedAnswerProvider,
  GroundedAnswerProviderResult,
} from './grounded-recall.js';

export type GroundedAuthorizationProvider = (
  context: GroundedMemoryContext,
) => Promise<MindsCallAuthorization>;

export class MindsBackedGroundedAnswerer implements GroundedAnswerProvider {
  readonly #adapter: MindsAdapter;
  readonly #authorizationProvider: GroundedAuthorizationProvider;

  constructor(
    adapter: MindsAdapter,
    authorizationProvider: GroundedAuthorizationProvider,
  ) {
    this.#adapter = adapter;
    this.#authorizationProvider = authorizationProvider;
  }

  async answer(
    context: GroundedMemoryContext,
  ): Promise<GroundedAnswerProviderResult> {
    const authorization = await this.#authorizationProvider(context);
    const result = await this.#adapter.answerWithGroundedMemory(
      context,
      authorization,
    );
    return Object.freeze({
      value: result.value,
      receipt: result.receipt,
      completedAudit: result.completedAudit,
    });
  }
}
