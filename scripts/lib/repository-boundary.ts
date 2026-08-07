import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

export interface BoundaryViolation {
  readonly code:
    | 'NOT_GIT_ROOT'
    | 'FORBIDDEN_SOURCE_REFERENCE'
    | 'SEVERED_NAME_PRESENT'
    | 'EXTERNAL_LOCAL_DEPENDENCY'
    | 'GIT_SUBMODULE_PRESENT'
    | 'SYMLINK_PRESENT';
  readonly path: string;
  readonly detail: string;
}

const ignoredNames = new Set([
  '.agent-tmp',
  '.git',
  'archive',
  'coverage',
  'dist',
  'node_modules'
]);

const runtimeRoots = ['apps', 'packages'];
/**
 * Severance (ADR-004) covers the entire live tree: runtime code, operator
 * scripts, root tests, documentation, and top-level manifests. `data/` is
 * excluded as stored state, not product source — events sealed before
 * 2026-08-06 legitimately carry the frozen wire literal inside the DB.
 */
const severanceRoots = ['apps', 'packages', 'scripts', 'tests', 'docs'];
const runtimeTextExtensions = new Set([
  '.cjs',
  '.css',
  '.html',
  '.js',
  '.json',
  '.jsx',
  '.mjs',
  '.mts',
  '.scss',
  '.sh',
  '.sql',
  '.ts',
  '.tsx',
  '.yaml',
  '.yml',
  '.zsh'
]);
const severanceTextExtensions = new Set([
  ...runtimeTextExtensions,
  '.md',
  '.txt'
]);

const forbiddenSourceMarkers = [
  ['personal', 'brain', 'platform', 'architecture'].join('-'),
  ['Desktop', '第二大脑', 'personal-brain-platform-architecture'].join('/')
] as const;

/**
 * ADR-004: the severed predecessor's name may not appear anywhere in runtime
 * code, configuration, scripts, or tests. The token and the single sanctioned
 * frozen wire literal are assembled from fragments here so this enforcement
 * file cannot flag itself — the assembly is documented, not hidden.
 */
const SEVERED_NAME = ['d', 'i', 'e', 'l'].join('');
const SEVERED_NAME_PATTERN = new RegExp(SEVERED_NAME, 'iu');
/**
 * Events appended before 2026-08-06 carry this schema tag sealed inside
 * their digest chain; the kernel accepts it on read forever and never writes
 * it again. Occurrences of exactly this literal are stripped before the
 * severed-name scan — it is frozen stored-data compatibility, not a
 * relationship.
 */
export const SANCTIONED_FROZEN_WIRE_LITERAL = `continuum.${SEVERED_NAME}-memory-kernel.event.v1`;

function walkFiles(root: string): string[] {
  const files: string[] = [];
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    if (ignoredNames.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path));
    else files.push(path);
  }
  return files;
}

export function containsForbiddenSourceReference(text: string): boolean {
  return forbiddenSourceMarkers.some((marker) => text.includes(marker));
}

export function containsSeveredName(text: string): boolean {
  return SEVERED_NAME_PATTERN.test(
    text.split(SANCTIONED_FROZEN_WIRE_LITERAL).join('')
  );
}

/** Filenames have no wire-format exemption: every path component is live metadata. */
export function pathContainsSeveredName(path: string): boolean {
  return SEVERED_NAME_PATTERN.test(path);
}

export function localDependencyEscapesRepository(
  repositoryRoot: string,
  dependency: string,
  dependencyBase: string = repositoryRoot
): boolean {
  if (!dependency.startsWith('file:') && !dependency.startsWith('link:')) {
    return false;
  }
  const target = dependency.slice(dependency.indexOf(':') + 1);
  // npm file:/link: specs are relative to the package.json that declares
  // them, not to the monorepo root. Resolve from that package directory or a
  // nested package can be falsely rejected (or, worse, an escape misread).
  const resolved = resolve(dependencyBase, target);
  const rel = relative(repositoryRoot, resolved);
  return rel.startsWith('..') || resolve(repositoryRoot) === resolved;
}

function packageDependencyViolations(
  repositoryRoot: string,
  packagePath: string
): BoundaryViolation[] {
  const parsed = JSON.parse(readFileSync(packagePath, 'utf8')) as Record<
    string,
    unknown
  >;
  const violations: BoundaryViolation[] = [];
  for (const field of [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies'
  ]) {
    const dependencies = parsed[field];
    if (dependencies === null || typeof dependencies !== 'object') continue;
    for (const [name, value] of Object.entries(
      dependencies as Record<string, unknown>
    )) {
      if (
        typeof value === 'string' &&
        localDependencyEscapesRepository(
          repositoryRoot,
          value,
          dirname(packagePath)
        )
      ) {
        violations.push({
          code: 'EXTERNAL_LOCAL_DEPENDENCY',
          path: relative(repositoryRoot, packagePath),
          detail: `${field}.${name} points outside the Continuum repository`
        });
      }
    }
  }
  return violations;
}

export function auditRepositoryBoundary(
  repositoryRoot: string
): readonly BoundaryViolation[] {
  const root = realpathSync(repositoryRoot);
  const violations: BoundaryViolation[] = [];
  const gitRoot = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: root,
    encoding: 'utf8'
  });
  if (
    gitRoot.status !== 0 ||
    realpathSync(gitRoot.stdout.trim()) !== root
  ) {
    violations.push({
      code: 'NOT_GIT_ROOT',
      path: '.',
      detail: 'Continuum must execute from its own Git top-level directory'
    });
  }

  const gitmodules = join(root, '.gitmodules');
  try {
    lstatSync(gitmodules);
    violations.push({
      code: 'GIT_SUBMODULE_PRESENT',
      path: '.gitmodules',
      detail: 'Continuum forbids Git submodules'
    });
  } catch {
    // Absence is the required state.
  }

  const allFiles = walkFiles(root);
  for (const path of allFiles) {
    const rel = relative(root, path);
    if (pathContainsSeveredName(rel)) {
      violations.push({
        code: 'SEVERED_NAME_PRESENT',
        path: rel,
        detail:
          'ADR-004: a live file or directory name contains the severed predecessor name'
      });
    }
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) {
      violations.push({
        code: 'SYMLINK_PRESENT',
        path: rel,
        detail: 'Formal Continuum files must be self-contained, not symlinks'
      });
      continue;
    }
    if (rel.endsWith('package.json')) {
      violations.push(...packageDependencyViolations(root, path));
    }
  }

  for (const runtimeRoot of runtimeRoots) {
    const path = join(root, runtimeRoot);
    for (const file of walkFiles(path)) {
      if (!runtimeTextExtensions.has(extname(file))) continue;
      const text = readFileSync(file, 'utf8');
      if (containsForbiddenSourceReference(text)) {
        violations.push({
          code: 'FORBIDDEN_SOURCE_REFERENCE',
          path: relative(root, file),
          detail: 'Runtime code contains a direct reference to an external source repository'
        });
      }
    }
  }

  const severanceFiles: string[] = [];
  for (const severanceRoot of severanceRoots) {
    severanceFiles.push(...walkFiles(join(root, severanceRoot)));
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && !ignoredNames.has(entry.name)) {
      severanceFiles.push(join(root, entry.name));
    }
  }
  for (const file of severanceFiles) {
    if (!severanceTextExtensions.has(extname(file))) continue;
    const text = readFileSync(file, 'utf8');
    if (containsSeveredName(text)) {
      violations.push({
        code: 'SEVERED_NAME_PRESENT',
        path: relative(root, file),
        detail:
          'ADR-004: the severed predecessor name may not appear anywhere in the live tree — code, config, scripts, tests, docs, or root manifests (only the sanctioned frozen wire literal is exempt)'
      });
    }
  }

  return Object.freeze(violations.map((entry) => Object.freeze(entry)));
}
