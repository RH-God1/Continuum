import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accessSync,
  constants,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratchRoot = resolve(projectRoot, '.agent-tmp');
mkdirSync(scratchRoot, { recursive: true });
const scratch = mkdtempSync(join(scratchRoot, 'desktop-launcher-'));

const templatePath = resolve(projectRoot, 'apps/desktop/launcher-template.zsh');
const builderPath = resolve(projectRoot, 'scripts/build-desktop-app.ts');

/** A disposable stand-in repository so tests never touch the live identity. */
const makeFixtureRepo = (name: string): string => {
  const fixtureRepo = join(scratch, name);
  mkdirSync(join(fixtureRepo, 'data/live'), { recursive: true });
  mkdirSync(join(fixtureRepo, 'apps/api/dist/src'), { recursive: true });
  const databasePath = join(fixtureRepo, 'data/live/continuum.sqlite');
  const anchorPath = join(fixtureRepo, 'fixture-anchor.sqlite');
  writeFileSync(databasePath, 'fixture');
  writeFileSync(anchorPath, 'fixture');
  writeFileSync(join(fixtureRepo, 'apps/api/dist/src/main.js'), '// fixture');
  writeFileSync(
    join(fixtureRepo, 'data/live/live-identity.json'),
    JSON.stringify({
      purpose: 'fixture',
      databasePath,
      journalAnchorPath: anchorPath,
      operatorUserId: 'usr_00000000-0000-4000-8000-00000000aaaa',
      liveWorkspaceId: 'wsp_00000000-0000-4000-8000-00000000bbbb',
      mindId: '',
      apiPort: 8791,
    }),
  );
  return fixtureRepo;
};

const runBuilder = (
  args: readonly string[],
): ReturnType<typeof spawnSync<string>> =>
  spawnSync(process.execPath, [builderPath, ...args], {
    cwd: projectRoot,
    encoding: 'utf8',
  });

const launcherEnvironment = (home: string): Record<string, string> => ({
  HOME: home,
  PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
  CONTINUUM_LAUNCHER_DRY_RUN: '1',
});

test('the launcher template contains no secret access and one root placeholder', () => {
  const template = readFileSync(templatePath, 'utf8');
  assert.ok(!template.includes('MINDS_BUILDER_API_KEY'));
  assert.ok(!/find-generic-password/u.test(template));
  assert.equal(template.split('__CONTINUUM_PROJECT_ROOT__').length - 1, 1);
});

test('the builder assembles a valid bundle and stamps the fixture root', () => {
  const fixtureRepo = makeFixtureRepo('repo-build');
  const outDir = join(scratch, 'out-build');
  const result = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    outDir,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout) as {
    outcome: string;
    bundlePath: string;
    launcher: { apiPort: number; workspaceId: string };
    warnings: readonly string[];
  };
  assert.equal(receipt.outcome, 'built');
  assert.equal(receipt.launcher.apiPort, 8791);
  const executable = join(receipt.bundlePath, 'Contents/MacOS/Continuum');
  const plist = readFileSync(
    join(receipt.bundlePath, 'Contents/Info.plist'),
    'utf8',
  );
  assert.ok(plist.includes('app.continuum.desktop-launcher'));
  const launcher = readFileSync(executable, 'utf8');
  assert.ok(launcher.includes(`REPO_ROOT="${fixtureRepo}"`));
  assert.ok(!launcher.includes('__CONTINUUM_PROJECT_ROOT__'));
  assert.doesNotThrow(() => accessSync(executable, constants.X_OK));
  assert.deepEqual([...receipt.warnings], []);
});

test('the dry-run launcher resolves the identity into a start plan', () => {
  const fixtureRepo = makeFixtureRepo('repo-dry');
  const outDir = join(scratch, 'out-dry');
  const build = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(build.status, 0, build.stderr);
  const executable = join(outDir, 'Continuum.app/Contents/MacOS/Continuum');
  const home = join(scratch, 'home-dry');
  mkdirSync(home, { recursive: true });
  const run = spawnSync('/bin/zsh', [executable], {
    encoding: 'utf8',
    env: launcherEnvironment(home),
  });
  assert.equal(run.status, 0, run.stderr);
  const plan = JSON.parse(run.stdout) as Record<string, unknown>;
  assert.equal(plan['outcome'], 'dry_run_plan');
  assert.equal(plan['port'], 8791);
  assert.equal(plan['workspaceId'], 'wsp_00000000-0000-4000-8000-00000000bbbb');
  assert.equal(plan['serverAlreadyRunning'], false);
  assert.equal(plan['plannedAction'], 'start_then_open');
  assert.equal(plan['mindId'], null);
});

test('the launcher fails closed with a build remediation when the API dist is missing', () => {
  const fixtureRepo = makeFixtureRepo('repo-nodist');
  rmSync(join(fixtureRepo, 'apps/api/dist/src/main.js'));
  const outDir = join(scratch, 'out-nodist');
  const build = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(build.status, 0, build.stderr);
  const receipt = JSON.parse(build.stdout) as { warnings: readonly string[] };
  assert.equal(receipt.warnings.length, 1);
  const executable = join(outDir, 'Continuum.app/Contents/MacOS/Continuum');
  const home = join(scratch, 'home-nodist');
  mkdirSync(home, { recursive: true });
  const run = spawnSync('/bin/zsh', [executable], {
    encoding: 'utf8',
    env: launcherEnvironment(home),
  });
  assert.equal(run.status, 2);
  assert.ok(run.stderr.includes('launcher_blocked'));
  assert.ok(run.stderr.includes('pnpm'));
});

test('the builder refuses to replace a destination that is not its own bundle', () => {
  const fixtureRepo = makeFixtureRepo('repo-refuse');
  const outDir = join(scratch, 'out-refuse');
  mkdirSync(join(outDir, 'Continuum.app/Contents'), { recursive: true });
  writeFileSync(
    join(outDir, 'Continuum.app/Contents/Info.plist'),
    '<plist><dict><key>CFBundleIdentifier</key><string>com.example.other</string></dict></plist>',
  );
  const result = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.notEqual(result.status, 0);
  assert.ok(result.stderr.includes('refusing to replace'));
});

test('rebuilding over its own previous bundle succeeds and reports the replacement', () => {
  const fixtureRepo = makeFixtureRepo('repo-rebuild');
  const outDir = join(scratch, 'out-rebuild');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  const second = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(second.status, 0, second.stderr);
  const receipt = JSON.parse(second.stdout) as { replacedPrevious: boolean };
  assert.equal(receipt.replacedPrevious, true);
});
