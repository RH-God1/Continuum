import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createMindsBrokerInvoker,
  type NativeBrokerCall,
} from '../packages/minds-adapter/src/broker-invoker.ts';
import type { MindsBrokerExecutionAuthorization } from '../packages/minds-adapter/src/broker-client.ts';

class TransportError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(input: { status: number; code: string; message: string }) {
    super(input.message);
    this.status = input.status;
    this.code = input.code;
  }
}

const make = (callBroker: NativeBrokerCall) =>
  createMindsBrokerInvoker({
    callBroker,
    socketPath: '/private/tmp/continuum-broker.sock',
    createError: (input) => new TransportError(input),
  });

test('Minds Broker invoker separates read and admitted-effect lanes', async () => {
  const seen: Parameters<NativeBrokerCall>[] = [];
  const callBroker: NativeBrokerCall = async (...input) => {
    seen.push(input);
    const operation = String(input[1]['operationId']);
    return {
      outcome: 'ok',
      statusCode: 200,
      errorCode: null,
      result: {
        provider: 'minds',
        operation,
        effect: operation === 'message.send' ? 'metered' : 'read_only',
        data: { accepted: true },
      },
    };
  };
  const invoke = make(callBroker);
  const signal = new AbortController().signal;

  await invoke({
    operation: 'balance',
    effect: 'read_only',
    arguments: { mindId: 'mind' },
    signal,
  });
  const authorization = {
    protocol: 'continuum.minds-broker-execution.v2',
    actionId: 'acn_00000000-0000-4000-8000-000000000004',
    preparationId: 'mtp_00000000-0000-4000-8000-000000000005',
    interactionId: 'min_00000000-0000-4000-8000-000000000001',
    workspaceId: 'wsp_00000000-0000-4000-8000-000000000002',
    task: 'explanation',
    requestSha256: `sha256:${'1'.repeat(64)}`,
    egressPayloadSha256: `sha256:${'2'.repeat(64)}`,
    argumentsSha256: `sha256:${'3'.repeat(64)}`,
    approvedBy: 'usr_00000000-0000-4000-8000-000000000003',
    approvedAt: '2026-08-11T12:00:00.000Z',
    expiresAt: '2026-08-11T12:05:00.000Z',
  } satisfies MindsBrokerExecutionAuthorization;
  await invoke({
    operation: 'message.send',
    effect: 'external_effect',
    arguments: { alias: 'alias', messageText: 'hello' },
    authorization,
  });

  assert.deepEqual(seen[0], [
    'channel.call',
    {
      providerId: 'minds',
      operationId: 'balance',
      arguments: { mindId: 'mind' },
    },
    {
      socketPath: '/private/tmp/continuum-broker.sock',
      timeoutMs: 35_000,
      signal,
    },
  ]);
  assert.deepEqual(seen[1], [
    'channel.execute',
    {
      providerId: 'minds',
      operationId: 'message.send',
      arguments: { alias: 'alias', messageText: 'hello' },
      authorization,
    },
    // The execute lane carries the owner-presence deadline: the native
    // daemon may wait up to 120 s for Touch ID before its 20 s upstream
    // call, and the 2026-08-15 delivery showed 35 s forcing an avoidable
    // unknown→recovery round trip (LIMITATIONS 158). Reads stay at 35 s.
    { socketPath: '/private/tmp/continuum-broker.sock', timeoutMs: 150_000 },
  ]);
});

test('Minds Broker invoker rejects outcome, shape, and operation binding drift', async () => {
  const cases = [
    {
      response: {
        outcome: 'blocked' as const,
        statusCode: null,
        result: {},
        errorCode: 'INVALID_EXECUTION_AUTHORIZATION',
      },
      code: 'broker_invalid_execution_authorization',
    },
    {
      response: {
        outcome: 'ok' as const,
        statusCode: null,
        result: {},
        errorCode: null,
      },
      code: 'broker_protocol_shape',
    },
    {
      response: {
        outcome: 'ok' as const,
        statusCode: 200,
        result: {
          provider: 'minds',
          operation: 'get',
          effect: 'read_only',
          data: {},
        },
        errorCode: null,
      },
      code: 'broker_protocol_binding',
    },
  ];
  for (const item of cases) {
    const invoke = make(async () => item.response);
    await assert.rejects(
      invoke({ operation: 'list', effect: 'read_only', arguments: {} }),
      (error: unknown) =>
        error instanceof TransportError && error.code === item.code,
    );
  }

  await assert.rejects(
    make(async () => {
      throw new Error('BROKER_UNAVAILABLE');
    })({ operation: 'list', effect: 'read_only', arguments: {} }),
    (error: unknown) =>
      error instanceof TransportError &&
      error.status === 0 &&
      error.code === 'broker_unavailable' &&
      !('cause' in error),
  );
});
