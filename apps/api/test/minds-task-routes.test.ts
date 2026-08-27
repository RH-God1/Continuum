import { MindsTaskPreparationError } from '@continuum/controller';
import { describe, expect, it } from 'vitest';

import {
  MindsTaskRouteHandler,
  type MindsTaskRouteStore,
} from '../src/minds-task-routes.js';

const id = (prefix: string, n: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const WORKSPACE = id('wsp', 401);
const ACTION = id('acn', 402);
const OWNER = id('usr', 403);

/**
 * The route handler owns exactly the control semantics under test here, so
 * the store is a recorder: every method a task control or result read can
 * reach, and nothing else. Anything the handler calls that is not stubbed
 * throws, which is the point — an unexpected store call is a defect.
 */
const routeStore = (
  overrides: Partial<MindsTaskRouteStore>,
): MindsTaskRouteStore =>
  ({
    getMindsTaskProjection: () => ({ preparation: { actionId: ACTION } }),
    listOpenMindsTaskNotificationEnqueues: () => [],
    getMindsOperationalResultByActionId: () => null,
    getMindsTaskGroundedResultByActionId: () => null,
    getMindsTaskSimulationResultByActionId: () => null,
    ...overrides,
  }) as unknown as MindsTaskRouteStore;

const handler = (store: MindsTaskRouteStore): MindsTaskRouteHandler =>
  new MindsTaskRouteHandler({
    service: {} as never,
    store,
    operatorUserId: OWNER,
    listEgressCandidates: () => [],
    nowIso: () => '2026-08-15T12:00:00.000Z',
  });

describe('Minds task control routes', () => {
  it('asks for the in-flight check to be aborted when a pause commits', async () => {
    const result = await handler(
      routeStore({
        commitMindsTaskPause: () => ({ disposition: 'committed' as const }),
      }),
    ).handle(
      'POST',
      WORKSPACE,
      `/minds-tasks/${ACTION}/pause`,
      new URLSearchParams(),
      () => Promise.resolve({ requestId: id('req', 404) }),
    );

    expect(result).toMatchObject({
      status: 200,
      // Waking would only re-claim a task the store already skips; aborting
      // is what makes "stop checking on this machine" true for the cycle
      // that is running right now.
      wakeRunnerAfterResponse: false,
      abortRecoveryForActionId: ACTION,
    });
  });

  it('does not abort anything when the pause was already durable', async () => {
    const result = await handler(
      routeStore({
        commitMindsTaskPause: () => ({
          disposition: 'already_committed' as const,
        }),
      }),
    ).handle(
      'POST',
      WORKSPACE,
      `/minds-tasks/${ACTION}/pause`,
      new URLSearchParams(),
      () => Promise.resolve({ requestId: id('req', 405) }),
    );

    expect(result).toMatchObject({ abortRecoveryForActionId: null });
  });

  it('never aborts on resume or check-once', async () => {
    for (const [operation, method] of [
      ['resume', 'commitMindsTaskResume'],
      ['check-once', 'commitMindsTaskCheckOnce'],
    ] as const) {
      const result = await handler(
        routeStore({
          [method]: () => ({ disposition: 'committed' as const }),
        } as Partial<MindsTaskRouteStore>),
      ).handle(
        'POST',
        WORKSPACE,
        `/minds-tasks/${ACTION}/${operation}`,
        new URLSearchParams(),
        () => Promise.resolve({ requestId: id('req', 406) }),
      );
      expect(result).toMatchObject({
        wakeRunnerAfterResponse: true,
        abortRecoveryForActionId: null,
      });
    }
  });

  it('has no POST at all on the result route', async () => {
    // The control ternary ends in check-once, so an operation without its own
    // branch would fall through to a durable write, a Runner wake and
    // provider traffic — from a route documented as a read.
    let committed = 0;
    const result = await handler(
      routeStore({
        commitMindsTaskCheckOnce: () => {
          committed += 1;
          return { disposition: 'committed' as const };
        },
      }),
    ).handle(
      'POST',
      WORKSPACE,
      `/minds-tasks/${ACTION}/result`,
      new URLSearchParams(),
      () => Promise.resolve({ requestId: id('req', 408) }),
    );

    expect(result).toBeNull();
    expect(committed).toBe(0);
  });

  it('hands over a settled result and separates "no result" from "no task"', async () => {
    const record = {
      protocol: 'continuum.minds-operational-result.v1',
      resultId: id('mor', 407),
      actionId: ACTION,
      resultKind: 'non_authoritative_output',
      authorityEffect: 'none',
      result: { reply: 'the bytes the owner paid for' },
    };
    const withResult = await handler(
      routeStore({
        getMindsOperationalResultByActionId: () => ({
          resultSequence: 1,
          record,
        }),
      }),
    ).handle(
      'GET',
      WORKSPACE,
      `/minds-tasks/${ACTION}/result`,
      new URLSearchParams(),
      () => Promise.resolve(null),
    );
    expect(withResult).toMatchObject({
      status: 200,
      payload: { result: record, resultSequence: 1 },
    });

    // Both absences are refusals with distinct stable codes, never an empty
    // success: "this task has no result yet" is not "no such task".
    await expect(
      handler(routeStore({})).handle(
        'GET',
        WORKSPACE,
        `/minds-tasks/${ACTION}/result`,
        new URLSearchParams(),
        () => Promise.resolve(null),
      ),
    ).rejects.toMatchObject({ status: 404, code: 'MINDS_TASK_RESULT_NOT_FOUND' });

    await expect(
      handler(routeStore({ getMindsTaskProjection: () => null })).handle(
        'GET',
        WORKSPACE,
        `/minds-tasks/${ACTION}/result`,
        new URLSearchParams(),
        () => Promise.resolve(null),
      ),
    ).rejects.toMatchObject({ status: 404, code: 'MINDS_TASK_NOT_FOUND' });
  });

  it('hands over a grounded recall answer on the same route', async () => {
    // conversation.grounded_recall settles into grounded_receipts, so the
    // operational lookup is empty for it. Before this fallback the owner paid
    // for an answer that sat in answer_json with no reader anywhere in the
    // product, and this route answered MINDS_TASK_RESULT_NOT_FOUND.
    const record = {
      protocol: 'continuum.minds-task-grounded-result-view.v1',
      resultId: id('gcr', 408),
      actionId: ACTION,
      taskVariant: 'conversation.grounded_recall',
      resultKind: 'grounded_answer',
      authorityEffect: 'none',
      result: {
        protocol: 'continuum.grounded-answer.v1',
        answer: 'the grounded bytes the owner paid for',
      },
    };
    let operationalCalls = 0;
    const result = await handler(
      routeStore({
        getMindsOperationalResultByActionId: () => {
          operationalCalls += 1;
          return null;
        },
        getMindsTaskGroundedResultByActionId: () => ({
          resultSequence: 3,
          record,
        }),
      }),
    ).handle(
      'GET',
      WORKSPACE,
      `/minds-tasks/${ACTION}/result`,
      new URLSearchParams(),
      () => Promise.resolve(null),
    );

    expect(result).toMatchObject({
      status: 200,
      payload: { result: record, resultSequence: 3 },
      wakeRunnerAfterResponse: false,
    });
    // The operational table stays the first answer: the grounded read is a
    // fallback, not a replacement.
    expect(operationalCalls).toBe(1);
  });

  it('hands over a settled creation draft on the same route', async () => {
    // creation.continue_work settles into simulation_records; the W3
    // read-only actionId resolver hands the paid draft over on the same
    // route, after the operational and grounded lookups both miss.
    const record = {
      protocol: 'continuum.minds-task-simulation-result-view.v1',
      resultId: id('sim', 409),
      actionId: ACTION,
      taskVariant: 'creation.continue_work',
      resultKind: 'simulation',
      authorityEffect: 'none',
      result: {
        protocol: 'continuum.simulation-record.v1',
        provider: 'mind',
      },
    };
    let earlierLookups = 0;
    const result = await handler(
      routeStore({
        getMindsOperationalResultByActionId: () => {
          earlierLookups += 1;
          return null;
        },
        getMindsTaskGroundedResultByActionId: () => {
          earlierLookups += 1;
          return null;
        },
        getMindsTaskSimulationResultByActionId: () => ({
          resultSequence: 5,
          record,
        }),
      }),
    ).handle(
      'GET',
      WORKSPACE,
      `/minds-tasks/${ACTION}/result`,
      new URLSearchParams(),
      () => Promise.resolve(null),
    );

    expect(result).toMatchObject({
      status: 200,
      payload: { result: record, resultSequence: 5 },
      wakeRunnerAfterResponse: false,
    });
    expect(earlierLookups).toBe(2);
  });

  it('collapses driver internals to the generic refusal instead of leaking their code', async () => {
    // node:sqlite rejections carry code ERR_SQLITE_ERROR, which matched the
    // old SCREAMING_SNAKE naming convention and reached clients as if it were
    // a product refusal. Public codes are an allowlist, not a spelling rule.
    const driverError = Object.assign(
      new Error('FOREIGN KEY constraint failed'),
      { code: 'ERR_SQLITE_ERROR', errcode: 787 },
    );
    await expect(
      handler(
        routeStore({
          commitMindsTaskPause: () => {
            throw driverError;
          },
        }),
      ).handle(
        'POST',
        WORKSPACE,
        `/minds-tasks/${ACTION}/pause`,
        new URLSearchParams(),
        () => Promise.resolve({ requestId: id('req', 410) }),
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'MINDS_TASK_CONTROL_REJECTED',
    });
  });

  it('still surfaces an allowlisted preparation refusal by its own code', async () => {
    await expect(
      handler(
        routeStore({
          commitMindsTaskPause: () => {
            throw new MindsTaskPreparationError(
              'PREPARATION_VARIANT_CANNOT_SETTLE',
              'this variant mints a sourceEventId nothing writes',
            );
          },
        }),
      ).handle(
        'POST',
        WORKSPACE,
        `/minds-tasks/${ACTION}/pause`,
        new URLSearchParams(),
        () => Promise.resolve({ requestId: id('req', 411) }),
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'PREPARATION_VARIANT_CANNOT_SETTLE',
    });
  });

  it('never reaches the grounded fallback when an operational result exists', async () => {
    let groundedCalls = 0;
    await handler(
      routeStore({
        getMindsOperationalResultByActionId: () => ({
          resultSequence: 1,
          record: { resultId: id('mor', 409) },
        }),
        getMindsTaskGroundedResultByActionId: () => {
          groundedCalls += 1;
          return null;
        },
      }),
    ).handle(
      'GET',
      WORKSPACE,
      `/minds-tasks/${ACTION}/result`,
      new URLSearchParams(),
      () => Promise.resolve(null),
    );
    expect(groundedCalls).toBe(0);
  });
});

describe('Minds task discard route (Phase E, 2026-08-27)', () => {
  const REQUEST = id('req', 405);
  const discardHandler = (
    live: boolean,
    calls: string[],
  ): MindsTaskRouteHandler =>
    new MindsTaskRouteHandler({
      service: {
        findLive: (_workspaceId: string, requestId: string) => {
          calls.push(`findLive:${requestId}`);
          return live ? ({ requestId } as never) : null;
        },
        discard: (_workspaceId: string, requestId: string) => {
          calls.push(`discard:${requestId}`);
        },
      } as never,
      store: routeStore({}),
      operatorUserId: OWNER,
      listEgressCandidates: () => [],
      nowIso: () => '2026-08-27T07:00:00.000Z',
    });

  it('releases a live challenge with zero authority writes and never wakes the Runner', async () => {
    const calls: string[] = [];
    const result = await discardHandler(true, calls).handle(
      'POST',
      WORKSPACE,
      '/minds-tasks/discard',
      new URLSearchParams(),
      () => Promise.resolve({ requestId: REQUEST }),
    );
    expect(result).toMatchObject({
      status: 200,
      payload: { requestId: REQUEST, disposition: 'discarded', storageWrites: 0 },
      wakeRunnerAfterResponse: false,
    });
    expect(calls).toEqual([`findLive:${REQUEST}`, `discard:${REQUEST}`]);
  });

  it('reports not_live for an unknown, expired or already-confirmed request and touches nothing', async () => {
    const calls: string[] = [];
    const result = await discardHandler(false, calls).handle(
      'POST',
      WORKSPACE,
      '/minds-tasks/discard',
      new URLSearchParams(),
      () => Promise.resolve({ requestId: REQUEST }),
    );
    expect(result).toMatchObject({
      status: 200,
      payload: { requestId: REQUEST, disposition: 'not_live' },
    });
    expect(calls).toEqual([`findLive:${REQUEST}`]);
  });

  it('rejects a body that is not exactly { requestId }', async () => {
    const calls: string[] = [];
    await expect(
      discardHandler(true, calls).handle(
        'POST',
        WORKSPACE,
        '/minds-tasks/discard',
        new URLSearchParams(),
        () => Promise.resolve({ requestId: REQUEST, confirmationToken: 'x' }),
      ),
    ).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});
