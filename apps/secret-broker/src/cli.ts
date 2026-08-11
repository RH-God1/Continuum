#!/usr/bin/env node
import { pathToFileURL } from 'node:url';

import {
  DEFAULT_BROKER_SOCKET,
  executeTool,
  redactBrokerPayload,
} from './channel.js';

type ToolInvocation = Readonly<{
  name: 'keychain_api_status' | 'keychain_api_call';
  arguments: Readonly<Record<string, unknown>>;
  socketPath: string;
}>;

const usage =
  '用法：continuum-minds <status|list|get|mind show|balance|usage|history> [只读参数]';

const parseOptions = (
  values: readonly string[],
  allowed: readonly string[],
): Readonly<Record<string, string>> => {
  const options: Record<string, string> = {};
  for (let index = 0; index < values.length; index += 2) {
    const flag = values[index];
    const value = values[index + 1];
    if (
      flag === undefined ||
      value === undefined ||
      !flag.startsWith('--') ||
      value.startsWith('--') ||
      !allowed.includes(flag) ||
      Object.hasOwn(options, flag)
    ) {
      throw new Error('INVALID_CLI_ARGUMENTS');
    }
    options[flag] = value;
  }
  return options;
};

const required = (
  options: Readonly<Record<string, string>>,
  flag: string,
): string => {
  const value = options[flag];
  if (value === undefined || value.length === 0) {
    throw new Error('INVALID_CLI_ARGUMENTS');
  }
  return value;
};

const apiCall = (
  operation: string,
  arguments_: Readonly<Record<string, unknown>>,
  socketPath: string,
): ToolInvocation => ({
  name: 'keychain_api_call',
  arguments: { provider: 'minds', operation, arguments: arguments_ },
  socketPath,
});

export const parseReadOnlyCli = (raw: readonly string[]): ToolInvocation => {
  const values = [...raw];
  let socketPath = DEFAULT_BROKER_SOCKET;
  const socketIndex = values.indexOf('--socket');
  if (socketIndex >= 0) {
    const candidate = values[socketIndex + 1];
    if (
      candidate === undefined ||
      candidate.startsWith('--') ||
      values.lastIndexOf('--socket') !== socketIndex
    ) {
      throw new Error('INVALID_CLI_ARGUMENTS');
    }
    socketPath = candidate;
    values.splice(socketIndex, 2);
  }

  const command = values[0] ?? 'status';
  if (command === 'status') {
    if (values.length !== 1 && values.length !== 0) {
      throw new Error('INVALID_CLI_ARGUMENTS');
    }
    return { name: 'keychain_api_status', arguments: {}, socketPath };
  }
  if (command === 'list') {
    if (values.length !== 1) throw new Error('INVALID_CLI_ARGUMENTS');
    return apiCall('list', {}, socketPath);
  }

  if (command === 'get' || (command === 'mind' && values[1] === 'show')) {
    const start = command === 'get' ? 1 : 2;
    const options = parseOptions(values.slice(start), ['--mind']);
    return apiCall('get', { mindId: required(options, '--mind') }, socketPath);
  }
  if (command === 'balance') {
    const options = parseOptions(values.slice(1), ['--mind']);
    return apiCall('balance', { mindId: required(options, '--mind') }, socketPath);
  }
  if (command === 'usage') {
    const options = parseOptions(values.slice(1), [
      '--mind',
      '--interval',
      '--start',
      '--end',
    ]);
    return apiCall(
      'usage',
      {
        mindId: required(options, '--mind'),
        ...(options['--interval'] === undefined
          ? {}
          : { interval: options['--interval'] }),
        ...(options['--start'] === undefined
          ? {}
          : { startTime: options['--start'] }),
        ...(options['--end'] === undefined
          ? {}
          : { endTime: options['--end'] }),
      },
      socketPath,
    );
  }
  if (command === 'history') {
    const options = parseOptions(values.slice(1), ['--alias', '--limit', '--after']);
    const rawLimit = options['--limit'];
    const limit = rawLimit === undefined ? undefined : Number(rawLimit);
    if (
      limit !== undefined &&
      (!Number.isSafeInteger(limit) || limit < 1 || limit > 50)
    ) {
      throw new Error('INVALID_CLI_ARGUMENTS');
    }
    return apiCall(
      'history',
      {
        alias: required(options, '--alias'),
        ...(limit === undefined ? {} : { limit }),
        ...(options['--after'] === undefined ? {} : { after: options['--after'] }),
      },
      socketPath,
    );
  }

  throw new Error('READ_ONLY_COMMAND_NOT_ALLOWED');
};

export const runReadOnlyCli = async (raw: readonly string[]): Promise<number> => {
  if (raw.length === 1 && ['--help', '-h', 'help'].includes(raw[0] ?? '')) {
    process.stdout.write(`${usage}\n`);
    return 0;
  }
  try {
    const invocation = parseReadOnlyCli(raw);
    const response = await executeTool(invocation.name, invocation.arguments, {
      socketPath: invocation.socketPath,
    });
    process.stdout.write(`${JSON.stringify(response, null, 2)}\n`);
    return response.outcome === 'ok' ? 0 : 2;
  } catch (error) {
    const safe = redactBrokerPayload({
      outcome: 'failed',
      errorCode: error instanceof Error ? error.message : 'BROKER_CLIENT_FAILED',
      keychainAccessed: false,
      keyExposed: false,
    });
    process.stderr.write(`${JSON.stringify(safe)}\n${usage}\n`);
    return 64;
  }
};

const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  void runReadOnlyCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
