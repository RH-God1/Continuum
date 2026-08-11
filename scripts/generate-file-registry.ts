/**
 * Generate/check the exact machine-readable companion to FILE_REGISTRY.md.
 * The Markdown table remains the human overview; this projection closes every
 * tracked and non-ignored formal path without requiring a second hand list.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = resolve(
  projectRoot,
  'docs/project-map/file-registry.json',
);
const allowedArguments = new Set(['--check']);
if (
  process.argv.length > 3 ||
  process.argv.slice(2).some((argument) => !allowedArguments.has(argument))
) {
  throw new Error('generate-file-registry accepts only --check');
}
const checkOnly = process.argv.includes('--check');

const gitPaths = (args: readonly string[]): readonly string[] => {
  const result = spawnSync('git', [...args, '-z'], {
    cwd: projectRoot,
    encoding: 'utf8',
    shell: false,
  });
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(`formal inventory command failed: git ${args.join(' ')}`);
  }
  return result.stdout.split('\0').filter((path) => path.length > 0);
};

const tracked = gitPaths(['ls-files', '--cached']);
const untracked = gitPaths(['ls-files', '--others', '--exclude-standard']);
const requiredProjectionPaths = [
  'docs/project-map/README.md',
  'docs/project-map/file-registry.json',
  'scripts/generate-file-registry.ts',
] as const;
const paths = [
  ...new Set([...tracked, ...untracked, ...requiredProjectionPaths]),
].sort();

const currentBackup =
  /^> current_pre_mutation_backup: (.+)$/mu.exec(
    readFileSync(resolve(projectRoot, 'FILE_REGISTRY.md'), 'utf8'),
  )?.[1]?.trim() ?? null;
if (currentBackup === null) {
  throw new Error('FILE_REGISTRY current backup pointer is missing');
}

const generatedPaths = new Set([
  'docs/CAPABILITIES.md',
  'docs/STATUS.md',
  'docs/project-map/file-registry.json',
  'pnpm-lock.yaml',
]);

const typeFor = (path: string): string => {
  if (path.endsWith('/README.md') || path === 'README.md') return 'index';
  if (path.includes('/test/') || path.startsWith('tests/')) return 'test';
  if (path.includes('/src/')) return 'source';
  if (path.endsWith('package.json') || path.includes('tsconfig')) return 'config';
  if (path.endsWith('vitest.config.ts')) return 'test-config';
  if (path.startsWith('docs/adr/')) return 'architecture-decision';
  if (path.startsWith('docs/')) return 'documentation';
  if (path.startsWith('scripts/')) return 'operator-tool';
  return extname(path).slice(1) || 'formal-file';
};

const purposeFor = (path: string): string => {
  const owner = dirname(path) === '.' ? 'repository root' : dirname(path);
  if (path.endsWith('package.json')) return `Lifecycle and dependency manifest for ${owner}`;
  if (path.includes('tsconfig')) return `TypeScript contract for ${owner}`;
  if (path.endsWith('vitest.config.ts')) return `Vitest discovery contract for ${owner}`;
  if (path.includes('/test/') || path.startsWith('tests/')) {
    return `Executable verification for ${owner}`;
  }
  if (path.includes('/src/')) return `Runtime implementation owned by ${owner}`;
  if (basename(path) === 'README.md') return `Human-readable boundary and entry map for ${owner}`;
  if (path.startsWith('docs/')) return `Project evidence or design record: ${basename(path)}`;
  if (path.startsWith('scripts/')) return `Operator or root-gate tooling: ${basename(path)}`;
  return `Formal project file owned by ${owner}`;
};

const sourceFor = (path: string): string =>
  tracked.includes(path)
    ? 'git-index'
    : untracked.includes(path)
      ? 'non-ignored-worktree'
      : 'required-projection';

const projection = {
  protocol: 'continuum.file-registry.v1',
  source: 'Git tracked plus non-ignored untracked formal inventory',
  humanOverview: 'FILE_REGISTRY.md',
  currentPreMutationBackup: currentBackup,
  entries: paths.map((path) => ({
    path,
    type: typeFor(path),
    purpose: purposeFor(path),
    owner: dirname(path) === '.' ? 'repository-root' : dirname(path),
    inventorySource: sourceFor(path),
    generated: generatedPaths.has(path),
    editable: generatedPaths.has(path) ? 'regenerate-only' : 'yes-with-tests',
    status: 'active',
    backupReference: currentBackup,
  })),
};
const rendered = `${JSON.stringify(projection, null, 2)}\n`;

if (checkOnly) {
  const existing = existsSync(outputPath) ? readFileSync(outputPath, 'utf8') : '';
  if (existing !== rendered) {
    console.error(
      JSON.stringify({
        outcome: 'file_registry_projection_stale',
        expectedEntries: projection.entries.length,
      }),
    );
    process.exit(1);
  }
  console.log(
    JSON.stringify({
      outcome: 'file_registry_projection_current',
      entries: projection.entries.length,
    }),
  );
} else {
  writeFileSync(outputPath, rendered);
  console.log(
    JSON.stringify({
      outcome: 'file_registry_projection_generated',
      path: outputPath,
      entries: projection.entries.length,
    }),
  );
}
