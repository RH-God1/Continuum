/**
 * `corepack pnpm up` — one-command start (Phase G2 · A1).
 *
 * Boots the stub-lane API + Studio on 127.0.0.1:8899 with a dev-scoped
 * authority pair under `data/dev/up/` (gitignored), creates the workspace
 * labelled SAMPLE (the fixture workspace id the scenes use), runs the
 * idempotent Sample seeder — every seeded row carries seeder provenance in
 * its review rationale (`seeder:continuum.sample.v1`) and is retractable —
 * so Today opens with settled tasks, a correction with a consequence, and
 * one worthy pending proposal, then opens the browser.
 *
 * Zero spend by construction (the dev instance has no paid transport); zero
 * env editing; the installed instance on 8787 is never touched.
 *
 *   corepack pnpm up            # build if needed, start, seed, open
 *   corepack pnpm up --no-open  # same, without opening a browser
 *   corepack pnpm up --reset    # discard data/dev/up first (Sample only)
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env['CONTINUUM_UP_PORT'] ?? '8899');
const BASE = `http://127.0.0.1:${String(PORT)}`;
const DATA_ROOT = join(projectRoot, 'data', 'dev', 'up');
const argv = new Set(process.argv.slice(2));
const startedAt = Date.now();
const log = (outcome: string, extra: Record<string, unknown> = {}): void => {
  console.log(JSON.stringify({ outcome, elapsedMs: Date.now() - startedAt, ...extra }));
};

const listening = async (): Promise<boolean> => {
  try {
    const response = await fetch(`${BASE}/api/status`);
    return response.ok;
  } catch {
    return false;
  }
};

if (await listening()) {
  log('up_already_listening', { base: BASE, note: 'a lane already answers on this port; not starting a second one' });
  if (!argv.has('--no-open')) spawnSync('open', [`${BASE}/`], { stdio: 'ignore' });
  process.exit(0);
}

if (argv.has('--reset') && existsSync(DATA_ROOT)) {
  // Never delete: the previous Sample lane is renamed aside (archive-style),
  // so `--reset` is always recoverable.
  const aside = `${DATA_ROOT}.previous-${new Date().toISOString().replace(/[:.]/gu, '-')}`;
  renameSync(DATA_ROOT, aside);
  log('up_reset_previous_lane_set_aside', { aside });
}
mkdirSync(DATA_ROOT, { recursive: true });

if (!existsSync(join(projectRoot, 'apps', 'api', 'dist', 'src', 'server.js'))) {
  log('up_building', { note: 'first run in this clone: building workspace packages (one time)' });
  const build = spawnSync('corepack', ['pnpm', '-r', '--workspace-concurrency=1', 'build'], { cwd: projectRoot, stdio: 'inherit' });
  if (build.status !== 0) {
    log('up_build_failed', { status: build.status });
    process.exit(1);
  }
}

const lane = spawn(
  process.execPath,
  [join(projectRoot, 'scripts', 'dev-instance-main.ts'), '--data', DATA_ROOT, '--port', String(PORT), '--followup-grace-ms', '3000', '--followup-poll-ms', '500'],
  { cwd: projectRoot, stdio: ['ignore', 'inherit', 'inherit'], env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', TMPDIR: process.env['TMPDIR'] ?? '' } },
);
lane.on('exit', (code) => {
  log('up_lane_exited', { code });
  process.exit(code ?? 1);
});

for (let attempt = 0; attempt < 120 && !(await listening()); attempt += 1) {
  await new Promise((resolveWait) => setTimeout(resolveWait, 250));
}
if (!(await listening())) {
  log('up_lane_did_not_answer', { base: BASE });
  lane.kill('SIGTERM');
  process.exit(1);
}
log('up_lane_listening', { base: BASE, dataRoot: DATA_ROOT, zeroSpend: true });

const seed = spawnSync(process.execPath, [join(projectRoot, 'scripts', 'sample-seed.ts'), '--base', BASE], { cwd: projectRoot, stdio: 'inherit' });
if (seed.status !== 0) {
  log('up_seed_failed', { status: seed.status });
} else {
  log('up_sample_ready', { studio: `${BASE}/`, console: `${BASE}/index.html`, health: `${BASE}/api/health` });
}
if (!argv.has('--no-open')) spawnSync('open', [`${BASE}/`], { stdio: 'ignore' });
log('up_ready', { note: 'Ctrl-C stops the lane; pending confirmations survive a restart (E2.3); Sample rows are labelled and retractable' });

const stop = (): void => {
  lane.kill('SIGTERM');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
