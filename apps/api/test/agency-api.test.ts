import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sha256CanonicalJson } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { createContinuumApiServer, type ContinuumApiServer } from '../src/index.js';

/**
 * The client must echo the hash of what the SERVER renders. These mirror
 * the server's presentation shapes exactly; if they drift, the API 409s —
 * which is the point.
 */
const declarationHash = (
  record: unknown,
  kind: 'declared' | 'updated',
  changeSummary: string | null = null,
) =>
  sha256CanonicalJson({
    protocol: 'continuum.agency-declaration-presentation.v1',
    kind,
    changeSummary,
    record,
  } as never);


const actionRequestHash = (
  capabilityId: string,
  params: Record<string, unknown>,
  goalId: string | null = null,
  taskId: string | null = null,
) =>
  sha256CanonicalJson({
    protocol: 'continuum.action-request-presentation.v1',
    capabilityId,
    params,
    goalId,
    taskId,
  } as never);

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
    headers: { 'content-type': 'application/json', origin: base },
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

/** One source for the record; the hash is derived from that same object. */
const declareRecord = async (record: Record<string, unknown>): Promise<any> =>
  post(ws('/agency/declare'), {
    kind: 'declared',
    changeSummary: null,
    record,
    renderedContextSha256: declarationHash(record, 'declared'),
  });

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
    const declared = await declareRecord({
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
      });
    expect(declared.outcome).toBe('confirmed_executed');

    // 2. CONSTRAIN: a scoped rule that governs how the work may proceed.
    const constraintId = freshId('cns');
    await declareRecord({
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
      });

    const agency = await get(ws('/agency'));
    expect(agency.intents).toHaveLength(1);
    expect(agency.constraints).toHaveLength(1);

    // 3. PLAN: a goal and a task that names the capability it needs.
    const goalId = freshId('gol');
    await declareRecord({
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
      });
    const taskId = freshId('tsk');
    await declareRecord({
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
      });

    const plan = await get(ws('/plan'));
    expect(plan.tasks).toHaveLength(1);
    // The capability is registered AND reachable for the owner, so the
    // task is ready rather than blocked.
    expect(plan.derived[0].derivedStatus).toBe('ready');
    expect(plan.gapSeeds).toHaveLength(0);

    // 4. ACT: request, then execute the real effect.
    const requestParams = { title: 'Continuity brief', fileName: 'brief.md' };
    const requested = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params: requestParams,
      renderedContextSha256: actionRequestHash(
        'export.continuity.brief',
        requestParams,
      ),
    });
    expect(requested.outcome).toBe('confirmed_executed');
    const actionId = requested.result.actionId as string;

    // The execute hash comes from the actions listing — the server's own
    // rendering of the action about to run.
    const listed = await get(ws('/actions'));
    const target = listed.actions.find((a: any) => a.actionId === actionId);
    expect(target.availableOperations).toEqual(['execute', 'cancel']);
    expect(target.executePresentation.operation).toBe('execute');
    expect(target.cancelPresentation.operation).toBe('cancel');
    expect(target.reconcilePresentation).toBeUndefined();
    expect(target.reconcileContextSha256).toBeUndefined();
    expect(target.compensatePresentation).toBeUndefined();
    expect(target.compensateContextSha256).toBeUndefined();
    const executed = await post(ws('/actions/execute'), {
      actionId,
      renderedContextSha256: target.executeContextSha256,
    });
    expect(executed.outcome).toBe('confirmed_executed');
    expect(executed.result.verified).toBe(true);

    // 5. VERIFY: the effect is real and the claim is backed by evidence.
    const written = readFileSync(
      join(exportRoot, WORKSPACE_ID, 'brief.md'),
      'utf8',
    );
    expect(written).toContain('Keep an exportable continuity brief');
    const actions = await get(ws('/actions'));
    expect(actions.actions[0].state).toBe('settled_succeeded');
    expect(actions.actions[0].verified).toBe(true);
    expect(actions.actions[0].availableOperations).toEqual(['compensate']);
    expect(actions.actions[0].compensatePresentation.operation).toBe(
      'compensate',
    );
    expect(actions.actions[0].executePresentation).toBeUndefined();
    expect(actions.actions[0].cancelPresentation).toBeUndefined();
    expect(actions.actions[0].reconcilePresentation).toBeUndefined();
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

  it('persists a capability gap for a task needing an unregistered capability', async () => {
    // "absent" must become a durable, gate-born record — otherwise the
    // system's own account of what it cannot do is a transient computation.
    const goalId = freshId('gol');
    await declareRecord({
        protocol: 'continuum.goal-record.v1',
        goalId,
        workspaceId: WORKSPACE_ID,
        title: '发布到外部平台',
        objective: 'Publish a summary to a third-party platform.',
        completionCondition: 'The platform shows the post.',
        intentIds: [],
        decisionRecordIds: [],
        evidenceMemoryIds: [],
        status: 'open',
        createdBy: OPERATOR_ID,
        createdAt: T0,
      });
    await declareRecord({
        protocol: 'continuum.plan-task.v1',
        taskId: freshId('tsk'),
        goalId,
        workspaceId: WORKSPACE_ID,
        title: 'Publish the reel',
        detail: 'Needs a capability this system does not have.',
        dependsOnTaskIds: [],
        preconditions: [],
        requiredCapabilityIds: ['instagram.publish.reel'],
        status: 'pending',
        blockers: [],
        completionEvidence: null,
        createdBy: OPERATOR_ID,
        createdAt: T0,
      });

    const detected = await post(ws('/agency/gaps/detect'), {});
    expect(detected.detected).toBeGreaterThan(0);
    const absent = detected.declared.find(
      (entry: any) => entry.requiredCapabilityId === 'instagram.publish.reel',
    );
    expect(absent.availability).toBe('absent');
    expect(absent.outcome).toBe('confirmed_executed');

    // The gap is now durable and readable, not a transient derivation.
    const agency = await get(ws('/agency'));
    expect(
      agency.gaps.some(
        (gap: any) => gap.requiredCapabilityId === 'instagram.publish.reel',
      ),
    ).toBe(true);

    // Detecting again does not duplicate an open gap.
    const again = await post(ws('/agency/gaps/detect'), {});
    expect(again.detected).toBe(0);
  });

  it('records a decision through the gate with its rejected alternatives', async () => {
    const decisionId = freshId('dcr');
    const declared = await declareRecord({
        protocol: 'continuum.decision-record.v1',
        decisionRecordId: decisionId,
        workspaceId: WORKSPACE_ID,
        question: 'Where should exports land by default?',
        alternatives: [
          {
            key: 'beside-db',
            summary: 'A directory beside the database',
            whyNot: null,
          },
          {
            key: 'home-dir',
            summary: 'The user home directory',
            whyNot: 'Harder to include in a backup scope.',
          },
        ],
        selectedKey: 'beside-db',
        reason: 'Backups already cover the database directory.',
        confidence: 'medium',
        evidenceMemoryIds: [],
        intentIds: [],
        constraintIds: [],
        status: 'active',
        supersedesDecisionRecordId: null,
        decidedBy: OPERATOR_ID,
        createdAt: T0,
      });
    expect(declared.outcome).toBe('confirmed_executed');
    const agency = await get(ws('/agency'));
    const stored = agency.decisions.find(
      (entry: any) => entry.decisionRecordId === decisionId,
    );
    // The rejected option and its reason survive — that is the whole point
    // of a ledger rather than a conclusion.
    expect(stored.alternatives).toHaveLength(2);
    expect(
      stored.alternatives.find((a: any) => a.key === 'home-dir').whyNot,
    ).toMatch(/backup/iu);
  });

  it('counts an owner correction of an action result in the reliability ledger', async () => {
    // "The result this produced was wrong" is a repair proposal filed
    // against the action. Until it was counted, userCorrections was a
    // hardcoded zero that read as "no correction has ever happened".
    const params = { title: 'Correctable brief', fileName: 'correctable.md' };
    const requested = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params,
      renderedContextSha256: actionRequestHash(
        'export.continuity.brief',
        params,
      ),
    });
    const actionId = requested.result.actionId as string;
    const listed = await get(ws('/actions'));
    const target = listed.actions.find((a: any) => a.actionId === actionId);
    await post(ws('/actions/execute'), {
      actionId,
      renderedContextSha256: target.executeContextSha256,
    });

    const before = await get(ws('/reliability'));
    const beforeRow = before.capabilities.find(
      (entry: any) =>
        entry.reliability.capabilityId === 'export.continuity.brief',
    );
    const baseline = beforeRow.reliability.userCorrections;

    await post(ws('/agency/repair'), {
      correctedKind: 'action',
      correctedId: actionId,
      correctionSummary:
        'The brief was produced but it lists the wrong scope for this project.',
    });

    const after = await get(ws('/reliability'));
    const afterRow = after.capabilities.find(
      (entry: any) =>
        entry.reliability.capabilityId === 'export.continuity.brief',
    );
    expect(afterRow.reliability.userCorrections).toBe(baseline + 1);
  });

  it('propagates a memory correction all the way to the file the export wrote', async () => {
    // The failure this closes: the traversal used to stop at the plan and
    // report "no already-executed effects were found downstream" while a
    // stale artifact asserting the corrected claim sat on disk.
    const params = { title: 'Provenance brief', fileName: 'provenance.md' };
    const requested = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params,
      renderedContextSha256: actionRequestHash(
        'export.continuity.brief',
        params,
      ),
    });
    const actionId = requested.result.actionId as string;
    const listed = await get(ws('/actions'));
    const target = listed.actions.find((a: any) => a.actionId === actionId);
    const executed = await post(ws('/actions/execute'), {
      actionId,
      renderedContextSha256: target.executeContextSha256,
    });
    expect(executed.result.verified).toBe(true);

    // The export recorded what it wrote.
    const { edges } = await get(ws('/impact'));
    const produced = edges.filter(
      (edge: any) =>
        edge.from.kind === 'action' &&
        edge.from.id === actionId &&
        edge.to.kind === 'external_object',
    );
    expect(produced).toHaveLength(1);
    expect(produced[0].to.id).toMatch(/^file:sha256:[0-9a-f]{64}$/u);

    // Correcting the ACTION reaches the artifact it produced.
    const repair = await post(ws('/agency/repair'), {
      correctedKind: 'action',
      correctedId: actionId,
      correctionSummary: 'The brief asserted a scope that has since changed.',
    });
    const objects = repair.proposal.affected.filter(
      (entry: any) => entry.ref.kind === 'external_object',
    );
    expect(objects).toHaveLength(1);
    expect(objects[0].assessment).toBe('already_executed_repair_candidate');
    expect(repair.proposal.recommendation).toMatch(
      /already produced real-world effects/u,
    );
  });

  it('closes a repair proposal, so the desk does not accumulate forever', async () => {
    // Gaps and repairs could be opened but never closed: the desk grew
    // items with no way for the owner to say "handled".
    const correctedIntentId = freshId('itn');
    await declareRecord({
      protocol: 'continuum.intent-record.v1',
      intentId: correctedIntentId,
      workspaceId: WORKSPACE_ID,
      title: 'Keep the repair lifecycle test grounded',
      goal: 'Resolve a repair only for an object that exists.',
      scope: { scopePath: '/', objects: ['repair lifecycle'] },
      allowed: ['local repair proposal'],
      forbidden: ['repairing a missing object'],
      reason: 'An empty traversal must not be mistaken for an all-clear.',
      evidenceMemoryIds: [],
      sourceEventId: null,
      status: 'active',
      supersedesIntentId: null,
      declaredBy: OPERATOR_ID,
      createdAt: T0,
    });
    const repair = await post(ws('/agency/repair'), {
      correctedKind: 'intent',
      correctedId: correctedIntentId,
      correctionSummary: 'A correction that will then be dismissed.',
    });
    const recordId = repair.proposal.repairProposalId as string;
    const before = await get(ws('/repairs'));
    expect(
      before.repairs.some((r: any) => r.repairProposalId === recordId),
    ).toBe(true);

    const updated = { ...repair.proposal, status: 'dismissed' };
    const resolved = await post(ws('/agency/resolve'), {
      recordId,
      status: 'dismissed',
      note: 'handled outside Continuum',
      renderedContextSha256: declarationHash(
        updated,
        'updated',
        'handled outside Continuum',
      ),
    });
    // Dismissing a proposal is reversible and owner-initiated, so the
    // policy lets the owner self-approve it.
    expect(resolved.outcome).toBe('executed');
    expect(resolved.record.status).toBe('dismissed');

    // Dismissed proposals leave the open list, and the record survives.
    const after = await get(ws('/repairs'));
    const stored = after.repairs.find(
      (r: any) => r.repairProposalId === recordId,
    );
    expect(stored.status).toBe('dismissed');
  });

  it('refuses a second action on a held effect key', async () => {
    const params = { title: 'Second brief', fileName: 'second.md' };
    const hash = actionRequestHash('export.continuity.brief', params);
    const first = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params,
      renderedContextSha256: hash,
    });
    expect(first.outcome).toBe('confirmed_executed');
    const second = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params,
      renderedContextSha256: hash,
    });
    expect(second.outcome).toBe('failed');
  });

  it('publishes and enforces the exact cancellation confirmation before releasing a held effect key', async () => {
    const listed = await get(ws('/actions'));
    const target = listed.actions.find(
      (entry: any) =>
        entry.state === 'authorized' &&
        entry.request?.params?.fileName === 'second.md',
    );
    expect(target.cancelPresentation).toMatchObject({
      protocol: 'continuum.action-operation-presentation.v1',
      operation: 'cancel',
      actionId: target.actionId,
      state: 'authorized',
    });

    const forged = await fetch(`${base}${ws('/actions/cancel')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        actionId: target.actionId,
        renderedContextSha256: `sha256:${'0'.repeat(64)}`,
      }),
    });
    expect(forged.status).toBe(409);

    const cancelled = await post(ws('/actions/cancel'), {
      actionId: target.actionId,
      renderedContextSha256: target.cancelContextSha256,
    });
    expect(cancelled).toMatchObject({
      outcome: 'confirmed_executed',
      verdict: 'CONFIRM_REQUIRED',
      action: { state: 'cancelled' },
    });

    const params = { title: 'Second brief', fileName: 'second.md' };
    const retry = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params,
      renderedContextSha256: actionRequestHash(
        'export.continuity.brief',
        params,
      ),
    });
    expect(retry.outcome).toBe('confirmed_executed');
  });

  it('returns a stable state conflict without appending authority records when reconciling a compensated action', async () => {
    const params = {
      title: 'Compensated action conflict brief',
      fileName: 'compensated-action-conflict.md',
    };
    const requested = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params,
      renderedContextSha256: actionRequestHash(
        'export.continuity.brief',
        params,
      ),
    });
    const actionId = requested.result.actionId as string;

    const requestedActions = await get(ws('/actions'));
    const requestedAction = requestedActions.actions.find(
      (entry: any) => entry.actionId === actionId,
    );
    await post(ws('/actions/execute'), {
      actionId,
      renderedContextSha256: requestedAction.executeContextSha256,
    });

    const executedActions = await get(ws('/actions'));
    const executedAction = executedActions.actions.find(
      (entry: any) => entry.actionId === actionId,
    );
    const compensated = await post(ws('/actions/compensate'), {
      actionId,
      renderedContextSha256: executedAction.compensateContextSha256,
    });
    expect(compensated.action.state).toBe('compensated');

    const actionsBefore = await get(ws('/actions'));
    const actionBefore = actionsBefore.actions.find(
      (entry: any) => entry.actionId === actionId,
    );
    expect(actionBefore.availableOperations).toEqual([]);
    expect(actionBefore.executePresentation).toBeUndefined();
    expect(actionBefore.cancelPresentation).toBeUndefined();
    expect(actionBefore.reconcilePresentation).toBeUndefined();
    expect(actionBefore.compensatePresentation).toBeUndefined();
    const receiptsBefore = await get(ws('/receipts'));

    const response = await fetch(`${base}${ws('/actions/reconcile')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        actionId,
        renderedContextSha256: `sha256:${'0'.repeat(64)}`,
      }),
    });
    const payload = (await response.json()) as { error: string };

    const actionsAfter = await get(ws('/actions'));
    const actionAfter = actionsAfter.actions.find(
      (entry: any) => entry.actionId === actionId,
    );
    const receiptsAfter = await get(ws('/receipts'));
    expect(actionAfter.lastActionEventId).toBe(actionBefore.lastActionEventId);
    expect(actionAfter.state).toBe('compensated');
    expect(receiptsAfter.receipts).toEqual(receiptsBefore.receipts);
    expect(response.status).toBe(409);
    expect(payload.error).toBe('state_conflict');
  });

  it('returns a structured 503 when an effect lands but no settlement or fallback receipt can persist', async () => {
    const params = {
      title: 'Persistence ambiguity brief',
      fileName: 'persistence-ambiguity.md',
    };
    const requested = await post(ws('/actions/request'), {
      capabilityId: 'export.continuity.brief',
      params,
      renderedContextSha256: actionRequestHash(
        'export.continuity.brief',
        params,
      ),
    });
    const actionId = requested.result.actionId as string;
    const listed = await get(ws('/actions'));
    const target = listed.actions.find((entry: any) => entry.actionId === actionId);

    const prototype = ContinuumSQLiteStore.prototype;
    const commitActionTransition = prototype.commitActionTransition;
    const appendGateReceipt = prototype.appendGateReceipt;
    let response: Response;
    try {
      prototype.commitActionTransition = (() => {
        throw new Error('database is locked while committing settlement');
      }) as typeof prototype.commitActionTransition;
      prototype.appendGateReceipt = (() => {
        throw new Error('database is locked while appending fallback receipt');
      }) as typeof prototype.appendGateReceipt;
      response = await fetch(`${base}${ws('/actions/execute')}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base },
        body: JSON.stringify({
          actionId,
          renderedContextSha256: target.executeContextSha256,
        }),
      });
    } finally {
      prototype.commitActionTransition = commitActionTransition;
      prototype.appendGateReceipt = appendGateReceipt;
    }

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: 'gate_persistence_unavailable',
      capabilityId: 'export.continuity.brief',
      actionId,
      effectStatus: 'unknown',
      recovery: 'reconcile_action',
    });
    expect(
      readFileSync(join(exportRoot, WORKSPACE_ID, params.fileName), 'utf8'),
    ).toContain(params.title);
    const after = await get(ws('/actions'));
    const interrupted = after.actions.find(
      (entry: any) => entry.actionId === actionId,
    );
    expect(interrupted.state).toBe('started');
    expect(interrupted.availableOperations).toEqual(['reconcile']);
    expect(interrupted.reconcilePresentation.operation).toBe('reconcile');
    expect(interrupted.reconcileContextSha256).toMatch(
      /^sha256:[0-9a-f]{64}$/u,
    );
    expect(interrupted.executePresentation).toBeUndefined();
    expect(interrupted.cancelPresentation).toBeUndefined();
    expect(interrupted.compensatePresentation).toBeUndefined();
  });

  it('reports an unregistered capability as a 500-safe refusal, never a fake success', async () => {
    const response = await fetch(`${base}${ws('/actions/request')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        capabilityId: 'instagram.publish.reel',
        params: {},
        renderedContextSha256: actionRequestHash('instagram.publish.reel', {}),
      }),
    });
    expect(response.ok).toBe(false);
    const payload = (await response.json()) as {
      error: string;
      errorId: string;
    };
    expect(payload.error).toBe('internal_error');
    expect(payload.errorId).toMatch(/^err_[0-9a-f-]+$/u);
    expect(JSON.stringify(payload)).not.toMatch(/absent|adapter/u);
  });

  it('exposes the impact graph the declarations built', async () => {
    const { edges } = await get(ws('/impact'));
    // The goal cited an intent, and the task cited its goal.
    const kinds = edges.map((edge: any) => `${edge.from.kind}->${edge.to.kind}`);
    expect(kinds).toContain('goal->intent');
    expect(kinds).toContain('task->goal');
  });
});
