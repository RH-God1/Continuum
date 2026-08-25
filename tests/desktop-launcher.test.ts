import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accessSync,
  chmodSync,
  cpSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { after, before } from 'node:test';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratchRoot = resolve(projectRoot, '.agent-tmp');
mkdirSync(scratchRoot, { recursive: true });
const scratch = mkdtempSync(join(scratchRoot, 'desktop-launcher-'));
const portGuard = createServer((_request, response) => {
  response.writeHead(204).end();
});
let fixturePort = 0;

before(async () => {
  await new Promise<void>((resolveReady, rejectReady) => {
    portGuard.once('error', rejectReady);
    portGuard.listen(0, '127.0.0.1', () => {
      portGuard.off('error', rejectReady);
      const address = portGuard.address();
      if (address === null || typeof address === 'string') {
        rejectReady(new Error('test port guard did not receive a TCP port'));
        return;
      }
      fixturePort = address.port;
      resolveReady();
    });
  });
});

after(async () => {
  await new Promise<void>((resolveClosed, rejectClosed) => {
    portGuard.close((error) => {
      if (error) rejectClosed(error);
      else resolveClosed();
    });
  });
  rmSync(scratch, { recursive: true, force: true });
});

const templatePath = resolve(projectRoot, 'apps/desktop/launcher-template.zsh');
const builderPath = resolve(projectRoot, 'scripts/build-desktop-app.ts');

/** A disposable stand-in repository so tests never touch the live identity. */
const makeFixtureRepo = (
  name: string,
  apiPort = fixturePort,
  apiSource = '// fixture',
): string => {
  const fixtureRepo = join(scratch, name);
  mkdirSync(join(fixtureRepo, 'data/live'), { recursive: true });
  mkdirSync(join(fixtureRepo, 'apps/api/src'), { recursive: true });
  mkdirSync(join(fixtureRepo, 'apps/api/dist/src'), { recursive: true });
  mkdirSync(join(fixtureRepo, 'apps/desktop'), { recursive: true });
  mkdirSync(join(fixtureRepo, 'apps/web'), { recursive: true });
  mkdirSync(join(fixtureRepo, 'packages'), { recursive: true });
  mkdirSync(join(fixtureRepo, 'scripts/lib'), { recursive: true });
  const databasePath = join(fixtureRepo, 'data/live/continuum.sqlite');
  const anchorPath = join(fixtureRepo, 'fixture-anchor.sqlite');
  // The disposable API fixtures below use `require`. Declare their module
  // identity explicitly instead of inheriting the real repository's ESM mode
  // through the enclosing `.agent-tmp` path.
  writeFileSync(
    join(fixtureRepo, 'package.json'),
    '{"name":"continuum-fixture","private":true,"type":"commonjs"}\n',
  );
  writeFileSync(join(fixtureRepo, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
  writeFileSync(
    join(fixtureRepo, 'pnpm-workspace.yaml'),
    "packages:\n  - 'apps/*'\n  - 'packages/*'\n",
  );
  writeFileSync(
    join(fixtureRepo, 'apps/api/package.json'),
    '{"name":"@continuum/api-fixture","private":true}\n',
  );
  writeFileSync(join(fixtureRepo, 'apps/api/tsconfig.json'), '{}\n');
  writeFileSync(join(fixtureRepo, 'apps/api/tsconfig.build.json'), '{}\n');
  writeFileSync(join(fixtureRepo, 'apps/web/index.html'), '<main>fixture</main>\n');
  cpSync(
    resolve(projectRoot, 'apps/desktop/launcher-template.zsh'),
    join(fixtureRepo, 'apps/desktop/launcher-template.zsh'),
  );
  for (const relativePath of [
    'scripts/build-desktop-app.ts',
    'scripts/lib/desktop-artifact.ts',
    'scripts/lib/product-identity.ts',
  ]) {
    cpSync(resolve(projectRoot, relativePath), join(fixtureRepo, relativePath));
  }
  writeFileSync(databasePath, 'fixture');
  writeFileSync(anchorPath, 'fixture');
  const apiSourcePath = join(fixtureRepo, 'apps/api/src/main.ts');
  writeFileSync(apiSourcePath, '// fixture TypeScript source\n');
  const olderSourceTime = new Date(Date.now() - 60_000);
  utimesSync(apiSourcePath, olderSourceTime, olderSourceTime);
  writeFileSync(join(fixtureRepo, 'apps/api/dist/src/main.js'), apiSource);
  writeFileSync(
    join(fixtureRepo, 'data/live/live-identity.json'),
    JSON.stringify({
      purpose: 'fixture',
      databasePath,
      journalAnchorPath: anchorPath,
      operatorUserId: 'usr_00000000-0000-4000-8000-00000000aaaa',
      liveWorkspaceId: 'wsp_00000000-0000-4000-8000-00000000bbbb',
      mindId: '',
      apiPort,
    }),
  );
  const initialized = spawnSync('/usr/bin/git', ['init', '--quiet'], {
    cwd: fixtureRepo,
    encoding: 'utf8',
  });
  assert.equal(initialized.status, 0, initialized.stderr);
  const added = spawnSync('/usr/bin/git', ['add', '.'], {
    cwd: fixtureRepo,
    encoding: 'utf8',
  });
  assert.equal(added.status, 0, added.stderr);
  const committed = spawnSync(
    '/usr/bin/git',
    [
      '-c',
      'user.name=Continuum Fixture',
      '-c',
      'user.email=fixture@continuum.invalid',
      'commit',
      '--quiet',
      '-m',
      'fixture',
    ],
    { cwd: fixtureRepo, encoding: 'utf8' },
  );
  assert.equal(committed.status, 0, committed.stderr);
  return fixtureRepo;
};

const runBuilder = (
  args: readonly string[],
  extraEnv: Readonly<Record<string, string>> = {},
): SpawnSyncReturns<string> => {
  // Fixture builds must resolve identity from the fixture repository itself:
  // an ambient dev-gate override would silently retarget every fixture build,
  // so it is stripped here and reintroduced only by tests that assert it.
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'CONTINUUM_LIVE_IDENTITY_PATH') {
      env[key] = value;
    }
  }
  return spawnSync(process.execPath, [builderPath, ...args], {
    cwd: projectRoot,
    encoding: 'utf8',
    env: { ...env, ...extraEnv },
  });
};

const launcherEnvironment = (
  home: string,
  extra: Readonly<Record<string, string>> = {},
): Record<string, string> => ({
  HOME: home,
  PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
  TMPDIR: join(scratch, 'tmp'),
  LANG: 'C',
  ...extra,
  // Fixture launchers are never allowed to invoke a real GUI process. Keep
  // these after `extra` so an individual negative test cannot override them.
  CONTINUUM_LAUNCHER_NO_DIALOG: '1',
  CONTINUUM_LAUNCHER_NO_OPEN: '1',
  CONTINUUM_LAUNCHER_FORBID_GUI: '1',
});

const buildFixtureLauncher = (fixtureRepo: string, name: string): string => {
  const outDir = join(scratch, name);
  const build = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(build.status, 0, build.stderr);
  return join(outDir, 'Continuum.app/Contents/MacOS/Continuum');
};

const makeVerifiedMigrationRecoveryPoint = (
  fixtureRepo: string,
  name: string,
  legacyBuildBundle: string,
  receiptFormat: 'fresh-scoped' | 'legacy-unscoped' = 'fresh-scoped',
): string => {
  const recoveryPoint = join(scratch, name);
  mkdirSync(join(recoveryPoint, 'manifest'), { recursive: true });
  const snapshotProject = join(recoveryPoint, 'snapshot/project');
  mkdirSync(join(snapshotProject, 'apps/desktop/dist'), { recursive: true });
  cpSync(
    legacyBuildBundle,
    join(snapshotProject, 'apps/desktop/dist/Continuum.app'),
    { recursive: true },
  );
  mkdirSync(join(recoveryPoint, 'snapshot/desktop/Continuum.app'), {
    recursive: true,
  });
  const projectManifestResult = spawnSync(
    '/usr/sbin/mtree',
    ['-c', '-K', 'sha256digest', '-p', snapshotProject],
    { encoding: 'buffer' },
  );
  assert.equal(projectManifestResult.status, 0, projectManifestResult.stderr.toString());
  const projectManifest = projectManifestResult.stdout;
  writeFileSync(join(recoveryPoint, 'manifest/snapshot-project.mtree'), projectManifest);
  writeFileSync(
    join(recoveryPoint, 'manifest/FINAL_RECEIPT.json'),
    `${JSON.stringify(
      {
        protocol: 'continuum.reversibility-point.v1',
        reversibilityStatus: 'VERIFIED',
        conformance: 'NON_CONFORMING',
        eligibleAsCleanBaseline: false,
        cloneManifestVerified: true,
        authorityPairVerification: 'VERIFIED',
        ...(receiptFormat === 'fresh-scoped'
          ? {
              authorityPairVerificationScope:
                'BYTE_EXACT_MATCHED_ARTIFACT_RESTORE',
              authorityRuntimeIntegrity:
                'KNOWN_NON_CONFORMING_FAIL_CLOSED',
            }
          : {}),
        sourceRoot: fixtureRepo,
        exactBackupPath: recoveryPoint,
        snapshotProject: 'snapshot/project',
        snapshotDesktop: 'snapshot/desktop/Continuum.app',
        projectManifestSha256: createHash('sha256')
          .update(projectManifest)
          .digest('hex'),
        compositeSha256: 'a'.repeat(64),
      },
      null,
      2,
    )}\n`,
  );
  return recoveryPoint;
};

const startStatusFixture = async (
  body: string,
  contentType = 'application/json',
): Promise<{ readonly port: number; close(): Promise<void> }> => {
  const source = String.raw`
    const http = require('node:http');
    const body = process.argv[1];
    const contentType = process.argv[2];
    const server = http.createServer((request, response) => {
      if (request.url !== '/api/status') {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { 'content-type': contentType });
      response.end(body);
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (typeof process.send === 'function' && address && typeof address !== 'string') {
        process.send({ port: address.port });
      }
    });
    process.on('SIGTERM', () => server.close(() => process.exit(0)));
  `;
  const child = spawn(process.execPath, ['-e', source, body, contentType], {
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const port = await new Promise<number>((resolveReady, rejectReady) => {
    child.once('error', rejectReady);
    child.once('exit', (code, signal) => {
      rejectReady(
        new Error(
          `status fixture exited before listening (${String(code)}, ${String(signal)})`,
        ),
      );
    });
    child.once('message', (message: unknown) => {
      if (
        typeof message === 'object' &&
        message !== null &&
        typeof (message as { port?: unknown }).port === 'number'
      ) {
        resolveReady((message as { port: number }).port);
      } else {
        rejectReady(new Error('status fixture returned a malformed ready message'));
      }
    });
  });
  return {
    port,
    async close(): Promise<void> {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      await new Promise<void>((resolveClosed) => {
        child.once('exit', () => resolveClosed());
      });
    },
  };
};

const reserveFreePort = async (): Promise<number> => {
  const server = createServer();
  const port = await new Promise<number>((resolveReady, rejectReady) => {
    server.once('error', rejectReady);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        rejectReady(new Error('port allocator did not receive a TCP port'));
        return;
      }
      resolveReady(address.port);
    });
  });
  await new Promise<void>((resolveClosed, rejectClosed) => {
    server.close((error) => {
      if (error) rejectClosed(error);
      else resolveClosed();
    });
  });
  return port;
};

const pidFileForHome = (home: string): string =>
  join(home, 'Library/Application Support/Continuum/api.pid');

const readFixturePid = (home: string): number | null => {
  const pidFile = pidFileForHome(home);
  if (!existsSync(pidFile)) return null;
  const raw = readFileSync(pidFile, 'utf8').trim();
  if (/^[0-9]+$/u.test(raw)) return Number(raw);
  try {
    const parsed = JSON.parse(raw) as { pid?: unknown };
    return typeof parsed.pid === 'number' ? parsed.pid : null;
  } catch {
    return null;
  }
};

const processExists = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const forceCleanupFixture = (home: string): void => {
  const pid = readFixturePid(home);
  if (pid === null || !processExists(pid)) return;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return;
  }
  spawnSync('/bin/sleep', ['1']);
  if (!processExists(pid)) return;
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // It exited between the liveness check and the signal.
  }
};

const readyFixtureSource = String.raw`
  const fs = require('node:fs');
  const http = require('node:http');
  const { execFileSync } = require('node:child_process');
  const environmentFile = process.env.CONTINUUM_DB_PATH + '.environment.json';
  fs.writeFileSync(environmentFile, JSON.stringify(process.env, null, 2));
  fs.writeFileSync(
    process.env.CONTINUUM_DB_PATH + '.command.txt',
    execFileSync('/bin/ps', ['-ww', '-o', 'command=', '-p', String(process.pid)], { encoding: 'utf8' }),
  );
  const token = process.env.CONTINUUM_DESKTOP_INSTANCE_TOKEN;
  const server = http.createServer((request, response) => {
    if (request.url !== '/api/status') {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      service: {
        protocol: 'continuum.local-api.status.v1',
        id: 'continuum-local-api',
        ready: true,
        desktopInstanceToken: token,
      },
      store: { authorityIntegrity: 'verified' },
      note: 'Cognition-spending entry points are CLI-only',
    }));
  });
  server.listen(Number(process.env.CONTINUUM_API_PORT), '127.0.0.1');
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
`;

test('the launcher template contains no secret access and both identity placeholders once', () => {
  const template = readFileSync(templatePath, 'utf8');
  assert.ok(!template.includes('MINDS_BUILDER_API_KEY'));
  assert.ok(!/find-generic-password/u.test(template));
  assert.equal(template.split('__CONTINUUM_PROJECT_ROOT__').length - 1, 1);
  assert.equal(
    template.split('__CONTINUUM_AUTHORITATIVE_ROOT_BINDING__').length - 1,
    1,
  );
});

test('every fixture launcher environment forcibly suppresses real GUI processes', () => {
  const environment = launcherEnvironment('/fixture-home', {
    CONTINUUM_LAUNCHER_NO_DIALOG: '0',
    CONTINUUM_LAUNCHER_NO_OPEN: '0',
    CONTINUUM_LAUNCHER_FORBID_GUI: '0',
  });
  assert.equal(environment['CONTINUUM_LAUNCHER_NO_DIALOG'], '1');
  assert.equal(environment['CONTINUUM_LAUNCHER_NO_OPEN'], '1');
  assert.equal(environment['CONTINUUM_LAUNCHER_FORBID_GUI'], '1');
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
  assert.equal(receipt.launcher.apiPort, fixturePort);
  const executable = join(receipt.bundlePath, 'Contents/MacOS/Continuum');
  const plist = readFileSync(
    join(receipt.bundlePath, 'Contents/Info.plist'),
    'utf8',
  );
  assert.ok(plist.includes('app.continuum.desktop-launcher'));
  const launcher = readFileSync(executable, 'utf8');
  assert.ok(launcher.includes(`REPO_ROOT='${fixtureRepo}'`));
  assert.ok(!launcher.includes('__CONTINUUM_PROJECT_ROOT__'));
  assert.ok(!launcher.includes('__CONTINUUM_AUTHORITATIVE_ROOT_BINDING__'));
  const identityRecord = JSON.parse(
    readFileSync(
      join(
        receipt.bundlePath,
        'Contents/Resources/ContinuumBuildIdentity.json',
      ),
      'utf8',
    ),
  ) as Record<string, unknown>;
  assert.equal(
    identityRecord['protocol'],
    'continuum.product-identity.unsigned-local.v1',
  );
  assert.equal(identityRecord['bundleRole'], 'build_evidence');
  assert.doesNotThrow(() => accessSync(executable, constants.X_OK));
  assert.deepEqual([...receipt.warnings], []);
});

test('the builder fails before creating a bundle when API main is missing', () => {
  const fixtureRepo = makeFixtureRepo('repo-builder-missing-api');
  rmSync(join(fixtureRepo, 'apps/api/dist/src/main.js'));
  const outDir = join(scratch, 'out-builder-missing-api');
  const result = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /API main.*missing/u);
  assert.equal(existsSync(join(outDir, 'Continuum.app')), false);
});

test('the builder fails before replacing a bundle when API source is newer than dist', () => {
  const fixtureRepo = makeFixtureRepo('repo-builder-stale-api');
  const outDir = join(scratch, 'out-builder-stale-api');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  const bundle = join(outDir, 'Continuum.app');
  const executable = join(bundle, 'Contents/MacOS/Continuum');
  const before = readFileSync(executable, 'utf8');
  const preservationMarker = join(bundle, 'Contents/preserve-on-gate-failure');
  writeFileSync(preservationMarker, 'must remain');
  const sourcePath = join(fixtureRepo, 'apps/api/src/main.ts');
  const newerSourceTime = new Date(Date.now() + 60_000);
  utimesSync(sourcePath, newerSourceTime, newerSourceTime);

  const result = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /newer than.*API dist/u);
  assert.equal(readFileSync(executable, 'utf8'), before);
  assert.equal(readFileSync(preservationMarker, 'utf8'), 'must remain');
});

test('the builder validates a staged launcher before atomically replacing its previous bundle', () => {
  const fixtureRepo = makeFixtureRepo('repo-builder-staged-validation');
  const outDir = join(scratch, 'out-builder-staged-validation');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  const bundle = join(outDir, 'Continuum.app');
  const executable = join(bundle, 'Contents/MacOS/Continuum');
  const originalLauncher = readFileSync(executable, 'utf8');
  // Keep the deliberately invalid build input outside the authoritative Git
  // root.  Putting it inside the fixture would correctly make the first
  // bundle's recorded worktree state stale, so the replacement trust gate
  // would fail before this test could reach staged-launcher validation.
  const invalidTemplate = join(
    scratch,
    'invalid-launcher-template-staged-validation.zsh',
  );
  writeFileSync(
    invalidTemplate,
    '#!/bin/zsh\nREPO_ROOT=__CONTINUUM_PROJECT_ROOT__\nAUTHORITATIVE_ROOT_BINDING=__CONTINUUM_AUTHORITATIVE_ROOT_BINDING__\nif then\n',
  );

  const result = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    outDir,
    '--template',
    invalidTemplate,
  ]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /zsh syntax/u);
  assert.equal(readFileSync(executable, 'utf8'), originalLauncher);
  assert.deepEqual(readdirSync(outDir).sort(), ['Continuum.app']);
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
    env: launcherEnvironment(home, { CONTINUUM_LAUNCHER_DRY_RUN: '1' }),
  });
  assert.equal(run.status, 0, run.stderr);
  const plan = JSON.parse(run.stdout) as Record<string, unknown>;
  assert.equal(plan['outcome'], 'dry_run_plan');
  assert.equal(plan['port'], fixturePort);
  assert.equal(plan['workspaceId'], 'wsp_00000000-0000-4000-8000-00000000bbbb');
  assert.equal(plan['serverAlreadyRunning'], false);
  assert.equal(plan['plannedAction'], 'start_then_open');
  assert.equal(plan['mindId'], null);
});

test('a negative fixture launch fails closed without invoking osascript or open', () => {
  const fixtureRepo = makeFixtureRepo('repo-nodist');
  const outDir = join(scratch, 'out-nodist');
  const build = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(build.status, 0, build.stderr);
  rmSync(join(fixtureRepo, 'apps/api/dist/src/main.js'));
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
  assert.ok(!run.stderr.includes('gui_attempt_blocked'));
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

test('the builder quarantines a legacy same-identifier bundle without an explicit recovery point', () => {
  const fixtureRepo = makeFixtureRepo('repo-quarantine-legacy');
  const outDir = join(scratch, 'out-quarantine-legacy');
  mkdirSync(join(outDir, 'Continuum.app/Contents'), { recursive: true });
  writeFileSync(
    join(outDir, 'Continuum.app/Contents/Info.plist'),
    '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
  );
  const result = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /quarantined.*recovery-point/u);
  assert.ok(existsSync(join(outDir, 'Continuum.app/Contents/Info.plist')));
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

test('the exact managed build-evidence target can be rebuilt after source and build-input drift', () => {
  const fixtureRepo = makeFixtureRepo('repo-managed-stale-rebuild');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  const recordPath = join(
    outDir,
    'Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
  );
  const firstRecord = readFileSync(recordPath, 'utf8');

  writeFileSync(
    join(fixtureRepo, 'apps/web/index.html'),
    '<main>fixture build input changed</main>\n',
  );
  const second = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);

  assert.equal(second.status, 0, second.stderr);
  assert.notEqual(readFileSync(recordPath, 'utf8'), firstRecord);
  const receipt = JSON.parse(second.stdout) as {
    replacedPrevious?: unknown;
    staleBuildEvidenceReplaced?: unknown;
  };
  assert.equal(receipt.replacedPrevious, true);
  assert.equal(receipt.staleBuildEvidenceReplaced, true);
});

test('the exact managed build-evidence target can be rebuilt after trusted launcher-template drift', () => {
  const fixtureRepo = makeFixtureRepo('repo-managed-template-stale-rebuild');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  const templatePath = join(fixtureRepo, 'apps/desktop/launcher-template.zsh');
  writeFileSync(
    templatePath,
    `${readFileSync(templatePath, 'utf8')}# intentional new launcher input\n`,
  );

  const second = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);

  assert.equal(second.status, 0, second.stderr);
  assert.match(
    readFileSync(join(outDir, 'Continuum.app/Contents/MacOS/Continuum'), 'utf8'),
    /intentional new launcher input/u,
  );
});

test('the exact managed build-evidence target can be rebuilt after HEAD advances', () => {
  const fixtureRepo = makeFixtureRepo('repo-managed-head-stale-rebuild');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  mkdirSync(join(fixtureRepo, 'docs'), { recursive: true });
  writeFileSync(join(fixtureRepo, 'docs/fixture.md'), '# advanced HEAD\n');
  const commit = spawnSync(
    '/usr/bin/git',
    ['add', 'docs/fixture.md'],
    { cwd: fixtureRepo, encoding: 'utf8' },
  );
  assert.equal(commit.status, 0, commit.stderr);
  const committed = spawnSync(
    '/usr/bin/git',
    ['-c', 'user.name=Continuum Fixture', '-c', 'user.email=fixture@continuum.invalid', 'commit', '-m', 'advance'],
    { cwd: fixtureRepo, encoding: 'utf8' },
  );
  assert.equal(committed.status, 0, committed.stderr);

  const second = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);

  assert.equal(second.status, 0, second.stderr);
});

test('stale replacement remains closed when the managed payload was tampered', () => {
  const fixtureRepo = makeFixtureRepo('repo-stale-payload-tamper');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  const plistPath = join(outDir, 'Continuum.app/Contents/Info.plist');
  const tampered = `${readFileSync(plistPath, 'utf8')}<!-- tampered -->\n`;
  writeFileSync(plistPath, tampered);
  writeFileSync(join(fixtureRepo, 'apps/web/index.html'), '<main>stale</main>\n');

  const second = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);

  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /quarantined/u);
  assert.equal(readFileSync(plistPath, 'utf8'), tampered);
});

test('stale replacement remains closed when the identity Record is missing or invalid', () => {
  for (const variant of ['missing', 'invalid'] as const) {
    const fixtureRepo = makeFixtureRepo(`repo-stale-record-${variant}`);
    const outDir = join(fixtureRepo, 'apps/desktop/dist');
    const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
    assert.equal(first.status, 0, first.stderr);
    const recordPath = join(
      outDir,
      'Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
    );
    if (variant === 'missing') rmSync(recordPath);
    else writeFileSync(recordPath, '{"not":"canonical"}\n');
    writeFileSync(join(fixtureRepo, 'apps/web/index.html'), '<main>stale</main>\n');

    const second = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);

    assert.notEqual(second.status, 0, `${variant} Record must fail closed`);
    assert.match(second.stderr, /quarantined/u);
    assert.equal(
      existsSync(recordPath),
      variant === 'invalid',
      'failed replacement preserves the exact pre-existing Record state',
    );
  }
});

test('stale replacement remains closed for an extra component, signing envelope, or symlink ancestor', () => {
  for (const variant of ['extra', 'signing', 'ancestor-symlink'] as const) {
    const fixtureRepo = makeFixtureRepo(`repo-stale-structure-${variant}`);
    const outDir = join(fixtureRepo, 'apps/desktop/dist');
    const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
    assert.equal(first.status, 0, first.stderr);
    const bundle = join(outDir, 'Continuum.app');
    let preservedPath: string;
    if (variant === 'extra') {
      preservedPath = join(bundle, 'Contents/Resources/injected.txt');
      writeFileSync(preservedPath, 'injected\n');
    } else if (variant === 'signing') {
      preservedPath = join(bundle, 'Contents/_CodeSignature/CodeResources');
      mkdirSync(dirname(preservedPath), { recursive: true });
      writeFileSync(preservedPath, 'unsupported signature envelope\n');
    } else {
      const realMacOS = join(bundle, 'Contents/MacOS-real');
      const macOS = join(bundle, 'Contents/MacOS');
      preservedPath = join(realMacOS, 'Continuum');
      cpSync(macOS, realMacOS, { recursive: true });
      rmSync(macOS, { recursive: true });
      symlinkSync(realMacOS, macOS);
    }
    writeFileSync(join(fixtureRepo, 'apps/web/index.html'), '<main>stale</main>\n');

    const second = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);

    assert.notEqual(second.status, 0, `${variant} must fail closed`);
    assert.match(second.stderr, /quarantined/u);
    assert.ok(existsSync(preservedPath));
  }
});

test('stale replacement remains closed after a wrong-root Record substitution', () => {
  const fixtureRepo = makeFixtureRepo('repo-stale-wrong-root');
  const otherRepo = makeFixtureRepo('repo-stale-wrong-root-record-source');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const otherOutDir = join(otherRepo, 'apps/desktop/dist');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  const other = runBuilder(['--project-root', otherRepo, '--out', otherOutDir]);
  assert.equal(other.status, 0, other.stderr);
  const recordPath = join(
    outDir,
    'Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
  );
  const substituted = readFileSync(
    join(
      otherOutDir,
      'Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
    ),
    'utf8',
  );
  writeFileSync(recordPath, substituted);
  writeFileSync(join(fixtureRepo, 'apps/web/index.html'), '<main>stale</main>\n');

  const second = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);

  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /quarantined/u);
  assert.equal(readFileSync(recordPath, 'utf8'), substituted);
});

test('stale replacement is never extended to a caller-selected non-exact build target', () => {
  const fixtureRepo = makeFixtureRepo('repo-non-exact-stale-target');
  const outDir = join(scratch, 'out-non-exact-stale-target');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  const recordPath = join(
    outDir,
    'Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
  );
  const before = readFileSync(recordPath, 'utf8');
  writeFileSync(join(fixtureRepo, 'apps/web/index.html'), '<main>stale</main>\n');

  const second = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);

  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /quarantined/u);
  assert.equal(readFileSync(recordPath, 'utf8'), before);
});

test('an installed target remains fail-closed after source drift', () => {
  const fixtureRepo = makeFixtureRepo('repo-installed-stale-target');
  const installDir = join(scratch, 'install-stale-target');
  mkdirSync(installDir);
  const first = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    join(fixtureRepo, 'apps/desktop/dist'),
    '--install',
    installDir,
  ]);
  assert.equal(first.status, 0, first.stderr);
  const buildRecordPath = join(
    fixtureRepo,
    'apps/desktop/dist/Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
  );
  const installedRecordPath = join(
    installDir,
    'Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
  );
  const buildBefore = readFileSync(buildRecordPath, 'utf8');
  const installedBefore = readFileSync(installedRecordPath, 'utf8');
  writeFileSync(join(fixtureRepo, 'apps/web/index.html'), '<main>stale</main>\n');

  const second = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    join(fixtureRepo, 'apps/desktop/dist'),
    '--install',
    installDir,
  ]);

  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /quarantined/u);
  assert.equal(readFileSync(buildRecordPath, 'utf8'), buildBefore);
  assert.equal(readFileSync(installedRecordPath, 'utf8'), installedBefore);
});

test('a migration recovery point cannot authorize replacement of a tampered identity-bearing Bundle', () => {
  const fixtureRepo = makeFixtureRepo('repo-migration-cannot-mask-tamper');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const first = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(first.status, 0, first.stderr);
  const plistPath = join(outDir, 'Continuum.app/Contents/Info.plist');
  const tampered = `${readFileSync(plistPath, 'utf8')}<!-- tampered -->\n`;
  writeFileSync(plistPath, tampered);
  const recoveryPoint = makeVerifiedMigrationRecoveryPoint(
    fixtureRepo,
    'recovery-cannot-mask-tamper',
    join(outDir, 'Continuum.app'),
  );

  const second = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    outDir,
    '--migration-recovery-point',
    recoveryPoint,
  ]);

  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /quarantined/u);
  assert.equal(readFileSync(plistPath, 'utf8'), tampered);
});

test('a migration recovery point is limited to a legacy Bundle at the exact managed target', () => {
  const fixtureRepo = makeFixtureRepo('repo-exact-legacy-migration');
  const exactOutDir = join(fixtureRepo, 'apps/desktop/dist');
  const exactBundle = join(exactOutDir, 'Continuum.app');
  mkdirSync(join(exactBundle, 'Contents/MacOS'), { recursive: true });
  writeFileSync(
    join(exactBundle, 'Contents/Info.plist'),
    '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
  );
  writeFileSync(join(exactBundle, 'Contents/MacOS/Continuum'), '#!/bin/zsh\n', {
    mode: 0o755,
  });
  writeFileSync(join(exactBundle, 'Contents/PkgInfo'), 'APPL????');
  const recoveryPoint = makeVerifiedMigrationRecoveryPoint(
    fixtureRepo,
    'recovery-exact-legacy',
    exactBundle,
  );
  const exact = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    exactOutDir,
    '--migration-recovery-point',
    recoveryPoint,
  ]);
  assert.equal(exact.status, 0, exact.stderr);

  const nonExactOutDir = join(scratch, 'out-non-exact-legacy');
  const nonExactBundle = join(nonExactOutDir, 'Continuum.app');
  mkdirSync(join(nonExactBundle, 'Contents'), { recursive: true });
  writeFileSync(
    join(nonExactBundle, 'Contents/Info.plist'),
    '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
  );
  const nonExact = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    nonExactOutDir,
    '--migration-recovery-point',
    recoveryPoint,
  ]);
  assert.notEqual(nonExact.status, 0);
  assert.match(nonExact.stderr, /exact managed build-evidence target/u);
  assert.ok(existsSync(join(nonExactBundle, 'Contents/Info.plist')));
});

test('legacy migration rejects an old unscoped recovery receipt that conflates reversibility with runtime integrity', () => {
  const fixtureRepo = makeFixtureRepo('repo-legacy-unscoped-recovery');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const bundle = join(outDir, 'Continuum.app');
  mkdirSync(join(bundle, 'Contents/MacOS'), { recursive: true });
  const plistPath = join(bundle, 'Contents/Info.plist');
  writeFileSync(
    plistPath,
    '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
  );
  writeFileSync(join(bundle, 'Contents/MacOS/Continuum'), '#!/bin/zsh\n', {
    mode: 0o755,
  });
  writeFileSync(join(bundle, 'Contents/PkgInfo'), 'APPL????');
  const recoveryPoint = makeVerifiedMigrationRecoveryPoint(
    fixtureRepo,
    'recovery-legacy-unscoped',
    bundle,
    'legacy-unscoped',
  );

  const result = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    outDir,
    '--migration-recovery-point',
    recoveryPoint,
  ]);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /recovery receipt does not bind/u);
  assert.equal(readFileSync(plistPath, 'utf8').includes('CFBundleIdentifier'), true);
});

test('legacy migration rejects symlinked recovery-point ancestors without following them', () => {
  for (const ancestor of ['manifest', 'snapshot'] as const) {
    const fixtureRepo = makeFixtureRepo(`repo-recovery-${ancestor}-symlink`);
    const outDir = join(fixtureRepo, 'apps/desktop/dist');
    const bundle = join(outDir, 'Continuum.app');
    mkdirSync(join(bundle, 'Contents/MacOS'), { recursive: true });
    const plistPath = join(bundle, 'Contents/Info.plist');
    writeFileSync(
      plistPath,
      '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
    );
    writeFileSync(join(bundle, 'Contents/MacOS/Continuum'), '#!/bin/zsh\n', {
      mode: 0o755,
    });
    writeFileSync(join(bundle, 'Contents/PkgInfo'), 'APPL????');
    const recoveryPoint = makeVerifiedMigrationRecoveryPoint(
      fixtureRepo,
      `recovery-${ancestor}-symlink`,
      bundle,
    );
    const original = join(recoveryPoint, ancestor);
    const moved = join(recoveryPoint, `${ancestor}-real`);
    renameSync(original, moved);
    symlinkSync(moved, original);

    const result = runBuilder([
      '--project-root',
      fixtureRepo,
      '--out',
      outDir,
      '--migration-recovery-point',
      recoveryPoint,
    ]);

    assert.notEqual(result.status, 0, `${ancestor} symlink must fail closed`);
    assert.match(result.stderr, /non-symbolic-link recovery path/u);
    assert.equal(readFileSync(plistPath, 'utf8').includes('CFBundleIdentifier'), true);
  }
});

test('legacy migration rejects an extra object even when the recovery snapshot contains it', () => {
  const fixtureRepo = makeFixtureRepo('repo-legacy-extra-object');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const bundle = join(outDir, 'Continuum.app');
  mkdirSync(join(bundle, 'Contents/Resources'), { recursive: true });
  writeFileSync(
    join(bundle, 'Contents/Info.plist'),
    '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
  );
  writeFileSync(join(bundle, 'Contents/Resources/injected.txt'), 'injected\n');
  const recoveryPoint = makeVerifiedMigrationRecoveryPoint(
    fixtureRepo,
    'recovery-legacy-extra-object',
    bundle,
  );

  const result = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    outDir,
    '--migration-recovery-point',
    recoveryPoint,
  ]);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /legacy Bundle object set/u);
  assert.ok(existsSync(join(bundle, 'Contents/Resources/injected.txt')));
});

test('legacy migration rejects a Bundle that no longer matches its verified recovery snapshot', () => {
  const fixtureRepo = makeFixtureRepo('repo-legacy-snapshot-mismatch');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const bundle = join(outDir, 'Continuum.app');
  mkdirSync(join(bundle, 'Contents/MacOS'), { recursive: true });
  const plistPath = join(bundle, 'Contents/Info.plist');
  writeFileSync(
    plistPath,
    '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
  );
  writeFileSync(join(bundle, 'Contents/MacOS/Continuum'), '#!/bin/zsh\n', {
    mode: 0o755,
  });
  writeFileSync(join(bundle, 'Contents/PkgInfo'), 'APPL????');
  const recoveryPoint = makeVerifiedMigrationRecoveryPoint(
    fixtureRepo,
    'recovery-legacy-snapshot-mismatch',
    bundle,
  );
  const changed = `${readFileSync(plistPath, 'utf8')}\n`;
  writeFileSync(plistPath, changed);

  const result = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    outDir,
    '--migration-recovery-point',
    recoveryPoint,
  ]);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /does not match.*recovery snapshot/u);
  assert.equal(readFileSync(plistPath, 'utf8'), changed);
});

test('legacy migration rejects matching live and snapshot tampering against the registered manifest', () => {
  const fixtureRepo = makeFixtureRepo('repo-legacy-manifest-mismatch');
  const outDir = join(fixtureRepo, 'apps/desktop/dist');
  const bundle = join(outDir, 'Continuum.app');
  mkdirSync(join(bundle, 'Contents/MacOS'), { recursive: true });
  const plistPath = join(bundle, 'Contents/Info.plist');
  writeFileSync(
    plistPath,
    '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
  );
  writeFileSync(join(bundle, 'Contents/MacOS/Continuum'), '#!/bin/zsh\n', {
    mode: 0o755,
  });
  writeFileSync(join(bundle, 'Contents/PkgInfo'), 'APPL????');
  const recoveryPoint = makeVerifiedMigrationRecoveryPoint(
    fixtureRepo,
    'recovery-legacy-manifest-mismatch',
    bundle,
  );
  const changed = `${readFileSync(plistPath, 'utf8')}\n`;
  writeFileSync(plistPath, changed);
  writeFileSync(
    join(
      recoveryPoint,
      'snapshot/project/apps/desktop/dist/Continuum.app/Contents/Info.plist',
    ),
    changed,
  );
  const changedSnapshotPath = join(
    recoveryPoint,
    'snapshot/project/apps/desktop/dist/Continuum.app/Contents/Info.plist',
  );

  const result = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    outDir,
    '--migration-recovery-point',
    recoveryPoint,
  ]);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /recovery snapshot does not match.*manifest/u);
  assert.equal(readFileSync(plistPath, 'utf8'), changed);
  assert.equal(
    readFileSync(changedSnapshotPath, 'utf8'),
    changed,
    'mtree verification must remain read-only and must not repair the snapshot',
  );
});

test('an installed copy carries the installed role and the same source evidence', () => {
  const fixtureRepo = makeFixtureRepo('repo-install-role');
  const outDir = join(scratch, 'out-install-role');
  const installDir = join(scratch, 'install-role');
  mkdirSync(installDir);
  const result = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    outDir,
    '--install',
    installDir,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const buildRecord = JSON.parse(
    readFileSync(
      join(
        outDir,
        'Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
      ),
      'utf8',
    ),
  ) as Record<string, unknown>;
  const installedRecord = JSON.parse(
    readFileSync(
      join(
        installDir,
        'Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
      ),
      'utf8',
    ),
  ) as Record<string, unknown>;
  assert.equal(buildRecord['bundleRole'], 'build_evidence');
  assert.equal(installedRecord['bundleRole'], 'installed_launcher');
  const { bundleRole: _buildRole, ...buildEvidence } = buildRecord;
  const { bundleRole: _installedRole, ...installedEvidence } = installedRecord;
  assert.deepEqual(installedEvidence, buildEvidence);
});

test('the builder shell-quotes a canonical project root without expansion', () => {
  const fixtureRepo = makeFixtureRepo(`repo-$HOME-"quoted"-'single'`);
  const executable = buildFixtureLauncher(fixtureRepo, 'out-shell-quoted');
  const home = join(scratch, 'home-shell-quoted');
  mkdirSync(home, { recursive: true });
  const run = spawnSync('/bin/zsh', [executable], {
    encoding: 'utf8',
    env: launcherEnvironment(home, { CONTINUUM_LAUNCHER_DRY_RUN: '1' }),
  });
  assert.equal(run.status, 0, run.stderr);
  const plan = JSON.parse(run.stdout) as { repoRoot?: unknown };
  assert.equal(plan.repoRoot, fixtureRepo);
});

test('the builder rejects a symbolic-link bundle without following it', () => {
  const fixtureRepo = makeFixtureRepo('repo-symlink-bundle');
  const outDir = join(scratch, 'out-symlink-bundle');
  const outside = join(scratch, 'outside-bundle');
  mkdirSync(outDir, { recursive: true });
  mkdirSync(join(outside, 'Contents'), { recursive: true });
  writeFileSync(
    join(outside, 'Contents/Info.plist'),
    '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
  );
  symlinkSync(outside, join(outDir, 'Continuum.app'));
  const result = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /symbolic link/u);
  assert.ok(existsSync(join(outside, 'Contents/Info.plist')));
});

test('the builder rejects a symbolic-link Info.plist', () => {
  const fixtureRepo = makeFixtureRepo('repo-symlink-plist');
  const outDir = join(scratch, 'out-symlink-plist');
  const contents = join(outDir, 'Continuum.app/Contents');
  const outsidePlist = join(scratch, 'outside-Info.plist');
  mkdirSync(contents, { recursive: true });
  writeFileSync(
    outsidePlist,
    '<plist><dict><key>CFBundleIdentifier</key><string>app.continuum.desktop-launcher</string></dict></plist>',
  );
  symlinkSync(outsidePlist, join(contents, 'Info.plist'));
  const result = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Info\.plist.*symbolic link/u);
  assert.ok(existsSync(outsidePlist));
});

test('the builder requires the exact plist bundle identifier, not a substring', () => {
  const fixtureRepo = makeFixtureRepo('repo-plist-substring');
  const outDir = join(scratch, 'out-plist-substring');
  mkdirSync(join(outDir, 'Continuum.app/Contents'), { recursive: true });
  writeFileSync(
    join(outDir, 'Continuum.app/Contents/Info.plist'),
    '<plist><dict><key>CFBundleIdentifier</key><string>evil.app.continuum.desktop-launcher.copy</string></dict></plist>',
  );
  const result = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.notEqual(result.status, 0);
  assert.ok(result.stderr.includes('refusing to replace'));
});

test('readiness recognizes only the structured local API status contract', async () => {
  const status = await startStatusFixture(
    JSON.stringify({
      service: {
        protocol: 'continuum.local-api.status.v1',
        id: 'continuum-local-api',
        ready: true,
        desktopInstanceToken: null,
      },
      store: { authorityIntegrity: 'verified' },
    }),
  );
  try {
    const fixtureRepo = makeFixtureRepo('repo-structured-status', status.port);
    const executable = buildFixtureLauncher(
      fixtureRepo,
      'out-structured-status',
    );
    const home = join(scratch, 'home-structured-status');
    mkdirSync(home, { recursive: true });
    const run = spawnSync('/bin/zsh', [executable], {
      encoding: 'utf8',
      env: launcherEnvironment(home, { CONTINUUM_LAUNCHER_DRY_RUN: '1' }),
    });
    assert.equal(run.status, 0, run.stderr);
    const plan = JSON.parse(run.stdout) as { serverAlreadyRunning?: unknown };
    assert.equal(plan.serverAlreadyRunning, true);
  } finally {
    await status.close();
  }
});

test('legacy readiness prose is not treated as the Continuum service', async () => {
  const status = await startStatusFixture(
    'Cognition-spending entry points are CLI-only and authorityIntegrity is verified',
    'text/plain',
  );
  try {
    const fixtureRepo = makeFixtureRepo('repo-legacy-prose', status.port);
    const executable = buildFixtureLauncher(fixtureRepo, 'out-legacy-prose');
    const home = join(scratch, 'home-legacy-prose');
    mkdirSync(home, { recursive: true });
    const run = spawnSync('/bin/zsh', [executable], {
      encoding: 'utf8',
      env: launcherEnvironment(home, { CONTINUUM_LAUNCHER_DRY_RUN: '1' }),
    });
    assert.equal(run.status, 0, run.stderr);
    const plan = JSON.parse(run.stdout) as { serverAlreadyRunning?: unknown };
    assert.equal(plan.serverAlreadyRunning, false);
  } finally {
    await status.close();
  }
});

test('the GUI tripwire also guards the running-service choice dialog', async () => {
  const status = await startStatusFixture(
    JSON.stringify({
      service: {
        protocol: 'continuum.local-api.status.v1',
        id: 'continuum-local-api',
        ready: true,
        desktopInstanceToken: null,
      },
      store: { authorityIntegrity: 'verified' },
    }),
  );
  try {
    const fixtureRepo = makeFixtureRepo('repo-running-dialog-tripwire', status.port);
    const executable = buildFixtureLauncher(
      fixtureRepo,
      'out-running-dialog-tripwire',
    );
    const home = join(scratch, 'home-running-dialog-tripwire');
    mkdirSync(home, { recursive: true });

    // Defense in depth for the regression test itself: even if the launcher
    // guard is later removed, absolute GUI binaries are replaced in this
    // disposable copy by a local marker stub, never by real macOS UI tools.
    const guiMarker = join(scratch, 'unexpected-gui-boundary');
    const guiStub = join(scratch, 'gui-boundary-stub.zsh');
    writeFileSync(
      guiStub,
      `#!/bin/zsh\nprint -r -- reached >> '${guiMarker}'\nexit 98\n`,
    );
    chmodSync(guiStub, 0o755);
    writeFileSync(
      executable,
      readFileSync(executable, 'utf8')
        .replaceAll('/usr/bin/osascript', `'${guiStub}'`)
        .replaceAll('/usr/bin/open', `'${guiStub}'`),
    );

    const environment = {
      ...launcherEnvironment(home),
      CONTINUUM_LAUNCHER_NO_DIALOG: '0',
      CONTINUUM_LAUNCHER_NO_OPEN: '0',
      CONTINUUM_LAUNCHER_FORBID_GUI: '1',
    };
    const run = spawnSync('/bin/zsh', [executable], {
      encoding: 'utf8',
      env: environment,
    });
    assert.equal(run.status, 97, `${run.stderr}\n${run.stdout}`);
    assert.ok(run.stderr.includes('gui_attempt_blocked'));
    assert.equal(existsSync(guiMarker), false);
  } finally {
    await status.close();
  }
});

test('the launched API receives only the minimal allow-listed environment and an instance token', async () => {
  const port = await reserveFreePort();
  const fixtureRepo = makeFixtureRepo('repo-env-isolation', port, readyFixtureSource);
  const executable = buildFixtureLauncher(fixtureRepo, 'out-env-isolation');
  const home = join(scratch, 'home-env-isolation');
  mkdirSync(home, { recursive: true });
  const environmentFile = join(
    fixtureRepo,
    'data/live/continuum.sqlite.environment.json',
  );
  try {
    const run = spawnSync('/bin/zsh', [executable], {
      encoding: 'utf8',
      env: launcherEnvironment(home, {
        CONTINUUM_LAUNCHER_NO_DIALOG: '1',
        CONTINUUM_LAUNCHER_NO_OPEN: '1',
        MINDS_BUILDER_API_KEY: 'must-not-cross-the-boundary',
        CONTINUUM_PARENT_SECRET: 'must-not-cross-the-boundary-either',
        __CF_USER_TEXT_ENCODING: 'parent-sentinel-must-not-cross',
      }),
      timeout: 10_000,
    });
    const commandEvidencePath = join(
      fixtureRepo,
      'data/live/continuum.sqlite.command.txt',
    );
    const commandEvidence = existsSync(commandEvidencePath)
      ? readFileSync(commandEvidencePath, 'utf8')
      : '<missing>';
    assert.equal(
      run.status,
      0,
      `${run.stderr}\n${run.stdout}\nchild command: ${commandEvidence}`,
    );
    assert.ok(run.stdout.includes('would_open'));
    assert.ok(!run.stderr.includes('gui_attempt_blocked'));
    const childEnvironment = JSON.parse(
      readFileSync(environmentFile, 'utf8'),
    ) as Record<string, string>;
    assert.equal(childEnvironment['MINDS_BUILDER_API_KEY'], undefined);
    assert.equal(childEnvironment['CONTINUUM_PARENT_SECRET'], undefined);
    // macOS synthesizes this after `env -i` for GUI/text services. Prove it
    // is not the parent value, then permit only that OS-owned addition.
    assert.notEqual(
      childEnvironment['__CF_USER_TEXT_ENCODING'],
      'parent-sentinel-must-not-cross',
    );
    const allowed = new Set([
      'HOME',
      'PATH',
      'TMPDIR',
      'LANG',
      'CONTINUUM_DB_PATH',
      'CONTINUUM_JOURNAL_ANCHOR_PATH',
      'CONTINUUM_OPERATOR_USER_ID',
      'CONTINUUM_WORKSPACE_ID',
      'CONTINUUM_API_PORT',
      'CONTINUUM_DESKTOP_INSTANCE_TOKEN',
      '__CF_USER_TEXT_ENCODING',
    ]);
    assert.deepEqual(
      Object.keys(childEnvironment).filter((key) => !allowed.has(key)),
      [],
    );
    assert.match(
      childEnvironment['CONTINUUM_DESKTOP_INSTANCE_TOKEN'] ?? '',
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    );

    const pidFile = pidFileForHome(home);
    const ownership = JSON.parse(readFileSync(pidFile, 'utf8')) as {
      protocol?: unknown;
      pid?: unknown;
      instanceToken?: unknown;
    };
    assert.equal(ownership.protocol, 'continuum.desktop.pid.v1');
    assert.equal(typeof ownership.pid, 'number');
    assert.equal(
      ownership.instanceToken,
      childEnvironment['CONTINUUM_DESKTOP_INSTANCE_TOKEN'],
    );

    const originalOwnership = readFileSync(pidFile, 'utf8');
    writeFileSync(
      pidFile,
      JSON.stringify({
        ...ownership,
        instanceToken: '00000000-0000-4000-8000-000000000000',
      }),
    );
    const refused = spawnSync('/bin/zsh', [executable], {
      encoding: 'utf8',
      env: launcherEnvironment(home, {
        CONTINUUM_LAUNCHER_NO_DIALOG: '1',
        CONTINUUM_LAUNCHER_ACTION: 'stop',
      }),
    });
    assert.equal(refused.status, 2, refused.stderr);
    assert.ok(refused.stderr.includes('launcher_blocked'));
    assert.equal(processExists(ownership.pid as number), true);

    writeFileSync(pidFile, originalOwnership);
    const stopped = spawnSync('/bin/zsh', [executable], {
      encoding: 'utf8',
      env: launcherEnvironment(home, {
        CONTINUUM_LAUNCHER_NO_DIALOG: '1',
        CONTINUUM_LAUNCHER_ACTION: 'stop',
      }),
      timeout: 10_000,
    });
    assert.equal(stopped.status, 0, stopped.stderr);
    assert.equal(existsSync(pidFile), false);
    assert.equal(processExists(ownership.pid as number), false);
  } finally {
    forceCleanupFixture(home);
  }
});

test('an API that exits during startup is waited and leaves no PID file', async () => {
  const port = await reserveFreePort();
  const earlyExitSource = String.raw`
    const fs = require('node:fs');
    fs.writeFileSync(process.env.CONTINUUM_DB_PATH + '.started', String(process.pid));
    process.exit(17);
  `;
  const fixtureRepo = makeFixtureRepo('repo-early-exit', port, earlyExitSource);
  const executable = buildFixtureLauncher(fixtureRepo, 'out-early-exit');
  const home = join(scratch, 'home-early-exit');
  mkdirSync(home, { recursive: true });
  try {
    const run = spawnSync('/bin/zsh', [executable], {
      encoding: 'utf8',
      env: launcherEnvironment(home, {
        CONTINUUM_LAUNCHER_NO_DIALOG: '1',
        CONTINUUM_LAUNCHER_NO_OPEN: '1',
      }),
      timeout: 10_000,
    });
    assert.equal(run.status, 2, `${run.stderr}\n${run.stdout}`);
    assert.ok(run.stderr.includes('launcher_blocked'));
    assert.equal(existsSync(pidFileForHome(home)), false);
    const startedPid = Number(
      readFileSync(
        join(fixtureRepo, 'data/live/continuum.sqlite.started'),
        'utf8',
      ),
    );
    assert.equal(processExists(startedPid), false);
  } finally {
    forceCleanupFixture(home);
  }
});

test('readiness timeout terminates and waits the exact child without an orphan', async () => {
  const port = await reserveFreePort();
  const timeoutSource = String.raw`
    const fs = require('node:fs');
    const started = process.env.CONTINUUM_DB_PATH + '.started';
    const terminated = process.env.CONTINUUM_DB_PATH + '.terminated';
    fs.writeFileSync(started, String(process.pid));
    process.on('SIGTERM', () => {
      fs.writeFileSync(terminated, String(process.pid));
      process.exit(0);
    });
    setInterval(() => {}, 1_000);
  `;
  const fixtureRepo = makeFixtureRepo('repo-timeout', port, timeoutSource);
  const executable = buildFixtureLauncher(fixtureRepo, 'out-timeout');
  const home = join(scratch, 'home-timeout');
  mkdirSync(home, { recursive: true });
  try {
    const run = spawnSync('/bin/zsh', [executable], {
      encoding: 'utf8',
      env: launcherEnvironment(home, {
        CONTINUUM_LAUNCHER_NO_DIALOG: '1',
        CONTINUUM_LAUNCHER_NO_OPEN: '1',
        CONTINUUM_LAUNCHER_READY_ATTEMPTS: '2',
      }),
      timeout: 5_000,
    });
    assert.equal(run.status, 2, `${run.stderr}\n${run.stdout}`);
    assert.ok(run.stderr.includes('launcher_blocked'));
    assert.equal(existsSync(pidFileForHome(home)), false);
    const startedPid = Number(
      readFileSync(
        join(fixtureRepo, 'data/live/continuum.sqlite.started'),
        'utf8',
      ),
    );
    assert.equal(
      readFileSync(
        join(fixtureRepo, 'data/live/continuum.sqlite.terminated'),
        'utf8',
      ),
      String(startedPid),
    );
    assert.equal(processExists(startedPid), false);
  } finally {
    forceCleanupFixture(home);
  }
});

test('identity resolution defaults to data/live and records the default source', () => {
  // Erratum §2 second-instance guard: without the override variable the
  // builder must behave exactly as before — read the project's own
  // data/live/live-identity.json — and its receipt must say so.
  const fixtureRepo = makeFixtureRepo('identity-default-repo');
  const outDir = join(scratch, 'identity-default-out');
  const build = runBuilder(['--project-root', fixtureRepo, '--out', outDir]);
  assert.equal(build.status, 0, build.stderr);
  const receipt = JSON.parse(build.stdout) as {
    readonly identityRecord: {
      readonly path: string;
      readonly identitySource: string;
    };
  };
  assert.equal(receipt.identityRecord.identitySource, 'default');
  assert.equal(
    receipt.identityRecord.path,
    join(fixtureRepo, 'data/live/live-identity.json'),
  );
});

test('an explicit identity override is honored and declared in the receipt', () => {
  // A dev worktree has no data/live at all; the dev gate runner supplies a
  // self-declaring fixture per invocation. The receipt must expose that the
  // override was active so an RC build can be required to show `default`.
  const fixtureRepo = makeFixtureRepo('identity-override-repo');
  const identityBytes = readFileSync(
    join(fixtureRepo, 'data/live/live-identity.json'),
  );
  rmSync(join(fixtureRepo, 'data/live/live-identity.json'));
  const overridePath = join(scratch, 'identity-override-fixture.json');
  writeFileSync(overridePath, identityBytes);
  const outDir = join(scratch, 'identity-override-out');

  const withoutOverride = runBuilder([
    '--project-root',
    fixtureRepo,
    '--out',
    outDir,
  ]);
  assert.notEqual(withoutOverride.status, 0);
  assert.match(withoutOverride.stderr, /live identity record is missing/u);
  assert.match(withoutOverride.stderr, /"identitySource": "default"/u);

  const withOverride = runBuilder(
    ['--project-root', fixtureRepo, '--out', outDir],
    { CONTINUUM_LIVE_IDENTITY_PATH: overridePath },
  );
  assert.equal(withOverride.status, 0, withOverride.stderr);
  const receipt = JSON.parse(withOverride.stdout) as {
    readonly identityRecord: {
      readonly path: string;
      readonly identitySource: string;
    };
  };
  assert.equal(receipt.identityRecord.identitySource, 'override');
  assert.equal(receipt.identityRecord.path, overridePath);
});
