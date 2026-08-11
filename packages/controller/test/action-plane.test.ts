import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import {
  type AgencyRecord,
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
  AgencyDeskController,
  AttentionDeskController,
  CaptureToMemoryController,
  GatePersistenceUnavailableError,
  ProposalGate,
  createContinuityBriefExporter,
  findCapability,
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
const OTHER_WORKSPACE_ID = prefixedId('wsp', 2);
const OWNER_ID = prefixedId('usr', 1);
const SEAT_ID = prefixedId('svc', 9);
const CONTROLLER_ID = prefixedId('svc', 1);

const T0 = '2026-08-08T04:00:00.000Z';
const T1 = '2026-08-08T04:00:01.000Z';
const T2 = '2026-08-08T04:00:02.000Z';
const T3 = '2026-08-08T04:00:03.000Z';
const T_LATER = '2026-08-08T06:00:00.000Z';
const RENDERED_DIGEST = `sha256:${'c'.repeat(64)}`;

const exportedFile = (
  exportRoot: string,
  fileName: string,
  workspaceId: string = WORKSPACE_ID,
): string => join(exportRoot, workspaceId, fileName);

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
  record: AgencyRecord,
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
    confirmation: {
      ...confirmation(compiled.confirmationPresentationSha256),
      confirmedAt: at,
    },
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

const registerWorkspaceOperator = (harnessed: Harness): void => {
  harnessed.store.recordWorkspaceOperatorBinding({
    protocol: 'continuum.workspace-operator-binding.v1',
    bindingId: prefixedId('wob', requestCounter + 800),
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    operatorUserId: OWNER_ID,
    supersedesBindingId: null,
    boundAt: T0,
    reason: 'Test-only independent operator authority.',
  });
};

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
    confirmation: confirmation(compiled.confirmationPresentationSha256),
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
  options: { adapterTimeoutMs?: number } = {},
  actor: PrincipalBinding = principal('human'),
  at: string = T2,
): Promise<{
  outcome: string;
  result: unknown;
  verdict: string;
  detail: string | null;
}> => {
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
    confirmation: {
      ...confirmation(compiled.confirmationPresentationSha256),
      confirmedAt: at,
    },
    settledAt: T3,
    ...(options.adapterTimeoutMs === undefined
      ? {}
      : { adapterTimeoutMs: options.adapterTimeoutMs }),
  });
  return {
    outcome: execution.receipt.outcome,
    result: execution.result,
    verdict: decision.verdict,
    detail: execution.receipt.detail,
  };
};

describe('agency declarations through the gate', () => {
  it('declares an intent and refuses a second declaration of the same record', () => {
    const h = harness('declare');
    const record = intent();
    const first = declare(h, record);
    expect(first.outcome).toBe('confirmed_executed');
    expect(h.store.getAgencyRecord(WORKSPACE_ID, record.intentId)?.status).toBe(
      'active',
    );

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
    expect(h.store.getAgencyRecord(WORKSPACE_ID, first.intentId)?.record).toMatchObject({
      title: first.title,
    });
    expect(h.store.listAgencyEvents(WORKSPACE_ID)).toHaveLength(1);
  });

  it('supersedes a declaration through the gate, flipping both in one batch', () => {
    // Storage enforces the atomic flip; this covers the GATE path that
    // builds the two-event batch, which was previously untested.
    const h = harness('supersede-gate');
    const first = intent();
    expect(declare(h, first).outcome).toBe('confirmed_executed');

    const replacement: IntentRecord = {
      ...first,
      intentId: prefixedId('itn', 4242),
      title: 'Narrowed: export only the active project',
      supersedesIntentId: first.intentId,
    };
    expect(declare(h, replacement, T2).outcome).toBe('confirmed_executed');

    expect(h.store.getAgencyRecord(WORKSPACE_ID, first.intentId)?.status).toBe(
      'superseded',
    );
    expect(h.store.getAgencyRecord(WORKSPACE_ID, replacement.intentId)?.status).toBe(
      'active',
    );
    // One declaration + one supersession flip + the original = 3 events.
    expect(h.store.listAgencyEvents(WORKSPACE_ID)).toHaveLength(3);

    // Superseding an already-superseded record is refused, not silently
    // applied a second time.
    const third: IntentRecord = {
      ...first,
      intentId: prefixedId('itn', 4243),
      supersedesIntentId: first.intentId,
    };
    expect(declare(h, third, T3).outcome).toBe('failed');
  });

  it('refuses a supersession naming a record that was never declared', () => {
    const h = harness('supersede-orphan');
    const orphanTarget = prefixedId('itn', 4300);
    const record: IntentRecord = {
      ...intent(),
      intentId: prefixedId('itn', 4301),
      supersedesIntentId: orphanTarget,
    };
    expect(declare(h, record).outcome).toBe('failed');
    expect(h.store.listAgencyEvents(WORKSPACE_ID)).toHaveLength(0);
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
  it('cancels an authorized action before execution and releases its effect key', () => {
    const h = harness('cancel');
    const first = requestExport(h, 'cancelled-before-run.md');
    const actionId = first.actionId!;
    expect(h.store.getActionState(actionId)?.state).toBe('authorized');

    const compiled = h.gate.compileActionCancellation({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('human'),
      at: T2,
    });
    expect(compiled.confirmationPresentation).toMatchObject({
      operation: 'cancel',
      actionId,
      state: 'authorized',
    });
    const decision = h.gate.decide(compiled, T2);
    const cancelled = h.gate.execute(compiled, decision, {
      now: T2,
      confirmation: {
        ...confirmation(compiled.confirmationPresentationSha256),
        confirmedAt: T2,
      },
    });
    expect(
      cancelled.receipt.outcome,
      cancelled.receipt.detail ?? 'cancellation returned no detail',
    ).toBe('confirmed_executed');
    expect(h.store.getActionState(actionId)?.state).toBe('cancelled');
    expect(existsSync(exportedFile(h.exportRoot, 'cancelled-before-run.md'))).toBe(
      false,
    );
    expect(
      h.store
        .listActionEvents(WORKSPACE_ID)
        .filter((event) => event.actionId === actionId)
        .map((event) => event.kind),
    ).toEqual(['requested', 'authorized', 'cancelled']);

    expect(() =>
      h.gate.compileActionCancellation({
        requestId: nextRequestId(),
        workspaceId: WORKSPACE_ID,
        actionId,
        principal: principal('human'),
        at: T3,
      }),
    ).toThrow(/only an authorized action can be cancelled/u);
    expect(requestExport(h, 'cancelled-before-run.md').outcome).toBe(
      'confirmed_executed',
    );
  });

  it('exports a brief and only claims success after an independent read-back', async () => {
    const h = harness('happy');
    const requested = requestExport(h, 'brief.md');
    expect(requested.outcome).toBe('confirmed_executed');
    const actionId = requested.actionId!;
    expect(h.store.getActionState(actionId)?.state).toBe('authorized');

    const executed = await runExport(h, actionId);
    expect(executed.outcome).toBe('confirmed_executed');

    // The real effect exists on disk.
    const target = exportedFile(h.exportRoot, 'brief.md');
    const written = readFileSync(target, 'utf8');
    expect(written).toContain('# Continuity brief');
    expect(statSync(target).mode & 0o077).toBe(0);
    expect(statSync(join(h.exportRoot, WORKSPACE_ID)).mode & 0o077).toBe(0);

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

  it('keeps provenance complete when the configured export root is very deep', async () => {
    const base = freshDirectory('deep-provenance');
    const deepRoot = join(
      base,
      'a'.repeat(100),
      'b'.repeat(100),
      'c'.repeat(100),
    );
    const h = harness('deep-provenance-store', [
      createContinuityBriefExporter(deepRoot),
    ]);
    const requested = requestExport(h, 'continuity-brief-2026-08.md');
    const executed = await runExport(h, requested.actionId!);
    expect(executed.outcome).toBe('confirmed_executed');
    const produced = h.store
      .listImpactEdges(WORKSPACE_ID)
      .find((edge) => edge.edgeKind === 'produced');
    expect(produced?.to).toEqual({
      kind: 'external_object',
      id: `file:sha256:${sha256Utf8(
        join(
          deepRoot,
          WORKSPACE_ID,
          'continuity-brief-2026-08.md',
        ),
      )}`,
    });
    expect(produced?.to.id.length).toBeLessThanOrEqual(256);
    expect(existsSync(
      join(deepRoot, WORKSPACE_ID, 'continuity-brief-2026-08.md'),
    )).toBe(true);
  });

  it('namespaces identical export names by Workspace', async () => {
    const h = harness('workspace-paths');
    const adapter = createContinuityBriefExporter(h.exportRoot);
    const base = {
      store: h.store,
      params: { title: 'Workspace brief', fileName: 'same.md' },
      now: T1,
    } as const;

    expect(
      (await adapter.execute({ ...base, workspaceId: WORKSPACE_ID })).disposition,
    ).toBe('applied');
    expect(
      (await adapter.execute({ ...base, workspaceId: OTHER_WORKSPACE_ID }))
        .disposition,
    ).toBe('applied');

    expect(existsSync(exportedFile(h.exportRoot, 'same.md'))).toBe(true);
    expect(
      existsSync(exportedFile(h.exportRoot, 'same.md', OTHER_WORKSPACE_ID)),
    ).toBe(true);
  });

  it('removes its unique staging file when publish fails after staging', async () => {
    const h = harness('staging-cleanup');
    const adapter = createContinuityBriefExporter(h.exportRoot);
    const workspaceDirectory = join(h.exportRoot, WORKSPACE_ID);
    const target = join(workspaceDirectory, 'blocked.md');
    Object.defineProperty(h.store, 'listMemories', {
      configurable: true,
      value: () => {
        // prepareExportTarget already accepted a missing target. Creating a
        // directory during render deterministically makes rename fail after
        // the staging file has been written, without a timing race.
        mkdirSync(target, { recursive: false, mode: 0o700 });
        return [];
      },
    });

    const result = await adapter.execute({
      store: h.store,
      workspaceId: WORKSPACE_ID,
      params: { title: 'Blocked export', fileName: 'blocked.md' },
      now: T1,
    });
    expect(result.disposition).toBe('unknown');
    expect(readdirSync(workspaceDirectory)).toEqual(['blocked.md']);
  });

  it('refuses a symbolic-link export target before an attempt can be recorded', () => {
    const h = harness('target-symlink');
    const adapter = createContinuityBriefExporter(h.exportRoot);
    const workspaceDirectory = join(h.exportRoot, WORKSPACE_ID);
    mkdirSync(workspaceDirectory, { recursive: true, mode: 0o700 });
    const victim = join(h.exportRoot, 'outside-victim.md');
    writeFileSync(victim, 'must remain unchanged', 'utf8');
    symlinkSync(victim, exportedFile(h.exportRoot, 'linked.md'));
    const input = {
      store: h.store,
      workspaceId: WORKSPACE_ID,
      params: { title: 'Unsafe', fileName: 'linked.md' },
      now: T1,
    } as const;

    expect(() => adapter.effectKey(input)).toThrow(/regular file/u);
    expect(readFileSync(victim, 'utf8')).toBe('must remain unchanged');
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
    expect(readFileSync(exportedFile(root, 'brief.md'), 'utf8')).toContain('#');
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

describe('regressions from the adversarial review', () => {
  it('treats an unverifiable read-back as unknown, not as failure', async () => {
    // Recording "we could not check" as a definite failure would release
    // the effect key and let a retry run the effect a second time.
    const root = freshDirectory('verify-down');
    const base = createContinuityBriefExporter(root);
    const blindAdapter: ActionAdapter = {
      ...base,
      async verify() {
        throw new Error('verification channel unavailable');
      },
    };
    const h = harness('verify-down', [blindAdapter]);
    const requested = requestExport(h, 'brief.md');
    const executed = await runExport(h, requested.actionId!);

    expect(executed.outcome).toBe('confirmed_executed');
    const state = h.store.getActionState(requested.actionId!);
    expect(state?.state).toBe('completion_unknown');
    expect(state?.verified).toBe(false);
    // The effect key stays held, so no second effect can run behind it.
    expect(h.store.listUnsettledActions(WORKSPACE_ID)).toHaveLength(1);
    expect(requestExport(h, 'brief.md').outcome).toBe('failed');
  });

  it('reconciles an unknown completion from the real state of the world', async () => {
    // completion_unknown must be a queue item, not a permanent wedge.
    const root = freshDirectory('reconcile');
    const base = createContinuityBriefExporter(root);
    let verifyWorks = false;
    const flaky: ActionAdapter = {
      ...base,
      async execute(input) {
        await base.execute(input);
        return { disposition: 'unknown', detail: 'confirmation lost' };
      },
      async verify(input) {
        if (!verifyWorks) throw new Error('still unavailable');
        return base.verify(input);
      },
    };
    const h = harness('reconcile', [flaky]);
    const requested = requestExport(h, 'brief.md');
    const actionId = requested.actionId!;
    await runExport(h, actionId);
    expect(h.store.getActionState(actionId)?.state).toBe('completion_unknown');

    const reconcile = async (): Promise<string> => {
      const compiled = h.gate.compileActionReconciliation({
        requestId: nextRequestId(),
        workspaceId: WORKSPACE_ID,
        actionId,
        principal: principal('human'),
        at: T3,
      });
      const decision = h.gate.decide(compiled, T3);
      const execution = await h.gate.reconcileAction(compiled, decision, {
        now: T3,
        confirmation: {
          ...confirmation(compiled.confirmationPresentationSha256),
          confirmedAt: T3,
        },
      });
      return execution.receipt.outcome;
    };

    // While the verify path is still down, reconciliation refuses to guess.
    expect(await reconcile()).toBe('failed');
    expect(h.store.getActionState(actionId)?.state).toBe('completion_unknown');

    // Once it works, the real state of the world decides.
    verifyWorks = true;
    expect(await reconcile()).toBe('confirmed_executed');
    const settled = h.store.getActionState(actionId);
    expect(settled?.state).toBe('settled_succeeded');
    expect(settled?.verified).toBe(true);
    const observations = h.store.listOutcomeObservations(actionId);
    expect(observations.at(-1)?.method).toBe('reconciliation_read');
  });

  it('enforces the declared daily budget on the real-effect capability', async () => {
    // The budget was previously keyed to an event that never reaches the
    // commit path, so it was silently never enforced.
    const h = harness('budget');
    const cap = findCapability('export.continuity.brief')!;
    expect(cap.obligations.rateLimitPerDay).not.toBe(null);
    const limit = cap.obligations.rateLimitPerDay!;
    let executed = 0;
    let refused = 0;
    for (let index = 0; index < limit + 2; index += 1) {
      const requested = requestExport(h, `brief${String(index)}.md`);
      if (requested.outcome !== 'confirmed_executed') break;
      const result = await runExport(h, requested.actionId!);
      if (
        result.outcome === 'confirmed_executed' &&
        h.store.getActionState(requested.actionId!)?.verified === true
      ) {
        executed += 1;
      } else {
        refused += 1;
      }
    }
    expect(executed).toBe(limit);
    expect(refused).toBeGreaterThan(0);
  });

  it('compensates a verified effect and proves the reversal landed', async () => {
    const h = harness('compensate');
    const requested = requestExport(h, 'brief.md');
    const actionId = requested.actionId!;
    await runExport(h, actionId);
    expect(h.store.getActionState(actionId)?.state).toBe('settled_succeeded');
    const before = readFileSync(exportedFile(h.exportRoot, 'brief.md'), 'utf8');
    expect(before).toContain('# Continuity brief');

    const compiled = h.gate.compileActionCompensation({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('human'),
      at: T3,
    });
    const decision = h.gate.decide(compiled, T3);
    const execution = await h.gate.compensateAction(compiled, decision, {
      now: T3,
      confirmation: {
        ...confirmation(compiled.confirmationPresentationSha256),
        confirmedAt: T3,
      },
    });
    expect(execution.receipt.outcome).toBe('confirmed_executed');
    expect((execution.result as { compensated: boolean }).compensated).toBe(
      true,
    );
    expect(h.store.getActionState(actionId)?.state).toBe('compensated');
    // The reversal is real on disk, and it was read back independently.
    const after = readFileSync(exportedFile(h.exportRoot, 'brief.md'), 'utf8');
    expect(after).toContain('Withdrawn');
    const observations = h.store.listOutcomeObservations(actionId);
    expect(observations.at(-1)?.matchesExpected).toBe(true);
  });

  it('does not claim a reversal when the target still reads as the original', async () => {
    // A compensation that quietly does nothing must not be recorded as a
    // reversal — that is the most dangerous lie a repair path can tell.
    const root = freshDirectory('compensate-noop');
    const base = createContinuityBriefExporter(root);
    const noop: ActionAdapter = {
      ...base,
      async compensate() {
        return { disposition: 'applied', detail: 'claimed to withdraw' };
      },
    };
    const h = harness('compensate-noop', [noop]);
    const requested = requestExport(h, 'brief.md');
    const actionId = requested.actionId!;
    await runExport(h, actionId);

    const compiled = h.gate.compileActionCompensation({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('human'),
      at: T3,
    });
    const decision = h.gate.decide(compiled, T3);
    const execution = await h.gate.compensateAction(compiled, decision, {
      now: T3,
      confirmation: {
        ...confirmation(compiled.confirmationPresentationSha256),
        confirmedAt: T3,
      },
    });
    expect((execution.result as { compensated: boolean }).compensated).toBe(
      false,
    );
    // Back to settled_succeeded: the original effect is still out there.
    expect(h.store.getActionState(actionId)?.state).toBe('settled_succeeded');
    expect(h.store.getActionState(actionId)?.verified).toBe(true);
  });

  it('does not claim a reversal after the authority it exported has moved', async () => {
    /**
     * The realistic case, and the one the no-op test above is blind to.
     *
     * Compensation is triggered BY a correction, so by the time it runs the
     * recomputed expected outcome has already moved. Proving reversal
     * against that recomputed value therefore reported success
     * unconditionally: a compensate that touched nothing settled
     * 'succeeded' with the detail "reversal verified" while the file on
     * disk was byte-identical. The referent has to be what the forward
     * effect actually wrote.
     */
    const root = freshDirectory('compensate-moved');
    const base = createContinuityBriefExporter(root);
    const noop: ActionAdapter = {
      ...base,
      async compensate() {
        return { disposition: 'applied', detail: 'claimed to withdraw' };
      },
    };
    const h = harness('compensate-moved', [noop]);
    const requested = requestExport(h, 'brief.md');
    const actionId = requested.actionId!;
    await runExport(h, actionId);
    // The adapter writes to `root`, which the harness does not own.
    const exportedBefore = readFileSync(exportedFile(root, 'brief.md'), 'utf8');

    // Move the authority the brief renders from. expectedOutcome now
    // differs from what is on disk — exactly the state compensation runs in.
    declare(h, intent());
    const movedExpectation = noop.expectedOutcome({
      store: h.store,
      workspaceId: WORKSPACE_ID,
      params: { title: 'Continuity brief', fileName: 'brief.md' },
      now: T3,
    });
    expect(movedExpectation.sha256).not.toBe(`sha256:${sha256Utf8(exportedBefore)}`);

    const compiled = h.gate.compileActionCompensation({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('human'),
      at: T3,
    });
    const execution = await h.gate.compensateAction(
      compiled,
      h.gate.decide(compiled, T3),
      {
        now: T3,
        confirmation: {
          ...confirmation(compiled.confirmationPresentationSha256),
          confirmedAt: T3,
        },
      },
    );
    // The file never changed, so no reversal happened — regardless of how
    // far the recomputed expectation has drifted.
    expect(readFileSync(exportedFile(root, 'brief.md'), 'utf8')).toBe(
      exportedBefore,
    );
    expect((execution.result as { compensated: boolean }).compensated).toBe(
      false,
    );
    expect(h.store.getActionState(actionId)?.state).toBe('settled_succeeded');
  });

  it('reconciles a compensation interrupted before it settled', async () => {
    /**
     * One transient SQLITE_BUSY at the compensation settlement — no crash —
     * used to wedge the action in compensation_started forever: compensate
     * wanted a verified success, reconcile wanted an unresolved action,
     * re-execute refused the state, and a fresh request hit the effect key
     * the wedged action still held. Nothing could leave the state, and the
     * key was never released.
     */
    const root = freshDirectory('compensate-wedge');
    const h = harness('compensate-wedge', [
      createContinuityBriefExporter(root),
    ]);
    const requested = requestExport(h, 'brief.md');
    const actionId = requested.actionId!;
    await runExport(h, actionId);

    // The reversal reaches the real world; the commit that would record it
    // loses one race. The pre-effect marker is already durable.
    const realCommit = h.store.commitActionTransition.bind(h.store);
    let failNextCommit = true;
    h.store.commitActionTransition = ((bundle: never) => {
      if (failNextCommit) {
        failNextCommit = false;
        throw new Error('database is locked');
      }
      return realCommit(bundle);
    }) as typeof h.store.commitActionTransition;

    const compiled = h.gate.compileActionCompensation({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('human'),
      at: T3,
    });
    await h.gate
      .compensateAction(compiled, h.gate.decide(compiled, T3), {
        now: T3,
        confirmation: {
          ...confirmation(compiled.confirmationPresentationSha256),
          confirmedAt: T3,
        },
      })
      .catch(() => null);
    // The reversal reached the real world; the record of it did not.
    expect(h.store.getActionState(actionId)?.state).toBe('compensation_started');
    expect(h.store.listUnsettledActions(WORKSPACE_ID)).toHaveLength(1);

    const reconcileCompiled = h.gate.compileActionReconciliation({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('human'),
      at: T3,
    });
    const reconciled = await h.gate.reconcileAction(
      reconcileCompiled,
      h.gate.decide(reconcileCompiled, T3),
      {
        now: T3,
        confirmation: {
          ...confirmation(reconcileCompiled.confirmationPresentationSha256),
          confirmedAt: T3,
        },
      },
    );
    expect(reconciled.receipt.outcome).toBe('confirmed_executed');
    // The wedge is gone and the effect key is released.
    expect(h.store.listUnsettledActions(WORKSPACE_ID)).toHaveLength(0);
    // The reversal that had already reached the real world is now recorded.
    expect(h.store.getActionState(actionId)?.state).toBe('compensated');
  });

  it('never returns an unpersisted receipt when settlement and receipt writes both fail', async () => {
    const root = freshDirectory('double-persistence-failure');
    const h = harness('double-persistence-failure', [
      createContinuityBriefExporter(root),
    ]);
    const requested = requestExport(h, 'double-failure.md');
    const actionId = requested.actionId!;

    h.store.commitActionTransition = (() => {
      throw new Error('database is locked while committing settlement');
    }) as typeof h.store.commitActionTransition;
    h.store.appendGateReceipt = (() => {
      throw new Error('database is locked while appending fallback receipt');
    }) as typeof h.store.appendGateReceipt;

    const compiled = h.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('human'),
      at: T2,
    });
    const decision = h.gate.decide(compiled, T2);

    await expect(
      h.gate.executeAction(compiled, decision, {
        now: T2,
        confirmation: {
          ...confirmation(compiled.confirmationPresentationSha256),
          confirmedAt: T2,
        },
        settledAt: T3,
      }),
    ).rejects.toMatchObject({
      name: 'GatePersistenceUnavailableError',
      code: 'GATE_PERSISTENCE_UNAVAILABLE',
      actionId,
      effectStatus: 'unknown',
      recovery: 'reconcile_action',
    } satisfies Partial<GatePersistenceUnavailableError>);

    expect(readFileSync(exportedFile(root, 'double-failure.md'), 'utf8')).toContain(
      'Continuity brief',
    );
    expect(h.store.getActionState(actionId)?.state).toBe('started');
    expect(
      h.store
        .listGateReceipts(WORKSPACE_ID)
        .filter(
          (entry) =>
            entry.proposal.proposalId === compiled.proposal.proposalId,
        ),
    ).toHaveLength(0);
  });

  it('refuses to compensate anything that is not a verified success', () => {
    const h = harness('compensate-guard');
    const requested = requestExport(h, 'brief.md');
    expect(() =>
      h.gate.compileActionCompensation({
        requestId: nextRequestId(),
        workspaceId: WORKSPACE_ID,
        actionId: requested.actionId!,
        principal: principal('human'),
        at: T3,
      }),
    ).toThrow(/only a verified success can be compensated/u);
  });

  it('refuses to run a real effect through reconcileAction for a foreign capability', async () => {
    const h = harness('reconcile-guard');
    const record = intent();
    declare(h, record);
    const compiled = h.gate.compileAgencyDeclaration({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      record: { ...record, intentId: prefixedId('itn', 9911) },
      kind: 'declared',
      changeSummary: null,
      principal: principal('human'),
      at: T2,
    });
    const decision = h.gate.decide(compiled, T2);
    const execution = await h.gate.reconcileAction(compiled, decision, {
      now: T2,
      confirmation: {
        ...confirmation(compiled.confirmationPresentationSha256),
        confirmedAt: T2,
      },
    });
    expect(execution.receipt.outcome).toBe('failed');
  });
});

describe('regressions from the multi-lens discovery audit', () => {
  it('refuses a repair proposal whose corrected object does not exist', () => {
    const h = harness('repair-missing-ref');
    const desk = new AgencyDeskController({ store: h.store, gate: h.gate });
    expect(() =>
      desk.buildRepairProposal({
        workspaceId: WORKSPACE_ID,
        correctedRef: { kind: 'intent', id: prefixedId('itn', 9999) },
        correctionSummary: 'The stated scope was wrong.',
        createdBy: OWNER_ID,
        at: T1,
      }),
    ).toThrow(/does not exist in workspace/u);

    const bypassAttempt: AgencyRecord = {
      protocol: 'continuum.repair-proposal.v1',
      repairProposalId: prefixedId('rpr', 9998),
      workspaceId: WORKSPACE_ID,
      correctedRef: { kind: 'intent', id: prefixedId('itn', 9999) },
      correctionSummary: 'The stated scope was wrong.',
      affected: [],
      recommendation: 'Reassess the missing intent.',
      status: 'open',
      createdBy: OWNER_ID,
      createdAt: T1,
    };
    expect(() =>
      h.gate.compileAgencyDeclaration({
        requestId: nextRequestId(),
        workspaceId: WORKSPACE_ID,
        record: bypassAttempt,
        kind: 'declared',
        changeSummary: null,
        principal: principal('human'),
        at: T1,
      }),
    ).toThrow(/does not exist in workspace/u);
  });

  it('releases the effect key once an action concludes successfully', async () => {
    // Previously settled_succeeded still counted as "open", so the one real
    // action was single-use per target FOREVER. Every earlier test routed
    // around it by picking a new filename each time.
    const h = harness('effect-key-release');
    const first = requestExport(h, 'brief.md');
    await runExport(h, first.actionId!);
    expect(h.store.getActionState(first.actionId!)?.state).toBe(
      'settled_succeeded',
    );

    const second = requestExport(h, 'brief.md');
    expect(second.outcome).toBe('confirmed_executed');
    const rerun = await runExport(h, second.actionId!);
    expect(rerun.outcome).toBe('confirmed_executed');
  });

  it('keeps holding the key while completion is unknown', async () => {
    // The opposite direction: an unresolved outcome must NOT release it,
    // or a retry becomes a second real effect.
    const root = freshDirectory('key-held');
    const base = createContinuityBriefExporter(root);
    const h = harness('key-held', [
      {
        ...base,
        async execute(input) {
          await base.execute(input);
          return { disposition: 'unknown', detail: 'confirmation lost' };
        },
      },
    ]);
    const first = requestExport(h, 'brief.md');
    await runExport(h, first.actionId!);
    expect(h.store.getActionState(first.actionId!)?.state).toBe(
      'completion_unknown',
    );
    expect(requestExport(h, 'brief.md').outcome).toBe('failed');
  });

  it('settles a hanging adapter as unknown instead of waiting forever', async () => {
    // A never-returning adapter used to hold the gate, and with it the
    // effect key, indefinitely and with no record of why.
    const root = freshDirectory('hang');
    const base = createContinuityBriefExporter(root);
    let abortObserved = false;
    const hanging: ActionAdapter = {
      ...base,
      async execute(input) {
        await new Promise<void>((resolveAborted) => {
          input.signal?.addEventListener(
            'abort',
            () => {
              abortObserved = true;
              resolveAborted();
            },
            { once: true },
          );
        });
        return { disposition: 'unknown', detail: 'adapter observed cancellation' };
      },
    };
    const h = harness('hang', [hanging]);
    const requested = requestExport(h, 'brief.md');
    const executed = await runExport(h, requested.actionId!, {
      adapterTimeoutMs: 50,
    });
    expect(executed.outcome).toBe('confirmed_executed');
    const state = h.store.getActionState(requested.actionId!);
    expect(state?.state).toBe('completion_unknown');
    expect(abortObserved).toBe(true);
    // The reason lives on the settlement, where the world's state is
    // described; the receipt describes what the gate did.
    const settlement = h.store
      .listActionEvents(WORKSPACE_ID)
      .filter((event) => event.actionId === requested.actionId)
      .find((event) => event.kind === 'settled');
    expect(settlement?.settlement?.detail ?? '').toMatch(
      /did not return within/u,
    );
    // The key stays held, because the effect may well have happened.
    expect(requestExport(h, 'brief.md').outcome).toBe('failed');
  }, 15_000);

  it('refuses an over-budget attempt BEFORE the effect runs', async () => {
    // The budget used to be consumed at settlement, so the 25th export
    // wrote the file and THEN rolled back the transaction that would have
    // recorded it — a real filesystem change with no settlement and no
    // observation, which the journal exists to make impossible.
    const h = harness('budget-pre-effect');
    const limit = findCapability('export.continuity.brief')!.obligations
      .rateLimitPerDay!;
    for (let index = 0; index < limit; index += 1) {
      const requested = requestExport(h, `b${String(index)}.md`);
      await runExport(h, requested.actionId!);
    }
    const overBudget = requestExport(h, 'over.md');
    const result = await runExport(h, overBudget.actionId!);
    expect(result.outcome).toBe('failed');
    expect(String(result.detail ?? '')).toMatch(/before any effect ran/u);
    // No file was written and the action never left authorized.
    expect(existsSync(exportedFile(h.exportRoot, 'over.md'))).toBe(false);
    expect(h.store.getActionState(overBudget.actionId!)?.state).toBe(
      'authorized',
    );
  });

  it('refuses a non-human confirmation that names an unregistered user', async () => {
    // A seat could previously supply any syntactically valid usr_ id and
    // the receipt would permanently record a human confirmation that never
    // happened.
    const h = harness('confirm-binding');
    declare(h, grant(), T1);
    const requested = requestExport(h, 'seat.md');
    const compiled = h.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId: requested.actionId!,
      principal: principal('mind'),
      at: T2,
    });
    const decision = h.gate.decide(compiled, T2);
    expect(decision.verdict).toBe('CONFIRM_REQUIRED');
    await expect(
      h.gate.executeAction(compiled, decision, {
        now: T3,
        confirmation: {
          confirmedBy: prefixedId('usr', 777),
          confirmedAt: T2,
          renderedContextSha256: RENDERED_DIGEST,
        },
      }),
    ).rejects.toThrow(/no registered operator|must name the workspace operator/u);
  });

  it('lets a scoped delegation grant actually authorize an action', () => {
    // Every action was evaluated at '/', so any grant narrower than root
    // could never authorize one — inverting the property scoped grants
    // exist to provide.
    const h = harness('scoped-grant');
    declare(h, grant({ scopePath: '/projects/demo' }), T1);
    const compiled = h.gate.compileActionRequest({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      capabilityId: 'export.continuity.brief',
      params: { title: 'Scoped', fileName: 'scoped.md' },
      goalId: null,
      taskId: null,
      scopePath: '/projects/demo',
      principal: principal('human'),
      at: T1,
    });
    const decision = h.gate.decide(compiled, T1);
    const execution = h.gate.execute(compiled, decision, {
      now: T2,
      confirmation: confirmation(compiled.confirmationPresentationSha256),
    });
    const actionId = (execution.result as { actionId: string }).actionId;

    const seatCompiled = h.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('mind'),
      at: T2,
    });
    const seatDecision = h.gate.decide(seatCompiled, T2);
    // The grant is scoped to exactly this action's scope, so it admits it.
    expect(seatDecision.verdict).toBe('CONFIRM_REQUIRED');
    expect(seatDecision.policyContext?.delegationGrantId).not.toBe(null);
  });

  it('refuses to repeal a scoped constraint from outside its scope', () => {
    // The rule never got to cap the act that killed it: constraints resolve
    // at the NEW record's scope, so a declaration elsewhere saw the rule as
    // scope-disjoint and superseded it unopposed.
    const h = harness('scope-repeal');
    const governed: ConstraintRecord = {
      ...forbidExports(),
      constraintId: prefixedId('cns', 5100),
      statement: 'Nobody rewrites the finance rules.',
      scope: {
        principalKinds: [],
        capabilityIds: ['export.continuity.brief'],
        capabilityPrefixes: [],
        scopePath: '/finance',
      },
    };
    expect(declare(h, governed).outcome).toBe('confirmed_executed');

    const outsider: ConstraintRecord = {
      ...governed,
      constraintId: prefixedId('cns', 5101),
      statement: 'Exports are fine now.',
      machineCheck: { kind: 'declarative_only' },
      scope: { ...governed.scope, scopePath: '/unrelated' },
      supersedesConstraintId: governed.constraintId,
    };
    expect(declare(h, outsider, T2).outcome).toBe('failed');
    expect(h.store.getAgencyRecord(WORKSPACE_ID, governed.constraintId)?.status).toBe(
      'active',
    );

    // A replacement inside the governed scope is accepted.
    const insider: ConstraintRecord = {
      ...outsider,
      constraintId: prefixedId('cns', 5102),
      scope: { ...governed.scope, scopePath: '/finance/reports' },
    };
    expect(declare(h, insider, T2).outcome).toBe('confirmed_executed');
    expect(h.store.getAgencyRecord(WORKSPACE_ID, governed.constraintId)?.status).toBe(
      'superseded',
    );
  });

  it('enforces the declared daily cap on an agency capability', () => {
    // agency.* declared rateLimitPerDay and nothing consumed it.
    const h = harness('agency-cap');
    const cap = findCapability('agency.repair.propose')!.obligations
      .rateLimitPerDay;
    expect(cap).not.toBe(null);
    const correctedIntent = intent();
    expect(declare(h, correctedIntent, T1).outcome).toBe('confirmed_executed');
    let accepted = 0;
    for (let index = 0; index < (cap ?? 0) + 2; index += 1) {
      const proposal = {
        protocol: 'continuum.repair-proposal.v1' as const,
        repairProposalId: prefixedId('rpr', 6000 + index),
        workspaceId: WORKSPACE_ID,
        correctedRef: {
          kind: 'intent' as const,
          id: correctedIntent.intentId,
        },
        correctionSummary: `correction ${String(index)}`,
        affected: [],
        recommendation: 'nothing downstream',
        status: 'open' as const,
        createdBy: OWNER_ID,
        createdAt: T0,
      };
      if (declare(h, proposal as never, T1).outcome !== 'failed') accepted += 1;
    }
    expect(accepted).toBe(cap);
  });

  it('refuses a constraint whose relation names a constraint that does not exist', () => {
    // Schema validation cannot see other records, so a dangling relation
    // used to be stored and then silently ignored at resolution time.
    const h = harness('graph-audit');
    const dangling: ConstraintRecord = {
      ...forbidExports(),
      relations: [
        { kind: 'refines', constraintId: prefixedId('cns', 4444) },
      ],
    };
    expect(declare(h, dangling).outcome).toBe('failed');
    expect(h.store.listAgencyRecords(WORKSPACE_ID)).toHaveLength(0);
  });

});

describe('the notifyOwner obligation is enforced, not decorative', () => {
  const sweep = (h: Harness, at: string) =>
    new AttentionDeskController({ store: h.store, gate: h.gate }).sweep(
      WORKSPACE_ID,
      at,
    );

  it('surfaces an executed effect the owner was promised notice of', async () => {
    const h = harness('notify');
    const requested = requestExport(h, 'brief.md');
    await runExport(h, requested.actionId!);
    // The capability declares notifyOwner; until this rule existed, nothing
    // read that obligation and it was pure metadata.
    expect(findCapability('export.continuity.brief')?.obligations.notifyOwner).toBe(
      true,
    );
    const result = sweep(h, T3);
    const kinds = result.emitted.map((card) => card.kind);
    expect(kinds).toContain('effect_notice');
  });

  it('never notifies about its own notifications', async () => {
    // attention.emit ALSO declares notifyOwner, so a naive rule would
    // notice its own card, emit another, and amplify without bound.
    const h = harness('notify-loop');
    const requested = requestExport(h, 'brief.md');
    await runExport(h, requested.actionId!);

    const first = sweep(h, T3);
    expect(first.emitted.length).toBeGreaterThan(0);
    const second = sweep(h, T3);
    // Everything already open dedupes; nothing new is derived from the act
    // of having notified.
    expect(second.emitted).toHaveLength(0);
    const notices = h.store
      .listAttentionItems(WORKSPACE_ID)
      .filter((item) => item.card.kind === 'effect_notice');
    expect(notices).toHaveLength(1);
  });

  it('surfaces an unresolved action so it cannot be missed', async () => {
    const root = freshDirectory('notify-unsettled');
    const base = createContinuityBriefExporter(root);
    const h = harness('notify-unsettled', [
      {
        ...base,
        async execute(input) {
          await base.execute(input);
          return { disposition: 'unknown', detail: 'confirmation lost' };
        },
      },
    ]);
    const requested = requestExport(h, 'brief.md');
    await runExport(h, requested.actionId!);
    expect(h.store.getActionState(requested.actionId!)?.state).toBe(
      'completion_unknown',
    );
    const result = sweep(h, T3);
    expect(result.emitted.map((card) => card.kind)).toContain(
      'action_unsettled',
    );
  });
});

describe('constraints and delegation govern the plane', () => {
  it('keeps desk reachability aligned with delegation for every principal kind', async () => {
    const h = harness('reachable-policy');
    const desk = new AgencyDeskController({ store: h.store, gate: h.gate });

    expect(
      desk.reachableCapabilities(WORKSPACE_ID, principal('human'), T1),
    ).toContain('export.continuity.brief');
    for (const kind of ['mind', 'service', 'worker'] as const) {
      const reachable = desk.reachableCapabilities(
        WORKSPACE_ID,
        principal(kind),
        T1,
      );
      expect(reachable).not.toContain('export.continuity.brief');
    }
    expect(
      desk.reachableCapabilities(WORKSPACE_ID, principal('mind'), T1),
    ).toContain('simulation.continue');

    registerWorkspaceOperator(h);
    declare(h, grant({ maxUses: 1 }), T1);
    expect(
      desk.reachableCapabilities(
        WORKSPACE_ID,
        principal('mind'),
        T2,
        '/projects/demo',
      ),
    ).toContain('export.continuity.brief');

    const requested = requestExport(h, 'delegated-once.md');
    const executed = await runExport(
      h,
      requested.actionId!,
      {},
      principal('mind'),
      T2,
    );
    expect(executed.verdict).toBe('CONFIRM_REQUIRED');
    expect(executed.outcome).toBe('confirmed_executed');
    expect(
      desk.reachableCapabilities(WORKSPACE_ID, principal('mind'), T2),
    ).not.toContain('export.continuity.brief');

    const expired = harness('reachable-expired');
    const expiredDesk = new AgencyDeskController({
      store: expired.store,
      gate: expired.gate,
    });
    declare(expired, grant({ expiresAt: T3 }), T1);
    expect(
      expiredDesk.reachableCapabilities(
        WORKSPACE_ID,
        principal('mind'),
        T_LATER,
      ),
    ).not.toContain('export.continuity.brief');
  });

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
      confirmation: {
        ...confirmation(compiled.confirmationPresentationSha256),
        confirmedAt: T2,
      },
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
      confirmation: {
        ...confirmation(compiled.confirmationPresentationSha256),
        confirmedAt: T2,
      },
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
    // Request with a plan binding so the action emits impact edges: the
    // reopen must verify a database that actually contains them.
    const compiled = first.gate.compileActionRequest({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      capabilityId: 'export.continuity.brief',
      params: { title: 'Continuity brief', fileName: 'brief.md' },
      goalId: prefixedId('gol', 77),
      taskId: prefixedId('tsk', 77),
      principal: principal('human'),
      at: T1,
    });
    const decision = first.gate.decide(compiled, T1);
    const requestExecution = first.gate.execute(compiled, decision, {
      now: T2,
      confirmation: confirmation(compiled.confirmationPresentationSha256),
    });
    const requested = {
      actionId: (requestExecution.result as { actionId: string }).actionId,
    };
    expect(first.store.listImpactEdges(WORKSPACE_ID).length).toBeGreaterThan(0);
    await runExport(first, requested.actionId);
    first.store.close();

    const reopened = open();
    expect(reopened.store.status().mode).toBe('READ_WRITE');
    expect(reopened.store.status().authorityIntegrity).toBe('verified');
    expect(reopened.store.getActionState(requested.actionId)?.verified).toBe(
      true,
    );
    // The impact edges survived the reopen and passed open-time verification.
    expect(reopened.store.listImpactEdges(WORKSPACE_ID).length).toBeGreaterThan(
      0,
    );

    // Rebuilding the projections from the journals reproduces them exactly.
    const before = reopened.store.getActionState(requested.actionId);
    reopened.store.rebuildProjections();
    expect(reopened.store.getActionState(requested.actionId)).toEqual(before);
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

    const openHarness = (
      options: { adapters?: readonly ActionAdapter[] } = {},
    ): Harness => {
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
          adapters: new ActionAdapterRegistry(
            options.adapters ?? [createContinuityBriefExporter(exportRoot)],
          ),
        }),
      };
    };

    const first = openHarness();
    const requested = requestExport(first, 'brief.md');
    const actionId = requested.actionId!;

    /**
     * Drive the REAL execute path and lose the process inside the effect.
     *
     * The previous version of this test called `beginActionAttempt(event)`
     * with no reservation and a fabricated proposalId — a shape the gate
     * never uses. It therefore never wrote the pre-effect
     * `rate_limit_consumptions` row that production writes, and stayed
     * green while an interrupted real export sealed the database
     * READ_ONLY_INTEGRITY_FAILURE forever, with the append-only triggers
     * making the row impossible to remove and `action.reconcile` locked
     * out. Deleting the entire reservation block left it green too.
     *
     * Hanging the adapter reproduces the real sequence: the gate reserves
     * the budget and writes the marker synchronously, then awaits an effect
     * that never returns.
     */
    let releaseAdapter: (() => void) | null = null;
    const hanging = new Promise<void>((resolve) => {
      releaseAdapter = resolve;
    });
    const stalled = openHarness({
      adapters: [
        {
          ...createContinuityBriefExporter(exportRoot),
          async execute() {
            await hanging;
            throw new Error('the process died before this returned');
          },
        },
      ],
    });
    const compiled = stalled.gate.compileActionExecution({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('human'),
      at: T2,
    });
    const decision = stalled.gate.decide(compiled, T2);
    const inFlight = stalled.gate
      .executeAction(compiled, decision, {
        now: T2,
        confirmation: {
          ...confirmation(compiled.confirmationPresentationSha256),
          confirmedAt: T2,
        },
        settledAt: T3,
      })
      .catch(() => null);
    // Let the synchronous reservation + marker land, then lose the process.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const consumptions = stalled.store.countRecentCapabilityConsumptions(
      WORKSPACE_ID,
      'export.continuity.brief',
    );
    expect(consumptions).toBe(1);
    expect(stalled.store.getActionState(actionId)?.state).toBe('started');
    stalled.store.close();
    releaseAdapter!();
    await inFlight;
    first.store.close();

    const reopened = openHarness();
    // The interruption must be recoverable, not terminal.
    expect(reopened.store.status().mode).toBe('READ_WRITE');
    expect(reopened.store.status().authorityIntegrity).toBe('verified');
    expect(reopened.store.status().issues).toEqual([]);
    expect(reopened.store.getActionState(actionId)?.state).toBe('started');
    expect(reopened.store.listUnsettledActions(WORKSPACE_ID)).toHaveLength(1);

    // And the capability built to resolve it can actually run.
    const reconcileCompiled = reopened.gate.compileActionReconciliation({
      requestId: nextRequestId(),
      workspaceId: WORKSPACE_ID,
      actionId,
      principal: principal('human'),
      at: T3,
    });
    const reconciled = await reopened.gate.reconcileAction(
      reconcileCompiled,
      reopened.gate.decide(reconcileCompiled, T3),
      {
        now: T3,
        confirmation: {
          ...confirmation(reconcileCompiled.confirmationPresentationSha256),
          confirmedAt: T3,
        },
      },
    );
    expect(reconciled.receipt.outcome).toBe('confirmed_executed');
    expect(reopened.store.listUnsettledActions(WORKSPACE_ID)).toHaveLength(0);
  });

  it('still refuses a rate-limit consumption with no decision behind it', async () => {
    // The exemption above must not become a hole: a consumption with no
    // pre-effect marker is still unaccounted-for spending.
    const directory = freshDirectory('fabricated-consumption');
    const databasePath = join(directory, 'continuum.sqlite');
    const seed = ContinuumSQLiteStore.open({ databasePath });
    seed.close();

    const raw = new DatabaseSync(databasePath);
    raw.exec(
      `INSERT INTO rate_limit_consumptions
         (consumption_sequence, proposal_id, workspace_id, capability_id,
          consumed_at, consumption_digest)
       VALUES (1, 'prp_00000000-0000-4000-8000-00000000ffff', '${WORKSPACE_ID}',
               'export.continuity.brief', '2026-08-08T00:00:00.000Z',
               'sha256:${'0'.repeat(64)}')`,
    );
    raw.close();

    const store = ContinuumSQLiteStore.open({ databasePath });
    stores.push(store);
    expect(store.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(store.status().issues.join(' ')).toMatch(/rate-limit consumption/u);
  });

  it('a tampered exported file does not retroactively change the receipt', async () => {
    const h = harness('tamper');
    const requested = requestExport(h, 'brief.md');
    await runExport(h, requested.actionId!);
    const observation = h.store.listOutcomeObservations(requested.actionId!)[0]!;

    writeFileSync(exportedFile(h.exportRoot, 'brief.md'), 'tampered', 'utf8');
    // The observation records what was true at settlement; it is evidence,
    // not a live view. Detecting later drift is a fresh verification.
    expect(
      h.store.listOutcomeObservations(requested.actionId!)[0]?.observedSha256,
    ).toBe(observation.observedSha256);
    expect(observation.observedSha256).not.toBe(`sha256:${sha256Utf8('tampered')}`);
  });
});
