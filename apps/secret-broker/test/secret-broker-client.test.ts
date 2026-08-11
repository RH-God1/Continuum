import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import {
  BROKER_ACTIONS,
  BROKER_PROTOCOL,
  brokerCallForTool,
  callBroker,
  redactBrokerPayload,
} from '../src/channel.js';
import { parseReadOnlyCli } from '../src/cli.js';
import {
  BoundedLineDecoder,
  handleMcpRequest,
  processMcpChunk,
} from '../src/mcp-server.js';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

const listenFixture = async (
  server: ReturnType<typeof createServer>,
  socketPath: string,
  directory: string,
): Promise<void> =>
  new Promise<void>((resolveReady, rejectReady) => {
    const onListening = (): void => {
      server.off('error', onError);
      resolveReady();
    };
    const onError = (error: Error): void => {
      server.off('listening', onListening);
      rmSync(directory, { recursive: true, force: true });
      rejectReady(error);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(socketPath);
  });

const trackFixture = (
  server: ReturnType<typeof createServer>,
  directory: string,
  cancelPending?: () => void,
): void => {
  closers.push(async () => {
    cancelPending?.();
    if (server.listening) {
      await new Promise<void>((resolveClosed) => {
        server.close(() => resolveClosed());
      });
    }
    rmSync(directory, { recursive: true, force: true });
  });
};

const mockBroker = async (
  responder: (request: Record<string, unknown>) => Record<string, unknown>,
): Promise<string> => {
  const directory = mkdtempSync(join(tmpdir(), 'continuum-channel-test-'));
  const socketPath = join(directory, 'broker.sock');
  const server = createServer((socket) => {
    let input = '';
    socket.on('data', (chunk) => {
      input += chunk.toString('utf8');
      const newline = input.indexOf('\n');
      if (newline < 0) return;
      const request = JSON.parse(input.slice(0, newline)) as Record<string, unknown>;
      socket.end(`${JSON.stringify(responder(request))}\n`);
    });
  });
  await listenFixture(server, socketPath, directory);
  trackFixture(server, directory);
  return socketPath;
};

describe('agent-opaque Keychain API channel', () => {
  it('binds responses and redacts credential-shaped data', async () => {
    const socketPath = await mockBroker((request) => ({
      protocol: BROKER_PROTOCOL,
      requestId: request['requestId'],
      operation: request['operation'],
      outcome: 'ok',
      keychainAccessed: true,
      keyExposed: false,
      statusCode: 200,
      result: {
        apiKey: 'must-never-pass',
        reflected:
          'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
        'eyJmaWVsZE5hbWUx.eeeeeeeeee.ffffffffff': 'credential-shaped field name',
        // Plain dotted identifiers appear inside Continuum's own Minds
        // payloads (Trust Lens evidence ids) and must round-trip untouched,
        // or request-hash attribution and history recovery break.
        evidenceId: 'unk.capability.communicate.opaque_action_broker',
        safe: 'visible',
      },
      errorCode: null,
    }));
    const result = await callBroker('channel.status', {}, { socketPath });
    expect(JSON.stringify(result)).not.toContain('must-never-pass');
    expect(JSON.stringify(result)).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(JSON.stringify(result)).not.toContain('eyJmaWVsZE5hbWUx');
    expect(JSON.stringify(result)).toContain(
      'unk.capability.communicate.opaque_action_broker',
    );
    expect(JSON.stringify(result)).toContain('visible');
    expect(result.keyExposed).toBe(false);
    expect(result.keychainAccessed).toBe(true);
  });

  it('fails closed if a broker claims Key exposure', async () => {
    const socketPath = await mockBroker((request) => ({
      protocol: BROKER_PROTOCOL,
      requestId: request['requestId'],
      operation: request['operation'],
      outcome: 'ok',
      keychainAccessed: true,
      keyExposed: true,
      statusCode: 200,
      result: {},
      errorCode: null,
    }));
    await expect(callBroker('channel.status', {}, { socketPath })).rejects.toThrow(
      'BROKER_INVALID_RESPONSE',
    );
  });

  it('requires the exact response schema and scalar types', async () => {
    const socketPath = await mockBroker((request) => ({
      protocol: BROKER_PROTOCOL,
      requestId: request['requestId'],
      operation: request['operation'],
      outcome: 'ok',
      keychainAccessed: false,
      keyExposed: false,
      statusCode: '200',
      result: {},
      errorCode: null,
      unexpected: true,
    }));
    await expect(callBroker('channel.status', {}, { socketPath })).rejects.toThrow(
      'BROKER_INVALID_RESPONSE',
    );
  });

  it('preserves split multibyte UTF-8 without replacement characters', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'continuum-channel-utf8-'));
    const socketPath = join(directory, 'broker.sock');
    const server = createServer((socket) => {
      socket.once('data', (chunk) => {
        const request = JSON.parse(
          chunk.toString('utf8').trim(),
        ) as Record<string, unknown>;
        const encoded = Buffer.from(
          `${JSON.stringify({
            protocol: BROKER_PROTOCOL,
            requestId: request['requestId'],
            operation: request['operation'],
            outcome: 'ok',
            keychainAccessed: false,
            keyExposed: false,
            statusCode: null,
            result: { label: '完整中文' },
            errorCode: null,
          })}\n`,
          'utf8',
        );
        const marker = encoded.indexOf(Buffer.from('中', 'utf8'));
        socket.write(encoded.subarray(0, marker + 1));
        setImmediate(() => socket.end(encoded.subarray(marker + 1)));
      });
    });
    await listenFixture(server, socketPath, directory);
    trackFixture(server, directory);
    await expect(
      callBroker('channel.status', {}, { socketPath }),
    ).resolves.toMatchObject({ result: { label: '完整中文' } });
  });

  it('uses an absolute deadline even if a peer keeps dribbling bytes', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'continuum-channel-deadline-'));
    const socketPath = join(directory, 'broker.sock');
    const server = createServer((socket) => {
      socket.on('error', () => undefined);
      socket.once('data', () => {
        const interval = setInterval(() => socket.write(' '), 10);
        socket.once('close', () => clearInterval(interval));
      });
    });
    await listenFixture(server, socketPath, directory);
    trackFixture(server, directory);
    await expect(
      callBroker('channel.status', {}, { socketPath, timeoutMs: 80 }),
    ).rejects.toThrow('BROKER_TIMEOUT');
  });

  it('rejects nonsensical client bounds before opening a socket', async () => {
    await expect(
      callBroker('channel.status', {}, { timeoutMs: 0 }),
    ).rejects.toThrow('INVALID_BROKER_TIMEOUT');
    await expect(
      callBroker('channel.status', {}, { maxResponseBytes: -1 }),
    ).rejects.toThrow('INVALID_BROKER_RESPONSE_LIMIT');
    await expect(
      callBroker('channel.status', {}, { socketPath: 'relative.sock' }),
    ).rejects.toThrow('INVALID_BROKER_SOCKET_PATH');
  });

  it('refuses an oversized request before opening the native socket', async () => {
    await expect(
      callBroker(
        'channel.call',
        { payload: 'x'.repeat(40 * 1024) },
        { socketPath: '/a/socket/that/must/not/be-opened' },
      ),
    ).rejects.toThrow('BROKER_REQUEST_TOO_LARGE');
  });

  it('bounds MCP line buffering and recovers at the next newline', () => {
    const decoder = new BoundedLineDecoder(16);
    expect(decoder.push(Buffer.from('x'.repeat(64)))).toEqual([
      { kind: 'too_large' },
    ]);
    expect(decoder.push('\n{"method":"p"}\r\n')).toEqual([
      { kind: 'line', line: '{"method":"p"}' },
    ]);
    expect(decoder.push(Buffer.from([0xff, 0x0a]))).toEqual([
      { kind: 'invalid_encoding' },
    ]);
    expect(decoder.push('\n{"method":"p"}\n')).toEqual([
      { kind: 'line', line: '{"method":"p"}' },
    ]);
  });

  it('keeps the MCP session alive after malformed frames', async () => {
    const output: Readonly<Record<string, unknown>>[] = [];
    await processMcpChunk(
      new BoundedLineDecoder(),
      'not-json\n{"jsonrpc":"2.0","id":9,"method":"ping"}\n',
      (payload) => output.push(payload),
    );
    expect(output).toHaveLength(2);
    expect(output[0]).toMatchObject({ error: { code: -32700 } });
    expect(output[1]).toMatchObject({ id: 9, result: {} });
  });

  it('waits for a LaunchAgent socket without retrying connected requests', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'continuum-channel-startup-'));
    const socketPath = join(directory, 'broker.sock');
    const server = createServer((socket) => {
      let input = '';
      socket.on('data', (chunk) => {
        input += chunk.toString('utf8');
        const newline = input.indexOf('\n');
        if (newline < 0) return;
        const request = JSON.parse(input.slice(0, newline)) as Record<string, unknown>;
        socket.end(
          `${JSON.stringify({
            protocol: BROKER_PROTOCOL,
            requestId: request['requestId'],
            operation: request['operation'],
            outcome: 'ok',
            keychainAccessed: true,
            keyExposed: false,
            statusCode: null,
            result: {},
            errorCode: null,
          })}\n`,
        );
      });
    });
    let delayedListen: ReturnType<typeof setTimeout>;
    const delayedReady = new Promise<void>((resolveReady, rejectReady) => {
      delayedListen = setTimeout(() => {
        void listenFixture(server, socketPath, directory).then(
          resolveReady,
          rejectReady,
        );
      }, 150);
    });
    trackFixture(server, directory, () => clearTimeout(delayedListen));
    const [response] = await Promise.all([
      callBroker('channel.status', {}, { socketPath, timeoutMs: 2_000 }),
      delayedReady,
    ]);
    expect(response).toMatchObject({ outcome: 'ok', keyExposed: false });
  });

  it('advertises separate read-only and admitted-effect tools', async () => {
    const response = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    const tools = ((response?.['result'] as Record<string, unknown>)['tools'] ?? []) as Array<
      Record<string, unknown>
    >;
    expect(tools.map((tool) => tool['name'])).toEqual([
      'keychain_api_status',
      'keychain_api_call',
      'keychain_api_execute',
    ]);
    for (const tool of tools.slice(0, 2)) {
      expect((tool['annotations'] as Record<string, unknown>)['readOnlyHint']).toBe(true);
      expect((tool['annotations'] as Record<string, unknown>)['destructiveHint']).toBe(false);
    }
    expect((tools[2]?.['annotations'] as Record<string, unknown>)['readOnlyHint']).toBe(
      false,
    );
    expect((tools[2]?.['annotations'] as Record<string, unknown>)['destructiveHint']).toBe(
      false,
    );
    expect(BROKER_ACTIONS).toEqual([
      'channel.status',
      'channel.call',
      'channel.execute',
    ]);
  });

  it('maps read-only and authorized-effect tools into distinct native lanes', () => {
    expect(
      brokerCallForTool('keychain_api_call', {
        provider: 'minds',
        operation: 'get',
        arguments: { mindId: '00000000-0000-0000-0000-000000000000' },
      }),
    ).toEqual({
      action: 'channel.call',
      parameters: {
        providerId: 'minds',
        operationId: 'get',
        arguments: { mindId: '00000000-0000-0000-0000-000000000000' },
      },
    });
    expect(() =>
      brokerCallForTool('keychain_api_call', {
        provider: 'minds',
        operation: 'get',
        arguments: {},
        url: 'https://example.com',
      }),
    ).toThrow('INVALID_TOOL_ARGUMENTS');

    const authorization = {
      protocol: 'continuum.minds-broker-execution.v1',
      interactionId: 'min_00000000-0000-0000-0000-000000000000',
      workspaceId: 'wsp_00000000-0000-0000-0000-000000000000',
      task: 'probe',
      requestSha256: `sha256:${'1'.repeat(64)}`,
      egressPayloadSha256: `sha256:${'2'.repeat(64)}`,
      argumentsSha256: `sha256:${'3'.repeat(64)}`,
      approvedBy: 'usr_00000000-0000-0000-0000-000000000000',
      approvedAt: '2026-08-11T00:00:00.000Z',
      expiresAt: '2026-08-11T00:05:00.000Z',
    };
    expect(
      brokerCallForTool('keychain_api_execute', {
        provider: 'minds',
        operation: 'message.send',
        arguments: {
          alias: 'ctm-00000000000000000000-probe',
          messageText: 'hello',
        },
        authorization,
      }),
    ).toEqual({
      action: 'channel.execute',
      parameters: {
        providerId: 'minds',
        operationId: 'message.send',
        arguments: {
          alias: 'ctm-00000000000000000000-probe',
          messageText: 'hello',
        },
        authorization,
      },
    });
    expect(() =>
      brokerCallForTool('keychain_api_execute', {
        provider: 'minds',
        operation: 'message.send',
        arguments: {},
      }),
    ).toThrow('INVALID_TOOL_ARGUMENTS');
  });

  it('cancels an in-flight socket request through AbortSignal', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'continuum-channel-abort-'));
    const socketPath = join(directory, 'broker.sock');
    const server = createServer((socket) => {
      socket.once('data', () => undefined);
    });
    await listenFixture(server, socketPath, directory);
    trackFixture(server, directory);
    const controller = new AbortController();
    const pending = callBroker('channel.status', {}, {
      socketPath,
      timeoutMs: 2_000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toThrow('BROKER_ABORTED');
  });

  it('rejects unknown MCP tools without reaching the broker', async () => {
    const response = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'keychain_read_raw', arguments: {} },
      },
      '/a/socket/that/must/not/be-opened',
    );
    const result = response?.['result'] as Record<string, unknown>;
    expect(result['isError']).toBe(true);
    expect(JSON.stringify(result)).toContain('UNKNOWN_TOOL');
    expect(JSON.stringify(result)).toContain('"keychainAccessed":false');
    expect(JSON.stringify(result)).toContain('"keyExposed":false');
  });

  it('redacts nested sensitive fields without knowing the Key', () => {
    expect(
      redactBrokerPayload({ nested: { authorization: 'opaque', value: 'safe' } }),
    ).toEqual({
      nested: {
        authorization: '[REDACTED_CREDENTIAL_FIELD]',
        value: 'safe',
      },
    });
    // JWT-shaped strings are removed; plain dotted identifiers — which appear
    // in Continuum's own Minds payloads (evidence ids) — must round-trip
    // byte-identically or request-hash attribution and history recovery break.
    expect(
      redactBrokerPayload({
        sessionJwt:
          'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
        evidenceId: 'unk.capability.communicate.opaque_action_broker',
        summary:
          'declared_observed_scope_mismatch persists across capability.communicate.opaque_action_broker and friends',
      }),
    ).toEqual({
      sessionJwt: '[REDACTED_CREDENTIAL]',
      evidenceId: 'unk.capability.communicate.opaque_action_broker',
      summary:
        'declared_observed_scope_mismatch persists across capability.communicate.opaque_action_broker and friends',
    });
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    expect(() => redactBrokerPayload(cyclic)).toThrow('BROKER_PAYLOAD_CYCLE');
  });

  it('maps the shell compatibility CLI only to compiled read-only calls', () => {
    const mindId = '00000000-0000-0000-0000-000000000000';
    expect(parseReadOnlyCli(['list'])).toMatchObject({
      name: 'keychain_api_call',
      arguments: { provider: 'minds', operation: 'list', arguments: {} },
    });
    expect(parseReadOnlyCli(['mind', 'show', '--mind', mindId])).toMatchObject({
      name: 'keychain_api_call',
      arguments: {
        provider: 'minds',
        operation: 'get',
        arguments: { mindId },
      },
    });
  });

  it('blocks write commands and caller-supplied routing in the shell CLI', () => {
    const mindId = '00000000-0000-0000-0000-000000000000';
    expect(() => parseReadOnlyCli(['send', 'main', 'hello'])).toThrow(
      'READ_ONLY_COMMAND_NOT_ALLOWED',
    );
    expect(() =>
      parseReadOnlyCli(['mind', 'disable', '--mind', mindId]),
    ).toThrow('READ_ONLY_COMMAND_NOT_ALLOWED');
    expect(() =>
      parseReadOnlyCli([
        'get',
        '--mind',
        mindId,
        '--url',
        'https://example.com',
      ]),
    ).toThrow('INVALID_CLI_ARGUMENTS');
    expect(() =>
      parseReadOnlyCli(['history', '--alias', 'safe-alias', '--limit', '0']),
    ).toThrow('INVALID_CLI_ARGUMENTS');
    expect(() =>
      parseReadOnlyCli(['history', '--alias', 'safe-alias', '--limit', '51']),
    ).toThrow('INVALID_CLI_ARGUMENTS');
  });
});
