import { lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const userHome = homedir();
const installRoot = resolve(
  userHome,
  'Library/Application Support/ContinuumSecretBroker',
);
const binRoot = resolve(installRoot, 'bin');
const clientRoot = resolve(installRoot, 'client');
const broker = resolve(binRoot, 'continuum-secret-broker');
const aclManager = resolve(binRoot, 'continuum-keychain-acl');
const cli = resolve(clientRoot, 'cli.js');
const mcp = resolve(clientRoot, 'mcp-server.js');
const socket = resolve(installRoot, 'run/broker.sock');
const stdoutLog = resolve(installRoot, 'logs/stdout.log');
const auditLog = resolve(installRoot, 'logs/audit.log');
const launchAgent = resolve(
  userHome,
  'Library/LaunchAgents/com.continuum.secret-broker.plist',
);
const keychain = resolve(userHome, 'Library/Keychains/login.keychain-db');
const codexConfig = resolve(userHome, '.codex/config.toml');
const claudeSettings = resolve(userHome, '.claude/settings.json');
const codexBinary = '/Applications/ChatGPT.app/Contents/Resources/codex';
const compatibilityCli = resolve(userHome, '.local/bin/continuum-minds');
const legacySafeWrapper = resolve(userHome, '.local/bin/with-minds-keychain');
const installedBuildManifest = resolve(installRoot, 'build-manifest.json');
const sourceBuildManifest = resolve(
  projectRoot,
  'apps/secret-broker/dist/install-manifest.json',
);
const installedState = resolve(installRoot, 'install-state.json');
const account = process.env['USER'] ?? '';
const serviceFlags = process.argv.flatMap((value, index, values) =>
  value === '--service' && typeof values[index + 1] === 'string'
    ? [values[index + 1] as string]
    : [],
);
const keychainServices =
  serviceFlags.length > 0 ? serviceFlags : ['MINDS_BUILDER_API_KEY'];
const expectedClientFiles = ['channel.js', 'cli.js', 'mcp-server.js'];

const problems: string[] = [];
const outputText = (value: unknown): string =>
  typeof value === 'string' ? value : '';
const sha256 = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const mode = (path: string): number => statSync(path).mode & 0o777;
for (const [path, expected] of [
  [installRoot, 0o700],
  [binRoot, 0o700],
  [clientRoot, 0o700],
  [resolve(installRoot, 'run'), 0o700],
  [resolve(installRoot, 'logs'), 0o700],
  [broker, 0o500],
  [aclManager, 0o500],
  [cli, 0o400],
  [mcp, 0o400],
  [resolve(clientRoot, 'channel.js'), 0o400],
  [compatibilityCli, 0o500],
  [legacySafeWrapper, 0o500],
  [launchAgent, 0o600],
] as const) {
  try {
    if (mode(path) !== expected) problems.push(`MODE_MISMATCH:${path}`);
  } catch {
    problems.push(`PATH_MISSING:${path}`);
  }
}

try {
  const state = JSON.parse(readFileSync(installedState, 'utf8')) as Record<
    string,
    unknown
  >;
  const installedFiles = state['installedFiles'];
  const expectedInstalledPaths = [
    broker,
    aclManager,
    resolve(clientRoot, 'channel.js'),
    cli,
    mcp,
    compatibilityCli,
    legacySafeWrapper,
    launchAgent,
    installedBuildManifest,
  ].sort();
  if (
    state['protocol'] !== 'continuum.secret-broker.install-state.v1' ||
    typeof state['transactionId'] !== 'string' ||
    !Array.isArray(installedFiles) ||
    JSON.stringify(
      installedFiles
        .map((entry) =>
          typeof entry === 'object' && entry !== null
            ? (entry as Record<string, unknown>)['path']
            : undefined,
        )
        .sort(),
    ) !== JSON.stringify(expectedInstalledPaths)
  ) {
    problems.push('INSTALL_STATE_INVALID');
  } else {
    for (const entry of installedFiles) {
      const record = entry as Record<string, unknown>;
      const path = record['path'];
      const expectedMode = record['mode'];
      const expectedHash = record['sha256'];
      if (
        typeof path !== 'string' ||
        typeof expectedMode !== 'number' ||
        typeof expectedHash !== 'string' ||
        !/^[a-f0-9]{64}$/u.test(expectedHash)
      ) {
        problems.push('INSTALL_STATE_ENTRY_INVALID');
        continue;
      }
      try {
        const metadata = lstatSync(path);
        if (
          metadata.isSymbolicLink() ||
          !metadata.isFile() ||
          metadata.nlink !== 1
        ) {
          problems.push(`INSTALLED_FILE_TYPE_INVALID:${path}`);
        } else {
          if ((metadata.mode & 0o777) !== expectedMode) {
            problems.push(`INSTALLED_FILE_MODE_MISMATCH:${path}`);
          }
          if (sha256(path) !== expectedHash) {
            problems.push(`INSTALLED_FILE_DIGEST_MISMATCH:${path}`);
          }
        }
      } catch {
        problems.push(`INSTALLED_FILE_UNAVAILABLE:${path}`);
      }
    }
    try {
      if (sha256(installedBuildManifest) !== state['buildManifestSha256']) {
        problems.push('INSTALLED_BUILD_MANIFEST_MISMATCH');
      }
    } catch {
      problems.push('INSTALLED_BUILD_MANIFEST_UNAVAILABLE');
    }
    const obsolete = state['obsoleteClientFilesAbsent'];
    const expectedObsolete = [
      resolve(clientRoot, 'broker-client.js'),
      resolve(clientRoot, 'protocol.js'),
      resolve(clientRoot, 'tooling.js'),
    ].sort();
    if (
      !Array.isArray(obsolete) ||
      JSON.stringify([...obsolete].sort()) !== JSON.stringify(expectedObsolete)
    ) {
      problems.push('INSTALL_STATE_OBSOLETE_SET_INVALID');
    } else {
      for (const path of expectedObsolete) {
        try {
          lstatSync(path);
          problems.push(`OBSOLETE_CLIENT_PRESENT:${path}`);
        } catch (error) {
          if (
            !(
              typeof error === 'object' &&
              error !== null &&
              'code' in error &&
              error.code === 'ENOENT'
            )
          ) {
            problems.push(`OBSOLETE_CLIENT_INSPECTION_FAILED:${path}`);
          }
        }
      }
    }
  }
} catch {
  problems.push('INSTALL_STATE_UNAVAILABLE');
}

try {
  if (sha256(installedBuildManifest) !== sha256(sourceBuildManifest)) {
    problems.push('INSTALLED_BUILD_NOT_CURRENT_SOURCE');
  }
} catch {
  problems.push('SOURCE_OR_INSTALLED_BUILD_MANIFEST_UNAVAILABLE');
}

try {
  const compatibilityText = readFileSync(compatibilityCli, 'utf8');
  const legacyText = readFileSync(legacySafeWrapper, 'utf8');
  if (
    !compatibilityText.includes(cli) ||
    compatibilityText.includes('security find-generic-password') ||
    compatibilityText.includes('MINDS_BUILDER_API_KEY')
  ) {
    problems.push('COMPATIBILITY_CLI_UNSAFE');
  }
  if (
    !legacyText.includes(compatibilityCli) ||
    legacyText.includes('security find-generic-password') ||
    legacyText.includes('MINDS_BUILDER_API_KEY') ||
    legacyText.includes('exec "$@"')
  ) {
    problems.push('LEGACY_WRAPPER_UNSAFE');
  }
} catch {
  problems.push('SHELL_COMPATIBILITY_ENTRY_UNAVAILABLE');
}

try {
  const installedClients = readdirSync(clientRoot).sort();
  if (JSON.stringify(installedClients) !== JSON.stringify(expectedClientFiles)) {
    problems.push('CLIENT_FILE_SET_MISMATCH');
  }
} catch {
  problems.push('CLIENT_DIRECTORY_UNAVAILABLE');
}

for (const executable of [broker, aclManager]) {
  const signature = spawnSync(
    'codesign',
    ['--verify', '--strict', '--verbose=2', executable],
    { encoding: 'utf8', shell: false },
  );
  if (signature.status !== 0) problems.push(`SIGNATURE_INVALID:${executable}`);
}

// `security dump-keychain -a` emits ACL metadata, never password data. Every
// configured service must trust only the exact installed Broker for secret-read
// authorizations. Values are neither requested nor printed.
const aclDump = spawnSync('/usr/bin/security', ['dump-keychain', '-a', keychain], {
  encoding: 'utf8',
  shell: false,
  maxBuffer: 16 * 1024 * 1024,
});
if (aclDump.status !== 0) {
  problems.push('KEYCHAIN_ACL_METADATA_UNAVAILABLE');
} else {
  const blocks = outputText(aclDump.stdout).split(/(?=keychain: ")/u);
  for (const service of keychainServices) {
    const block = blocks.find(
      (candidate) =>
        candidate.includes(`"svce"<blob>="${service}"`) &&
        candidate.includes(`"acct"<blob>="${account}"`),
    );
    if (block === undefined) {
      problems.push(`KEYCHAIN_ITEM_MISSING:${service}`);
      continue;
    }
    const readACLs = block
      .split(/^\s+entry \d+:/gmu)
      .filter((entry) =>
        /authorizations[^\n]*\b(?:decrypt|derive|export_clear|export_wrapped|mac|sign)\b/u.test(
          entry,
        ),
      );
    if (readACLs.length === 0) {
      problems.push(`KEYCHAIN_READ_ACL_MISSING:${service}`);
      continue;
    }
    for (const entry of readACLs) {
      const applications = [...entry.matchAll(/^\s+\d+: (.+?) \((?:OK|FAIL)\)$/gmu)].map(
        (match) => match[1],
      );
      if (
        applications.length !== 1 ||
        applications[0] !== broker ||
        entry.includes('/usr/bin/security')
      ) {
        problems.push(`KEYCHAIN_TRUSTED_APPLICATION_MISMATCH:${service}`);
        break;
      }
    }
  }
}

try {
  const plistText = readFileSync(launchAgent, 'utf8');
  if (
    plistText.includes('API_KEY') ||
    plistText.includes('security find-generic-password')
  ) {
    problems.push('LAUNCH_AGENT_SECRET_CHANNEL');
  }
} catch {
  problems.push('LAUNCH_AGENT_UNAVAILABLE');
}

const credentialShape =
  /(?:X-Api-Key|Authorization:\s*Bearer|[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/u;
for (const logPath of [stdoutLog, auditLog]) {
  try {
    const logText = readFileSync(logPath, 'utf8');
    if (mode(logPath) !== 0o600) problems.push(`LOG_MODE_MISMATCH:${logPath}`);
    if (credentialShape.test(logText)) problems.push(`LOG_CREDENTIAL_SHAPE:${logPath}`);
  } catch {
    problems.push(`LOG_UNAVAILABLE:${logPath}`);
  }
}

let auditStartBytes = 0;
try {
  auditStartBytes = statSync(auditLog).size;
} catch {
  problems.push('AUDIT_SIZE_UNAVAILABLE');
}

const mcpRequests = [
  {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'keychain_api_status', arguments: {} },
  },
  {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: {
      name: 'keychain_api_call',
      arguments: { provider: 'unknown', operation: 'get', arguments: {} },
    },
  },
  {
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'keychain_api_call',
      arguments: {
        provider: 'minds',
        operation: 'get',
        arguments: {
          mindId: '00000000-0000-0000-0000-000000000000',
          url: 'https://example.com',
        },
      },
    },
  },
];
const mcpProbe = spawnSync(process.execPath, [mcp, '--socket', socket], {
  encoding: 'utf8',
  shell: false,
  timeout: 30_000,
  input: `${mcpRequests.map((request) => JSON.stringify(request)).join('\n')}\n`,
  env: { PATH: process.env['PATH'] ?? '/usr/bin:/bin' },
});
if (mcpProbe.status !== 0) problems.push('MCP_PROBE_FAILED');
if (credentialShape.test(outputText(mcpProbe.stdout))) {
  problems.push('MCP_CREDENTIAL_SHAPE');
}

const mcpListProbe = spawnSync(process.execPath, [mcp, '--socket', socket], {
  encoding: 'utf8',
  shell: false,
  timeout: 10_000,
  input: `${JSON.stringify({
    jsonrpc: '2.0',
    id: 10,
    method: 'tools/list',
  })}\n`,
  env: { PATH: process.env['PATH'] ?? '/usr/bin:/bin' },
});
if (mcpListProbe.status !== 0) problems.push('MCP_LIST_PROBE_FAILED');
try {
  const listResponse = JSON.parse(outputText(mcpListProbe.stdout).trim()) as Record<
    string,
    unknown
  >;
  const result = listResponse['result'] as Record<string, unknown> | undefined;
  const tools = result?.['tools'];
  const names = Array.isArray(tools)
    ? tools.map((tool) =>
        typeof tool === 'object' && tool !== null
          ? (tool as Record<string, unknown>)['name']
          : null,
      )
    : [];
  if (
    JSON.stringify(names) !==
      JSON.stringify([
        'keychain_api_status',
        'keychain_api_call',
        'keychain_api_execute',
      ]) ||
    !Array.isArray(tools) ||
    (tools[0] as Record<string, unknown> | undefined)?.['annotations'] ===
      undefined ||
    ((tools[2] as Record<string, unknown> | undefined)?.['annotations'] as
      | Record<string, unknown>
      | undefined)?.['readOnlyHint'] !== false
  ) {
    problems.push('MCP_TOOL_CATALOG_INVALID');
  }
} catch {
  problems.push('MCP_TOOL_CATALOG_UNAVAILABLE');
}
if (credentialShape.test(outputText(mcpListProbe.stdout))) {
  problems.push('MCP_LIST_CREDENTIAL_SHAPE');
}

const cliProbe = spawnSync(compatibilityCli, ['status', '--socket', socket], {
  encoding: 'utf8',
  shell: false,
  timeout: 30_000,
  env: { PATH: process.env['PATH'] ?? '/usr/bin:/bin' },
});
if (cliProbe.status !== 0) problems.push('COMPATIBILITY_CLI_PROBE_FAILED');
if (
  credentialShape.test(
    outputText(cliProbe.stdout) + outputText(cliProbe.stderr),
  )
) {
  problems.push('COMPATIBILITY_CLI_CREDENTIAL_SHAPE');
}
try {
  const result = JSON.parse(outputText(cliProbe.stdout)) as Record<
    string,
    unknown
  >;
  if (
    result['outcome'] !== 'ok' ||
    result['keyExposed'] !== false ||
    result['keychainAccessed'] !== true
  ) {
    problems.push('COMPATIBILITY_CLI_STATUS_INVALID');
  }
} catch {
  problems.push('COMPATIBILITY_CLI_RESPONSE_INVALID');
}

const arbitraryProcessProbe = spawnSync(legacySafeWrapper, ['/usr/bin/true'], {
  encoding: 'utf8',
  shell: false,
  timeout: 5_000,
  env: { PATH: process.env['PATH'] ?? '/usr/bin:/bin' },
});
if (arbitraryProcessProbe.status !== 64) {
  problems.push('LEGACY_WRAPPER_ARBITRARY_PROCESS_NOT_BLOCKED');
}

try {
  const appendedAudit = readFileSync(auditLog)
    .subarray(auditStartBytes)
    .toString('utf8');
  const auditLines = appendedAudit.split('\n').filter((line) => line.length > 0);
  if (
    auditLines.length < mcpRequests.length + 1 ||
    auditLines.some((line) => {
      try {
        JSON.parse(line);
        return false;
      } catch {
        return true;
      }
    })
  ) {
    problems.push('AUDIT_JSONL_INVALID');
  }
} catch {
  problems.push('AUDIT_APPEND_UNAVAILABLE');
}

for (const logPath of [stdoutLog, auditLog]) {
  try {
    if (credentialShape.test(readFileSync(logPath, 'utf8'))) {
      problems.push(`POST_PROBE_LOG_CREDENTIAL_SHAPE:${logPath}`);
    }
  } catch {
    problems.push(`POST_PROBE_LOG_UNAVAILABLE:${logPath}`);
  }
}

// The MCP client's bounded pre-connect retry is the authoritative readiness
// wait after launchd restarts. Inspect the socket only after that wait settles.
try {
  const socketStat = lstatSync(socket);
  if (!socketStat.isSocket()) problems.push('BROKER_SOCKET_NOT_SOCKET');
  if ((socketStat.mode & 0o777) !== 0o600) problems.push('BROKER_SOCKET_MODE');
} catch {
  problems.push('BROKER_SOCKET_MISSING');
}

const responses = outputText(mcpProbe.stdout)
  .split('\n')
  .filter((line) => line.length > 0)
  .flatMap((line) => {
    try {
      return [JSON.parse(line) as Record<string, unknown>];
    } catch {
      return [];
    }
  });
const structured = (id: number): Record<string, unknown> => {
  const response = responses.find((entry) => entry['id'] === id);
  const result = response?.['result'];
  if (typeof result !== 'object' || result === null) return {};
  const content = (result as Record<string, unknown>)['structuredContent'];
  return typeof content === 'object' && content !== null
    ? (content as Record<string, unknown>)
    : {};
};

const status = structured(1);
if (
  status['outcome'] !== 'ok' ||
  status['keyExposed'] !== false ||
  status['keychainAccessed'] !== true
) {
  problems.push('CHANNEL_STATUS_INVALID');
}
const catalog = status['result'];
const catalogProviders =
  typeof catalog === 'object' && catalog !== null
    ? (catalog as Record<string, unknown>)['providers']
    : undefined;
if (
  !Array.isArray(catalogProviders) ||
  !catalogProviders.some(
    (provider) =>
      typeof provider === 'object' &&
      provider !== null &&
      (provider as Record<string, unknown>)['id'] === 'minds' &&
      (provider as Record<string, unknown>)['available'] === true,
  )
) {
  problems.push('MINDS_PROVIDER_UNAVAILABLE');
}

for (const [id, expectedError] of [
  [2, 'PROVIDER_NOT_ALLOWED'],
  [3, 'INVALID_MIND_ID'],
] as const) {
  const blocked = structured(id);
  if (
    blocked['outcome'] !== 'blocked' ||
    blocked['errorCode'] !== expectedError ||
    blocked['keychainAccessed'] !== false ||
    blocked['keyExposed'] !== false
  ) {
    problems.push(`PREFLIGHT_REJECTION_INVALID:${id}`);
  }
}

try {
  const config = readFileSync(codexConfig, 'utf8');
  if (!config.includes('[mcp_servers.continuum_keychain_api]')) {
    problems.push('CODEX_MCP_MISSING');
  }
  if (config.includes('[mcp_servers.continuum_minds_broker]')) {
    problems.push('CODEX_OLD_MCP_PRESENT');
  }
} catch {
  problems.push('CODEX_CONFIG_UNAVAILABLE');
}

try {
  const settings = JSON.parse(readFileSync(claudeSettings, 'utf8')) as Record<
    string,
    unknown
  >;
  const permissions = settings['permissions'];
  const allow =
    typeof permissions === 'object' && permissions !== null &&
    Array.isArray((permissions as Record<string, unknown>)['allow'])
      ? ((permissions as Record<string, unknown>)['allow'] as unknown[])
      : [];
  const channelRules = allow
    .filter(
      (entry): entry is string =>
        typeof entry === 'string' &&
        (entry.startsWith('mcp__continuum_keychain_api') ||
          entry.startsWith('mcp__continuum_minds_broker')),
    )
    .sort();
  const expectedRules = [
    'mcp__continuum_keychain_api__keychain_api_call',
    'mcp__continuum_keychain_api__keychain_api_status',
  ];
  if (JSON.stringify(channelRules) !== JSON.stringify(expectedRules)) {
    problems.push('CLAUDE_MCP_PERMISSION_MISMATCH');
  }
} catch {
  problems.push('CLAUDE_SETTINGS_UNAVAILABLE');
}

for (const [name, command, args] of [
  ['CODEX', codexBinary, ['mcp', 'get', 'continuum_keychain_api']],
  ['CLAUDE', 'claude', ['mcp', 'get', 'continuum_keychain_api']],
] as const) {
  const client = spawnSync(command, [...args], {
    encoding: 'utf8',
    shell: false,
    timeout: 20_000,
  });
  if (client.status !== 0) problems.push(`${name}_MCP_NOT_CONNECTED`);
  if (
    credentialShape.test(
      outputText(client.stdout) + outputText(client.stderr),
    )
  ) {
    problems.push(`${name}_MCP_CREDENTIAL_SHAPE`);
  }
}

const processScan = spawnSync('/bin/ps', ['eww', '-ax'], {
  encoding: 'utf8',
  shell: false,
});
if (processScan.status !== 0) {
  problems.push('PROCESS_ENVIRONMENT_SCAN_UNAVAILABLE');
} else {
  const processText = outputText(processScan.stdout);
  for (const service of keychainServices) {
    if (processText.includes(`${service}=`)) {
      problems.push(`KEY_PRESENT_IN_PROCESS_ENVIRONMENT:${service}`);
    }
  }
}

console.log(
  JSON.stringify(
    {
      outcome: problems.length === 0 ? 'passed' : 'failed',
      problems,
      broker,
      socket,
      providersVerified: ['minds'],
      mcpToolsVerified: [
        'keychain_api_status',
        'keychain_api_call',
        'keychain_api_execute',
      ],
      shellCompatibilityVerified: true,
      aclServicesVerified: keychainServices.length,
      keyValuesReadByVerifier: 0,
      keyExposed: false,
    },
    null,
    2,
  ),
);
if (problems.length > 0) process.exitCode = 1;
