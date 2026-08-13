#!/usr/bin/env node

import {
  DEFAULT_BROKER_SOCKET,
  executeTool,
  TOOL_DEFINITIONS,
} from './channel.js';

type JsonRpcId = string | number | null;

const socketFlag = process.argv.indexOf('--socket');
const socketPath =
  socketFlag >= 0 && typeof process.argv[socketFlag + 1] === 'string'
    ? (process.argv[socketFlag + 1] as string)
    : DEFAULT_BROKER_SOCKET;

const write = (payload: unknown): void => {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
};

const protocolError = (id: JsonRpcId, code: number, message: string): void =>
  write({ jsonrpc: '2.0', id, error: { code, message } });

const protocolErrorPayload = (
  id: JsonRpcId,
  code: number,
  message: string,
): Readonly<Record<string, unknown>> => ({
  jsonrpc: '2.0',
  id,
  error: { code, message },
});

/** Bound stdio before JSON.parse so one local caller cannot force unbounded allocation. */
export const MCP_REQUEST_BYTE_LIMIT = 32 * 1024;

export type BoundedLineResult =
  | Readonly<{ kind: 'line'; line: string }>
  | Readonly<{ kind: 'too_large' }>
  | Readonly<{ kind: 'invalid_encoding' }>;

/**
 * Incrementally frames newline-delimited JSON without ever retaining more than
 * the configured line limit. An oversized line is discarded through its next
 * newline so a later valid request can still be processed.
 */
export class BoundedLineDecoder {
  readonly #limit: number;
  #pending = Buffer.alloc(0);
  #discardingOversizedLine = false;

  public constructor(limit = MCP_REQUEST_BYTE_LIMIT) {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new Error('INVALID_LINE_LIMIT');
    }
    this.#limit = limit;
  }

  public push(chunk: Buffer | string): readonly BoundedLineResult[] {
    const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    const results: BoundedLineResult[] = [];
    let offset = 0;

    while (offset < bytes.length) {
      const newline = bytes.indexOf(0x0a, offset);
      const end = newline === -1 ? bytes.length : newline;
      const segment = bytes.subarray(offset, end);

      if (!this.#discardingOversizedLine) {
        if (this.#pending.length + segment.length > this.#limit) {
          this.#pending = Buffer.alloc(0);
          this.#discardingOversizedLine = true;
          results.push({ kind: 'too_large' });
        } else if (segment.length > 0) {
          this.#pending = Buffer.concat([this.#pending, segment]);
        }
      }

      if (newline === -1) break;

      if (!this.#discardingOversizedLine) {
        const line =
          this.#pending.at(-1) === 0x0d
            ? this.#pending.subarray(0, -1)
            : this.#pending;
        if (line.length > 0) {
          try {
            results.push({
              kind: 'line',
              line: new TextDecoder('utf-8', { fatal: true }).decode(line),
            });
          } catch {
            results.push({ kind: 'invalid_encoding' });
          }
        }
      }
      this.#pending = Buffer.alloc(0);
      this.#discardingOversizedLine = false;
      offset = newline + 1;
    }

    return results;
  }
}

export const handleMcpRequest = async (
  message: Readonly<Record<string, unknown>>,
  brokerSocket = socketPath,
): Promise<Readonly<Record<string, unknown>> | null> => {
  const id = (message['id'] ?? null) as JsonRpcId;
  const method = message['method'];
  if (typeof method !== 'string') {
    return { jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request' } };
  }
  if (method.startsWith('notifications/')) return null;
  if (method === 'initialize') {
    const params =
      typeof message['params'] === 'object' && message['params'] !== null
        ? (message['params'] as Record<string, unknown>)
        : {};
    const requested = params['protocolVersion'];
    const supported = new Set(['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion:
          typeof requested === 'string' && supported.has(requested)
            ? requested
            : '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'continuum-keychain-api', version: '0.2.0' },
        instructions:
          'Use keychain_api_status to inspect compiled providers and keychain_api_call for read-only operations. Paid or state-changing calls are not exposed to MCP agents; only the Continuum durable Runner can access that native lane. The native Broker reads macOS Keychain and performs the request; API Keys never enter this MCP process. Arbitrary destinations, methods, headers, or request shapes are unavailable.',
      },
    };
  }
  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOL_DEFINITIONS } };
  }
  if (method === 'tools/call') {
    const params =
      typeof message['params'] === 'object' && message['params'] !== null
        ? (message['params'] as Record<string, unknown>)
        : {};
    const name = params['name'];
    if (typeof name !== 'string') {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid tool name' } };
    }
    try {
      const broker = await executeTool(name, params['arguments'] ?? {}, {
        socketPath: brokerSocket,
      });
      const structured = broker as unknown as Record<string, unknown>;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(structured) }],
          structuredContent: structured,
          isError: broker.outcome !== 'ok',
        },
      };
    } catch (error) {
      const code = error instanceof Error ? error.message : 'BROKER_CLIENT_FAILED';
      const safe = {
        outcome: 'failed',
        errorCode: code,
        keychainAccessed: false,
        keyExposed: false,
      };
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(safe) }],
          structuredContent: safe,
          isError: true,
        },
      };
    }
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
};

export const processMcpChunk = async (
  decoder: BoundedLineDecoder,
  chunk: Buffer | string,
  emit: (payload: Readonly<Record<string, unknown>>) => void,
  brokerSocket = socketPath,
): Promise<void> => {
  for (const framed of decoder.push(chunk)) {
    if (framed.kind === 'too_large') {
      emit(protocolErrorPayload(null, -32600, 'Request too large'));
      continue;
    }
    if (framed.kind === 'invalid_encoding') {
      emit(protocolErrorPayload(null, -32700, 'Invalid UTF-8'));
      continue;
    }
    let message: unknown;
    try {
      message = JSON.parse(framed.line);
    } catch {
      emit(protocolErrorPayload(null, -32700, 'Parse error'));
      continue;
    }
    if (
      typeof message !== 'object' ||
      message === null ||
      Array.isArray(message)
    ) {
      emit(protocolErrorPayload(null, -32600, 'Invalid Request'));
      continue;
    }
    const response = await handleMcpRequest(
      message as Record<string, unknown>,
      brokerSocket,
    );
    if (response !== null) emit(response);
  }
};

if (
  process.argv[1]?.endsWith('mcp-server.js') === true ||
  process.argv[1]?.endsWith('mcp-server.ts') === true
) {
  void (async () => {
    const decoder = new BoundedLineDecoder();
    for await (const chunk of process.stdin) {
      await processMcpChunk(decoder, chunk as Buffer, write);
    }
  })().catch(() => protocolError(null, -32603, 'Internal error'));
}
