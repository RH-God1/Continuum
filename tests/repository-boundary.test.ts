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
  auditRepositoryBoundaryReport,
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
      auditRepositoryBoundary(repositoryRoot)
        .filter((entry) => entry.code === 'FORBIDDEN_SOURCE_REFERENCE')
        .map(({ code, path }) => ({ code, path })),
      [{ code: 'FORBIDDEN_SOURCE_REFERENCE', path: 'tools/bootstrap.ts' }],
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

test('content scanning does not depend on a hand-maintained extension allowlist', () => {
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
  assert.equal(isRuntimeBoundaryTextPath('binary.png'), true);
  assert.equal(isRuntimeBoundaryTextPath('Continuum'), true);
});

test('scans shipped dist launchers, live data configuration, and binary strings', () => {
  withScratchRepository((repositoryRoot) => {
    mkdirSync(join(repositoryRoot, 'apps', 'desktop', 'dist'), {
      recursive: true,
    });
    mkdirSync(join(repositoryRoot, 'data', 'live'), { recursive: true });
    writeFileSync(
      join(repositoryRoot, 'apps', 'desktop', 'dist', 'Continuum'),
      `#!/bin/sh\nlegacy=${severedName}\n`,
    );
    writeFileSync(
      join(repositoryRoot, 'data', 'live', 'live-identity.json'),
      JSON.stringify({ databasePath: `/tmp/${forbiddenCheckout}/live.sqlite` }),
    );
    writeFileSync(
      join(repositoryRoot, 'apps', 'desktop', 'dist', 'native.bin'),
      Buffer.concat([
        Buffer.from([0, 1, 2, 3]),
        Buffer.from(`embedded-${severedName}-marker`, 'utf8'),
      ]),
    );

    const report = auditRepositoryBoundaryReport(repositoryRoot);
    assert.equal(
      report.violations.some(
        (entry) =>
          entry.code === 'SEVERED_NAME_PRESENT' &&
          entry.path === 'apps/desktop/dist/Continuum',
      ),
      true,
    );
    assert.equal(
      report.violations.some(
        (entry) =>
          entry.code === 'FORBIDDEN_SOURCE_REFERENCE' &&
          entry.path === 'data/live/live-identity.json',
      ),
      true,
    );
    assert.equal(report.binaryPaths.includes('apps/desktop/dist/native.bin'), true);
    assert.equal(
      report.violations.some(
        (entry) => entry.path === 'apps/desktop/dist/native.bin',
      ),
      true,
    );
  });
});

test('reports scratch and archive markers without silently treating them as formal product violations', () => {
  withScratchRepository((repositoryRoot) => {
    mkdirSync(join(repositoryRoot, '.agent-tmp', 'case'), { recursive: true });
    mkdirSync(join(repositoryRoot, 'archive', 'sealed'), { recursive: true });
    writeFileSync(
      join(repositoryRoot, '.agent-tmp', 'case', 'notes'),
      `scratch ${severedName}`,
    );
    writeFileSync(
      join(repositoryRoot, 'archive', 'sealed', 'notes'),
      `archived ${severedName}`,
    );

    const report = auditRepositoryBoundaryReport(repositoryRoot);
    assert.deepEqual(report.violations, []);
    assert.equal(
      report.observations.some(
        (entry) =>
          entry.code === 'SCRATCH_BOUNDARY_MARKER' &&
          entry.path === '.agent-tmp/case/notes',
      ),
      true,
    );
    assert.equal(
      report.observations.some(
        (entry) =>
          entry.code === 'ARCHIVED_BOUNDARY_MARKER' &&
          entry.path === 'archive/sealed/notes',
      ),
      true,
    );
  });
});

test('makes excluded dependency trees visible in the audit report', () => {
  withScratchRepository((repositoryRoot) => {
    mkdirSync(join(repositoryRoot, 'node_modules', 'fixture'), {
      recursive: true,
    });
    writeFileSync(
      join(repositoryRoot, 'node_modules', 'fixture', 'index.js'),
      severedName,
    );
    const report = auditRepositoryBoundaryReport(repositoryRoot);
    assert.deepEqual(report.violations, []);
    assert.equal(report.excludedTrees.includes('node_modules'), true);
    assert.equal(
      report.observations.some(
        (entry) => entry.code === 'EXCLUDED_TREE' && entry.path === 'node_modules',
      ),
      true,
    );
  });
});

test('exempts live authority database payload bytes but nothing else around them', () => {
  withScratchRepository((repositoryRoot) => {
    mkdirSync(join(repositoryRoot, 'data', 'live'), { recursive: true });
    // A Mind's free-text reply stored verbatim in the append-only authority
    // pair may lawfully mention the predecessor (first real delivery,
    // LIMITATIONS 158). The payload bytes are exempt while a sibling
    // configuration file and a severed file NAME under the same directory
    // stay fully enforced.
    writeFileSync(
      join(repositoryRoot, 'data', 'live', 'continuum.sqlite'),
      `SQLite format 3  reply mentions ${severedName} verbatim`,
    );
    writeFileSync(
      join(repositoryRoot, 'data', 'live', 'continuum.sqlite-wal'),
      `wal frame carrying ${severedName}`,
    );
    writeFileSync(
      join(repositoryRoot, 'data', 'live', 'live-identity.json'),
      JSON.stringify({ note: severedName }),
    );
    writeFileSync(
      join(repositoryRoot, 'data', 'live', `${severedName}-export.sqlite`),
      'name violation lives in the path, not the bytes',
    );

    const severedFindings = auditRepositoryBoundary(repositoryRoot)
      .filter((entry) => entry.code === 'SEVERED_NAME_PRESENT')
      .map(({ path }) => path)
      .sort();
    assert.deepEqual(severedFindings, [
      `data/live/${severedName}-export.sqlite`,
      'data/live/live-identity.json',
    ]);
  });
});
