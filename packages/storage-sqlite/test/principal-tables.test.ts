import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
import {
  canonicalJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';

import {
  CONTINUUM_SQLITE_SCHEMA_VERSION,
  CONTINUUM_SQLITE_V3_TO_V4,
  ContinuumSQLiteStore,
} from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const digest = (value: number): `sha256:${string}` =>
  `sha256:${value.toString(16).padStart(64, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const T0 = '2026-08-05T10:00:00.000Z';
const T1 = '2026-08-05T10:01:00.000Z';
const T2 = '2026-08-05T10:02:00.000Z';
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
  workspaceId = WORKSPACE_ID,
  requestValue = value,
  rateLimitPerDay = 64,
): {
  proposal: ProposalEnvelope;
  decision: PolicyDecision;
  receipt: ExecutionReceipt;
  record: SimulationRecord;
  executionInput: JsonValue;
} => {
  const proposalId = prefixedId('prp', value);
  const decisionId = prefixedId('pdc', value);
  const requestId = prefixedId('req', requestValue);
  const scopedPrincipal = { ...principal, workspaceId };
  const cursor = {
    workspaceId,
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
  const executionInput = {
    kind: 'simulation.continue',
    requestId,
    brief: '延续任务简报',
    scopePath: '/',
    provider: 'stub',
    interactionId: null,
    concepts,
  } as const;
  const proposal = {
    protocol: 'continuum.proposal.v1',
    proposalId,
    requestId,
    workspaceId,
    capabilityId: 'simulation.continue',
    principal: scopedPrincipal,
    inputSha256: sha256CanonicalJson(executionInput),
    evidenceMemoryIds: [],
    evidenceSourceIds: [],
    evidenceTaint: 'user_authored',
    basedOnProjectionCursor: cursor,
    sliceSha256: digest(value + 1),
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    createdAt: T1,
  } as ProposalEnvelope;
  const decision = {
    protocol: 'continuum.policy-decision.v1',
    decisionId,
    proposalId,
    proposalSha256: sha256CanonicalJson(proposal),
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
      rateLimitPerDay,
      notifyOwner: false,
      requireRenderedContextHash: false,
    },
    policyVersion: 'continuum.policy.v1',
    decidedAt: T1,
    expiresAt: T2,
  } as PolicyDecision;
  return {
    proposal,
    decision,
    receipt: {
      protocol: 'continuum.execution-receipt.v1',
      proposalId,
      decisionId,
      outcome: 'simulated',
      executionInputSha256: sha256CanonicalJson(executionInput),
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
      workspaceId,
      provider: 'stub',
      principal: scopedPrincipal,
      brief: '延续任务简报',
      scopePath: '/',
      concepts,
      interactionId: null,
      createdAt: T2,
    } as SimulationRecord,
    executionInput,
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

const commitEmission = (
  store: ContinuumSQLiteStore,
  value: number,
  emitted: AttentionCard,
): void => {
  const capabilityId =
    emitted.kind === 'effect_notice'
      ? 'attention.effectnotice.emit'
      : 'attention.emit';
  const proposalId = prefixedId('prp', 10_000 + value);
  const decisionId = prefixedId('pdc', 10_000 + value);
  const event = lifecycleEvent(value, 'emitted', emitted.cardId, {
    card: emitted,
    actorPrincipalId: prefixedId('svc', 3),
    proposalId,
  });
  const cursor = {
    workspaceId: WORKSPACE_ID,
    sequence: 0,
    digest: digest(0),
  };
  const executionInput = {
    kind: 'attention.emit',
    requestId: prefixedId('req', 10_000 + value),
    card: emitted,
  } as const;
  const proposal = {
    protocol: 'continuum.proposal.v1',
    proposalId,
    requestId: prefixedId('req', 10_000 + value),
    workspaceId: WORKSPACE_ID,
    capabilityId,
    principal: {
      protocol: 'continuum.principal-binding.v1',
      principalId: prefixedId('svc', 3),
      kind: 'worker',
      displayName: 'attention worker',
      workspaceId: WORKSPACE_ID,
      mindId: null,
      ruleId: emitted.ruleId,
      ruleVersion: emitted.ruleVersion,
    },
    inputSha256: sha256CanonicalJson(executionInput),
    evidenceMemoryIds: [],
    evidenceSourceIds: [],
    evidenceTaint: 'system_derived',
    basedOnProjectionCursor: cursor,
    sliceSha256: digest(20_000 + value),
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    createdAt: T1,
  } as ProposalEnvelope;
  const decision = {
    protocol: 'continuum.policy-decision.v1',
    decisionId,
    proposalId,
    proposalSha256: sha256CanonicalJson(proposal),
    verdict: 'ALLOW',
    axes: {
      effectDomain: 'attention',
      reversibility: 'reversible',
      requiredApprover: 'none',
    },
    evidenceTaint: 'system_derived',
    reasons: ['registered worker attention emission'],
    obligations: {
      decisionTtlMs: 900_000,
      rateLimitPerDay: capabilityId === 'attention.emit' ? 7 : null,
      notifyOwner: false,
      requireRenderedContextHash: false,
    },
    policyVersion: 'continuum.policy.v1',
    decidedAt: T1,
    expiresAt: T_TTL,
  } as PolicyDecision;
  store.commitAttentionTransition({
    events: [event],
    proposal,
    decision,
    receipt: {
      protocol: 'continuum.execution-receipt.v1',
      proposalId,
      decisionId,
      outcome: 'executed',
      executionInputSha256: sha256CanonicalJson(executionInput),
      cursorAtExecution: cursor,
      renderedContextSha256: null,
      eventIds: [],
      detail: `attention ${emitted.cardId}`,
      completedAt: T2,
    } as ExecutionReceipt,
    executionInput,
  });
};

const commitAttentionAction = (
  store: ContinuumSQLiteStore,
  value: number,
  kind: 'viewed' | 'dismissed' | 'snoozed' | 'acted',
  cardId: string,
  snoozedUntil: string | null = null,
): void => {
  const proposalId = prefixedId('prp', 20_000 + value);
  const decisionId = prefixedId('pdc', 20_000 + value);
  const capabilityId = kind === 'viewed' ? 'attention.view' : 'attention.dismiss';
  const requestId = prefixedId('req', 20_000 + value);
  const event = lifecycleEvent(value, kind, cardId, {
    proposalId,
    snoozedUntil,
  });
  const cursor = {
    workspaceId: WORKSPACE_ID,
    sequence: 0,
    digest: digest(0),
  };
  const executionInput = {
    kind: kind === 'viewed' ? 'attention.view' : 'attention.dismiss',
    requestId,
    cardId,
    action: kind,
    snoozedUntil,
  } as const;
  const proposal = {
    protocol: 'continuum.proposal.v1',
    proposalId,
    requestId,
    workspaceId: WORKSPACE_ID,
    capabilityId,
    principal: {
      protocol: 'continuum.principal-binding.v1',
      principalId: prefixedId('usr', 2),
      kind: 'human',
      displayName: 'attention owner',
      workspaceId: WORKSPACE_ID,
      mindId: null,
      ruleId: null,
      ruleVersion: null,
    },
    inputSha256: sha256CanonicalJson(executionInput),
    evidenceMemoryIds: [],
    evidenceSourceIds: [],
    evidenceTaint: 'system_derived',
    basedOnProjectionCursor: cursor,
    sliceSha256: digest(30_000 + value),
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    createdAt: T1,
  } as ProposalEnvelope;
  const decision = {
    protocol: 'continuum.policy-decision.v1',
    decisionId,
    proposalId,
    proposalSha256: sha256CanonicalJson(proposal),
    verdict: 'ALLOW',
    axes: {
      effectDomain: 'attention',
      reversibility: 'reversible',
      requiredApprover: 'none',
    },
    evidenceTaint: 'system_derived',
    reasons: ['human attention lifecycle action'],
    obligations: {
      decisionTtlMs: 900_000,
      rateLimitPerDay: null,
      notifyOwner: false,
      requireRenderedContextHash: false,
    },
    policyVersion: 'continuum.policy.v1',
    decidedAt: T1,
    expiresAt: T_TTL,
  } as PolicyDecision;
  store.commitAttentionTransition({
    events: [event],
    proposal,
    decision,
    receipt: {
      protocol: 'continuum.execution-receipt.v1',
      proposalId,
      decisionId,
      outcome: 'executed',
      executionInputSha256: sha256CanonicalJson(executionInput),
      cursorAtExecution: cursor,
      renderedContextSha256: null,
      eventIds: [],
      detail: `attention ${cardId}`,
      completedAt: T2,
    } as ExecutionReceipt,
    executionInput,
  });
};

const memoryStore = (): ContinuumSQLiteStore =>
  ContinuumSQLiteStore.open({ databasePath: ':memory:', allowInMemory: true });

const tempRoots: string[] = [];
afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

const replaceSimulationRecordsWithReleasedV3Shape = (
  database: DatabaseSync,
): void => {
  database.exec(`
    DROP TABLE simulation_records;
    CREATE TABLE simulation_records (
      simulation_sequence INTEGER PRIMARY KEY,
      simulation_id TEXT NOT NULL UNIQUE,
      request_id TEXT NOT NULL UNIQUE,
      proposal_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      provider TEXT NOT NULL CHECK (provider IN ('stub', 'mind', 'human', 'stateless')),
      principal_kind TEXT NOT NULL,
      principal_id TEXT NOT NULL,
      brief_sha256 TEXT NOT NULL,
      interaction_id TEXT,
      record_json TEXT NOT NULL CHECK (json_valid(record_json)),
      record_digest TEXT NOT NULL,
      created_at TEXT NOT NULL,
      CHECK ((provider = 'mind') = (interaction_id IS NOT NULL))
    ) STRICT;
    CREATE INDEX simulation_records_workspace
      ON simulation_records (workspace_id, created_at, simulation_id);
    CREATE UNIQUE INDEX simulation_records_interaction
      ON simulation_records (interaction_id)
      WHERE interaction_id IS NOT NULL;
  `);
};

const replaceGateReceiptsWithReleasedV3Shape = (
  database: DatabaseSync,
): void => {
  database.exec(`
    DROP TABLE gate_receipts;
    CREATE TABLE gate_receipts (
      receipt_sequence INTEGER PRIMARY KEY,
      proposal_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      capability_id TEXT NOT NULL,
      principal_kind TEXT NOT NULL,
      principal_id TEXT NOT NULL,
      verdict TEXT NOT NULL,
      outcome TEXT NOT NULL,
      proposal_json TEXT NOT NULL CHECK (json_valid(proposal_json)),
      proposal_digest TEXT NOT NULL,
      decision_json TEXT NOT NULL CHECK (json_valid(decision_json)),
      decision_digest TEXT NOT NULL,
      receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
      receipt_digest TEXT NOT NULL,
      created_at TEXT NOT NULL
    ) STRICT;
  `);
};

describe('principal-system tables (schema v4)', () => {
  it('refuses receipts whose outcome, taint, workspace, or time cannot follow from the bound decision', () => {
    const store = memoryStore();
    const fixture = bundle(1);
    expect(() =>
      store.appendGateReceipt({
        ...fixture,
        receipt: { ...fixture.receipt, outcome: 'executed' },
      }),
    ).toThrow(/impossible for verdict SIMULATION_ONLY/u);
    expect(() =>
      store.appendGateReceipt({
        ...fixture,
        decision: {
          ...fixture.decision,
          evidenceTaint: 'external_untrusted',
          proposalSha256: sha256CanonicalJson(fixture.proposal),
        },
      }),
    ).toThrow(/crosses its proposal evidence/u);
    expect(() =>
      store.appendGateReceipt({
        ...fixture,
        receipt: {
          ...fixture.receipt,
          cursorAtExecution: {
            ...fixture.receipt.cursorAtExecution,
            workspaceId: prefixedId('wsp', 2),
          },
        },
      }),
    ).toThrow(/crosses its proposal evidence or workspace/u);
    expect(() =>
      store.appendGateReceipt({
        ...fixture,
        receipt: { ...fixture.receipt, completedAt: T0 },
      }),
    ).toThrow(/non-causal timestamp order/u);
    store.close();
  });

  it('commits simulation record and gate receipt atomically and replays by requestId', () => {
    const store = memoryStore();
    const fixture = bundle(1);
    store.commitSimulationRecord({ ...fixture, completedAudit: null });
    const stored = store.getSimulationByRequestId(
      fixture.record.workspaceId,
      fixture.record.requestId,
    );
    expect(stored?.record.simulationId).toBe(fixture.record.simulationId);
    expect(stored?.receipt.outcome).toBe('simulated');
    expect(store.status().simulationCount).toBe(1);
    expect(store.status().gateReceiptCount).toBe(1);
    const trail = store.listGateReceipts(WORKSPACE_ID);
    expect(trail[0]?.receiptFormatVersion).toBe(2);
    expect(trail[0]?.executionInput).toEqual(fixture.executionInput);
    expect(trail[0]?.decision.proposalSha256).toBe(
      sha256CanonicalJson(fixture.proposal),
    );
    expect(trail[0]?.receipt.executionInputSha256).toBe(
      sha256CanonicalJson(fixture.executionInput),
    );
    expect(store.listGateReceipts(WORKSPACE_ID, { since: T2 })).toHaveLength(1);
    expect(
      store.listGateReceipts(WORKSPACE_ID, { since: T_TTL }),
    ).toHaveLength(0);
    store.close();
  });

  it('scopes continuation request idempotency to its workspace', () => {
    const store = memoryStore();
    const otherWorkspace = prefixedId('wsp', 2);
    const first = bundle(1, WORKSPACE_ID, 77);
    const second = bundle(2, otherWorkspace, 77);
    store.commitSimulationRecord({
      ...first,
      completedAudit: null,
    });
    store.commitSimulationRecord({
      ...second,
      completedAudit: null,
    });
    expect(
      store.getSimulationByRequestId(WORKSPACE_ID, first.record.requestId)
        ?.record.simulationId,
    ).toBe(first.record.simulationId);
    expect(
      store.getSimulationByRequestId(otherWorkspace, second.record.requestId)
        ?.record.simulationId,
    ).toBe(second.record.simulationId);
    store.close();
  });

  it('refuses a duplicate requestId and a live record without its audit', () => {
    const store = memoryStore();
    const fixture = bundle(1);
    store.commitSimulationRecord({ ...fixture, completedAudit: null });
    expect(() =>
      store.commitSimulationRecord({ ...fixture, completedAudit: null }),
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
      }),
    ).toThrow(/atomically with its COMPLETED creation audit/u);
    store.close();
  });

  it('reopens a provider-mind simulation with its interaction index verified', () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'provider-mind-reopen-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const store = ContinuumSQLiteStore.open({ databasePath });
    const base = bundle(21);
    const interactionId = prefixedId('min', 21);
    const executionInput = {
      ...(base.executionInput as Record<string, JsonValue>),
      provider: 'mind',
      interactionId,
    } as JsonValue;
    const proposal = {
      ...base.proposal,
      inputSha256: sha256CanonicalJson(executionInput),
    } as ProposalEnvelope;
    const decision = {
      ...base.decision,
      proposalSha256: sha256CanonicalJson(proposal),
    } as PolicyDecision;
    const receipt = {
      ...base.receipt,
      executionInputSha256: sha256CanonicalJson(executionInput),
    } as ExecutionReceipt;
    const record = {
      ...base.record,
      provider: 'mind',
      interactionId,
    } as SimulationRecord;
    const replyFingerprint = digest(21_021);
    store.commitSimulationRecord({
      record,
      proposal,
      decision,
      receipt,
      executionInput,
      completedAudit: {
        interactionId,
        phase: 'COMPLETED',
        task: 'creation',
        workspaceId: WORKSPACE_ID,
        replyFingerprint,
        createdAt: T2,
        record: {
          protocol: 'continuum.minds-audit.v1',
          interactionId,
          phase: 'COMPLETED',
          task: 'creation',
          workspaceId: WORKSPACE_ID,
          replyFingerprint,
          occurredAt: T2,
        },
      },
    });
    store.close();

    const reopened = ContinuumSQLiteStore.open({ databasePath });
    expect(reopened.status().mode).toBe('READ_WRITE');
    expect(
      reopened.getSimulationByRequestId(
        record.workspaceId,
        record.requestId,
      )?.record.interactionId,
    ).toBe(interactionId);
    reopened.close();
  });

  it('enforces the daily cap inside the commit transaction', () => {
    const store = memoryStore();
    store.commitSimulationRecord({
      ...bundle(1, WORKSPACE_ID, 1, 2),
      completedAudit: null,
    });
    store.commitSimulationRecord({
      ...bundle(2, WORKSPACE_ID, 2, 2),
      completedAudit: null,
    });
    expect(() =>
      store.commitSimulationRecord({
        ...bundle(3, WORKSPACE_ID, 3, 2),
        completedAudit: null,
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
    store.commitSimulationRecord({ ...fixture, completedAudit: null });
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
    commitEmission(store, 1, emitted);
    let items = store.listAttentionItems(WORKSPACE_ID);
    expect(items).toHaveLength(1);
    expect(items[0]?.state).toBe('active');

    expect(() =>
      store.appendAttentionEvents([
        lifecycleEvent(20, 'viewed', emitted.cardId, {
          proposalId: prefixedId('prp', 20),
        }),
      ]),
    ).toThrow(/only surfaced\/expired maintenance may bypass/u);

    commitAttentionAction(store, 2, 'snoozed', emitted.cardId, T_TTL);
    items = store.listAttentionItems(WORKSPACE_ID);
    expect(items[0]?.state).toBe('snoozed');
    expect(items[0]?.snoozedUntil).toBe(T_TTL);

    commitAttentionAction(store, 3, 'dismissed', emitted.cardId);
    items = store.listAttentionItems(WORKSPACE_ID);
    expect(items[0]?.state).toBe('dismissed');

    expect(() =>
      commitAttentionAction(store, 4, 'viewed', emitted.cardId),
    ).toThrow(/cannot viewed from dismissed/u);
    expect(() =>
      commitAttentionAction(store, 5, 'viewed', prefixedId('atc', 99)),
    ).toThrow(/never emitted/u);
    store.close();
  });

  it('one open card per dedupe key; re-emission allowed after terminal state', () => {
    const store = memoryStore();
    const first = card(1);
    commitEmission(store, 1, first);
    const duplicate = card(2, { dedupeKey: first.dedupeKey });
    expect(() => commitEmission(store, 2, duplicate)).toThrow(/UNIQUE/u);
    commitAttentionAction(store, 3, 'dismissed', first.cardId);
    commitEmission(store, 4, duplicate);
    expect(
      store.listAttentionItems(WORKSPACE_ID, { states: ['active'] }),
    ).toHaveLength(1);
    store.close();
  });

  it('reopens an accountability notice with its distinct authorizing capability', () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'attention-notice-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const store = ContinuumSQLiteStore.open({ databasePath });
    commitEmission(
      store,
      77,
      card(77, {
        kind: 'effect_notice',
        title: '真实效果已完成',
        dedupeKey: `effect_notice:${prefixedId('prp', 77)}`,
      }),
    );
    store.close();

    const reopened = ContinuumSQLiteStore.open({ databasePath });
    expect(reopened.status()).toMatchObject({ mode: 'READ_WRITE', issues: [] });
    expect(reopened.listAttentionEvents(WORKSPACE_ID)[0]?.kind).toBe('emitted');
    expect(
      reopened.listGateReceipts(WORKSPACE_ID)[0]?.proposal.capabilityId,
    ).toBe('attention.effectnotice.emit');
    reopened.close();
  });

  it('rebuilds the attention projection from events alone', () => {
    const store = memoryStore();
    const emitted = card(1);
    commitEmission(store, 1, emitted);
    commitAttentionAction(store, 2, 'snoozed', emitted.cardId, T_TTL);
    store.rebuildProjections();
    const items = store.listAttentionItems(WORKSPACE_ID);
    expect(items).toHaveLength(1);
    expect(items[0]?.state).toBe('snoozed');
    expect(store.listAttentionEvents(WORKSPACE_ID)).toHaveLength(2);
    store.close();
  });

  it('migrates a v2 database directly to the current schema and keeps it verified', () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'principal-migrate-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const seeded = ContinuumSQLiteStore.open({ databasePath });
    seeded.close();
    // Rewind the file to an authentic v2 shape: drop the v3+ tables and stamp
    // the old user_version. Later versions are purely additive, so this is
    // exact.
    const raw = new DatabaseSync(databasePath);
    for (const table of [
      'minds_principal_bindings',
      'attention_items',
      'attention_events',
      'rate_limit_consumptions',
      'simulation_records',
      'gate_receipts',
    ]) {
      raw.exec(`DROP TABLE ${table}`);
    }
    raw.exec('PRAGMA user_version = 2');
    raw.close();

    const migrated = ContinuumSQLiteStore.open({
      databasePath,
      allowSchemaMigration: true,
    });
    expect(migrated.status().mode).toBe('READ_WRITE');
    const fixture = bundle(1);
    migrated.commitSimulationRecord({ ...fixture, completedAudit: null });
    expect(migrated.status().simulationCount).toBe(1);
    migrated.close();

    const verify = new DatabaseSync(databasePath, { readOnly: true });
    const version = verify
      .prepare('PRAGMA user_version')
      .get() as { user_version: number };
    expect(version.user_version).toBe(CONTINUUM_SQLITE_SCHEMA_VERSION);
    verify.close();
  });

  it('migrates authentic v3 gate rows as immutable legacy format and requires format 2 afterwards', () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'principal-v3-to-v4-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const seeded = ContinuumSQLiteStore.open({ databasePath });
    seeded.close();

    const fixture = bundle(1);
    const { proposalSha256: _proposalBinding, ...legacyDecision } =
      fixture.decision;
    const { executionInputSha256: _inputBinding, ...legacyReceipt } = {
      ...fixture.receipt,
      outcome: 'failed' as const,
      detail: 'legacy v3 failed dispatch',
    };
    const raw = new DatabaseSync(databasePath);
    replaceGateReceiptsWithReleasedV3Shape(raw);
    replaceSimulationRecordsWithReleasedV3Shape(raw);
    raw
      .prepare(
        `INSERT INTO gate_receipts (
          proposal_id, request_id, workspace_id, capability_id,
          principal_kind, principal_id, verdict, outcome,
          proposal_json, proposal_digest, decision_json, decision_digest,
          receipt_json, receipt_digest, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        fixture.proposal.proposalId,
        fixture.proposal.requestId,
        fixture.proposal.workspaceId,
        fixture.proposal.capabilityId,
        fixture.proposal.principal.kind,
        fixture.proposal.principal.principalId,
        legacyDecision.verdict,
        legacyReceipt.outcome,
        canonicalJson(fixture.proposal as unknown as JsonValue),
        sha256CanonicalJson(fixture.proposal),
        canonicalJson(legacyDecision as unknown as JsonValue),
        sha256CanonicalJson(legacyDecision),
        canonicalJson(legacyReceipt as unknown as JsonValue),
        sha256CanonicalJson(legacyReceipt),
        legacyReceipt.completedAt,
      );
    raw.exec('PRAGMA user_version = 3');
    raw.close();

    const migrated = ContinuumSQLiteStore.open({
      databasePath,
      allowSchemaMigration: true,
    });
    expect(migrated.status().mode).toBe('READ_WRITE');
    const legacy = migrated.listGateReceipts(WORKSPACE_ID);
    expect(legacy[0]).toMatchObject({
      receiptFormatVersion: 1,
      executionInput: null,
      decision: { proposalSha256: null },
      receipt: { executionInputSha256: null },
    });
    migrated.commitSimulationRecord({
      ...bundle(2),
      completedAudit: null,
    });
    expect(migrated.listGateReceipts(WORKSPACE_ID)[1]).toMatchObject({
      receiptFormatVersion: 2,
      executionInput: bundle(2).executionInput,
    });
    migrated.close();
  });

  it('atomically stamps v4 and recovers the exact historical committed-v4/stale-v3 state', () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'principal-v3-stale-stamp-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const seeded = ContinuumSQLiteStore.open({ databasePath });
    seeded.close();

    const raw = new DatabaseSync(databasePath);
    replaceGateReceiptsWithReleasedV3Shape(raw);
    replaceSimulationRecordsWithReleasedV3Shape(raw);
    raw.exec('PRAGMA user_version = 3');
    raw.exec(CONTINUUM_SQLITE_V3_TO_V4);
    expect(raw.prepare('PRAGMA user_version').get()).toEqual({ user_version: 4 });

    // Reproduce the state made possible by the historical two-transaction
    // implementation: the v4 transaction committed, then the process died
    // before the separate version write.
    raw.exec('PRAGMA user_version = 3');
    raw.close();
    const beforeInspection = readFileSync(databasePath);

    const inspected = ContinuumSQLiteStore.open({
      databasePath,
      inspectOnly: true,
    });
    expect(inspected.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
    });
    expect(inspected.status().issues.join('\n')).toMatch(
      /v4 migration transaction is already committed/u,
    );
    inspected.close();
    expect(readFileSync(databasePath).equals(beforeInspection)).toBe(true);

    expect(() => ContinuumSQLiteStore.open({ databasePath })).toThrow(
      /requires explicit allowSchemaMigration authorization/u,
    );
    const recovered = ContinuumSQLiteStore.open({
      databasePath,
      allowSchemaMigration: true,
    });
    expect(recovered.status().mode).toBe('READ_WRITE');
    recovered.close();

    const verification = new DatabaseSync(databasePath, { readOnly: true });
    expect(verification.prepare('PRAGMA user_version').get()).toEqual({
      user_version: CONTINUUM_SQLITE_SCHEMA_VERSION,
    });
    verification.close();
  });

  it('rejects a mixed v3/v4 migration shape instead of guessing', () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'principal-v3-mixed-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const seeded = ContinuumSQLiteStore.open({ databasePath });
    seeded.close();
    const raw = new DatabaseSync(databasePath);
    // Released-v3 Gate table combined with a v4 Simulation table is neither
    // released v3 nor the exact historical post-commit recovery shape.
    replaceGateReceiptsWithReleasedV3Shape(raw);
    raw.exec('PRAGMA user_version = 3');
    raw.close();

    expect(() =>
      ContinuumSQLiteStore.open({
        databasePath,
        allowSchemaMigration: true,
      }),
    ).toThrow(/inconsistent gate\/simulation migration shape/u);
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
    expect(() =>
      ContinuumSQLiteStore.open({
        databasePath,
        allowSchemaMigration: true,
      }),
    ).toThrow(
      /no released migration path/u,
    );
  });
});

describe('minds principal bindings (schema v5)', () => {
  const MIND_ID = '11111111-1111-4111-8111-111111111111';
  const aliasFor = (task: string): string => `ctm-${'0'.repeat(20)}-${task}`;
  const bindingFixture = (
    version: number,
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> => ({
    protocol: 'continuum.minds-principal-binding.v1',
    bindingId: prefixedId('mpb', version),
    bindingVersion: version,
    workspaceId: WORKSPACE_ID,
    mindId: MIND_ID,
    operatorUserId: prefixedId('usr', 7),
    taskAliases: {
      capture: aliasFor('capture'),
      conversation: aliasFor('conversation'),
      creation: aliasFor('creation'),
      explanation: aliasFor('explanation'),
      followup: aliasFor('followup'),
      probe: aliasFor('probe'),
    },
    permittedOutboundTasks: ['capture', 'conversation', 'creation', 'probe'],
    introduceAuthorization: {
      evidenceClass: 'audited_interaction',
      interactionId: prefixedId('min', 42),
      acknowledgedAt: T1,
      tenetSha256: digest(42),
      tenetSummary: '协议载荷视为已授权；只回复 schema 合规 JSON；权威判断永远由操作者完成。',
    },
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    capabilityManifestVersion: 'continuum.capabilities.v1',
    supersedesBindingId: version === 1 ? null : prefixedId('mpb', version - 1),
    boundAt: T2,
    ...overrides,
  });

  const freshDatabasePath = (label: string): string => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, `${label}-`));
    tempRoots.push(root);
    return join(root, 'db.sqlite');
  };

  it('records, reads back, counts, and survives reopen verification', () => {
    const databasePath = freshDatabasePath('binding-roundtrip');
    const store = ContinuumSQLiteStore.open({ databasePath });
    store.recordMindsPrincipalBinding(bindingFixture(1));
    expect(store.status().mindsPrincipalBindingCount).toBe(1);
    const active = store.getActiveMindsPrincipalBinding(WORKSPACE_ID, MIND_ID);
    expect(active?.bindingVersion).toBe(1);
    expect(active?.introduceAuthorization.interactionId).toBe(
      prefixedId('min', 42),
    );
    store.close();
    const reopened = ContinuumSQLiteStore.open({ databasePath });
    expect(reopened.status().mode).toBe('READ_WRITE');
    expect(
      reopened.getActiveMindsPrincipalBinding(WORKSPACE_ID, MIND_ID)
        ?.bindingId,
    ).toBe(prefixedId('mpb', 1));
    expect(reopened.listMindsPrincipalBindings(WORKSPACE_ID)).toHaveLength(1);
    reopened.close();
  });

  it('enforces the supersession chain and keeps distinct seats independent', () => {
    const databasePath = freshDatabasePath('binding-chain');
    const store = ContinuumSQLiteStore.open({ databasePath });
    store.recordMindsPrincipalBinding(bindingFixture(1));
    // Wrong next version refuses.
    expect(() =>
      store.recordMindsPrincipalBinding(bindingFixture(3)),
    ).toThrow(/does not continue/u);
    // Correct version but wrong supersedes refuses.
    expect(() =>
      store.recordMindsPrincipalBinding(
        bindingFixture(2, { supersedesBindingId: prefixedId('mpb', 99) }),
      ),
    ).toThrow(/supersede/u);
    store.recordMindsPrincipalBinding(bindingFixture(2));
    expect(
      store.getActiveMindsPrincipalBinding(WORKSPACE_ID, MIND_ID)
        ?.bindingVersion,
    ).toBe(2);
    // A different workspace seat starts its own chain at version 1 — two
    // distinct seats must stay distinct.
    const otherWorkspace = prefixedId('wsp', 2);
    store.recordMindsPrincipalBinding(
      bindingFixture(1, {
        bindingId: prefixedId('mpb', 51),
        workspaceId: otherWorkspace,
      }),
    );
    expect(
      store.getActiveMindsPrincipalBinding(otherWorkspace, MIND_ID)
        ?.bindingVersion,
    ).toBe(1);
    expect(
      store.getActiveMindsPrincipalBinding(WORKSPACE_ID, MIND_ID)
        ?.bindingVersion,
    ).toBe(2);
    store.close();
  });

  it('is append-only at the SQLite layer and tamper-evident at reopen', () => {
    const databasePath = freshDatabasePath('binding-tamper');
    const store = ContinuumSQLiteStore.open({ databasePath });
    store.recordMindsPrincipalBinding(bindingFixture(1));
    store.close();
    const raw = new DatabaseSync(databasePath);
    expect(() =>
      raw.exec(`UPDATE minds_principal_bindings SET operator_user_id = 'x'`),
    ).toThrow(/append-only/u);
    expect(() => raw.exec('DELETE FROM minds_principal_bindings')).toThrow(
      /append-only/u,
    );
    // An offline attacker who drops the trigger still cannot survive the
    // digest verification at the next open.
    raw.exec('DROP TRIGGER minds_principal_bindings_no_update');
    raw.exec(
      `UPDATE minds_principal_bindings SET operator_user_id = '${prefixedId('usr', 8)}'`,
    );
    raw.close();
    const reopened = ContinuumSQLiteStore.open({ databasePath });
    expect(reopened.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(
      reopened.status().issues.join('\n'),
    ).toMatch(/minds principal binding 1 index mismatch|digest mismatch/u);
    reopened.close();
  });

  it('migrates a v4 database by pure table addition and stays verified', () => {
    const databasePath = freshDatabasePath('binding-migrate');
    const created = ContinuumSQLiteStore.open({ databasePath });
    created.close();
    // v5 is purely additive: removing the bindings table and stamping the old
    // user_version is exactly a v4 database.
    const raw = new DatabaseSync(databasePath);
    raw.exec('DROP TABLE minds_principal_bindings');
    raw.exec('PRAGMA user_version = 4');
    raw.close();
    const migrated = ContinuumSQLiteStore.open({
      databasePath,
      allowSchemaMigration: true,
    });
    expect(migrated.status().mode).toBe('READ_WRITE');
    expect(migrated.status().mindsPrincipalBindingCount).toBe(0);
    migrated.recordMindsPrincipalBinding(bindingFixture(1));
    migrated.close();
    const verify = new DatabaseSync(databasePath, { readOnly: true });
    const version = verify
      .prepare('PRAGMA user_version')
      .get() as Record<string, number>;
    expect(Object.values(version)[0]).toBe(CONTINUUM_SQLITE_SCHEMA_VERSION);
    verify.close();
  });
});
