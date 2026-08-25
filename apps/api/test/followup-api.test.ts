import { afterEach, describe, expect, it } from 'vitest';

import { createContinuumApiServer, type ContinuumApiServer } from '../src/index.js';

/**
 * R3 W4 over HTTP, zero spend, no Runner transport: the standing
 * authorization is an ordinary human `action.request`; the derived
 * `followUp` view rides on `/creator-cards`; the prepared-challenge route
 * hands a live challenge to the same-origin UI and refuses honestly when
 * nothing is live; the server clock is injectable. The fire itself is
 * covered by the controller suite (deterministic engine, fake sink) and by
 * the scene-2 dry run over a real dev instance.
 */

const running: ContinuumApiServer[] = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
});

const id = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const OWNER = id('usr', 1);
const WORKSPACE = id('wsp', 1);
const MIND = '00000000-0000-4000-8000-000000000d03';
const PROJECT_SCOPE = '/creator/hong-kong-notes';
const X_SCOPE = `${PROJECT_SCOPE}/tasks/x_thread`;
const FIXED_NOW = '2026-08-26T05:00:00.000Z';

const start = async (options: { readonly prepareEnabled?: boolean } = {}): Promise<string> => {
  const server = createContinuumApiServer({
    databasePath: ':memory:',
    allowInMemory: true,
    operatorUserId: OWNER,
    defaultWorkspaceId: WORKSPACE,
    mindId: MIND,
    webIndexPath: null,
    now: () => FIXED_NOW,
    followUpGraceMs: 0,
    followUpPollMs: 60_000,
    // Prepare is refused (503) unless a paid-attempt cap exists and a Runner
    // (or its wake hook) is present; neither sends anything in this test.
    ...(options.prepareEnabled === true
      ? { mindsTaskPaidAttemptCap: 1, wakeMindsTaskRunner: () => undefined }
      : {}),
  });
  running.push(server);
  const port = await server.start(0);
  return `http://127.0.0.1:${String(port)}`;
};

const ws = (rest: string): string =>
  `/api/workspaces/${encodeURIComponent(WORKSPACE)}${rest}`;

const post = async (base: string, path: string, body: unknown): Promise<any> => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body),
  });
  return { status: response.status, payload: await response.json() };
};
const get = async (base: string, path: string): Promise<any> => {
  const response = await fetch(`${base}${path}`);
  return { status: response.status, payload: await response.json() };
};

const seedMemory = async (
  base: string,
  seed: { type: string; subject: string; claim: string; scopePath: string },
): Promise<void> => {
  const noteBody = { ...seed, note: null };
  const presented = await post(base, ws('/notes/presentation'), noteBody);
  expect(presented.status).toBe(200);
  const captured = await post(base, ws('/notes'), {
    ...noteBody,
    renderedContextSha256: presented.payload.renderedContextSha256,
  });
  expect(captured.status).toBe(200);
  const pending = await get(base, ws('/pending'));
  const candidate = (pending.payload.pending as any[]).find(
    (memory) => memory.subject === seed.subject,
  );
  expect(candidate).toBeDefined();
  const reviewBody = {
    memoryId: candidate.memoryId,
    expectedVersion: candidate.version,
    action: 'APPROVE',
    rationale: 'follow-up api test seed',
  };
  const reviewPresented = await post(base, ws('/review/presentation'), reviewBody);
  const approved = await post(base, ws('/review'), {
    ...reviewBody,
    renderedContextSha256: reviewPresented.payload.renderedContextSha256,
  });
  expect(approved.status).toBe(200);
  expect(approved.payload.memory?.status).toBe('active');
};

describe('follow-up prepare over HTTP (zero spend)', () => {
  it('derives followUp on /creator-cards, accepts a human standing authorization, and reports the injected clock', async () => {
    const base = await start();
    // The workspace needs an operator binding for gate confirmations.
    const operator = await get(base, ws('/operator'));
    expect(operator.status).toBe(200);
    await seedMemory(base, {
      type: 'commitment',
      subject: 'open-task:linkedin_post',
      claim: 'LinkedIn post',
      scopePath: `${PROJECT_SCOPE}/tasks/linkedin_post`,
    });
    await seedMemory(base, {
      type: 'commitment',
      subject: 'open-task:x_thread:after=linkedin_post',
      claim: 'X thread after LinkedIn',
      scopePath: X_SCOPE,
    });

    const before = await get(base, ws('/creator-cards'));
    expect(before.status).toBe(200);
    expect(before.payload.now).toBe(FIXED_NOW);
    expect(before.payload.followUpGraceMs).toBe(0);
    const xBefore = (before.payload.cards as any[]).find((card) => card.platform === 'x_thread');
    expect(xBefore.state).toBe('waiting_on');
    // Not ready yet (dependency unsettled) → no follow-up can be due.
    expect(xBefore.followUp.status).toBe('none');
    expect(xBefore.followUp.effectKey).toBe('followup-prepare:creator:hong-kong-notes:tasks:x_thread');

    // The human's standing authorization goes through the ordinary action
    // request (CONFIRM_REQUIRED for a human, confirmed with the server hash).
    const body = {
      capabilityId: 'creation.followup.prepare',
      params: { scopePath: X_SCOPE, selection: 'exact_and_parents' },
      goalId: null,
      taskId: null,
    };
    const presented = await post(base, ws('/actions/presentation'), body);
    expect(presented.status).toBe(200);
    const requested = await post(base, ws('/actions/request'), {
      ...body,
      renderedContextSha256: presented.payload.renderedContextSha256,
    });
    expect(requested.status).toBe(200);
    expect(requested.payload.verdict).toBe('CONFIRM_REQUIRED');
    expect(requested.payload.outcome).toBe('confirmed_executed');
    const actionId = requested.payload.result.actionId as string;

    const actions = await get(base, ws('/actions'));
    const action = (actions.payload.actions as any[]).find((entry) => entry.actionId === actionId);
    expect(action.state).toBe('authorized');
    expect(action.capabilityId).toBe('creation.followup.prepare');

    const after = await get(base, ws('/creator-cards'));
    const xAfter = (after.payload.cards as any[]).find((card) => card.platform === 'x_thread');
    // Authorized, but the dependency has not settled: still not due, and
    // nothing fired (no service receipts, the action is untouched).
    expect(xAfter.followUp.status).toBe('none');
    const receipts = await get(base, ws('/receipts'));
    expect(
      (receipts.payload.receipts as any[]).filter((entry) => entry.proposal.principal.kind === 'service'),
    ).toHaveLength(0);
  });

  it('answers the prepared-challenge route honestly: 404 with a stable code when nothing is live', async () => {
    // The live half (prepare → /prepared → confirm) needs a bound Mind seat
    // and a Runner; it is executed by the scene-2 dry run over a real dev
    // instance. Here: the route exists, refuses honestly, and never prepares.
    const base = await start({ prepareEnabled: true });
    await get(base, ws('/operator'));
    const requestId = id('req', 501);
    const missing = await get(base, ws(`/minds-tasks/prepared?requestId=${requestId}`));
    expect(missing.status).toBe(404);
    expect(missing.payload.error ?? missing.payload.code).toBe('PREPARATION_NOT_LIVE');
    const malformed = await get(base, ws('/minds-tasks/prepared?requestId=not-a-request'));
    expect(malformed.status).toBeGreaterThanOrEqual(400);
    expect(malformed.status).toBeLessThan(500);
  });
});
