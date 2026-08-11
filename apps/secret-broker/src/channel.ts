import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { createConnection } from 'node:net';
import { TextDecoder } from 'node:util';

export const BROKER_PROTOCOL = 'continuum.secret-channel.v2' as const;
export const BROKER_ACTIONS = Object.freeze([
  'channel.status',
  'channel.call',
  'channel.execute',
] as const);
const BROKER_REQUEST_BYTE_LIMIT = 32 * 1024;
const BROKER_CLIENT_TIMEOUT_LIMIT_MS = 5 * 60 * 1_000;
const BROKER_CLIENT_RESPONSE_LIMIT = 16 * 1024 * 1024;
const BROKER_REDACTION_DEPTH_LIMIT = 128;
const BROKER_REDACTION_NODE_LIMIT = 65_536;

export type BrokerAction = (typeof BROKER_ACTIONS)[number];

export interface BrokerRequest {
  readonly protocol: typeof BROKER_PROTOCOL;
  readonly requestId: string;
  readonly operation: BrokerAction;
  readonly parameters: Readonly<Record<string, unknown>>;
}

export interface BrokerResponse {
  readonly protocol: typeof BROKER_PROTOCOL;
  readonly requestId: string;
  readonly operation: BrokerAction;
  readonly outcome: 'ok' | 'blocked' | 'failed';
  readonly keychainAccessed: boolean;
  readonly keyExposed: false;
  readonly statusCode: number | null;
  readonly result: unknown;
  readonly errorCode: string | null;
}

export const DEFAULT_BROKER_SOCKET = join(
  homedir(),
  'Library',
  'Application Support',
  'ContinuumSecretBroker',
  'run',
  'broker.sock',
);

export interface BrokerClientOptions {
  readonly socketPath?: string;
  readonly timeoutMs?: number;
  readonly maxResponseBytes?: number;
  readonly signal?: AbortSignal;
}

const sensitiveField =
  /(?:authorization|api[_-]?key|token|secret|password|cookie|credential)/iu;
// Anchored to the base64url JSON-header prefix every real JWT starts with
// ("eyJ" = '{"'). The earlier three-dotted-segments shape also matched plain
// dotted identifiers (e.g. Trust Lens evidence ids such as
// `capability.communicate.opaque_action_broker`) and corrupted faithfully
// returned history content, which broke request-hash attribution and history
// recovery. Exact-Key removal in the native broker remains the primary
// guarantee; this heuristic only has to catch token-shaped strings.
const jwtLike = /\beyJ[A-Za-z0-9_-]{7,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/gu;
const identifier = /^[a-z][a-z0-9._-]{0,63}$/u;

const asRecord = (value: unknown): Readonly<Record<string, unknown>> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('INVALID_TOOL_ARGUMENTS');
  }
  return value as Readonly<Record<string, unknown>>;
};

const hasExactKeys = (
  record: Readonly<Record<string, unknown>>,
  expected: readonly string[],
): boolean => {
  const actual = Object.keys(record).sort();
  const wanted = [...expected].sort();
  return actual.length === expected.length &&
    actual.every((value, index) => value === wanted[index]);
};

const requiredIdentifier = (
  record: Readonly<Record<string, unknown>>,
  name: string,
): string => {
  const value = record[name];
  if (typeof value !== 'string' || !identifier.test(value)) {
    throw new Error('INVALID_TOOL_ARGUMENTS');
  }
  return value;
};

const createBrokerRequest = (
  operation: BrokerAction,
  parameters: Readonly<Record<string, unknown>> = {},
): BrokerRequest =>
  Object.freeze({
    protocol: BROKER_PROTOCOL,
    requestId: `scr_${randomUUID()}`,
    operation,
    parameters: Object.freeze({ ...parameters }),
  });

/**
 * Defense in depth for a compromised or drifting native broker. The broker
 * removes the exact Key before writing to the socket; this layer removes
 * credential-named fields and JWT-shaped strings without ever knowing a Key.
 */
const redactBrokerValue = (
  value: unknown,
  depth: number,
  budget: { nodes: number },
  active: WeakSet<object>,
): unknown => {
  budget.nodes += 1;
  if (
    depth > BROKER_REDACTION_DEPTH_LIMIT ||
    budget.nodes > BROKER_REDACTION_NODE_LIMIT
  ) {
    throw new Error('BROKER_PAYLOAD_TOO_COMPLEX');
  }
  if (typeof value === 'string') {
    return value.replace(jwtLike, '[REDACTED_CREDENTIAL]');
  }
  if (Array.isArray(value)) {
    if (active.has(value)) throw new Error('BROKER_PAYLOAD_CYCLE');
    active.add(value);
    const result = value.map((entry) =>
      redactBrokerValue(entry, depth + 1, budget, active),
    );
    active.delete(value);
    return result;
  }
  if (typeof value !== 'object' || value === null) return value;
  if (active.has(value)) throw new Error('BROKER_PAYLOAD_CYCLE');
  active.add(value);
  const redacted: Record<string, unknown> = Object.create(null) as Record<
    string,
    unknown
  >;
  for (const [key, entry] of Object.entries(value)) {
    const safeKey = key.replace(jwtLike, '[REDACTED_CREDENTIAL]');
    redacted[safeKey] = sensitiveField.test(key)
      ? '[REDACTED_CREDENTIAL_FIELD]'
      : redactBrokerValue(entry, depth + 1, budget, active);
  }
  active.delete(value);
  return redacted;
};

export const redactBrokerPayload = (value: unknown): unknown =>
  redactBrokerValue(value, 0, { nodes: 0 }, new WeakSet<object>());

const parseBrokerResponse = (
  request: BrokerRequest,
  raw: unknown,
): BrokerResponse => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('BROKER_PROTOCOL_SHAPE');
  }
  const shaped = raw as Record<string, unknown>;
  const outcome = shaped['outcome'];
  const statusCode = shaped['statusCode'];
  const errorCode = shaped['errorCode'];
  if (
    !hasExactKeys(shaped, [
      'errorCode',
      'keyExposed',
      'keychainAccessed',
      'operation',
      'outcome',
      'protocol',
      'requestId',
      'result',
      'statusCode',
    ]) ||
    shaped['protocol'] !== BROKER_PROTOCOL ||
    shaped['requestId'] !== request.requestId ||
    shaped['operation'] !== request.operation ||
    shaped['keyExposed'] !== false ||
    typeof shaped['keychainAccessed'] !== 'boolean' ||
    !['ok', 'blocked', 'failed'].includes(String(outcome)) ||
    !(
      statusCode === null ||
      (Number.isSafeInteger(statusCode) &&
        Number(statusCode) >= 100 &&
        Number(statusCode) <= 599)
    ) ||
    (outcome === 'ok'
      ? errorCode !== null
      : typeof errorCode !== 'string' ||
        !/^[A-Z][A-Z0-9_]{0,95}$/u.test(errorCode))
  ) {
    throw new Error('BROKER_PROTOCOL_BINDING');
  }
  return redactBrokerPayload(shaped) as BrokerResponse;
};

const boundedPositiveInteger = (
  value: unknown,
  fallback: number,
  maximum: number,
  code: string,
): number => {
  const selected = value ?? fallback;
  if (
    !Number.isSafeInteger(selected) ||
    Number(selected) < 1 ||
    Number(selected) > maximum
  ) {
    throw new Error(code);
  }
  return Number(selected);
};

const brokerSocketPath = (value: unknown): string => {
  const selected = value ?? DEFAULT_BROKER_SOCKET;
  if (
    typeof selected !== 'string' ||
    selected.length === 0 ||
    !isAbsolute(selected) ||
    Buffer.byteLength(selected, 'utf8') > 103
  ) {
    throw new Error('INVALID_BROKER_SOCKET_PATH');
  }
  return selected;
};

const callBrokerOnce = async (
  operation: BrokerAction,
  parameters: Readonly<Record<string, unknown>> = {},
  options: BrokerClientOptions = {},
): Promise<BrokerResponse> => {
  if (options.signal?.aborted === true) {
    throw new Error('BROKER_ABORTED');
  }
  const request = createBrokerRequest(operation, parameters);
  const requestJson = JSON.stringify(request);
  if (Buffer.byteLength(requestJson, 'utf8') > BROKER_REQUEST_BYTE_LIMIT) {
    throw new Error('BROKER_REQUEST_TOO_LARGE');
  }
  const socketPath = brokerSocketPath(options.socketPath);
  const timeoutMs = boundedPositiveInteger(
    options.timeoutMs,
    15_000,
    BROKER_CLIENT_TIMEOUT_LIMIT_MS,
    'INVALID_BROKER_TIMEOUT',
  );
  const maxResponseBytes = boundedPositiveInteger(
    options.maxResponseBytes,
    1_048_576,
    BROKER_CLIENT_RESPONSE_LIMIT,
    'INVALID_BROKER_RESPONSE_LIMIT',
  );

  return new Promise((resolvePromise, rejectPromise) => {
    const socket = createConnection({ path: socketPath });
    let settled = false;
    let connected = false;
    const responseChunks: Buffer[] = [];
    let responseBytes = 0;
    let deadlineTimer: NodeJS.Timeout | null = null;
    const abortSignal = options.signal;
    const onAbort = (): void => fail('BROKER_ABORTED');

    const finish = (callback: () => void): void => {
      if (settled) return;
      settled = true;
      if (deadlineTimer !== null) clearTimeout(deadlineTimer);
      abortSignal?.removeEventListener('abort', onAbort);
      socket.destroy();
      callback();
    };
    const fail = (code: string): void =>
      finish(() => rejectPromise(new Error(code)));

    deadlineTimer = setTimeout(() => fail('BROKER_TIMEOUT'), timeoutMs);
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    socket.once('error', () =>
      fail(connected ? 'BROKER_CONNECTION_LOST' : 'BROKER_UNAVAILABLE'),
    );
    socket.once('connect', () => {
      connected = true;
      socket.write(`${requestJson}\n`);
    });
    socket.on('data', (chunk: Buffer) => {
      if (settled) return;
      responseBytes += chunk.byteLength;
      if (responseBytes > maxResponseBytes) {
        fail('BROKER_RESPONSE_TOO_LARGE');
        return;
      }
      const newline = chunk.indexOf(0x0a);
      if (newline === -1) {
        responseChunks.push(chunk);
        return;
      }
      responseChunks.push(chunk.subarray(0, newline));
      if (newline + 1 !== chunk.length) {
        fail('BROKER_INVALID_RESPONSE');
        return;
      }
      const lineBytes = Buffer.concat(responseChunks);
      finish(() => {
        try {
          const line = new TextDecoder('utf-8', { fatal: true }).decode(lineBytes);
          resolvePromise(parseBrokerResponse(request, JSON.parse(line)));
        } catch {
          rejectPromise(new Error('BROKER_INVALID_RESPONSE'));
        }
      });
    });
    socket.once('end', () => {
      if (!settled) fail('BROKER_TRUNCATED_RESPONSE');
    });
    socket.once('close', () => {
      if (!settled) fail('BROKER_TRUNCATED_RESPONSE');
    });
  });
};

export const callBroker = async (
  operation: BrokerAction,
  parameters: Readonly<Record<string, unknown>> = {},
  options: BrokerClientOptions = {},
): Promise<BrokerResponse> => {
  const timeoutMs = boundedPositiveInteger(
    options.timeoutMs,
    15_000,
    BROKER_CLIENT_TIMEOUT_LIMIT_MS,
    'INVALID_BROKER_TIMEOUT',
  );
  const maxResponseBytes = boundedPositiveInteger(
    options.maxResponseBytes,
    1_048_576,
    BROKER_CLIENT_RESPONSE_LIMIT,
    'INVALID_BROKER_RESPONSE_LIMIT',
  );
  const socketPath = brokerSocketPath(options.socketPath);
  const deadline = Date.now() + timeoutMs;
  while (true) {
    if (options.signal?.aborted === true) throw new Error('BROKER_ABORTED');
    try {
      return await callBrokerOnce(operation, parameters, {
        socketPath,
        maxResponseBytes,
        timeoutMs: Math.max(1, deadline - Date.now()),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== 'BROKER_UNAVAILABLE' ||
        Date.now() + 100 >= deadline
      ) {
        throw error;
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    }
  }
};

const providerOperationProperties = {
  provider: { type: 'string', pattern: '^[a-z][a-z0-9._-]{0,63}$' },
  operation: { type: 'string', pattern: '^[a-z][a-z0-9._-]{0,63}$' },
  arguments: { type: 'object' },
} as const;

export const TOOL_DEFINITIONS = Object.freeze([
  {
    name: 'keychain_api_status',
    title: 'Keychain API channel status',
    description:
      'List compiled API providers, environment-name aliases, allowed read-only operations, and whether each Keychain credential is accessible. Never returns a Key.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'keychain_api_call',
    title: 'Call an approved read-only API operation',
    description:
      'Call one compiled read-only provider operation through the native macOS Keychain broker. URL, headers, HTTP method, Keychain item, paid actions, and writes cannot be supplied.',
    inputSchema: {
      type: 'object',
      properties: providerOperationProperties,
      required: ['provider', 'operation', 'arguments'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'keychain_api_execute',
    title: 'Execute an admitted fixed API effect',
    description:
      'Execute only a compiled external-effect operation through the native Broker. Requires a short-lived Continuum authorization bound to Workspace, task, request, egress payload, and exact operation arguments. Routing and credentials remain unavailable.',
    inputSchema: {
      type: 'object',
      properties: {
        ...providerOperationProperties,
        authorization: {
          type: 'object',
          properties: {
            protocol: { const: 'continuum.minds-broker-execution.v1' },
            interactionId: { type: 'string' },
            workspaceId: { type: 'string' },
            task: { type: 'string' },
            requestSha256: { type: 'string', pattern: '^sha256:[0-9a-f]{64}$' },
            egressPayloadSha256: {
              type: 'string',
              pattern: '^sha256:[0-9a-f]{64}$',
            },
            argumentsSha256: {
              type: 'string',
              pattern: '^sha256:[0-9a-f]{64}$',
            },
            approvedBy: { type: 'string' },
            approvedAt: { type: 'string' },
            expiresAt: { type: 'string' },
          },
          required: [
            'protocol',
            'interactionId',
            'workspaceId',
            'task',
            'requestSha256',
            'egressPayloadSha256',
            'argumentsSha256',
            'approvedBy',
            'approvedAt',
            'expiresAt',
          ],
          additionalProperties: false,
        },
      },
      required: ['provider', 'operation', 'arguments', 'authorization'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
]);

export const brokerCallForTool = (
  name: string,
  rawArguments: unknown,
): {
  readonly action: BrokerAction;
  readonly parameters: Readonly<Record<string, unknown>>;
} => {
  const args = asRecord(rawArguments ?? {});
  if (name === 'keychain_api_status') {
    if (!hasExactKeys(args, [])) throw new Error('INVALID_TOOL_ARGUMENTS');
    return { action: 'channel.status', parameters: {} };
  }
  if (name === 'keychain_api_call') {
    if (!hasExactKeys(args, ['arguments', 'operation', 'provider'])) {
      throw new Error('INVALID_TOOL_ARGUMENTS');
    }
    return {
      action: 'channel.call',
      parameters: {
        providerId: requiredIdentifier(args, 'provider'),
        operationId: requiredIdentifier(args, 'operation'),
        arguments: asRecord(args['arguments']),
      },
    };
  }
  if (name === 'keychain_api_execute') {
    if (
      !hasExactKeys(args, [
        'arguments',
        'authorization',
        'operation',
        'provider',
      ])
    ) {
      throw new Error('INVALID_TOOL_ARGUMENTS');
    }
    return {
      action: 'channel.execute',
      parameters: {
        providerId: requiredIdentifier(args, 'provider'),
        operationId: requiredIdentifier(args, 'operation'),
        arguments: asRecord(args['arguments']),
        authorization: asRecord(args['authorization']),
      },
    };
  }
  throw new Error('UNKNOWN_TOOL');
};

export const executeTool = async (
  name: string,
  rawArguments: unknown,
  options: BrokerClientOptions = {},
): Promise<BrokerResponse> => {
  const call = brokerCallForTool(name, rawArguments);
  return callBroker(call.action, call.parameters, options);
};
