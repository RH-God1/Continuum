import { afterEach, describe, expect, it } from 'vitest';

import { createContinuumApiServer, type ContinuumApiServer } from '../src/index.js';

/**
 * E1.3.3 — `GET /api/health` is a four-field operator view: `ready`,
 * `engine`, `pendingConfirms`, `lastSettlementAt`. No paths, identifiers or
 * balances; reading it is side-effect free. E1.3.2 — the follow-up scan
 * scope is a feature flag that defaults to the previous behaviour and is
 * visible on `/api/status`.
 */
const id = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const OWNER = id('usr', 1);
const WORKSPACE = id('wsp', 1);
const MIND = '00000000-0000-4000-8000-000000000d03';

const running: ContinuumApiServer[] = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
});

const start = async (
  options: Partial<Parameters<typeof createContinuumApiServer>[0]> = {},
): Promise<string> => {
  const server = createContinuumApiServer({
    databasePath: ':memory:',
    allowInMemory: true,
    operatorUserId: OWNER,
    defaultWorkspaceId: WORKSPACE,
    mindId: MIND,
    webIndexPath: null,
    followUpPollMs: 60_000,
    ...options,
  });
  running.push(server);
  const port = await server.start(0);
  return `http://127.0.0.1:${String(port)}`;
};

const get = async (base: string, path: string): Promise<{ status: number; payload: any }> => {
  const response = await fetch(`${base}${path}`);
  return { status: response.status, payload: await response.json() };
};

describe('GET /api/health (E1.3.3)', () => {
  it('returns the operator fields (four from E1.3 plus G2 runtime honesty), ready with no engine on a bare server', async () => {
    const base = await start();
    const health = await get(base, '/api/health');
    expect(health.status).toBe(200);
    // E1.3.3's four operator fields plus Phase G2 E1's runtime-honesty fields.
    expect(Object.keys(health.payload).sort()).toEqual(
      ['engine', 'lastRestartAt', 'lastSettlementAt', 'pendingConfirms', 'queues', 'ready', 'state'],
    );
    expect(health.payload).toMatchObject({
      ready: true,
      engine: 'none',
      pendingConfirms: 0,
      lastSettlementAt: null,
      state: 'ok',
      queues: { pendingConfirms: 0, pendingProposals: 0 },
    });
    expect(typeof health.payload.lastRestartAt).toBe('string');
    const text = JSON.stringify(health.payload);
    expect(text).not.toMatch(/\/Users\//u);
    expect(text).not.toMatch(/wsp_|usr_|acn_/u);
  });

  it('names the deterministic engine when a stub transport is bound and stays side-effect free', async () => {
    const base = await start({
      studioMode: 'demo',
      mindsTaskPaidAttemptCap: 1,
      mindsTaskRunnerTransport: {
        forInvocation: () => {
          throw new Error('health must not invoke the transport');
        },
      } as never,
    });
    const before = await get(base, '/api/status');
    const health = await get(base, '/api/health');
    expect(health.payload.engine).toBe('deterministic_stub');
    expect(health.payload.pendingConfirms).toBe(0);
    const after = await get(base, '/api/status');
    expect(after.payload.store).toEqual(before.payload.store);
  });

  it('is not a POST surface', async () => {
    const base = await start();
    const response = await fetch(`${base}/api/health`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: '{}',
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
  });
});

describe('follow-up scan scope flag (E1.3.2)', () => {
  it('defaults to the default workspace and reports the flag on /api/status', async () => {
    const base = await start();
    const status = await get(base, '/api/status');
    expect(status.payload.followUpScanScope).toBe('default_workspace');
  });

  it('accepts the widened scope explicitly and still serves the default workspace', async () => {
    const base = await start({ followUpScanScope: 'all_bound_workspaces' });
    const status = await get(base, '/api/status');
    expect(status.payload.followUpScanScope).toBe('all_bound_workspaces');
    expect(status.payload.defaultWorkspaceId).toBe(WORKSPACE);
    const cards = await get(base, `/api/workspaces/${encodeURIComponent(WORKSPACE)}/creator-cards`);
    expect(cards.status).toBe(200);
  });
});
