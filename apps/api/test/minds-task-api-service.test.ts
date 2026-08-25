import {
  ConfirmedMindsTaskPreparationSchema,
  type ConfirmedMindsTaskPreparation,
  type MindsTaskSafetyPolicy,
} from '@continuum/contracts';
import {
  DEFAULT_MINDS_TASK_SAFETY_POLICY,
  buildMindsTaskConfirmationPresentation,
  prepareMindsTask,
  type MindsTaskPreparationPreview,
} from '@continuum/controller';
import { sha256CanonicalJson, sha256Utf8 } from '@continuum/memory-kernel';
import type { GroundedSnapshot } from '@continuum/storage-sqlite';
import { describe, expect, it, vi } from 'vitest';

import {
  MindsTaskApiError,
  MindsTaskApiService,
} from '../src/minds-task-routes.js';

const id = (prefix: string, n: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const WORKSPACE = id('wsp', 1);
const OTHER_WORKSPACE = id('wsp', 2);
const OWNER = id('usr', 3);
const MIND = '00000000-0000-4000-8000-000000000004';
const NOW_MS = Date.parse('2026-08-13T06:00:00.000Z');
const TOKEN_A = '00000000-0000-4000-8000-000000000010';
const TOKEN_B = '00000000-0000-4000-8000-000000000011';
const TOKEN_C = '00000000-0000-4000-8000-000000000012';
const NONCE_A = '0123456789abcdefghijklmnopqrstuv';
const NONCE_B = '1123456789abcdefghijklmnopqrstuv';
const NONCE_C = '2123456789abcdefghijklmnopqrstuv';
const HEAD = { sequence: 0, digest: `sha256:${'0'.repeat(64)}` };

const policy: MindsTaskSafetyPolicy = {
  ...DEFAULT_MINDS_TASK_SAFETY_POLICY,
  maxAttemptedSendsPerWindow: 8,
};

const request = (requestId = id('req', 20), question = 'Private probe') => ({
  taskVariant: 'probe.native_recall' as const,
  requestId,
  question,
  isolationMode: 'NO_VERIFIED_MEMORY_INJECTED' as const,
});

const snapshot: GroundedSnapshot = {
  head: HEAD,
  memories: [],
  unresolvedConflicts: [],
  evidenceByMemoryId: {},
  sourcesById: {},
  integrityVerified: true,
};

const harness = (overrides: {
  readonly tokens?: readonly string[];
  readonly nonces?: readonly string[];
  readonly maxChallenges?: number;
  readonly maxChallengesPerWorkspace?: number;
  readonly maxChallengeBytes?: number;
  readonly available?: () => void;
  readonly getAuthorityHead?: () => {
    readonly sequence: number;
    readonly digest: string;
  };
} = {}) => {
  let now = NOW_MS;
  const tokenValues = [...(overrides.tokens ?? [TOKEN_A, TOKEN_B, TOKEN_C])];
  const nonceValues = [...(overrides.nonces ?? [NONCE_A, NONCE_B, NONCE_C])];
  const committed = new Map<string, ConfirmedMindsTaskPreparation>();
  const prepare = vi.fn(
    async (input: {
      readonly workspaceId: string;
      readonly request: unknown;
      readonly responseNonce: string;
      readonly evaluatedAt: string;
    }): Promise<MindsTaskPreparationPreview> =>
      prepareMindsTask({
        workspaceId: input.workspaceId,
        mindId: MIND,
        request: input.request,
        responseNonce: input.responseNonce,
        evaluatedAt: input.evaluatedAt,
        authorityHead: HEAD,
        snapshot,
        conflictContext: null,
        publicEvidence: null,
      }),
  );
  const confirm = vi.fn(
    (input: {
      readonly current: MindsTaskPreparationPreview;
      readonly confirmationToken: string;
      readonly renderedContextSha256: string;
    }) => {
      const presentation = buildMindsTaskConfirmationPresentation({
        current: input.current,
        safetyPolicy: policy,
      });
      expect(input.renderedContextSha256).toBe(
        sha256CanonicalJson(presentation),
      );
      const actionId = presentation.identities.actionId;
      const preparation = ConfirmedMindsTaskPreparationSchema.parse({
        protocol: 'continuum.confirmed-minds-task-preparation.v1',
        preparationId: presentation.identities.preparationId,
        actionId,
        taskId: actionId,
        requestId: input.current.requestId,
        workspaceId: input.current.workspaceId,
        mindId: input.current.mindId,
        transportTask: input.current.transportTask,
        taskVariant: input.current.taskVariant,
        executionMode: 'minds_paid',
        alias: input.current.alias,
        selectedMemoryBindings: [...input.current.selectedMemoryBindings],
        canonicalProviderRequest: input.current.canonicalProviderRequest,
        payloadSha256: input.current.payloadSha256,
        prepareRequestSha256: input.current.prepareRequestSha256,
        requestSha256: input.current.requestSha256,
        renderedManifestSha256: input.renderedContextSha256,
        confirmationTokenSha256: `sha256:${sha256Utf8(input.confirmationToken)}`,
        authorityHead: input.current.authorityHead,
        responseNonceSha256: input.current.responseNonceSha256,
        confirmedBy: OWNER,
        confirmedAt: new Date(now).toISOString(),
        sendBy: new Date(now + policy.maxSendDelayMs).toISOString(),
        safetyPolicy: policy,
        runtimeAuthorization: presentation.runtimeAuthorization,
      });
      committed.set(
        `${input.current.workspaceId}\u0000${input.current.requestId}`,
        preparation,
      );
      return {
        actionId,
        taskId: actionId,
        state: 'authorized' as const,
        disposition: 'committed' as const,
      };
    },
  );
  const service = new MindsTaskApiService({
    safetyPolicy: policy,
    assertAvailable: overrides.available ?? (() => undefined),
    getAuthorityHead: overrides.getAuthorityHead ?? (() => HEAD),
    prepare,
    confirm,
    findCommitted: (workspaceId, requestId) => {
      const preparation = committed.get(`${workspaceId}\u0000${requestId}`);
      return preparation === undefined
        ? null
        : {
            preparation,
            summary: {
              actionId: preparation.actionId,
              taskId: preparation.actionId,
              state: 'authorized' as const,
              disposition: 'already_committed' as const,
            },
          };
    },
    nowMs: () => now,
    randomConfirmationToken: () => tokenValues.shift() ?? TOKEN_C,
    randomResponseNonce: () => nonceValues.shift() ?? NONCE_C,
    ...(overrides.maxChallenges === undefined
      ? {}
      : { maxChallenges: overrides.maxChallenges }),
    ...(overrides.maxChallengesPerWorkspace === undefined
      ? {}
      : { maxChallengesPerWorkspace: overrides.maxChallengesPerWorkspace }),
    ...(overrides.maxChallengeBytes === undefined
      ? {}
      : { maxChallengeBytes: overrides.maxChallengeBytes }),
  });
  return {
    service,
    prepare,
    confirm,
    setNow: (value: number) => {
      now = value;
    },
  };
};

type Prepared = Awaited<ReturnType<MindsTaskApiService['prepare']>>;

const confirmBody = (prepared: Prepared) => ({
  confirmationToken: prepared.confirmationToken,
  requestId: prepared.requestId,
  prepareRequestSha256: prepared.prepareRequestSha256,
  requestSha256: prepared.requestSha256,
  payloadSha256: prepared.payloadSha256,
  renderedManifestSha256: prepared.renderedManifestSha256,
  authorityHead: prepared.authorityHead,
});

describe('Minds task API challenge service', () => {
  it('replays one active Prepare without new randomness or a second preparation', async () => {
    const { service, prepare } = harness();
    const first = await service.prepare(WORKSPACE, request());
    const replay = await service.prepare(WORKSPACE, request());

    expect(replay).toEqual(first);
    expect(prepare).toHaveBeenCalledOnce();
    expect(first.presentation.protocol).toBe(
      'continuum.minds-task-authorization-presentation.v1',
    );
    expect(first.renderedManifestSha256).toBe(
      sha256CanonicalJson(first.presentation),
    );
    expect(first.previewManifestSha256).not.toBe(
      first.renderedManifestSha256,
    );
    expect(service.activeChallengeCount()).toBe(1);
  });

  it('refuses to confirm after the authority head moved: no authorization, no send surface', async () => {
    // W3.1(4), the no-send leg: a memory approved or corrected between the
    // card's confirm-time Prepare and the owner's Confirm moves the workspace
    // authority head, and the stale confirmation must authorize nothing —
    // zero committed tasks, zero charge surface. (The post-authorization
    // drift leg — send happens, settlement demotes to a drifted draft only —
    // is pinned by the storage finalizer tests.)
    let head = HEAD;
    const { service, confirm } = harness({ getAuthorityHead: () => head });
    const prepared = await service.prepare(WORKSPACE, request());
    head = { sequence: 1, digest: `sha256:${'1'.repeat(64)}` };

    await expect(
      service.confirm(WORKSPACE, confirmBody(prepared)),
    ).rejects.toMatchObject({ status: 409, code: 'AUTHORITY_HEAD_CHANGED' });
    expect(confirm).not.toHaveBeenCalled();

    // The bearer is deliberately single-use even when revalidation fails:
    // replaying the stale confirmation cannot authorize anything either.
    await expect(
      service.confirm(WORKSPACE, confirmBody(prepared)),
    ).rejects.toMatchObject({ status: 410, code: 'CONFIRMATION_CHALLENGE_GONE' });
    expect(confirm).not.toHaveBeenCalled();
  });

  it('refuses request drift without replacing the original challenge', async () => {
    const { service, prepare } = harness();
    const first = await service.prepare(WORKSPACE, request());

    await expect(
      service.prepare(WORKSPACE, request(first.requestId, 'Changed private probe')),
    ).rejects.toMatchObject({
      status: 409,
      code: 'PREPARE_REQUEST_CONFLICT',
    });
    expect(prepare).toHaveBeenCalledOnce();
    expect(await service.prepare(WORKSPACE, request())).toEqual(first);
  });

  it('confirms once, supports an exact lost-response replay, and hides identity from another token', async () => {
    const { service, confirm } = harness();
    const prepared = await service.prepare(WORKSPACE, request());
    const first = await service.confirm(WORKSPACE, confirmBody(prepared));

    expect(first.actionId).toMatch(/^acn_/u);
    expect(first.taskId).toBe(first.actionId);
    expect(first.state).toBe('authorized');
    expect(confirm).toHaveBeenCalledOnce();
    expect(service.activeChallengeCount()).toBe(0);
    await expect(
      service.confirm(WORKSPACE, {
        ...confirmBody(prepared),
        confirmationToken: TOKEN_B,
      }),
    ).rejects.toMatchObject({
      status: 410,
      code: 'CONFIRMATION_CHALLENGE_GONE',
    });
    expect(
      await service.confirm(WORKSPACE, confirmBody(prepared)),
    ).toEqual({ ...first, disposition: 'already_committed' });
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('keeps a cross-workspace challenge private and consumes it only on expiry', async () => {
    const { service, confirm, setNow } = harness();
    const prepared = await service.prepare(WORKSPACE, request());

    await expect(
      service.confirm(OTHER_WORKSPACE, confirmBody(prepared)),
    ).rejects.toBeInstanceOf(MindsTaskApiError);
    expect(confirm).not.toHaveBeenCalled();
    expect(service.activeChallengeCount()).toBe(1);

    setNow(NOW_MS + 600_001);
    await expect(
      service.confirm(WORKSPACE, confirmBody(prepared)),
    ).rejects.toMatchObject({
      status: 410,
      code: 'CONFIRMATION_CHALLENGE_EXPIRED',
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(service.activeChallengeCount()).toBe(0);
  });

  it('enforces count capacity without eviction or generating a fifth identity', async () => {
    const { service, prepare } = harness({
      tokens: [TOKEN_A, TOKEN_B, TOKEN_C],
      nonces: [NONCE_A, NONCE_B, NONCE_C],
      maxChallengesPerWorkspace: 2,
      maxChallenges: 2,
    });
    await service.prepare(WORKSPACE, request(id('req', 31)));
    await service.prepare(WORKSPACE, request(id('req', 32)));
    await expect(
      service.prepare(WORKSPACE, request(id('req', 33))),
    ).rejects.toMatchObject({
      status: 503,
      code: 'CONFIRMATION_CAPACITY_REACHED',
    });
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(service.activeChallengeCount()).toBe(2);
  });

  it('fails closed after three token collisions', async () => {
    const { service, prepare } = harness({
      tokens: [TOKEN_A, TOKEN_A, TOKEN_A, TOKEN_A],
      nonces: [NONCE_A, NONCE_B, NONCE_C, NONCE_C],
    });
    await service.prepare(WORKSPACE, request(id('req', 41)));
    await expect(
      service.prepare(OTHER_WORKSPACE, request(id('req', 42))),
    ).rejects.toMatchObject({
      status: 503,
      code: 'CONFIRMATION_IDENTITY_UNAVAILABLE',
    });
    expect(prepare).toHaveBeenCalledOnce();
  });

  it('checks rollout availability before randomness, preparation, or challenge state', async () => {
    const unavailable = vi.fn(() => {
      throw new MindsTaskApiError(503, 'PAID_MINDS_DISABLED');
    });
    const { service, prepare } = harness({ available: unavailable });

    await expect(service.prepare(WORKSPACE, request())).rejects.toMatchObject({
      code: 'PAID_MINDS_DISABLED',
    });
    expect(unavailable).toHaveBeenCalledOnce();
    expect(prepare).not.toHaveBeenCalled();
    expect(service.activeChallengeCount()).toBe(0);
  });

  it('rejects unknown fields and clears all strong references on stop', async () => {
    const { service, confirm } = harness();
    await expect(
      service.prepare(WORKSPACE, { ...request(), callerPolicy: 'allow' }),
    ).rejects.toBeDefined();
    const prepared = await service.prepare(WORKSPACE, request());
    await expect(
      service.confirm(WORKSPACE, { ...confirmBody(prepared), sendBy: 'later' }),
    ).rejects.toBeDefined();
    expect(confirm).not.toHaveBeenCalled();
    expect(service.activeChallengeCount()).toBe(1);

    service.clear();
    expect(service.activeChallengeCount()).toBe(0);
    await expect(
      service.confirm(WORKSPACE, confirmBody(prepared)),
    ).rejects.toMatchObject({ status: 410 });
  });
});
