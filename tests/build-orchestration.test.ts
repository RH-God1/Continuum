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
});

test('the root gate builds once before typecheck, tests, and frozen evidence', () => {
  const build = checkSource.indexOf("['pnpm', ['run', 'build']]");
  const typecheck = checkSource.indexOf("'--if-present', 'typecheck'");
  const packageTests = checkSource.indexOf("'--if-present', 'test'");
  const rootTests = checkSource.indexOf("['node', ['--test', ...rootTests]]");
  const afterBuildArtifactGate = checkSource.indexOf("phase: 'after_build'");

  assert.ok(build >= 0, 'root gate omits the canonical workspace build');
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
});
