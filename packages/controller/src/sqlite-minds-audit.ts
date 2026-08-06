import {
  MindsAuditRecordSchema,
  type MindsAuditRecord,
  type MindsAuditSink,
} from '@continuum/minds-adapter';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

/**
 * Persists STARTED / FAILED / REJECTED invocation phases. COMPLETED capture
 * records never flow through this sink: the store rejects them here, because
 * they must be committed atomically with their validated extraction via
 * ContinuumSQLiteStore.commitCaptureCompletion.
 */
export class SQLiteMindsAuditSink implements MindsAuditSink {
  readonly #store: ContinuumSQLiteStore;

  constructor(store: ContinuumSQLiteStore) {
    this.#store = store;
  }

  async append(rawRecord: MindsAuditRecord): Promise<void> {
    const record = MindsAuditRecordSchema.parse(rawRecord);
    this.#store.appendMindsAuditRecord({
      interactionId: record.interactionId,
      phase: record.phase,
      task: record.task,
      workspaceId: record.workspaceId,
      replyFingerprint: record.replyFingerprint,
      createdAt: record.occurredAt,
      record,
    });
  }
}
