import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
  scripts: Record<string, string>;
};
const checkSource = readFileSync('scripts/check.ts', 'utf8');

test('operator entry points build dependency artifacts before consuming them', () => {
  assert.match(
    packageJson.scripts['test'] ?? '',
    /^corepack pnpm run build &&/u,
  );
  assert.match(
    packageJson.scripts['typecheck'] ?? '',
    /^corepack pnpm run build &&/u,
  );
  assert.match(
    packageJson.scripts['desktop:build'] ?? '',
    /--filter @continuum\/api\.\.\./u,
  );
  assert.match(
    packageJson.scripts['desktop:install'] ?? '',
    /--filter @continuum\/api\.\.\./u,
  );
  assert.match(
    packageJson.scripts['worker:start'] ?? '',
    /--filter @continuum\/worker\.\.\./u,
  );
  assert.match(
    packageJson.scripts['build'] ?? '',
    /node scripts\/build-desktop-app\.ts/u,
  );
  assert.doesNotMatch(
    JSON.stringify(packageJson.scripts),
    /--if-present/u,
    'workspace scripts must fail when a required lifecycle script disappears',
  );
});

test('the root gate builds once before typecheck, tests, and frozen evidence', () => {
  // The concrete build step is derived by lib/gate-build-plan (canonical
  // root → `pnpm run build`; linked worktree → workspace + broker builds
  // with a loud machine-readable skip record); tests/gate-build-plan.test.ts
  // pins both directions of that derivation. Here we pin that check.ts
  // consumes exactly that derivation and keeps the phase ordering.
  const build = checkSource.indexOf('...gateBuildPlan.buildSteps');
  const typecheck = checkSource.indexOf(
    "['pnpm', ['-r', '--workspace-concurrency=1', 'typecheck']]",
  );
  const packageTests = checkSource.indexOf(
    "['pnpm', ['-r', '--workspace-concurrency=1', 'test']]",
  );
  const rootTests = checkSource.indexOf("['node', ['--test', ...rootTests]]");
  const afterBuildArtifactGate = checkSource.indexOf("phase: 'after_build'");

  assert.ok(build >= 0, 'root gate omits the derived canonical build steps');
  assert.match(checkSource, /deriveGateBuildPlan/u);
  assert.match(checkSource, /desktopBuildEvidence/u);
  assert.ok(typecheck > build, 'typecheck must follow the workspace build');
  assert.ok(packageTests > typecheck, 'package tests must follow typecheck');
  assert.ok(rootTests > packageTests, 'root/frozen tests must follow package tests');
  assert.ok(
    afterBuildArtifactGate > rootTests,
    'source order must define the post-build artifact gate after the plans',
  );
  assert.doesNotMatch(
    checkSource,
    /\['pnpm', \['--filter'/u,
    'the root gate must discover workspace packages instead of maintaining a stale package list',
  );
  assert.doesNotMatch(checkSource, /--if-present/u);
  assert.match(checkSource, /verifyWorkspaceScriptContracts/u);
  assert.match(checkSource, /verifyDesktopArtifacts/u);
  assert.match(checkSource, /verifySecretBrokerBuildManifest/u);
});
