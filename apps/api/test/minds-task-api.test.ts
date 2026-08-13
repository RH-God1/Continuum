import { afterEach, describe, expect, it, vi } from 'vitest';

import { createContinuumApiServer, type ContinuumApiServer } from '../src/index.js';

const id = (prefix: string, n: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const WORKSPACE = id('wsp', 201);
const OTHER_WORKSPACE = id('wsp', 202);
const OWNER = id('usr', 203);
const MIND = '00000000-0000-4000-8000-000000000204';

const running: ContinuumApiServer[] = [];

afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
});

const start = async (options: {
  readonly cap?: number;
  readonly wake?: () => void;
} = {}) => {
  const server = createContinuumApiServer({
    databasePath: ':memory:',
    allowInMemory: true,
    operatorUserId: OWNER,
    defaultWorkspaceId: WORKSPACE,
    mindId: MIND,
    webIndexPath: null,
    ...(options.cap === undefined
      ? {}
      : { mindsTaskPaidAttemptCap: options.cap }),
    ...(options.wake === undefined
      ? {}
      : { wakeMindsTaskRunner: options.wake }),
  });
  running.push(server);
  const port = await server.start(0);
  return `http://127.0.0.1:${String(port)}`;
};

const ws = (workspaceId: string, rest: string): string =>
  `/api/workspaces/${encodeURIComponent(workspaceId)}${rest}`;

const request = (requestId = id('req', 205)) => ({
  taskVariant: 'probe.native_recall',
  requestId,
  question: 'What do you recall without injected verified memory?',
  isolationMode: 'NO_VERIFIED_MEMORY_INJECTED',
});

const post = async (base: string, path: string, body: unknown) => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as any };
};

const get = async (base: string, path: string) => {
  const response = await fetch(`${base}${path}`);
  return { status: response.status, body: (await response.json()) as any };
};

const confirmBody = (preview: any) => ({
  confirmationToken: preview.confirmationToken,
  requestId: preview.requestId,
  prepareRequestSha256: preview.prepareRequestSha256,
  requestSha256: preview.requestSha256,
  payloadSha256: preview.payloadSha256,
  renderedManifestSha256: preview.renderedManifestSha256,
  authorityHead: preview.authorityHead,
});

describe('durable Minds task HTTP API', () => {
  it('rejects production-default paid work before challenge or authority state', async () => {
    const wake = vi.fn();
    const base = await start({ wake });
    const before = await get(base, ws(WORKSPACE, '/actions'));

    const response = await post(
      base,
      ws(WORKSPACE, '/minds-tasks/prepare'),
      request(),
    );

    expect(response).toEqual({
      status: 503,
      body: { error: 'PAID_MINDS_DISABLED' },
    });
    expect((await get(base, ws(WORKSPACE, '/actions'))).body).toEqual(
      before.body,
    );
    expect(wake).not.toHaveBeenCalled();
  });

  it('prepares without authority writes, confirms asynchronously, and exposes one task projection', async () => {
    const wake = vi.fn();
    const base = await start({ cap: 8, wake });
    const before = await get(base, ws(WORKSPACE, '/actions'));
    const prepared = await post(
      base,
      ws(WORKSPACE, '/minds-tasks/prepare'),
      request(),
    );

    expect(prepared.status).toBe(200);
    expect(prepared.body.presentation).toMatchObject({
      protocol: 'continuum.minds-task-authorization-presentation.v1',
      confirmationSemantics: { providerPostOccursDuringConfirmation: false },
    });
    expect((await get(base, ws(WORKSPACE, '/actions'))).body).toEqual(
      before.body,
    );
    expect(wake).not.toHaveBeenCalled();

    const confirmed = await post(
      base,
      ws(WORKSPACE, '/minds-tasks/confirm'),
      confirmBody(prepared.body),
    );
    expect(confirmed.status).toBe(202);
    expect(confirmed.body.taskId).toBe(confirmed.body.actionId);
    expect(confirmed.body.state).toBe('authorized');

    const listing = await get(base, ws(WORKSPACE, '/minds-tasks?view=all'));
    expect(listing.status).toBe(200);
    expect(listing.body.tasks).toHaveLength(1);
    expect(listing.body.tasks[0]).toMatchObject({
      actionState: 'authorized',
      dispatchEligibility: 'eligible',
      recoveryAutomation: 'not_started',
    });
    const detail = await get(
      base,
      ws(WORKSPACE, `/minds-tasks/${confirmed.body.actionId}`),
    );
    expect(detail.status).toBe(200);
    expect(detail.body.task.preparation.canonicalProviderRequest.privateInput)
      .toBeDefined();
    await vi.waitFor(() => expect(wake).toHaveBeenCalledOnce());
  });

  it('does not let another Workspace consume or inspect a bearer challenge', async () => {
    const base = await start({ cap: 8, wake: vi.fn() });
    const prepared = await post(
      base,
      ws(WORKSPACE, '/minds-tasks/prepare'),
      request(id('req', 206)),
    );
    const crossed = await post(
      base,
      ws(OTHER_WORKSPACE, '/minds-tasks/confirm'),
      confirmBody(prepared.body),
    );
    expect(crossed).toEqual({
      status: 410,
      body: { error: 'CONFIRMATION_CHALLENGE_GONE' },
    });
    expect(crossed.body).not.toHaveProperty('taskId');
    const own = await post(
      base,
      ws(WORKSPACE, '/minds-tasks/confirm'),
      confirmBody(prepared.body),
    );
    expect(own.status).toBe(202);
  });

  it('retires the legacy synchronous explanation route with zero provider calls', async () => {
    const base = await start({ cap: 8, wake: vi.fn() });
    const legacy = await post(
      base,
      ws(WORKSPACE, '/trust-lens/explain'),
      { any: 'legacy body is not parsed or sent' },
    );
    expect(legacy.status).toBe(410);
    expect(legacy.body).toEqual({
      error: 'paid_path_moved',
      preparePath: ws(WORKSPACE, '/minds-tasks/prepare'),
      confirmPath: ws(WORKSPACE, '/minds-tasks/confirm'),
    });
  });
});
