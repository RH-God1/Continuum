import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * rc7.1 — the judge's first minute, as a gate test (cold start).
 *
 * `corepack pnpm up` = start the stub lane + run `scripts/sample-seed.ts`.
 * This test performs exactly that on a fresh dev-scoped data root and then
 * reads the same endpoints Studio › Today renders from, so an unseeded or
 * half-seeded lane (the "empty Today / dead button" observation of
 * 2026-08-28) cannot ship silently again:
 *   - the Studio shell is served;
 *   - the SAMPLE workspace is labelled;
 *   - the three lanes exist, LinkedIn settled, X ready, titles in English;
 *   - boundary #1 is the SAMPLE correction and exactly one proposal is pending;
 *   - the settled result is the English SAMPLE presentation;
 *   - the empty-state copy no longer promises an action the button does not
 *     perform (it refreshes; seeding is `pnpm up` / `bin/demo-reset`).
 * Zero spend by construction (the dev instance has no paid transport).
 */

const repoRoot = resolve(fileURLToPath(import.meta.url), '../..');
const WORKSPACE = 'wsp_00000000-0000-4000-8000-00000000d001';
const CJK = /[　-〿㐀-鿿＀-￯]/u;
const built = existsSync(join(repoRoot, 'apps/api/dist/src/server.js'));

const freePort = async (): Promise<number> =>
  new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });

const startLane = async (dataRoot: string, port: number): Promise<ChildProcess> => {
  const child = spawn(
    process.execPath,
    [join(repoRoot, 'scripts/dev-instance-main.ts'), '--data', dataRoot, '--port', String(port), '--followup-grace-ms', '3000', '--followup-poll-ms', '500'],
    { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  await new Promise<void>((resolveListening, rejectListening) => {
    const timer = setTimeout(() => rejectListening(new Error('dev instance did not start')), 30_000);
    const inspect = (chunk: Buffer): void => {
      const text = chunk.toString('utf8');
      if (text.includes('"outcome":"listening"')) { clearTimeout(timer); resolveListening(); }
      if (text.includes('failed_to_start') || text.includes('dev_instance_refused')) { clearTimeout(timer); rejectListening(new Error(text)); }
    };
    child.stdout?.on('data', inspect);
    child.stderr?.on('data', inspect);
  });
  return child;
};

test('the empty-state copy says what the button does and how a SAMPLE lane gets its sample', () => {
  const en = JSON.parse(readFileSync(join(repoRoot, 'apps/web/studio/i18n/en.json'), 'utf8')) as Record<string, string>;
  const zh = JSON.parse(readFileSync(join(repoRoot, 'apps/web/studio/i18n/zh-Hans.json'), 'utf8')) as Record<string, string>;
  assert.equal(en['today.emptyAction'], 'Check again');
  assert.notEqual(zh['today.emptyAction'], '打开示例项目');
  assert.match(en['today.calm'] ?? '', /corepack pnpm up/u);
  assert.match(zh['today.calm'] ?? '', /corepack pnpm up/u);
  const today = readFileSync(join(repoRoot, 'apps/web/studio/js/views/today.js'), 'utf8');
  assert.match(today, /onAction: onRefresh/u, 'the empty-state action is (and is documented as) a refresh');
});

test('the Remember form sends the project scope path for "This whole project" — never null (the API contract is a string; rc7.2 finding 4d)', () => {
  const memory = readFileSync(join(repoRoot, 'apps/web/studio/js/views/memory.js'), 'utf8');
  assert.match(memory, /scopePath: scope\.value === 'project' \? project : scope\.value/u);
  assert.doesNotMatch(memory, /scope\.value === 'project' \? null/u);
  assert.match(memory, /const projectScopeOf = /u);
});

test('cold start: fresh lane + the pnpm-up seeder → the seeded English story is visible through the endpoints Today renders from', { skip: built ? false : 'requires the built API (the root gate builds before its root tests)' }, async () => {
  const port = await freePort();
  const base = `http://127.0.0.1:${String(port)}`;
  const ws = `${base}/api/workspaces/${encodeURIComponent(WORKSPACE)}`;
  // The OS temp dir is an accepted dev data root (scripts/lib/dev-data-root.ts) and
  // leaves no residue under the repository's `.agent-tmp/` snapshot (DEFECT-02).
  const dataRoot = mkdtempSync(join(tmpdir(), 'continuum-cold-start-journey-'));
  const lane = await startLane(dataRoot, port);
  try {
    const seed = spawnSync(process.execPath, [join(repoRoot, 'scripts/sample-seed.ts'), '--base', base], { cwd: repoRoot, encoding: 'utf8' });
    assert.equal(seed.status, 0, `sample-seed failed: ${seed.stdout} ${seed.stderr}`);
    const ready = JSON.parse(seed.stdout.trim().split('\n').at(-1) ?? '{}') as { outcome?: string; pendingProposals?: readonly string[]; settledTask?: string };
    assert.equal(ready.outcome, 'sample_seed_ready');

    const studio = await fetch(`${base}/studio/`);
    assert.equal(studio.status, 200);
    assert.match(await studio.text(), /studio/iu);
    const status = await (await fetch(`${base}/api/status`)).json() as { workspaceLabel?: string };
    assert.equal(status.workspaceLabel, 'Sample');

    const cards = (await (await fetch(`${ws}/creator-cards`)).json() as { cards: readonly { platform: string; state: string; title: string }[] }).cards;
    assert.deepEqual([...cards.map((card) => card.platform)].sort(), ['linkedin_post', 'newsletter_post', 'x_thread']);
    assert.equal(cards.find((card) => card.platform === 'linkedin_post')?.state, 'settled');
    assert.equal(cards.find((card) => card.platform === 'x_thread')?.state, 'ready');
    for (const card of cards) assert.doesNotMatch(card.title, CJK, `card title must be English: ${card.title}`);

    const continuity = await (await fetch(`${ws}/continuity`)).json() as { constraints: readonly { statement?: string; correctionOrdinal?: number | null; status: string }[]; proposals: readonly { status: string }[] };
    const first = continuity.constraints.find((entry) => entry.correctionOrdinal === 1);
    assert.ok(first !== undefined, 'boundary #1 exists after the seeder');
    assert.equal(first?.statement, 'End every draft with one verifiable fact.');
    assert.equal(continuity.proposals.filter((proposal) => proposal.status === 'pending').length, 1, 'exactly one worthy pending proposal');

    const settledId = String(ready.settledTask ?? '').replace(/^existing:/u, '');
    const result = await (await fetch(`${ws}/minds-tasks/${encodeURIComponent(settledId)}/result`)).json() as { result?: { result?: { concepts?: readonly { title: string; description: string }[] } } };
    const concepts = result.result?.result?.concepts ?? [];
    assert.equal(concepts.length, 3);
    for (const concept of concepts) {
      assert.match(concept.title, /^SAMPLE · /u);
      assert.doesNotMatch(`${concept.title}\n${concept.description}`, CJK, 'the SAMPLE presentation is English');
    }
  } finally {
    const exited = new Promise<number | null>((resolveExit) => { lane.once('exit', (code) => resolveExit(code)); });
    lane.kill('SIGTERM');
    assert.equal(await exited, 0, 'the lane stops cleanly on SIGTERM');
  }
});
