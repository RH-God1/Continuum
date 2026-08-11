import {
  MindsAuditRecordSchema,
  type MindsAuditRecord,
} from './types.js';

/**
 * Persists STARTED / COMPLETION_UNKNOWN / FAILED / REJECTED phases during an invocation.
 * COMPLETED records are never persisted by the adapter itself: they are
 * returned to the caller inside MindsInvocationResult and must be committed
 * atomically together with the caller's downstream result (for capture,
 * the validated extraction) in one storage transaction.
 */
export interface MindsAuditSink {
  append(record: MindsAuditRecord): Promise<void>;
}

export class InMemoryMindsAuditSink implements MindsAuditSink {
  readonly #records: MindsAuditRecord[] = [];

  async append(rawRecord: MindsAuditRecord): Promise<void> {
    const record = MindsAuditRecordSchema.parse(rawRecord);
    this.#records.push(Object.freeze({ ...record }));
  }

  records(): readonly MindsAuditRecord[] {
    return Object.freeze(this.#records.map((record) => Object.freeze({ ...record })));
  }
}
