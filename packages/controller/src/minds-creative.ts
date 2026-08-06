import type {
  CreativeContext,
  MindsAdapter,
  MindsAuditRecord,
  MindsCallAuthorization,
} from '@continuum/minds-adapter';
import type { AppendMindsAuditInput } from '@continuum/storage-sqlite';

import type {
  ContinuationDraft,
  ContinuationProvider,
} from './continue-work.js';

export type CreativeAuthorizationProvider = (
  context: CreativeContext,
) => Promise<MindsCallAuthorization>;

const auditInput = (record: MindsAuditRecord): AppendMindsAuditInput => ({
  interactionId: record.interactionId,
  phase: record.phase,
  task: record.task,
  workspaceId: record.workspaceId,
  replyFingerprint: record.replyFingerprint,
  createdAt: record.occurredAt,
  record,
});

/**
 * The persistent-Mind arm of Step 10. The COMPLETED creation audit is not
 * appended here: it rides the ContinuationDraft into
 * commitSimulationRecord, which lands audit, simulation record, and gate
 * receipt in one transaction — the same atomic-handover discipline capture
 * completions use (LIMITATIONS 12).
 */
export class MindsBackedContinuationProvider implements ContinuationProvider {
  readonly kind = 'mind' as const;
  readonly #adapter: MindsAdapter;
  readonly #authorizationProvider: CreativeAuthorizationProvider;

  constructor(
    adapter: MindsAdapter,
    authorizationProvider: CreativeAuthorizationProvider,
  ) {
    this.#adapter = adapter;
    this.#authorizationProvider = authorizationProvider;
  }

  async generate(context: CreativeContext): Promise<ContinuationDraft> {
    const authorization = await this.#authorizationProvider(context);
    const result = await this.#adapter.continueCreativeWork(
      context,
      authorization,
    );
    return Object.freeze({
      concepts: result.value,
      interactionId: result.receipt.interactionId,
      completedAudit: auditInput(result.completedAudit),
    });
  }
}
