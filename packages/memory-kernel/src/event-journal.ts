/**
 * Continuum's append-only event journal: idempotent append by operation_id,
 * per-event digests chained from a genesis digest, deterministic replay, and
 * fail-closed snapshot restore. No model access, credentials, filesystem
 * access, or platform gateways — pure data structure.
 */
import {
  GENESIS_DIGEST,
  assertPlainJsonData,
  canonicalJson,
  cloneAndFreezeJson,
  cloneJson,
  deepFreeze,
  sha256CanonicalJson,
  type JsonValue,
  type Sha256Digest,
} from './digest.js';

export const EVENT_SCHEMA_VERSION =
  'continuum.memory-kernel.event.v1' as const;
/**
 * Events appended before 2026-08-06 were sealed with this tag inside their
 * digest chain; rewriting stored history would break every digest, so the
 * tag is accepted on read forever and never written again (ADR-004). It is
 * frozen stored data, not a live reference.
 */
export const FROZEN_V1_EVENT_SCHEMA_VERSION =
  'continuum.diel-memory-kernel.event.v1' as const;
export const ACCEPTED_EVENT_SCHEMA_VERSIONS: ReadonlySet<string> = new Set([
  EVENT_SCHEMA_VERSION,
  FROZEN_V1_EVENT_SCHEMA_VERSION,
]);
export const SNAPSHOT_SCHEMA_VERSION =
  'continuum.memory-kernel.snapshot.v1' as const;
export const MAX_EVENT_PAYLOAD_UTF8_BYTES = 1_048_576;

const OPAQUE_IDENTIFIER_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/u;
const EVENT_TYPE_PATTERN =
  /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+){0,15}$/u;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/u;

const fail = (message: string): never => {
  throw new Error(message);
};

const recordOf = (value: unknown, path: string): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return fail(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
};

const assertExactKeys = (
  record: Readonly<Record<string, unknown>>,
  expected: readonly string[],
  path: string,
): void => {
  const actual = Object.keys(record).sort();
  const wanted = [...expected].sort();
  if (
    actual.length !== wanted.length ||
    actual.some((key, index) => key !== wanted[index])
  ) {
    fail(`${path} has unsupported or missing fields`);
  }
};

const nonEmptyString = (value: unknown, path: string): string => {
  if (typeof value !== 'string' || value.length === 0) {
    return fail(`${path} must be a non-empty string`);
  }
  return value;
};

const opaqueIdentifier = (value: unknown, path: string): string => {
  const parsed = nonEmptyString(value, path);
  if (!OPAQUE_IDENTIFIER_PATTERN.test(parsed)) {
    fail(`${path} fails the opaque identifier grammar`);
  }
  return parsed;
};

const eventType = (value: unknown, path: string): string => {
  const parsed = nonEmptyString(value, path);
  if (parsed.length > 120 || !EVENT_TYPE_PATTERN.test(parsed)) {
    fail(`${path} must use bounded UPPER_SNAKE_CASE`);
  }
  return parsed;
};

const canonicalUtcTimestamp = (value: unknown, path: string): string => {
  const parsed = nonEmptyString(value, path);
  const timestamp = Date.parse(parsed);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== parsed) {
    fail(`${path} must be a canonical UTC ISO-8601 timestamp`);
  }
  return parsed;
};

const sha256Digest = (value: unknown, path: string): Sha256Digest => {
  const parsed = nonEmptyString(value, path);
  if (!DIGEST_PATTERN.test(parsed)) fail(`${path} must be a SHA-256 digest`);
  return parsed as Sha256Digest;
};

const positiveSafeInteger = (value: unknown, path: string): number => {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    fail(`${path} must be a positive safe integer`);
  }
  return value as number;
};

const nonNegativeSafeInteger = (value: unknown, path: string): number => {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    fail(`${path} must be a non-negative safe integer`);
  }
  return value as number;
};

const payloadBytes = (payload: unknown): number =>
  new TextEncoder().encode(canonicalJson(payload)).byteLength;

const boundedPayload = (value: unknown, path: string): JsonValue => {
  assertPlainJsonData(value, path);
  if (payloadBytes(value) > MAX_EVENT_PAYLOAD_UTF8_BYTES) {
    fail(`${path} exceeds the event payload byte limit`);
  }
  return cloneAndFreezeJson(value) as JsonValue;
};

export interface EventAppendRequest {
  readonly event_id: string;
  readonly operation_id: string;
  readonly actor_id: string;
  readonly event_type: string;
  readonly created_at: string;
  readonly payload: JsonValue;
}

export interface JournalEvent extends EventAppendRequest {
  readonly schema_version:
    | typeof EVENT_SCHEMA_VERSION
    | typeof FROZEN_V1_EVENT_SCHEMA_VERSION;
  readonly sequence: number;
  readonly stream_id: string;
  readonly payload_digest: Sha256Digest;
  readonly previous_digest: Sha256Digest;
  readonly digest: Sha256Digest;
}

export interface JournalSnapshot {
  readonly snapshot_kind: 'continuum_event_journal_snapshot';
  readonly schema_version: typeof SNAPSHOT_SCHEMA_VERSION;
  readonly stream_id: string;
  readonly event_count: number;
  readonly journal: readonly JournalEvent[];
  readonly journal_head_digest: Sha256Digest;
}

export interface AppendResult {
  readonly disposition: 'appended' | 'no_effect_prior_result';
  readonly event: JournalEvent;
}

const APPEND_KEYS = [
  'event_id',
  'operation_id',
  'actor_id',
  'event_type',
  'created_at',
  'payload',
] as const;

const EVENT_KEYS = [
  'schema_version',
  'sequence',
  'stream_id',
  ...APPEND_KEYS,
  'payload_digest',
  'previous_digest',
  'digest',
] as const;

const SNAPSHOT_KEYS = [
  'snapshot_kind',
  'schema_version',
  'stream_id',
  'event_count',
  'journal',
  'journal_head_digest',
] as const;

const parseAppendRequest = (raw: unknown): EventAppendRequest => {
  assertPlainJsonData(raw, '$request');
  const record = recordOf(raw, '$request');
  assertExactKeys(record, APPEND_KEYS, '$request');
  return deepFreeze({
    event_id: opaqueIdentifier(record['event_id'], '$request.event_id'),
    operation_id: opaqueIdentifier(
      record['operation_id'],
      '$request.operation_id',
    ),
    actor_id: opaqueIdentifier(record['actor_id'], '$request.actor_id'),
    event_type: eventType(record['event_type'], '$request.event_type'),
    created_at: canonicalUtcTimestamp(
      record['created_at'],
      '$request.created_at',
    ),
    payload: boundedPayload(record['payload'], '$request.payload'),
  });
};

const parseEvent = (raw: unknown, index: number): JournalEvent => {
  const path = `$snapshot.journal[${String(index)}]`;
  assertPlainJsonData(raw, path);
  const record = recordOf(raw, path);
  assertExactKeys(record, EVENT_KEYS, path);
  const schemaVersion = record['schema_version'];
  if (
    typeof schemaVersion !== 'string' ||
    !ACCEPTED_EVENT_SCHEMA_VERSIONS.has(schemaVersion)
  ) {
    fail(`${path}.schema_version is unsupported`);
  }
  return deepFreeze({
    // The event's own sealed tag is preserved verbatim: it is part of the
    // hashed body, so normalising it would break the digest chain.
    schema_version: schemaVersion as JournalEvent['schema_version'],
    sequence: positiveSafeInteger(record['sequence'], `${path}.sequence`),
    stream_id: opaqueIdentifier(record['stream_id'], `${path}.stream_id`),
    event_id: opaqueIdentifier(record['event_id'], `${path}.event_id`),
    operation_id: opaqueIdentifier(
      record['operation_id'],
      `${path}.operation_id`,
    ),
    actor_id: opaqueIdentifier(record['actor_id'], `${path}.actor_id`),
    event_type: eventType(record['event_type'], `${path}.event_type`),
    created_at: canonicalUtcTimestamp(
      record['created_at'],
      `${path}.created_at`,
    ),
    payload: boundedPayload(record['payload'], `${path}.payload`),
    payload_digest: sha256Digest(
      record['payload_digest'],
      `${path}.payload_digest`,
    ),
    previous_digest: sha256Digest(
      record['previous_digest'],
      `${path}.previous_digest`,
    ),
    digest: sha256Digest(record['digest'], `${path}.digest`),
  });
};

const requestMatchesEvent = (
  request: EventAppendRequest,
  event: JournalEvent,
): boolean =>
  request.event_id === event.event_id &&
  request.actor_id === event.actor_id &&
  request.event_type === event.event_type &&
  request.created_at === event.created_at &&
  sha256CanonicalJson(request.payload) === event.payload_digest;

export const createJournalEvent = (
  streamId: string,
  sequence: number,
  previousDigest: Sha256Digest,
  rawRequest: unknown,
): JournalEvent => {
  const parsedStreamId = opaqueIdentifier(streamId, 'stream_id');
  const parsedSequence = positiveSafeInteger(sequence, 'sequence');
  const parsedPreviousDigest = sha256Digest(
    previousDigest,
    'previous_digest',
  );
  if (parsedSequence === 1 && parsedPreviousDigest !== GENESIS_DIGEST) {
    fail('first event must extend the genesis digest');
  }
  if (parsedSequence > 1 && parsedPreviousDigest === GENESIS_DIGEST) {
    fail('non-first event cannot extend the genesis digest');
  }
  const request = parseAppendRequest(rawRequest);
  const body = {
    schema_version: EVENT_SCHEMA_VERSION,
    sequence: parsedSequence,
    stream_id: parsedStreamId,
    ...cloneJson(request),
    payload_digest: sha256CanonicalJson(request.payload),
    previous_digest: parsedPreviousDigest,
  };
  return deepFreeze({
    ...body,
    digest: sha256CanonicalJson(body),
  });
};

export class AppendOnlyEventJournal {
  readonly #streamId: string;
  readonly #journal: JournalEvent[] = [];
  readonly #operations = new Map<string, JournalEvent>();
  readonly #eventIds = new Set<string>();

  constructor(streamId: string) {
    this.#streamId = opaqueIdentifier(streamId, 'stream_id');
  }

  append(rawRequest: unknown): AppendResult {
    const request = parseAppendRequest(rawRequest);
    const prior = this.#operations.get(request.operation_id);
    if (prior !== undefined) {
      if (!requestMatchesEvent(request, prior)) {
        fail(
          `operation_id ${request.operation_id} conflicts with an existing event`,
        );
      }
      return deepFreeze({
        disposition: 'no_effect_prior_result' as const,
        event: prior,
      });
    }
    if (this.#eventIds.has(request.event_id)) {
      fail(`event_id ${request.event_id} conflicts with an existing event`);
    }

    const previous = this.#journal.at(-1);
    const event = createJournalEvent(
      this.#streamId,
      this.#journal.length + 1,
      previous?.digest ?? GENESIS_DIGEST,
      request,
    );

    // All validation and hashing happens before these three in-memory mutations.
    this.#journal.push(event);
    this.#operations.set(event.operation_id, event);
    this.#eventIds.add(event.event_id);
    return deepFreeze({ disposition: 'appended' as const, event });
  }

  events(): readonly JournalEvent[] {
    return Object.freeze([...this.#journal]);
  }

  headDigest(): Sha256Digest {
    return this.#journal.at(-1)?.digest ?? GENESIS_DIGEST;
  }

  snapshot(): JournalSnapshot {
    return cloneAndFreezeJson({
      snapshot_kind: 'continuum_event_journal_snapshot',
      schema_version: SNAPSHOT_SCHEMA_VERSION,
      stream_id: this.#streamId,
      event_count: this.#journal.length,
      journal: this.#journal,
      journal_head_digest: this.headDigest(),
    });
  }

  replay<State extends JsonValue>(
    initialState: State,
    reducer: (state: Readonly<State>, event: JournalEvent) => State,
  ): State {
    let state = cloneAndFreezeJson(initialState);
    for (const event of this.#journal) {
      state = cloneAndFreezeJson(reducer(state, event));
    }
    return state;
  }

  stateDigest<State extends JsonValue>(
    initialState: State,
    reducer: (state: Readonly<State>, event: JournalEvent) => State,
  ): Sha256Digest {
    return sha256CanonicalJson(this.replay(initialState, reducer));
  }

  verifyReplayIdentity<State extends JsonValue>(
    initialState: State,
    reducer: (state: Readonly<State>, event: JournalEvent) => State,
    expectedState: State,
  ): true {
    const firstReplay = this.replay(initialState, reducer);
    const secondReplay = this.replay(initialState, reducer);
    if (canonicalJson(firstReplay) !== canonicalJson(secondReplay)) {
      fail('reducer produced a non-deterministic replay');
    }
    if (canonicalJson(firstReplay) !== canonicalJson(expectedState)) {
      fail('replayed state does not match the expected state');
    }
    return true;
  }

  static restore(rawSnapshot: unknown): AppendOnlyEventJournal {
    assertPlainJsonData(rawSnapshot, '$snapshot');
    const snapshot = recordOf(rawSnapshot, '$snapshot');
    assertExactKeys(snapshot, SNAPSHOT_KEYS, '$snapshot');
    if (snapshot['snapshot_kind'] !== 'continuum_event_journal_snapshot') {
      fail('$snapshot.snapshot_kind is unsupported');
    }
    if (snapshot['schema_version'] !== SNAPSHOT_SCHEMA_VERSION) {
      fail('$snapshot.schema_version is unsupported');
    }
    const streamId = opaqueIdentifier(snapshot['stream_id'], '$snapshot.stream_id');
    const eventCount = nonNegativeSafeInteger(
      snapshot['event_count'],
      '$snapshot.event_count',
    );
    const rawJournal = snapshot['journal'];
    if (!Array.isArray(rawJournal)) {
      return fail('$snapshot.journal must be an array');
    }
    if (rawJournal.length !== eventCount) {
      fail('$snapshot.event_count does not match the journal length');
    }
    const expectedHead = sha256Digest(
      snapshot['journal_head_digest'],
      '$snapshot.journal_head_digest',
    );

    const restored = new AppendOnlyEventJournal(streamId);
    let previous = GENESIS_DIGEST;
    for (const [index, rawEvent] of rawJournal.entries()) {
      const event = parseEvent(rawEvent, index);
      if (event.sequence !== index + 1) fail('journal sequence break');
      if (event.stream_id !== streamId) fail('journal crosses streams');
      if (event.previous_digest !== previous) fail('journal chain break');
      if (restored.#operations.has(event.operation_id)) {
        fail(`duplicate journal operation_id: ${event.operation_id}`);
      }
      if (restored.#eventIds.has(event.event_id)) {
        fail(`duplicate journal event_id: ${event.event_id}`);
      }
      if (event.payload_digest !== sha256CanonicalJson(event.payload)) {
        fail(`journal payload tampered at sequence ${String(event.sequence)}`);
      }
      const body = cloneJson(event) as unknown as Record<string, unknown>;
      delete body['digest'];
      if (event.digest !== sha256CanonicalJson(body)) {
        fail(`journal digest tampered at sequence ${String(event.sequence)}`);
      }

      restored.#journal.push(event);
      restored.#operations.set(event.operation_id, event);
      restored.#eventIds.add(event.event_id);
      previous = event.digest;
    }
    if (expectedHead !== previous) {
      fail('snapshot journal head does not match the verified chain');
    }
    return restored;
  }
}
