import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { auditRepositoryBoundaryReport } from './lib/repository-boundary.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const report = auditRepositoryBoundaryReport(projectRoot);
const { violations } = report;

if (violations.length > 0) {
  console.error(
    JSON.stringify(
      {
        outcome: 'failed',
        violations,
        observations: report.observations,
        scanned_file_count: report.scannedFileCount,
        binary_paths_scanned: report.binaryPaths,
        excluded_trees: report.excludedTrees,
      },
      null,
      2,
    ),
  );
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
          'no_severed_predecessor_name',
          'dist_and_live_data_scanned',
          'extensionless_and_binary_content_scanned',
          'unreadable_formal_path_fails_closed',
          'scratch_and_archive_findings_reported'
        ],
        observations: report.observations,
        scanned_file_count: report.scannedFileCount,
        binary_paths_scanned: report.binaryPaths,
        excluded_trees: report.excludedTrees,
      },
      null,
      2
    )
  );
}
