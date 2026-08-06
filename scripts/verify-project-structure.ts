import { existsSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const requiredProjectPaths = [
  'AGENTS.md',
  'BACKUP_MANIFEST.md',
  'BACKUP_POLICY.md',
  'CLAUDE.md',
  'FILE_REGISTRY.md',
  'PROJECT_STRUCTURE.md',
  'README.md',
  'apps/api/README.md',
  'apps/web/README.md',
  'apps/worker/README.md',
  'docs/ARCHITECTURE.md',
  'docs/CAPABILITY_GAP_MAP.md',
  'docs/CLAIMS.md',
  'docs/DEMO.md',
  'docs/DIEL_ADAPTATION_LOG.md',
  'docs/DIEL_EXTRACTION_MANIFEST.md',
  'docs/DIEL_EXTRACTION_AUDIT.md',
  'docs/INVARIANTS.md',
  'docs/LIMITATIONS.md',
  'docs/MEMORY_MODEL.md',
  'docs/MINDS_PROTOCOL.md',
  'docs/TEST_REPORT.md',
  'docs/diel-baseline/BASELINE_RECEIPT.json',
  'docs/diel-baseline/ENVIRONMENT.txt',
  'docs/diel-baseline/SOURCE_ARCHIVE_SHA256.txt',
  'docs/diel-baseline/SOURCE_COMMIT.txt',
  'docs/diel-baseline/SOURCE_HASHES.json',
  'docs/diel-baseline/SOURCE_TREE.txt',
  'docs/diel-baseline/TEST_COMMANDS.txt',
  'docs/diel-baseline/TEST_RESULTS.txt',
  'docs/diel-baseline/module-source-3be8d24/README.md',
  'docs/diel-baseline/module-source-3be8d24/SOURCE_ARCHIVE_SHA256.txt',
  'docs/diel-baseline/module-source-3be8d24/SOURCE_COMMIT.txt',
  'docs/diel-baseline/module-source-3be8d24/SOURCE_HASHES.json',
  'docs/diel-baseline/module-source-3be8d24/SOURCE_TREE.txt',
  'docs/diel-extraction/extracted-files.v1.json',
  'docs/diel-extraction/README.md',
  'packages/continuum-memory-domain/README.md',
  'packages/continuum-memory-domain/package.json',
  'packages/continuum-memory-domain/src/conflicts.ts',
  'packages/continuum-memory-domain/src/evidence.ts',
  'packages/continuum-memory-domain/src/grounded.ts',
  'packages/continuum-memory-domain/src/index.ts',
  'packages/continuum-memory-domain/src/proposal-validation.ts',
  'packages/continuum-memory-domain/src/recall.ts',
  'packages/continuum-memory-domain/src/state-machine.ts',
  'packages/continuum-memory-domain/test/domain-invariants.test.ts',
  'packages/contracts/README.md',
  'packages/contracts/package.json',
  'packages/contracts/src/continuity.ts',
  'packages/contracts/src/grounding.ts',
  'packages/contracts/src/index.ts',
  'packages/contracts/src/memory.ts',
  'packages/contracts/src/primitives.ts',
  'packages/contracts/src/source.ts',
  'packages/contracts/test/schema-boundaries.test.ts',
  'packages/controller/README.md',
  'packages/controller/package.json',
  'packages/controller/src/capture-controller.ts',
  'packages/controller/src/grounded-recall.ts',
  'packages/controller/src/ids.ts',
  'packages/controller/src/index.ts',
  'packages/controller/src/live-gates.ts',
  'packages/controller/src/minds-capture.ts',
  'packages/controller/src/minds-grounded.ts',
  'packages/controller/src/sqlite-minds-audit.ts',
  'packages/controller/src/types.ts',
  'packages/controller/test/capture-to-memory.test.ts',
  'packages/controller/test/grounded-recall.test.ts',
  'packages/controller/tsconfig.build.json',
  'packages/controller/tsconfig.json',
  'packages/controller/vitest.config.ts',
  'packages/demo-data/README.md',
  'packages/diel-memory-kernel/README.md',
  'packages/diel-memory-kernel/package.json',
  'packages/diel-memory-kernel/src/digest.ts',
  'packages/diel-memory-kernel/src/event-journal.ts',
  'packages/diel-memory-kernel/src/index.ts',
  'packages/diel-memory-kernel/test/digest-contract.test.ts',
  'packages/diel-memory-kernel/test/event-journal.test.ts',
  'packages/diel-memory-kernel/test/sha256-export-seam.test.ts',
  'packages/diel-memory-kernel/vendor/brain-kernel-local/src/digest.ts',
  'packages/minds-adapter/README.md',
  'packages/minds-adapter/package.json',
  'packages/minds-adapter/src/adapter.ts',
  'packages/minds-adapter/src/audit.ts',
  'packages/minds-adapter/src/control.ts',
  'packages/minds-adapter/src/index.ts',
  'packages/minds-adapter/src/json.ts',
  'packages/minds-adapter/src/official-client.ts',
  'packages/minds-adapter/src/port.ts',
  'packages/minds-adapter/src/types.ts',
  'packages/minds-adapter/test/minds-adapter.test.ts',
  'packages/minds-adapter/tsconfig.build.json',
  'packages/minds-adapter/tsconfig.json',
  'packages/minds-adapter/vitest.config.ts',
  'packages/reconciliation/README.md',
  'packages/storage-sqlite/README.md',
  'packages/storage-sqlite/package.json',
  'packages/storage-sqlite/src/domain-event.ts',
  'packages/storage-sqlite/src/index.ts',
  'packages/storage-sqlite/src/schema.ts',
  'packages/storage-sqlite/src/store.ts',
  'packages/storage-sqlite/test/sqlite-store.test.ts',
  'packages/storage-sqlite/tsconfig.build.json',
  'packages/storage-sqlite/tsconfig.json',
  'packages/storage-sqlite/vitest.config.ts',
  'package.json',
  'pnpm-workspace.yaml',
  'scripts/README.md',
  'scripts/capture-diel-baseline.ts',
  'scripts/live-minds.ts',
  'scripts/verify-diel-extraction.ts',
  'tests/README.md',
  'tsconfig.base.json'
] as const;

const missing = requiredProjectPaths.filter(
  (path) => !existsSync(resolve(projectRoot, path))
);

if (realpathSync(projectRoot) !== projectRoot) {
  console.error(
    JSON.stringify({ outcome: 'failed', reason: 'PROJECT_ROOT_NOT_CANONICAL' })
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
        required_paths_checked: requiredProjectPaths.length
      },
      null,
      2
    )
  );
}
