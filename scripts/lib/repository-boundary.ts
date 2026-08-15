import {
  closeSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

export interface BoundaryViolation {
  readonly code:
    | 'NOT_GIT_ROOT'
    | 'FORBIDDEN_SOURCE_REFERENCE'
    | 'SEVERED_NAME_PRESENT'
    | 'EXTERNAL_LOCAL_DEPENDENCY'
    | 'GIT_SUBMODULE_PRESENT'
    | 'SYMLINK_PRESENT'
    | 'WALK_INCOMPLETE'
    | 'CONTENT_SCAN_FAILED'
    | 'INVALID_PACKAGE_MANIFEST';
  readonly path: string;
  readonly detail: string;
}

export interface BoundaryObservation {
  readonly code:
    | 'SCRATCH_BOUNDARY_MARKER'
    | 'ARCHIVED_BOUNDARY_MARKER'
    | 'SCRATCH_SYMLINK_PRESENT'
    | 'ARCHIVED_SYMLINK_PRESENT'
    | 'SCRATCH_WALK_INCOMPLETE'
    | 'ARCHIVED_WALK_INCOMPLETE'
    | 'EXCLUDED_TREE';
  readonly path: string;
  readonly detail: string;
}

export interface BoundaryAuditReport {
  readonly violations: readonly BoundaryViolation[];
  readonly observations: readonly BoundaryObservation[];
  readonly scannedFileCount: number;
  readonly binaryPaths: readonly string[];
  readonly excludedTrees: readonly string[];
}

type BoundaryScope = 'formal' | 'scratch' | 'archive';

/** Dependency/cache metadata is not a Continuum artifact. Every other tree,
 * including dist/ and data/, is walked. */
const excludedTreeNames = new Set(['.git', 'coverage', 'node_modules']);

/**
 * Boundary scans cover every live directory discovered under the repository,
 * including future top-level directories, shipped artifacts, live
 * configuration, and stored state. Only dependency/VCS/coverage trees are
 * excluded and every exclusion is reported.
 */
/** @deprecated Content, not an extension allowlist, now decides scanability. */
export function isRuntimeBoundaryTextPath(path: string): boolean {
  return path.length > 0;
}

/** @deprecated Content, not an extension allowlist, now decides scanability. */
export function isSeveranceBoundaryTextPath(path: string): boolean {
  return path.length > 0;
}

const forbiddenSourceMarkers = [
  ['personal', 'brain', 'platform', 'architecture'].join('-'),
  [
    'Desktop',
    '第二大脑',
    ['personal', 'brain', 'platform', 'architecture'].join('-')
  ].join('/')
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

/**
 * ADR-004 severs the predecessor name from PRODUCT artifacts — code,
 * configuration, scripts, tests, docs, generated output. The live authority
 * database is none of those: it stores third-party bytes verbatim under
 * append-only rules, and a Mind's free-text reply may lawfully mention any
 * name it remembers. The first real paid delivery (2026-08-15, LIMITATIONS
 * 158) stored exactly such a reply; rewriting or blocking it would falsify
 * the authority record the whole product exists to keep honest. Only the
 * live authority pair's payload bytes are exempt — their file NAMES stay
 * fully enforced above, and every other live-data file (identity, config)
 * remains content-scanned.
 */
export function isSeveredNameContentExempt(relativePath: string): boolean {
  return /^data\/live\/[^/]+\.sqlite(?:-wal|-shm)?$/u.test(relativePath);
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
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(readFileSync(packagePath, 'utf8')) as Record<
      string,
      unknown
    >;
  } catch (error) {
    return [
      {
        code: 'INVALID_PACKAGE_MANIFEST',
        path: relative(repositoryRoot, packagePath),
        detail: `package.json cannot be parsed: ${error instanceof Error ? error.message : String(error)}`,
      },
    ];
  }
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

const scopeFor = (relativePath: string): BoundaryScope => {
  const first = relativePath.split('/')[0];
  return first === '.agent-tmp'
    ? 'scratch'
    : first === 'archive'
      ? 'archive'
      : 'formal';
};

const STREAM_CHUNK_BYTES = 1024 * 1024;
const CONTENT_CARRY_CHARS = 256;

interface ContentScan {
  readonly forbiddenSourceReference: boolean;
  readonly severedName: boolean;
  readonly binary: boolean;
}

/** Stream every byte, including extensionless launchers and binaries. The
 * carry preserves markers and the sanctioned wire literal across chunks. */
const scanFileContent = (path: string): ContentScan => {
  const descriptor = openSync(path, 'r');
  const decoder = new StringDecoder('utf8');
  const buffer = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
  let pending = '';
  let forbiddenSourceReference = false;
  let severedName = false;
  let binary = false;
  let sampledBytes = 0;
  let controlBytes = 0;
  const inspect = (text: string): void => {
    if (!forbiddenSourceReference) {
      forbiddenSourceReference = containsForbiddenSourceReference(text);
    }
    if (!severedName) severedName = containsSeveredName(text);
  };
  try {
    while (true) {
      const bytesRead = readSync(descriptor, buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      const chunk = buffer.subarray(0, bytesRead);
      if (sampledBytes < 65_536) {
        const sampleLength = Math.min(chunk.length, 65_536 - sampledBytes);
        for (let index = 0; index < sampleLength; index += 1) {
          const byte = chunk[index] ?? 0;
          if (byte === 0) binary = true;
          if (
            byte < 32 &&
            byte !== 9 &&
            byte !== 10 &&
            byte !== 13
          ) {
            controlBytes += 1;
          }
        }
        sampledBytes += sampleLength;
      }
      pending += decoder.write(chunk);
      if (pending.length > CONTENT_CARRY_CHARS * 2) {
        const boundary = pending.length - CONTENT_CARRY_CHARS;
        inspect(pending.slice(0, boundary));
        pending = pending.slice(boundary);
      }
    }
    pending += decoder.end();
    inspect(pending);
  } finally {
    closeSync(descriptor);
  }
  if (sampledBytes > 0 && controlBytes / sampledBytes > 0.05) binary = true;
  return { forbiddenSourceReference, severedName, binary };
};

const dedupeByCodeAndPath = <Entry extends { readonly code: string; readonly path: string }>(
  entries: readonly Entry[],
): readonly Entry[] => {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const key = `${entry.code}\u0000${entry.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export function auditRepositoryBoundaryReport(
  repositoryRoot: string
): BoundaryAuditReport {
  const root = realpathSync(repositoryRoot);
  const violations: BoundaryViolation[] = [];
  const observations: BoundaryObservation[] = [];
  const files: string[] = [];
  const binaryPaths: string[] = [];
  const excludedTrees: string[] = [];
  const gitRoot = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: root,
    encoding: 'utf8'
  });
  let resolvedGitRoot: string | null = null;
  try {
    resolvedGitRoot =
      gitRoot.status === 0 && gitRoot.stdout.trim().length > 0
        ? realpathSync(gitRoot.stdout.trim())
        : null;
  } catch {
    resolvedGitRoot = null;
  }
  if (resolvedGitRoot !== root) {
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

  const reportPathIssue = (
    scope: BoundaryScope,
    rel: string,
    detail: string,
  ): void => {
    if (scope === 'formal') {
      violations.push({ code: 'WALK_INCOMPLETE', path: rel, detail });
    } else {
      observations.push({
        code:
          scope === 'scratch'
            ? 'SCRATCH_WALK_INCOMPLETE'
            : 'ARCHIVED_WALK_INCOMPLETE',
        path: rel,
        detail,
      });
    }
  };
  const reportMarker = (
    scope: BoundaryScope,
    rel: string,
    code: 'FORBIDDEN_SOURCE_REFERENCE' | 'SEVERED_NAME_PRESENT',
    detail: string,
  ): void => {
    if (scope === 'formal') {
      violations.push({ code, path: rel, detail });
    } else {
      observations.push({
        code:
          scope === 'scratch'
            ? 'SCRATCH_BOUNDARY_MARKER'
            : 'ARCHIVED_BOUNDARY_MARKER',
        path: rel,
        detail,
      });
    }
  };
  const walk = (directory: string): void => {
    const directoryRel = relative(root, directory) || '.';
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      reportPathIssue(
        scopeFor(directoryRel),
        directoryRel,
        `directory could not be read: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    for (const entry of entries) {
      const path = join(directory, entry.name);
      const rel = relative(root, path);
      const scope = scopeFor(rel);
      if (entry.isDirectory() && excludedTreeNames.has(entry.name)) {
        excludedTrees.push(rel);
        observations.push({
          code: 'EXCLUDED_TREE',
          path: rel,
          detail: 'dependency, VCS, or coverage tree is outside the product artifact boundary',
        });
        continue;
      }
      if (pathContainsSeveredName(rel)) {
        reportMarker(
          scope,
          rel,
          'SEVERED_NAME_PRESENT',
          'a file or directory name contains the severed predecessor name',
        );
      }
      if (entry.isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk(root);

  for (const path of files) {
    const rel = relative(root, path);
    const scope = scopeFor(rel);
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      reportPathIssue(
        scope,
        rel,
        `path metadata could not be read: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }
    if (stat.isSymbolicLink()) {
      if (scope === 'formal') {
        violations.push({
          code: 'SYMLINK_PRESENT',
          path: rel,
          detail: 'Formal Continuum files must be self-contained, not symlinks',
        });
      } else {
        observations.push({
          code:
            scope === 'scratch'
              ? 'SCRATCH_SYMLINK_PRESENT'
              : 'ARCHIVED_SYMLINK_PRESENT',
          path: rel,
          detail: 'non-formal scope contains a symlink; target bytes were not followed',
        });
      }
      continue;
    }
    if (scope === 'formal' && rel.endsWith('package.json')) {
      violations.push(...packageDependencyViolations(root, path));
    }
    try {
      const content = scanFileContent(path);
      if (content.binary) binaryPaths.push(rel);
      if (content.forbiddenSourceReference) {
        reportMarker(
          scope,
          rel,
          'FORBIDDEN_SOURCE_REFERENCE',
          'file content contains a direct reference to an external source repository',
        );
      }
      if (content.severedName && !isSeveredNameContentExempt(rel)) {
        reportMarker(
          scope,
          rel,
          'SEVERED_NAME_PRESENT',
          'file content contains the severed predecessor name; only the sanctioned frozen wire literal and live authority database payload bytes are exempt',
        );
      }
    } catch (error) {
      if (scope === 'formal') {
        violations.push({
          code: 'CONTENT_SCAN_FAILED',
          path: rel,
          detail: `file could not be scanned: ${error instanceof Error ? error.message : String(error)}`,
        });
      } else {
        reportPathIssue(
          scope,
          rel,
          `file could not be scanned: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  return Object.freeze({
    violations: Object.freeze(
      dedupeByCodeAndPath(violations).map((entry) => Object.freeze(entry)),
    ),
    observations: Object.freeze(
      dedupeByCodeAndPath(observations).map((entry) => Object.freeze(entry)),
    ),
    scannedFileCount: files.length,
    binaryPaths: Object.freeze([...new Set(binaryPaths)].sort()),
    excludedTrees: Object.freeze([...new Set(excludedTrees)].sort()),
  });
}

export function auditRepositoryBoundary(
  repositoryRoot: string,
): readonly BoundaryViolation[] {
  return auditRepositoryBoundaryReport(repositoryRoot).violations;
}
