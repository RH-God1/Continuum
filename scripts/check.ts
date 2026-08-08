import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { resolveNestedPnpm } from './lib/nested-pnpm.ts';
import { requireNodeTestFiles } from './lib/test-inventory.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let rootTests: readonly string[];
try {
  rootTests = requireNodeTestFiles(resolve(projectRoot, 'tests'));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
const checks: readonly (readonly [string, readonly string[]])[] = [
  ['node', ['scripts/verify-project-structure.ts']],
  ['node', ['scripts/verify-repository-boundary.ts']],
  ['node', ['--test', ...rootTests]],
  ['pnpm', ['--filter', '@continuum/memory-kernel', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/memory-kernel', 'test']],
  ['pnpm', ['--filter', '@continuum/memory-kernel', 'build']],
  ['pnpm', ['--filter', '@continuum/contracts', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/contracts', 'test']],
  ['pnpm', ['--filter', '@continuum/contracts', 'build']],
  ['pnpm', ['--filter', '@continuum/memory-domain', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/memory-domain', 'test']],
  ['pnpm', ['--filter', '@continuum/memory-domain', 'build']],
  ['pnpm', ['--filter', '@continuum/storage-sqlite', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/storage-sqlite', 'test']],
  ['pnpm', ['--filter', '@continuum/storage-sqlite', 'build']],
  ['pnpm', ['--filter', '@continuum/minds-adapter', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/minds-adapter', 'test']],
  ['pnpm', ['--filter', '@continuum/minds-adapter', 'build']],
  ['pnpm', ['--filter', '@continuum/agency', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/agency', 'test']],
  ['pnpm', ['--filter', '@continuum/agency', 'build']],
  ['pnpm', ['--filter', '@continuum/controller', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/controller', 'test']],
  ['pnpm', ['--filter', '@continuum/controller', 'build']],
  ['pnpm', ['--filter', '@continuum/reconciliation', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/reconciliation', 'test']],
  ['pnpm', ['--filter', '@continuum/reconciliation', 'build']],
  ['pnpm', ['--filter', '@continuum/worker', 'typecheck']],
  // Build before test: one worker test spawns the built bin to prove the
  // process really starts, scans, and shuts down on a signal.
  ['pnpm', ['--filter', '@continuum/worker', 'build']],
  ['pnpm', ['--filter', '@continuum/worker', 'test']],
  ['pnpm', ['--filter', '@continuum/api', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/api', 'test']],
  ['pnpm', ['--filter', '@continuum/api', 'build']],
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
