import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildAncestry,
  renderAncestry,
  type AncestryViews,
} from '../scripts/lib/ancestry.ts';

/**
 * W5a scaffold gate: the three scene commands exist and dispatch honestly;
 * the ancestry fold is deterministic over a synthetic fixture shaped exactly
 * like the dev instance's read views (captured 2026-08-25 from
 * `creator-demo-dry-run`), and it discloses a simulated seat.
 */

const repoRoot = resolve(fileURLToPath(import.meta.url), '../..');

test('package.json exposes demo:scene1/2/3 through the scene dispatcher', () => {
  const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
    readonly scripts: Record<string, string>;
  };
  assert.equal(pkg.scripts['demo:scene1'], 'node scripts/demo-scenes.ts 1');
  assert.equal(pkg.scripts['demo:scene2'], 'node scripts/demo-scenes.ts 2');
  assert.equal(pkg.scripts['demo:scene3'], 'node scripts/demo-scenes.ts 3');
});

test('scene 2 dispatches the dry run in scene-2 mode (no pending placeholder remains)', () => {
  const source = readFileSync(join(repoRoot, 'scripts/demo-scenes.ts'), 'utf8');
  assert.match(source, /delegate\('scripts\/creator-demo-dry-run\.ts', \['--scene', '2'/u);
  assert.doesNotMatch(source, /scene_pending/u);
});

test('scene 3 documentation includes the required base and Workspace arguments', () => {
  const video = readFileSync(join(repoRoot, 'docs/VIDEO_SCRIPT.md'), 'utf8');
  assert.doesNotMatch(video, /demo:scene3 -- --latest/u);
  assert.match(
    video,
    /demo-scenes\.ts 3 --base http:\/\/127\.0\.0\.1:8899 --workspace <scratch-workspace-id> --latest/u,
  );
});

test('an unknown scene number fails closed', () => {
  const result = spawnSync(process.execPath, ['scripts/demo-scenes.ts', '9'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
});

const ACTION = 'acn_0ff0f9a1-12d5-44fe-8029-9cd9e955fd3b';
const REQUEST = 'req_32b5e417-62ea-4ca7-91bc-23531fcf4ac4';
const SCOPE = '/creator/hong-kong-notes/tasks/x_thread';

const fixture = (): AncestryViews => ({
  task: {
    task: {
      actionState: 'settled_succeeded',
      latestControlKind: null,
      latestAudit: {
        phase: 'COMPLETED',
        occurredAt: '2026-08-25T18:20:07.773Z',
        deliveryPath: 'history_recovery',
        replySha256: 'sha256:07da6ccde2880b9f27da4be77e3d79706b1af784708aaaaaaaaaaaaaaaaaaaaaaaa',
      },
      preparation: {
        actionId: ACTION,
        requestId: REQUEST,
        taskVariant: 'creation.continue_work',
        executionMode: 'minds_paid',
        confirmedAt: '2026-08-25T18:20:07.748Z',
        confirmedBy: 'usr_00000000-0000-4000-8000-000000000001',
        mindId: '00000000-0000-4000-8000-0000000000d1',
        sendBy: '2026-08-25T18:30:07.748Z',
        payloadSha256: 'sha256:3c9fe439e48ea64e8000000000000000000000000000000000000000000000000',
        renderedManifestSha256: 'sha256:c85dffd030a956224000000000000000000000000000000000000000000000000',
        selectedMemoryBindings: [
          { memoryId: 'mem_b', version: 4, recordSha256: 'sha256:bbbb', scopePath: '/creator/hong-kong-notes', utf8Bytes: 10 },
          { memoryId: 'mem_a', version: 4, recordSha256: 'sha256:aaaa', scopePath: SCOPE, utf8Bytes: 10 },
        ],
        canonicalProviderRequest: {
          privateInput: { scopePath: SCOPE, templateVersion: 'continuum.creation-context.v1', brief: 'task: rewrite as an X thread' },
        },
      },
    },
  },
  result: {
    result: { resultId: 'mor_1', resultKind: 'simulation', createdAt: '2026-08-25T18:20:07.773Z', authorityEffect: 'none' },
    resultSequence: 2,
  },
  receipts: {
    receipts: [
      {
        proposal: { proposalId: 'prp_old', requestId: 'req_other', capabilityId: 'action.request', principal: { kind: 'human', principalId: 'usr_x' } },
        decision: { verdict: 'CONFIRM_REQUIRED', reasons: [] },
        receipt: { outcome: 'confirmed_executed', completedAt: '2026-08-25T18:00:00.000Z' },
      },
      {
        proposal: { proposalId: 'prp_ca518f86', requestId: REQUEST, capabilityId: 'action.request', principal: { kind: 'human', principalId: 'usr_00000000-0000-4000-8000-000000000001' } },
        decision: { verdict: 'CONFIRM_REQUIRED', reasons: ['effectful action requires explicit human confirmation'] },
        receipt: { outcome: 'confirmed_executed', completedAt: '2026-08-25T18:20:07.748Z', renderedContextSha256: 'sha256:c85dffd0' },
      },
    ],
  },
  simulations: {
    simulations: [
      { simulationId: 'sim_linkedin', provider: 'mind', createdAt: '2026-08-25T18:19:00.000Z', requestId: 'req_other', scopePath: '/creator/hong-kong-notes/tasks/linkedin_post', concepts: [{}, {}, {}] },
      { simulationId: 'sim_b4f01f02', provider: 'mind', createdAt: '2026-08-25T18:20:07.773Z', requestId: REQUEST, scopePath: SCOPE, concepts: [{}, {}, {}] },
    ],
  },
  memories: {
    memories: [
      { memoryId: 'mem_a', version: 4, subject: 'open-task:x_thread:after=linkedin_post', type: 'commitment', status: 'active', scopePath: SCOPE },
      { memoryId: 'mem_b', version: 4, subject: 'voice.style', type: 'preference', status: 'active', scopePath: '/creator/hong-kong-notes' },
      { memoryId: 'mem_c', version: 4, subject: 'claims.no-exaggeration', type: 'constraint', status: 'active', scopePath: '/creator/hong-kong-notes' },
      { memoryId: 'mem_d', version: 2, subject: 'rejected.phrase.old', type: 'mistake', status: 'superseded', scopePath: '/creator/hong-kong-notes' },
      { memoryId: 'mem_e', version: 1, subject: 'unrelated', type: 'preference', status: 'active', scopePath: '/elsewhere' },
    ],
  },
  cards: {
    cards: [
      { platform: 'linkedin_post', scopePath: '/creator/hong-kong-notes/tasks/linkedin_post', state: 'settled', memoryId: 'mem_l', memoryVersion: 4, title: 'LinkedIn', dependsOnPlatform: null, advancedBy: null },
      { platform: 'x_thread', scopePath: SCOPE, state: 'settled', memoryId: 'mem_a', memoryVersion: 4, title: '改写为 X thread', dependsOnPlatform: 'linkedin_post', advancedBy: { simulationId: 'sim_linkedin', provider: 'mind', settledAt: '2026-08-25T18:19:00.000Z' } },
    ],
  },
  binding: {
    binding: {
      bindingId: 'mpb_1',
      mindId: '00000000-0000-4000-8000-0000000000d1',
      introduce: { tenetSummary: 'dev-instance simulated seat; every reply is simulated' },
    },
  },
});

test('buildAncestry folds the seven read views deterministically', () => {
  const model = buildAncestry(fixture());
  assert.equal(model.output.actionId, ACTION);
  assert.equal(model.output.scopePath, SCOPE);
  assert.deepEqual(
    model.context.bindings.map((binding) => binding.memoryId),
    ['mem_a', 'mem_b'],
    'bindings are sorted by memoryId, independent of preparation order',
  );
  assert.equal(model.context.bindings[0]?.subject, 'open-task:x_thread:after=linkedin_post');
  assert.equal(model.gate?.proposalId, 'prp_ca518f86', 'the receipt for THIS requestId, not the older one');
  assert.equal(model.gate?.outcome, 'confirmed_executed');
  assert.equal(model.intent?.advancedBy?.simulationId, 'sim_linkedin');
  assert.equal(model.settlement?.simulationId, 'sim_b4f01f02');
  assert.deepEqual(
    model.neverLeft.map((memory) => memory.subject),
    ['claims.no-exaggeration'],
    'active in-scope memories outside the manifest; superseded and out-of-scope ones excluded',
  );
  assert.equal(model.seat.simulated, true);
  assert.equal(JSON.stringify(buildAncestry(fixture())), JSON.stringify(model), 'pure and deterministic');
});

test('renderAncestry prints hashes, the gate line, what never left, and the simulated-seat disclosure', () => {
  const text = renderAncestry(buildAncestry(fixture()));
  assert.match(text, /exactly 2 memories left the machine/u);
  assert.match(text, /sha256:aaaa/u);
  assert.match(text, /action\.request → verdict CONFIRM_REQUIRED → confirmed_executed/u);
  assert.match(text, /NEVER LEFT — 1 active memories/u);
  assert.match(text, /constraint\/claims\.no-exaggeration/u);
  assert.match(text, /DISCLOSURE: the bound seat declares itself SIMULATED/u);
  assert.match(text, /opened autonomously by settlement sim_linkedin/u);
});

/**
 * rc7.1-elevation — English SAMPLE fixture and deterministic presentation
 * (owner ruling 2026-08-28: a Chinese SAMPLE fixture on an English judge-facing
 * surface is a presentation defect). These pins are exact strings; the
 * prohibited patterns are the stale Chinese presentation forms. Fixture
 * semantics (memory types, subjects, scopes, task dependencies, the machine-
 * checkable rejected phrase) are unchanged and covered by the scene runs.
 */
const STALE_PRESENTATION = /遵循纠正|模拟 · |（模拟回复）|海风与霓虹|已按硬约束|可验证的事实：|口号式|LinkedIn 帖子/u;
const SOURCE_TITLE = '"Sea Breeze and Neon: A Creator\'s Continuity Experiment" (excerpt, for repurposing)';
const LINKEDIN_TASK = 'Repurpose "Sea Breeze and Neon" as a LinkedIn post: English, first person, professional without hype, fully readable above the fold.';
const X_TASK = 'Repurpose "Sea Breeze and Neon" as an X thread (4–8 posts, each ≤ 280 characters, the first post must stand on its own); this task opens after the LinkedIn post settles.';
const NEWSLETTER_TASK = 'Repurpose "Sea Breeze and Neon" as a newsletter paragraph (about 300 words, ending with one verifiable factual sentence); this task opens after the X thread settles.';
const REJECTED_PHRASE_RULE = 'Reject "revolutionary" and similar hype words (disruptive, epoch-making, first-ever); an earlier draft was returned for this.';
const SAMPLE_CORRECTION = 'End every draft with one verifiable fact.';
const CANONICAL_CORRECTION = 'Stop using exaggerated hooks. Keep the tone professional.';
const GUIDANCE_PREFIX = 'Applied remembered guidance: ';
const DRY_RUN_CORRECTION = 'Do not end with a slogan-style wrap-up; end with one verifiable factual sentence (this manual correction applies to every platform adaptation).';

const read = (path: string): string => readFileSync(join(repoRoot, path), 'utf8');

test('rc7.1 — the SAMPLE fixture scripts are English and carry no stale Chinese presentation', () => {
  const seed = read('scripts/creator-demo-seed.ts');
  const sample = read('scripts/sample-seed.ts');
  const dryRun = read('scripts/creator-demo-dry-run.ts');
  const instance = read('scripts/dev-instance-main.ts');
  for (const [name, source] of [['creator-demo-seed', seed], ['sample-seed', sample], ['creator-demo-dry-run', dryRun], ['dev-instance-main', instance]] as const) {
    assert.doesNotMatch(source, STALE_PRESENTATION, `${name} still carries a stale presentation string`);
  }
  for (const pinned of [SOURCE_TITLE, LINKEDIN_TASK, X_TASK, NEWSLETTER_TASK, REJECTED_PHRASE_RULE]) {
    assert.ok(seed.includes(pinned), `creator-demo-seed must pin: ${pinned}`);
  }
  assert.ok(seed.includes("'open-task:x_thread:after=linkedin_post'"), 'the X-thread prerequisite is unchanged');
  assert.ok(sample.includes(LINKEDIN_TASK), 'sample-seed briefs the LinkedIn task in English');
  assert.ok(sample.includes(SAMPLE_CORRECTION), 'the SAMPLE-only correction is preserved verbatim');
  assert.ok(dryRun.includes(SOURCE_TITLE) && dryRun.includes(DRY_RUN_CORRECTION) && dryRun.includes('Task: ${'), 'dry run excerpt, task label and correction are English');
  assert.ok(dryRun.includes("subject: 'corrected.ending.no-slogan'"), 'the dry-run correction subject is unchanged');
});

test('rc7.1 — the deterministic SAMPLE reply presentation is English and labelled', () => {
  const instance = read('scripts/dev-instance-main.ts');
  assert.ok(instance.includes(`${GUIDANCE_PREFIX}\${rule}`), 'soft guidance lines read "Applied remembered guidance: <rule>"');
  for (const title of [
    'SAMPLE · LinkedIn post draft A (direct)',
    'SAMPLE · LinkedIn post draft B (question opener)',
    'SAMPLE · LinkedIn post draft C (minimal)',
    'SAMPLE · X thread draft A (six posts)',
    'SAMPLE · X thread draft B (mechanism first)',
    'SAMPLE · X thread draft C (minimal, three posts)',
    'SAMPLE · Newsletter paragraph A (fact-led close)',
    'SAMPLE · Newsletter paragraph B (mechanism first)',
    'SAMPLE · Newsletter paragraph C (shortest)',
  ]) {
    assert.ok(instance.includes(`'${title}'`), `deterministic title must exist: ${title}`);
  }
  assert.ok(instance.includes('(simulated reply)'), 'every deterministic body is labelled as a simulated reply');
  assert.ok(instance.includes('respectsMemoryIds: respects') && instance.includes('drafts = build(1)'), 'respectsMemoryIds and the single regeneration are unchanged');
});

test('rc7.1 — judge-facing demo docs describe the English fixture truthfully', () => {
  const flows = read('DEMO_FLOWS.md');
  const capabilities = read('CAPABILITIES.md');
  const story = read('docs/phase-h/WS8_STORY_AND_VIDEO.md');
  for (const [name, doc] of [['DEMO_FLOWS.md', flows], ['CAPABILITIES.md', capabilities], ['WS8_STORY_AND_VIDEO.md', story]] as const) {
    assert.doesNotMatch(doc, /遵循纠正|海风与霓虹/u, `${name} still carries the Chinese presentation`);
  }
  assert.ok(flows.includes(`${GUIDANCE_PREFIX}${SAMPLE_CORRECTION}`), 'Flow 1 names the English guidance line');
  assert.ok(flows.includes('forbid:"Sea Breeze and Neon"'), 'Flow 4 quotes the English title as the forbidden phrase');
  assert.ok(capabilities.includes(GUIDANCE_PREFIX), 'CAPABILITIES names the English guidance line');
  assert.ok(story.includes(`${GUIDANCE_PREFIX}${CANONICAL_CORRECTION}`), 'the story pins the canonical correction as applied guidance');
  assert.ok(story.includes('Remembered as boundary #1') && story.includes('No permission was granted'), 'the story pins the remembered-boundary confirmation');
  assert.doesNotMatch(story, /over-reach|memory-free/u, 'the withdrawn "over-reach / memory-free" framing must not return');
});
