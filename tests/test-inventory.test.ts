import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  discoverNodeTestFiles,
  requireNodeTestFiles,
} from '../scripts/lib/test-inventory.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('root test discovery resolves concrete files instead of a permissive glob', () => {
  const files = requireNodeTestFiles(resolve(projectRoot, 'tests'));
  const formalInventory = spawnSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      'tests',
    ],
    { cwd: projectRoot, encoding: 'utf8', shell: false },
  );
  assert.equal(formalInventory.status, 0);
  const formalTests = formalInventory.stdout
    .split('\n')
    .filter((path) => /\.(?:test|spec)\.[cm]?ts$/u.test(path))
    .sort();
  assert.deepEqual(
    files.map((file) => relative(projectRoot, file)).sort(),
    formalTests,
  );
});

test('an absent or empty root test directory fails closed', () => {
  const absent = resolve(projectRoot, '.agent-tmp', 'definitely-absent-tests');
  assert.throws(() => discoverNodeTestFiles(absent), /could not be read/u);
  assert.throws(() => requireNodeTestFiles(absent), /could not be read/u);
});

test('nested test files are discovered and test-shaped symlinks fail closed', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'continuum-test-inventory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'nested'), { recursive: true });
  writeFileSync(join(root, 'top.test.ts'), '');
  writeFileSync(join(root, 'nested', 'deep.spec.mts'), '');
  assert.deepEqual(
    discoverNodeTestFiles(root).map((path) => relative(root, path)),
    ['nested/deep.spec.mts', 'top.test.ts'],
  );
  symlinkSync(join(root, 'top.test.ts'), join(root, 'nested', 'linked.test.ts'));
  assert.throws(
    () => discoverNodeTestFiles(root),
    /must not be a symbolic link/u,
  );
});
