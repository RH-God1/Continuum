/**
 * Bind Minds-adapter fixed operations to a native Secret Broker envelope.
 * This module owns no credential, route, HTTP method, or network client.
 */
import type { MindsBrokerExecutionAuthorization } from './broker-client.js';

export interface BrokerInvocationInput {
  readonly operation: string;
  readonly effect: 'read_only' | 'external_effect';
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly authorization?: MindsBrokerExecutionAuthorization;
  readonly signal?: AbortSignal;
}

export interface BrokerInvocationResult {
  readonly statusCode: number;
  readonly data: unknown;
}

export interface NativeBrokerResponse {
  readonly outcome: 'ok' | 'blocked' | 'failed';
  readonly statusCode: number | null;
  readonly result: unknown;
  readonly errorCode: string | null;
}

export type NativeBrokerCall = (
  action: 'channel.call' | 'channel.execute',
  parameters: Readonly<Record<string, unknown>>,
  options: Readonly<{
    socketPath: string;
    timeoutMs: number;
    signal?: AbortSignal;
  }>,
) => Promise<NativeBrokerResponse>;

export interface BrokerTransportErrorInput {
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

const exactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean => {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return (
    actual.length === expected.length &&
    actual.every((entry, index) => entry === expected[index])
  );
};

const failureCode = (value: unknown): string =>
  typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,95}$/u.test(value)
    ? `broker_${value.toLowerCase()}`
    : 'broker_failed';

const transportFailureCode = (error: unknown): string => {
  const raw = error instanceof Error ? error.message : '';
  if (!/^[A-Z][A-Z0-9_]{0,95}$/u.test(raw)) {
    return 'broker_transport_failed';
  }
  return raw.startsWith('BROKER_')
    ? raw.toLowerCase()
    : `broker_${raw.toLowerCase()}`;
};

const expectedEffect = (operation: string): string =>
  operation === 'message.send'
    ? 'metered'
    : operation === 'conversation.create'
      ? 'state_changing'
      : 'read_only';

export const createMindsBrokerInvoker = (options: {
  readonly callBroker: NativeBrokerCall;
  readonly socketPath: string;
  readonly createError: (input: BrokerTransportErrorInput) => Error;
  readonly timeoutMs?: number;
}): ((input: BrokerInvocationInput) => Promise<BrokerInvocationResult>) => {
  const timeoutMs = options.timeoutMs ?? 35_000;
  return async (invocation) => {
    const action =
      invocation.effect === 'read_only' ? 'channel.call' : 'channel.execute';
    let response: NativeBrokerResponse;
    try {
      response = await options.callBroker(
        action,
        {
          providerId: 'minds',
          operationId: invocation.operation,
          arguments: invocation.arguments,
          ...(invocation.authorization === undefined
            ? {}
            : { authorization: invocation.authorization }),
        },
        {
          socketPath: options.socketPath,
          timeoutMs,
          ...(invocation.signal === undefined
            ? {}
            : { signal: invocation.signal }),
        },
      );
    } catch (error) {
      const code = transportFailureCode(error);
      throw options.createError({
        status: 0,
        code,
        message: `Minds Broker transport failed (${code})`,
      });
    }
    if (response.outcome !== 'ok') {
      const code = failureCode(response.errorCode);
      throw options.createError({
        status: response.statusCode ?? 0,
        code,
        message: `Minds Broker operation failed (${code})`,
      });
    }
    if (
      response.statusCode === null ||
      response.statusCode < 200 ||
      response.statusCode > 299 ||
      typeof response.result !== 'object' ||
      response.result === null ||
      Array.isArray(response.result)
    ) {
      throw options.createError({
        status: response.statusCode ?? 0,
        code: 'broker_protocol_shape',
        message: 'Minds Broker returned an invalid success envelope',
      });
    }
    const result = response.result as Record<string, unknown>;
    if (
      !exactKeys(result, ['provider', 'operation', 'effect', 'data']) ||
      result['provider'] !== 'minds' ||
      result['operation'] !== invocation.operation ||
      result['effect'] !== expectedEffect(invocation.operation)
    ) {
      throw options.createError({
        status: response.statusCode,
        code: 'broker_protocol_binding',
        message: 'Minds Broker response was not bound to the requested operation',
      });
    }
    return { statusCode: response.statusCode, data: result['data'] };
  };
};
