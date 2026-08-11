import { existsSync, readFileSync, realpathSync } from 'node:fs';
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
  'apps/api/src/server.ts',
  'apps/web/index.html',
  'apps/secret-broker/native/SecretBroker.swift',
  'apps/secret-broker/src/channel.ts',
  'apps/secret-broker/src/cli.ts',
  'apps/secret-broker/src/mcp-server.ts',
  'apps/colophon-verifier/src/cli.ts',
  'scripts/build-desktop-app.ts',
  'scripts/build-secret-broker.ts',
  'scripts/check.ts',
  'scripts/install-secret-broker.ts',
  'scripts/lib/nested-pnpm.ts',
  'scripts/lib/repository-boundary.ts',
  'scripts/lib/test-inventory.ts',
  'scripts/run-root-tests.ts',
  'scripts/verify-project-structure.ts',
  'scripts/verify-repository-boundary.ts',
  'scripts/verify-secret-broker.ts',
  'tests/repository-boundary.test.ts',
  'tests/test-inventory.test.ts',
  'tests/colophon-seal-spec.test.ts',
  'tests/colophon-seal-implementation-review.test.ts',
  'docs/adr/ADR-008-continuum-colophon.md',
  'docs/adr/ADR-009-colophon-seal-trust-core.md',
  'docs/adr/ADR-010-colophon-seal-implementation-before-review.md',
  'docs/adr/ADR-011-colophon-seal-orthogonal-assurance-program.md',
  'docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md',
  'docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md',
  'docs/COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md',
  'docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md',
  'docs/COLOPHON_TRACEABILITY.md',
  'docs/colophon-seal/README.md',
  'docs/colophon-seal/PROFILE_HISTORY.md',
  'docs/colophon-seal/CLARIFICATION_LOG.md',
  'docs/colophon-seal/ERRATA.md',
  'packages/contracts/src/colophon.ts',
  'packages/colophon/package.json',
  'packages/colophon/src/lineage.ts',
  'packages/colophon-seal/src/bundle.ts',
  'packages/colophon-seal/src/assurance.ts',
  'packages/colophon-seal/src/conformance.ts',
  'packages/colophon-seal/src/non-equivocation.ts',
  'packages/colophon-seal/src/oracles.ts',
  'packages/colophon-seal/src/verifier.ts',
  'packages/colophon-seal/conformance/vector-manifest.json',
  'packages/colophon-seal/conformance/reject-coverage-matrix.json',
  'packages/controller/src/capabilities.ts',
  'packages/controller/src/colophon-controller.ts',
  'packages/controller/src/proposal-gate.ts',
  'packages/storage-sqlite/src/schema.ts',
  'packages/storage-sqlite/src/store.ts',
]);

export const gitFormalInventory = (root: string): readonly string[] => {
  const result = spawnSync(
    'git',
    ['ls-files', '--cached', '-z'],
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

const gitUntrackedInventory = (root: string): readonly string[] => {
  const result = spawnSync(
    'git',
    ['ls-files', '--others', '--exclude-standard', '-z'],
    { cwd: root, encoding: 'utf8', shell: false },
  );
  if (result.status !== 0) {
    throw new Error('cannot resolve the untracked file inventory from Git');
  }
  return Object.freeze(
    result.stdout
      .split('\0')
      .filter((path) => path.length > 0)
      .sort(),
  );
};

const currentBackupPointer = (registry: string): string | null =>
  /^> current_pre_mutation_backup: (.+)$/mu.exec(registry)?.[1]?.trim() ??
  null;

const latestVerifiedRetainedBackup = (manifest: string): string | null => {
  let latest: { readonly id: string; readonly createdAt: number } | null = null;
  for (const line of manifest.split('\n')) {
    if (!line.startsWith('| `')) continue;
    const columns = line.split('|').map((column) => column.trim());
    const id = /^`([^`]+)`$/u.exec(columns[1] ?? '')?.[1];
    const createdAtText = /^`([^`]+)`$/u.exec(columns[5] ?? '')?.[1];
    const verification = columns[11] ?? '';
    const retention = columns[14] ?? '';
    if (
      id === undefined ||
      createdAtText === undefined ||
      !verification.startsWith('`VERIFIED`') ||
      retention !== '`RETAIN`'
    ) {
      continue;
    }
    const createdAt = Date.parse(createdAtText);
    if (!Number.isFinite(createdAt)) continue;
    if (latest === null || createdAt > latest.createdAt) {
      latest = { id, createdAt };
    }
  }
  return latest?.id ?? null;
};

let inventory: readonly string[] = [];
let untrackedInventory: readonly string[] = [];
let inventoryError: string | null = null;
try {
  inventory = gitFormalInventory(projectRoot);
  untrackedInventory = gitUntrackedInventory(projectRoot);
} catch (error) {
  inventoryError = error instanceof Error ? error.message : String(error);
}
const expected = Object.freeze(
  [...new Set([...inventory, ...criticalProjectPaths])].sort(),
);
const missing = expected.filter((path) => !existsSync(resolve(projectRoot, path)));
const registryBackup = currentBackupPointer(
  readFileSync(resolve(projectRoot, 'FILE_REGISTRY.md'), 'utf8'),
);
const manifestBackup = latestVerifiedRetainedBackup(
  readFileSync(resolve(projectRoot, 'BACKUP_MANIFEST.md'), 'utf8'),
);
const machineRegistryPath = resolve(
  projectRoot,
  'docs/project-map/file-registry.json',
);
let machineRegistryError: string | null = null;
let machineRegistryPaths: readonly string[] = [];
let machineRegistryBackup: string | null = null;
try {
  const parsed = JSON.parse(readFileSync(machineRegistryPath, 'utf8')) as Record<
    string,
    unknown
  >;
  const entries = parsed['entries'];
  if (
    parsed['protocol'] !== 'continuum.file-registry.v1' ||
    !Array.isArray(entries) ||
    entries.some(
      (entry) =>
        typeof entry !== 'object' ||
        entry === null ||
        typeof (entry as Record<string, unknown>)['path'] !== 'string',
    )
  ) {
    throw new Error('machine file registry protocol or entries are invalid');
  }
  machineRegistryPaths = entries.map(
    (entry) => (entry as Record<string, string>)['path'] as string,
  );
  if (new Set(machineRegistryPaths).size !== machineRegistryPaths.length) {
    throw new Error('machine file registry contains duplicate paths');
  }
  machineRegistryBackup =
    typeof parsed['currentPreMutationBackup'] === 'string'
      ? parsed['currentPreMutationBackup']
      : null;
} catch (error) {
  machineRegistryError = error instanceof Error ? error.message : String(error);
}
const formalInventory = Object.freeze(
  [...new Set([...inventory, ...untrackedInventory, ...criticalProjectPaths])].sort(),
);
const unregistered = formalInventory.filter(
  (path) => !machineRegistryPaths.includes(path),
);
const staleRegistryEntries = machineRegistryPaths.filter(
  (path) => !formalInventory.includes(path),
);
const projectStructure = readFileSync(
  resolve(projectRoot, 'PROJECT_STRUCTURE.md'),
  'utf8',
);
const formalDirectories = new Set<string>();
for (const path of formalInventory) {
  const parts = path.split('/');
  if (parts.length > 1) formalDirectories.add(parts[0] as string);
  if (parts.length > 2) formalDirectories.add(parts.slice(0, 2).join('/'));
}
const unmappedDirectories = [...formalDirectories]
  .filter(
    (path) =>
      !projectStructure.includes(`\`${path}\``) &&
      !projectStructure.includes(`\`${path}/\``),
  )
  .sort();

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
} else if (machineRegistryError !== null) {
  console.error(
    JSON.stringify(
      { outcome: 'failed', reason: 'FILE_REGISTRY_INVALID', machineRegistryError },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} else if (unregistered.length > 0 || staleRegistryEntries.length > 0) {
  console.error(
    JSON.stringify(
      {
        outcome: 'failed',
        reason: 'FILE_REGISTRY_COVERAGE_MISMATCH',
        unregistered,
        staleRegistryEntries,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} else if (unmappedDirectories.length > 0) {
  console.error(
    JSON.stringify(
      {
        outcome: 'failed',
        reason: 'PROJECT_STRUCTURE_DIRECTORY_MAP_INCOMPLETE',
        unmappedDirectories,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} else if (registryBackup === null || manifestBackup === null) {
  console.error(
    JSON.stringify(
      {
        outcome: 'failed',
        reason: 'BACKUP_POINTER_UNRESOLVABLE',
        registry_backup: registryBackup,
        manifest_backup: manifestBackup,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} else if (registryBackup !== manifestBackup) {
  console.error(
    JSON.stringify(
      {
        outcome: 'failed',
        reason: 'BACKUP_POINTER_STALE',
        registry_backup: registryBackup,
        latest_verified_retained_backup: manifestBackup,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} else if (machineRegistryBackup !== registryBackup) {
  console.error(
    JSON.stringify(
      {
        outcome: 'failed',
        reason: 'MACHINE_FILE_REGISTRY_BACKUP_POINTER_STALE',
        registry_backup: registryBackup,
        machine_registry_backup: machineRegistryBackup,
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
        project_root: projectRoot,
        formal_paths_checked: formalInventory.length,
        inventory_source:
          'git index plus non-ignored worktree plus critical boot paths',
        tracked_paths_seen: inventory.length,
        untracked_paths_seen: untrackedInventory.length,
        critical_boot_paths_checked: criticalProjectPaths.length,
        machine_registry_paths_checked: machineRegistryPaths.length,
        first_and_second_level_directories_mapped: formalDirectories.size,
        current_pre_mutation_backup: registryBackup,
        repository_relative_root: relative(projectRoot, projectRoot) || '.',
      },
      null,
      2,
    ),
  );
}
