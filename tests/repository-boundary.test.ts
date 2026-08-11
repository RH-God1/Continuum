import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SANCTIONED_FROZEN_WIRE_LITERAL,
  auditRepositoryBoundary,
  containsForbiddenSourceReference,
  containsSeveredName,
  isRuntimeBoundaryTextPath,
  isSeveranceBoundaryTextPath,
  pathContainsSeveredName,
  localDependencyEscapesRepository
} from '../scripts/lib/repository-boundary.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// The severed name is assembled from fragments so this test file passes its
// own scan; what it asserts is the real detector behaviour.
const severedName = ['d', 'i', 'e', 'l'].join('');
const forbiddenCheckout = ['personal', 'brain', 'platform', 'architecture'].join('-');

function withScratchRepository(
  run: (repositoryRoot: string) => void,
): void {
  const repositoryRoot = mkdtempSync(join(tmpdir(), 'continuum-boundary-'));
  try {
    const initialized = spawnSync('git', ['init', '--quiet'], {
      cwd: repositoryRoot,
      encoding: 'utf8',
    });
    assert.equal(initialized.status, 0, initialized.stderr);
    run(repositoryRoot);
  } finally {
    rmSync(repositoryRoot, { recursive: true, force: true });
  }
}

test('current Continuum repository passes the full boundary audit', () => {
  assert.deepEqual(auditRepositoryBoundary(projectRoot), []);
});

test('detects an external source checkout embedded in runtime text', () => {
  assert.equal(
    containsForbiddenSourceReference(
      ['/Users/example/Desktop', '第二大脑', forbiddenCheckout].join('/')
    ),
    true
  );
});

test('audits runtime text in future top-level directories and operator scripts', () => {
  withScratchRepository((repositoryRoot) => {
    mkdirSync(join(repositoryRoot, 'tools'), { recursive: true });
    writeFileSync(
      join(repositoryRoot, 'tools', 'bootstrap.ts'),
      `export const external = '${forbiddenCheckout}';\n`,
    );

    assert.deepEqual(
      auditRepositoryBoundary(repositoryRoot).filter(
        (entry) => entry.code === 'FORBIDDEN_SOURCE_REFERENCE',
      ),
      [
        {
          code: 'FORBIDDEN_SOURCE_REFERENCE',
          path: 'tools/bootstrap.ts',
          detail:
            'Live code, configuration, or operator tooling contains a direct reference to an external source repository',
        },
      ],
    );
  });
});

test('audits severed names inside future top-level directories', () => {
  withScratchRepository((repositoryRoot) => {
    mkdirSync(join(repositoryRoot, 'plugins'), { recursive: true });
    writeFileSync(
      join(repositoryRoot, 'plugins', 'manifest.json'),
      JSON.stringify({ legacy: severedName }),
    );

    assert.equal(
      auditRepositoryBoundary(repositoryRoot).some(
        (entry) =>
          entry.code === 'SEVERED_NAME_PRESENT' &&
          entry.path === 'plugins/manifest.json',
      ),
      true,
    );
  });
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

test('scans every current formal source extension, including native and template files', () => {
  for (const extension of [
    '.cjs', '.css', '.entitlements', '.h', '.html', '.js', '.json', '.jsx',
    '.m', '.mjs', '.mts', '.plist', '.py', '.scss', '.sh', '.sql', '.swift',
    '.template', '.ts', '.tsx', '.yaml', '.yml', '.zsh',
  ]) {
    assert.equal(
      isRuntimeBoundaryTextPath(`example${extension}`),
      true,
      `runtime boundary scanner omitted ${extension}`,
    );
  }
  assert.equal(isSeveranceBoundaryTextPath('README.md'), true);
  assert.equal(isSeveranceBoundaryTextPath('NOTICE.txt'), true);
  assert.equal(isRuntimeBoundaryTextPath('binary.png'), false);
});
