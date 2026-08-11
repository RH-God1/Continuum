import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
  type Stats,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUILD_MANIFEST_PROTOCOL =
  'continuum.secret-broker.build-manifest.v1';
const INSTALL_STATE_PROTOCOL = 'continuum.secret-broker.install-state.v1';
const SHA256_PATTERN = /^[a-f0-9]{64}$/u;

if (process.argv.length !== 2) {
  throw new Error('install-secret-broker does not accept arguments');
}

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const userHome = homedir();
const installRoot = resolve(
  userHome,
  'Library/Application Support/ContinuumSecretBroker',
);
const binRoot = resolve(installRoot, 'bin');
const clientRoot = resolve(installRoot, 'client');
const runRoot = resolve(installRoot, 'run');
const logRoot = resolve(installRoot, 'logs');
const launchAgent = resolve(
  userHome,
  'Library/LaunchAgents/com.continuum.secret-broker.plist',
);
const sourceNative = resolve(projectRoot, 'apps/secret-broker/dist/native');
const sourceClient = resolve(projectRoot, 'apps/secret-broker/dist/src');
const sourceManifest = resolve(
  projectRoot,
  'apps/secret-broker/dist/install-manifest.json',
);
const broker = resolve(binRoot, 'continuum-secret-broker');
const aclManager = resolve(binRoot, 'continuum-keychain-acl');
const socket = resolve(runRoot, 'broker.sock');
const localBinRoot = resolve(userHome, '.local/bin');
const compatibilityCli = resolve(localBinRoot, 'continuum-minds');
const legacySafeWrapper = resolve(localBinRoot, 'with-minds-keychain');
const installedBuildManifest = resolve(installRoot, 'build-manifest.json');
const installedState = resolve(installRoot, 'install-state.json');
const transactionId = randomUUID();

type HashMap = Record<string, string>;
type BuildManifest = {
  protocol: string;
  inputs: HashMap;
  artifacts: HashMap;
};
type FilePlan = {
  destination: string;
  mode: number;
  source?: string;
  content?: string;
  staged: string;
  previous: string;
  existing?: Stats | undefined;
  sha256?: string;
};
type FilePlanInput = Omit<FilePlan, 'staged' | 'previous'>;

const sha256Bytes = (value: string | Buffer): string =>
  createHash('sha256').update(value).digest('hex');
const sha256File = (path: string): string => sha256Bytes(readFileSync(path));

const lstatIfPresent = (path: string): Stats | undefined => {
  try {
    return lstatSync(path);
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ENOENT'
    ) {
      return undefined;
    }
    throw error;
  }
};

const requireRegularFile = (path: string, label: string): Stats => {
  const metadata = lstatIfPresent(path);
  if (
    metadata === undefined ||
    metadata.isSymbolicLink() ||
    !metadata.isFile() ||
    metadata.nlink !== 1 ||
    realpathSync(path) !== path
  ) {
    throw new Error(`${label} must be a canonical, singly linked regular file: ${path}`);
  }
  return metadata;
};

const requireHashMap = (value: unknown, label: string): HashMap => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  const entries = Object.entries(value);
  if (
    entries.length === 0 ||
    entries.some(
      ([path, digest]) =>
        path.length === 0 ||
        isAbsolute(path) ||
        typeof digest !== 'string' ||
        !SHA256_PATTERN.test(digest),
    )
  ) {
    throw new Error(`${label} contains an invalid path or SHA-256 digest`);
  }
  return Object.fromEntries(entries.sort(([left], [right]) => left.localeCompare(right)));
};

requireRegularFile(sourceManifest, 'build manifest');
const parsedManifest = JSON.parse(readFileSync(sourceManifest, 'utf8')) as Record<
  string,
  unknown
>;
if (
  Object.keys(parsedManifest).sort().join(',') !==
    'artifacts,inputs,protocol' ||
  parsedManifest['protocol'] !== BUILD_MANIFEST_PROTOCOL
) {
  throw new Error('secret broker build manifest protocol or shape is invalid');
}
const buildManifest: BuildManifest = {
  protocol: BUILD_MANIFEST_PROTOCOL,
  inputs: requireHashMap(parsedManifest['inputs'], 'build manifest inputs'),
  artifacts: requireHashMap(
    parsedManifest['artifacts'],
    'build manifest artifacts',
  ),
};

const resolveManifestPath = (relativePath: string): string => {
  const absolute = resolve(projectRoot, relativePath);
  if (absolute === projectRoot || !absolute.startsWith(`${projectRoot}${sep}`)) {
    throw new Error(`build manifest path escapes the project: ${relativePath}`);
  }
  return absolute;
};
for (const [relativePath, expectedHash] of Object.entries({
  ...buildManifest.inputs,
  ...buildManifest.artifacts,
})) {
  const absolute = resolveManifestPath(relativePath);
  requireRegularFile(absolute, 'manifest-bound build file');
  if (sha256File(absolute) !== expectedHash) {
    throw new Error(`build manifest digest mismatch: ${relativePath}`);
  }
}

const expectedArtifactPaths = [
  'apps/secret-broker/dist/native/continuum-keychain-acl',
  'apps/secret-broker/dist/native/continuum-secret-broker',
  'apps/secret-broker/dist/src/channel.js',
  'apps/secret-broker/dist/src/cli.js',
  'apps/secret-broker/dist/src/mcp-server.js',
].sort();
if (
  JSON.stringify(Object.keys(buildManifest.artifacts).sort()) !==
  JSON.stringify(expectedArtifactPaths)
) {
  throw new Error('build manifest artifact set is incomplete or unexpected');
}

const socketMetadata = lstatIfPresent(socket);
if (socketMetadata !== undefined) {
  throw new Error(
    'Secret Broker must be stopped and its socket removed before installation',
  );
}

const ensurePrivateDirectory = (path: string): void => {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const metadata = lstatSync(path);
  if (
    metadata.isSymbolicLink() ||
    !metadata.isDirectory() ||
    realpathSync(path) !== path
  ) {
    throw new Error(`install directory must be canonical: ${path}`);
  }
  chmodSync(path, 0o700);
};
for (const directory of [
  installRoot,
  binRoot,
  clientRoot,
  runRoot,
  logRoot,
  localBinRoot,
]) {
  ensurePrivateDirectory(directory);
}
ensurePrivateDirectory(dirname(launchAgent));

const shellQuote = (value: string): string =>
  `'${value.replaceAll("'", `'\\''`)}'`;
const compatibilityText = [
  '#!/bin/zsh',
  'set -euo pipefail',
  '',
  `exec ${shellQuote(process.execPath)} ${shellQuote(resolve(clientRoot, 'cli.js'))} "$@"`,
  '',
].join('\n');
const legacyWrapperText = [
  '#!/bin/zsh',
  'set -euo pipefail',
  '',
  'case "${1-}" in',
  '  status|list|get|balance|usage|history)',
  `    exec ${shellQuote(compatibilityCli)} "$@"`,
  '    ;;',
  '  mind)',
  '    if [[ "${2-}" == "show" ]]; then',
  `      exec ${shellQuote(compatibilityCli)} "$@"`,
  '    fi',
  '    ;;',
  'esac',
  'print -u2 "拒绝：此兼容入口只允许调用只读 Secret Broker 命令，不能向任意进程注入 API Key。"',
  'exit 64',
  '',
].join('\n');
const templatePath = resolve(
  projectRoot,
  'apps/secret-broker/launchd/com.continuum.secret-broker.plist.template',
);
const template = readFileSync(templatePath, 'utf8');
const plist = template
  .replace('__BROKER_EXECUTABLE__', broker)
  .replace('__BROKER_SOCKET__', socket)
  .replace('__BROKER_STDOUT__', resolve(logRoot, 'stdout.log'))
  .replace('__BROKER_STDERR__', resolve(logRoot, 'audit.log'));
if (plist.includes('__BROKER_')) {
  throw new Error('LaunchAgent template contains unresolved placeholders');
}

const planInputs: FilePlanInput[] = [
  {
    source: resolve(sourceNative, 'continuum-secret-broker'),
    destination: broker,
    mode: 0o500,
  },
  {
    source: resolve(sourceNative, 'continuum-keychain-acl'),
    destination: aclManager,
    mode: 0o500,
  },
  ...['channel.js', 'cli.js', 'mcp-server.js'].map(
    (file): FilePlanInput => ({
      source: resolve(sourceClient, file),
      destination: resolve(clientRoot, file),
      mode: 0o400,
    }),
  ),
  { content: compatibilityText, destination: compatibilityCli, mode: 0o500 },
  { content: legacyWrapperText, destination: legacySafeWrapper, mode: 0o500 },
  { content: plist, destination: launchAgent, mode: 0o600 },
  { source: sourceManifest, destination: installedBuildManifest, mode: 0o400 },
];
const plans: FilePlan[] = planInputs.map((plan) => ({
  ...plan,
  staged: `${plan.destination}.installing-${transactionId}`,
  previous: `${plan.destination}.previous-${transactionId}`,
}));

const preparePlan = (plan: FilePlan): void => {
  if (lstatIfPresent(plan.staged) !== undefined || lstatIfPresent(plan.previous) !== undefined) {
    throw new Error(`install transaction path already exists: ${plan.destination}`);
  }
  plan.existing = lstatIfPresent(plan.destination);
  if (plan.existing !== undefined) {
    requireRegularFile(plan.destination, 'existing installed file');
  }
  if (plan.source !== undefined) {
    requireRegularFile(plan.source, 'install source');
    copyFileSync(plan.source, plan.staged);
  } else if (plan.content !== undefined) {
    writeFileSync(plan.staged, plan.content, {
      encoding: 'utf8',
      flag: 'wx',
      mode: plan.mode,
    });
  } else {
    throw new Error(`install plan has no source or content: ${plan.destination}`);
  }
  chmodSync(plan.staged, plan.mode);
  requireRegularFile(plan.staged, 'staged install file');
  plan.sha256 = sha256File(plan.staged);
};
for (const plan of plans) preparePlan(plan);

const obsoleteClientPaths = [
  'broker-client.js',
  'protocol.js',
  'tooling.js',
].map((file) => resolve(clientRoot, file));
const obsoletePlans = obsoleteClientPaths.map((destination) => {
  const existing = lstatIfPresent(destination);
  if (existing !== undefined) requireRegularFile(destination, 'obsolete client');
  return {
    destination,
    existing,
    previous: `${destination}.obsolete-${transactionId}`,
  };
});

const installStateText = `${JSON.stringify(
  {
    protocol: INSTALL_STATE_PROTOCOL,
    transactionId,
    buildManifestSha256: sha256File(sourceManifest),
    installedFiles: plans
      .map((plan) => ({
        path: plan.destination,
        mode: plan.mode,
        sha256: plan.sha256,
      }))
      .sort((left, right) => left.path.localeCompare(right.path)),
    obsoleteClientFilesAbsent: obsoleteClientPaths.sort(),
  },
  null,
  2,
)}\n`;
const statePlan: FilePlan = {
  destination: installedState,
  content: installStateText,
  mode: 0o400,
  staged: `${installedState}.installing-${transactionId}`,
  previous: `${installedState}.previous-${transactionId}`,
};
preparePlan(statePlan);

const sameIdentity = (left: Stats, right: Stats): boolean =>
  left.dev === right.dev && left.ino === right.ino;
const applied: FilePlan[] = [];
const quarantined: typeof obsoletePlans = [];
let committed = false;

const applyPlan = (plan: FilePlan): void => {
  const current = lstatIfPresent(plan.destination);
  if (
    (plan.existing === undefined && current !== undefined) ||
    (plan.existing !== undefined &&
      (current === undefined || !sameIdentity(plan.existing, current)))
  ) {
    throw new Error(`install destination changed during staging: ${plan.destination}`);
  }
  if (plan.existing !== undefined) renameSync(plan.destination, plan.previous);
  try {
    renameSync(plan.staged, plan.destination);
    applied.push(plan);
  } catch (error) {
    if (plan.existing !== undefined && existsSync(plan.previous)) {
      renameSync(plan.previous, plan.destination);
    }
    throw error;
  }
};

try {
  for (const plan of plans) applyPlan(plan);
  for (const obsolete of obsoletePlans) {
    if (obsolete.existing === undefined) continue;
    const current = lstatIfPresent(obsolete.destination);
    if (current === undefined || !sameIdentity(obsolete.existing, current)) {
      throw new Error(`obsolete client changed during staging: ${obsolete.destination}`);
    }
    renameSync(obsolete.destination, obsolete.previous);
    quarantined.push(obsolete);
  }
  applyPlan(statePlan);
  committed = true;
} catch (error) {
  for (const plan of [...applied].reverse()) {
    rmSync(plan.destination, { force: true });
    if (plan.existing !== undefined && existsSync(plan.previous)) {
      renameSync(plan.previous, plan.destination);
    }
  }
  for (const obsolete of [...quarantined].reverse()) {
    if (existsSync(obsolete.previous)) {
      renameSync(obsolete.previous, obsolete.destination);
    }
  }
  throw error;
} finally {
  for (const plan of [...plans, statePlan]) {
    if (existsSync(plan.staged)) rmSync(plan.staged, { force: true });
    if (committed && existsSync(plan.previous)) {
      rmSync(plan.previous, { force: true });
    }
  }
  if (committed) {
    for (const obsolete of obsoletePlans) {
      if (existsSync(obsolete.previous)) rmSync(obsolete.previous, { force: true });
    }
  }
}

console.log(
  JSON.stringify(
    {
      outcome: 'secret_channel_files_installed',
      transactionId,
      installRoot,
      broker,
      aclManager,
      clientRoot,
      clientFiles: ['channel.js', 'cli.js', 'mcp-server.js'],
      compatibilityCli,
      legacySafeWrapper,
      socket,
      launchAgent,
      installedState,
      buildManifestVerified: true,
      transactionCommitted: true,
      keyValuesRead: 0,
      next: 'rebind and verify each Keychain ACL before starting the LaunchAgent',
    },
    null,
    2,
  ),
);
