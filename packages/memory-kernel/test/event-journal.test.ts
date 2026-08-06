import { describe, expect, it } from 'vitest';

import {
  AppendOnlyEventJournal,
  EVENT_SCHEMA_VERSION,
  FROZEN_V1_EVENT_SCHEMA_VERSION,
  GENESIS_DIGEST,
  MAX_EVENT_PAYLOAD_UTF8_BYTES,
  SNAPSHOT_SCHEMA_VERSION,
  canonicalJson,
  sha256CanonicalJson,
  type EventAppendRequest,
  type JournalEvent,
  type JsonValue,
} from '../src/index.js';

const request = (
  index: number,
  payload: JsonValue = { index },
  overrides: Partial<EventAppendRequest> = {},
): EventAppendRequest => ({
  event_id: `evt_${String(index)}`,
  operation_id: `op_${String(index)}`,
  actor_id: 'controller',
  event_type: 'MEMORY_PROPOSED',
  created_at: `2026-08-05T12:00:${String(index).padStart(2, '0')}.000Z`,
  payload,
  ...overrides,
});

const mutableClone = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value)) as unknown;

const journalArray = (snapshot: unknown): unknown[] => {
  const record = snapshot as Record<string, unknown>;
  return record['journal'] as unknown[];
};

const eventRecord = (snapshot: unknown, index: number): Record<string, unknown> =>
  journalArray(snapshot)[index] as Record<string, unknown>;

const payloadRecord = (
  snapshot: unknown,
  index: number,
): Record<string, unknown> => eventRecord(snapshot, index)['payload'] as Record<
  string,
  unknown
>;

const appendThree = (): AppendOnlyEventJournal => {
  const journal = new AppendOnlyEventJournal('workspace_1');
  journal.append(request(1, { status: 'proposed' }));
  journal.append(request(2, { status: 'pending_review' }));
  journal.append(request(3, { status: 'active' }));
  return journal;
};

describe('minimal extracted event invariants', () => {
  it('appends immutable, sequential, hash-chained events', () => {
    const journal = new AppendOnlyEventJournal('workspace_1');
    const mutablePayload = { claim: 'warm analogue film', nested: { rank: 1 } };
    const first = journal.append(request(1, mutablePayload));
    mutablePayload.claim = 'mutated after append';
    mutablePayload.nested.rank = 99;
    const second = journal.append(
      request(2, { claim: 'no full-frame neon' }, { event_type: 'EVIDENCE_BOUND' }),
    );

    expect(first.disposition).toBe('appended');
    expect(first.event.sequence).toBe(1);
    expect(first.event.previous_digest).toBe(GENESIS_DIGEST);
    expect(first.event.payload).toEqual({
      claim: 'warm analogue film',
      nested: { rank: 1 },
    });
    expect(second.event.sequence).toBe(2);
    expect(second.event.previous_digest).toBe(first.event.digest);
    expect(first.event.payload_digest).toBe(
      sha256CanonicalJson(first.event.payload),
    );
    const body = mutableClone(first.event) as Record<string, unknown>;
    delete body['digest'];
    expect(first.event.digest).toBe(sha256CanonicalJson(body));
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.event)).toBe(true);
    expect(Object.isFrozen(first.event.payload)).toBe(true);
    expect(Object.isFrozen(journal.events())).toBe(true);
  });

  it('collapses an exact operation retry and rejects all idempotency drift', () => {
    const journal = new AppendOnlyEventJournal('workspace_1');
    const original = request(1, { claim: 'stable' });
    const first = journal.append(original);
    const before = journal.snapshot();
    const retry = journal.append(mutableClone(original));

    expect(retry.disposition).toBe('no_effect_prior_result');
    expect(retry.event).toBe(first.event);
    expect(journal.snapshot()).toEqual(before);
    expect(() =>
      journal.append({ ...original, event_id: 'evt_drift' }),
    ).toThrow(/operation_id .* conflicts/u);
    expect(() =>
      journal.append({
        ...original,
        operation_id: 'op_other',
        payload: { claim: 'drifted' },
      }),
    ).toThrow(/event_id .* conflicts/u);
    expect(() =>
      journal.append({ ...original, payload: { claim: 'drifted' } }),
    ).toThrow(/operation_id .* conflicts/u);
    expect(journal.events()).toHaveLength(1);
  });

  it('fails before mutation for invalid inputs and bounded payload breaches', () => {
    const journal = new AppendOnlyEventJournal('workspace_1');
    journal.append(request(1));
    const before = journal.snapshot();
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;

    expect(() => journal.append({ ...request(2), payload: cyclic })).toThrow(
      /cycle detected/u,
    );
    expect(() =>
      journal.append({
        ...request(2),
        created_at: '2026-08-05T12:00:02Z',
      }),
    ).toThrow(/canonical UTC/u);
    expect(() =>
      journal.append({
        ...request(2),
        payload: 'x'.repeat(MAX_EVENT_PAYLOAD_UTF8_BYTES),
      }),
    ).toThrow(/payload byte limit/u);
    expect(() =>
      journal.append({ ...request(2), extra: true }),
    ).toThrow(/unsupported or missing fields/u);
    expect(journal.snapshot()).toEqual(before);
  });

  it('restores an identical journal without retaining caller-owned bytes', () => {
    const live = appendThree();
    const raw = mutableClone(live.snapshot());
    const restored = AppendOnlyEventJournal.restore(raw);
    payloadRecord(raw, 0)['status'] = 'mutated after restore';

    expect(restored.snapshot()).toEqual(live.snapshot());
    expect(restored.headDigest()).toBe(live.headDigest());
    expect((restored.events()[0]!.payload as { status: string }).status).toBe(
      'proposed',
    );
    expect(Object.isFrozen(restored.snapshot())).toBe(true);
    expect(Object.isFrozen(restored.events()[0]!.payload)).toBe(true);
  });

  it('replays projections deterministically and verifies state identity', () => {
    const journal = appendThree();
    type Projection = { count: number; statuses: string[] };
    const initial: Projection = { count: 0, statuses: [] };
    const reducer = (
      state: Readonly<Projection>,
      event: JournalEvent,
    ): Projection => ({
      count: state.count + 1,
      statuses: [
        ...state.statuses,
        (event.payload as { status: string }).status,
      ],
    });
    const expected: Projection = {
      count: 3,
      statuses: ['proposed', 'pending_review', 'active'],
    };

    expect(journal.replay(initial, reducer)).toEqual(expected);
    expect(journal.verifyReplayIdentity(initial, reducer, expected)).toBe(true);
    expect(journal.stateDigest(initial, reducer)).toBe(
      sha256CanonicalJson(expected),
    );
    expect(() =>
      journal.verifyReplayIdentity(initial, reducer, {
        count: 2,
        statuses: ['wrong'],
      }),
    ).toThrow(/does not match/u);

    let externalCounter = 0;
    expect(() =>
      journal.verifyReplayIdentity(
        initial,
        (state): Projection => ({
          count: state.count + externalCounter++,
          statuses: [...state.statuses],
        }),
        expected,
      ),
    ).toThrow(/non-deterministic replay/u);
  });
});

describe('restore fail-closed verification', () => {
  it('detects payload tampering', () => {
    const raw = mutableClone(appendThree().snapshot());
    payloadRecord(raw, 0)['status'] = 'laundered';
    expect(() => AppendOnlyEventJournal.restore(raw)).toThrow(
      /payload tampered/u,
    );
  });

  it('detects sequence, stream, chain, event-digest, and head drift', () => {
    const cases: Array<{ raw: unknown; error: RegExp }> = [];

    const sequence = mutableClone(appendThree().snapshot());
    eventRecord(sequence, 1)['sequence'] = 9;
    cases.push({ raw: sequence, error: /sequence break/u });

    const stream = mutableClone(appendThree().snapshot());
    eventRecord(stream, 1)['stream_id'] = 'workspace_2';
    cases.push({ raw: stream, error: /crosses streams/u });

    const chain = mutableClone(appendThree().snapshot());
    eventRecord(chain, 1)['previous_digest'] = GENESIS_DIGEST;
    cases.push({ raw: chain, error: /chain break/u });

    const digest = mutableClone(appendThree().snapshot());
    eventRecord(digest, 1)['digest'] = `sha256:${'f'.repeat(64)}`;
    cases.push({ raw: digest, error: /digest tampered/u });

    const head = mutableClone(appendThree().snapshot()) as Record<
      string,
      unknown
    >;
    head['journal_head_digest'] = GENESIS_DIGEST;
    cases.push({ raw: head, error: /head does not match/u });

    for (const candidate of cases) {
      expect(() => AppendOnlyEventJournal.restore(candidate.raw)).toThrow(
        candidate.error,
      );
    }
  });

  it('rejects broken length, duplicate identifiers, unknown fields, and headers', () => {
    const length = mutableClone(appendThree().snapshot()) as Record<
      string,
      unknown
    >;
    length['event_count'] = 2;
    expect(() => AppendOnlyEventJournal.restore(length)).toThrow(
      /journal length/u,
    );

    const duplicateOperation = mutableClone(appendThree().snapshot());
    eventRecord(duplicateOperation, 1)['operation_id'] =
      eventRecord(duplicateOperation, 0)['operation_id'];
    expect(() => AppendOnlyEventJournal.restore(duplicateOperation)).toThrow(
      /duplicate journal operation_id/u,
    );

    const duplicateEvent = mutableClone(appendThree().snapshot());
    eventRecord(duplicateEvent, 1)['event_id'] =
      eventRecord(duplicateEvent, 0)['event_id'];
    expect(() => AppendOnlyEventJournal.restore(duplicateEvent)).toThrow(
      /duplicate journal event_id/u,
    );

    const extraField = mutableClone(appendThree().snapshot());
    eventRecord(extraField, 0)['unreviewed_authority'] = true;
    expect(() => AppendOnlyEventJournal.restore(extraField)).toThrow(
      /unsupported or missing fields/u,
    );

    const wrongVersion = mutableClone(appendThree().snapshot()) as Record<
      string,
      unknown
    >;
    wrongVersion['schema_version'] = 'future';
    expect(() => AppendOnlyEventJournal.restore(wrongVersion)).toThrow(
      /unsupported/u,
    );
  });

  it('produces byte-identical canonical snapshots after restore', () => {
    const journal = appendThree();
    const restored = AppendOnlyEventJournal.restore(journal.snapshot());

    expect(canonicalJson(restored.snapshot())).toBe(
      canonicalJson(journal.snapshot()),
    );
  });
});

describe('frozen pre-severance schema tag (ADR-004)', () => {
  const legacyEvent = ((): JournalEvent => {
    const payload = { note: 'sealed before severance' };
    const body = {
      schema_version: FROZEN_V1_EVENT_SCHEMA_VERSION,
      sequence: 1,
      stream_id: 'workspace-legacy',
      event_id: 'evt-legacy-1',
      operation_id: 'op-legacy-1',
      actor_id: 'controller',
      event_type: 'SOURCE_CAPTURED',
      created_at: '2026-08-05T10:00:00.000Z',
      payload,
      payload_digest: sha256CanonicalJson(payload),
      previous_digest: GENESIS_DIGEST,
    };
    return { ...body, digest: sha256CanonicalJson(body) } as JournalEvent;
  })();

  it('restores a chain whose sealed events carry the frozen tag verbatim', () => {
    const restored = AppendOnlyEventJournal.restore({
      snapshot_kind: 'continuum_event_journal_snapshot',
      schema_version: SNAPSHOT_SCHEMA_VERSION,
      stream_id: 'workspace-legacy',
      event_count: 1,
      journal: [legacyEvent],
      journal_head_digest: legacyEvent.digest,
    });
    expect(restored.events()[0]?.schema_version).toBe(
      FROZEN_V1_EVENT_SCHEMA_VERSION,
    );
  });

  it('appends new events with the current tag onto a frozen-tag chain and round-trips', () => {
    const restored = AppendOnlyEventJournal.restore({
      snapshot_kind: 'continuum_event_journal_snapshot',
      schema_version: SNAPSHOT_SCHEMA_VERSION,
      stream_id: 'workspace-legacy',
      event_count: 1,
      journal: [legacyEvent],
      journal_head_digest: legacyEvent.digest,
    });
    const appended = restored.append(request(2));
    expect(appended.event.schema_version).toBe(EVENT_SCHEMA_VERSION);
    expect(appended.event.previous_digest).toBe(legacyEvent.digest);

    const roundTrip = AppendOnlyEventJournal.restore(restored.snapshot());
    expect(roundTrip.events().map((event) => event.schema_version)).toEqual([
      FROZEN_V1_EVENT_SCHEMA_VERSION,
      EVENT_SCHEMA_VERSION,
    ]);
  });

  it('still rejects tags outside the accepted set', () => {
    const forged = { ...legacyEvent, schema_version: 'continuum.other.v9' };
    expect(() =>
      AppendOnlyEventJournal.restore({
        snapshot_kind: 'continuum_event_journal_snapshot',
        schema_version: SNAPSHOT_SCHEMA_VERSION,
        stream_id: 'workspace-legacy',
        event_count: 1,
        journal: [forged],
        journal_head_digest: forged.digest,
      }),
    ).toThrow(/schema_version is unsupported/u);
  });
});
