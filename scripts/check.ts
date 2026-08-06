import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checks: readonly (readonly [string, readonly string[]])[] = [
  ['node', ['scripts/verify-project-structure.ts']],
  ['node', ['scripts/verify-repository-boundary.ts']],
  ['node', ['scripts/verify-diel-extraction.ts']],
  ['node', ['--test', 'tests/*.test.ts']],
  ['pnpm', ['--filter', '@continuum/diel-memory-kernel', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/diel-memory-kernel', 'test']],
  ['pnpm', ['--filter', '@continuum/diel-memory-kernel', 'build']],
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
  ['pnpm', ['--filter', '@continuum/controller', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/controller', 'test']],
  ['pnpm', ['--filter', '@continuum/controller', 'build']],
  ['pnpm', ['--filter', '@continuum/reconciliation', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/reconciliation', 'test']],
  ['pnpm', ['--filter', '@continuum/reconciliation', 'build']],
  ['pnpm', ['--filter', '@continuum/api', 'typecheck']],
  ['pnpm', ['--filter', '@continuum/api', 'test']],
  ['pnpm', ['--filter', '@continuum/api', 'build']]
];

for (const [command, args] of checks) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: 'inherit',
    shell: false
  });
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    break;
  }
}
