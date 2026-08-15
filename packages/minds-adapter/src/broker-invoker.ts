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

/**
 * The Broker reports an upstream provider failure only as
 * `UPSTREAM_HTTP_<status>` (the body never crosses the socket). Consumers
 * branch on the ONE canonical Minds error contract that the direct HTTP
 * client already emits, so the status-unambiguous subset is normalized here;
 * every other code stays a distinct `broker_*` value. Without this mapping a
 * fresh conversation's benign history 404 reads as PREFLIGHT_UNAVAILABLE and
 * a confirmed task burns its whole send window retrying (observed live
 * 2026-08-14: dispatch_expired with zero started attempts).
 */
const CANONICAL_UPSTREAM_STATUS_CODES: Readonly<Record<number, string>> =
  Object.freeze({
    401: 'unauthorized',
    403: 'forbidden',
    404: 'not_found',
    409: 'conflict',
    429: 'rate_limit',
  });

const failureCode = (value: unknown): string => {
  if (typeof value !== 'string') return 'broker_failed';
  const upstream = /^UPSTREAM_HTTP_([0-9]{3})$/u.exec(value);
  if (upstream !== null) {
    return (
      CANONICAL_UPSTREAM_STATUS_CODES[Number(upstream[1])] ??
      `broker_${value.toLowerCase()}`
    );
  }
  return /^[A-Z][A-Z0-9_]{0,95}$/u.test(value)
    ? `broker_${value.toLowerCase()}`
    : 'broker_failed';
};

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
  const readTimeoutMs = options.timeoutMs ?? 35_000;
  // The execute lane (message.send / conversation.create) can legitimately
  // take far longer than a read: the native daemon waits up to 120 s for
  // owner presence (SecretBroker.swift maximumOwnerPresenceWaitSeconds)
  // before its 20 s upstream HTTP call even starts. The 2026-08-15 canary's
  // send resolved 90 s after STARTED while this invoker had given up at
  // 35 s, forcing an avoidable COMPLETION_UNKNOWN → recovery round trip.
  // An explicit timeoutMs option still bounds every lane (tests rely on it).
  const executeTimeoutMs = options.timeoutMs ?? 150_000;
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
          timeoutMs:
            invocation.effect === 'read_only'
              ? readTimeoutMs
              : executeTimeoutMs,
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
