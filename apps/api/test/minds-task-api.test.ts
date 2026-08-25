import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { type JsonValue } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { createContinuumApiServer, type ContinuumApiServer } from '../src/index.js';

const id = (prefix: string, n: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const WORKSPACE = id('wsp', 201);
const OTHER_WORKSPACE = id('wsp', 202);
const OWNER = id('usr', 203);
const MIND = '00000000-0000-4000-8000-000000000204';

const running: ContinuumApiServer[] = [];
const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });
const CANONICAL_TASK_TEMP_ROOT = realpathSync(TASK_TEMP_ROOT);
const directories: string[] = [];

const taskDirectory = (): string => {
  const directory = realpathSync(
    mkdtempSync(join(CANONICAL_TASK_TEMP_ROOT, 'minds-task-api-')),
  );
  directories.push(directory);
  return directory;
};

afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
  for (const directory of directories.splice(0)) {
    if (!directory.startsWith(`${CANONICAL_TASK_TEMP_ROOT}/minds-task-api-`)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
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
    // Task-protocol interactions never leak into the legacy partition.
    expect(listing.body.legacy).toEqual([]);
    const detail = await get(
      base,
      ws(WORKSPACE, `/minds-tasks/${confirmed.body.actionId}`),
    );
    expect(detail.status).toBe(200);
    expect(detail.body.task.preparation.canonicalProviderRequest.privateInput)
      .toBeDefined();
    // The owner's result route exists before a result does, and distinguishes
    // "this task has no result yet" from "no such task" instead of returning
    // an empty success for either.
    const missingResult = await get(
      base,
      ws(WORKSPACE, `/minds-tasks/${confirmed.body.actionId}/result`),
    );
    expect(missingResult.status).toBe(404);
    expect(missingResult.body).toMatchObject({
      error: 'MINDS_TASK_RESULT_NOT_FOUND',
    });
    const unknownTask = await get(
      base,
      ws(WORKSPACE, `/minds-tasks/${id('acn', 299)}/result`),
    );
    expect(unknownTask.status).toBe(404);
    expect(unknownTask.body).toMatchObject({ error: 'MINDS_TASK_NOT_FOUND' });
    await vi.waitFor(() => expect(wake).toHaveBeenCalledOnce());
  });

  it('surfaces pre-task legacy interactions as a read-only listing partition', async () => {
    // Legacy v1 rows have no HTTP writer by design; they exist only as
    // inherited state, so the fixture seeds the database file directly
    // through the storage package before the API process opens it.
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const seeded = ContinuumSQLiteStore.open({ databasePath });
    // A persistent database must arrive with its operator binding, exactly
    // like a real inherited store after workspace-operator bind.
    seeded.recordWorkspaceOperatorBinding({
      protocol: 'continuum.workspace-operator-binding.v1',
      bindingId: id('wob', 215),
      bindingVersion: 1,
      workspaceId: WORKSPACE,
      operatorUserId: OWNER,
      supersedesBindingId: null,
      boundAt: '2026-08-11T09:00:00.000Z',
      reason: 'minds-task legacy partition test fixture',
    });
    const legacyId = id('min', 214);
    const phases = [
      { phase: 'STARTED', occurredAt: '2026-08-11T10:00:00.000Z' },
      { phase: 'COMPLETION_UNKNOWN', occurredAt: '2026-08-11T10:05:00.000Z' },
    ] as const;
    for (const { phase, occurredAt } of phases) {
      seeded.appendMindsAuditRecord({
        interactionId: legacyId,
        phase,
        task: 'explanation',
        workspaceId: WORKSPACE,
        replyFingerprint: null,
        createdAt: occurredAt,
        record: {
          protocol: 'continuum.minds-audit.v1',
          interactionId: legacyId,
          phase,
          task: 'explanation',
          workspaceId: WORKSPACE,
          alias: 'ctm-00000000000000000214-explanation',
          requestSha256: `sha256:${'a'.repeat(64)}`,
          replySha256: null,
          replyFingerprint: null,
          deliveryPath: phase === 'STARTED' ? 'none' : null,
          cognitionBalanceBefore: 5,
          errorCode: phase === 'COMPLETION_UNKNOWN' ? 'TIMEOUT' : null,
          occurredAt,
        } as unknown as JsonValue,
      });
    }
    seeded.close();

    const server = createContinuumApiServer({
      databasePath,
      operatorUserId: OWNER,
      defaultWorkspaceId: WORKSPACE,
      mindId: MIND,
      webIndexPath: null,
    });
    running.push(server);
    const port = await server.start(0);
    const base = `http://127.0.0.1:${String(port)}`;

    const listing = await get(base, ws(WORKSPACE, '/minds-tasks'));
    expect(listing.status).toBe(200);
    expect(listing.body.tasks).toEqual([]);
    expect(listing.body.legacy).toEqual([
      {
        interactionId: legacyId,
        task: 'explanation',
        phases: ['STARTED', 'COMPLETION_UNKNOWN'],
        latestPhase: 'COMPLETION_UNKNOWN',
        firstAt: '2026-08-11T10:00:00.000Z',
        lastAt: '2026-08-11T10:05:00.000Z',
        replyFingerprint: null,
      },
    ]);
    // Another Workspace sees none of it.
    const foreign = await get(base, ws(OTHER_WORKSPACE, '/minds-tasks'));
    expect(foreign.status).toBe(200);
    expect(foreign.body.legacy).toEqual([]);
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

describe('paid-egress candidate listing', () => {
  it('lists eligible memory bindings read-only, without paid-channel gating', async () => {
    // Deliberately no cap option: candidates must be listable even while the
    // paid channel itself is disabled (cap 0), because the picker is how the
    // owner composes a request they may authorize later.
    const base = await start();
    const listing = await get(
      base,
      ws(WORKSPACE, '/minds-tasks/egress-candidates?scopePath=%2F'),
    );
    expect(listing.status).toBe(200);
    expect(listing.body.protocol).toBe('continuum.minds-egress-candidates.v1');
    expect(listing.body.scopePath).toBe('/');
    expect(listing.body.exact).toEqual([]);
    expect(listing.body.parents).toEqual([]);
    expect(listing.body.exactTotalCount).toBe(0);
    expect(listing.body.authorityHead).toEqual(
      expect.objectContaining({ sequence: expect.any(Number) }),
    );
  });

  it('refuses a malformed scopePath instead of guessing', async () => {
    const base = await start();
    const listing = await get(
      base,
      ws(WORKSPACE, '/minds-tasks/egress-candidates?scopePath=no-leading-slash'),
    );
    expect(listing.status).toBe(400);
    expect(listing.body.error).toBe('invalid_request');
  });
});
