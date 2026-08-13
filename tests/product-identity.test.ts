import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import {
  classifyProductFilesystem,
  computeAuthoritativeRootBinding,
  computeSourceWorktreeState,
  createBuildIdentityRecord,
  evaluateClassificationOperation,
  parseBuildIdentityRecord,
  renderProductClassificationProjection,
  renderBuildIdentityRecord,
  verifyBundleIdentity,
} from '../scripts/lib/product-identity.ts';

const projectRoot = resolve(import.meta.dirname, '..');
const taskScratchRoot = join(
  projectRoot,
  '.agent-tmp/CONTINUUM-TRUE-LANDING-20260813',
);
mkdirSync(taskScratchRoot, { recursive: true });
const scratch = mkdtempSync(join(taskScratchRoot, 'product-identity-red-'));

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

const sha256 = (bytes: string | Buffer): string =>
  `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

const shellSingleQuote = (value: string): string =>
  `'${value.replaceAll("'", "'\\''")}'`;

const runGit = (root: string, args: readonly string[]): string => {
  const result = spawnSync('/usr/bin/git', args, {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

const writeFixtureFile = (
  root: string,
  relativePath: string,
  content: string,
  mode = 0o644,
): void => {
  const path = join(root, relativePath);
  mkdirSync(resolve(path, '..'), { recursive: true });
  writeFileSync(path, content, { mode });
  chmodSync(path, mode);
};

/**
 * A committed, disposable stand-in for the trusted Authoritative Root. It has
 * every fixed build-input path named by the approved v1 design, but no live
 * DB, installed Bundle, Keychain access, or external dependency.
 */
const makeFixtureRoot = (name: string): string => {
  const root = join(scratch, name);
  mkdirSync(root, { recursive: true });
  writeFixtureFile(
    root,
    'package.json',
    `${JSON.stringify(
      {
        name: 'continuum',
        scripts: {
          'desktop:build': 'node scripts/build-desktop-app.ts',
          'desktop:install': 'node scripts/build-desktop-app.ts --install',
        },
      },
      null,
      2,
    )}\n`,
  );
  writeFixtureFile(
    root,
    'apps/desktop/launcher-template.zsh',
    [
      '#!/bin/zsh',
      'REPO_ROOT=__CONTINUUM_PROJECT_ROOT__',
      'ROOT_BINDING=__CONTINUUM_AUTHORITATIVE_ROOT_BINDING__',
      '',
    ].join('\n'),
    0o755,
  );
  writeFixtureFile(
    root,
    'pnpm-workspace.yaml',
    'packages:\n  - apps/*\n  - packages/*\n',
  );
  writeFixtureFile(root, 'pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
  writeFixtureFile(root, 'scripts/build-desktop-app.ts', '// fixture builder\n');
  writeFixtureFile(
    root,
    'scripts/lib/desktop-artifact.ts',
    '// fixture desktop artifact library\n',
  );
  writeFixtureFile(
    root,
    'scripts/lib/product-identity.ts',
    '// fixture product identity library\n',
  );
  writeFixtureFile(root, 'apps/api/package.json', '{"name":"@continuum/api"}\n');
  writeFixtureFile(root, 'apps/api/tsconfig.json', '{}\n');
  writeFixtureFile(root, 'apps/api/tsconfig.build.json', '{}\n');
  writeFixtureFile(root, 'apps/api/src/main.ts', '// fixture API source\n');
  writeFixtureFile(root, 'apps/api/dist/src/main.js', '// fixture API build\n');
  writeFixtureFile(root, 'apps/web/index.html', '<main>Continuum</main>\n');
  mkdirSync(join(root, 'packages'), { recursive: true });
  writeFixtureFile(root, 'docs/fixture.md', '# Fixture\n');
  writeFixtureFile(root, 'data/README.md', '# Runtime data boundary\n');

  runGit(root, ['init', '--quiet']);
  runGit(root, ['config', 'user.email', 'continuum-fixture@example.invalid']);
  runGit(root, ['config', 'user.name', 'Continuum Fixture']);
  runGit(root, ['add', '.']);
  runGit(root, ['commit', '--quiet', '-m', 'fixture baseline']);
  return root;
};

const makePayloadBundle = (root: string): string => {
  const bundle = join(root, 'apps/desktop/dist/Continuum.app');
  writeFixtureFile(
    root,
    'apps/desktop/dist/Continuum.app/Contents/Info.plist',
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<plist version="1.0"><dict>',
      '<key>CFBundleIdentifier</key>',
      '<string>app.continuum.desktop-launcher</string>',
      '</dict></plist>',
      '',
    ].join('\n'),
  );
  writeFixtureFile(
    root,
    'apps/desktop/dist/Continuum.app/Contents/MacOS/Continuum',
    readFileSync(join(root, 'apps/desktop/launcher-template.zsh'), 'utf8')
      .replace('__CONTINUUM_PROJECT_ROOT__', shellSingleQuote(root))
      .replace(
        '__CONTINUUM_AUTHORITATIVE_ROOT_BINDING__',
        shellSingleQuote(
          sha256(`continuum.authoritative-root-binding.v1\0${root}`),
        ),
      ),
    0o755,
  );
  writeFixtureFile(
    root,
    'apps/desktop/dist/Continuum.app/Contents/PkgInfo',
    'APPL????',
  );
  return bundle;
};

const writeRecordForBundle = (root: string, bundle: string): void => {
  const record = createBuildIdentityRecord({
    authoritativeRoot: root,
    bundlePath: bundle,
    bundleRole: 'build_evidence',
  });
  writeFixtureFile(
    root,
    'apps/desktop/dist/Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
    renderBuildIdentityRecord(record),
  );
};

const errorHasCode = (code: string) => (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  (error as Error & { readonly code: unknown }).code === code;

test('root binding is derived from the trusted canonical root with the v1 domain separator', () => {
  const root = makeFixtureRoot('binding-root');
  const expectedDigest = sha256(
    `continuum.authoritative-root-binding.v1\0${root}`,
  );

  assert.deepEqual(computeAuthoritativeRootBinding(root), {
    canonicalPath: root,
    sha256: expectedDigest,
  });
});

test('source state distinguishes a clean commit, tracked edits, and formal untracked input', () => {
  const root = makeFixtureRoot('worktree-root');
  const emptyDigest = sha256('');

  const clean = computeSourceWorktreeState(root);
  assert.equal(clean.disposition, 'clean');
  assert.equal(clean.trackedDiffSha256, emptyDigest);
  assert.equal(clean.untrackedFileCount, 0);
  assert.match(clean.untrackedManifestSha256, /^sha256:[0-9a-f]{64}$/u);

  const trackedPath = join(root, 'docs/fixture.md');
  const originalTrackedBytes = readFileSync(trackedPath);
  writeFileSync(trackedPath, '# Fixture changed\n');
  const trackedDirty = computeSourceWorktreeState(root);
  assert.equal(trackedDirty.disposition, 'dirty');
  assert.notEqual(trackedDirty.trackedDiffSha256, emptyDigest);
  assert.equal(trackedDirty.untrackedFileCount, 0);

  writeFileSync(trackedPath, originalTrackedBytes);
  writeFixtureFile(root, 'docs/untracked.md', '# Untracked formal input\n');
  const untrackedDirty = computeSourceWorktreeState(root);
  assert.equal(untrackedDirty.disposition, 'dirty');
  assert.equal(untrackedDirty.trackedDiffSha256, emptyDigest);
  assert.equal(untrackedDirty.untrackedFileCount, 1);
  assert.notEqual(
    untrackedDirty.untrackedManifestSha256,
    clean.untrackedManifestSha256,
  );
});

test('record renderer emits the one canonical schema and parser rejects schema or byte drift', () => {
  const digest0 = `sha256:${'0'.repeat(64)}`;
  const digest1 = `sha256:${'1'.repeat(64)}`;
  const digest2 = `sha256:${'2'.repeat(64)}`;
  const record = {
    protocol: 'continuum.product-identity.unsigned-local.v1' as const,
    productId: 'continuum' as const,
    bundleIdentifier: 'app.continuum.desktop-launcher' as const,
    bundleRole: 'build_evidence' as const,
    authoritativeRootBinding: {
      canonicalPath: '/fixture/continuum',
      sha256: digest0,
    },
    sourceCommit: 'a'.repeat(40),
    sourceWorktreeState: {
      disposition: 'clean' as const,
      trackedDiffSha256: digest0,
      untrackedManifestSha256: digest0,
      untrackedFileCount: 0,
      combinedSha256: digest1,
    },
    buildInputManifest: {
      protocol: 'continuum.desktop-build-input-manifest.v1' as const,
      fileCount: 7,
      sha256: digest2,
    },
    outputComponents: [
      { path: 'Contents/Info.plist' as const, mode: 0o644, sha256: digest0 },
      {
        path: 'Contents/MacOS/Continuum' as const,
        mode: 0o755,
        sha256: digest1,
      },
      { path: 'Contents/PkgInfo' as const, mode: 0o644, sha256: digest2 },
    ],
  };
  const canonical = [
    '{',
    '  "protocol": "continuum.product-identity.unsigned-local.v1",',
    '  "productId": "continuum",',
    '  "bundleIdentifier": "app.continuum.desktop-launcher",',
    '  "bundleRole": "build_evidence",',
    '  "authoritativeRootBinding": {',
    '    "canonicalPath": "/fixture/continuum",',
    `    "sha256": "${digest0}"`,
    '  },',
    `  "sourceCommit": "${'a'.repeat(40)}",`,
    '  "sourceWorktreeState": {',
    '    "disposition": "clean",',
    `    "trackedDiffSha256": "${digest0}",`,
    `    "untrackedManifestSha256": "${digest0}",`,
    '    "untrackedFileCount": 0,',
    `    "combinedSha256": "${digest1}"`,
    '  },',
    '  "buildInputManifest": {',
    '    "protocol": "continuum.desktop-build-input-manifest.v1",',
    '    "fileCount": 7,',
    `    "sha256": "${digest2}"`,
    '  },',
    '  "outputComponents": [',
    '    {',
    '      "path": "Contents/Info.plist",',
    '      "mode": 420,',
    `      "sha256": "${digest0}"`,
    '    },',
    '    {',
    '      "path": "Contents/MacOS/Continuum",',
    '      "mode": 493,',
    `      "sha256": "${digest1}"`,
    '    },',
    '    {',
    '      "path": "Contents/PkgInfo",',
    '      "mode": 420,',
    `      "sha256": "${digest2}"`,
    '    }',
    '  ]',
    '}',
    '',
  ].join('\n');

  assert.equal(renderBuildIdentityRecord(record), canonical);
  assert.deepEqual(parseBuildIdentityRecord(canonical), record);
  assert.throws(
    () =>
      parseBuildIdentityRecord(
        canonical.replace(
          '  "productId": "continuum",\n',
          '  "productId": "continuum",\n  "generatedAt": "2026-08-13T00:00:00Z",\n',
        ),
      ),
    errorHasCode('BUILD_IDENTITY_SCHEMA_INVALID'),
  );
  assert.throws(
    () => parseBuildIdentityRecord(JSON.stringify(record)),
    errorHasCode('BUILD_IDENTITY_NON_CANONICAL'),
  );
});

test('bundle verification rejects payload byte tampering while treating the record as untrusted', () => {
  const root = makeFixtureRoot('byte-tamper-root');
  const bundle = makePayloadBundle(root);
  writeRecordForBundle(root, bundle);
  assert.doesNotThrow(() =>
    verifyBundleIdentity({
      authoritativeRoot: root,
      bundlePath: bundle,
      bundleRole: 'build_evidence',
    }),
  );

  writeFileSync(
    join(bundle, 'Contents/Info.plist'),
    `${readFileSync(join(bundle, 'Contents/Info.plist'), 'utf8')}<!-- tamper -->\n`,
  );
  assert.throws(
    () =>
      verifyBundleIdentity({
        authoritativeRoot: root,
        bundlePath: bundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('OUTPUT_COMPONENT_DIGEST_MISMATCH'),
  );
});

test('bundle verification rejects executable mode tampering', () => {
  const root = makeFixtureRoot('mode-tamper-root');
  const bundle = makePayloadBundle(root);
  writeRecordForBundle(root, bundle);
  chmodSync(join(bundle, 'Contents/MacOS/Continuum'), 0o644);

  assert.throws(
    () =>
      verifyBundleIdentity({
        authoritativeRoot: root,
        bundlePath: bundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('OUTPUT_COMPONENT_DIGEST_MISMATCH'),
  );
});

test('a record and payload copied from another root cannot authenticate the trusted root', () => {
  const sourceRoot = makeFixtureRoot('copy-source-root');
  const sourceBundle = makePayloadBundle(sourceRoot);
  writeRecordForBundle(sourceRoot, sourceBundle);
  const trustedRoot = makeFixtureRoot('copy-trusted-root');
  const copiedBundle = join(trustedRoot, 'apps/desktop/dist/Continuum.app');
  mkdirSync(resolve(copiedBundle, '..'), { recursive: true });
  cpSync(sourceBundle, copiedBundle, { recursive: true, preserveTimestamps: true });

  assert.throws(
    () =>
      verifyBundleIdentity({
        authoritativeRoot: trustedRoot,
        bundlePath: copiedBundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('ROOT_BINDING_MISMATCH'),
  );
});

test('bundle verification rejects requested-role and registered-location confusion', () => {
  const root = makeFixtureRoot('role-location-root');
  const bundle = makePayloadBundle(root);
  writeRecordForBundle(root, bundle);

  assert.throws(
    () =>
      verifyBundleIdentity({
        authoritativeRoot: root,
        bundlePath: bundle,
        bundleRole: 'installed_launcher',
      }),
    errorHasCode('BUNDLE_ROLE_OR_LOCATION_MISMATCH'),
  );

  const copiedBundle = join(root, 'copies/Continuum.app');
  mkdirSync(resolve(copiedBundle, '..'), { recursive: true });
  cpSync(bundle, copiedBundle, { recursive: true, preserveTimestamps: true });
  assert.throws(
    () =>
      verifyBundleIdentity({
        authoritativeRoot: root,
        bundlePath: copiedBundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('BUNDLE_ROLE_OR_LOCATION_MISMATCH'),
  );
});

test('workspace discovery ignores non-package README entries and closes over an app dependency', () => {
  const root = makeFixtureRoot('workspace-closure-root');
  writeFixtureFile(root, 'packages/README.md', '# Workspace packages\n');
  writeFixtureFile(
    root,
    'pnpm-workspace.yaml',
    'packages:\n  - apps/*\n  - packages/*\n',
  );
  writeFixtureFile(root, 'pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
  writeFixtureFile(
    root,
    'apps/api/package.json',
    `${JSON.stringify(
      {
        name: '@continuum/api',
        dependencies: { '@continuum/secret-broker': 'workspace:*' },
      },
      null,
      2,
    )}\n`,
  );
  writeFixtureFile(
    root,
    'apps/secret-broker/package.json',
    '{"name":"@continuum/secret-broker"}\n',
  );
  writeFixtureFile(
    root,
    'apps/secret-broker/src/channel.ts',
    'export const channel = "v1";\n',
  );
  writeFixtureFile(
    root,
    'apps/secret-broker/dist/src/channel.js',
    'export const channel = "v1";\n',
  );
  const bundle = makePayloadBundle(root);

  const before = createBuildIdentityRecord({
    authoritativeRoot: root,
    bundlePath: bundle,
    bundleRole: 'build_evidence',
  });
  writeFileSync(
    join(root, 'apps/secret-broker/src/channel.ts'),
    'export const channel = "v2";\n',
  );
  const after = createBuildIdentityRecord({
    authoritativeRoot: root,
    bundlePath: bundle,
    bundleRole: 'build_evidence',
  });

  assert.notEqual(
    before.buildInputManifest.sha256,
    after.buildInputManifest.sha256,
  );
});

test('production build-input contract fails closed when a required fixed input is absent', () => {
  const root = makeFixtureRoot('missing-required-input-root');
  const bundle = makePayloadBundle(root);
  rmSync(join(root, 'pnpm-lock.yaml'));

  assert.throws(
    () =>
      createBuildIdentityRecord({
        authoritativeRoot: root,
        bundlePath: bundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('BUILD_INPUT_MANIFEST_DRIFT'),
  );
});

test('Git-derived source state is invariant to hostile Git environment and formatting config', () => {
  const root = makeFixtureRoot('git-canonical-state-root');
  writeFileSync(join(root, 'docs/fixture.md'), '# canonical dirty state\n');
  const expected = computeSourceWorktreeState(root);
  const hostileGitDirectory = join(
    makeFixtureRoot('hostile-git-environment-root'),
    '.git',
  );
  runGit(root, ['config', 'color.ui', 'always']);
  runGit(root, ['config', 'diff.noprefix', 'true']);

  const original = {
    gitDiffOpts: process.env['GIT_DIFF_OPTS'],
    gitDir: process.env['GIT_DIR'],
    gitWorkTree: process.env['GIT_WORK_TREE'],
  };
  try {
    runGit(root, ['config', 'color.ui', 'always']);
    runGit(root, ['config', 'diff.noprefix', 'true']);
    process.env['GIT_DIFF_OPTS'] = '--unified=0';
    process.env['GIT_DIR'] = hostileGitDirectory;
    process.env['GIT_WORK_TREE'] = resolve(hostileGitDirectory, '..');
    assert.deepEqual(computeSourceWorktreeState(root), expected);
  } finally {
    for (const [key, value] of [
      ['GIT_DIFF_OPTS', original.gitDiffOpts],
      ['GIT_DIR', original.gitDir],
      ['GIT_WORK_TREE', original.gitWorkTree],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('launcher must be the exact trusted template render, not bytes containing two trusted substrings', () => {
  const root = makeFixtureRoot('launcher-exact-render-root');
  const bundle = makePayloadBundle(root);
  writeFileSync(
    join(bundle, 'Contents/MacOS/Continuum'),
    `${readFileSync(join(bundle, 'Contents/MacOS/Continuum'), 'utf8')}# injected behavior\n`,
  );

  assert.throws(
    () =>
      createBuildIdentityRecord({
        authoritativeRoot: root,
        bundlePath: bundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('ROOT_BINDING_MISMATCH'),
  );
});

test('trusted template rendering safely replaces an Authoritative Root containing an apostrophe', () => {
  const root = makeFixtureRoot("launcher-quote-'root");
  const bundle = makePayloadBundle(root);

  assert.doesNotThrow(() =>
    createBuildIdentityRecord({
      authoritativeRoot: root,
      bundlePath: bundle,
      bundleRole: 'build_evidence',
    }),
  );
});

test('Info.plist bundle identifier is parsed and must equal the frozen product identifier', () => {
  const root = makeFixtureRoot('plist-identifier-root');
  const bundle = makePayloadBundle(root);
  writeFileSync(
    join(bundle, 'Contents/Info.plist'),
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<plist version="1.0"><dict>',
      '<key>CFBundleIdentifier</key>',
      '<string>example.untrusted.bundle</string>',
      '<key>Decoy</key>',
      '<string>app.continuum.desktop-launcher</string>',
      '</dict></plist>',
      '',
    ].join('\n'),
  );

  assert.throws(
    () =>
      createBuildIdentityRecord({
        authoritativeRoot: root,
        bundlePath: bundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('OUTPUT_COMPONENT_SET_MISMATCH'),
  );
});

test('Bundle object census rejects an extra resource even when the three digested components are unchanged', () => {
  const root = makeFixtureRoot('bundle-extra-object-root');
  const bundle = makePayloadBundle(root);
  writeFixtureFile(
    root,
    'apps/desktop/dist/Continuum.app/Contents/Resources/injected.txt',
    'injected\n',
  );

  assert.throws(
    () =>
      createBuildIdentityRecord({
        authoritativeRoot: root,
        bundlePath: bundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('OUTPUT_COMPONENT_SET_MISMATCH'),
  );
});

test('unsigned-local-v1 reports a signing envelope distinctly from an ordinary extra object', () => {
  const root = makeFixtureRoot('bundle-signing-envelope-root');
  const bundle = makePayloadBundle(root);
  writeFixtureFile(
    root,
    'apps/desktop/dist/Continuum.app/Contents/_CodeSignature/CodeResources',
    'not accepted in unsigned-local-v1\n',
  );

  assert.throws(
    () =>
      createBuildIdentityRecord({
        authoritativeRoot: root,
        bundlePath: bundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('UNSUPPORTED_SIGNING_ENVELOPE'),
  );
});

test('Bundle census does not follow a symlinked component ancestor', () => {
  const root = makeFixtureRoot('bundle-ancestor-symlink-root');
  const bundle = makePayloadBundle(root);
  const externalMacOS = join(scratch, 'bundle-ancestor-target');
  mkdirSync(externalMacOS, { recursive: true });
  writeFileSync(
    join(externalMacOS, 'Continuum'),
    readFileSync(join(bundle, 'Contents/MacOS/Continuum')),
    { mode: 0o755 },
  );
  rmSync(join(bundle, 'Contents/MacOS'), { recursive: true });
  symlinkSync(externalMacOS, join(bundle, 'Contents/MacOS'));

  assert.throws(
    () =>
      createBuildIdentityRecord({
        authoritativeRoot: root,
        bundlePath: bundle,
        bundleRole: 'build_evidence',
      }),
    errorHasCode('OUTPUT_COMPONENT_SET_MISMATCH'),
  );
});

const classificationByPath = (
  projection: ReturnType<typeof classifyProductFilesystem>,
): ReadonlyMap<string, (typeof projection.findings)[number]> =>
  new Map(projection.findings.map((finding) => [finding.path, finding]));

test('classification gives every emitted object one category and applies subtree inheritance plus mandatory overrides', () => {
  const root = makeFixtureRoot('classification-total-root');
  writeFixtureFile(root, '.agent-tmp/plain/note.txt', 'scratch\n');
  writeFixtureFile(root, 'archive/2026-08-13/receipt.txt', 'evidence copy\n');
  writeFixtureFile(root, 'node_modules/cache/index.js', 'generated cache\n');
  writeFixtureFile(root, '.pnpm-store', 'cache root must be a directory\n');
  writeFixtureFile(root, 'mystery/input.txt', 'unknown formal input\n');
  writeFixtureFile(root, '.agent-tmp/nested-git/.git/config', '[core]\n');
  writeFixtureFile(root, '.agent-tmp/unregistered/Shadow.app/Contents/PkgInfo', 'APPL????');
  writeFixtureFile(root, '.agent-tmp/unregistered/Regular.APP', 'not a Bundle\n');
  writeFixtureFile(
    root,
    '.agent-tmp/fake-cache/node_modules',
    'not a dependency directory\n',
  );
  writeFixtureFile(root, '.agent-tmp/database/continuum.sqlite', 'not sqlite\n');
  writeFixtureFile(
    root,
    'data/live/continuum.sqlite/payload',
    'registered database path must be a file\n',
  );
  symlinkSync(
    join(root, 'docs/fixture.md'),
    join(root, '.agent-tmp/plain/linked-doc'),
  );

  const legalGitDir = join(root, '.git/worktrees/legal-fixture');
  mkdirSync(legalGitDir, { recursive: true });
  writeFixtureFile(
    root,
    '.agent-tmp/legal-worktree/.git',
    `gitdir: ${legalGitDir}\n`,
  );
  writeFixtureFile(root, '.agent-tmp/legal-worktree/src/file.ts', 'export {};\n');

  const escapedGitDir = join(scratch, 'foreign-git-worktree');
  mkdirSync(escapedGitDir, { recursive: true });
  writeFixtureFile(
    root,
    '.agent-tmp/escaped-worktree/.git',
    `gitdir: ${escapedGitDir}\n`,
  );
  writeFixtureFile(
    root,
    '.agent-tmp/malformed-worktree/.git',
    'gitdir: one\ngitdir: two\n',
  );

  const bundle = makePayloadBundle(root);
  writeRecordForBundle(root, bundle);

  const fifoPath = join(root, '.agent-tmp/classification.fifo');
  const fifo = spawnSync('/usr/bin/mkfifo', [fifoPath], { encoding: 'utf8' });
  assert.equal(fifo.status, 0, fifo.stderr);

  const projection = classifyProductFilesystem({ authoritativeRoot: root });
  const paths = projection.findings.map((finding) => finding.path);
  assert.equal(new Set(paths).size, paths.length, 'each emitted path is classified once');
  const byPath = classificationByPath(projection);

    assert.equal(byPath.get('apps')?.category, 'AUTHORITATIVE_SOURCE');
    assert.equal(byPath.get('apps/api/src/main.ts')?.category, 'AUTHORITATIVE_SOURCE');
    assert.equal(byPath.get('apps/api/dist')?.category, 'GENERATED_ARTIFACT');
    assert.equal(byPath.get('data/README.md')?.category, 'AUTHORITATIVE_SOURCE');
    assert.equal(byPath.get('.agent-tmp')?.category, 'SCRATCH');
    assert.equal(byPath.get('.agent-tmp/plain/note.txt')?.category, 'SCRATCH');
    assert.equal(byPath.get('archive')?.category, 'ARCHIVE');
    assert.equal(byPath.get('archive/2026-08-13/receipt.txt')?.category, 'ARCHIVE');
    assert.equal(byPath.get('node_modules')?.category, 'DEPENDENCY_CACHE');
    assert.equal(byPath.has('node_modules/cache/index.js'), false, 'cache subtree is represented by its root');
    assert.equal(byPath.get('.pnpm-store')?.category, 'QUARANTINE');
    assert.equal(byPath.get('.git')?.category, 'GIT_ADMIN');
    assert.equal(
      byPath.get('apps/desktop/dist/Continuum.app')?.category,
      'REGISTERED_BUNDLE',
    );
    assert.equal(byPath.get('mystery')?.category, 'QUARANTINE');
    assert.equal(byPath.get('.agent-tmp/nested-git/.git')?.category, 'QUARANTINE');
    assert.equal(
      byPath.get('.agent-tmp/unregistered/Shadow.app')?.category,
      'QUARANTINE',
    );
    assert.equal(
      byPath.get('.agent-tmp/unregistered/Regular.APP')?.category,
      'QUARANTINE',
    );
    assert.equal(
      byPath.get('.agent-tmp/fake-cache/node_modules')?.category,
      'QUARANTINE',
    );
    assert.equal(
      byPath.get('.agent-tmp/database/continuum.sqlite')?.category,
      'QUARANTINE',
    );
    assert.equal(byPath.get('data/live/continuum.sqlite')?.category, 'QUARANTINE');
    assert.equal(byPath.get('.agent-tmp/plain/linked-doc')?.category, 'QUARANTINE');
    assert.equal(byPath.get('.agent-tmp/classification.fifo')?.category, 'QUARANTINE');
    assert.equal(
      byPath.get('.agent-tmp/legal-worktree')?.category,
      'LINKED_WORKTREE',
    );
    assert.equal(
      byPath.get('.agent-tmp/legal-worktree/.git')?.category,
      'LEGAL_WORKTREE_POINTER',
    );
    assert.equal(
      byPath.get('.agent-tmp/legal-worktree/src/file.ts')?.category,
      'LINKED_WORKTREE',
    );
    assert.equal(
      byPath.get('.agent-tmp/escaped-worktree/.git')?.category,
      'QUARANTINE',
    );
    assert.equal(
      byPath.get('.agent-tmp/malformed-worktree/.git')?.category,
      'QUARANTINE',
    );

  for (const operation of ['audit', 'review', 'test', 'develop'] as const) {
    assert.equal(evaluateClassificationOperation(projection, operation).blocked, false);
  }
  for (const operation of [
    'build',
    'install',
    'release',
    'authority_decision',
  ] as const) {
    const evaluation = evaluateClassificationOperation(projection, operation);
    assert.equal(evaluation.blocked, true, `${operation} must fail closed`);
    assert.equal(
      evaluation.blockers.some((finding) => finding.path === 'mystery'),
      true,
    );
  }
});

test('quarantine observations inside scratch and archive do not block unrelated build or ordinary development', () => {
  const root = makeFixtureRoot('classification-scoped-blocking-root');
  writeFixtureFile(root, 'archive/old/continuum.sqlite', 'archived observation\n');
  writeFixtureFile(
    root,
    'archive/evidence/nested/continuum.sqlite',
    'database cannot hide under evidence\n',
  );
  writeFixtureFile(
    root,
    '.agent-tmp/copied/Unregistered.app/Contents/PkgInfo',
    'APPL????',
  );
  const bundle = makePayloadBundle(root);
  writeRecordForBundle(root, bundle);

  const projection = classifyProductFilesystem({
    authoritativeRoot: root,
    registeredEvidencePaths: [
      'archive/evidence',
      'archive/old/continuum.sqlite',
    ],
  });
  const quarantine = projection.findings.filter(
    (finding) => finding.category === 'QUARANTINE',
  );
  assert.deepEqual(
    quarantine.map((finding) => finding.path),
    [
      '.agent-tmp/copied/Unregistered.app',
      'archive/evidence/nested/continuum.sqlite',
      'archive/old/continuum.sqlite',
    ],
  );
  assert.deepEqual(
    quarantine.map((finding) => finding.blockingFor),
    [[], [], []],
  );
  assert.equal(evaluateClassificationOperation(projection, 'develop').blocked, false);
  assert.equal(evaluateClassificationOperation(projection, 'build').blocked, false);
});

test('classification registries cannot relabel formal paths as live or disposable authority', () => {
  const root = makeFixtureRoot('classification-registry-boundary-root');
  writeFixtureFile(root, 'docs/not-live.sqlite', 'not live\n');

  assert.throws(
    () =>
      classifyProductFilesystem({
        authoritativeRoot: root,
        registeredLiveAuthorityPaths: ['docs/not-live.sqlite'],
      }),
    errorHasCode('PATH_CLASSIFICATION_QUARANTINED'),
  );
  assert.throws(
    () =>
      classifyProductFilesystem({
        authoritativeRoot: root,
        registeredDisposableTestPaths: ['docs/not-live.sqlite'],
      }),
    errorHasCode('PATH_CLASSIFICATION_QUARANTINED'),
  );
});

test('classification enumerates a registered disposable scope while allowing its exact database fixture', () => {
  const root = makeFixtureRoot('classification-disposable-scope-root');
  writeFixtureFile(
    root,
    '.agent-tmp/database-fixture/continuum.sqlite',
    'disposable database fixture\n',
  );
  writeFixtureFile(
    root,
    '.agent-tmp/database-fixture/directory.sqlite/payload',
    'a database-shaped directory is never a database fixture\n',
  );

  const projection = classifyProductFilesystem({
    authoritativeRoot: root,
    registeredDisposableTestPaths: ['.agent-tmp/database-fixture'],
  });
  const byPath = classificationByPath(projection);
  assert.equal(
    byPath.get('.agent-tmp/database-fixture')?.category,
    'SCRATCH',
  );
  assert.equal(
    byPath.get('.agent-tmp/database-fixture/continuum.sqlite')?.category,
    'SCRATCH',
  );
  assert.equal(
    byPath.get('.agent-tmp/database-fixture/directory.sqlite')?.category,
    'QUARANTINE',
  );
});

test('classification projection is byte-stable and contains no host path, time, HOME, or locale-derived data', () => {
  const root = makeFixtureRoot('classification-deterministic-root');
  const first = renderProductClassificationProjection(
    classifyProductFilesystem({ authoritativeRoot: root }),
  );
  const second = renderProductClassificationProjection(
    classifyProductFilesystem({ authoritativeRoot: root }),
  );

  assert.equal(first, second);
  assert.equal(first.includes(root), false);
  assert.equal(first.includes(process.env['HOME'] ?? '/no-home'), false);
  assert.equal(first.includes('generatedAt'), false);
  assert.deepEqual(JSON.parse(first), {
    protocol: 'continuum.product-classification.v1',
    findings: JSON.parse(first).findings,
  });
});

test('classification quarantines a regular object that the current process cannot read', () => {
  const root = makeFixtureRoot('classification-unreadable-root');
  const bundle = makePayloadBundle(root);
  writeRecordForBundle(root, bundle);
  const unreadablePath = join(root, '.agent-tmp/unreadable.txt');
  writeFixtureFile(root, '.agent-tmp/unreadable.txt', 'private fixture\n');
  chmodSync(unreadablePath, 0o000);
  try {
    const finding = classificationByPath(
      classifyProductFilesystem({ authoritativeRoot: root }),
    ).get('.agent-tmp/unreadable.txt');
    assert.equal(finding?.category, 'QUARANTINE');
    assert.equal(finding?.reason, 'REGULAR_FILE_UNREADABLE');
  } finally {
    chmodSync(unreadablePath, 0o600);
  }
});

test('read-only product identity CLI emits the same projection across LANG and TZ and rejects bypass flags', () => {
  const root = makeFixtureRoot('classification-cli-root');
  writeFixtureFile(
    root,
    '.agent-tmp/copied/Unregistered.app/Contents/PkgInfo',
    'APPL????',
  );
  const script = join(projectRoot, 'scripts/verify-product-identity.ts');
  const runProjection = (environment: NodeJS.ProcessEnv) =>
    spawnSync(
      process.execPath,
      [
        script,
        '--operation',
        'audit',
        '--root',
        root,
        '--classification-projection',
        '--check',
      ],
      { cwd: projectRoot, encoding: 'utf8', env: environment },
    );

  const first = runProjection({ ...process.env, LANG: 'en_US.UTF-8', TZ: 'UTC' });
  const second = runProjection({
    ...process.env,
    LANG: 'zh_TW.UTF-8',
    TZ: 'Asia/Taipei',
  });
  assert.equal(first.status, 0, first.stderr);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(first.stdout, second.stdout);
  assert.equal(first.stdout.includes(root), false);
  assert.equal(first.stdout.includes(process.env['HOME'] ?? '/no-home'), false);

  const audit = spawnSync(
    process.execPath,
    [script, '--operation', 'audit', '--root', root, '--check'],
    { cwd: projectRoot, encoding: 'utf8' },
  );
  assert.equal(audit.status, 0, audit.stderr);
  const auditReceipt = JSON.parse(audit.stdout) as {
    readonly status: string;
    readonly classification: {
      readonly findings: readonly { readonly path: string }[];
    };
  };
  assert.equal(auditReceipt.status, 'allowed_with_findings');
  assert.equal(
    auditReceipt.classification.findings.some(
      (finding) =>
        finding.path === '.agent-tmp/copied/Unregistered.app',
    ),
    true,
  );

  const bypass = spawnSync(
    process.execPath,
    [script, '--operation', 'audit', '--root', root, '--force'],
    { cwd: projectRoot, encoding: 'utf8' },
  );
  assert.notEqual(bypass.status, 0);
  assert.match(bypass.stderr, /unknown argument/u);

  const secretSentinel = 'SECRET_SENTINEL_MUST_NOT_BE_ECHOED';
  const secretLikeUnknownArgument = spawnSync(
    process.execPath,
    [script, secretSentinel],
    { cwd: projectRoot, encoding: 'utf8' },
  );
  assert.notEqual(secretLikeUnknownArgument.status, 0);
  assert.equal(secretLikeUnknownArgument.stderr.includes(secretSentinel), false);
});
