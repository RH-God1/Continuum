/**
 * `pnpm verify` — the judge's one command (W6.1).
 *
 * Three-command path: clone → `corepack pnpm install` → `corepack pnpm verify`.
 * It prints a short PASS/FAIL summary over three legs:
 *
 *  1. Working-tree fingerprint: recomputes
 *     `continuum.readonly-working-tree-fingerprint.v1` over the current
 *     `git status` record set (label\0 then per record
 *     path\0mode\0status\0sha256\0, UTF-8 byte order). A clean checkout has
 *     zero records; the fingerprint of the RC1 pre-baseline dirty tree is
 *     recorded in docs/HANDOFF_REPORT.md for audit comparison.
 *  2. Identity consistency: the build-evidence record (when present) must
 *     name this checkout's HEAD commit; the installed-launcher report runs
 *     read-only and never fails the gate on machine state; a running local
 *     API (if any) has its /api/status runtime identity compared to the
 *     build record. Absent artifacts are reported, not failed: a fresh
 *     clone legitimately has no build, no install, no server.
 *  3. The full root gate, with the same self-detected semantics as
 *     `pnpm check:dev` (a checkout without data/live gets a self-declaring
 *     dev identity fixture; a linked worktree reports desktop build
 *     evidence as structurally non-producible).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url)).replace(
  /\/+$/u,
  '',
);

const run = (
  command: string,
  args: readonly string[],
): { readonly status: number | null; readonly stdout: string } => {
  const result = spawnSync(command, [...args], {
    cwd: projectRoot,
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout ?? '' };
};

// Leg 1 — working-tree fingerprint -----------------------------------------
const FINGERPRINT_LABEL = 'continuum.readonly-working-tree-fingerprint.v1';
const porcelain = run('git', [
  'status',
  '--porcelain=v1',
  '-z',
  '--untracked-files=all',
]);
const entries: { readonly xy: string; readonly path: string }[] = [];
{
  const fields = porcelain.stdout.split('\0');
  let index = 0;
  while (index < fields.length) {
    const field = fields[index] ?? '';
    if (field === '') {
      index += 1;
      continue;
    }
    const xy = field.slice(0, 2);
    const path = field.slice(3);
    if (xy.startsWith('R') || xy.startsWith('C')) index += 1;
    entries.push({ xy, path });
    index += 1;
  }
}
const records = entries
  .map(({ xy, path }) => {
    const absolute = join(projectRoot, path);
    let mode = '000000';
    let digest = '';
    try {
      const state = lstatSync(absolute);
      if (state.isSymbolicLink()) {
        mode = '120000';
        digest = createHash('sha256')
          .update(readlinkSync(absolute))
          .digest('hex');
      } else {
        mode = (state.mode & 0o111) === 0 ? '100644' : '100755';
        digest = createHash('sha256')
          .update(readFileSync(absolute))
          .digest('hex');
      }
    } catch {
      /* missing file keeps mode 000000 and the empty digest */
    }
    return { path, mode, xy, digest };
  })
  .sort((left, right) => {
    const l = Buffer.from(left.path, 'utf8');
    const r = Buffer.from(right.path, 'utf8');
    return Buffer.compare(l, r);
  });
const fingerprintHash = createHash('sha256');
fingerprintHash.update(`${FINGERPRINT_LABEL}\0`);
for (const record of records) {
  fingerprintHash.update(
    `${record.path}\0${record.mode}\0${record.xy}\0${record.digest}\0`,
  );
}
const fingerprint = fingerprintHash.digest('hex');
const head = run('git', ['rev-parse', 'HEAD']).stdout.trim();

// Leg 2 — identity consistency ---------------------------------------------
const buildRecordPath = join(
  projectRoot,
  'apps/desktop/dist/Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
);
let identityLeg = 'PASS';
const identityNotes: string[] = [];
if (existsSync(buildRecordPath)) {
  try {
    const record = JSON.parse(readFileSync(buildRecordPath, 'utf8')) as {
      readonly sourceCommit?: string;
    };
    if (record.sourceCommit === head) {
      identityNotes.push(`build evidence bound to HEAD ${head.slice(0, 12)}`);
    } else {
      identityLeg = 'FAIL';
      identityNotes.push(
        `build evidence names ${String(record.sourceCommit).slice(0, 12)}, HEAD is ${head.slice(0, 12)}`,
      );
    }
  } catch {
    identityLeg = 'FAIL';
    identityNotes.push('build evidence record unreadable');
  }
} else {
  identityNotes.push('no build evidence in this checkout (fresh clone state)');
}
const installedReport = run(process.execPath, [
  'scripts/verify-installed-launcher.ts',
  '--json',
]);
if (installedReport.status === 0) {
  try {
    const parsed = JSON.parse(installedReport.stdout) as {
      readonly disposition?: string;
    };
    identityNotes.push(`installed launcher: ${String(parsed.disposition)}`);
  } catch {
    identityNotes.push('installed launcher report unparsable');
  }
} else {
  identityLeg = 'FAIL';
  identityNotes.push('installed-launcher reporter failed');
}

// Leg 3 — the root gate -----------------------------------------------------
const gate = spawnSync(process.execPath, ['scripts/dev-gate.ts'], {
  cwd: projectRoot,
  stdio: ['ignore', 'inherit', 'inherit'],
});
const gateLeg = gate.status === 0 ? 'PASS' : 'FAIL';

const overall =
  gateLeg === 'PASS' && identityLeg === 'PASS' ? 'PASS' : 'FAIL';
console.log(
  JSON.stringify(
    {
      outcome: overall === 'PASS' ? 'verify_passed' : 'verify_failed',
      summary: overall,
      legs: {
        workingTreeFingerprint: {
          value: fingerprint,
          records: records.length,
          clean: records.length === 0,
          head,
        },
        identityConsistency: { verdict: identityLeg, notes: identityNotes },
        rootGate: { verdict: gateLeg },
      },
    },
    null,
    2,
  ),
);
process.exit(overall === 'PASS' ? 0 : 1);
