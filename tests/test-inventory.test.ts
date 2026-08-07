import assert from 'node:assert/strict';
import test from 'node:test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  discoverNodeTestFiles,
  requireNodeTestFiles,
} from '../scripts/lib/test-inventory.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('root test discovery resolves concrete files instead of a permissive glob', () => {
  const files = requireNodeTestFiles(resolve(projectRoot, 'tests'));
  assert.ok(files.length >= 2);
  assert.ok(files.every((file) => file.endsWith('.test.ts')));
});

test('an absent or empty root test directory fails closed', () => {
  const absent = resolve(projectRoot, '.agent-tmp', 'definitely-absent-tests');
  assert.deepEqual(discoverNodeTestFiles(absent), []);
  assert.throws(() => requireNodeTestFiles(absent), /inventory is empty/u);
});
