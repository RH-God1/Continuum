import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

export interface BoundaryViolation {
  readonly code:
    | 'NOT_GIT_ROOT'
    | 'FORBIDDEN_DIEL_REFERENCE'
    | 'EXTERNAL_LOCAL_DEPENDENCY'
    | 'GIT_SUBMODULE_PRESENT'
    | 'SYMLINK_PRESENT';
  readonly path: string;
  readonly detail: string;
}

const ignoredNames = new Set([
  '.agent-tmp',
  '.git',
  'coverage',
  'dist',
  'node_modules'
]);

const runtimeRoots = ['apps', 'packages'];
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
  '.sql',
  '.ts',
  '.tsx',
  '.yaml',
  '.yml'
]);

const forbiddenSourceMarkers = [
  ['personal', 'brain', 'platform', 'architecture'].join('-'),
  ['Desktop', '第二大脑', 'personal-brain-platform-architecture'].join('/')
] as const;

function walkFiles(root: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (ignoredNames.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path));
    else files.push(path);
  }
  return files;
}

export function containsForbiddenDielReference(text: string): boolean {
  return forbiddenSourceMarkers.some((marker) => text.includes(marker));
}

export function localDependencyEscapesRepository(
  repositoryRoot: string,
  dependency: string
): boolean {
  if (!dependency.startsWith('file:') && !dependency.startsWith('link:')) {
    return false;
  }
  const target = dependency.slice(dependency.indexOf(':') + 1);
  const resolved = resolve(repositoryRoot, target);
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
        localDependencyEscapesRepository(repositoryRoot, value)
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
      detail: 'Continuum forbids Git submodules, including a Diel submodule'
    });
  } catch {
    // Absence is the required state.
  }

  const allFiles = walkFiles(root);
  for (const path of allFiles) {
    const rel = relative(root, path);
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
      if (containsForbiddenDielReference(text)) {
        violations.push({
          code: 'FORBIDDEN_DIEL_REFERENCE',
          path: relative(root, file),
          detail: 'Runtime code contains a direct reference to the Diel source repository'
        });
      }
    }
  }

  return Object.freeze(violations.map((entry) => Object.freeze(entry)));
}

