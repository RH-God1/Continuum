/**
 * Concrete root-test runner shared by `pnpm test` and human operators.
 * Resolving the inventory before spawning Node prevents an empty shell glob
 * from being reported as a successful test run.
 */
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { requireNodeTestFiles } from './lib/test-inventory.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let tests: readonly string[];
try {
  tests = requireNodeTestFiles(resolve(projectRoot, 'tests'));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...tests], {
  cwd: projectRoot,
  stdio: 'inherit',
  shell: false,
});
process.exit(result.status ?? 1);
