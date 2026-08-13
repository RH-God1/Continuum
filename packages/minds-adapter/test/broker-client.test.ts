import { describe, expect, it, vi } from 'vitest';

import { sha256CanonicalJson, sha256Utf8 } from '@continuum/memory-kernel';

import {
  BrokerMindsClient,
  MINDS_BROKER_EXECUTION_PROTOCOL,
  MindsApiError,
  type MindsBrokerInvocation,
  type MindsBrokerInvoker,
  type MindsInvocationTransportContext,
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
