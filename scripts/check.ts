import { dirname, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync, lstatSync, readdirSync, readlinkSync } from 'node:fs';

import { resolveNestedPnpm } from './lib/nested-pnpm.ts';
import { requireNodeTestFiles } from './lib/test-inventory.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratchRoot = resolve(projectRoot, '.agent-tmp');

const scratchSnapshot = (): ReadonlyMap<string, string> => {
  const snapshot = new Map<string, string>();
  if (!existsSync(scratchRoot)) return snapshot;
  const pending: readonly [string, string][] = [['', scratchRoot]];
  const queue = [...pending];
  while (queue.length > 0) {
    const current = queue.pop();
    if (current === undefined) break;
    const [relativePath, absolutePath] = current;
    for (const entry of readdirSync(absolutePath, { withFileTypes: true })) {
      const entryRelative = relativePath.length === 0
        ? entry.name
        : `${relativePath}/${entry.name}`;
      const entryAbsolute = resolve(absolutePath, entry.name);
      const metadata = lstatSync(entryAbsolute);
      if (entry.isDirectory()) {
        snapshot.set(entryRelative, 'directory');
        queue.push([entryRelative, entryAbsolute]);
      } else if (entry.isSymbolicLink()) {
        snapshot.set(entryRelative, `symlink:${readlinkSync(entryAbsolute)}`);
      } else {
        snapshot.set(
          entryRelative,
          `file:${String(metadata.size)}:${String(metadata.mtimeMs)}`,
        );
      }
    }
  }
  return snapshot;
};

const scratchBefore = scratchSnapshot();

const sourceFiles = (root: string): readonly string[] => {
  const files: string[] = [];
  if (!existsSync(root)) return files;
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) break;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const absolute = resolve(current, entry.name);
      if (entry.isDirectory()) pending.push(absolute);
      else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
        files.push(absolute);
      }
    }
  }
  return files.sort();
};

const compilerOutputStem = (path: string): string | null => {
  for (const suffix of ['.d.ts.map', '.js.map', '.d.ts', '.js']) {
    if (path.endsWith(suffix)) return path.slice(0, -suffix.length);
  }
  return null;
};

const verifyCompilerArtifacts = (): readonly string[] => {
  const issues: string[] = [];
  for (const parent of ['apps', 'packages']) {
    const parentPath = resolve(projectRoot, parent);
    for (const entry of readdirSync(parentPath, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const packageRoot = resolve(parentPath, entry.name);
      if (!existsSync(resolve(packageRoot, 'tsconfig.build.json'))) continue;
      const sources = sourceFiles(resolve(packageRoot, 'src'));
      const expected = new Map<string, number>();
      for (const source of sources) {
        const stem = relative(packageRoot, source).slice(0, -'.ts'.length);
        const sourceMtime = lstatSync(source).mtimeMs;
        for (const suffix of ['.js', '.js.map', '.d.ts', '.d.ts.map']) {
          expected.set(`${stem}${suffix}`, sourceMtime);
        }
      }
      const distRoot = resolve(packageRoot, 'dist');
      const allDistFiles: string[] = [];
      if (existsSync(distRoot)) {
        const pending = [distRoot];
        while (pending.length > 0) {
          const current = pending.pop();
          if (current === undefined) break;
          for (const output of readdirSync(current, { withFileTypes: true })) {
            const absolute = resolve(current, output.name);
            if (output.isDirectory()) pending.push(absolute);
            else if (output.isFile()) allDistFiles.push(absolute);
          }
        }
      }
      const seen = new Set<string>();
      for (const output of allDistFiles) {
        const outputRelative = relative(distRoot, output);
        if (compilerOutputStem(outputRelative) === null) continue;
        seen.add(outputRelative);
        const sourceMtime = expected.get(outputRelative);
        if (sourceMtime === undefined) {
          issues.push(`orphan:${relative(projectRoot, output)}`);
        } else if (lstatSync(output).mtimeMs < sourceMtime) {
          issues.push(`stale:${relative(projectRoot, output)}`);
        }
      }
      for (const expectedOutput of expected.keys()) {
        if (!seen.has(expectedOutput)) {
          issues.push(
            `missing:${relative(projectRoot, resolve(distRoot, expectedOutput))}`,
          );
        }
      }
    }
  }
  return issues.sort();
};
let rootTests: readonly string[];
try {
  rootTests = requireNodeTestFiles(resolve(projectRoot, 'tests'));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
type CheckStep = readonly [string, readonly string[]];

// Build the whole dependency graph before any consumer is allowed to resolve
// workspace package exports. Every package intentionally exports `dist/`, so
// typechecking or testing first would consume missing or stale compiler output
// and misdiagnose a build-state problem as a source defect.
const buildChecks: readonly CheckStep[] = [
  ['node', ['scripts/verify-project-structure.ts']],
  ['node', ['scripts/verify-repository-boundary.ts']],
  ['pnpm', ['run', 'build']],
];

const validationChecks: readonly CheckStep[] = [
  ['pnpm', ['-r', '--workspace-concurrency=1', '--if-present', 'typecheck']],
  // `pnpm -r` only visits workspace members, so scripts/ and tests/ were
  // typechecked by nothing: 28 of 214 tracked .ts files, including every gate
  // script, the builder that stamps the shipped launcher, and the only file
  // that spends real money. They held 13 real strict-mode errors under a green
  // 747-test gate. This step is what makes that impossible to repeat.
  ['pnpm', ['run', 'typecheck:tools']],
  ['pnpm', ['-r', '--workspace-concurrency=1', '--if-present', 'test']],
  // Cross-workspace and frozen-evidence tests run after all source tests. A
  // deliberately stale review packet may fail this phase, but it can no
  // longer prevent the API/worker/compiler artifacts from being produced.
  ['node', ['--test', ...rootTests]],
  // The capability doc claims to be a projection of the registry; this is
  // what makes that claim true rather than aspirational.
  ['node', ['scripts/generate-capability-docs.ts', '--check']],
  // Last, because it needs every dist/ above: the suites run in-process
  // against ':memory:', so nothing before this point proves a real
  // file-backed database survives a stop and restart, that an effect lands
  // on a real disk, or that the worker can attach to the same files. Its
  // first run falsified a documented claim about concurrent openers, which
  // is the argument for keeping it in the gate rather than beside it.
  ['node', ['scripts/operational-smoke.ts']]
];

const nestedPnpm = resolveNestedPnpm(process.env, process.execPath);

const runChecks = (checks: readonly CheckStep[]): void => {
  for (const [command, args] of checks) {
    // 'pnpm' steps must not bet on a global pnpm (see lib/nested-pnpm.ts);
    // 'node' steps reuse the exact binary already running this gate.
    const [argv0, argv]: readonly [string, readonly string[]] =
      command === 'pnpm'
        ? [nestedPnpm.command, [...nestedPnpm.leadingArgs, ...args]]
        : command === 'node'
          ? [process.execPath, args]
          : [command, args];
    const result = spawnSync(argv0, [...argv], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: 'inherit',
      shell: false
    });
    if (result.error !== undefined) {
      // A spawn error has no exit status; reporting nothing here is how the
      // gate once died silently. A check that cannot run is a failing check.
      console.error(
        JSON.stringify(
          {
            outcome: 'check_step_could_not_run',
            step: [command, ...args].join(' '),
            resolvedCommand: [argv0, ...argv].join(' '),
            pnpmResolution: nestedPnpm.source,
            error: result.error.message
          },
          null,
          2
        )
      );
      process.exitCode = 1;
      break;
    }
    if (result.status !== 0) {
      console.error(
        JSON.stringify(
          {
            outcome: 'check_step_failed',
            step: [command, ...args].join(' '),
            exitCode: result.status,
            signal: result.signal ?? null
          },
          null,
          2
        )
      );
      process.exitCode = result.status ?? 1;
      break;
    }
  }
};

runChecks(buildChecks);
if ((process.exitCode ?? 0) === 0) {
  const artifactIssues = verifyCompilerArtifacts();
  if (artifactIssues.length > 0) {
    console.error(
      JSON.stringify(
        {
          outcome: 'check_compiler_artifact_drift',
          phase: 'after_build',
          issues: artifactIssues,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}
if ((process.exitCode ?? 0) === 0) {
  runChecks(validationChecks);
}

const scratchAfter = scratchSnapshot();
const scratchChanges = [
  ...[...scratchAfter.entries()]
    .filter(([path, value]) => scratchBefore.get(path) !== value)
    .map(([path]) => `added_or_changed:${path}`),
  ...[...scratchBefore.keys()]
    .filter((path) => !scratchAfter.has(path))
    .map((path) => `removed:${path}`),
].sort();
if (scratchChanges.length > 0) {
  console.error(
    JSON.stringify(
      {
        outcome: 'check_scratch_residue_detected',
        changes: scratchChanges.slice(0, 100),
        omittedChanges: Math.max(0, scratchChanges.length - 100),
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
}

if ((process.exitCode ?? 0) === 0) {
  const artifactIssues = verifyCompilerArtifacts();
  if (artifactIssues.length > 0) {
    console.error(
      JSON.stringify(
        {
          outcome: 'check_compiler_artifact_drift',
          phase: 'after_validation',
          issues: artifactIssues,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}
