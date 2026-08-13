import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it } from 'vitest';

import {
  type ActionEvent,
  type AgencyEvent,
  type AgencyRecord,
  type DelegationGrant,
  type ExecutionReceipt,
  type ImpactEdge,
  type IntentRecord,
  type OutcomeObservation,
  type PolicyDecision,
  type ProposalEnvelope,
  agencyRecordId,
  agencyRecordKind,
} from '@continuum/contracts';
import { sha256CanonicalJson, type JsonValue } from '@continuum/memory-kernel';

import {
  CONTINUUM_SQLITE_SCHEMA_VERSION,
  ContinuumSQLiteStore,
} from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });

const stores: ContinuumSQLiteStore[] = [];
const taskDirectories: string[] = [];

const freshDatabasePath = (label: string): string => {
  const directory = realpathSync(
    mkdtempSync(join(TASK_TEMP_ROOT, `agency-${label}-`)),
  );
  taskDirectories.push(directory);
  return join(directory, 'continuum.sqlite');
};

const openStore = (
  databasePath: string,
  options: { allowSchemaMigration?: boolean } = {},
): ContinuumSQLiteStore => {
  const store = ContinuumSQLiteStore.open({ databasePath, ...options });
  stores.push(store);
  return store;
};

afterEach(() => {
  for (const store of stores.splice(0)) {
    try {
      store.close();
    } catch {
      // already closed
    }
  }
  for (const directory of taskDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const WORKSPACE = 'wsp_11111111-1111-4111-8111-111111111111';
const OTHER_WORKSPACE = 'wsp_22222222-2222-4222-8222-222222222222';
const OWNER = 'usr_55555555-5555-4555-8555-555555555555';
const EXECUTOR = 'svc_99999999-9999-4999-8999-999999999999';
const T0 = '2026-08-08T02:00:00.000Z';
const T1 = '2026-08-08T02:00:01.000Z';
const T2 = '2026-08-08T02:00:02.000Z';
const T3 = '2026-08-08T02:00:03.000Z';

let uuidCounter = 0;
const testUuid = (): string => {
  uuidCounter += 1;
  const tail = uuidCounter.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${tail}`;
};
const freshId = (prefix: string): string => `${prefix}_${testUuid()}`;

/**
 * Hand-built but internally consistent gate bundle: parseGateReceiptBundle
 * checks id/hash/causality bindings, not live policy, so the storage suite
 * can mint valid bundles without the controller.
 */
const bundleFor = (
  store: ContinuumSQLiteStore,
  parts: {
    capabilityId: string;
    input: JsonValue;
    principalKind: 'human' | 'service';
    workspaceId?: string;
    verdict?: 'ALLOW' | 'CONFIRM_REQUIRED';
    outcome?: ExecutionReceipt['outcome'];
    rateLimitPerDay?: number | null;
  },
): {
  proposal: ProposalEnvelope;
  decision: PolicyDecision;
  receipt: ExecutionReceipt;
  executionInput: JsonValue;
} => {
  const workspaceId = parts.workspaceId ?? WORKSPACE;
  const head = store.getWorkspaceJournalHead(workspaceId);
  const verdict =
    parts.verdict ?? (parts.principalKind === 'human' ? 'CONFIRM_REQUIRED' : 'ALLOW');
  const outcome =
    parts.outcome ??
    (verdict === 'CONFIRM_REQUIRED' ? 'confirmed_executed' : 'executed');
  const principalId = parts.principalKind === 'human' ? OWNER : EXECUTOR;
  const proposal: ProposalEnvelope = {
    protocol: 'continuum.proposal.v1',
    proposalId: freshId('prp'),
    requestId: freshId('req'),
    workspaceId,
    capabilityId: parts.capabilityId,
    principal: {
      protocol: 'continuum.principal-binding.v1',
      principalId,
      kind: parts.principalKind,
      displayName:
        parts.principalKind === 'human' ? 'Owner' : 'Agency Executor',
      workspaceId,
      mindId: null,
      ruleId: null,
      ruleVersion: null,
    },
    inputSha256: sha256CanonicalJson(parts.input),
    evidenceMemoryIds: [],
    evidenceSourceIds: [],
    evidenceTaint: 'user_authored',
    basedOnProjectionCursor: {
      workspaceId,
      sequence: head.sequence,
      digest: head.digest,
    },
    sliceSha256: sha256CanonicalJson({ slice: parts.capabilityId }),
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    createdAt: T0,
  };
  const decision: PolicyDecision = {
    protocol: 'continuum.policy-decision.v1',
    decisionId: freshId('pdc'),
    proposalId: proposal.proposalId,
    proposalSha256: sha256CanonicalJson(proposal),
    verdict,
    axes: {
      effectDomain: 'agency_authority',
      reversibility: 'compensable',
      requiredApprover:
        verdict === 'CONFIRM_REQUIRED' ? 'owner_human' : 'none',
    },
    evidenceTaint: 'user_authored',
    reasons: ['storage-suite fixture decision'],
    obligations: {
      decisionTtlMs: 900_000,
      rateLimitPerDay: parts.rateLimitPerDay ?? null,
      notifyOwner: false,
      requireRenderedContextHash: false,
    },
    policyContext: {
      sliceSha256: sha256CanonicalJson({ constraints: [] }),
      appliedConstraintIds: [],
      delegationGrantId: null,
    },
    policyVersion: 'continuum.policy.v1',
    decidedAt: T1,
    expiresAt: '2026-08-08T02:15:01.000Z',
  };
  const receipt: ExecutionReceipt = {
    protocol: 'continuum.execution-receipt.v1',
    proposalId: proposal.proposalId,
    decisionId: decision.decisionId,
    outcome,
    executionInputSha256: proposal.inputSha256,
    cursorAtExecution: {
      workspaceId,
      sequence: head.sequence,
      digest: head.digest,
    },
    renderedContextSha256: null,
    eventIds: [],
    detail: null,
    completedAt: T2,
  };
  return { proposal, decision, receipt, executionInput: parts.input };
};

const intentRecord = (
  overrides: Partial<IntentRecord> = {},
): IntentRecord => ({
  protocol: 'continuum.intent-record.v1',
  intentId: freshId('itn'),
  workspaceId: WORKSPACE,
  title: 'Keep exports verifiable',
  goal: 'Every real-world export is read back and verified before completion is claimed.',
  scope: { scopePath: '/', objects: [] },
  allowed: ['local export'],
  forbidden: ['unverified completion claims'],
  reason: 'Verification is the product boundary.',
  evidenceMemoryIds: [],
  sourceEventId: null,
  status: 'active',
  supersedesIntentId: null,
  declaredBy: OWNER,
  createdAt: T0,
  ...overrides,
});

const agencyEventFor = (
  record: AgencyRecord,
  proposalId: string,
  kind: 'declared' | 'updated',
  at: string = T2,
): AgencyEvent => ({
  protocol: 'continuum.agency-event.v1',
  agencyEventId: freshId('agy'),
  workspaceId: record.workspaceId,
  recordKind: agencyRecordKind(record),
  recordId: agencyRecordId(record),
  kind,
  record,
  changeSummary: kind === 'updated' ? 'status changed' : null,
  actorPrincipalId: OWNER,
  proposalId,
  occurredAt: at,
});

const declareIntent = (
  store: ContinuumSQLiteStore,
  record: IntentRecord,
  edges: readonly ImpactEdge[] = [],
): void => {
  const bundle = bundleFor(store, {
    capabilityId: 'agency.declare',
    input: { kind: 'intent.declare', intentId: record.intentId } as JsonValue,
    principalKind: 'human',
    workspaceId: record.workspaceId,
  });
  store.commitAgencyTransition({
    events: [agencyEventFor(record, bundle.proposal.proposalId, 'declared')],
    impactEdges: edges.map((edge) => ({
      ...edge,
      proposalId: bundle.proposal.proposalId,
    })),
    ...bundle,
  });
};

const EFFECT_KEY = 'export.continuity-brief:demo:v1';

const actionRequestRecord = (actionId: string) => ({
  protocol: 'continuum.action-request.v1' as const,
  actionId,
  workspaceId: WORKSPACE,
  capabilityId: 'export.continuity.brief',
  params: { title: 'demo brief' },
  effectKey: EFFECT_KEY,
  scopePath: '/',
  goalId: null,
  taskId: null,
  expectedOutcomeSha256: null,
  requestedByPrincipalId: OWNER,
  createdAt: T0,
});

const actionEventFor = (
  actionId: string,
  kind: ActionEvent['kind'],
  proposalId: string,
  overrides: Partial<ActionEvent> = {},
): ActionEvent => ({
  protocol: 'continuum.action-event.v1',
  actionEventId: freshId('ace'),
  actionId,
  workspaceId: WORKSPACE,
  kind,
  capabilityId: 'export.continuity.brief',
  effectKey: EFFECT_KEY,
  attemptNumber: 1,
  request: kind === 'requested' ? actionRequestRecord(actionId) : null,
  settlement: null,
  adapterId: kind === 'requested' || kind === 'authorized' ? null : 'test-adapter',
  proposalId,
  actorPrincipalId: kind === 'requested' ? OWNER : EXECUTOR,
  occurredAt: T2,
  ...overrides,
});

const observationFor = (
  actionId: string,
  observationId: string,
  matches: boolean,
): OutcomeObservation => ({
  protocol: 'continuum.outcome-observation.v1',
  observationId,
  actionId,
  workspaceId: WORKSPACE,
  method: 'read_back',
  adapterId: 'test-adapter',
  matchesExpected: matches,
  expectedSha256: sha256CanonicalJson({ expected: true }),
  observedSha256: sha256CanonicalJson({ expected: matches }),
  observedSummary: 'independent read-back of the exported artifact',
  detail: null,
  observedAt: T3,
});

const requestAndAuthorize = (
  store: ContinuumSQLiteStore,
  actionId: string,
): void => {
  const bundle = bundleFor(store, {
    capabilityId: 'action.request',
    input: { kind: 'action.request', actionId } as JsonValue,
    principalKind: 'human',
  });
  store.commitActionTransition({
    events: [
      actionEventFor(actionId, 'requested', bundle.proposal.proposalId),
      actionEventFor(actionId, 'authorized', bundle.proposal.proposalId),
    ],
    observation: null,
    impactEdges: [],
    ...bundle,
  });
};

const startAction = (store: ContinuumSQLiteStore, actionId: string): void => {
  const bundle = bundleFor(store, {
    capabilityId: 'export.continuity.brief',
    input: { kind: 'action.start', actionId } as JsonValue,
    principalKind: 'service',
  });
  store.beginActionAttempt(
    actionEventFor(actionId, 'started', bundle.proposal.proposalId),
    {
      proposalId: bundle.proposal.proposalId,
      capabilityId: bundle.proposal.capabilityId,
      rateLimitPerDay: null,
      delegationGrantId: null,
    },
  );
};

const settleAction = (
  store: ContinuumSQLiteStore,
  actionId: string,
  outcome: 'succeeded' | 'failed' | 'completion_unknown',
  options: {
    observationMatches?: boolean;
    withObservation?: boolean;
    attemptNumber?: number;
    reconciled?: boolean;
  } = {},
): void => {
  const withObservation =
    options.withObservation ?? (outcome === 'succeeded');
  const observationId = freshId('obs');
  const bundle = bundleFor(store, {
    capabilityId:
      options.reconciled === true ? 'action.reconcile' : 'export.continuity.brief',
    input: { kind: 'action.settle', actionId, outcome } as JsonValue,
    principalKind: 'service',
  });
  store.commitActionTransition({
    events: [
      actionEventFor(actionId, 'settled', bundle.proposal.proposalId, {
        attemptNumber: options.attemptNumber ?? 1,
        settlement: {
          outcome,
          detail: outcome === 'succeeded' ? null : `settled ${outcome}`,
          observationId: withObservation ? observationId : null,
          reconciled: options.reconciled ?? false,
        },
      }),
    ],
    observation: withObservation
      ? observationFor(actionId, observationId, options.observationMatches ?? true)
      : null,
    impactEdges: [],
    ...bundle,
  });
};

describe('agency journal storage', () => {
  it('scopes identical record ids to their Workspace without an existence oracle', () => {
    const databasePath = freshDatabasePath('workspace-isolation');
    const store = openStore(databasePath);
    const sharedId = freshId('itn');
    const first = intentRecord({ intentId: sharedId, title: 'Workspace A intent' });
    declareIntent(store, first);

    expect(store.getAgencyRecord(OTHER_WORKSPACE, sharedId)).toBeNull();

    const second = intentRecord({
      intentId: sharedId,
      workspaceId: OTHER_WORKSPACE,
      title: 'Workspace B intent',
    });
    declareIntent(store, second);

    expect(store.getAgencyRecord(WORKSPACE, sharedId)?.record).toMatchObject({
      title: 'Workspace A intent',
      workspaceId: WORKSPACE,
    });
    expect(
      store.getAgencyRecord(OTHER_WORKSPACE, sharedId)?.record,
    ).toMatchObject({
      title: 'Workspace B intent',
      workspaceId: OTHER_WORKSPACE,
    });
    expect(store.listAgencyRecords(WORKSPACE)).toHaveLength(1);
    expect(store.listAgencyRecords(OTHER_WORKSPACE)).toHaveLength(1);

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().mode).toBe('READ_WRITE');
    expect(reopened.listAgencyRecords(OTHER_WORKSPACE)).toHaveLength(1);
  });

  it.each([6, 7, 8] as const)(
    'migrates the v%s global projection key without changing authority events',
    (sourceVersion) => {
      const databasePath = freshDatabasePath(
        `v${String(sourceVersion)}-projection-migration`,
      );
      const store = openStore(databasePath);
      const sharedId = freshId('itn');
      declareIntent(store, intentRecord({ intentId: sharedId }));
      const authorityBefore = store.listAgencyEvents(WORKSPACE);
      store.close();

      const raw = new DatabaseSync(databasePath, { defensive: false });
      raw.exec(`
        DROP INDEX agency_records_kind_status;
        ALTER TABLE agency_records RENAME TO agency_records_v9;
        CREATE TABLE agency_records (
          record_id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          record_kind TEXT NOT NULL,
          status TEXT NOT NULL,
          record_json TEXT NOT NULL CHECK (json_valid(record_json)),
          last_agency_event_id TEXT NOT NULL REFERENCES agency_events(agency_event_id),
          updated_at TEXT NOT NULL
        ) STRICT;
        INSERT INTO agency_records (
          record_id, workspace_id, record_kind, status, record_json,
          last_agency_event_id, updated_at
        )
        SELECT
          record_id, workspace_id, record_kind, status, record_json,
          last_agency_event_id, updated_at
        FROM agency_records_v9;
        DROP TABLE agency_records_v9;
        CREATE INDEX agency_records_kind_status
          ON agency_records (workspace_id, record_kind, status, record_id);
        PRAGMA user_version = ${String(sourceVersion)};
      `);
      raw.close();

      const migrated = openStore(databasePath, { allowSchemaMigration: true });
      expect(migrated.listAgencyEvents(WORKSPACE)).toEqual(authorityBefore);
      declareIntent(
        migrated,
        intentRecord({ intentId: sharedId, workspaceId: OTHER_WORKSPACE }),
      );
      expect(migrated.listAgencyRecords(OTHER_WORKSPACE)).toHaveLength(1);
      const version = new DatabaseSync(databasePath, { readOnly: true });
      expect(version.prepare('PRAGMA user_version').get()).toEqual({
        user_version: CONTINUUM_SQLITE_SCHEMA_VERSION,
      });
      version.close();
    },
  );

  it('declares, updates, and supersedes records with verified reopen', () => {
    const databasePath = freshDatabasePath('declare');
    const store = openStore(databasePath);
    const first = intentRecord();
    declareIntent(store, first);

    const stored = store.getAgencyRecord(WORKSPACE, first.intentId);
    expect(stored?.status).toBe('active');
    expect(stored?.recordKind).toBe('intent');

    // Supersession: new record declared + old record flipped in one batch.
    const second = intentRecord({
      supersedesIntentId: first.intentId,
      title: 'Keep exports verifiable (tightened)',
    });
    const bundle = bundleFor(store, {
      capabilityId: 'agency.declare',
      input: { kind: 'intent.declare', intentId: second.intentId } as JsonValue,
      principalKind: 'human',
    });
    store.commitAgencyTransition({
      events: [
        agencyEventFor(second, bundle.proposal.proposalId, 'declared'),
        agencyEventFor(
          { ...first, status: 'superseded' },
          bundle.proposal.proposalId,
          'updated',
        ),
      ],
      impactEdges: [],
      ...bundle,
    });
    expect(store.getAgencyRecord(WORKSPACE, first.intentId)?.status).toBe(
      'superseded',
    );
    expect(store.getAgencyRecord(WORKSPACE, second.intentId)?.status).toBe(
      'active',
    );
    expect(
      store.listAgencyRecords(WORKSPACE, { statuses: ['active'] }),
    ).toHaveLength(1);

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().mode).toBe('READ_WRITE');
    expect(reopened.status().agencyEventCount).toBe(3);
  });

  it('rejects double declaration, orphan updates, and identity rewrites', () => {
    const store = openStore(freshDatabasePath('reject'));
    const record = intentRecord();
    declareIntent(store, record);

    expect(() => declareIntent(store, record)).toThrow(/already declared/u);

    const orphan = intentRecord();
    const orphanBundle = bundleFor(store, {
      capabilityId: 'agency.declare',
      input: { kind: 'x' } as JsonValue,
      principalKind: 'human',
    });
    expect(() =>
      store.commitAgencyTransition({
        events: [
          agencyEventFor(orphan, orphanBundle.proposal.proposalId, 'updated'),
        ],
        impactEdges: [],
        ...orphanBundle,
      }),
    ).toThrow(/cannot be updated before it is declared/u);

    const rewriteBundle = bundleFor(store, {
      capabilityId: 'agency.declare',
      input: { kind: 'y' } as JsonValue,
      principalKind: 'human',
    });
    expect(() =>
      store.commitAgencyTransition({
        events: [
          agencyEventFor(
            { ...record, createdAt: T1, status: 'withdrawn' },
            rewriteBundle.proposal.proposalId,
            'updated',
          ),
        ],
        impactEdges: [],
        ...rewriteBundle,
      }),
    ).toThrow(/creation time/u);
  });

  it('rejects an agency event authorized by an unrelated capability', () => {
    const store = openStore(freshDatabasePath('agency-capability-binding'));
    const record = intentRecord();
    const unrelated = bundleFor(store, {
      capabilityId: 'memory.note.capture',
      input: { kind: 'unrelated' } as JsonValue,
      principalKind: 'human',
    });
    expect(() =>
      store.commitAgencyTransition({
        events: [
          agencyEventFor(record, unrelated.proposal.proposalId, 'declared'),
        ],
        impactEdges: [],
        ...unrelated,
      }),
    ).toThrow(/requires capability agency\.declare/u);
  });

  it('requires a supersession batch to flip the old record atomically', () => {
    const store = openStore(freshDatabasePath('supersede'));
    const first = intentRecord();
    declareIntent(store, first);
    const second = intentRecord({ supersedesIntentId: first.intentId });
    const bundle = bundleFor(store, {
      capabilityId: 'agency.declare',
      input: { kind: 'z' } as JsonValue,
      principalKind: 'human',
    });
    expect(() =>
      store.commitAgencyTransition({
        events: [agencyEventFor(second, bundle.proposal.proposalId, 'declared')],
        impactEdges: [],
        ...bundle,
      }),
    ).toThrow(/flip the superseded record in the same transaction/u);
  });

  it('refuses to reopen a terminal status', () => {
    // A revoked grant flipped back to active would quietly restore a
    // permission the owner withdrew.
    const store = openStore(freshDatabasePath('terminal'));
    const record = intentRecord();
    declareIntent(store, record);

    const withdraw = bundleFor(store, {
      capabilityId: 'agency.declare',
      input: { kind: 'withdraw' } as JsonValue,
      principalKind: 'human',
    });
    store.commitAgencyTransition({
      events: [
        agencyEventFor(
          { ...record, status: 'withdrawn' },
          withdraw.proposal.proposalId,
          'updated',
        ),
      ],
      impactEdges: [],
      ...withdraw,
    });
    expect(store.getAgencyRecord(WORKSPACE, record.intentId)?.status).toBe(
      'withdrawn',
    );

    const reopen = bundleFor(store, {
      capabilityId: 'agency.declare',
      input: { kind: 'reopen' } as JsonValue,
      principalKind: 'human',
    });
    expect(() =>
      store.commitAgencyTransition({
        events: [
          agencyEventFor(
            { ...record, status: 'active' },
            reopen.proposal.proposalId,
            'updated',
          ),
        ],
        impactEdges: [],
        ...reopen,
      }),
    ).toThrow(/cannot transition from withdrawn to active/u);
    expect(store.getAgencyRecord(WORKSPACE, record.intentId)?.status).toBe(
      'withdrawn',
    );
  });

  it('stores impact edges beside declarations and dedupes identical edges', () => {
    const store = openStore(freshDatabasePath('edges'));
    const record = intentRecord();
    const memoryRef = { kind: 'memory' as const, id: 'mem_00000000-0000-4000-8000-00000000aaaa' };
    const edge: ImpactEdge = {
      protocol: 'continuum.impact-edge.v1',
      impactEdgeId: freshId('ime'),
      workspaceId: WORKSPACE,
      from: { kind: 'intent', id: record.intentId },
      to: memoryRef,
      edgeKind: 'derived_from',
      detail: null,
      proposalId: freshId('prp'),
      createdAt: T2,
    };
    declareIntent(store, record, [edge]);
    declareIntent(store, intentRecord(), [
      { ...edge, impactEdgeId: freshId('ime') },
    ]);
    const edges = store.listImpactEdges(WORKSPACE, { touching: memoryRef });
    expect(edges).toHaveLength(1);
  });

  it('anchors the agency journal, so rolling it back is detected', () => {
    // The anchor originally covered memory_events alone. Every agency
    // declaration, action event, observation and gate receipt committed
    // without moving it, so restoring an old snapshot matched the stored
    // digest and opened verified — silently reverting revoked authority
    // and releasing every effect-key reservation.
    const directory = realpathSync(
      mkdtempSync(join(TASK_TEMP_ROOT, 'agency-anchor-')),
    );
    taskDirectories.push(directory);
    const databasePath = join(directory, 'db', 'continuum.sqlite');
    const anchorPath = join(directory, 'anchor', 'anchor.sqlite');
    mkdirSync(join(directory, 'db'), { recursive: true });
    mkdirSync(join(directory, 'anchor'), { recursive: true });

    const store = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath: anchorPath,
      allowJournalAnchorBootstrap: true,
    });
    stores.push(store);
    declareIntent(store, intentRecord());
    declareIntent(store, intentRecord());
    expect(store.status().journalTailAnchor).toBe('verified');
    store.close();

    const reopened = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath: anchorPath,
    });
    expect(reopened.status().journalTailAnchor).toBe('verified');
    reopened.close();

    // Remove the newest agency declaration. The remaining prefix is
    // internally consistent — only the external anchor can prove a
    // complete record was taken away.
    const raw = new DatabaseSync(databasePath, { defensive: false });
    raw.exec(`
      PRAGMA foreign_keys = OFF;
      DROP TRIGGER agency_events_no_delete;
      DELETE FROM agency_records WHERE record_id = (
        SELECT record_id FROM agency_events
        ORDER BY agency_sequence DESC LIMIT 1
      );
      DELETE FROM agency_events
      WHERE agency_sequence = (SELECT MAX(agency_sequence) FROM agency_events);
    `);
    raw.close();

    const damaged = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath: anchorPath,
    });
    stores.push(damaged);
    expect(damaged.status().journalTailAnchor).toBe('failed');
    expect(damaged.status().issues.join('\n')).toMatch(
      /external journal anchor does not match/u,
    );
  });

  it('reports a busy database as locked, not as damaged', () => {
    // Launching the app twice used to tell the owner their append-only
    // journal may have been tampered with.
    const databasePath = freshDatabasePath('busy');
    const holder = openStore(databasePath);
    declareIntent(holder, intentRecord());

    // Hold a write transaction open from another connection.
    const blocker = new DatabaseSync(databasePath);
    blocker.exec('PRAGMA busy_timeout = 0');
    blocker.exec('BEGIN IMMEDIATE');
    try {
      const second = ContinuumSQLiteStore.open({
        databasePath,
        timeoutMs: 1,
      });
      stores.push(second);
      expect(second.status().mode).toBe('LOCKED_BY_ANOTHER_PROCESS');
      expect(second.status().issues.join(' ')).toMatch(/not reporting damage/u);
      // Crucially NOT reported as an integrity failure.
      expect(second.status().mode).not.toBe('READ_ONLY_INTEGRITY_FAILURE');
    } finally {
      blocker.exec('ROLLBACK');
      blocker.close();
    }
  });

  it('inspects a database without changing a single byte of it', () => {
    // Opening a registered backup to look at it used to migrate it,
    // convert the journal to WAL and rewrite every projection row — so the
    // artifact no longer matched the hash the manifest recorded for it.
    const databasePath = freshDatabasePath('inspect');
    const store = openStore(databasePath);
    declareIntent(store, intentRecord());
    store.close();

    const before = readFileSync(databasePath);
    const inspected = ContinuumSQLiteStore.open({
      databasePath,
      inspectOnly: true,
    });
    expect(inspected.listAgencyRecords(WORKSPACE)).toHaveLength(1);
    expect(inspected.status().issues).toEqual([]);
    inspected.close();

    expect(readFileSync(databasePath).equals(before)).toBe(true);
  });

  it('refuses to write through an inspection open', () => {
    const databasePath = freshDatabasePath('inspect-readonly');
    const store = openStore(databasePath);
    store.close();
    const inspected = ContinuumSQLiteStore.open({
      databasePath,
      inspectOnly: true,
    });
    expect(() => declareIntent(inspected, intentRecord())).toThrow();
    inspected.close();
  });

  it('refuses direct UPDATE and DELETE on the agency journal', () => {
    const databasePath = freshDatabasePath('tamper');
    const store = openStore(databasePath);
    declareIntent(store, intentRecord());
    const raw = new DatabaseSync(databasePath);
    expect(() =>
      raw.exec("UPDATE agency_events SET record_kind = 'goal'"),
    ).toThrow(/append-only/u);
    expect(() => raw.exec('DELETE FROM agency_events')).toThrow(
      /append-only/u,
    );
    raw.close();
  });
});

describe('action lifecycle storage', () => {
  it('binds transition receipts and pre-effect reservations to their capability and proposal', () => {
    const store = openStore(freshDatabasePath('action-capability-binding'));
    const actionId = freshId('acn');
    const unrelated = bundleFor(store, {
      capabilityId: 'export.continuity.brief',
      input: { kind: 'action.request', actionId } as JsonValue,
      principalKind: 'human',
    });
    expect(() =>
      store.commitActionTransition({
        events: [
          actionEventFor(
            actionId,
            'requested',
            unrelated.proposal.proposalId,
          ),
          actionEventFor(
            actionId,
            'authorized',
            unrelated.proposal.proposalId,
          ),
        ],
        observation: null,
        impactEdges: [],
        ...unrelated,
      }),
    ).toThrow(/requires capability action\.request/u);

    requestAndAuthorize(store, actionId);
    const attempt = bundleFor(store, {
      capabilityId: 'export.continuity.brief',
      input: { kind: 'action.start', actionId } as JsonValue,
      principalKind: 'service',
    });
    const marker = actionEventFor(
      actionId,
      'started',
      attempt.proposal.proposalId,
    );
    expect(() =>
      store.beginActionAttempt(marker, {
        proposalId: freshId('prp'),
        capabilityId: attempt.proposal.capabilityId,
        rateLimitPerDay: null,
        delegationGrantId: null,
      }),
    ).toThrow(/reservation is not bound to its proposal/u);
    expect(() =>
      store.beginActionAttempt(marker, {
        proposalId: attempt.proposal.proposalId,
        capabilityId: 'action.compensate',
        rateLimitPerDay: null,
        delegationGrantId: null,
      }),
    ).toThrow(/requires capability export\.continuity\.brief/u);
    expect(store.getActionState(actionId)?.state).toBe('authorized');
  });

  it('walks request→authorize→start→settle with paired verification', () => {
    const databasePath = freshDatabasePath('happy');
    const store = openStore(databasePath);
    const actionId = freshId('acn');
    requestAndAuthorize(store, actionId);
    expect(store.getActionState(actionId)?.state).toBe('authorized');

    startAction(store, actionId);
    expect(store.getActionState(actionId)?.state).toBe('started');
    expect(store.listUnsettledActions(WORKSPACE)).toHaveLength(1);

    settleAction(store, actionId, 'succeeded');
    const settled = store.getActionState(actionId);
    expect(settled?.state).toBe('settled_succeeded');
    expect(settled?.verified).toBe(true);
    expect(store.listOutcomeObservations(actionId)).toHaveLength(1);
    expect(store.listUnsettledActions(WORKSPACE)).toHaveLength(0);

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().mode).toBe('READ_WRITE');
    expect(reopened.status().actionEventCount).toBe(4);
    expect(reopened.status().outcomeObservationCount).toBe(1);
  });

  it('holds one open action per effect key and frees it on conclusive failure', () => {
    const store = openStore(freshDatabasePath('collision'));
    const first = freshId('acn');
    requestAndAuthorize(store, first);

    const second = freshId('acn');
    expect(() => requestAndAuthorize(store, second)).toThrow(
      new RegExp(`already held by open action ${first}`, 'u'),
    );

    startAction(store, first);
    settleAction(store, first, 'failed', { withObservation: false });
    expect(store.getActionState(first)?.state).toBe('settled_failed');

    // Conclusive failure released the key: a new action may claim it.
    requestAndAuthorize(store, second);
    expect(store.getActionState(second)?.state).toBe('authorized');
  });

  it('refuses a succeeded settlement without its observation or with a mismatch', () => {
    const store = openStore(freshDatabasePath('honesty'));
    const actionId = freshId('acn');
    requestAndAuthorize(store, actionId);
    startAction(store, actionId);

    expect(() =>
      settleAction(store, actionId, 'succeeded', { withObservation: false }),
    ).toThrow(/succeeded settlement must bind the outcome observation/u);
    expect(() =>
      settleAction(store, actionId, 'succeeded', { observationMatches: false }),
    ).toThrow(/read-back that matches/u);
    expect(store.getActionState(actionId)?.state).toBe('started');
  });

  it('supports completion_unknown → reconciling → reconciled settlement', () => {
    const databasePath = freshDatabasePath('reconcile');
    const store = openStore(databasePath);
    const actionId = freshId('acn');
    requestAndAuthorize(store, actionId);
    startAction(store, actionId);
    settleAction(store, actionId, 'completion_unknown', {
      withObservation: false,
    });
    expect(store.getActionState(actionId)?.state).toBe('completion_unknown');
    expect(store.listUnsettledActions(WORKSPACE)).toHaveLength(1);

    const bundle = bundleFor(store, {
      capabilityId: 'action.reconcile',
      input: { kind: 'action.reconcile', actionId } as JsonValue,
      principalKind: 'service',
    });
    store.commitActionTransition({
      events: [
        actionEventFor(actionId, 'reconciling', bundle.proposal.proposalId),
      ],
      observation: null,
      impactEdges: [],
      ...bundle,
    });
    settleAction(store, actionId, 'succeeded', { reconciled: true });
    const state = store.getActionState(actionId);
    expect(state?.state).toBe('settled_succeeded');
    expect(state?.verified).toBe(true);

    store.close();
    expect(openStore(databasePath).status().mode).toBe('READ_WRITE');
  });

  it('increments attempts on retry after conclusive failure', () => {
    const store = openStore(freshDatabasePath('retry'));
    const actionId = freshId('acn');
    requestAndAuthorize(store, actionId);
    startAction(store, actionId);
    settleAction(store, actionId, 'failed', { withObservation: false });

    const bundle = bundleFor(store, {
      capabilityId: 'export.continuity.brief',
      input: { kind: 'action.retry', actionId } as JsonValue,
      principalKind: 'service',
    });
    store.beginActionAttempt(
      actionEventFor(actionId, 'started', bundle.proposal.proposalId, {
        attemptNumber: 2,
      }),
      {
        proposalId: bundle.proposal.proposalId,
        capabilityId: bundle.proposal.capabilityId,
        rateLimitPerDay: null,
        delegationGrantId: null,
      },
    );
    expect(store.getActionState(actionId)?.attemptNumber).toBe(2);
    settleAction(store, actionId, 'succeeded', { attemptNumber: 2 });
    expect(store.getActionState(actionId)?.verified).toBe(true);
  });

  it('rebuilds agency and action projections identically from the journals', () => {
    const store = openStore(freshDatabasePath('rebuild'));
    declareIntent(store, intentRecord());
    const actionId = freshId('acn');
    requestAndAuthorize(store, actionId);
    startAction(store, actionId);
    settleAction(store, actionId, 'succeeded');

    const agencyBefore = store.listAgencyRecords(WORKSPACE);
    const actionBefore = store.getActionState(actionId);
    store.rebuildProjections();
    expect(store.listAgencyRecords(WORKSPACE)).toEqual(agencyBefore);
    expect(store.getActionState(actionId)).toEqual(actionBefore);
  });
});

describe('a delegation bound that does not depend on settlement', () => {
  it('refuses a second pre-effect reservation under a one-use grant', () => {
    /**
     * maxUses used to be counted from gate_receipts, which do not exist
     * until an action SETTLES. Two attempts started before either settled
     * therefore both read "0 used" and both ran — the bound held only for
     * sequential callers, which is the one case that does not matter.
     *
     * This drives the reduced form of the race directly: two reservations
     * with no receipt in between. Under the old rule both succeeded.
     */
    const store = openStore(freshDatabasePath('delegation-race'));
    const grantId = freshId('dlg');
    const grant: DelegationGrant = {
      protocol: 'continuum.delegation-grant.v1',
      grantId,
      workspaceId: WORKSPACE,
      grantedBy: OWNER,
      granteePrincipalId: EXECUTOR,
      granteeKind: 'worker',
      capabilityIds: ['export.continuity.brief'],
      scopePath: '/',
      expiresAt: '2027-01-01T00:00:00.000Z',
      maxUses: 1,
      status: 'active',
      createdAt: T0,
    };
    const grantBundle = bundleFor(store, {
      capabilityId: 'agency.declare',
      input: { kind: 'delegation.declare', grantId } as JsonValue,
      principalKind: 'human',
    });
    store.commitAgencyTransition({
      events: [
        agencyEventFor(grant, grantBundle.proposal.proposalId, 'declared'),
      ],
      impactEdges: [],
      ...grantBundle,
    });

    const reserve = (actionId: string, effectKey: string): string => {
      const bundle = bundleFor(store, {
        capabilityId: 'action.request',
        input: { kind: 'action.execute', actionId } as JsonValue,
        // The principal shape is irrelevant here: the bound is enforced by
        // the reservation table, not by who is asking.
        principalKind: 'human',
      });
      store.commitActionTransition({
        events: [
          actionEventFor(actionId, 'requested', bundle.proposal.proposalId, {
            effectKey,
            request: { ...actionRequestRecord(actionId), effectKey },
          }),
          actionEventFor(actionId, 'authorized', bundle.proposal.proposalId, {
            effectKey,
          }),
        ],
        observation: null,
        impactEdges: [],
        ...bundle,
      });
      const attempt = bundleFor(store, {
        capabilityId: 'export.continuity.brief',
        input: { kind: 'action.start', actionId } as JsonValue,
        principalKind: 'human',
      });
      store.beginActionAttempt(
        actionEventFor(actionId, 'started', attempt.proposal.proposalId, {
          effectKey,
        }),
        {
          proposalId: attempt.proposal.proposalId,
          capabilityId: 'export.continuity.brief',
          rateLimitPerDay: null,
          delegationGrantId: grantId,
        },
      );
      return attempt.proposal.proposalId;
    };

    const firstAction = freshId('acn');
    const secondAction = freshId('acn');
    expect(store.delegationUsesByGrantId(WORKSPACE)[grantId]).toBeUndefined();
    const firstProposalId = reserve(firstAction, `${EFFECT_KEY}:a`);

    /**
     * The same window seen from outside the transaction. The gate's policy
     * context and the desk's capability list both predict whether a grant
     * still admits a proposal; when they counted settled receipts they read
     * "0 used" here and went on to admit and advertise a capability this
     * store would then refuse at commit.
     */
    expect(store.delegationUsesByGrantId(WORKSPACE)[grantId]).toBe(1);
    expect(
      store.delegationUsesByGrantIdExcludingProposal(
        WORKSPACE,
        firstProposalId,
      )[grantId],
    ).toBeUndefined();

    // No settlement, therefore no receipt — exactly the concurrent window.
    expect(() => {
      reserve(secondAction, `${EFFECT_KEY}:b`);
    }).toThrow(/permitted uses/u);
    store.close();
  });
});

describe('the versioned journal anchor', () => {
  const anchorPathFor = (): string => {
    const directory = realpathSync(
      mkdtempSync(join(TASK_TEMP_ROOT, 'anchor-')),
    );
    taskDirectories.push(directory);
    return join(directory, 'journal-anchor.sqlite');
  };

  it('upgrades a v1 anchor in place instead of leaving it unprotected', () => {
    /**
     * A v1 anchor stores the memory head vector alone, so on a
     * current-schema database the agency, action, observation, impact and
     * receipt journals are entirely unanchored — they can be rolled back
     * while the anchor still reports `verified`. On an instance with no
     * memory events the v1 payload is the constant `[]`, which matches
     * every possible database state.
     *
     * Bootstrap could not fix it: it ran only when anchor_meta was absent,
     * so re-running it reported success and changed nothing, and the only
     * other escape was deleting the anchor file — which the backup rules
     * forbid. The upgrade now happens under the same explicit confirmation.
     */
    const databasePath = freshDatabasePath('anchor-v1');
    const journalAnchorPath = anchorPathFor();
    const bootstrapped = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath,
      allowJournalAnchorBootstrap: true,
    });
    expect(bootstrapped.status().journalAnchorCoverage).toBe(
      'all_authority_journals',
    );
    bootstrapped.close();

    // Rewrite the newest checkpoint in the v1 shape, as an anchor created
    // by an older build would be.
    const anchor = new DatabaseSync(journalAnchorPath);
    const row = anchor
      .prepare(
        'SELECT checkpoint_sequence, heads_json FROM anchor_checkpoints ORDER BY checkpoint_sequence DESC LIMIT 1',
      )
      .get() as { checkpoint_sequence: number; heads_json: string };
    const payload = JSON.parse(row.heads_json) as { heads: unknown };
    anchor.close();

    const primary = ContinuumSQLiteStore.open({ databasePath });
    const heads = JSON.stringify(payload.heads);
    primary.close();

    const anchorWrite = new DatabaseSync(journalAnchorPath);
    anchorWrite.exec('DROP TRIGGER IF EXISTS anchor_checkpoints_no_update');
    anchorWrite
      .prepare(
        'UPDATE anchor_checkpoints SET heads_json = ?, heads_digest = ? WHERE checkpoint_sequence = ?',
      )
      .run(
        heads,
        sha256CanonicalJson(payload.heads as JsonValue),
        row.checkpoint_sequence,
      );
    anchorWrite.close();

    // Without the confirmation it fails closed: Schema 14 authority may
    // never be writable while an older payload omits its task journals.
    const readOnly = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath,
    });
    expect(readOnly.status().journalAnchorCoverage).toBe('memory_journal_only');
    expect(readOnly.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
      journalTailAnchor: 'failed',
    });
    expect(readOnly.status().issues.join('\n')).toMatch(
      /Schema 14 primary with Anchor v1 is an incomplete migration pair/u,
    );
    readOnly.close();

    // With it, the anchor is upgraded in place — nothing is deleted.
    const upgraded = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath,
      allowJournalAnchorBootstrap: true,
    });
    expect(upgraded.status().journalAnchorCoverage).toBe(
      'all_authority_journals',
    );
    expect(upgraded.status().mode).toBe('READ_WRITE');
    upgraded.close();

    const after = ContinuumSQLiteStore.open({ databasePath, journalAnchorPath });
    expect(after.status().journalAnchorCoverage).toBe('all_authority_journals');
    expect(after.status().journalTailAnchor).toBe('verified');
    after.close();
  });
});

describe('inspecting a registered backup', () => {
  it('reports a healthy artifact as healthy, and an old one at all', () => {
    /**
     * Two defects met here. `status()` counted every journal in one query,
     * so a pre-v6 backup threw `no such table: action_events` — and
     * `status()` is the ONLY accessor for the issue list, so inspecting an
     * older registered backup reported nothing whatsoever. The only way
     * left to look at it was a normal open, which migrates the file and
     * changes the very bytes inspection exists to preserve.
     *
     * And a clean artifact reported `authorityIntegrity: "failed"` with an
     * empty issue list, because inspection reused the integrity-failure
     * mode. Deciding whether a backup is restorable is the whole point of
     * inspecting one.
     */
    const databasePath = freshDatabasePath('inspect-healthy');
    const seeded = openStore(databasePath);
    declareIntent(seeded, intentRecord());
    seeded.close();

    const inspected = ContinuumSQLiteStore.open({
      databasePath,
      inspectOnly: true,
    });
    const status = inspected.status();
    expect(status.issues).toEqual([]);
    expect(status.authorityIntegrity).toBe('verified');
    expect(status.mode).toBe('INSPECTION');
    expect(status.agencyEventCount).toBeGreaterThan(0);
    inspected.close();

    // An older backup: drop the v6 journals to make it pre-v6 in shape.
    const oldPath = freshDatabasePath('inspect-old');
    const old = openStore(oldPath);
    old.close();
    const raw = new DatabaseSync(oldPath);
    for (const table of [
      'impact_edges',
      'outcome_observations',
      'action_state',
      'action_events',
      'agency_records',
      'agency_events',
    ]) {
      raw.exec(`DROP TRIGGER IF EXISTS ${table}_no_update`);
      raw.exec(`DROP TRIGGER IF EXISTS ${table}_no_delete`);
      raw.exec(`DROP TABLE IF EXISTS ${table}`);
    }
    raw.exec('PRAGMA user_version = 5');
    raw.close();

    const older = ContinuumSQLiteStore.open({
      databasePath: oldPath,
      inspectOnly: true,
    });
    // The point: it ANSWERS instead of throwing.
    const oldStatus = older.status();
    expect(oldStatus.actionEventCount).toBe(0);
    expect(older.inspectedSchemaVersion).toBe(5);
    older.close();
  });
});
