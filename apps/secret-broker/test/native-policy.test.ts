import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

const nativeSource = readFileSync(
  resolve(import.meta.dirname, '../native/SecretBroker.swift'),
  'utf8',
);
const aclSource = readFileSync(
  resolve(import.meta.dirname, '../native/KeychainACLManager.swift'),
  'utf8',
);
const channelSource = readFileSync(
  resolve(import.meta.dirname, '../src/channel.ts'),
  'utf8',
);
const installerSource = readFileSync(
  resolve(import.meta.dirname, '../../../scripts/install-secret-broker.ts'),
  'utf8',
);
const builderSource = readFileSync(
  resolve(import.meta.dirname, '../../../scripts/build-secret-broker.ts'),
  'utf8',
);
const verifierSource = readFileSync(
  resolve(import.meta.dirname, '../../../scripts/verify-secret-broker.ts'),
  'utf8',
);
const verifier = resolve(
  import.meta.dirname,
  '../../../scripts/verify-secret-broker.ts',
);

describe('native provider policy invariants', () => {
  it('selects host, authentication, method, and effect from compiled definitions', () => {
    expect(nativeSource).toContain('private struct ProviderDefinition');
    expect(nativeSource).toContain('private struct OperationDefinition');
    expect(nativeSource).toContain('origin: "https://api.build.hellominds.ai"');
    expect(nativeSource).toContain(
      'authorization: .header(name: "X-Api-Key", prefix: "")',
    );
    expect(nativeSource).toContain(
      'request.httpMethod = call.operation.method.rawValue',
    );
    expect(nativeSource).toContain('guard operation.effect == .readOnly else');
    expect(nativeSource).toContain('guard operation.effect != .readOnly else');
    expect(nativeSource).toContain('try validateExecutionAuthorization(');
    expect(nativeSource).toContain('case "message.send"');
    expect(nativeSource).toContain('completionHandler(nil)');
  });

  it('resolves provider and operation before reading Keychain', () => {
    const resolution = nativeSource.indexOf(
      'let call = try resolveCall(',
    );
    const preflight = nativeSource.indexOf('let prepared = try prepareCall(call)');
    const keyLoad = nativeSource.indexOf(
      'output = try withKey(service: call.provider.keychainService)',
    );
    expect(resolution).toBeGreaterThan(0);
    expect(preflight).toBeGreaterThan(resolution);
    expect(keyLoad).toBeGreaterThan(preflight);
  });

  it('rejects caller-supplied routing material', () => {
    expect(nativeSource).toContain('let expectedKeys: Set<String> = action == "channel.execute"');
    expect(nativeSource).toContain('? ["providerId", "operationId", "arguments", "authorization"]');
    expect(nativeSource).toContain(': ["providerId", "operationId", "arguments"]');
    expect(nativeSource).toContain('"url": "https://example.com"');
    expect(nativeSource).toContain('throw BrokerError.blocked("UNEXPECTED_ARGUMENTS")');
    expect(channelSource).not.toContain('MINDS_BUILDER_API_KEY');
    expect(channelSource).not.toContain('api.build.hellominds.ai');
    expect(channelSource).not.toContain('X-Api-Key');
    expect(channelSource).not.toContain('security find-generic-password');
  });

  it('replaces every secret-read ACL instead of adding another one', () => {
    expect(aclSource).toContain('SecKeychainItemCopyAccess');
    expect(aclSource).toContain('SecAccessCopyMatchingACLList');
    expect(aclSource).toContain('SecACLSetContents');
    expect(aclSource).toContain(
      'let trustedApplicationDoesNotPrompt = SecKeychainPromptSelector()',
    );
    expect(aclSource).not.toContain('SecAccessCreate(');
  });

  it('writes each audit JSON line in one operation', () => {
    expect(nativeSource).toContain('data.append(0x0A)');
    expect(nativeSource).not.toContain(
      'FileHandle.standardError.write(Data([0x0A]))',
    );
  });

  it('bounds upstream bytes while receiving rather than after buffering', () => {
    expect(nativeSource).toContain('URLSessionDataDelegate');
    expect(nativeSource).toContain(
      'data.count > byteLimit - responseData.count',
    );
    expect(nativeSource).toContain('dataTask.cancel()');
    expect(nativeSource).not.toContain('responseData = data ?? Data()');
  });

  it('uses bounded buffered socket reads and separate read/execution slots', () => {
    expect(nativeSource).toContain('clientRequestTimeoutMilliseconds');
    expect(nativeSource).toContain('Darwin.poll(&state');
    expect(nativeSource).toContain('buffer = [UInt8](repeating: 0, count: 4 * 1024)');
    expect(nativeSource).toContain('DispatchSemaphore(value: clientReadLimit)');
    expect(nativeSource).toContain('DispatchSemaphore(value: concurrentLimit)');
    expect(nativeSource).not.toContain('Darwin.read(descriptor, &byte, 1)');
  });

  it('binds durable-task sends to their exact message and burns a replay token before Keychain or network', () => {
    expect(nativeSource).toContain(
      'continuum.minds-broker-execution.v2',
    );
    expect(nativeSource).toContain('private final class ExecutionClaimLedger');
    expect(nativeSource).toContain('BROKER_EXECUTION_AUTHORIZATION_REPLAY');
    expect(nativeSource).toContain('O_NOFOLLOW');
    expect(nativeSource).toContain('Darwin.fsync');
    expect(nativeSource).toContain(
      'requestSha256 == sha256UTF8(messageText)',
    );
    const durableClaim = nativeSource.indexOf(
      'try executionClaims.claimBeforeExternalEffect(',
    );
    const keyLoad = nativeSource.indexOf(
      'output = try withKey(service: call.provider.keychainService)',
    );
    expect(durableClaim).toBeGreaterThan(0);
    expect(durableClaim).toBeLessThan(keyLoad);
  });

  it('requires macOS owner presence for every external effect before claim, Keychain, or network', () => {
    expect(nativeSource).toContain('import LocalAuthentication');
    expect(nativeSource).toContain('private func requireOwnerPresence(');
    expect(nativeSource).toContain('.deviceOwnerAuthentication');
    expect(nativeSource).toContain('BROKER_USER_PRESENCE_UNAVAILABLE');
    expect(nativeSource).toContain('BROKER_USER_PRESENCE_DENIED');
    expect(nativeSource).toContain('request fingerprint');
    expect(nativeSource).toContain(
      'authorization.protocolVersion == durableExecutionAuthorizationProtocol',
    );
    const presenceGate = nativeSource.indexOf('try requireOwnerPresence(');
    const durableClaim = nativeSource.indexOf(
      'try executionClaims.claimBeforeExternalEffect(',
    );
    const keyLoad = nativeSource.indexOf(
      'output = try withKey(service: call.provider.keychainService)',
    );
    expect(presenceGate).toBeGreaterThan(0);
    expect(presenceGate).toBeLessThan(durableClaim);
    expect(presenceGate).toBeLessThan(keyLoad);
    expect(builderSource).toContain("'LocalAuthentication'");
  });

  it('rejects a mutable, linked, or symlinked trusted-application path', () => {
    expect(aclSource).toContain('(applicationInfo.st_mode & S_IFMT) == S_IFREG');
    expect(aclSource).toContain('applicationInfo.st_nlink == 1');
    expect(aclSource).toContain('(applicationInfo.st_mode & 0o022) == 0');
    expect(aclSource).toContain(
      'applicationURL.resolvingSymlinksInPath().path == canonicalPath',
    );
    expect(aclSource.indexOf('validateTrustedApplicationPath(applicationPath)'))
      .toBeLessThan(aclSource.indexOf('findItem(service: service'));
  });

  it('installs the source-built channel while keeping the shell CLI read-only', () => {
    expect(installerSource).toContain("['channel.js', 'cli.js', 'mcp-server.js'].map(");
    expect(installerSource).toContain('source: resolve(sourceClient, file)');
    expect(installerSource).toContain("clientFiles: ['channel.js', 'cli.js', 'mcp-server.js']");
    expect(installerSource).toContain("resolve(userHome, '.local/bin')");
    expect(installerSource).toContain("resolve(localBinRoot, 'continuum-minds')");
    expect(installerSource).toContain('status|list|get|balance|usage|history');
    expect(installerSource).toContain('buildManifestVerified: true');
    expect(installerSource).toContain('transactionCommitted: true');
    expect(installerSource).toContain('for (const plan of [...applied].reverse())');
    expect(installerSource).toContain(
      'Secret Broker must be stopped and its socket removed before installation',
    );
    expect(installerSource).not.toContain('security find-generic-password');
    expect(installerSource).not.toContain('MINDS_BUILDER_API_KEY');
  });

  it('returns a structured failure receipt when the host install is absent', () => {
    const fakeHome = mkdtempSync(resolve(tmpdir(), 'continuum-broker-verify-'));
    try {
      const result = spawnSync(process.execPath, [verifier], {
        encoding: 'utf8',
        env: {
          HOME: fakeHome,
          PATH: '/usr/bin:/bin',
          USER: 'continuum-fixture',
        },
        shell: false,
        timeout: 10_000,
      });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stderr).not.toContain('ENOENT');
      const receipt = JSON.parse(result.stdout) as {
        outcome: string;
        problems: string[];
        keyValuesReadByVerifier: number;
      };
      expect(receipt.outcome).toBe('failed');
      expect(receipt.problems).toContain('LAUNCH_AGENT_UNAVAILABLE');
      expect(receipt.keyValuesReadByVerifier).toBe(0);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('binds build, transactional install, and host verification with manifests', () => {
    expect(builderSource).toContain(
      "protocol: 'continuum.secret-broker.build-manifest.v1'",
    );
    expect(builderSource).toContain('inputs: relativeHashMap(buildInputs)');
    expect(builderSource).toContain(
      'artifacts: relativeHashMap(installArtifacts)',
    );
    expect(builderSource).toContain("'-module-cache-path'");
    expect(builderSource.indexOf('rmSync(moduleCacheRoot'))
      .toBeLessThan(builderSource.indexOf('renameSync(stagingRoot, outputRoot)'));
    expect(installerSource).toContain(
      "const INSTALL_STATE_PROTOCOL = 'continuum.secret-broker.install-state.v1'",
    );
    expect(installerSource.indexOf('for (const plan of plans) applyPlan(plan)'))
      .toBeLessThan(installerSource.indexOf('applyPlan(statePlan)'));
    expect(verifierSource).toContain('INSTALLED_FILE_DIGEST_MISMATCH');
    expect(verifierSource).toContain('INSTALLED_BUILD_MANIFEST_MISMATCH');
    expect(verifierSource).toContain('INSTALLED_BUILD_NOT_CURRENT_SOURCE');
    expect(verifierSource).toContain('MCP_TOOL_CATALOG_INVALID');
  });
});
