import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { auditRepositoryBoundary } from './lib/repository-boundary.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const violations = auditRepositoryBoundary(projectRoot);

if (violations.length > 0) {
  console.error(JSON.stringify({ outcome: 'failed', violations }, null, 2));
  process.exitCode = 1;
} else {
  console.log(
    JSON.stringify(
      {
        outcome: 'passed',
        repository_root: projectRoot,
        checked_invariants: [
          'own_git_root',
          'no_git_submodule',
          'no_symlink',
          'no_external_file_or_link_dependency',
          'no_runtime_external_source_reference',
          'no_severed_predecessor_name'
        ]
      },
      null,
      2
    )
  );
}

