import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createContinuumApiServer, type ContinuumApiServer } from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const OPERATOR_ID = prefixedId('usr', 2);

let api: ContinuumApiServer;
let base = '';
let workDirectory = '';
let exportRoot = '';

beforeAll(async () => {
  workDirectory = mkdtempSync(join(TASK_TEMP_ROOT, 'agency-api-'));
  exportRoot = join(workDirectory, 'exports');
  api = createContinuumApiServer({
    databasePath: ':memory:',
    allowInMemory: true,
    operatorUserId: OPERATOR_ID,
    defaultWorkspaceId: WORKSPACE_ID,
    mindId: '11111111-1111-4111-8111-111111111111',
    webIndexPath: null,
    exportRoot,
  });
  const port = await api.start(0);
  base = `http://127.0.0.1:${String(port)}`;
});

afterAll(async () => {
  await api.stop();
  rmSync(workDirectory, { recursive: true, force: true });
});

const get = async (path: string): Promise<any> => {
  const response = await fetch(`${base}${path}`);
  const payload = (await response.json()) as any;
  if (!response.ok) {
    throw new Error(
      `GET ${path} -> ${String(response.status)}: ${JSON.stringify(payload)}`,
    );
  }
  return payload;
};

const post = async (path: string, body: unknown): Promise<any> => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as any;
  if (!response.ok) {
    throw new Error(
      `POST ${path} -> ${String(response.status)}: ${JSON.stringify(payload)}`,
    );
  }
  return payload;
};

const ws = (rest: string): string =>
  `/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}${rest}`;

const T0 = '2026-08-08T05:00:00.000Z';

let seq = 0;
const freshId = (prefix: string): string => {
  seq += 1;
  return `${prefix}_00000000-0000-4000-8000-${seq.toString(16).padStart(12, '0')}`;
};

describe('the agency loop over HTTP, zero spend', () => {
  it('walks understand → constrain → plan → act → verify → correct', async () => {
    // 1. UNDERSTAND: declare what the owner is actually trying to do.
    const intentId = freshId('itn');
    const declared = await post(ws('/agency/declare'), {
      kind: 'declared',
      changeSummary: null,
      record: {
        protocol: 'continuum.intent-record.v1',
        intentId,
        workspaceId: WORKSPACE_ID,
        title: 'Keep an exportable continuity brief',
        goal: 'The owner can produce a verified brief of standing state on demand.',
        scope: { scopePath: '/', objects: ['continuity brief'] },
        allowed: ['local export', 'read-back verification'],
        forbidden: ['claiming success without a read-back'],
        reason: 'A brief nobody can produce is not continuity.',
        evidenceMemoryIds: [],
        sourceEventId: null,
        status: 'active',
        supersedesIntentId: null,
        declaredBy: OPERATOR_ID,
        createdAt: T0,
      },
    });
    expect(declared.outcome).toBe('confirmed_executed');

    // 2. CONSTRAIN: a scoped rule that governs how the work may proceed.
    const constraintId = freshId('cns');
    await post(ws('/agency/declare'), {
      kind: 'declared',
      changeSummary: null,
      record: {
        protocol: 'continuum.constraint-record.v1',
        constraintId,
        workspaceId: WORKSPACE_ID,
        statement:
          'Any capability reaching a third party requires explicit owner confirmation.',
        scope: {
          principalKinds: [],
          capabilityIds: [],
          capabilityPrefixes: ['external.'],
          scopePath: '/',
        },
        effect: 'forbid',
        machineCheck: { kind: 'verdict_cap', cap: 'CONFIRM_REQUIRED' },
        exceptions: [],
        relations: [],
        intentId,
        evidenceMemoryIds: [],
        sourceEventId: null,
        status: 'active',
        supersedesConstraintId: null,
        declaredBy: OPERATOR_ID,
        createdAt: T0,
      },
    });

    const agency = await get(ws('/agency'));
    expect(agency.intents).toHaveLength(1);
    expect(agency.constraints).toHaveLength(1);

    // 3. PLAN: a goal and a task that names the capability it needs.
    const goalId = freshId('gol');
    await post(ws('/agency/declare'), {
      kind: 'declared',
      changeSummary: null,
      record: {
        protocol: 'continuum.goal-record.v1',
        goalId,
        workspaceId: WORKSPACE_ID,
        title: 'Produce the first verified brief',
        objective: 'Export a brief and prove it landed.',
        completionCondition:
          'A brief exists on disk and an independent read-back matched the expected content.',
        intentIds: [intentId],
        decisionRecordIds: [],
        evidenceMemoryIds: [],
        status: 'open',
        createdBy: OPERATOR_ID,
        createdAt: T0,
      },
    });
    const taskId = freshId('tsk');
    await post(ws('/agency/declare'), {
      kind: 'declared',
      changeSummary: null,
      record: {
        protocol: 'continuum.plan-task.v1',
        taskId,
        goalId,
        workspaceId: WORKSPACE_ID,
        title: 'Export the brief',
        detail: 'Run the export capability and verify the result.',
        dependsOnTaskIds: [],
        preconditions: [],
        requiredCapabilityIds: ['export.continuity.brief'],
        status: 'pending',
        blockers: [],
        completionEvidence: null,
        createdBy: OPERATOR_ID,
        createdAt: T0,
      },
    });

    const plan = await get(ws('/plan'));
    expect(plan.tasks).toHaveLength(1);
    // The capability is registered AND reachable for the owner, so the
    // task is ready rather than blocked.
    expect(plan.derived[0].derivedStatus).toBe('ready');
    expect(plan.gapSeeds).toHaveLength(0);

    // 4. ACT: request, then execute the real effect.
    const requested = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params: { title: 'Continuity brief', fileName: 'brief.md' },
    });
    expect(requested.outcome).toBe('confirmed_executed');
    const actionId = requested.result.actionId as string;

    const executed = await post(ws('/actions/execute'), { actionId });
    expect(executed.outcome).toBe('confirmed_executed');
    expect(executed.result.verified).toBe(true);

    // 5. VERIFY: the effect is real and the claim is backed by evidence.
    const written = readFileSync(join(exportRoot, 'brief.md'), 'utf8');
    expect(written).toContain('Keep an exportable continuity brief');
    const actions = await get(ws('/actions'));
    expect(actions.actions[0].state).toBe('settled_succeeded');
    expect(actions.actions[0].verified).toBe(true);
    expect(actions.unsettled).toHaveLength(0);

    // 6. LEARN: the ledger counts both directions and refuses to conclude
    // from a single sample.
    const reliability = await get(ws('/reliability'));
    const exportRow = reliability.capabilities.find(
      (entry: any) =>
        entry.reliability.capabilityId === 'export.continuity.brief',
    );
    expect(exportRow.reliability.verifiedSuccesses).toBe(1);
    expect(exportRow.reading.suggestion).toBe('insufficient_evidence');

    // 7. CORRECT: a repair proposal explains itself and applies nothing.
    const repair = await post(ws('/agency/repair'), {
      correctedKind: 'intent',
      correctedId: intentId,
      correctionSummary:
        'The brief should cover only the active project, not every scope.',
    });
    // Proposing a repair is reversible and owner-initiated, so the policy
    // lets the owner self-approve it — what it proposes is not applied.
    expect(repair.outcome).toBe('executed');
    expect(repair.verdict).toBe('ALLOW');
    expect(repair.proposal.status).toBe('open');
    expect(repair.proposal.recommendation).toContain('Correction:');

    // 8. The compiled context shows a seat exactly what it may act on.
    const { context } = await get(ws('/context'));
    expect(context.activeIntents).toHaveLength(1);
    expect(context.activeConstraints).toHaveLength(1);
    expect(context.contentSha256).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });

  it('refuses a second action on a held effect key', async () => {
    const first = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params: { title: 'Second brief', fileName: 'second.md' },
    });
    expect(first.outcome).toBe('confirmed_executed');
    const second = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params: { title: 'Second brief', fileName: 'second.md' },
    });
    expect(second.outcome).toBe('failed');
  });

  it('reports an unregistered capability as a 500-safe refusal, never a fake success', async () => {
    const response = await fetch(`${base}${ws('/actions/request')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        capabilityId: 'instagram.publish.reel',
        params: {},
      }),
    });
    expect(response.ok).toBe(false);
    const payload = (await response.json()) as any;
    expect(JSON.stringify(payload)).toMatch(/absent|adapter/u);
  });

  it('exposes the impact graph the declarations built', async () => {
    const { edges } = await get(ws('/impact'));
    // The goal cited an intent, and the task cited its goal.
    const kinds = edges.map((edge: any) => `${edge.from.kind}->${edge.to.kind}`);
    expect(kinds).toContain('goal->intent');
    expect(kinds).toContain('task->goal');
  });
});
