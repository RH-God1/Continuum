import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const script = join(projectRoot, 'scripts/verify-installed-launcher.ts');
const buildEvidence = join(
  projectRoot,
  'apps/desktop/dist/Continuum.app',
);

const run = (
  args: readonly string[],
): { readonly status: number | null; readonly report: Record<string, unknown> } => {
  const result = spawnSync(process.execPath, [script, '--json', ...args], {
    cwd: projectRoot,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    report: JSON.parse(result.stdout) as Record<string, unknown>,
  };
};

test('the installed-launcher reporter never fails the gate on machine state', () => {
  // The installed app is the owner's machine state. A gate that reddens
  // because the worktree moved on after an install is permanently red, and a
  // permanently red gate stops being read at all.
  const absent = run(['--path', join(tmpdir(), 'continuum-absent-launcher.app')]);
  assert.equal(absent.status, 0);
  assert.equal(absent.report['disposition'], 'ABSENT');

  if (!existsSync(buildEvidence)) {
    // Build evidence is itself machine state: a worktree that has never run
    // pnpm desktop:build (for example, a dev worktree without the live
    // identity record) has nothing to compare against, and the reporter must
    // say so without failing — the same reason it never reddens on an
    // installed app.
    const directory = mkdtempSync(join(tmpdir(), 'continuum-installed-'));
    try {
      mkdirSync(join(directory, 'Continuum.app'), { recursive: true });
      const noEvidence = run(['--path', join(directory, 'Continuum.app')]);
      assert.equal(noEvidence.status, 0);
      assert.equal(noEvidence.report['disposition'], 'BUILD_EVIDENCE_ABSENT');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
    return;
  }

  const directory = mkdtempSync(join(tmpdir(), 'continuum-installed-'));
  try {
    cpSync(buildEvidence, join(directory, 'Continuum.app'), {
      recursive: true,
      verbatimSymlinks: true,
    });
    const matching = run(['--path', join(directory, 'Continuum.app')]);
    assert.equal(matching.status, 0);
    assert.equal(
      matching.report['disposition'],
      'PAYLOAD_MATCHES_CURRENT_BUILD',
    );

    // Payload equality is the load-bearing claim: a launcher whose bytes
    // differ from the current build is reported, and still does not fail.
    writeFileSync(
      join(directory, 'Continuum.app/Contents/PkgInfo'),
      'APPLxxxx',
      'utf8',
    );
    const diverged = run(['--path', join(directory, 'Continuum.app')]);
    assert.equal(diverged.status, 0);
    assert.equal(diverged.report['disposition'], 'PAYLOAD_DIVERGED');
    const comparison = diverged.report['payloadComparison'] as readonly {
      readonly path: string;
      readonly equal: boolean;
    }[];
    assert.equal(
      comparison.filter((entry) => !entry.equal).map((entry) => entry.path)[0],
      'Contents/PkgInfo',
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the installed-launcher reporter rejects its own misuse with a non-zero exit', () => {
  const result = spawnSync(process.execPath, [script, '--nonsense'], {
    cwd: projectRoot,
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /installed_launcher_report_failed/u);
});
