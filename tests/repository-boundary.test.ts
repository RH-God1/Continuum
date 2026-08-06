import assert from 'node:assert/strict';
import test from 'node:test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditRepositoryBoundary,
  containsForbiddenDielReference,
  localDependencyEscapesRepository
} from '../scripts/lib/repository-boundary.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('current Continuum repository has no direct Diel runtime dependency', () => {
  assert.deepEqual(auditRepositoryBoundary(projectRoot), []);
});

test('detects the private Diel checkout when embedded in runtime text', () => {
  assert.equal(
    containsForbiddenDielReference(
      '/Users/example/Desktop/第二大脑/personal-brain-platform-architecture'
    ),
    true
  );
});

test('allows workspace dependencies but rejects file dependencies escaping the repo', () => {
  assert.equal(localDependencyEscapesRepository(projectRoot, 'workspace:*'), false);
  assert.equal(localDependencyEscapesRepository(projectRoot, 'file:packages/contracts'), false);
  assert.equal(localDependencyEscapesRepository(projectRoot, 'link:../outside'), true);
});

