import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Static call-graph gate for the at-most-once Minds dispatch contract.
 *
 * The durable Minds task Runner is the only production code allowed to call
 * a transport's non-idempotent `sendMessage`. Every other historical sender
 * (synchronous adapter execution, audited operator message, API trust-lens
 * provider) must stay closed. This scan is source-level on purpose: a unit
 * test can only prove the paths it drives, while a new `.sendMessage(` call
 * site anywhere in production source reopens double-spend risk immediately.
 */

const repoRoot = resolve(fileURLToPath(import.meta.url), '../..');

const PRODUCTION_ROOTS = ['packages', 'apps', 'scripts'] as const;
const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'test',
  'tests',
  'native',
  'archive',
]);

const isProductionSource = (path: string): boolean =>
  path.endsWith('.ts') && !path.endsWith('.d.ts') && !path.endsWith('.test.ts');

const walk = (directory: string, collected: string[]): void => {
  for (const entry of readdirSync(directory)) {
    const absolute = join(directory, entry);
    const stat = statSync(absolute);
    if (stat.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry)) walk(absolute, collected);
      continue;
    }
    if (stat.isFile() && isProductionSource(absolute)) collected.push(absolute);
  }
};

const productionSources = (): readonly string[] => {
  const collected: string[] = [];
  for (const root of PRODUCTION_ROOTS) {
    walk(join(repoRoot, root), collected);
  }
  return collected;
};

/** Dot-prefixed call expression; transport method *definitions* do not match. */
const SEND_CALL_PATTERN = /\.\s*sendMessage\s*\(/gu;

const ONLY_ALLOWED_SENDER = 'packages/controller/src/minds-task-runner.ts';

test('single-sender scan actually visits the production tree', () => {
  const files = productionSources();
  // A scan that silently visited nothing would pass every assertion below.
  assert.ok(files.length > 100, `scanned only ${String(files.length)} files`);
  assert.ok(
    files.some((file) => relative(repoRoot, file) === ONLY_ALLOWED_SENDER),
    'the allowed sender file itself was not scanned',
  );
});

test('exactly one production sendMessage call site exists: the task Runner', () => {
  const senders: Record<string, number> = {};
  for (const file of productionSources()) {
    const source = readFileSync(file, 'utf8');
    const matches = source.match(SEND_CALL_PATTERN);
    if (matches !== null) {
      senders[relative(repoRoot, file)] = matches.length;
    }
  }
  assert.deepEqual(senders, { [ONLY_ALLOWED_SENDER]: 1 });
});

test('direct authenticated transport and legacy egress minting stay out of the API surface', () => {
  const apiSources = productionSources().filter((file) =>
    relative(repoRoot, file).startsWith(join('apps', 'api', 'src') + '/'),
  );
  assert.ok(apiSources.length > 3, 'API sources were not scanned');
  for (const file of apiSources) {
    const source = readFileSync(file, 'utf8');
    const relativePath = relative(repoRoot, file);
    assert.ok(
      !source.includes('HttpMindsClient'),
      `${relativePath} must not construct the direct authenticated Minds transport`,
    );
    assert.ok(
      !source.includes('createMindsEgressApproval'),
      `${relativePath} must not mint legacy synchronous egress approvals`,
    );
  }
});
