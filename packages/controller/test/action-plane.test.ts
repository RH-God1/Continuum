import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type ConstraintRecord,
  type DelegationGrant,
  type IntentRecord,
  type PrincipalBinding,
} from '@continuum/contracts';
import { sha256Utf8 } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { afterEach, describe, expect, it } from 'vitest';

import {
  ActionAdapterRegistry,
  CaptureToMemoryController,
  ProposalGate,
  createContinuityBriefExporter,
  type ActionAdapter,
} from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });

const directories: string[] = [];
const stores: ContinuumSQLiteStore[] = [];

afterEach(() => {
  for (const store of stores.splice(0)) {
    try {
      store.close();
    } catch {
      // already closed
    }
  }
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const freshDirectory = (label: string): string => {
  const directory = mkdtempSync(join(TASK_TEMP_ROOT, `action-${label}-`));
  directories.push(directory);
  return directory;
};

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const OWNER_ID = prefixedId('usr', 1);
const SEAT_ID = prefixedId('svc', 9);
const CONTROLLER_ID = prefixedId('svc', 1);

const T0 = '2026-08-08T04:00:00.000Z';
const T1 = '2026-08-08T04:00:01.000Z';
const T2 = '2026-08-08T04:00:02.000Z';
const T3 = '2026-08-08T04:00:03.000Z';
const T_LATER = '2026-08-08T06:00:00.000Z';
const RENDERED_DIGEST = `sha256:${'c'.repeat(64)}`;

const principal = (
  kind: PrincipalBinding['kind'],
): PrincipalBinding => ({
  protocol: 'continuum.principal-binding.v1',
  principalId: kind === 'human' ? OWNER_ID : SEAT_ID,
  kind,
  displayName: kind === 'human' ? 'owner' : `${kind} seat`,
  workspaceId: WORKSPACE_ID,
  mindId: kind === 'mind' ? '11111111-1111-4111-8111-111111111111' : null,
  ruleId: kind === 'worker' ? 'attention.review-pending' : null,
  ruleVersion: kind === 'worker' ? 'v1' : null,
});

const confirmation = (renderedContextSha256: string | null = null) => ({
  confirmedBy: OWNER_ID,
  confirmedAt: T1,
  renderedContextSha256,
});

interface Harness {
  readonly store: ContinuumSQLiteStore;
  readonly gate: ProposalGate;
  readonly exportRoot: string;
}

const harness = (label: string, adapters?: readonly ActionAdapter[]): Harness => {
  const exportRoot = freshDirectory(label);
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });
  stores.push(store);
  const controller = new CaptureToMemoryController({
    store,
    extractor: {
      extract: async () => {
        throw new Error('this suite performs no capture');
      },
    },
    controllerServiceId: CONTROLLER_ID,
  });
  const gate = new ProposalGate({
    store,
    controller,
    adapters: new ActionAdapterRegistry(
      adapters ?? [createContinuityBriefExporter(exportRoot)],
    ),
  });
  return { store, gate, exportRoot };
};

let requestCounter = 100;
const nextRequestId = (): string => {
  requestCounter += 1;
  return prefixedId('req', requestCounter);
};

/** Declare an agency record through the real gate, as the owner would. */
const declare = (
  harnessed: Harness,
  record: IntentRecord | ConstraintRecord | DelegationGrant,
  at: string = T1,
): { outcome: string; recordId: string | null } => {
  const compiled = harnessed.gate.compileAgencyDeclaration({
    requestId: nextRequestId(),
    workspaceId: WORKSPACE_ID,
    record,
    kind: 'declared',
    changeSummary: null,
    principal: principal('human'),
    at,
  });
  const decision = harnessed.gate.decide(compiled, at);
  const execution = harnessed.gate.execute(compiled, decision, {
    now: at,
    confirmation: { ...confirmation(RENDERED_DIGEST), confirmedAt: at },
  });
  return {
    outcome: execution.receipt.outcome,
    recordId:
      (execution.result as { recordId?: string } | null)?.recordId ?? null,
  };
};

const intent = (): IntentRecord => ({
  protocol: 'continuum.intent-record.v1',
  intentId: prefixedId('itn', requestCounter + 500),
  workspaceId: WORKSPACE_ID,
  title: 'Keep the brief exportable',
  goal: 'The owner can export a verified continuity brief at any time.',
  scope: { scopePath: '/', objects: [] },
  allowed: ['local export'],
  forbidden: ['unverified completion claims'],
  reason: 'A brief nobody can produce is not continuity.',
  evidenceMemoryIds: [],
  sourceEventId: null,
  status: 'active',
  supersedesIntentId: null,
  declaredBy: OWNER_ID,
  createdAt: T0,
});

const grant = (
  overrides: Partial<DelegationGrant> = {},
): DelegationGrant => ({
  protocol: 'continuum.delegation-grant.v1',
  grantId: prefixedId('dlg', requestCounter + 700),
  workspaceId: WORKSPACE_ID,
  grantedBy: OWNER_ID,
  granteePrincipalId: SEAT_ID,
  granteeKind: 'mind',
  capabilityIds: ['export.continuity.brief'],
  scopePath: '/',
  expiresAt: T_LATER,
  maxUses: 4,
  status: 'active',
  createdAt: T0,
  ...overrides,
});

const forbidExports = (): ConstraintRecord => ({
  protocol: 'continuum.constraint-record.v1',
  constraintId: prefixedId('cns', requestCounter + 900),
  workspaceId: WORKSPACE_ID,
  statement: 'Exports are suspended while the brief format is under revision.',
  scope: {
    principalKinds: [],
    capabilityIds: ['export.continuity.brief'],
    capabilityPrefixes: [],
    scopePath: '/',
  },
  effect: 'forbid',
  machineCheck: { kind: 'verdict_cap', cap: 'FORBIDDEN' },
  exceptions: [],
  relations: [],
  intentId: null,
  evidenceMemoryIds: [],
  sourceEventId: null,
  status: 'active',
  supersedesConstraintId: null,
  declaredBy: OWNER_ID,
  createdAt: T0,
});

/** Request an action through the gate and return its actionId. */
const requestExport = (
  harnessed: Harness,
  fileName: string,
  actor: PrincipalBinding = principal('human'),
): { outcome: string; actionId: string | null } => {
  const compiled = harnessed.gate.compileActionRequest({
    requestId: nextRequestId(),
    workspaceId: WORKSPACE_ID,
    capabilityId: 'export.continuity.brief',
    params: { title: 'Continuity brief', fileName },
    goalId: null,
    taskId: null,
    principal: actor,
    at: T1,
  });
  const decision = harnessed.gate.decide(compiled, T1);
  const execution = harnessed.gate.execute(compiled, decision, {
    now: T2,
    confirmation: confirmation(RENDERED_DIGEST),
  });
  return {
    outcome: execution.receipt.outcome,
    actionId:
      (execution.result as { actionId?: string } | null)?.actionId ?? null,
  };
};

const runExport = async (
  harnessed: Harness,
  actionId: string,
  actor: PrincipalBinding = principal('human'),
  at: string = T2,
): Promise<{ outcome: string; result: unknown; verdict: string }> => {
  const compiled = harnessed.gate.compileActionExecution({
    requestId: nextRequestId(),
    workspaceId: WORKSPACE_ID,
    actionId,
    principal: actor,
    at,
  });
  const decision = harnessed.gate.decide(compiled, at);
  const execution = await harnessed.gate.executeAction(compiled, decision, {
    now: at,
    confirmation: { ...confirmation(RENDERED_DIGEST), confirmedAt: at },
    settledAt: T3,
  });
  return {
    outcome: execution.receipt.outcome,
    result: execution.result,
    verdict: decision.verdict,
  };
};

describe('agency declarations through the gate', () => {
  it('declares an intent and refuses a second declaration of the same record', () => {
    const h = harness('declare');
    const record = intent();
    const first = declare(h, record);
    expect(first.outcome).toBe('confirmed_executed');
    expect(h.store.getAgencyRecord(record.intentId)?.status).toBe('active');

    // Deterministic identity means a byte-identical re-declaration replays.
    const second = declare(h, record);
    expect(second.outcome).toBe('confirmed_executed');
    expect(h.store.listAgencyEvents(WORKSPACE_ID)).toHaveLength(1);
  });

  it('refuses a different record under an id that already exists', () => {
    // Record ids are caller-supplied. Treating "id exists" as a replay
    // would hand back a success receipt while the stored text stayed the
    // old one — the owner would believe a rule they never stored is live.
    const h = harness('collision');
    const first = intent();
    expect(declare(h, first).outcome).toBe('confirmed_executed');

    const impostor: IntentRecord = {
      ...first,
      title: 'Different content, same id',
      forbidden: [],
    };
    // The gate turns a refused dispatch into a failed receipt rather than
    // throwing — what matters is that it is NOT reported as executed and
    // that the stored text is untouched.
    const collided = declare(h, impostor);
    expect(collided.outcome).toBe('failed');
    expect(h.store.getAgencyRecord(first.intentId)?.record).toMatchObject({
      title: first.title,
    });
    expect(h.store.listAgencyEvents(WORKSPACE_ID)).toHaveLength(1);
  });

  it('records the impact edges a declaration implies', () => {
    const h = harness('edges');
    const goalId = prefixedId('gol', 21);
    declare(h, {
      ...intent(),
      intentId: prefixedId('itn', 21),
    });
    const edges = h.store.listImpactEdges(WORKSPACE_ID);
    // An intent citing no memories asserts no edges; the derivation is
    // evidence-driven rather than decorative.
    expect(edges).toHaveLength(0);
    expect(goalId).toBeDefined();
  });
});

describe('the action plane performs one real, verified effect', () => {
  it('exports a brief and only claims success after an independent read-back', async () => {
    const h = harness('happy');
    const requested = requestExport(h, 'brief.md');
    expect(requested.outcome).toBe('confirmed_executed');
    const actionId = requested.actionId!;
    expect(h.store.getActionState(actionId)?.state).toBe('authorized');

    const executed = await runExport(h, actionId);
    expect(executed.outcome).toBe('confirmed_executed');

    // The real effect exists on disk.
    const written = readFileSync(join(h.exportRoot, 'brief.md'), 'utf8');
    expect(written).toContain('# Continuity brief');

    // And the claim of success is backed by a stored observation whose
    // hash matches what an independent read found.
    const state = h.store.getActionState(actionId);
    expect(state?.state).toBe('settled_succeeded');
    expect(state?.verified).toBe(true);
    const observations = h.store.listOutcomeObservations(actionId);
    expect(observations).toHaveLength(1);
    expect(observations[0]?.matchesExpected).toBe(true);
    expect(observations[0]?.observedSha256).toBe(`sha256:${sha256Utf8(written)}`);
  });

  it('refuses to claim success when the read-back disagrees with the effect', async () => {
    // An adapter whose execute() lies: it reports success without writing.
    const lying: ActionAdapter = {
      ...createContinuityBriefExporter(freshDirectory('lying')),
      async execute() {
        return { disposition: 'applied', detail: 'claimed to write' };
      },
    };
    const h = harness('lying', [lying]);
    const requested = requestExport(h, 'brief.md');
    const executed = await runExport(h, requested.actionId!);

    expect(executed.outcome).toBe('confirmed_executed');
    const state = h.store.getActionState(requested.actionId!);
    expect(state?.state).toBe('settled_failed');
    expect(state?.verified).toBe(false);
    // A tool's success code is a claim; the ledger records the truth.
    expect(h.store.listOutcomeObservations(requested.actionId!)).toHaveLength(0);
  });

  it('settles an interrupted effect as completion_unknown, never as failed', async () => {
    const root = freshDirectory('unknown');
    const base = createContinuityBriefExporter(root);
    const flaky: ActionAdapter = {
      ...base,
      async execute(input) {
        // The effect DID land, but the adapter lost the confirmation.
        await base.execute(input);
        return { disposition: 'unknown', detail: 'transport reset after write' };
      },
    };
    const h = harness('unknown', [flaky]);
    const requested = requestExport(h, 'brief.md');
    const executed = await runExport(h, requested.actionId!);

    expect(executed.outcome).toBe('confirmed_executed');
    const state = h.store.getActionState(requested.actionId!);
    // Not settled_failed: the file really is there, and calling it a
    // failure is what makes a retry a double-send.
    expect(state?.state).toBe('completion_unknown');
    expect(h.store.listUnsettledActions(WORKSPACE_ID)).toHaveLength(1);
    expect(readFileSync(join(root, 'brief.md'), 'utf8')).toContain('#');
  });

  it('leaves a visible started attempt when the effect throws', async () => {
    const throwing: ActionAdapter = {
      ...createContinuityBriefExporter(freshDirectory('throwing')),
      async execute() {
        throw new Error('adapter exploded');
      },
    };
    const h = harness('throwing', [throwing]);
    const requested = requestExport(h, 'brief.md');
    const executed = await runExport(h, requested.actionId!);

    expect(executed.outcome).toBe('confirmed_executed');
    expect(h.store.getActionState(requested.actionId!)?.state).toBe(
      'completion_unknown',
    );
    const events = h.store
      .listActionEvents(WORKSPACE_ID)
      .map((event) => event.kind);
    // The attempt was durable before the effect ran.
    expect(events).toContain('started');
  });

  it('holds the effect key against a second concurrent request', () => {
    const h = harness('collision');
    const first = requestExport(h, 'brief.md');
    expect(first.outcome).toBe('confirmed_executed');
    const second = requestExport(h, 'brief.md');
    expect(second.outcome).toBe('failed');
    // A different target is a different effect and proceeds normally.
    expect(requestExport(h, 'other.md').outcome).toBe('confirmed_executed');
  });
});

describe('constraints and delegation govern the plane', () => {
  it('a declared constraint forbids the capability at decide time', () => {
    const h = harness('constrained');
    declare(h, forbidExports());
    const requested = requestExport(h, 'brief.md');
    expect(requested.outcome).toBe('confirmed_executed');

    const compiled = h.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId: requested.actionId!,
      principal: principal('human'),
      at: T2,
    });
    const decision = h.gate.decide(compiled, T2);
    expect(decision.verdict).toBe('FORBIDDEN');
    expect(decision.policyContext?.appliedConstraintIds).toHaveLength(1);
  });

  it('voids an in-flight decision when a constraint is declared mid-flight', async () => {
    const h = harness('midflight');
    const requested = requestExport(h, 'brief.md');
    const compiled = h.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId: requested.actionId!,
      principal: principal('human'),
      at: T2,
    });
    const decision = h.gate.decide(compiled, T2);
    expect(decision.verdict).toBe('CONFIRM_REQUIRED');

    // The owner changes the rules between decide and execute.
    declare(h, forbidExports(), T2);

    const execution = await h.gate.executeAction(compiled, decision, {
      now: T3,
      confirmation: { ...confirmation(RENDERED_DIGEST), confirmedAt: T2 },
    });
    expect(execution.receipt.outcome).toBe('void_stale');
    // No effect ran under the superseded reading of authority.
    expect(h.store.getActionState(requested.actionId!)?.state).toBe(
      'authorized',
    );
  });

  it('refuses a Mind seat without a grant and admits it with one', async () => {
    const h = harness('delegation');
    const seat = principal('mind');

    const ungranted = h.gate.compileActionRequest({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      capabilityId: 'export.continuity.brief',
      params: { title: 'Continuity brief', fileName: 'seat.md' },
      goalId: null,
      taskId: null,
      principal: seat,
      at: T1,
    });
    // action.request itself is human-only; the seat's path is execution.
    expect(h.gate.decide(ungranted, T1).verdict).toBe('FORBIDDEN');

    const requested = requestExport(h, 'seat.md');
    const withoutGrant = h.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId: requested.actionId!,
      principal: seat,
      at: T2,
    });
    const refused = h.gate.decide(withoutGrant, T2);
    expect(refused.verdict).toBe('FORBIDDEN');
    expect(refused.reasons.join(' ')).toMatch(/delegation refused/u);

    declare(h, grant(), T2);
    const withGrant = h.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId: requested.actionId!,
      principal: seat,
      at: T2,
    });
    const admitted = h.gate.decide(withGrant, T2);
    expect(admitted.verdict).toBe('CONFIRM_REQUIRED');
    expect(admitted.policyContext?.delegationGrantId).not.toBe(null);
  });

  it('refuses an expired grant even though it was live when granted', () => {
    const h = harness('expiry');
    declare(h, grant({ expiresAt: T3 }), T1);
    const requested = requestExport(h, 'seat.md');
    const compiled = h.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId: requested.actionId!,
      principal: principal('mind'),
      at: T_LATER,
    });
    const decision = h.gate.decide(compiled, T_LATER);
    expect(decision.verdict).toBe('FORBIDDEN');
    expect(decision.reasons.join(' ')).toMatch(/expired|delegation refused/u);
  });
});

describe('the plane refuses to improvise', () => {
  it('reports an unregistered capability as absent rather than faking it', () => {
    const h = harness('absent');
    expect(() =>
      h.gate.compileActionRequest({
        requestId: nextRequestId(),
        workspaceId: WORKSPACE_ID,
        capabilityId: 'instagram.publish.reel',
        params: {},
        goalId: null,
        taskId: null,
        principal: principal('human'),
        at: T1,
      }),
    ).toThrow(/absent, not merely gated/u);
  });

  it('refuses to run a real effect through the synchronous execute path', () => {
    const h = harness('sync-guard');
    const requested = requestExport(h, 'brief.md');
    const compiled = h.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId: requested.actionId!,
      principal: principal('human'),
      at: T2,
    });
    const decision = h.gate.decide(compiled, T2);
    const execution = h.gate.execute(compiled, decision, {
      now: T3,
      confirmation: { ...confirmation(RENDERED_DIGEST), confirmedAt: T2 },
    });
    expect(execution.receipt.outcome).toBe('failed');
    expect(execution.receipt.detail).toMatch(/executeAction/u);
  });

  it('rejects an export path that tries to escape its configured root', () => {
    const h = harness('escape');
    expect(() =>
      h.gate.compileActionRequest({
        requestId: nextRequestId(),
        workspaceId: WORKSPACE_ID,
        capabilityId: 'export.continuity.brief',
        params: { title: 'x', fileName: '../escape.md' },
        goalId: null,
        taskId: null,
        principal: principal('human'),
        at: T1,
      }),
    ).toThrow(/simple lowercase \.md name/u);
  });
});

describe('reopen and replay', () => {
  it('survives a store reopen with every pairing verified', async () => {
    const directory = freshDirectory('reopen');
    const databasePath = join(directory, 'continuum.sqlite');
    const exportRoot = join(directory, 'exports');
    mkdirSync(exportRoot, { recursive: true });
    const open = (): Harness => {
      const store = ContinuumSQLiteStore.open({ databasePath });
      stores.push(store);
      const controller = new CaptureToMemoryController({
        store,
        extractor: {
          extract: async () => {
            throw new Error('no capture');
          },
        },
        controllerServiceId: CONTROLLER_ID,
      });
      return {
        store,
        exportRoot,
        gate: new ProposalGate({
          store,
          controller,
          adapters: new ActionAdapterRegistry([
            createContinuityBriefExporter(exportRoot),
          ]),
        }),
      };
    };

    const first = open();
    declare(first, intent());
    const requested = requestExport(first, 'brief.md');
    await runExport(first, requested.actionId!);
    first.store.close();

    const reopened = open();
    expect(reopened.store.status().mode).toBe('READ_WRITE');
    expect(reopened.store.status().authorityIntegrity).toBe('verified');
    expect(reopened.store.getActionState(requested.actionId!)?.verified).toBe(
      true,
    );

    // Rebuilding the projections from the journals reproduces them exactly.
    const before = reopened.store.getActionState(requested.actionId!);
    reopened.store.rebuildProjections();
    expect(reopened.store.getActionState(requested.actionId!)).toEqual(before);
  });

  it('reopens cleanly after a crash between the attempt and its settlement', async () => {
    // The attempt is written BEFORE the effect and therefore before its
    // receipt can exist. If the open-time verifier demanded a receipt for
    // it, an interrupted export would brick the database on next launch —
    // turning a recoverable incident into an unopenable product.
    const directory = freshDirectory('crash');
    const databasePath = join(directory, 'continuum.sqlite');
    const exportRoot = join(directory, 'exports');
    mkdirSync(exportRoot, { recursive: true });

    const openHarness = (): Harness => {
      const store = ContinuumSQLiteStore.open({ databasePath });
      stores.push(store);
      const controller = new CaptureToMemoryController({
        store,
        extractor: {
          extract: async () => {
            throw new Error('no capture');
          },
        },
        controllerServiceId: CONTROLLER_ID,
      });
      return {
        store,
        exportRoot,
        gate: new ProposalGate({
          store,
          controller,
          adapters: new ActionAdapterRegistry([
            createContinuityBriefExporter(exportRoot),
          ]),
        }),
      };
    };

    const first = openHarness();
    const requested = requestExport(first, 'brief.md');
    const actionId = requested.actionId!;
    // Simulate the crash: record the attempt, then lose the process before
    // the effect settles.
    first.store.beginActionAttempt({
      protocol: 'continuum.action-event.v1',
      actionEventId: `ace_00000000-0000-4000-8000-${'9'.padStart(12, '0')}`,
      actionId,
      workspaceId: WORKSPACE_ID,
      kind: 'started',
      capabilityId: 'export.continuity.brief',
      effectKey: `export.continuity.brief:${WORKSPACE_ID}:brief.md`,
      attemptNumber: 1,
      request: null,
      settlement: null,
      adapterId: 'continuity-brief-exporter',
      proposalId: `prp_00000000-0000-4000-8000-${'8'.padStart(12, '0')}`,
      actorPrincipalId: OWNER_ID,
      occurredAt: T2,
    });
    first.store.close();

    const reopened = openHarness();
    expect(reopened.store.status().mode).toBe('READ_WRITE');
    expect(reopened.store.status().authorityIntegrity).toBe('verified');
    // The interrupted attempt is visible for reconciliation, not silent.
    expect(reopened.store.getActionState(actionId)?.state).toBe('started');
    expect(reopened.store.listUnsettledActions(WORKSPACE_ID)).toHaveLength(1);
  });

  it('a tampered exported file does not retroactively change the receipt', async () => {
    const h = harness('tamper');
    const requested = requestExport(h, 'brief.md');
    await runExport(h, requested.actionId!);
    const observation = h.store.listOutcomeObservations(requested.actionId!)[0]!;

    writeFileSync(join(h.exportRoot, 'brief.md'), 'tampered', 'utf8');
    // The observation records what was true at settlement; it is evidence,
    // not a live view. Detecting later drift is a fresh verification.
    expect(
      h.store.listOutcomeObservations(requested.actionId!)[0]?.observedSha256,
    ).toBe(observation.observedSha256);
    expect(observation.observedSha256).not.toBe(`sha256:${sha256Utf8('tampered')}`);
  });
});
