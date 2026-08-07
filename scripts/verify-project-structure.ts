import { existsSync, realpathSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Small, stable boot set. The complete expected file inventory comes from
 * Git's index, which means every newly landed file is protected without a
 * second hand-maintained path list drifting behind the repository.
 */
export const criticalProjectPaths = Object.freeze([
  'AGENTS.md',
  'BACKUP_MANIFEST.md',
  'BACKUP_POLICY.md',
  'FILE_REGISTRY.md',
  'PROJECT_STRUCTURE.md',
  'README.md',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'apps/desktop/launcher-template.zsh',
  'scripts/build-desktop-app.ts',
  'scripts/check.ts',
  'scripts/lib/nested-pnpm.ts',
  'scripts/lib/repository-boundary.ts',
  'scripts/lib/test-inventory.ts',
  'scripts/run-root-tests.ts',
  'scripts/verify-project-structure.ts',
  'scripts/verify-repository-boundary.ts',
  'tests/repository-boundary.test.ts',
  'tests/test-inventory.test.ts',
  'packages/controller/src/capabilities.ts',
  'packages/controller/src/proposal-gate.ts',
  'packages/storage-sqlite/src/schema.ts',
  'packages/storage-sqlite/src/store.ts',
]);

export const gitFormalInventory = (root: string): readonly string[] => {
  const result = spawnSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: root, encoding: 'utf8', shell: false },
  );
  if (result.status !== 0) {
    throw new Error('cannot resolve the formal file inventory from Git');
  }
  return Object.freeze(
    result.stdout
      .split('\0')
      .filter((path) => path.length > 0)
      .sort(),
  );
};

let inventory: readonly string[] = [];
let inventoryError: string | null = null;
try {
  inventory = gitFormalInventory(projectRoot);
} catch (error) {
  inventoryError = error instanceof Error ? error.message : String(error);
}
const expected = Object.freeze(
  [...new Set([...inventory, ...criticalProjectPaths])].sort(),
);
const missing = expected.filter((path) => !existsSync(resolve(projectRoot, path)));

if (realpathSync(projectRoot) !== projectRoot) {
  console.error(
    JSON.stringify({ outcome: 'failed', reason: 'PROJECT_ROOT_NOT_CANONICAL' }),
  );
  process.exitCode = 1;
} else if (inventoryError !== null) {
  console.error(
    JSON.stringify({ outcome: 'failed', reason: inventoryError }, null, 2),
  );
  process.exitCode = 1;
} else if (inventory.length === 0) {
  console.error(
    JSON.stringify({ outcome: 'failed', reason: 'FORMAL_INVENTORY_EMPTY' }),
  );
  process.exitCode = 1;
} else if (missing.length > 0) {
  console.error(JSON.stringify({ outcome: 'failed', missing }, null, 2));
  process.exitCode = 1;
} else {
  console.log(
    JSON.stringify(
      {
        outcome: 'passed',
        project_root: projectRoot,
        formal_paths_checked: expected.length,
        inventory_source: 'git index plus untracked non-ignored files',
        critical_boot_paths_checked: criticalProjectPaths.length,
        repository_relative_root: relative(projectRoot, projectRoot) || '.',
      },
      null,
      2,
    ),
  );
}
