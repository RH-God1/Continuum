import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const nativeRoot = resolve(projectRoot, 'apps/secret-broker/native');
const distRoot = resolve(projectRoot, 'apps/secret-broker/dist');
const outputRoot = resolve(projectRoot, 'apps/secret-broker/dist/native');
const manifestPath = resolve(distRoot, 'install-manifest.json');
mkdirSync(distRoot, { recursive: true, mode: 0o700 });
if (realpathSync(distRoot) !== distRoot) {
  throw new Error('secret broker dist root must be a canonical directory');
}
if (existsSync(outputRoot)) {
  const metadata = lstatSync(outputRoot);
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
    throw new Error('secret broker native output must be a real directory');
  }
  if (realpathSync(outputRoot) !== outputRoot) {
    throw new Error('secret broker native output must be canonical');
  }
}

const run = (command: string, args: readonly string[]): void => {
  const result = spawnSync(command, [...args], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: 'inherit',
    shell: false,
  });
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(
      `secret broker build step failed: ${[command, ...args].join(' ')}`,
    );
  }
};

const sha256 = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const relativeHashMap = (paths: readonly string[]): Record<string, string> =>
  Object.fromEntries(
    paths
      .map((path) => [relative(projectRoot, path), sha256(path)] as const)
      .sort(([left], [right]) => left.localeCompare(right)),
  );

const stagingRoot = realpathSync(
  mkdtempSync(resolve(distRoot, '.continuum-secret-broker-build-')),
);
const rollbackRoot = `${stagingRoot}.previous`;
const broker = resolve(outputRoot, 'continuum-secret-broker');
const aclManager = resolve(outputRoot, 'continuum-keychain-acl');
const brokerBuilding = resolve(stagingRoot, 'continuum-secret-broker');
const aclManagerBuilding = resolve(stagingRoot, 'continuum-keychain-acl');
const moduleCacheRoot = resolve(stagingRoot, '.swift-module-cache');

try {
  // Keep compiler caches inside the disposable staging tree. Letting swiftc
  // fall back to ~/.cache makes a repository build mutate unrelated user
  // state, fails in restricted environments, and leaves residue that the
  // project's build/cleanup accounting cannot see.
  mkdirSync(moduleCacheRoot, { recursive: true, mode: 0o700 });
  run('xcrun', [
    'swiftc',
    '-O',
    '-module-cache-path',
    moduleCacheRoot,
    '-framework',
    'Security',
    '-framework',
    'LocalAuthentication',
    '-o',
    brokerBuilding,
    resolve(nativeRoot, 'SecretBroker.swift'),
  ]);
  run('xcrun', [
    'swiftc',
    '-O',
    '-module-cache-path',
    moduleCacheRoot,
    '-framework',
    'Security',
    '-o',
    aclManagerBuilding,
    resolve(nativeRoot, 'KeychainACLManager.swift'),
  ]);

  run('codesign', [
    '--force',
    '--sign',
    '-',
    '--options',
    'runtime',
    '--identifier',
    'com.continuum.secret-broker',
    brokerBuilding,
  ]);
  run('codesign', [
    '--force',
    '--sign',
    '-',
    '--options',
    'runtime',
    '--identifier',
    'com.continuum.keychain-acl',
    aclManagerBuilding,
  ]);
  run('codesign', ['--verify', '--strict', '--verbose=2', brokerBuilding]);
  run('codesign', ['--verify', '--strict', '--verbose=2', aclManagerBuilding]);
  run(brokerBuilding, ['--self-test']);
  run(aclManagerBuilding, ['--self-test']);
  chmodSync(brokerBuilding, 0o500);
  chmodSync(aclManagerBuilding, 0o500);
  rmSync(moduleCacheRoot, { recursive: true, force: false });

  if (existsSync(outputRoot)) renameSync(outputRoot, rollbackRoot);
  try {
    renameSync(stagingRoot, outputRoot);
  } catch (error) {
    if (existsSync(rollbackRoot) && !existsSync(outputRoot)) {
      renameSync(rollbackRoot, outputRoot);
    }
    throw error;
  }
  if (existsSync(rollbackRoot)) {
    rmSync(rollbackRoot, { recursive: true, force: true });
  }
} finally {
  if (existsSync(stagingRoot)) {
    rmSync(stagingRoot, { recursive: true, force: true });
  }
  if (existsSync(rollbackRoot)) {
    if (!existsSync(outputRoot)) renameSync(rollbackRoot, outputRoot);
    else rmSync(rollbackRoot, { recursive: true, force: true });
  }
}

const buildInputs = [
  resolve(projectRoot, 'apps/secret-broker/package.json'),
  resolve(projectRoot, 'apps/secret-broker/tsconfig.build.json'),
  resolve(projectRoot, 'apps/secret-broker/src/channel.ts'),
  resolve(projectRoot, 'apps/secret-broker/src/cli.ts'),
  resolve(projectRoot, 'apps/secret-broker/src/mcp-server.ts'),
  resolve(nativeRoot, 'SecretBroker.swift'),
  resolve(nativeRoot, 'KeychainACLManager.swift'),
  resolve(
    projectRoot,
    'apps/secret-broker/launchd/com.continuum.secret-broker.plist.template',
  ),
] as const;
const installArtifacts = [
  resolve(outputRoot, 'continuum-secret-broker'),
  resolve(outputRoot, 'continuum-keychain-acl'),
  resolve(distRoot, 'src/channel.js'),
  resolve(distRoot, 'src/cli.js'),
  resolve(distRoot, 'src/mcp-server.js'),
] as const;
const manifestTemporary = `${manifestPath}.building-${randomUUID()}`;
try {
  writeFileSync(
    manifestTemporary,
    `${JSON.stringify(
      {
        protocol: 'continuum.secret-broker.build-manifest.v1',
        inputs: relativeHashMap(buildInputs),
        artifacts: relativeHashMap(installArtifacts),
      },
      null,
      2,
    )}\n`,
    { encoding: 'utf8', mode: 0o400 },
  );
  chmodSync(manifestTemporary, 0o400);
  renameSync(manifestTemporary, manifestPath);
} finally {
  if (existsSync(manifestTemporary)) rmSync(manifestTemporary, { force: true });
}

console.log(
  JSON.stringify(
    {
      outcome: 'secret_broker_native_build_passed',
      broker,
      aclManager,
      manifest: manifestPath,
      keyValuesRead: 0,
      networkCalls: 0,
    },
    null,
    2,
  ),
);
