import { describe, expect, it, vi } from 'vitest';

import { sha256CanonicalJson, sha256Utf8 } from '@continuum/memory-kernel';

import {
  BrokerMindsClient,
  MINDS_BROKER_EXECUTION_PROTOCOL,
  MindsApiError,
  createMindsBrokerInvoker,
  type MindsBrokerInvocation,
  type MindsBrokerInvoker,
  type MindsInvocationTransportContext,
  type NativeBrokerResponse,
} from '../src/index.js';

const WORKSPACE_ID = 'wsp_00000000-0000-4000-8000-000000000001';
const INTERACTION_ID = 'min_00000000-0000-4000-8000-000000000002';
const USER_ID = 'usr_00000000-0000-4000-8000-000000000003';
const ACTION_ID = 'acn_00000000-0000-4000-8000-000000000004';
const PREPARATION_ID = 'mtp_00000000-0000-4000-8000-000000000005';
const MIND_ID = '11111111-1111-4111-8111-111111111111';
const ALIAS = 'ctm-0123456789abcdef0123-probe';
const MESSAGE = '{"probe":true}';

const context = (): MindsInvocationTransportContext => ({
  actionId: ACTION_ID,
  preparationId: PREPARATION_ID,
  interactionId: INTERACTION_ID,
  workspaceId: WORKSPACE_ID,
  task: 'probe',
  requestSha256: `sha256:${sha256Utf8(MESSAGE)}`,
  egressApproval: {
    protocol: 'continuum.minds-egress-approval.v1',
    workspaceId: WORKSPACE_ID,
    task: 'probe',
    payloadSha256: `sha256:${'2'.repeat(64)}`,
    approvedBy: USER_ID,
    approvedAt: '2026-08-11T10:00:00.000Z',
    expiresAt: '2026-08-11T10:05:00.000Z',
  },
});

const result = (data: unknown, statusCode = 200) => ({ statusCode, data });

describe('BrokerMindsClient', () => {
  it('keeps ordinary reads on the read-only lane without authorization', async () => {
    const calls: MindsBrokerInvocation[] = [];
    const invoke: MindsBrokerInvoker = async (call) => {
      calls.push(call);
      return result([{ mindId: MIND_ID, isEnabled: true }]);
    };
    const client = new BrokerMindsClient({ invoke });

    await expect(client.listMinds()).resolves.toEqual([
      { mindId: MIND_ID, isEnabled: true },
    ]);
    expect(calls).toEqual([
      {
        operation: 'list',
        effect: 'read_only',
        arguments: {},
      },
    ]);
  });

  it('refuses external effects before an invocation context exists', async () => {
    const invoke = vi.fn<MindsBrokerInvoker>();
    const client = new BrokerMindsClient({ invoke });

    await expect(client.ensureConversation(ALIAS, MIND_ID)).rejects.toMatchObject({
      code: 'broker_authorization_missing',
      status: 0,
    });
    await expect(
      client.sendMessage({ alias: ALIAS, messageText: MESSAGE }),
    ).rejects.toMatchObject({
      code: 'broker_authorization_missing',
      status: 0,
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('binds each fixed external effect to the exact admitted invocation', async () => {
    const calls: MindsBrokerInvocation[] = [];
    const invoke: MindsBrokerInvoker = async (call) => {
      calls.push(call);
      if (call.operation === 'conversation.create') {
        return result({ conversationId: 'cnv_1', alias: ALIAS, mindId: MIND_ID });
      }
      return result({ accepted: true, subject: '#moca#' });
    };
    const client = new BrokerMindsClient({ invoke }).forInvocation(context());

    await expect(client.ensureConversation(ALIAS, MIND_ID)).resolves.toMatchObject({
      conversationId: 'cnv_1',
      mindId: MIND_ID,
    });
    await expect(
      client.sendMessage({ alias: ALIAS, messageText: MESSAGE }),
    ).resolves.toEqual({ accepted: true });

    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.effect).toBe('external_effect');
      expect(call.authorization).toMatchObject({
        protocol: MINDS_BROKER_EXECUTION_PROTOCOL,
        actionId: ACTION_ID,
        preparationId: PREPARATION_ID,
        interactionId: INTERACTION_ID,
        workspaceId: WORKSPACE_ID,
        task: 'probe',
        requestSha256: `sha256:${sha256Utf8(MESSAGE)}`,
        egressPayloadSha256: `sha256:${'2'.repeat(64)}`,
        approvedBy: USER_ID,
      });
      expect(call.authorization?.argumentsSha256).toBe(
        sha256CanonicalJson(call.arguments as never),
      );
    }
  });

  it('refuses a legacy invocation context before opening the external-effect lane', async () => {
    const invoke = vi.fn<MindsBrokerInvoker>();
    const durable = context();
    const { actionId: _actionId, preparationId: _preparationId, ...legacy } = durable;
    const client = new BrokerMindsClient({ invoke }).forInvocation(legacy);

    await expect(client.ensureConversation(ALIAS, MIND_ID)).rejects.toMatchObject({
      code: 'broker_durable_authorization_required',
      status: 0,
    });
    await expect(
      client.sendMessage({ alias: ALIAS, messageText: MESSAGE }),
    ).rejects.toMatchObject({
      code: 'broker_durable_authorization_required',
      status: 0,
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('rejects message bytes that differ from the admitted request digest', async () => {
    const invoke = vi.fn<MindsBrokerInvoker>();
    const client = new BrokerMindsClient({ invoke }).forInvocation(context());

    await expect(
      client.sendMessage({ alias: ALIAS, messageText: 'tampered' }),
    ).rejects.toMatchObject({ code: 'broker_request_binding', status: 0 });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('recovers an idempotent conversation conflict and rejects alias drift', async () => {
    const invoke: MindsBrokerInvoker = async (call) => {
      if (call.operation === 'conversation.create') {
        throw new MindsApiError({ status: 409, code: 'conflict', message: 'conflict' });
      }
      return result({
        conversationId: 'cnv_existing',
        alias: ALIAS,
        mindId: '22222222-2222-4222-8222-222222222222',
      });
    };
    const client = new BrokerMindsClient({ invoke }).forInvocation(context());

    await expect(client.ensureConversation(ALIAS, MIND_ID)).rejects.toMatchObject({
      code: 'alias_mind_mismatch',
      status: 409,
    });
  });

  it('attempts a non-idempotent Broker message exactly once on conflict', async () => {
    const sleeps: number[] = [];
    const signal = new AbortController().signal;
    const calls: MindsBrokerInvocation[] = [];
    const invoke: MindsBrokerInvoker = async (call) => {
      calls.push(call);
      throw new MindsApiError({ status: 409, code: 'conflict', message: 'conflict' });
    };
    const client = new BrokerMindsClient({
      invoke,
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
      },
    }).forInvocation(context());

    await expect(
      client.sendMessage({ alias: ALIAS, messageText: MESSAGE, signal }),
    ).rejects.toMatchObject({ code: 'conflict', status: 409 });
    expect(calls).toHaveLength(1);
    expect(calls.every((call) => call.signal === signal)).toBe(true);
    expect(sleeps).toEqual([]);
  });

  it('polls history through the read-only lane until a fresh Mind reply arrives', async () => {
    let now = 0;
    let reads = 0;
    const invoke: MindsBrokerInvoker = async (call) => {
      expect(call.effect).toBe('read_only');
      reads += 1;
      return result(
        reads === 1
          ? []
          : [
              {
                fingerprint: 'fp-2',
                alias: ALIAS,
                messageText: '{"ok":true}',
                senderType: 0,
                senderId: MIND_ID,
              },
            ],
      );
    };
    const client = new BrokerMindsClient({
      invoke,
      now: () => now,
      sleep: async (milliseconds) => {
        now += milliseconds;
      },
    });

    await expect(
      client.waitForReply({
        alias: ALIAS,
        timeoutMs: 10_000,
        sentMessageText: MESSAGE,
        afterFingerprint: 'fp-1',
      }),
    ).resolves.toMatchObject({
      timedOut: false,
      reply: { fingerprint: 'fp-2', senderId: MIND_ID },
    });
    expect(reads).toBe(2);
  });

  it('retries a transient poll failure inside the wait budget instead of aborting the paid wait', async () => {
    // Live 2026-08-11: one transport-failed history GET aborted the in-band
    // wait 17 seconds before the paid reply landed. The wait must absorb it.
    let now = 0;
    let reads = 0;
    const invoke: MindsBrokerInvoker = async () => {
      reads += 1;
      if (reads === 1) {
        throw new MindsApiError({
          status: 0,
          code: 'broker_transport_failed',
          message: 'Minds Broker transport failed (broker_transport_failed)',
        });
      }
      return result([
        {
          fingerprint: 'fp-2',
          alias: ALIAS,
          messageText: '{"ok":true}',
          senderType: 0,
          senderId: MIND_ID,
        },
      ]);
    };
    const client = new BrokerMindsClient({
      invoke,
      now: () => now,
      sleep: async (milliseconds) => {
        now += milliseconds;
      },
    });

    await expect(
      client.waitForReply({
        alias: ALIAS,
        timeoutMs: 30_000,
        sentMessageText: MESSAGE,
        afterFingerprint: 'fp-1',
      }),
    ).resolves.toMatchObject({
      timedOut: false,
      reply: { fingerprint: 'fp-2', senderId: MIND_ID },
    });
    expect(reads).toBe(2);
  });

  it('bounds post-deadline poll retries and then surfaces the transport failure', async () => {
    let now = 0;
    let reads = 0;
    const invoke: MindsBrokerInvoker = async () => {
      reads += 1;
      throw new MindsApiError({
        status: 0,
        code: 'broker_transport_failed',
        message: 'Minds Broker transport failed (broker_transport_failed)',
      });
    };
    const client = new BrokerMindsClient({
      invoke,
      now: () => now,
      sleep: async (milliseconds) => {
        now += milliseconds;
      },
    });

    await expect(
      client.waitForReply({ alias: ALIAS, timeoutMs: 4_000 }),
    ).rejects.toMatchObject({ code: 'broker_transport_failed', status: 0 });
    // One in-budget failure, then exactly WAIT_FINAL_PASS_ATTEMPTS
    // post-deadline attempts before the failure becomes the outcome.
    expect(reads).toBe(4);
  });

  it('surfaces a failing poll immediately once the operator aborts', async () => {
    const controller = new AbortController();
    let reads = 0;
    const invoke: MindsBrokerInvoker = async () => {
      reads += 1;
      controller.abort();
      throw new MindsApiError({
        status: 0,
        code: 'broker_transport_failed',
        message: 'Minds Broker transport failed (broker_transport_failed)',
      });
    };
    const client = new BrokerMindsClient({ invoke });

    await expect(
      client.waitForReply({
        alias: ALIAS,
        timeoutMs: 30_000,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'broker_transport_failed' });
    expect(reads).toBe(1);
  });

  it('never spins on a deterministic protocol verdict that a re-read cannot change', async () => {
    // A response DID arrive and was rejected on its shape. Retrying cannot
    // change that verdict, so it must surface at once rather than consume
    // the whole paid wait window.
    let reads = 0;
    const invoke: MindsBrokerInvoker = async () => {
      reads += 1;
      return result({ notAnArray: true });
    };
    const client = new BrokerMindsClient({ invoke });

    await expect(
      client.waitForReply({ alias: ALIAS, timeoutMs: 300_000 }),
    ).rejects.toMatchObject({ code: 'protocol_shape', status: 200 });
    expect(reads).toBe(1);
  });

  it('never swallows an untyped poll error', async () => {
    let reads = 0;
    const invoke: MindsBrokerInvoker = async () => {
      reads += 1;
      throw new Error('local bug, not a transport condition');
    };
    const client = new BrokerMindsClient({ invoke });

    await expect(
      client.waitForReply({ alias: ALIAS, timeoutMs: 30_000 }),
    ).rejects.toThrow('local bug, not a transport condition');
    expect(reads).toBe(1);
  });

  it('fails closed on malformed Mind detail and pre-aborted reads', async () => {
    const malformed = new BrokerMindsClient({
      invoke: async () => result({ isEnabled: true }),
    });
    await expect(malformed.getMind(MIND_ID)).rejects.toMatchObject({
      code: 'protocol_shape',
      status: 200,
    });

    const controller = new AbortController();
    controller.abort();
    const invoke = vi.fn<MindsBrokerInvoker>();
    const abortedClient = new BrokerMindsClient({ invoke });
    await expect(abortedClient.listMinds(controller.signal)).rejects.toMatchObject({
      code: 'aborted',
      status: 0,
    });
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('createMindsBrokerInvoker upstream error contract', () => {
  const invokerFor = (envelope: NativeBrokerResponse) =>
    createMindsBrokerInvoker({
      callBroker: async () => envelope,
      socketPath: '/tmp/never-used.sock',
      createError: (input) => new MindsApiError(input),
    });

  const historyRead = {
    operation: 'history',
    effect: 'read_only',
    arguments: { alias: ALIAS, limit: 200 },
  } as const;

  it('normalizes the Broker upstream 404 into the one canonical not_found contract', async () => {
    // The daemon discards the upstream body and reports only
    // UPSTREAM_HTTP_404; consumers (the Runner's fresh-conversation
    // tolerance) branch on {status: 404, code: 'not_found'} exactly. The old
    // broker_upstream_http_404 mapping expired the first live canary with
    // zero started attempts (2026-08-14).
    await expect(
      invokerFor({
        outcome: 'failed',
        statusCode: 404,
        result: {},
        errorCode: 'UPSTREAM_HTTP_404',
      })(historyRead),
    ).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });

  it('normalizes every status-unambiguous upstream failure and no others', async () => {
    const expectations: readonly (readonly [number, string])[] = [
      [401, 'unauthorized'],
      [403, 'forbidden'],
      [409, 'conflict'],
      [429, 'rate_limit'],
      [500, 'broker_upstream_http_500'],
      [502, 'broker_upstream_http_502'],
    ];
    for (const [status, code] of expectations) {
      await expect(
        invokerFor({
          outcome: 'failed',
          statusCode: status,
          result: {},
          errorCode: `UPSTREAM_HTTP_${String(status)}`,
        })(historyRead),
      ).rejects.toMatchObject({ status, code });
    }
  });

  it('keeps broker-internal refusals as distinct broker_* codes with their status', async () => {
    await expect(
      invokerFor({
        outcome: 'failed',
        statusCode: null,
        result: {},
        errorCode: 'BROKER_INTERNAL_ERROR',
      })(historyRead),
    ).rejects.toMatchObject({ status: 0, code: 'broker_broker_internal_error' });
  });
});

describe('createMindsBrokerInvoker lane deadlines', () => {
  const capturingInvoker = (timeoutMs?: number) => {
    const seen: number[] = [];
    const invoke = createMindsBrokerInvoker({
      callBroker: async (_action, parameters, options) => {
        seen.push(options.timeoutMs as number);
        const operationId = (parameters as { readonly operationId: string })
          .operationId;
        return {
          outcome: 'ok',
          statusCode: 200,
          errorCode: null,
          result: {
            provider: 'minds',
            operation: operationId,
            effect:
              operationId === 'message.send'
                ? 'metered'
                : operationId === 'conversation.create'
                  ? 'state_changing'
                  : 'read_only',
            data: {},
          },
        } satisfies NativeBrokerResponse;
      },
      socketPath: '/tmp/never-used.sock',
      createError: (input) => new MindsApiError(input),
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });
    return { invoke, seen };
  };

  it('gives the execute lane the owner-presence deadline and keeps reads short', async () => {
    // The native daemon may wait up to 120 s for owner presence before its
    // 20 s upstream call starts; a 35 s invoker deadline on message.send
    // turned the first delivered canary into an avoidable
    // COMPLETION_UNKNOWN → recovery round trip (2026-08-15).
    const { invoke, seen } = capturingInvoker();
    await invoke({
      operation: 'history',
      effect: 'read_only',
      arguments: {},
    });
    await invoke({
      operation: 'message.send',
      effect: 'external_effect',
      arguments: {},
    });
    await invoke({
      operation: 'conversation.create',
      effect: 'external_effect',
      arguments: {},
    });
    expect(seen).toEqual([35_000, 150_000, 150_000]);
  });

  it('lets an explicit timeout option bound every lane for tests and callers', async () => {
    const { invoke, seen } = capturingInvoker(1_000);
    await invoke({
      operation: 'history',
      effect: 'read_only',
      arguments: {},
    });
    await invoke({
      operation: 'message.send',
      effect: 'external_effect',
      arguments: {},
    });
    expect(seen).toEqual([1_000, 1_000]);
  });
});
