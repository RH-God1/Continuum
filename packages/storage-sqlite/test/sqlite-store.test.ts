import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it } from 'vitest';

import {
  type HumanApprovalDecision,
  type MemoryCandidate,
  type MemoryRecord,
  type SourceEvent,
} from '@continuum/contracts';
import {
  canonicalJson,
  sha256CanonicalJson,
  sha256Utf8,
} from '@continuum/memory-kernel';
import {
  bindEvidenceToMemory,
  buildLocalAbstentionAnswer,
  groundedContextNonce,
  materializeProposal,
  transitionMemory,
} from '@continuum/memory-domain';

import {
  CONTINUUM_SQLITE_APPLICATION_ID,
  ContinuumSQLiteStore,
  type AppendDomainEventInput,
} from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });
const CANONICAL_TASK_TEMP_ROOT = realpathSync(TASK_TEMP_ROOT);

const stores: ContinuumSQLiteStore[] = [];
const taskDirectories: string[] = [];

const openStore = (
  databasePath: string,
  options: {
    allowInMemory?: boolean;
    timeoutMs?: number;
    journalAnchorPath?: string;
    allowJournalAnchorBootstrap?: boolean;
  } = {},
): ContinuumSQLiteStore => {
  const store = ContinuumSQLiteStore.open({ databasePath, ...options });
  stores.push(store);
  return store;
};

const taskDirectory = (): string => {
  const directory = mkdtempSync(
    join(CANONICAL_TASK_TEMP_ROOT, 'storage-sqlite-'),
  );
  taskDirectories.push(directory);
  return directory;
};

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const directory of taskDirectories.splice(0)) {
    const canonicalPrefix = `${CANONICAL_TASK_TEMP_ROOT}/storage-sqlite-`;
    if (!directory.startsWith(canonicalPrefix)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`;

const timestamp = (minute: number): string =>
  new Date(Date.UTC(2026, 7, 5, 12, minute, 0, 0)).toISOString();

const digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;

const IDS = Object.freeze({
  user: prefixedId('usr', 1),
  controller: prefixedId('svc', 2),
});

interface FixtureOptions {
  readonly workspaceSeed?: number;
  readonly sourceSeed?: number;
  readonly memorySeed?: number;
  readonly eventSeed?: number;
  readonly quote?: string;
  readonly canonicalClaim?: string;
  readonly conflictKey?: string;
  readonly scopePath?: string;
}

interface ProposedFixture {
  readonly workspaceId: string;
  readonly source: SourceEvent;
  readonly candidate: MemoryCandidate;
  readonly proposed: MemoryRecord;
  readonly eventSeed: number;
}

interface PendingFixture extends ProposedFixture {
  readonly evidenceBound: MemoryRecord;
  readonly pending: MemoryRecord;
}

interface ActiveFixture extends PendingFixture {
  readonly active: MemoryRecord;
}

const appendInput = (
  fixture: Pick<ProposedFixture, 'workspaceId' | 'eventSeed'>,
  offset: number,
  eventType: AppendDomainEventInput['eventType'],
  createdAt: string,
  payload: unknown,
  actorId = IDS.controller,
): AppendDomainEventInput => ({
  workspaceId: fixture.workspaceId,
  eventId: prefixedId('evt', fixture.eventSeed + offset),
  operationId: prefixedId('op', fixture.eventSeed + offset),
  actorId,
  eventType,
  createdAt,
  payload,
});

const seedProposed = (
  store: ContinuumSQLiteStore,
  options: FixtureOptions = {},
): ProposedFixture => {
  const workspaceSeed = options.workspaceSeed ?? 10;
  const sourceSeed = options.sourceSeed ?? 20;
  const memorySeed = options.memorySeed ?? 30;
  const eventSeed = options.eventSeed ?? 100;
  const quote = options.quote ?? '我们决定采用暖色模拟胶片质感';
  const rawText = `项目会议记录：${quote}。`;
  const startOffset = rawText.indexOf(quote);
  const workspaceId = prefixedId('wsp', workspaceSeed);
  const source: SourceEvent = {
    protocol: 'continuum.source-event.v1',
    sourceEventId: prefixedId('src', sourceSeed),
    workspaceId,
    sourceType: 'meeting',
    authorId: IDS.user,
    rawText,
    rawTextSha256: digest(rawText),
    occurredAt: timestamp(0),
    createdAt: timestamp(0),
  };
  const candidate: MemoryCandidate = {
    type: 'decision',
    subject: 'visual style',
    canonicalClaim:
      options.canonicalClaim ?? 'Use warm analogue film texture',
    conflictKey: options.conflictKey ?? 'visual.primary_style',
    scopePath: options.scopePath ?? '/projects/neon-garden',
    epistemicMode: 'observed',
    quote,
    startOffset,
    endOffset: startOffset + quote.length,
    offsetUnit: 'utf16_code_unit',
    rationale: null,
    modelConfidence: 1,
  };
  const proposed = materializeProposal({
    memoryId: prefixedId('mem', memorySeed),
    workspaceId,
    candidate,
    createdAt: timestamp(0),
  });
  const fixture = { workspaceId, source, candidate, proposed, eventSeed };

  store.appendDomainEvent(
    appendInput(
      fixture,
      0,
      'SOURCE_CAPTURED',
      timestamp(0),
      { source },
      IDS.user,
    ),
  );
  store.appendDomainEvent(
    appendInput(fixture, 1, 'MEMORY_PROPOSED', timestamp(0), {
      sourceEventId: source.sourceEventId,
      memory: proposed,
    }),
  );
  return fixture;
};

const seedPending = (
  store: ContinuumSQLiteStore,
  options: FixtureOptions = {},
): PendingFixture => {
  const fixture = seedProposed(store, options);
  const bound = bindEvidenceToMemory(
    fixture.proposed,
    fixture.source,
    fixture.candidate,
    {
      memoryId: fixture.proposed.memoryId,
      expectedVersion: fixture.proposed.version,
      fromStatus: fixture.proposed.status,
      toStatus: 'evidence_bound',
      actor: { kind: 'controller', actorId: IDS.controller },
      occurredAt: timestamp(1),
      supersededBy: null,
    },
  );
  store.appendDomainEvent(
    appendInput(fixture, 2, 'EVIDENCE_BOUND', timestamp(1), {
      memory: bound.memory,
      binding: bound.binding,
    }),
  );
  const pending = transitionMemory(bound.memory, {
    memoryId: bound.memory.memoryId,
    expectedVersion: bound.memory.version,
    fromStatus: bound.memory.status,
    toStatus: 'pending_review',
    actor: { kind: 'controller', actorId: IDS.controller },
    occurredAt: timestamp(2),
    supersededBy: null,
  });
  store.appendDomainEvent(
    appendInput(
      fixture,
      3,
      'MEMORY_SUBMITTED_FOR_REVIEW',
      timestamp(2),
      { memory: pending },
    ),
  );
  return { ...fixture, evidenceBound: bound.memory, pending };
};

const approve = (
  store: ContinuumSQLiteStore,
  fixture: PendingFixture,
  minute = 3,
  eventOffset = 4,
): MemoryRecord => {
  const approved = transitionMemory(fixture.pending, {
    memoryId: fixture.pending.memoryId,
    expectedVersion: fixture.pending.version,
    fromStatus: fixture.pending.status,
    toStatus: 'active',
    actor: { kind: 'human', actorId: IDS.user },
    occurredAt: timestamp(minute),
    supersededBy: null,
  });
  const decision: HumanApprovalDecision = {
    protocol: 'continuum.human-approval.v1',
    memoryId: approved.memoryId,
    expectedVersion: fixture.pending.version,
    decision: 'APPROVE',
    decidedBy: IDS.user,
    decidedAt: timestamp(minute),
    rationale: 'Explicit human approval in the Continuum review gate.',
  };
  store.appendDomainEvent(
    appendInput(
      fixture,
      eventOffset,
      'MEMORY_APPROVED',
      timestamp(minute),
      { memory: approved, decision },
      IDS.user,
    ),
  );
  return approved;
};

const seedActive = (
  store: ContinuumSQLiteStore,
  options: FixtureOptions = {},
): ActiveFixture => {
  const pending = seedPending(store, options);
  return { ...pending, active: approve(store, pending) };
};

describe('SQLite authority bootstrap and identity', () => {
  it('requires explicit test authorization for in-memory storage', () => {
    expect(() => ContinuumSQLiteStore.open({ databasePath: ':memory:' })).toThrow(
      /explicit test-only authorization/u,
    );

    const store = openStore(':memory:', { allowInMemory: true });
    expect(store.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      eventCount: 0,
      workspaceCount: 0,
      fts5: true,
    });
  });

  it('sets a product identity and refuses a database owned by another product', () => {
    const directory = taskDirectory();
    const validPath = join(directory, 'continuum.sqlite');
    const store = openStore(validPath);
    expect(store.status().databasePath).toBe(validPath);
    store.close();

    const validDatabase = new DatabaseSync(validPath);
    const applicationId = validDatabase
      .prepare('PRAGMA application_id')
      .get() as { application_id: number };
    expect(applicationId.application_id).toBe(
      CONTINUUM_SQLITE_APPLICATION_ID,
    );
    validDatabase.close();

    const foreignPath = join(directory, 'foreign.sqlite');
    const foreignDatabase = new DatabaseSync(foreignPath);
    foreignDatabase.exec('PRAGMA application_id = 12345');
    foreignDatabase.close();
    expect(() => ContinuumSQLiteStore.open({ databasePath: foreignPath })).toThrow(
      /different product/u,
    );
  });

  it('requires explicit external-anchor bootstrap and detects a valid journal tail being removed', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const anchorPath = join(taskDirectory(), 'continuum-anchor.sqlite');
    expect(() =>
      ContinuumSQLiteStore.open({ databasePath, journalAnchorPath: anchorPath }),
    ).toThrow(/bootstrap must be explicit/u);

    const store = openStore(databasePath, {
      journalAnchorPath: anchorPath,
      allowJournalAnchorBootstrap: true,
    });
    expect(store.status()).toMatchObject({
      mode: 'READ_WRITE',
      journalAnchorPath: anchorPath,
      journalTailAnchor: 'verified',
    });
    seedProposed(store);
    store.close();

    const anchored = new DatabaseSync(anchorPath, { readOnly: true });
    const checkpointCount = anchored
      .prepare(
        'SELECT COUNT(*) AS count FROM anchor_checkpoints',
      )
      .get() as { count: number };
    expect(checkpointCount.count).toBeGreaterThan(1);
    anchored.close();

    const verified = openStore(databasePath, { journalAnchorPath: anchorPath });
    expect(verified.status().journalTailAnchor).toBe('verified');
    verified.close();

    // The remaining prefix is internally valid: only the external head vector
    // can prove that its complete second event was removed.
    const raw = new DatabaseSync(databasePath, { defensive: false });
    raw.exec(`
      PRAGMA foreign_keys = OFF;
      DROP TRIGGER memory_events_no_delete;
      DELETE FROM memory_events
      WHERE global_sequence = (SELECT MAX(global_sequence) FROM memory_events);
    `);
    raw.close();

    const damaged = openStore(databasePath, { journalAnchorPath: anchorPath });
    expect(damaged.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
      journalTailAnchor: 'failed',
    });
    expect(damaged.status().issues.join('\n')).toMatch(
      /external journal anchor does not match/u,
    );
  });
});

describe('append-only authority, projections, and replay', () => {
  it('persists a complete source-to-active-memory path and indexes only active memory', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const pending = seedPending(store);

    expect(store.searchMemories(pending.workspaceId, 'warm analogue')).toEqual(
      [],
    );
    const active = approve(store, pending);
    expect(store.status()).toMatchObject({
      mode: 'READ_WRITE',
      eventCount: 5,
      workspaceCount: 1,
    });
    expect(store.getSource(pending.source.sourceEventId)).toEqual(
      pending.source,
    );
    expect(store.getMemory(active.memoryId)).toEqual(active);
    expect(store.searchMemories(active.workspaceId, 'warm analogue')).toEqual([
      expect.objectContaining({ memory: active }),
    ]);

    const authorityBeforeRestart = store.exportRawAuthority();
    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.exportRawAuthority()).toEqual(authorityBeforeRestart);
    expect(reopened.getMemory(active.memoryId)).toEqual(active);
    expect(reopened.readEvents(active.workspaceId).at(-1)?.sequence).toBe(5);
  });

  it('returns the prior result for an exact operation retry and rejects identity drift atomically', () => {
    const store = openStore(':memory:', { allowInMemory: true });
    const workspaceId = prefixedId('wsp', 40);
    const source: SourceEvent = {
      protocol: 'continuum.source-event.v1',
      sourceEventId: prefixedId('src', 41),
      workspaceId,
      sourceType: 'manual',
      authorId: IDS.user,
      rawText: 'Exact retry source',
      rawTextSha256: digest('Exact retry source'),
      occurredAt: timestamp(0),
      createdAt: timestamp(0),
    };
    const request: AppendDomainEventInput = {
      workspaceId,
      eventId: prefixedId('evt', 42),
      operationId: prefixedId('op', 42),
      actorId: IDS.user,
      eventType: 'SOURCE_CAPTURED',
      createdAt: timestamp(0),
      payload: { source },
    };

    expect(store.appendDomainEvent(request).disposition).toBe('appended');
    expect(store.appendDomainEvent(request).disposition).toBe(
      'no_effect_prior_result',
    );
    expect(() =>
      store.appendDomainEvent({
        ...request,
        eventId: prefixedId('evt', 43),
      }),
    ).toThrow(/operation_id .* conflicts/u);
    expect(() =>
      store.appendDomainEvent({
        ...request,
        operationId: prefixedId('op', 43),
      }),
    ).toThrow(/event_id .* conflicts/u);
    expect(store.status().eventCount).toBe(1);
    expect(store.readEvents(workspaceId)).toHaveLength(1);
  });

  it('binds a source capture event actor to the immutable source author', () => {
    const store = openStore(':memory:', { allowInMemory: true });
    const workspaceId = prefixedId('wsp', 45);
    const source: SourceEvent = {
      protocol: 'continuum.source-event.v1',
      sourceEventId: prefixedId('src', 46),
      workspaceId,
      sourceType: 'manual',
      authorId: IDS.user,
      rawText: 'Actor-bound source',
      rawTextSha256: digest('Actor-bound source'),
      occurredAt: timestamp(0),
      createdAt: timestamp(0),
    };
    expect(() =>
      store.appendDomainEvent({
        workspaceId,
        eventId: prefixedId('evt', 47),
        operationId: prefixedId('op', 47),
        actorId: IDS.controller,
        eventType: 'SOURCE_CAPTURED',
        createdAt: timestamp(0),
        payload: { source },
      }),
    ).toThrow(/actor does not match source author/u);
    expect(store.status().eventCount).toBe(0);
    expect(store.getSource(source.sourceEventId)).toBeNull();
    store.close();
  });

  it('rolls back the authority event when evidence or actor validation fails', () => {
    const store = openStore(':memory:', { allowInMemory: true });
    const fixture = seedProposed(store);
    const bound = bindEvidenceToMemory(
      fixture.proposed,
      fixture.source,
      fixture.candidate,
      {
        memoryId: fixture.proposed.memoryId,
        expectedVersion: fixture.proposed.version,
        fromStatus: fixture.proposed.status,
        toStatus: 'evidence_bound',
        actor: { kind: 'controller', actorId: IDS.controller },
        occurredAt: timestamp(1),
        supersededBy: null,
      },
    );
    const absentSourceBinding = {
      ...bound.binding,
      sourceEventId: prefixedId('src', 999),
    };
    expect(() =>
      store.appendDomainEvent(
        appendInput(fixture, 2, 'EVIDENCE_BOUND', timestamp(1), {
          memory: bound.memory,
          binding: absentSourceBinding,
        }),
      ),
    ).toThrow(/evidence source is absent/u);
    expect(store.readEvents(fixture.workspaceId)).toHaveLength(2);
    expect(store.getMemory(fixture.proposed.memoryId)).toEqual(
      fixture.proposed,
    );

    expect(() =>
      store.appendDomainEvent(
        appendInput(
          fixture,
          3,
          'EVIDENCE_BOUND',
          timestamp(1),
          { memory: bound.memory, binding: bound.binding },
          IDS.user,
        ),
      ),
    ).toThrow();
    expect(store.readEvents(fixture.workspaceId)).toHaveLength(2);
  });

  it('rebuilds every derived view after the projections are erased', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const fixture = seedActive(store);
    const authority = store.exportRawAuthority();
    store.close();

    const raw = new DatabaseSync(databasePath);
    raw.exec(`
      PRAGMA foreign_keys = OFF;
      DELETE FROM memory_evidence;
      DELETE FROM memory_conflicts;
      DELETE FROM memory_search;
      DELETE FROM memory_current;
      DELETE FROM source_events;
      DELETE FROM projection_heads;
    `);
    raw.close();

    const rebuilt = openStore(databasePath);
    expect(rebuilt.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      eventCount: 5,
    });
    expect(rebuilt.exportRawAuthority()).toEqual(authority);
    expect(rebuilt.getSource(fixture.source.sourceEventId)).toEqual(
      fixture.source,
    );
    expect(rebuilt.getMemory(fixture.active.memoryId)).toEqual(fixture.active);
    expect(
      rebuilt.searchMemories(fixture.workspaceId, 'warm analogue'),
    ).toHaveLength(1);
  });

  it('preserves independent workspace chains and isolates lists and search', () => {
    const store = openStore(':memory:', { allowInMemory: true });
    const alpha = seedActive(store, {
      workspaceSeed: 1000,
      sourceSeed: 1001,
      memorySeed: 1002,
      eventSeed: 1100,
      quote: 'Alpha 项目采用琥珀色胶片',
      canonicalClaim: 'Alpha uses amber analogue texture',
      scopePath: '/projects/alpha',
    });
    const beta = seedActive(store, {
      workspaceSeed: 2000,
      sourceSeed: 2001,
      memorySeed: 2002,
      eventSeed: 2100,
      quote: 'Beta 项目采用蓝色水彩',
      canonicalClaim: 'Beta uses blue watercolor texture',
      scopePath: '/projects/beta',
    });

    expect(store.status()).toMatchObject({ eventCount: 10, workspaceCount: 2 });
    expect(store.readEvents(alpha.workspaceId).map((event) => event.sequence)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(store.readEvents(beta.workspaceId).map((event) => event.sequence)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(store.listMemories(alpha.workspaceId)).toEqual([alpha.active]);
    expect(store.listMemories(beta.workspaceId)).toEqual([beta.active]);
    expect(store.searchMemories(alpha.workspaceId, 'Alpha')).toHaveLength(1);
    expect(store.searchMemories(alpha.workspaceId, 'Beta')).toEqual([]);
  });
});

describe('failure, concurrency, and recovery gates', () => {
  it('enforces append-only triggers against direct UPDATE and DELETE', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    seedProposed(store);
    store.close();

    const raw = new DatabaseSync(databasePath);
    expect(() =>
      raw.exec("UPDATE memory_events SET actor_id = 'svc_tampered'"),
    ).toThrow(/append-only/u);
    expect(() => raw.exec('DELETE FROM memory_events')).toThrow(/append-only/u);
    raw.close();
  });

  it('enters fail-closed read-only mode when an old event is changed', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const fixture = seedActive(store);
    store.close();

    const raw = new DatabaseSync(databasePath, { defensive: false });
    raw.exec(`
      DROP TRIGGER memory_events_no_update;
      UPDATE memory_events
      SET payload_json = replace(payload_json, 'warm', 'cold')
      WHERE event_type = 'MEMORY_PROPOSED';
    `);
    raw.close();

    const damaged = openStore(databasePath);
    expect(damaged.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
      eventCount: 5,
    });
    expect(damaged.status().issues.join('\n')).toMatch(/tampered/u);
    expect(damaged.listMemories(fixture.workspaceId)).toEqual([
      fixture.active,
    ]);
    expect(damaged.exportRawAuthority()).toHaveLength(5);
    expect(() =>
      damaged.appendDomainEvent(
        appendInput(
          fixture,
          99,
          'SOURCE_CAPTURED',
          timestamp(9),
          { source: fixture.source },
          IDS.user,
        ),
      ),
    ).toThrow(/read-only because authority integrity failed/u);
  });

  it('does not partially append while another writer owns the immediate transaction', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const first = openStore(databasePath, { timeoutMs: 10 });
    const observer = openStore(databasePath, { timeoutMs: 10 });
    const rawWriter = new DatabaseSync(databasePath, { timeout: 10 });
    rawWriter.exec('BEGIN IMMEDIATE');

    const workspaceId = prefixedId('wsp', 3000);
    const source: SourceEvent = {
      protocol: 'continuum.source-event.v1',
      sourceEventId: prefixedId('src', 3001),
      workspaceId,
      sourceType: 'manual',
      authorId: IDS.user,
      rawText: 'Locked write',
      rawTextSha256: digest('Locked write'),
      occurredAt: timestamp(0),
      createdAt: timestamp(0),
    };
    const request: AppendDomainEventInput = {
      workspaceId,
      eventId: prefixedId('evt', 3002),
      operationId: prefixedId('op', 3002),
      actorId: IDS.user,
      eventType: 'SOURCE_CAPTURED',
      createdAt: timestamp(0),
      payload: { source },
    };

    expect(() => first.appendDomainEvent(request)).toThrow(/locked|busy/u);
    expect(first.status().eventCount).toBe(0);
    rawWriter.exec('COMMIT');
    rawWriter.close();
    expect(first.appendDomainEvent(request).event.sequence).toBe(1);
    expect(observer.readEvents(workspaceId)).toHaveLength(1);
  });

  it('allows only one stale-CAS approval to become authoritative', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const first = openStore(databasePath);
    const second = openStore(databasePath);
    const fixture = seedPending(first);
    const active = approve(first, fixture, 3, 4);

    const staleActive = transitionMemory(fixture.pending, {
      memoryId: fixture.pending.memoryId,
      expectedVersion: fixture.pending.version,
      fromStatus: fixture.pending.status,
      toStatus: 'active',
      actor: { kind: 'human', actorId: IDS.user },
      occurredAt: timestamp(4),
      supersededBy: null,
    });
    const staleDecision: HumanApprovalDecision = {
      protocol: 'continuum.human-approval.v1',
      memoryId: staleActive.memoryId,
      expectedVersion: fixture.pending.version,
      decision: 'APPROVE',
      decidedBy: IDS.user,
      decidedAt: timestamp(4),
      rationale: 'A competing approval based on the stale review version.',
    };
    expect(() =>
      second.appendDomainEvent(
        appendInput(
          fixture,
          5,
          'MEMORY_APPROVED',
          timestamp(4),
          { memory: staleActive, decision: staleDecision },
          IDS.user,
        ),
      ),
    ).toThrow(/next CAS value/u);
    expect(first.readEvents(fixture.workspaceId)).toHaveLength(5);
    expect(second.getMemory(active.memoryId)).toEqual(active);
  });

  it('supports a checkpointed cold-file copy that reopens with identical authority and state', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const copyPath = join(directory, 'continuum-recovery-copy.sqlite');
    const store = openStore(databasePath);
    const fixture = seedActive(store);
    const authority = store.exportRawAuthority();
    const state = store.listMemories(fixture.workspaceId);
    const events = store.readEvents(fixture.workspaceId);
    store.close();

    copyFileSync(databasePath, copyPath);
    const recovered = openStore(copyPath);
    expect(recovered.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      eventCount: 5,
    });
    expect(recovered.exportRawAuthority()).toEqual(authority);
    expect(recovered.listMemories(fixture.workspaceId)).toEqual(state);
    expect(canonicalJson(recovered.readEvents(fixture.workspaceId))).toBe(
      canonicalJson(events),
    );
  });
});

describe('atomic capture support and durable Minds handoff', () => {
  it('rolls back an entire multi-event batch when a later projection is invalid', () => {
    const store = openStore(':memory:', { allowInMemory: true });
    const fixture = seedProposed(store);
    const bound = bindEvidenceToMemory(
      fixture.proposed,
      fixture.source,
      fixture.candidate,
      {
        memoryId: fixture.proposed.memoryId,
        expectedVersion: fixture.proposed.version,
        fromStatus: fixture.proposed.status,
        toStatus: 'evidence_bound',
        actor: { kind: 'controller', actorId: IDS.controller },
        occurredAt: timestamp(1),
        supersededBy: null,
      },
    );
    const pending = transitionMemory(bound.memory, {
      memoryId: bound.memory.memoryId,
      expectedVersion: bound.memory.version,
      fromStatus: bound.memory.status,
      toStatus: 'pending_review',
      actor: { kind: 'controller', actorId: IDS.controller },
      occurredAt: timestamp(2),
      supersededBy: null,
    });

    expect(() =>
      store.appendDomainEvents([
        appendInput(fixture, 2, 'EVIDENCE_BOUND', timestamp(1), {
          memory: bound.memory,
          binding: bound.binding,
        }),
        appendInput(
          fixture,
          3,
          'MEMORY_SUBMITTED_FOR_REVIEW',
          timestamp(2),
          {
            memory: {
              ...pending,
              canonicalClaim: 'An illegal in-place claim rewrite',
            },
          },
        ),
      ]),
    ).toThrow(/rewrite immutable content/u);
    expect(store.readEvents(fixture.workspaceId)).toHaveLength(2);
    expect(store.getMemory(fixture.proposed.memoryId)).toEqual(
      fixture.proposed,
    );
    expect(store.getEvidenceBindings(fixture.proposed.memoryId)).toEqual([]);
  });

  it('persists append-only Minds audit and validated extraction records idempotently', () => {
    const store = openStore(':memory:', { allowInMemory: true });
    const fixture = seedProposed(store);
    const interactionId = prefixedId('min', 4000);
    const replyFingerprint = digest('reply-fingerprint');
    const started = {
      protocol: 'continuum.minds-audit.v1',
      interactionId,
      phase: 'STARTED' as const,
      task: 'capture' as const,
      workspaceId: fixture.workspaceId,
      alias: 'ctm-00000000000000000000-capture',
      requestSha256: digest('request'),
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: 'none' as const,
      cognitionBalanceBefore: null,
      errorCode: null,
      occurredAt: timestamp(1),
    };
    const completed = {
      ...started,
      phase: 'COMPLETED' as const,
      replySha256: digest('reply'),
      replyFingerprint,
      deliveryPath: 'wait_for_reply' as const,
      cognitionBalanceBefore: 100,
      occurredAt: timestamp(2),
    };
    expect(
      store.appendMindsAuditRecord({
        interactionId,
        phase: 'STARTED',
        task: 'capture',
        workspaceId: fixture.workspaceId,
        replyFingerprint: null,
        createdAt: timestamp(1),
        record: started,
      }).disposition,
    ).toBe('appended');
    expect(
      store.appendMindsAuditRecord({
        interactionId,
        phase: 'STARTED',
        task: 'capture',
        workspaceId: fixture.workspaceId,
        replyFingerprint: null,
        createdAt: timestamp(1),
        record: started,
      }).disposition,
    ).toBe('no_effect_prior_result');
    expect(() =>
      store.appendMindsAuditRecord({
        interactionId,
        phase: 'COMPLETED',
        task: 'capture',
        workspaceId: fixture.workspaceId,
        replyFingerprint,
        createdAt: timestamp(2),
        record: completed,
      }),
    ).toThrow(/commitCaptureCompletion/u);

    const memoryProposal = {
      protocol: 'continuum.memory.v1',
      sourceEventId: fixture.source.sourceEventId,
      candidates: [fixture.candidate],
    };
    const receipt = {
      protocol: 'continuum.minds-invocation-receipt.v1',
      interactionId,
      replyFingerprint,
      completedAt: timestamp(2),
    };
    const auditInput = {
      interactionId,
      phase: 'COMPLETED' as const,
      task: 'capture' as const,
      workspaceId: fixture.workspaceId,
      replyFingerprint,
      createdAt: timestamp(2),
      record: completed,
    };
    const extractionInput = {
      sourceEventId: fixture.source.sourceEventId,
      workspaceId: fixture.workspaceId,
      replyFingerprint,
      proposal: memoryProposal,
      receipt,
      createdAt: timestamp(2),
    };
    expect(
      store.commitCaptureCompletion({
        audit: auditInput,
        extraction: extractionInput,
      }),
    ).toEqual({
      disposition: 'committed',
      auditDisposition: 'appended',
      extractionDisposition: 'appended',
    });
    expect(
      store.commitCaptureCompletion({
        audit: auditInput,
        extraction: extractionInput,
      }),
    ).toEqual({
      disposition: 'already_committed',
      auditDisposition: 'no_effect_prior_result',
      extractionDisposition: 'no_effect_prior_result',
    });

    const duplicateInteraction = prefixedId('min', 4001);
    expect(() =>
      store.commitCaptureCompletion({
        audit: {
          ...auditInput,
          interactionId: duplicateInteraction,
          record: { ...completed, interactionId: duplicateInteraction },
        },
        extraction: extractionInput,
      }),
    ).toThrow(/already recorded by another interaction/u);
    expect(() =>
      store.commitCaptureCompletion({
        audit: auditInput,
        extraction: {
          ...extractionInput,
          receipt: { ...receipt, completedAt: timestamp(3) },
        },
      }),
    ).toThrow(/index fields do not match/u);
    expect(() =>
      store.commitCaptureCompletion({
        audit: { ...auditInput, replyFingerprint: digest('other-fingerprint') },
        extraction: extractionInput,
      }),
    ).toThrow(/canonical record|not the same result/u);
    expect(store.getValidatedExtraction(fixture.source.sourceEventId)).toMatchObject(
      extractionInput,
    );
    expect(store.listMindsAuditRecords(fixture.workspaceId)).toEqual([
      started,
      completed,
    ]);
    expect(store.status()).toMatchObject({
      mindsAuditCount: 2,
      validatedExtractionCount: 1,
    });

    const conversationInteraction = prefixedId('min', 4002);
    const conversationFingerprint = digest('conversation-reply');
    expect(() =>
      store.appendMindsAuditRecord({
        interactionId: conversationInteraction,
        phase: 'COMPLETED',
        task: 'conversation',
        workspaceId: fixture.workspaceId,
        replyFingerprint: conversationFingerprint,
        createdAt: timestamp(2),
        record: {
          ...completed,
          interactionId: conversationInteraction,
          task: 'conversation' as const,
          replyFingerprint: conversationFingerprint,
        },
      }),
    ).toThrow(/commitGroundedCompletion/u);

    const probeInteraction = prefixedId('min', 4004);
    const probeFingerprint = digest('probe-reply');
    const probeCompleted = {
      ...completed,
      interactionId: probeInteraction,
      task: 'probe' as const,
      alias: 'ctm-00000000000000000000-probe',
      replyFingerprint: probeFingerprint,
    };
    expect(
      store.appendMindsAuditRecord({
        interactionId: probeInteraction,
        phase: 'COMPLETED',
        task: 'probe',
        workspaceId: fixture.workspaceId,
        replyFingerprint: probeFingerprint,
        createdAt: timestamp(2),
        record: probeCompleted,
      }).disposition,
    ).toBe('appended');
    expect(
      store.appendMindsAuditRecord({
        interactionId: prefixedId('min', 4005),
        phase: 'COMPLETED',
        task: 'probe',
        workspaceId: fixture.workspaceId,
        replyFingerprint: probeFingerprint,
        createdAt: timestamp(2),
        record: {
          ...probeCompleted,
          interactionId: prefixedId('min', 4005),
        },
      }).disposition,
    ).toBe('duplicate');
  });

  it('fails closed when the capture completion pairing is broken in either direction', () => {
    const commitFixtureInto = (
      store: ContinuumSQLiteStore,
    ): ReturnType<typeof seedProposed> => {
      const fixture = seedProposed(store);
      const interactionId = prefixedId('min', 4100);
      const replyFingerprint = digest('paired-reply');
      const completed = {
        protocol: 'continuum.minds-audit.v1',
        interactionId,
        phase: 'COMPLETED' as const,
        task: 'capture' as const,
        workspaceId: fixture.workspaceId,
        alias: 'ctm-00000000000000000000-capture',
        requestSha256: digest('request'),
        replySha256: digest('reply'),
        replyFingerprint,
        deliveryPath: 'wait_for_reply' as const,
        cognitionBalanceBefore: 100,
        errorCode: null,
        occurredAt: timestamp(2),
      };
      store.commitCaptureCompletion({
        audit: {
          interactionId,
          phase: 'COMPLETED',
          task: 'capture',
          workspaceId: fixture.workspaceId,
          replyFingerprint,
          createdAt: timestamp(2),
          record: completed,
        },
        extraction: {
          sourceEventId: fixture.source.sourceEventId,
          workspaceId: fixture.workspaceId,
          replyFingerprint,
          proposal: {
            protocol: 'continuum.memory.v1',
            sourceEventId: fixture.source.sourceEventId,
            candidates: [fixture.candidate],
          },
          receipt: {
            protocol: 'continuum.minds-invocation-receipt.v1',
            interactionId,
            replyFingerprint,
            completedAt: timestamp(2),
          },
          createdAt: timestamp(2),
        },
      });
      return fixture;
    };

    const missingExtractionPath = join(taskDirectory(), 'continuum.sqlite');
    const first = openStore(missingExtractionPath);
    commitFixtureInto(first);
    first.close();
    const rawExtraction = new DatabaseSync(missingExtractionPath, {
      defensive: false,
    });
    rawExtraction.exec(`
      DROP TRIGGER validated_extractions_no_delete;
      DELETE FROM validated_extractions;
    `);
    rawExtraction.close();
    const orphanAudit = openStore(missingExtractionPath);
    expect(orphanAudit.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(orphanAudit.status().issues.join('\n')).toMatch(
      /lacks its validated extraction/u,
    );

    const missingAuditPath = join(taskDirectory(), 'continuum-audit.sqlite');
    const second = openStore(missingAuditPath);
    commitFixtureInto(second);
    second.close();
    const rawAudit = new DatabaseSync(missingAuditPath, { defensive: false });
    rawAudit.exec(`
      DROP TRIGGER mind_audit_events_no_delete;
      DELETE FROM mind_audit_events WHERE phase = 'COMPLETED';
    `);
    rawAudit.close();
    const orphanExtraction = openStore(missingAuditPath);
    expect(orphanExtraction.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(orphanExtraction.status().issues.join('\n')).toMatch(
      /lacks its capture completion audit/u,
    );
  });

  it('plans conflict admission inside one transaction and rolls back invariant violations', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const alpha = seedActive(store);
    const beta = seedPending(store, {
      sourceSeed: 21,
      memorySeed: 31,
      eventSeed: 200,
      canonicalClaim: 'Use cold cyberpunk neon texture',
    });

    const illegalApproved = transitionMemory(beta.pending, {
      memoryId: beta.pending.memoryId,
      expectedVersion: beta.pending.version,
      fromStatus: beta.pending.status,
      toStatus: 'active',
      actor: { kind: 'human', actorId: IDS.user },
      occurredAt: timestamp(4),
      supersededBy: null,
    });
    const illegalDecision: HumanApprovalDecision = {
      protocol: 'continuum.human-approval.v1',
      memoryId: illegalApproved.memoryId,
      expectedVersion: beta.pending.version,
      decision: 'APPROVE',
      decidedBy: IDS.user,
      decidedAt: timestamp(4),
      rationale: 'An approval that skips conflict admission.',
    };
    expect(() =>
      store.planDomainEvents(() => [
        appendInput(
          beta,
          5,
          'MEMORY_APPROVED',
          timestamp(4),
          { memory: illegalApproved, decision: illegalDecision },
          IDS.user,
        ),
      ]),
    ).toThrow(/conflict admission invariant violated/u);
    expect(store.getMemory(beta.pending.memoryId)).toEqual(beta.pending);
    expect(store.readEvents(beta.workspaceId)).toHaveLength(9);

    let observedActives: readonly MemoryRecord[] = [];
    const conflictedBeta = transitionMemory(beta.pending, {
      memoryId: beta.pending.memoryId,
      expectedVersion: beta.pending.version,
      fromStatus: beta.pending.status,
      toStatus: 'conflicted',
      actor: { kind: 'controller', actorId: IDS.controller },
      occurredAt: timestamp(4),
      supersededBy: null,
    });
    const conflict = {
      protocol: 'continuum.memory-conflict.v1',
      conflictId: prefixedId('cfl', 7000),
      workspaceId: beta.workspaceId,
      conflictKey: beta.candidate.conflictKey,
      existingMemoryId: alpha.active.memoryId,
      proposedMemoryId: beta.pending.memoryId,
      status: 'unresolved' as const,
      detectedAt: timestamp(4),
      resolution: null,
      resolvedAt: null,
      resolvedBy: null,
    };
    store.planDomainEvents((view) => {
      observedActives = view.listActiveMemoriesByConflictKey(
        beta.workspaceId,
        beta.candidate.conflictKey,
      );
      return [
        appendInput(beta, 6, 'CONFLICT_DETECTED', timestamp(4), {
          memory: conflictedBeta,
          conflicts: [conflict],
        }),
      ];
    });
    expect(observedActives).toEqual([alpha.active]);
    expect(store.getMemory(beta.pending.memoryId)).toEqual(conflictedBeta);
    expect(
      store.listConflictsForProposedMemory(beta.pending.memoryId, 'unresolved'),
    ).toEqual([conflict]);

    const resolvedConflict = {
      ...conflict,
      status: 'resolved' as const,
      resolution: 'KEEP_EXISTING' as const,
      resolvedAt: timestamp(5),
      resolvedBy: IDS.user,
    };
    const rejectedBeta = transitionMemory(conflictedBeta, {
      memoryId: conflictedBeta.memoryId,
      expectedVersion: conflictedBeta.version,
      fromStatus: conflictedBeta.status,
      toStatus: 'rejected',
      actor: { kind: 'human', actorId: IDS.user },
      occurredAt: timestamp(5),
      supersededBy: null,
    });
    const rejectDecision: HumanApprovalDecision = {
      protocol: 'continuum.human-approval.v1',
      memoryId: rejectedBeta.memoryId,
      expectedVersion: conflictedBeta.version,
      decision: 'REJECT',
      decidedBy: IDS.user,
      decidedAt: timestamp(5),
      rationale: 'Keep the existing direction.',
    };
    store.planDomainEvents(() => [
      appendInput(
        beta,
        7,
        'MEMORY_REJECTED',
        timestamp(5),
        { memory: rejectedBeta, decision: rejectDecision },
        IDS.user,
      ),
      appendInput(
        beta,
        8,
        'CONFLICT_RESOLVED',
        timestamp(5),
        {
          conflicts: [resolvedConflict],
          resolution: {
            protocol: 'continuum.conflict-resolution-outcome.v1',
            action: 'KEEP_EXISTING',
            proposedMemoryId: beta.pending.memoryId,
            activatedMemoryId: null,
            rejectedMemoryId: beta.pending.memoryId,
            supersededMemoryIds: [],
            correctionSourceEventId: null,
            rationale: 'Keep the existing direction.',
          },
        },
        IDS.user,
      ),
    ]);
    expect(
      store.listConflictsForProposedMemory(beta.pending.memoryId, 'resolved'),
    ).toEqual([resolvedConflict]);
    store.close();

    const reopened = openStore(databasePath);
    expect(reopened.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
    });
    expect(reopened.getMemory(beta.pending.memoryId)).toEqual(rejectedBeta);
    expect(reopened.listConflicts(beta.workspaceId)).toEqual([resolvedConflict]);
    expect(reopened.getMemory(alpha.active.memoryId)).toEqual(alpha.active);
  });

  it('commits grounded receipts atomically with conversation audits and verifies the pairing on reopen', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const fixture = seedProposed(store);
    const requestId = prefixedId('req', 6000);
    const nonce = groundedContextNonce(requestId);
    const interactionId = prefixedId('min', 6000);
    const replyFingerprint = digest('grounded-reply');
    const answer = {
      protocol: 'continuum.grounded-answer.v1',
      contextNonce: nonce,
      answer: 'The direction is warm analogue film.',
      usedMemoryIds: [fixture.proposed.memoryId],
      uncertainty: 'partial' as const,
      unsupportedClaims: [],
    };
    const receipt = {
      protocol: 'continuum.grounded-context-receipt.v1',
      receiptId: prefixedId('gcr', 6000),
      requestId,
      workspaceId: fixture.workspaceId,
      scopePath: '/projects/neon-garden',
      askedAt: timestamp(3),
      contextNonce: nonce,
      questionSha256: digest('question'),
      contextSha256: digest('context'),
      answerSha256: sha256CanonicalJson(answer),
      answerOrigin: 'mind' as const,
      interactionId,
      replyFingerprint,
      aliasHistoryFingerprintBefore: null,
      journalSequence: 2,
      journalHeadDigest: digest('head'),
      eligibleMemoryCount: 1,
      selectionPolicy:
        'continuum.grounded-selection.scope-depth-then-memory-id.v1' as const,
      exclusionSummary: [],
      activeMemoryVersions: [
        {
          memoryId: fixture.proposed.memoryId,
          version: 4,
          memoryDigest: digest('memory'),
        },
      ],
      prohibitedMemoryIds: [],
      unresolvedConflictIds: [],
      createdAt: timestamp(3),
    };
    const auditRecord = {
      protocol: 'continuum.minds-audit.v1',
      interactionId,
      phase: 'COMPLETED' as const,
      task: 'conversation' as const,
      workspaceId: fixture.workspaceId,
      alias: 'ctm-00000000000000000000-conversation',
      requestSha256: digest('request'),
      replySha256: digest('reply'),
      replyFingerprint,
      deliveryPath: 'wait_for_reply' as const,
      cognitionBalanceBefore: 40,
      errorCode: null,
      occurredAt: timestamp(3),
    };
    const auditInput = {
      interactionId,
      phase: 'COMPLETED' as const,
      task: 'conversation' as const,
      workspaceId: fixture.workspaceId,
      replyFingerprint,
      createdAt: timestamp(3),
      record: auditRecord,
    };
    expect(
      store.commitGroundedCompletion({
        audit: auditInput,
        artifact: { receipt, answer },
      }).disposition,
    ).toBe('committed');
    expect(
      store.commitGroundedCompletion({
        audit: auditInput,
        artifact: { receipt, answer },
      }).disposition,
    ).toBe('already_committed');
    expect(() =>
      store.commitGroundedCompletion({
        audit: auditInput,
        artifact: {
          receipt: { ...receipt, questionSha256: digest('other-question') },
          answer,
        },
      }),
    ).toThrow(/identity drift/u);

    const racingInteraction = prefixedId('min', 6001);
    const racingFingerprint = digest('racing-reply');
    const racing = store.commitGroundedCompletion({
      audit: {
        ...auditInput,
        interactionId: racingInteraction,
        replyFingerprint: racingFingerprint,
        record: {
          ...auditRecord,
          interactionId: racingInteraction,
          replyFingerprint: racingFingerprint,
        },
      },
      artifact: {
        receipt: {
          ...receipt,
          interactionId: racingInteraction,
          replyFingerprint: racingFingerprint,
        },
        answer,
      },
    });
    expect(racing.disposition).toBe('superseded_by_prior');
    expect(racing.stored.receipt.interactionId).toBe(interactionId);

    const abstentionRequest = prefixedId('req', 6002);
    const abstentionAnswer = buildLocalAbstentionAnswer(abstentionRequest);
    const abstentionReceipt = {
      ...receipt,
      receiptId: prefixedId('gcr', 6002),
      requestId: abstentionRequest,
      contextNonce: groundedContextNonce(abstentionRequest),
      answerSha256: sha256CanonicalJson(abstentionAnswer),
      answerOrigin: 'local_abstention' as const,
      interactionId: null,
      replyFingerprint: null,
      aliasHistoryFingerprintBefore: null,
      eligibleMemoryCount: 0,
      activeMemoryVersions: [],
    };
    expect(
      store.saveLocalAbstentionReceipt({
        receipt: abstentionReceipt,
        answer: abstentionAnswer,
      }).disposition,
    ).toBe('committed');
    expect(() =>
      store.saveLocalAbstentionReceipt({
        receipt: {
          ...abstentionReceipt,
          requestId: prefixedId('req', 6003),
          receiptId: prefixedId('gcr', 6003),
          contextNonce: groundedContextNonce(prefixedId('req', 6003)),
        },
        answer: abstentionAnswer,
      }),
    ).toThrow(/nonce|canonical abstention/u);
    expect(store.status()).toMatchObject({ groundedReceiptCount: 2 });
    expect(
      store.getGroundedReceiptByRequestId(requestId)?.receipt.receiptId,
    ).toBe(receipt.receiptId);
    store.close();

    const reopened = openStore(databasePath);
    expect(reopened.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      groundedReceiptCount: 2,
    });
    reopened.close();

    const raw = new DatabaseSync(databasePath, { defensive: false });
    raw.exec(`
      DROP TRIGGER grounded_receipts_no_delete;
      DELETE FROM grounded_receipts WHERE receipt_sequence = 1;
    `);
    raw.close();
    const damaged = openStore(databasePath);
    expect(damaged.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(damaged.status().issues.join('\n')).toMatch(
      /receipt sequence gap|lacks its grounded receipt/u,
    );
  });

  it('detects auxiliary audit tampering and fails the whole store closed', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const fixture = seedProposed(store);
    const interactionId = prefixedId('min', 5000);
    const record = {
      protocol: 'continuum.minds-audit.v1',
      interactionId,
      phase: 'STARTED' as const,
      task: 'capture' as const,
      workspaceId: fixture.workspaceId,
      alias: 'ctm-00000000000000000000-capture',
      requestSha256: digest('request'),
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: 'none' as const,
      cognitionBalanceBefore: null,
      errorCode: null,
      occurredAt: timestamp(1),
    };
    store.appendMindsAuditRecord({
      interactionId,
      phase: 'STARTED',
      task: 'capture',
      workspaceId: fixture.workspaceId,
      replyFingerprint: null,
      createdAt: timestamp(1),
      record,
    });
    store.close();

    const raw = new DatabaseSync(databasePath, { defensive: false });
    raw.exec(`
      DROP TRIGGER mind_audit_events_no_update;
      UPDATE mind_audit_events
      SET record_json = replace(record_json, 'capture', 'probe');
    `);
    raw.close();

    const damaged = openStore(databasePath);
    expect(damaged.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(damaged.status().issues.join('\n')).toMatch(/audit record tampered/u);
    expect(() =>
      damaged.appendDomainEvent(
        appendInput(
          fixture,
          99,
          'SOURCE_CAPTURED',
          timestamp(9),
          { source: fixture.source },
          IDS.user,
        ),
      ),
    ).toThrow(/read-only/u);
  });

  it('detects Minds audit index drift even when canonical record bytes are unchanged', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const fixture = seedProposed(store);
    const interactionId = prefixedId('min', 5100);
    const record = {
      protocol: 'continuum.minds-audit.v1',
      interactionId,
      phase: 'STARTED' as const,
      task: 'capture' as const,
      workspaceId: fixture.workspaceId,
      alias: 'ctm-00000000000000000000-capture',
      requestSha256: digest('request-index'),
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: 'none' as const,
      cognitionBalanceBefore: null,
      errorCode: null,
      occurredAt: timestamp(1),
    };
    store.appendMindsAuditRecord({
      interactionId,
      phase: 'STARTED',
      task: 'capture',
      workspaceId: fixture.workspaceId,
      replyFingerprint: null,
      createdAt: timestamp(1),
      record,
    });
    store.close();

    const raw = new DatabaseSync(databasePath, { defensive: false });
    raw.exec(`
      DROP TRIGGER mind_audit_events_no_update;
      UPDATE mind_audit_events
      SET workspace_id = '${prefixedId('wsp', 5199)}';
    `);
    raw.close();

    const damaged = openStore(databasePath);
    expect(damaged.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(damaged.status().issues.join('\n')).toMatch(/audit index mismatch/u);
    damaged.close();
  });
});
