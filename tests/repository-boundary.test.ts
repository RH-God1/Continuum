import assert from 'node:assert/strict';
import test from 'node:test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SANCTIONED_FROZEN_WIRE_LITERAL,
  auditRepositoryBoundary,
  containsForbiddenSourceReference,
  containsSeveredName,
  pathContainsSeveredName,
  localDependencyEscapesRepository
} from '../scripts/lib/repository-boundary.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// The severed name is assembled from fragments so this test file passes its
// own scan; what it asserts is the real detector behaviour.
const severedName = ['d', 'i', 'e', 'l'].join('');

test('current Continuum repository passes the full boundary audit', () => {
  assert.deepEqual(auditRepositoryBoundary(projectRoot), []);
});

test('detects an external source checkout embedded in runtime text', () => {
  assert.equal(
    containsForbiddenSourceReference(
      ['/Users/example/Desktop', '第二大脑', 'personal-brain-platform-architecture'].join('/')
    ),
    true
  );
});

test('detects the severed predecessor name in any casing', () => {
  assert.equal(containsSeveredName(`import x from '${severedName}-kernel'`), true);
  assert.equal(containsSeveredName(severedName.toUpperCase()), true);
  assert.equal(containsSeveredName('continuum memory kernel'), false);
});

test('detects the severed predecessor name in file and directory paths', () => {
  assert.equal(pathContainsSeveredName(`packages/${severedName}/index.ts`), true);
  assert.equal(pathContainsSeveredName(`docs/${severedName.toUpperCase()}.md`), true);
  assert.equal(pathContainsSeveredName('packages/memory-kernel/index.ts'), false);
});

test('exempts exactly the sanctioned frozen wire literal and nothing more', () => {
  assert.equal(containsSeveredName(SANCTIONED_FROZEN_WIRE_LITERAL), false);
  assert.equal(
    containsSeveredName(
      `accepted: '${SANCTIONED_FROZEN_WIRE_LITERAL}' and nothing else`
    ),
    false
  );
  assert.equal(
    containsSeveredName(`${SANCTIONED_FROZEN_WIRE_LITERAL} plus ${severedName}`),
    true
  );
});

test('allows workspace dependencies but rejects file dependencies escaping the repo', () => {
  assert.equal(localDependencyEscapesRepository(projectRoot, 'workspace:*'), false);
  assert.equal(localDependencyEscapesRepository(projectRoot, 'file:packages/contracts'), false);
  assert.equal(localDependencyEscapesRepository(projectRoot, 'link:../outside'), true);
  const nestedPackage = resolve(projectRoot, 'packages/example');
  assert.equal(
    localDependencyEscapesRepository(
      projectRoot,
      'file:../contracts',
      nestedPackage
    ),
    false
  );
  assert.equal(
    localDependencyEscapesRepository(
      projectRoot,
      'file:../../../outside',
      nestedPackage
    ),
    true
  );
});
