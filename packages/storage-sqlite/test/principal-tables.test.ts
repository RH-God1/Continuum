import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it } from 'vitest';

import type {
  AttentionCard,
  AttentionLifecycleEvent,
  ExecutionReceipt,
  PolicyDecision,
  ProposalEnvelope,
  SimulationRecord,
} from '@continuum/contracts';

import { ContinuumSQLiteStore } from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const digest = (value: number): `sha256:${string}` =>
  `sha256:${value.toString(16).padStart(64, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const T1 = '2026-08-05T10:01:00.000Z';
const T2 = '2026-08-05T10:02:00.000Z';
const T3 = '2026-08-05T10:03:00.000Z';
const T_TTL = '2026-08-06T10:00:00.000Z';

const principal = {
  protocol: 'continuum.principal-binding.v1',
  principalId: prefixedId('svc', 9),
  kind: 'mind',
  displayName: 'mind principal',
  workspaceId: WORKSPACE_ID,
  mindId: '11111111-1111-4111-8111-111111111111',
  ruleId: null,
  ruleVersion: null,
} as const;

const bundle = (
  value: number,
): {
  proposal: ProposalEnvelope;
  decision: PolicyDecision;
  receipt: ExecutionReceipt;
  record: SimulationRecord;
} => {
  const proposalId = prefixedId('prp', value);
  const decisionId = prefixedId('pdc', value);
  const requestId = prefixedId('req', value);
  const cursor = {
    workspaceId: WORKSPACE_ID,
    sequence: 1,
    digest: digest(1),
  };
  const concepts = [1, 2, 3].map((index) => ({
    protocol: 'continuum.simulation-proposal.v1' as const,
    title: `概念 ${String(index)}`,
    description: '一个纯模拟方向。',
    respectsMemoryIds: [],
    challengesMemoryIds: [],
    constraintWarnings: [],
    simulation: true as const,
  }));
  return {
    proposal: {
      protocol: 'continuum.proposal.v1',
      proposalId,
      requestId,
      workspaceId: WORKSPACE_ID,
      capabilityId: 'simulation.continue',
      principal,
      inputSha256: digest(value),
      evidenceMemoryIds: [],
      evidenceSourceIds: [],
      evidenceTaint: 'user_authored',
      basedOnProjectionCursor: cursor,
      sliceSha256: digest(value + 1),
      protocolVersion: 'continuum.protocol.v1',
      policyVersion: 'continuum.policy.v1',
      createdAt: T1,
    } as ProposalEnvelope,
    decision: {
      protocol: 'continuum.policy-decision.v1',
      decisionId,
      proposalId,
      verdict: 'SIMULATION_ONLY',
      axes: {
        effectDomain: 'simulation',
        reversibility: 'reversible',
        requiredApprover: 'none',
      },
      evidenceTaint: 'user_authored',
      reasons: ['a mind may act autonomously only in simulation space'],
      obligations: {
        decisionTtlMs: 900_000,
        rateLimitPerDay: 64,
        notifyOwner: false,
        requireRenderedContextHash: false,
      },
      policyVersion: 'continuum.policy.v1',
      decidedAt: T1,
      expiresAt: T2,
    } as PolicyDecision,
    receipt: {
      protocol: 'continuum.execution-receipt.v1',
      proposalId,
      decisionId,
      outcome: 'simulated',
      cursorAtExecution: cursor,
      renderedContextSha256: null,
      eventIds: [],
      detail: `simulation ${prefixedId('sim', value)}`,
      completedAt: T2,
    } as ExecutionReceipt,
    record: {
      protocol: 'continuum.simulation-record.v1',
      simulationId: prefixedId('sim', value),
      requestId,
      proposalId,
      workspaceId: WORKSPACE_ID,
      provider: 'stub',
      principal,
      brief: '延续任务简报',
      scopePath: '/',
      concepts,
      interactionId: null,
      createdAt: T2,
    } as SimulationRecord,
  };
};

const card = (value: number, overrides: Partial<AttentionCard> = {}): AttentionCard => ({
  protocol: 'continuum.attention-card.v1',
  cardId: prefixedId('atc', value),
  workspaceId: WORKSPACE_ID,
  kind: 'review_pending',
  title: `待审记忆 ${String(value)}`,
  body: '有一条候选记忆等待人工审阅。',
  relatedMemoryIds: [],
  relatedSimulationId: null,
  ruleId: 'attention.review-pending',
  ruleVersion: 'v1',
  dedupeKey: `review_pending:${prefixedId('mem', value)}`,
  pushPriority: 80,
  createdAt: T1,
  expiresAt: T_TTL,
  ...overrides,
});

const lifecycleEvent = (
  value: number,
  kind: AttentionLifecycleEvent['kind'],
  cardId: string,
  payload: Partial<AttentionLifecycleEvent> = {},
): AttentionLifecycleEvent =>
  ({
    protocol: 'continuum.attention-event.v1',
    attentionEventId: prefixedId('ate', value),
    workspaceId: WORKSPACE_ID,
    cardId,
    kind,
    actorPrincipalId: kind === 'expired' ? null : prefixedId('usr', 2),
    card: null,
    snoozedUntil: null,
    proposalId: null,
    occurredAt: T2,
    ...payload,
  }) as AttentionLifecycleEvent;

const memoryStore = (): ContinuumSQLiteStore =>
  ContinuumSQLiteStore.open({ databasePath: ':memory:', allowInMemory: true });

const tempRoots: string[] = [];
afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('principal-system tables (schema v3)', () => {
  it('commits simulation record and gate receipt atomically and replays by requestId', () => {
    const store = memoryStore();
    const fixture = bundle(1);
    store.commitSimulationRecord({ ...fixture, completedAudit: null, dailyCap: null });
    const stored = store.getSimulationByRequestId(fixture.record.requestId);
    expect(stored?.record.simulationId).toBe(fixture.record.simulationId);
    expect(stored?.receipt.outcome).toBe('simulated');
    expect(store.status().simulationCount).toBe(1);
    expect(store.status().gateReceiptCount).toBe(1);
    store.close();
  });

  it('refuses a duplicate requestId and a live record without its audit', () => {
    const store = memoryStore();
    const fixture = bundle(1);
    store.commitSimulationRecord({ ...fixture, completedAudit: null, dailyCap: null });
    expect(() =>
      store.commitSimulationRecord({ ...fixture, completedAudit: null, dailyCap: null }),
    ).toThrow(/UNIQUE/u);
    const live = bundle(2);
    expect(() =>
      store.commitSimulationRecord({
        ...live,
        record: {
          ...live.record,
          provider: 'mind',
          interactionId: prefixedId('min', 2),
        } as SimulationRecord,
        completedAudit: null,
        dailyCap: null,
      }),
    ).toThrow(/atomically with its COMPLETED creation audit/u);
    store.close();
  });

  it('enforces the daily cap inside the commit transaction', () => {
    const store = memoryStore();
    store.commitSimulationRecord({
      ...bundle(1),
      completedAudit: null,
      dailyCap: { cap: 2, sinceIso: T1 },
    });
    store.commitSimulationRecord({
      ...bundle(2),
      completedAudit: null,
      dailyCap: { cap: 2, sinceIso: T1 },
    });
    expect(() =>
      store.commitSimulationRecord({
        ...bundle(3),
        completedAudit: null,
        dailyCap: { cap: 2, sinceIso: T1 },
      }),
    ).toThrow(/daily rate limit \(2\) reached/u);
    expect(store.status().simulationCount).toBe(2);
    store.close();
  });

  it('keeps the principal tables append-only even for a raw connection', () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'principal-append-only-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const store = ContinuumSQLiteStore.open({ databasePath });
    const fixture = bundle(1);
    store.commitSimulationRecord({ ...fixture, completedAudit: null, dailyCap: null });
    store.close();
    const raw = new DatabaseSync(databasePath);
    expect(() => raw.exec('DELETE FROM simulation_records')).toThrow(
      /append-only/u,
    );
    expect(() => raw.exec('DELETE FROM gate_receipts')).toThrow(/append-only/u);
    expect(() =>
      raw.exec(`UPDATE gate_receipts SET outcome = 'executed'`),
    ).toThrow(/append-only/u);
    raw.close();
  });

  it('drives the attention card lifecycle as events with legality enforced', () => {
    const store = memoryStore();
    const emitted = card(1);
    store.appendAttentionEvents([
      lifecycleEvent(1, 'emitted', emitted.cardId, { card: emitted, actorPrincipalId: prefixedId('svc', 3) }),
    ]);
    let items = store.listAttentionItems(WORKSPACE_ID);
    expect(items).toHaveLength(1);
    expect(items[0]?.state).toBe('active');

    store.appendAttentionEvents([
      lifecycleEvent(2, 'snoozed', emitted.cardId, { snoozedUntil: T_TTL }),
    ]);
    items = store.listAttentionItems(WORKSPACE_ID);
    expect(items[0]?.state).toBe('snoozed');
    expect(items[0]?.snoozedUntil).toBe(T_TTL);

    store.appendAttentionEvents([
      lifecycleEvent(3, 'dismissed', emitted.cardId),
    ]);
    items = store.listAttentionItems(WORKSPACE_ID);
    expect(items[0]?.state).toBe('dismissed');

    expect(() =>
      store.appendAttentionEvents([
        lifecycleEvent(4, 'viewed', emitted.cardId),
      ]),
    ).toThrow(/cannot viewed from dismissed/u);
    expect(() =>
      store.appendAttentionEvents([
        lifecycleEvent(5, 'viewed', prefixedId('atc', 99)),
      ]),
    ).toThrow(/never emitted/u);
    store.close();
  });

  it('one open card per dedupe key; re-emission allowed after terminal state', () => {
    const store = memoryStore();
    const first = card(1);
    store.appendAttentionEvents([
      lifecycleEvent(1, 'emitted', first.cardId, { card: first, actorPrincipalId: prefixedId('svc', 3) }),
    ]);
    const duplicate = card(2, { dedupeKey: first.dedupeKey });
    expect(() =>
      store.appendAttentionEvents([
        lifecycleEvent(2, 'emitted', duplicate.cardId, { card: duplicate, actorPrincipalId: prefixedId('svc', 3) }),
      ]),
    ).toThrow(/UNIQUE/u);
    store.appendAttentionEvents([
      lifecycleEvent(3, 'dismissed', first.cardId),
    ]);
    store.appendAttentionEvents([
      lifecycleEvent(4, 'emitted', duplicate.cardId, { card: duplicate, actorPrincipalId: prefixedId('svc', 3) }),
    ]);
    expect(
      store.listAttentionItems(WORKSPACE_ID, { states: ['active'] }),
    ).toHaveLength(1);
    store.close();
  });

  it('rebuilds the attention projection from events alone', () => {
    const store = memoryStore();
    const emitted = card(1);
    store.appendAttentionEvents([
      lifecycleEvent(1, 'emitted', emitted.cardId, { card: emitted, actorPrincipalId: prefixedId('svc', 3) }),
      lifecycleEvent(2, 'snoozed', emitted.cardId, { snoozedUntil: T_TTL }),
    ]);
    store.rebuildProjections();
    const items = store.listAttentionItems(WORKSPACE_ID);
    expect(items).toHaveLength(1);
    expect(items[0]?.state).toBe('snoozed');
    expect(store.listAttentionEvents(WORKSPACE_ID)).toHaveLength(2);
    store.close();
  });

  it('migrates a v2 database additively and keeps it verified', () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'principal-migrate-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const seeded = ContinuumSQLiteStore.open({ databasePath });
    seeded.close();
    // Rewind the file to an authentic v2 shape: drop the v3 tables and stamp
    // the old user_version. v3 is purely additive, so this is exact.
    const raw = new DatabaseSync(databasePath);
    for (const table of [
      'attention_items',
      'attention_events',
      'simulation_records',
      'gate_receipts',
    ]) {
      raw.exec(`DROP TABLE ${table}`);
    }
    raw.exec('PRAGMA user_version = 2');
    raw.close();

    const migrated = ContinuumSQLiteStore.open({ databasePath });
    expect(migrated.status().mode).toBe('READ_WRITE');
    const fixture = bundle(1);
    migrated.commitSimulationRecord({ ...fixture, completedAudit: null, dailyCap: null });
    expect(migrated.status().simulationCount).toBe(1);
    migrated.close();

    const verify = new DatabaseSync(databasePath, { readOnly: true });
    const version = verify
      .prepare('PRAGMA user_version')
      .get() as { user_version: number };
    expect(version.user_version).toBe(3);
    verify.close();
  });

  it('still refuses databases older than the released migration path', () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'principal-refuse-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const seeded = ContinuumSQLiteStore.open({ databasePath });
    seeded.close();
    const raw = new DatabaseSync(databasePath);
    raw.exec('PRAGMA user_version = 1');
    raw.close();
    expect(() => ContinuumSQLiteStore.open({ databasePath })).toThrow(
      /no released migration path/u,
    );
  });
});
