import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
} from 'node:fs';
import type { Stats } from 'node:fs';
import {
  isAbsolute,
  dirname,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';

export const BUILD_IDENTITY_PROTOCOL =
  'continuum.product-identity.unsigned-local.v1' as const;
export const BUILD_INPUT_MANIFEST_PROTOCOL =
  'continuum.desktop-build-input-manifest.v1' as const;

const PRODUCT_ID = 'continuum' as const;
const BUNDLE_IDENTIFIER = 'app.continuum.desktop-launcher' as const;
const BUILD_EVIDENCE_RELATIVE_PATH =
  'apps/desktop/dist/Continuum.app' as const;
const INSTALLED_LAUNCHER_PATH = '/Users/r/Desktop/Continuum.app' as const;
const RECORD_RELATIVE_PATH =
  'Contents/Resources/ContinuumBuildIdentity.json' as const;
const OUTPUT_COMPONENT_PATHS = [
  'Contents/Info.plist',
  'Contents/MacOS/Continuum',
  'Contents/PkgInfo',
] as const;
const LAUNCHER_TEMPLATE_RELATIVE_PATH =
  'apps/desktop/launcher-template.zsh' as const;
const PROJECT_ROOT_PLACEHOLDER = '__CONTINUUM_PROJECT_ROOT__' as const;
const ROOT_BINDING_PLACEHOLDER =
  '__CONTINUUM_AUTHORITATIVE_ROOT_BINDING__' as const;

type Sha256Digest = `sha256:${string}`;
export type BundleRole = 'build_evidence' | 'installed_launcher';

export interface AuthoritativeRootBinding {
  readonly canonicalPath: string;
  readonly sha256: Sha256Digest;
}

export interface SourceWorktreeState {
  readonly disposition: 'clean' | 'dirty';
  readonly trackedDiffSha256: Sha256Digest;
  readonly untrackedManifestSha256: Sha256Digest;
  readonly untrackedFileCount: number;
  readonly combinedSha256: Sha256Digest;
}

export interface BuildInputManifestSummary {
  readonly protocol: typeof BUILD_INPUT_MANIFEST_PROTOCOL;
  readonly fileCount: number;
  readonly sha256: Sha256Digest;
}

export interface OutputComponentIdentity {
  readonly path: (typeof OUTPUT_COMPONENT_PATHS)[number];
  readonly mode: number;
  readonly sha256: Sha256Digest;
}

export interface ContinuumBuildIdentityV1 {
  readonly protocol: typeof BUILD_IDENTITY_PROTOCOL;
  readonly productId: typeof PRODUCT_ID;
  readonly bundleIdentifier: typeof BUNDLE_IDENTIFIER;
  readonly bundleRole: BundleRole;
  readonly authoritativeRootBinding: AuthoritativeRootBinding;
  readonly sourceCommit: string;
  readonly sourceWorktreeState: SourceWorktreeState;
  readonly buildInputManifest: BuildInputManifestSummary;
  readonly outputComponents: readonly OutputComponentIdentity[];
}

export type ProductIdentityErrorCode =
  | 'AUTHORITATIVE_ROOT_INVALID'
  | 'GIT_COMMON_DIR_MISMATCH'
  | 'WORKTREE_POINTER_INVALID'
  | 'PATH_CLASSIFICATION_QUARANTINED'
  | 'BUILD_INPUT_MANIFEST_DRIFT'
  | 'SOURCE_COMMIT_DRIFT'
  | 'SOURCE_WORKTREE_DRIFT'
  | 'ROOT_BINDING_MISMATCH'
  | 'BUILD_IDENTITY_SCHEMA_INVALID'
  | 'BUILD_IDENTITY_NON_CANONICAL'
  | 'OUTPUT_COMPONENT_SET_MISMATCH'
  | 'OUTPUT_COMPONENT_DIGEST_MISMATCH'
  | 'BUNDLE_ROLE_OR_LOCATION_MISMATCH'
  | 'UNSUPPORTED_SIGNING_ENVELOPE';

export class ProductIdentityError extends Error {
  readonly code: ProductIdentityErrorCode;

  constructor(code: ProductIdentityErrorCode, message: string) {
    super(message);
    this.name = 'ProductIdentityError';
    this.code = code;
  }
}

const fail = (
  code: ProductIdentityErrorCode,
  message: string,
): never => {
  throw new ProductIdentityError(code, message);
};

const sha256 = (bytes: string | Buffer): Sha256Digest =>
  `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

const lengthPrefixedDigest = (
  domain: string,
  fields: readonly (string | Buffer)[],
): Sha256Digest => {
  const hash = createHash('sha256');
  hash.update(`${domain}\0`, 'utf8');
  for (const field of fields) {
    const bytes = Buffer.isBuffer(field) ? field : Buffer.from(field, 'utf8');
    const length = Buffer.allocUnsafe(8);
    length.writeBigUInt64BE(BigInt(bytes.length));
    hash.update(length);
    hash.update(bytes);
  }
  return `sha256:${hash.digest('hex')}`;
};

const byteOrder = (left: string, right: string): number =>
  Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));

const pathIsInside = (parent: string, candidate: string): boolean => {
  const delta = relative(parent, candidate);
  return delta === '' || (!delta.startsWith(`..${sep}`) && delta !== '..' && !isAbsolute(delta));
};

const noFollowRegularFile = (
  path: string,
  code: ProductIdentityErrorCode,
  description: string,
): Stats => {
  const state = lstatSync(path, { bigint: false, throwIfNoEntry: false });
  if (state === undefined || state.isSymbolicLink() || !state.isFile()) {
    return fail(code, `${description} must be a regular non-symbolic-link file`);
  }
  if (state.nlink > 1) {
    return fail(code, `${description} must not be a hard-linked file`);
  }
  return state;
};

const relativeAncestors = (relativePath: string): readonly string[] => {
  const result: string[] = [];
  let current = dirname(relativePath);
  while (current !== '.' && current !== '') {
    result.unshift(current);
    current = dirname(current);
  }
  return result;
};

const requireNoFollowAncestors = (
  root: string,
  relativePath: string,
  code: ProductIdentityErrorCode,
  description: string,
): void => {
  for (const ancestor of relativeAncestors(relativePath)) {
    noFollowDirectory(resolve(root, ancestor), code, `${description} ancestor ${ancestor}`);
  }
};

const canonicalGitEnvironment = (): NodeJS.ProcessEnv => {
  const environment: NodeJS.ProcessEnv = {
    PATH: process.env['PATH'] ?? '/usr/bin:/bin:/usr/sbin:/sbin',
    LANG: 'C',
    LC_ALL: 'C',
    HOME: process.env['HOME'],
    XDG_CONFIG_HOME: process.env['XDG_CONFIG_HOME'],
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_OPTIONAL_LOCKS: '0',
  };
  for (const key of Object.keys(environment)) {
    if (environment[key] === undefined) delete environment[key];
  }
  return environment;
};

const noFollowDirectory = (
  path: string,
  code: ProductIdentityErrorCode,
  description: string,
): Stats => {
  const state = lstatSync(path, { bigint: false, throwIfNoEntry: false });
  if (state === undefined || state.isSymbolicLink() || !state.isDirectory()) {
    return fail(code, `${description} must be a non-symbolic-link directory`);
  }
  return state;
};

const runGitBuffer = (
  root: string,
  args: readonly string[],
  failureCode: ProductIdentityErrorCode = 'AUTHORITATIVE_ROOT_INVALID',
): Buffer => {
  const result = spawnSync('/usr/bin/git', args, {
    cwd: root,
    env: canonicalGitEnvironment(),
    maxBuffer: 128 * 1024 * 1024,
    shell: false,
  });
  if (result.error !== undefined || result.status !== 0) {
    return fail(failureCode, `Git command failed: git ${args.join(' ')}`);
  }
  return result.stdout;
};

const runGitText = (
  root: string,
  args: readonly string[],
  failureCode: ProductIdentityErrorCode = 'AUTHORITATIVE_ROOT_INVALID',
): string => runGitBuffer(root, args, failureCode).toString('utf8').trim();

const validateAuthoritativeRoot = (authoritativeRoot: string): string => {
  if (!isAbsolute(authoritativeRoot)) {
    return fail(
      'AUTHORITATIVE_ROOT_INVALID',
      'Authoritative Root must be an absolute canonical path',
    );
  }
  noFollowDirectory(
    authoritativeRoot,
    'AUTHORITATIVE_ROOT_INVALID',
    'Authoritative Root',
  );
  let canonicalRoot: string;
  try {
    canonicalRoot = realpathSync(authoritativeRoot);
  } catch {
    return fail(
      'AUTHORITATIVE_ROOT_INVALID',
      'Authoritative Root cannot be resolved',
    );
  }
  if (canonicalRoot !== authoritativeRoot) {
    return fail(
      'AUTHORITATIVE_ROOT_INVALID',
      'Authoritative Root input is not its canonical path',
    );
  }

  const reportedTopLevel = runGitText(canonicalRoot, [
    'rev-parse',
    '--show-toplevel',
  ]);
  let canonicalTopLevel: string;
  try {
    canonicalTopLevel = realpathSync(reportedTopLevel);
  } catch {
    return fail(
      'AUTHORITATIVE_ROOT_INVALID',
      'Git top-level cannot be resolved',
    );
  }
  if (canonicalTopLevel !== canonicalRoot) {
    return fail(
      'AUTHORITATIVE_ROOT_INVALID',
      'Git top-level does not equal the trusted Authoritative Root',
    );
  }

  const expectedGitDirectory = join(canonicalRoot, '.git');
  noFollowDirectory(
    expectedGitDirectory,
    'GIT_COMMON_DIR_MISMATCH',
    'Authoritative Git directory',
  );
  const reportedCommonDirectory = runGitText(
    canonicalRoot,
    ['rev-parse', '--git-common-dir'],
    'GIT_COMMON_DIR_MISMATCH',
  );
  const commonDirectory = isAbsolute(reportedCommonDirectory)
    ? reportedCommonDirectory
    : resolve(canonicalRoot, reportedCommonDirectory);
  let canonicalCommonDirectory: string;
  let canonicalExpectedGitDirectory: string;
  try {
    canonicalCommonDirectory = realpathSync(commonDirectory);
    canonicalExpectedGitDirectory = realpathSync(expectedGitDirectory);
  } catch {
    return fail(
      'GIT_COMMON_DIR_MISMATCH',
      'Git common directory cannot be resolved',
    );
  }
  if (
    canonicalCommonDirectory !== canonicalExpectedGitDirectory ||
    canonicalExpectedGitDirectory !== expectedGitDirectory
  ) {
    return fail(
      'GIT_COMMON_DIR_MISMATCH',
      'Git common directory is outside the Authoritative Root boundary',
    );
  }
  return canonicalRoot;
};

export const computeAuthoritativeRootBinding = (
  authoritativeRoot: string,
): AuthoritativeRootBinding => {
  const canonicalRoot = validateAuthoritativeRoot(authoritativeRoot);
  return Object.freeze({
    canonicalPath: canonicalRoot,
    sha256: sha256(
      `continuum.authoritative-root-binding.v1\0${canonicalRoot}`,
    ),
  });
};

const excludedFromSourceState = (relativePath: string): boolean => {
  const segments = relativePath.split('/');
  return (
    relativePath === '.git' ||
    relativePath.startsWith('.git/') ||
    relativePath === '.agent-tmp' ||
    relativePath.startsWith('.agent-tmp/') ||
    relativePath === 'apps/desktop/dist' ||
    relativePath.startsWith('apps/desktop/dist/') ||
    segments.includes('node_modules') ||
    segments.includes('coverage')
  );
};

const splitNullTerminatedPaths = (bytes: Buffer): readonly string[] => {
  const paths: string[] = [];
  let start = 0;
  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] !== 0) continue;
    const pathBytes = bytes.subarray(start, index);
    if (pathBytes.length > 0) paths.push(pathBytes.toString('utf8'));
    start = index + 1;
  }
  if (start !== bytes.length) {
    return fail(
      'SOURCE_WORKTREE_DRIFT',
      'Git untracked path output was not NUL terminated',
    );
  }
  return paths;
};

interface ManifestFile {
  readonly path: string;
  readonly mode: number;
  readonly size: number;
  readonly sha256: Sha256Digest;
}

const manifestFile = (
  root: string,
  relativePath: string,
  code: ProductIdentityErrorCode,
): ManifestFile => {
  const absolutePath = resolve(root, relativePath);
  if (!pathIsInside(root, absolutePath) || absolutePath === root) {
    return fail(code, 'Manifest path escapes the trusted root');
  }
  requireNoFollowAncestors(root, relativePath, code, `Manifest input ${relativePath}`);
  const state = noFollowRegularFile(
    absolutePath,
    code,
    `Manifest input ${relativePath}`,
  );
  const bytes = readFileSync(absolutePath);
  return Object.freeze({
    path: relativePath,
    mode: state.mode & 0o777,
    size: state.size,
    sha256: sha256(bytes),
  });
};

const digestManifest = (
  protocol: string,
  entries: readonly ManifestFile[],
): Sha256Digest => {
  const fields: (string | Buffer)[] = [];
  for (const entry of entries) {
    fields.push(
      entry.path,
      String(entry.mode),
      String(entry.size),
      entry.sha256,
    );
  }
  return lengthPrefixedDigest(protocol, fields);
};

export const computeSourceWorktreeState = (
  authoritativeRoot: string,
): SourceWorktreeState => {
  const root = validateAuthoritativeRoot(authoritativeRoot);
  const trackedDiff = runGitBuffer(
    root,
    [
      'diff',
      '--no-color',
      '--no-prefix',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      '--full-index',
      '--binary',
      '--no-ext-diff',
      'HEAD',
      '--',
      '.',
      ':(exclude).agent-tmp/**',
      ':(exclude)apps/desktop/dist/**',
      ':(exclude)**/node_modules/**',
      ':(exclude)**/coverage/**',
    ],
    'SOURCE_WORKTREE_DRIFT',
  );
  const trackedDiffSha256 = sha256(trackedDiff);

  const untrackedPaths = splitNullTerminatedPaths(
    runGitBuffer(
      root,
      ['ls-files', '--others', '--exclude-standard', '-z'],
      'SOURCE_WORKTREE_DRIFT',
    ),
  )
    .filter((path) => !excludedFromSourceState(path))
    .sort(byteOrder);
  const uniquePaths = new Set(untrackedPaths);
  if (uniquePaths.size !== untrackedPaths.length) {
    return fail(
      'SOURCE_WORKTREE_DRIFT',
      'Git returned duplicate untracked paths',
    );
  }
  const untrackedEntries = untrackedPaths.map((path) =>
    manifestFile(root, path, 'SOURCE_WORKTREE_DRIFT'),
  );
  const untrackedManifestSha256 = digestManifest(
    'continuum.source-untracked-manifest.v1',
    untrackedEntries,
  );
  const disposition =
    trackedDiff.length === 0 && untrackedEntries.length === 0
      ? 'clean'
      : 'dirty';
  const combinedSha256 = lengthPrefixedDigest(
    'continuum.source-worktree-state.v1',
    [
      disposition,
      trackedDiffSha256,
      untrackedManifestSha256,
      String(untrackedEntries.length),
    ],
  );
  return Object.freeze({
    disposition,
    trackedDiffSha256,
    untrackedManifestSha256,
    untrackedFileCount: untrackedEntries.length,
    combinedSha256,
  });
};

const listRegularFilesNoFollow = (
  root: string,
  relativeDirectory: string,
): readonly string[] => {
  const directory = resolve(root, relativeDirectory);
  if (!pathIsInside(root, directory)) {
    return fail('BUILD_INPUT_MANIFEST_DRIFT', 'Build input directory escapes root');
  }
  const state = lstatSync(directory, { throwIfNoEntry: false });
  if (state === undefined) return [];
  if (state.isSymbolicLink() || !state.isDirectory()) {
    return fail(
      'BUILD_INPUT_MANIFEST_DRIFT',
      `Build input directory ${relativeDirectory} is not a no-follow directory`,
    );
  }
  const discovered: string[] = [];
  const visit = (absoluteDirectory: string): void => {
    const entries = readdirSync(absoluteDirectory, { withFileTypes: true }).sort(
      (left, right) => byteOrder(left.name, right.name),
    );
    for (const entry of entries) {
      const absolutePath = join(absoluteDirectory, entry.name);
      const relativePath = relative(root, absolutePath).split(sep).join('/');
      const metadata = lstatSync(absolutePath);
      if (metadata.isSymbolicLink()) {
        fail(
          'BUILD_INPUT_MANIFEST_DRIFT',
          `Build input ${relativePath} is a symbolic link`,
        );
      }
      if (metadata.isDirectory()) {
        if (
          entry.name === 'node_modules' ||
          entry.name === 'coverage' ||
          entry.name === '.agent-tmp'
        ) {
          continue;
        }
        visit(absolutePath);
      } else if (metadata.isFile()) {
        if (metadata.nlink > 1) {
          fail(
            'BUILD_INPUT_MANIFEST_DRIFT',
            `Build input ${relativePath} is hard-linked`,
          );
        }
        discovered.push(relativePath);
      } else {
        fail(
          'BUILD_INPUT_MANIFEST_DRIFT',
          `Build input ${relativePath} has an unsupported file type`,
        );
      }
    }
  };
  visit(directory);
  return discovered;
};

const parsePackageManifest = (
  root: string,
  relativePath: string,
): Readonly<Record<string, unknown>> | undefined => {
  const absolutePath = resolve(root, relativePath);
  const state = lstatSync(absolutePath, { throwIfNoEntry: false });
  if (state === undefined) return undefined;
  noFollowRegularFile(
    absolutePath,
    'BUILD_INPUT_MANIFEST_DRIFT',
    `Package manifest ${relativePath}`,
  );
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(absolutePath, 'utf8'));
  } catch {
    return fail(
      'BUILD_INPUT_MANIFEST_DRIFT',
      `Package manifest ${relativePath} is not valid JSON`,
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return fail(
      'BUILD_INPUT_MANIFEST_DRIFT',
      `Package manifest ${relativePath} is not an object`,
    );
  }
  return parsed as Readonly<Record<string, unknown>>;
};

const dependencyNames = (
  manifest: Readonly<Record<string, unknown>>,
): readonly string[] => {
  const result = new Set<string>();
  for (const field of ['dependencies', 'optionalDependencies'] as const) {
    const value = manifest[field];
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      continue;
    }
    for (const name of Object.keys(value)) result.add(name);
  }
  return [...result].sort(byteOrder);
};

const workspacePackageDirectories = (
  root: string,
): ReadonlyMap<string, string> => {
  const workspaceManifestPath = join(root, 'pnpm-workspace.yaml');
  noFollowRegularFile(
    workspaceManifestPath,
    'BUILD_INPUT_MANIFEST_DRIFT',
    'pnpm workspace manifest',
  );
  const workspaceManifest = readFileSync(workspaceManifestPath, 'utf8');
  const supportedPatterns = new Set<string>();
  for (const line of workspaceManifest.split(/\r?\n/u)) {
    const match = /^\s*-\s*['"]?(apps\/\*|packages\/\*)['"]?\s*$/u.exec(line);
    if (match?.[1] !== undefined) supportedPatterns.add(match[1]);
  }
  if (
    !supportedPatterns.has('apps/*') ||
    !supportedPatterns.has('packages/*')
  ) {
    return fail(
      'BUILD_INPUT_MANIFEST_DRIFT',
      'pnpm workspace manifest must declare exact apps/* and packages/* package roots',
    );
  }
  const result = new Map<string, string>();
  for (const workspaceRootName of ['apps', 'packages'] as const) {
    const workspaceRoot = join(root, workspaceRootName);
    noFollowDirectory(
      workspaceRoot,
      'BUILD_INPUT_MANIFEST_DRIFT',
      `Workspace ${workspaceRootName} root`,
    );
    for (const entry of readdirSync(workspaceRoot, { withFileTypes: true }).sort(
      (left, right) => byteOrder(left.name, right.name),
    )) {
      if (!entry.isDirectory()) continue;
      if (entry.isSymbolicLink()) {
        return fail(
          'BUILD_INPUT_MANIFEST_DRIFT',
          `Workspace package entry ${workspaceRootName}/${entry.name} is a symbolic link`,
        );
      }
      const relativeDirectory = `${workspaceRootName}/${entry.name}`;
      const manifest = parsePackageManifest(root, `${relativeDirectory}/package.json`);
      if (manifest === undefined) continue;
      const name = manifest['name'];
      if (typeof name !== 'string' || name.length === 0 || result.has(name)) {
        return fail(
          'BUILD_INPUT_MANIFEST_DRIFT',
          `Workspace package ${relativeDirectory} has an invalid or duplicate name`,
        );
      }
      result.set(name, relativeDirectory);
    }
  }
  return result;
};

const existingFixedBuildInputs = (root: string): readonly string[] => {
  const paths = new Set<string>();
  const addRequiredFile = (relativePath: string): void => {
    const state = lstatSync(resolve(root, relativePath), { throwIfNoEntry: false });
    if (state === undefined) {
      return fail(
        'BUILD_INPUT_MANIFEST_DRIFT',
        `Required build input ${relativePath} is missing`,
      );
    }
    noFollowRegularFile(
      resolve(root, relativePath),
      'BUILD_INPUT_MANIFEST_DRIFT',
      `Build input ${relativePath}`,
    );
    paths.add(relativePath);
  };
  for (const relativePath of [
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'apps/desktop/launcher-template.zsh',
    'scripts/build-desktop-app.ts',
    'scripts/lib/desktop-artifact.ts',
    'scripts/lib/product-identity.ts',
    'apps/api/package.json',
    'apps/api/tsconfig.json',
    'apps/api/tsconfig.build.json',
    'apps/web/index.html',
  ]) {
    addRequiredFile(relativePath);
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && /^tsconfig(?:\.[^.]+)?\.json$/u.test(entry.name)) {
      addRequiredFile(entry.name);
    }
  }
  for (const directory of ['apps/api/src', 'apps/api/dist']) {
    for (const relativePath of listRegularFilesNoFollow(root, directory)) {
      paths.add(relativePath);
    }
  }

  const packagesByName = workspacePackageDirectories(root);
  const apiManifest = parsePackageManifest(root, 'apps/api/package.json');
  const pending = apiManifest === undefined ? [] : [...dependencyNames(apiManifest)];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const name = pending.shift();
    if (name === undefined || visited.has(name)) continue;
    visited.add(name);
    const directory = packagesByName.get(name);
    if (directory === undefined) continue;
    for (const relativePath of listRegularFilesNoFollow(root, directory)) {
      if (
        !relativePath.includes('/test/') &&
        !relativePath.includes('/tests/') &&
        !relativePath.endsWith('.test.ts')
      ) {
        paths.add(relativePath);
      }
    }
    const manifest = parsePackageManifest(root, `${directory}/package.json`);
    if (manifest !== undefined) {
      for (const dependency of dependencyNames(manifest)) {
        if (!visited.has(dependency)) pending.push(dependency);
      }
      pending.sort(byteOrder);
    }
  }
  return [...paths].sort(byteOrder);
};

const computeBuildInputManifest = (
  root: string,
): BuildInputManifestSummary => {
  const entries = existingFixedBuildInputs(root).map((path) =>
    manifestFile(root, path, 'BUILD_INPUT_MANIFEST_DRIFT'),
  );
  return Object.freeze({
    protocol: BUILD_INPUT_MANIFEST_PROTOCOL,
    fileCount: entries.length,
    sha256: digestManifest(BUILD_INPUT_MANIFEST_PROTOCOL, entries),
  });
};

const sourceCommit = (root: string): string => {
  const commit = runGitText(
    root,
    ['rev-parse', 'HEAD'],
    'SOURCE_COMMIT_DRIFT',
  );
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(commit)) {
    return fail('SOURCE_COMMIT_DRIFT', 'Git HEAD is not a canonical object id');
  }
  return commit;
};

const expectedBundleLocation = (
  root: string,
  bundleRole: BundleRole,
  registeredBuildEvidenceBundlePath?: string,
  registeredInstalledBundlePath?: string,
): string =>
  bundleRole === 'build_evidence'
    ? (registeredBuildEvidenceBundlePath ??
      join(root, BUILD_EVIDENCE_RELATIVE_PATH))
    : (registeredInstalledBundlePath ?? INSTALLED_LAUNCHER_PATH);

const validateBundleLocation = (
  root: string,
  bundlePath: string,
  bundleRole: BundleRole,
  registeredBuildEvidenceBundlePath?: string,
  registeredInstalledBundlePath?: string,
): string => {
  if (!isAbsolute(bundlePath)) {
    return fail(
      'BUNDLE_ROLE_OR_LOCATION_MISMATCH',
      'Bundle path must be absolute',
    );
  }
  const expected = expectedBundleLocation(
    root,
    bundleRole,
    registeredBuildEvidenceBundlePath,
    registeredInstalledBundlePath,
  );
  if (bundlePath !== expected) {
    return fail(
      'BUNDLE_ROLE_OR_LOCATION_MISMATCH',
      'Bundle role does not match its registered exact location',
    );
  }
  noFollowDirectory(
    bundlePath,
    'BUNDLE_ROLE_OR_LOCATION_MISMATCH',
    'Registered Bundle',
  );
  let canonicalBundle: string;
  try {
    canonicalBundle = realpathSync(bundlePath);
  } catch {
    return fail(
      'BUNDLE_ROLE_OR_LOCATION_MISMATCH',
      'Registered Bundle cannot be resolved',
    );
  }
  if (canonicalBundle !== bundlePath) {
    return fail(
      'BUNDLE_ROLE_OR_LOCATION_MISMATCH',
      'Registered Bundle path is not canonical',
    );
  }
  return canonicalBundle;
};

const computeOutputComponents = (
  bundlePath: string,
): readonly OutputComponentIdentity[] =>
  OUTPUT_COMPONENT_PATHS.map((componentPath) => {
    const absolutePath = resolve(bundlePath, componentPath);
    if (!pathIsInside(bundlePath, absolutePath)) {
      return fail(
        'OUTPUT_COMPONENT_SET_MISMATCH',
        'Output component escapes the Bundle',
      );
    }
    requireNoFollowAncestors(
      bundlePath,
      componentPath,
      'OUTPUT_COMPONENT_SET_MISMATCH',
      `Output component ${componentPath}`,
    );
    const state = noFollowRegularFile(
      absolutePath,
      'OUTPUT_COMPONENT_SET_MISMATCH',
      `Output component ${componentPath}`,
    );
    return Object.freeze({
      path: componentPath,
      mode: state.mode & 0o777,
      sha256: sha256(readFileSync(absolutePath)),
    });
  });

const shellSingleQuote = (value: string): string =>
  `'${value.replaceAll("'", "'\\''")}'`;

const replaceExactlyOnce = (
  source: string,
  placeholder: string,
  replacement: string,
): string => {
  const count = source.split(placeholder).length - 1;
  if (count !== 1) {
    return fail(
      'ROOT_BINDING_MISMATCH',
      `Trusted Launcher template must contain ${placeholder} exactly once`,
    );
  }
  return source.split(placeholder).join(replacement);
};

const renderTrustedLauncher = (
  root: string,
  binding: AuthoritativeRootBinding,
): Buffer => {
  const templatePath = join(root, LAUNCHER_TEMPLATE_RELATIVE_PATH);
  noFollowRegularFile(
    templatePath,
    'BUILD_INPUT_MANIFEST_DRIFT',
    'Trusted Launcher template',
  );
  let rendered = readFileSync(templatePath, 'utf8');
  rendered = replaceExactlyOnce(
    rendered,
    PROJECT_ROOT_PLACEHOLDER,
    shellSingleQuote(root),
  );
  rendered = replaceExactlyOnce(
    rendered,
    ROOT_BINDING_PLACEHOLDER,
    shellSingleQuote(binding.sha256),
  );
  return Buffer.from(rendered, 'utf8');
};

const verifyLauncherBinding = (
  root: string,
  bundlePath: string,
  binding: AuthoritativeRootBinding,
): void => {
  const launcherPath = join(bundlePath, 'Contents/MacOS/Continuum');
  if (!readFileSync(launcherPath).equals(renderTrustedLauncher(root, binding))) {
    fail(
      'ROOT_BINDING_MISMATCH',
      'Launcher bytes do not equal the trusted template render',
    );
  }
};

const verifyBundleIdentifier = (bundlePath: string): void => {
  const plistPath = join(bundlePath, 'Contents/Info.plist');
  const result = spawnSync(
    '/usr/bin/plutil',
    ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plistPath],
    {
      env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'C', LC_ALL: 'C' },
      encoding: 'utf8',
      shell: false,
    },
  );
  if (
    result.error !== undefined ||
    result.status !== 0 ||
    result.stdout.trim() !== BUNDLE_IDENTIFIER
  ) {
    fail(
      'OUTPUT_COMPONENT_SET_MISMATCH',
      'Info.plist CFBundleIdentifier does not equal the frozen product identifier',
    );
  }
};

const verifyExactBundleObjectSet = (
  bundlePath: string,
  allowRecord: boolean,
): void => {
  rejectUnsupportedSigningEnvelope(bundlePath);
  const allowedDirectories = new Set([
    '',
    'Contents',
    'Contents/MacOS',
    ...(allowRecord ? ['Contents/Resources'] : []),
  ]);
  const allowedFiles = new Set<string>([
    ...OUTPUT_COMPONENT_PATHS,
    ...(allowRecord ? [RECORD_RELATIVE_PATH] : []),
  ]);
  const visit = (absoluteDirectory: string): void => {
    for (const entry of readdirSync(absoluteDirectory, { withFileTypes: true }).sort(
      (left, right) => byteOrder(left.name, right.name),
    )) {
      const absolutePath = join(absoluteDirectory, entry.name);
      const relativePath = relative(bundlePath, absolutePath).split(sep).join('/');
      const state = lstatSync(absolutePath);
      if (state.isSymbolicLink() || (state.isFile() && state.nlink > 1)) {
        fail(
          'OUTPUT_COMPONENT_SET_MISMATCH',
          `Bundle object ${relativePath} is linked`,
        );
      }
      if (state.isDirectory()) {
        if (!allowedDirectories.has(relativePath)) {
          fail(
            'OUTPUT_COMPONENT_SET_MISMATCH',
            `Bundle contains unregistered directory ${relativePath}`,
          );
        }
        visit(absolutePath);
      } else if (state.isFile()) {
        if (!allowedFiles.has(relativePath)) {
          fail(
            'OUTPUT_COMPONENT_SET_MISMATCH',
            `Bundle contains unregistered file ${relativePath}`,
          );
        }
      } else {
        fail(
          'OUTPUT_COMPONENT_SET_MISMATCH',
          `Bundle object ${relativePath} has an unsupported type`,
        );
      }
    }
  };
  visit(bundlePath);
};

export interface CreateBuildIdentityRecordOptions {
  readonly authoritativeRoot: string;
  readonly bundlePath: string;
  readonly bundleRole: BundleRole;
  /** Internal staging registration; production CLI never exposes it. */
  readonly registeredBuildEvidenceBundlePath?: string;
  readonly registeredInstalledBundlePath?: string;
}

export const createBuildIdentityRecord = (
  options: CreateBuildIdentityRecordOptions,
): ContinuumBuildIdentityV1 => {
  const root = validateAuthoritativeRoot(options.authoritativeRoot);
  const bundlePath = validateBundleLocation(
    root,
    options.bundlePath,
    options.bundleRole,
    options.registeredBuildEvidenceBundlePath,
    options.registeredInstalledBundlePath,
  );
  verifyExactBundleObjectSet(bundlePath, false);
  verifyBundleIdentifier(bundlePath);
  const binding = computeAuthoritativeRootBinding(root);
  verifyLauncherBinding(root, bundlePath, binding);
  return Object.freeze({
    protocol: BUILD_IDENTITY_PROTOCOL,
    productId: PRODUCT_ID,
    bundleIdentifier: BUNDLE_IDENTIFIER,
    bundleRole: options.bundleRole,
    authoritativeRootBinding: binding,
    sourceCommit: sourceCommit(root),
    sourceWorktreeState: computeSourceWorktreeState(root),
    buildInputManifest: computeBuildInputManifest(root),
    outputComponents: Object.freeze(computeOutputComponents(bundlePath)),
  });
};

const isPlainObject = (
  value: unknown,
): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const exactKeys = (
  value: Readonly<Record<string, unknown>>,
  expected: readonly string[],
): boolean => {
  const actual = Object.keys(value).sort(byteOrder);
  const wanted = [...expected].sort(byteOrder);
  return (
    actual.length === wanted.length &&
    actual.every((key, index) => key === wanted[index])
  );
};

const isDigest = (value: unknown): value is Sha256Digest =>
  typeof value === 'string' && /^sha256:[0-9a-f]{64}$/u.test(value);

const validateParsedRecord = (value: unknown): ContinuumBuildIdentityV1 => {
  if (
    !isPlainObject(value) ||
    !exactKeys(value, [
      'protocol',
      'productId',
      'bundleIdentifier',
      'bundleRole',
      'authoritativeRootBinding',
      'sourceCommit',
      'sourceWorktreeState',
      'buildInputManifest',
      'outputComponents',
    ]) ||
    value['protocol'] !== BUILD_IDENTITY_PROTOCOL ||
    value['productId'] !== PRODUCT_ID ||
    value['bundleIdentifier'] !== BUNDLE_IDENTIFIER ||
    (value['bundleRole'] !== 'build_evidence' &&
      value['bundleRole'] !== 'installed_launcher') ||
    typeof value['sourceCommit'] !== 'string' ||
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(value['sourceCommit'])
  ) {
    return fail(
      'BUILD_IDENTITY_SCHEMA_INVALID',
      'Build Identity Record has an invalid top-level schema',
    );
  }

  const rootBinding = value['authoritativeRootBinding'];
  if (
    !isPlainObject(rootBinding) ||
    !exactKeys(rootBinding, ['canonicalPath', 'sha256']) ||
    typeof rootBinding['canonicalPath'] !== 'string' ||
    !isAbsolute(rootBinding['canonicalPath']) ||
    !isDigest(rootBinding['sha256'])
  ) {
    return fail(
      'BUILD_IDENTITY_SCHEMA_INVALID',
      'Build Identity Record has an invalid root binding',
    );
  }

  const worktree = value['sourceWorktreeState'];
  if (
    !isPlainObject(worktree) ||
    !exactKeys(worktree, [
      'disposition',
      'trackedDiffSha256',
      'untrackedManifestSha256',
      'untrackedFileCount',
      'combinedSha256',
    ]) ||
    (worktree['disposition'] !== 'clean' &&
      worktree['disposition'] !== 'dirty') ||
    !isDigest(worktree['trackedDiffSha256']) ||
    !isDigest(worktree['untrackedManifestSha256']) ||
    typeof worktree['untrackedFileCount'] !== 'number' ||
    !Number.isSafeInteger(worktree['untrackedFileCount']) ||
    worktree['untrackedFileCount'] < 0 ||
    !isDigest(worktree['combinedSha256'])
  ) {
    return fail(
      'BUILD_IDENTITY_SCHEMA_INVALID',
      'Build Identity Record has an invalid source worktree state',
    );
  }

  const buildInput = value['buildInputManifest'];
  if (
    !isPlainObject(buildInput) ||
    !exactKeys(buildInput, ['protocol', 'fileCount', 'sha256']) ||
    buildInput['protocol'] !== BUILD_INPUT_MANIFEST_PROTOCOL ||
    typeof buildInput['fileCount'] !== 'number' ||
    !Number.isSafeInteger(buildInput['fileCount']) ||
    buildInput['fileCount'] < 0 ||
    !isDigest(buildInput['sha256'])
  ) {
    return fail(
      'BUILD_IDENTITY_SCHEMA_INVALID',
      'Build Identity Record has an invalid build input manifest',
    );
  }

  const outputs = value['outputComponents'];
  if (!Array.isArray(outputs) || outputs.length !== OUTPUT_COMPONENT_PATHS.length) {
    return fail(
      'BUILD_IDENTITY_SCHEMA_INVALID',
      'Build Identity Record has an invalid output component set',
    );
  }
  const parsedOutputs: OutputComponentIdentity[] = [];
  for (let index = 0; index < OUTPUT_COMPONENT_PATHS.length; index += 1) {
    const output = outputs[index];
    const expectedPath = OUTPUT_COMPONENT_PATHS[index];
    if (
      expectedPath === undefined ||
      !isPlainObject(output) ||
      !exactKeys(output, ['path', 'mode', 'sha256']) ||
      output['path'] !== expectedPath ||
      typeof output['mode'] !== 'number' ||
      !Number.isInteger(output['mode']) ||
      output['mode'] < 0 ||
      output['mode'] > 0o777 ||
      !isDigest(output['sha256'])
    ) {
      return fail(
        'BUILD_IDENTITY_SCHEMA_INVALID',
        'Build Identity Record has an invalid output component',
      );
    }
    parsedOutputs.push(
      Object.freeze({
        path: expectedPath,
        mode: output['mode'],
        sha256: output['sha256'],
      }),
    );
  }

  return Object.freeze({
    protocol: BUILD_IDENTITY_PROTOCOL,
    productId: PRODUCT_ID,
    bundleIdentifier: BUNDLE_IDENTIFIER,
    bundleRole: value['bundleRole'],
    authoritativeRootBinding: Object.freeze({
      canonicalPath: rootBinding['canonicalPath'],
      sha256: rootBinding['sha256'],
    }),
    sourceCommit: value['sourceCommit'],
    sourceWorktreeState: Object.freeze({
      disposition: worktree['disposition'],
      trackedDiffSha256: worktree['trackedDiffSha256'],
      untrackedManifestSha256: worktree['untrackedManifestSha256'],
      untrackedFileCount: worktree['untrackedFileCount'],
      combinedSha256: worktree['combinedSha256'],
    }),
    buildInputManifest: Object.freeze({
      protocol: BUILD_INPUT_MANIFEST_PROTOCOL,
      fileCount: buildInput['fileCount'],
      sha256: buildInput['sha256'],
    }),
    outputComponents: Object.freeze(parsedOutputs),
  });
};

const canonicalRecordObject = (
  record: ContinuumBuildIdentityV1,
): ContinuumBuildIdentityV1 => ({
  protocol: BUILD_IDENTITY_PROTOCOL,
  productId: PRODUCT_ID,
  bundleIdentifier: BUNDLE_IDENTIFIER,
  bundleRole: record.bundleRole,
  authoritativeRootBinding: {
    canonicalPath: record.authoritativeRootBinding.canonicalPath,
    sha256: record.authoritativeRootBinding.sha256,
  },
  sourceCommit: record.sourceCommit,
  sourceWorktreeState: {
    disposition: record.sourceWorktreeState.disposition,
    trackedDiffSha256: record.sourceWorktreeState.trackedDiffSha256,
    untrackedManifestSha256:
      record.sourceWorktreeState.untrackedManifestSha256,
    untrackedFileCount: record.sourceWorktreeState.untrackedFileCount,
    combinedSha256: record.sourceWorktreeState.combinedSha256,
  },
  buildInputManifest: {
    protocol: BUILD_INPUT_MANIFEST_PROTOCOL,
    fileCount: record.buildInputManifest.fileCount,
    sha256: record.buildInputManifest.sha256,
  },
  outputComponents: record.outputComponents.map((component) => ({
    path: component.path,
    mode: component.mode,
    sha256: component.sha256,
  })),
});

export const renderBuildIdentityRecord = (record: unknown): string => {
  const validated = validateParsedRecord(record);
  return `${JSON.stringify(canonicalRecordObject(validated), null, 2)}\n`;
};

export const parseBuildIdentityRecord = (
  serialized: string,
): ContinuumBuildIdentityV1 => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return fail(
      'BUILD_IDENTITY_SCHEMA_INVALID',
      'Build Identity Record is not valid JSON',
    );
  }
  const validated = validateParsedRecord(parsed);
  const canonical = `${JSON.stringify(canonicalRecordObject(validated), null, 2)}\n`;
  if (serialized !== canonical) {
    return fail(
      'BUILD_IDENTITY_NON_CANONICAL',
      'Build Identity Record bytes are not canonical',
    );
  }
  return validated;
};

const equalBinding = (
  left: AuthoritativeRootBinding,
  right: AuthoritativeRootBinding,
): boolean =>
  left.canonicalPath === right.canonicalPath && left.sha256 === right.sha256;

const equalSourceState = (
  left: SourceWorktreeState,
  right: SourceWorktreeState,
): boolean =>
  left.disposition === right.disposition &&
  left.trackedDiffSha256 === right.trackedDiffSha256 &&
  left.untrackedManifestSha256 === right.untrackedManifestSha256 &&
  left.untrackedFileCount === right.untrackedFileCount &&
  left.combinedSha256 === right.combinedSha256;

const rejectUnsupportedSigningEnvelope = (bundlePath: string): void => {
  for (const path of [
    join(bundlePath, 'Contents/_CodeSignature'),
    join(bundlePath, 'Contents/embedded.provisionprofile'),
  ]) {
    if (lstatSync(path, { throwIfNoEntry: false }) !== undefined) {
      fail(
        'UNSUPPORTED_SIGNING_ENVELOPE',
        'unsigned-local-v1 does not accept a signing or notarization envelope',
      );
    }
  }
};

export interface VerifyBundleIdentityOptions
  extends CreateBuildIdentityRecordOptions {}

export interface VerifiedBundleIdentity {
  readonly record: ContinuumBuildIdentityV1;
  readonly authoritativeRoot: string;
  readonly bundlePath: string;
}

const verifyEmbeddedLauncherBinding = (
  root: string,
  bundlePath: string,
  binding: AuthoritativeRootBinding,
): void => {
  const launcher = readFileSync(join(bundlePath, 'Contents/MacOS/Continuum'), 'utf8');
  for (const assignment of [
    `REPO_ROOT=${shellSingleQuote(root)}\n`,
    `AUTHORITATIVE_ROOT_BINDING=${shellSingleQuote(binding.sha256)}\n`,
  ]) {
    if (launcher.split(assignment).length - 1 !== 1) {
      fail(
        'ROOT_BINDING_MISMATCH',
        'Stale Launcher does not contain exactly one trusted root binding assignment',
      );
    }
  }
};

const verifyBundleRecordedPayload = (
  options: VerifyBundleIdentityOptions,
  requireCurrentLauncherRender: boolean,
): VerifiedBundleIdentity => {
  const root = validateAuthoritativeRoot(options.authoritativeRoot);
  const bundlePath = validateBundleLocation(
    root,
    options.bundlePath,
    options.bundleRole,
    options.registeredBuildEvidenceBundlePath,
    options.registeredInstalledBundlePath,
  );
  verifyExactBundleObjectSet(bundlePath, true);
  verifyBundleIdentifier(bundlePath);

  const recordPath = join(bundlePath, RECORD_RELATIVE_PATH);
  noFollowRegularFile(
    recordPath,
    'BUILD_IDENTITY_SCHEMA_INVALID',
    'Build Identity Record',
  );
  const record = parseBuildIdentityRecord(readFileSync(recordPath, 'utf8'));
  if (record.bundleRole !== options.bundleRole) {
    return fail(
      'BUNDLE_ROLE_OR_LOCATION_MISMATCH',
      'Build Identity Record role does not match the registered Bundle role',
    );
  }

  const expectedBinding = computeAuthoritativeRootBinding(root);
  if (!equalBinding(record.authoritativeRootBinding, expectedBinding)) {
    return fail(
      'ROOT_BINDING_MISMATCH',
      'Build Identity Record does not match the trusted Authoritative Root',
    );
  }
  if (requireCurrentLauncherRender) {
    verifyLauncherBinding(root, bundlePath, expectedBinding);
  } else {
    verifyEmbeddedLauncherBinding(root, bundlePath, expectedBinding);
  }

  const actualOutputs = computeOutputComponents(bundlePath);
  if (record.outputComponents.length !== actualOutputs.length) {
    return fail(
      'OUTPUT_COMPONENT_SET_MISMATCH',
      'Build Identity Record output component set is incomplete',
    );
  }
  for (let index = 0; index < actualOutputs.length; index += 1) {
    const expected = record.outputComponents[index];
    const actual = actualOutputs[index];
    if (expected === undefined || actual === undefined || expected.path !== actual.path) {
      return fail(
        'OUTPUT_COMPONENT_SET_MISMATCH',
        'Build Identity Record output component set differs from the fixed protocol',
      );
    }
    if (expected.mode !== actual.mode || expected.sha256 !== actual.sha256) {
      return fail(
        'OUTPUT_COMPONENT_DIGEST_MISMATCH',
        `Output component ${actual.path} bytes or mode do not match the Record`,
      );
    }
  }

  return Object.freeze({ record, authoritativeRoot: root, bundlePath });
};

/**
 * Prove that an exact managed build-evidence target remains internally bound
 * to this root and unchanged since its canonical Record, while deliberately
 * not requiring the old Launcher to equal a newly changed trusted template.
 * This narrow verifier exists only to authorize replacement of stale generated
 * evidence; it does not make the stale Bundle conforming or release-capable.
 */
export const verifyStaleBuildEvidencePayload = (options: {
  readonly authoritativeRoot: string;
  readonly bundlePath: string;
}): VerifiedBundleIdentity =>
  verifyBundleRecordedPayload(
    {
      authoritativeRoot: options.authoritativeRoot,
      bundlePath: options.bundlePath,
      bundleRole: 'build_evidence',
    },
    false,
  );

export const verifyBundleIdentity = (
  options: VerifyBundleIdentityOptions,
): VerifiedBundleIdentity => {
  const verified = verifyBundleRecordedPayload(options, true);
  const { authoritativeRoot: root, record } = verified;

  const expectedCommit = sourceCommit(root);
  if (record.sourceCommit !== expectedCommit) {
    return fail(
      'SOURCE_COMMIT_DRIFT',
      'Build Identity Record source commit is stale',
    );
  }
  const expectedSourceState = computeSourceWorktreeState(root);
  if (!equalSourceState(record.sourceWorktreeState, expectedSourceState)) {
    return fail(
      'SOURCE_WORKTREE_DRIFT',
      'Build Identity Record source worktree state is stale',
    );
  }
  const expectedBuildInputs = computeBuildInputManifest(root);
  if (
    record.buildInputManifest.protocol !== expectedBuildInputs.protocol ||
    record.buildInputManifest.fileCount !== expectedBuildInputs.fileCount ||
    record.buildInputManifest.sha256 !== expectedBuildInputs.sha256
  ) {
    return fail(
      'BUILD_INPUT_MANIFEST_DRIFT',
      'Build Identity Record build input manifest is stale',
    );
  }

  return verified;
};

export const PRODUCT_CLASSIFICATION_PROTOCOL =
  'continuum.product-classification.v1' as const;

export type ProductPathCategory =
  | 'AUTHORITATIVE_SOURCE'
  | 'LIVE_AUTHORITY_DATA'
  | 'GENERATED_ARTIFACT'
  | 'DEPENDENCY_CACHE'
  | 'SCRATCH'
  | 'ARCHIVE'
  | 'GIT_ADMIN'
  | 'REGISTERED_BUNDLE'
  | 'LINKED_WORKTREE'
  | 'LEGAL_WORKTREE_POINTER'
  | 'EVIDENCE'
  | 'QUARANTINE';

export type ProductClassificationOperation =
  | 'audit'
  | 'review'
  | 'test'
  | 'develop'
  | 'build'
  | 'install'
  | 'release'
  | 'authority_decision';

export type ProductBlockingOperation = Extract<
  ProductClassificationOperation,
  'build' | 'install' | 'release' | 'authority_decision'
>;

export type ClassifiedObjectType =
  | 'directory'
  | 'regular_file'
  | 'symlink'
  | 'socket'
  | 'fifo'
  | 'block_device'
  | 'character_device'
  | 'unsupported'
  | 'unreadable';

export interface ProductClassificationFinding {
  readonly path: string;
  readonly category: ProductPathCategory;
  readonly objectType: ClassifiedObjectType;
  readonly reason: string;
  readonly coversSubtree: boolean;
  readonly blockingFor: readonly ProductBlockingOperation[];
}

export interface ProductClassificationProjection {
  readonly protocol: typeof PRODUCT_CLASSIFICATION_PROTOCOL;
  readonly findings: readonly ProductClassificationFinding[];
}

export interface ClassifyProductFilesystemOptions {
  readonly authoritativeRoot: string;
  /** Internal staging/test registration. Production callers use the frozen path. */
  readonly registeredBuildEvidenceBundlePath?: string;
  /** Test contexts may register one disposable exact installed role location. */
  readonly registeredInstalledBundlePath?: string;
  /** Repo-relative, exact authority files. Defaults cover the current live pair. */
  readonly registeredLiveAuthorityPaths?: readonly string[];
  /** Repo-relative, exact evidence files or directories. */
  readonly registeredEvidencePaths?: readonly string[];
  /** Repo-relative disposable DB/Anchor paths explicitly owned by a test. */
  readonly registeredDisposableTestPaths?: readonly string[];
}

export interface ClassificationOperationEvaluation {
  readonly operation: ProductClassificationOperation;
  readonly blocked: boolean;
  readonly blockers: readonly ProductClassificationFinding[];
}

const BLOCKING_OPERATION_ORDER: readonly ProductBlockingOperation[] = [
  'build',
  'install',
  'release',
  'authority_decision',
];

const FORMAL_TOP_LEVEL_DIRECTORIES = new Set([
  'apps',
  'packages',
  'scripts',
  'tests',
  'docs',
]);

const FORMAL_TOP_LEVEL_FILES = new Set([
  '.gitignore',
  'AGENTS.md',
  'ARCHIVE_MANIFEST.md',
  'BACKUP_MANIFEST.md',
  'BACKUP_POLICY.md',
  'CLAUDE.md',
  'FILE_REGISTRY.md',
  'LICENSE',
  'PROJECT_STRUCTURE.md',
  'README.md',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  'tsconfig.tools.json',
]);

const DEFAULT_LIVE_AUTHORITY_PATHS = [
  'data/live/continuum.sqlite',
  'data/live/continuum.sqlite-shm',
  'data/live/continuum.sqlite-wal',
  'data/live/live-identity.json',
] as const;

const toRepoPath = (root: string, absolutePath: string): string => {
  const result = relative(root, absolutePath).split(sep).join('/');
  return result === '' ? '.' : result;
};

const normalizeRegisteredRepoPath = (
  root: string,
  candidate: string,
): string => {
  if (
    candidate.length === 0 ||
    isAbsolute(candidate) ||
    candidate.includes('\\') ||
    candidate === '.'
  ) {
    return fail(
      'PATH_CLASSIFICATION_QUARANTINED',
      'Classification registry entries must be non-empty repo-relative POSIX paths',
    );
  }
  const absolutePath = resolve(root, candidate);
  if (!pathIsInside(root, absolutePath) || absolutePath === root) {
    return fail(
      'PATH_CLASSIFICATION_QUARANTINED',
      'Classification registry entry escapes the Authoritative Root',
    );
  }
  const normalized = toRepoPath(root, absolutePath);
  if (normalized !== candidate) {
    return fail(
      'PATH_CLASSIFICATION_QUARANTINED',
      'Classification registry entry is not canonical',
    );
  }
  return normalized;
};

const registeredRepoPathSet = (
  root: string,
  candidates: readonly string[],
): ReadonlySet<string> =>
  new Set(candidates.map((candidate) => normalizeRegisteredRepoPath(root, candidate)));

const registeredPathCovers = (
  registeredPaths: ReadonlySet<string>,
  relativePath: string,
): boolean =>
  [...registeredPaths].some(
    (registeredPath) =>
      relativePath === registeredPath ||
      relativePath.startsWith(`${registeredPath}/`),
  );

const classifiedObjectType = (state: Stats): ClassifiedObjectType => {
  if (state.isSymbolicLink()) return 'symlink';
  if (state.isDirectory()) return 'directory';
  if (state.isFile()) return 'regular_file';
  if (state.isSocket()) return 'socket';
  if (state.isFIFO()) return 'fifo';
  if (state.isBlockDevice()) return 'block_device';
  if (state.isCharacterDevice()) return 'character_device';
  return 'unsupported';
};

const databaseLikePath = (relativePath: string): boolean =>
  /(?:\.sqlite3?|\.db)(?:-(?:wal|shm|journal))?$/iu.test(relativePath);

const isExpectedPackageManifestPath = (relativePath: string): boolean =>
  relativePath === 'package.json' ||
  /^(?:apps|packages)\/[^/]+\/package\.json$/u.test(relativePath);

const isMisplacedProductEntry = (
  absolutePath: string,
  relativePath: string,
  state: Stats,
  inheritedCategory: ProductPathCategory | undefined,
): boolean => {
  if (inheritedCategory === 'LINKED_WORKTREE') return false;
  if (
    relativePath.endsWith('/launcher-template.zsh') ||
    relativePath === 'launcher-template.zsh'
  ) {
    return relativePath !== LAUNCHER_TEMPLATE_RELATIVE_PATH;
  }
  if (relativePath.endsWith('/live-identity.json') || relativePath === 'live-identity.json') {
    return relativePath !== 'data/live/live-identity.json';
  }
  if (
    relativePath.endsWith('/install-manifest.json') ||
    relativePath === 'install-manifest.json'
  ) {
    return relativePath !== 'apps/secret-broker/dist/install-manifest.json';
  }
  if (
    !relativePath.endsWith('/package.json') &&
    relativePath !== 'package.json'
  ) {
    return false;
  }
  if (isExpectedPackageManifestPath(relativePath)) return false;
  if (!state.isFile() || state.isSymbolicLink() || state.nlink > 1) return true;
  try {
    const parsed = JSON.parse(readFileSync(absolutePath, 'utf8')) as unknown;
    if (!isPlainObject(parsed)) return false;
    const name = parsed['name'];
    return (
      name === PRODUCT_ID ||
      (typeof name === 'string' && name.startsWith('@continuum/'))
    );
  } catch {
    return false;
  }
};

const isLegalWorktreePointer = (
  root: string,
  pointerPath: string,
): boolean => {
  let state: Stats;
  let bytes: Buffer;
  let descriptor: number | undefined;
  try {
    descriptor = openSync(
      pointerPath,
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW,
    );
    state = fstatSync(descriptor);
    if (state.isSymbolicLink() || !state.isFile() || state.nlink > 1) return false;
    if (state.size > 4_096) return false;
    bytes = readFileSync(descriptor);
  } catch {
    return false;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) return false;
  const match = /^gitdir: ([^\r\n]+)(?:\r?\n)?$/u.exec(text);
  const rawTarget = match?.[1];
  if (rawTarget === undefined || rawTarget.length === 0) return false;

  const expectedWorktreesRoot = join(root, '.git/worktrees');
  const target = isAbsolute(rawTarget)
    ? resolve(rawTarget)
    : resolve(dirname(pointerPath), rawTarget);
  try {
    const baseState = lstatSync(expectedWorktreesRoot);
    const targetState = lstatSync(target);
    if (
      baseState.isSymbolicLink() ||
      !baseState.isDirectory() ||
      targetState.isSymbolicLink() ||
      !targetState.isDirectory()
    ) {
      return false;
    }
    const canonicalBase = realpathSync(expectedWorktreesRoot);
    const canonicalTarget = realpathSync(target);
    return (
      canonicalBase === expectedWorktreesRoot &&
      canonicalTarget === target &&
      canonicalTarget !== canonicalBase &&
      pathIsInside(canonicalBase, canonicalTarget)
    );
  } catch {
    return false;
  }
};

const inheritedBaseCategory = (
  relativePath: string,
  inheritedCategory: ProductPathCategory | undefined,
): { readonly category: ProductPathCategory; readonly reason: string } => {
  if (relativePath === '.') {
    return { category: 'AUTHORITATIVE_SOURCE', reason: 'AUTHORITATIVE_ROOT' };
  }
  const segments = relativePath.split('/');
  const top = segments[0] ?? '';
  const name = segments.at(-1) ?? '';

  if (name === 'node_modules' || (segments.length === 1 && name === '.pnpm-store')) {
    return { category: 'DEPENDENCY_CACHE', reason: 'DEPENDENCY_CACHE_ROOT' };
  }
  if (
    (name === 'dist' || name === 'coverage') &&
    (inheritedCategory === 'AUTHORITATIVE_SOURCE' ||
      inheritedCategory === 'GENERATED_ARTIFACT')
  ) {
    return { category: 'GENERATED_ARTIFACT', reason: 'GENERATED_SUBTREE_ROOT' };
  }
  if (segments.length === 1) {
    if (top === '.agent-tmp') {
      return { category: 'SCRATCH', reason: 'REGISTERED_SCRATCH_ROOT' };
    }
    if (top === 'archive') {
      return { category: 'ARCHIVE', reason: 'REGISTERED_ARCHIVE_ROOT' };
    }
    if (top === 'data') {
      return { category: 'LIVE_AUTHORITY_DATA', reason: 'LIVE_DATA_CONTAINER' };
    }
    if (FORMAL_TOP_LEVEL_DIRECTORIES.has(top) || FORMAL_TOP_LEVEL_FILES.has(top)) {
      return { category: 'AUTHORITATIVE_SOURCE', reason: 'FORMAL_ROOT_ENTRY' };
    }
    return { category: 'QUARANTINE', reason: 'MANDATORY_CATCH_ALL' };
  }
  if (relativePath === 'data/live') {
    return { category: 'LIVE_AUTHORITY_DATA', reason: 'REGISTERED_LIVE_ROOT' };
  }
  if (relativePath === 'data/README.md') {
    return { category: 'AUTHORITATIVE_SOURCE', reason: 'FORMAL_DATA_BOUNDARY_DOC' };
  }
  if (top === 'data' && inheritedCategory === 'LIVE_AUTHORITY_DATA') {
    return { category: 'QUARANTINE', reason: 'UNREGISTERED_DATA_SUBTREE' };
  }
  if (inheritedCategory !== undefined) {
    return { category: inheritedCategory, reason: 'SUBTREE_INHERITANCE' };
  }
  return { category: 'QUARANTINE', reason: 'MANDATORY_CATCH_ALL' };
};

const quarantineBlockingFor = (
  relativePath: string,
  inheritedCategory: ProductPathCategory | undefined,
): readonly ProductBlockingOperation[] => {
  const top = relativePath === '.' ? '.' : (relativePath.split('/')[0] ?? '');
  if (
    top === '.agent-tmp' ||
    top === 'archive' ||
    inheritedCategory === 'SCRATCH' ||
    inheritedCategory === 'ARCHIVE' ||
    inheritedCategory === 'LINKED_WORKTREE' ||
    inheritedCategory === 'DEPENDENCY_CACHE' ||
    inheritedCategory === 'GIT_ADMIN'
  ) {
    return Object.freeze([]);
  }
  if (top === 'data' || inheritedCategory === 'LIVE_AUTHORITY_DATA') {
    return Object.freeze(['release', 'authority_decision']);
  }
  return BLOCKING_OPERATION_ORDER;
};

const freezeFinding = (
  finding: ProductClassificationFinding,
): ProductClassificationFinding =>
  Object.freeze({
    path: finding.path,
    category: finding.category,
    objectType: finding.objectType,
    reason: finding.reason,
    coversSubtree: finding.coversSubtree,
    blockingFor: Object.freeze([...finding.blockingFor]),
  });

export const classifyProductFilesystem = (
  options: ClassifyProductFilesystemOptions,
): ProductClassificationProjection => {
  const root = validateAuthoritativeRoot(options.authoritativeRoot);
  const registeredBuildBundle =
    options.registeredBuildEvidenceBundlePath ??
    join(root, BUILD_EVIDENCE_RELATIVE_PATH);
  const registeredInstalledBundle =
    options.registeredInstalledBundlePath ?? INSTALLED_LAUNCHER_PATH;
  for (const [description, bundlePath] of [
    ['build-evidence', registeredBuildBundle],
    ['installed-launcher', registeredInstalledBundle],
  ] as const) {
    if (!isAbsolute(bundlePath)) {
      fail(
        'BUNDLE_ROLE_OR_LOCATION_MISMATCH',
        `Registered ${description} Bundle path must be absolute`,
      );
    }
  }

  const requestedLiveAuthorityPaths = options.registeredLiveAuthorityPaths ?? [];
  for (const path of requestedLiveAuthorityPaths) {
    const normalized = normalizeRegisteredRepoPath(root, path);
    if (!normalized.startsWith('data/live/')) {
      fail(
        'PATH_CLASSIFICATION_QUARANTINED',
        'Additional live authority registration must stay under data/live/',
      );
    }
  }
  const requestedDisposableTestPaths =
    options.registeredDisposableTestPaths ?? [];
  for (const path of requestedDisposableTestPaths) {
    const normalized = normalizeRegisteredRepoPath(root, path);
    if (!normalized.startsWith('.agent-tmp/')) {
      fail(
        'PATH_CLASSIFICATION_QUARANTINED',
        'Disposable test registration must stay under .agent-tmp/',
      );
    }
  }

  const liveAuthorityPaths = registeredRepoPathSet(root, [
    ...DEFAULT_LIVE_AUTHORITY_PATHS,
    ...requestedLiveAuthorityPaths,
  ]);
  const evidencePaths = registeredRepoPathSet(
    root,
    options.registeredEvidencePaths ?? [],
  );
  const disposableTestPaths = registeredRepoPathSet(
    root,
    requestedDisposableTestPaths,
  );
  const findings = new Map<string, ProductClassificationFinding>();

  const setFinding = (
    relativePath: string,
    category: ProductPathCategory,
    objectType: ClassifiedObjectType,
    reason: string,
    coversSubtree: boolean,
    inheritedCategory: ProductPathCategory | undefined,
  ): void => {
    findings.set(
      relativePath,
      freezeFinding({
        path: relativePath,
        category,
        objectType,
        reason,
        coversSubtree,
        blockingFor:
          category === 'QUARANTINE'
            ? quarantineBlockingFor(relativePath, inheritedCategory)
            : [],
      }),
    );
  };

  const enumerateRegisteredObject = (
    absolutePath: string,
    relativePath: string,
    state: Stats,
    objectType: ClassifiedObjectType,
    category: Extract<
      ProductPathCategory,
      'EVIDENCE' | 'SCRATCH' | 'LIVE_AUTHORITY_DATA'
    >,
    reason: string,
    inheritedCategory: ProductPathCategory | undefined,
  ): void => {
    setFinding(
      relativePath,
      category,
      objectType,
      reason,
      false,
      inheritedCategory,
    );
    if (!state.isDirectory()) return;
    let entries: readonly { readonly name: string }[];
    try {
      entries = readdirSync(absolutePath, { withFileTypes: true }).sort((left, right) =>
        byteOrder(left.name, right.name),
      );
    } catch {
      setFinding(
        relativePath,
        'QUARANTINE',
        objectType,
        'DIRECTORY_ENUMERATION_FAILED',
        true,
        inheritedCategory,
      );
      return;
    }
    for (const entry of entries) {
      const childAbsolutePath = join(absolutePath, entry.name);
      visit(childAbsolutePath, toRepoPath(root, childAbsolutePath), category);
    }
  };

  function visit(
    absolutePath: string,
    relativePath: string,
    inheritedCategory: ProductPathCategory | undefined,
  ): void {
    let state: Stats;
    try {
      state = lstatSync(absolutePath);
    } catch {
      setFinding(
        relativePath,
        'QUARANTINE',
        'unreadable',
        'LSTAT_FAILED',
        true,
        inheritedCategory,
      );
      return;
    }
    const objectType = classifiedObjectType(state);

    if (state.isSymbolicLink()) {
      setFinding(
        relativePath,
        'QUARANTINE',
        objectType,
        'SYMLINK_UNSUPPORTED',
        false,
        inheritedCategory,
      );
      return;
    }
    if (state.isFile() && state.nlink > 1) {
      setFinding(
        relativePath,
        'QUARANTINE',
        objectType,
        'HARDLINK_UNSUPPORTED',
        false,
        inheritedCategory,
      );
      return;
    }
    if (state.isFile()) {
      let descriptor: number | undefined;
      try {
        descriptor = openSync(
          absolutePath,
          fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW,
        );
      } catch {
        setFinding(
          relativePath,
          'QUARANTINE',
          objectType,
          'REGULAR_FILE_UNREADABLE',
          false,
          inheritedCategory,
        );
        return;
      } finally {
        if (descriptor !== undefined) closeSync(descriptor);
      }
    }
    if (!state.isDirectory() && !state.isFile()) {
      setFinding(
        relativePath,
        'QUARANTINE',
        objectType,
        'SPECIAL_OBJECT_UNSUPPORTED',
        false,
        inheritedCategory,
      );
      return;
    }

    if (relativePath === '.git') {
      if (!state.isDirectory()) {
        setFinding(
          relativePath,
          'QUARANTINE',
          objectType,
          'AUTHORITATIVE_GIT_ADMIN_NOT_DIRECTORY',
          true,
          inheritedCategory,
        );
      } else {
        setFinding(
          relativePath,
          'GIT_ADMIN',
          objectType,
          'AUTHORITATIVE_GIT_ADMIN',
          true,
          inheritedCategory,
        );
      }
      return;
    }
    if (relativePath.endsWith('/.git') || relativePath === '.git') {
      if (state.isFile() && isLegalWorktreePointer(root, absolutePath)) {
        setFinding(
          relativePath,
          'LEGAL_WORKTREE_POINTER',
          objectType,
          'WORKTREE_POINTER_TARGET_VERIFIED',
          false,
          inheritedCategory,
        );
      } else {
        setFinding(
          relativePath,
          'QUARANTINE',
          objectType,
          state.isDirectory()
            ? 'NESTED_GIT_DIRECTORY'
            : 'WORKTREE_POINTER_INVALID',
          state.isDirectory(),
          inheritedCategory,
        );
      }
      return;
    }

    if (relativePath.toLowerCase().endsWith('.app')) {
      if (!state.isDirectory()) {
        setFinding(
          relativePath,
          'QUARANTINE',
          objectType,
          'BUNDLE_ROOT_NOT_DIRECTORY',
          false,
          inheritedCategory,
        );
        return;
      }
      let bundleRole: BundleRole | undefined;
      if (absolutePath === registeredBuildBundle) bundleRole = 'build_evidence';
      else if (absolutePath === registeredInstalledBundle) {
        bundleRole = 'installed_launcher';
      }
      if (bundleRole === undefined) {
        setFinding(
          relativePath,
          'QUARANTINE',
          objectType,
          'UNREGISTERED_BUNDLE_LOCATION',
          true,
          inheritedCategory,
        );
        return;
      }
      try {
        verifyBundleIdentity({
          authoritativeRoot: root,
          bundlePath: absolutePath,
          bundleRole,
          registeredBuildEvidenceBundlePath: registeredBuildBundle,
          registeredInstalledBundlePath: registeredInstalledBundle,
        });
        setFinding(
          relativePath,
          'REGISTERED_BUNDLE',
          objectType,
          `REGISTERED_BUNDLE_${bundleRole.toUpperCase()}_VERIFIED`,
          true,
          inheritedCategory,
        );
      } catch (error) {
        const errorCode =
          error instanceof ProductIdentityError
            ? error.code
            : 'BUILD_IDENTITY_SCHEMA_INVALID';
        setFinding(
          relativePath,
          'QUARANTINE',
          objectType,
          `REGISTERED_BUNDLE_${errorCode}`,
          true,
          inheritedCategory,
        );
      }
      return;
    }

    if (databaseLikePath(relativePath) && !state.isFile()) {
      setFinding(
        relativePath,
        'QUARANTINE',
        objectType,
        'DATABASE_OR_ANCHOR_NOT_REGULAR_FILE',
        state.isDirectory(),
        inheritedCategory,
      );
      return;
    }
    if (evidencePaths.has(relativePath) && !databaseLikePath(relativePath)) {
      enumerateRegisteredObject(
        absolutePath,
        relativePath,
        state,
        objectType,
        'EVIDENCE',
        'REGISTERED_EVIDENCE',
        inheritedCategory,
      );
      return;
    }
    if (registeredPathCovers(disposableTestPaths, relativePath)) {
      enumerateRegisteredObject(
        absolutePath,
        relativePath,
        state,
        objectType,
        'SCRATCH',
        'REGISTERED_DISPOSABLE_TEST_OBJECT',
        inheritedCategory,
      );
      return;
    }

    if (databaseLikePath(relativePath)) {
      if (registeredPathCovers(liveAuthorityPaths, relativePath)) {
        setFinding(
          relativePath,
          'LIVE_AUTHORITY_DATA',
          objectType,
          'REGISTERED_LIVE_AUTHORITY_FILE',
          false,
          inheritedCategory,
        );
      } else {
        setFinding(
          relativePath,
          'QUARANTINE',
          objectType,
          'UNREGISTERED_DATABASE_OR_ANCHOR',
          false,
          inheritedCategory,
        );
      }
      return;
    }

    if (
      relativePath.startsWith('data/live/') &&
      state.isFile() &&
      !registeredPathCovers(liveAuthorityPaths, relativePath)
    ) {
      setFinding(
        relativePath,
        'QUARANTINE',
        objectType,
        'UNREGISTERED_LIVE_AUTHORITY_FILE',
        false,
        inheritedCategory,
      );
      return;
    }
    if (registeredPathCovers(liveAuthorityPaths, relativePath)) {
      enumerateRegisteredObject(
        absolutePath,
        relativePath,
        state,
        objectType,
        'LIVE_AUTHORITY_DATA',
        'REGISTERED_LIVE_AUTHORITY_FILE',
        inheritedCategory,
      );
      return;
    }
    if (
      isMisplacedProductEntry(
        absolutePath,
        relativePath,
        state,
        inheritedCategory,
      )
    ) {
      setFinding(
        relativePath,
        'QUARANTINE',
        objectType,
        'MISPLACED_PRODUCT_ENTRY',
        state.isDirectory(),
        inheritedCategory,
      );
      return;
    }

    let base = inheritedBaseCategory(relativePath, inheritedCategory);
    const segments = relativePath.split('/');
    const name = segments.at(-1) ?? '';
    const rootDirectoryPredicate =
      relativePath === '.' ||
      (segments.length === 1 &&
        (FORMAL_TOP_LEVEL_DIRECTORIES.has(name) ||
          name === '.agent-tmp' ||
          name === '.pnpm-store' ||
          name === 'archive' ||
          name === 'data' ||
          name === 'node_modules')) ||
      relativePath === 'data/live' ||
      name === 'node_modules' ||
      ((name === 'dist' || name === 'coverage') &&
        base.category === 'GENERATED_ARTIFACT');
    const rootFilePredicate =
      segments.length === 1 && FORMAL_TOP_LEVEL_FILES.has(name);
    if (
      (rootDirectoryPredicate && !state.isDirectory()) ||
      (rootFilePredicate && !state.isFile())
    ) {
      setFinding(
        relativePath,
        'QUARANTINE',
        objectType,
        'ROOT_PREDICATE_OBJECT_TYPE_MISMATCH',
        state.isDirectory(),
        inheritedCategory,
      );
      return;
    }
    if (state.isDirectory() && relativePath !== '.') {
      const pointerPath = join(absolutePath, '.git');
      const pointerState = lstatSync(pointerPath, { throwIfNoEntry: false });
      if (
        pointerState !== undefined &&
        pointerState.isFile() &&
        !pointerState.isSymbolicLink() &&
        isLegalWorktreePointer(root, pointerPath)
      ) {
        base = {
          category: 'LINKED_WORKTREE',
          reason: 'LEGAL_WORKTREE_ROOT',
        };
      }
    }

    const collapseSubtree =
      state.isDirectory() &&
      (base.category === 'DEPENDENCY_CACHE' ||
        (base.category === 'QUARANTINE' &&
          (relativePath.endsWith('/.git') || relativePath.endsWith('.app'))));
    setFinding(
      relativePath,
      base.category,
      objectType,
      base.reason,
      collapseSubtree,
      inheritedCategory,
    );
    if (!state.isDirectory() || collapseSubtree) return;

    let entries: readonly { readonly name: string }[];
    try {
      entries = readdirSync(absolutePath, { withFileTypes: true }).sort((left, right) =>
        byteOrder(left.name, right.name),
      );
    } catch {
      setFinding(
        relativePath,
        'QUARANTINE',
        objectType,
        'DIRECTORY_ENUMERATION_FAILED',
        true,
        inheritedCategory,
      );
      return;
    }
    for (const entry of entries) {
      const childAbsolutePath = join(absolutePath, entry.name);
      const childRelativePath = toRepoPath(root, childAbsolutePath);
      visit(childAbsolutePath, childRelativePath, base.category);
    }
  }

  visit(root, '.', undefined);
  const orderedFindings = [...findings.values()].sort((left, right) =>
    byteOrder(left.path, right.path),
  );
  return Object.freeze({
    protocol: PRODUCT_CLASSIFICATION_PROTOCOL,
    findings: Object.freeze(orderedFindings),
  });
};

export const evaluateClassificationOperation = (
  projection: ProductClassificationProjection,
  operation: ProductClassificationOperation,
): ClassificationOperationEvaluation => {
  const blockers = projection.findings.filter((finding) =>
    finding.blockingFor.includes(operation as ProductBlockingOperation),
  );
  return Object.freeze({
    operation,
    blocked: blockers.length > 0,
    blockers: Object.freeze(blockers),
  });
};

export const renderProductClassificationProjection = (
  projection: ProductClassificationProjection,
): string =>
  `${JSON.stringify(
    {
      protocol: PRODUCT_CLASSIFICATION_PROTOCOL,
      findings: projection.findings.map((finding) => ({
        path: finding.path,
        category: finding.category,
        objectType: finding.objectType,
        reason: finding.reason,
        coversSubtree: finding.coversSubtree,
        blockingFor: [...finding.blockingFor],
      })),
    },
    null,
    2,
  )}\n`;
