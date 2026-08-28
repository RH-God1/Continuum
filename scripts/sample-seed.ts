/**
 * Sample seeder (Phase G2 · A1/H3) — idempotent, labelled, retractable.
 *
 * Runs against a listening stub lane (`--base http://127.0.0.1:8899`) and
 * leaves the SAMPLE workspace in the pre-flow state the demo flows start
 * from:
 *   1. the creator project's memories (style, rules, facts, open tasks) via
 *      the existing gate-driven seeder, every review rationale stamped
 *      `seeder:continuum.sample.v1`;
 *   2. one settled task (LinkedIn) through prepare → confirm on the
 *      in-process deterministic engine (zero spend);
 *   3. one correction with a consequence — a soft boundary recorded AFTER the
 *      settlement, so the next related task is visibly shaped by it;
 *   4. therefore one worthy pending proposal (the X thread), which nothing
 *      auto-approves because no Authorization object exists.
 * Every step checks the lane first and skips what is already there.
 */
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SEEDER = 'seeder:continuum.sample.v1';
const arg = (flag: string, fallback: string): string => {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
};
const BASE = arg('--base', 'http://127.0.0.1:8899');
const WORKSPACE_ID = 'wsp_00000000-0000-4000-8000-00000000d001';
const WS = `${BASE}/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}`;
const PROJECT_SCOPE = '/creator/hong-kong-notes';
const LINKEDIN_SCOPE = `${PROJECT_SCOPE}/tasks/linkedin_post`;
const CORRECTION = { statement: 'End every draft with one verifiable fact.', subject: 'style.end-with-a-verifiable-fact' };

const http = async (method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ readonly status: number; readonly payload: any }> => {
  const response = await fetch(`${WS}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json', origin: BASE },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, payload: await response.json().catch(() => ({})) };
};
const summary: Record<string, unknown> = { protocol: 'continuum.sample-seed.v1', seeder: SEEDER, base: BASE };

// 1. memories — the existing gate-driven seeder (idempotent by subject), stamped with the seeder id.
const port = new URL(BASE).port;
const seed = spawnSync(process.execPath, [join(projectRoot, 'scripts', 'creator-demo-seed.ts'), '--port', port, '--rationale', SEEDER, '--with-newsletter-lane'], { cwd: projectRoot, stdio: ['ignore', 'pipe', 'inherit'] });
if (seed.status !== 0) {
  console.log(JSON.stringify({ outcome: 'sample_seed_failed', step: 'memories', status: seed.status }));
  process.exit(1);
}
summary['memories'] = 'seeded_or_existing';

// 2. one settled task on the LinkedIn lane.
const tasks = await http('GET', '/minds-tasks?view=all&limit=20');
const settledLinkedIn = ((tasks.payload.tasks as readonly any[]) ?? []).find((task) =>
  task.actionState === 'settled_succeeded' &&
  task.preparation?.canonicalProviderRequest?.privateInput?.scopePath === LINKEDIN_SCOPE);
if (settledLinkedIn === undefined) {
  const cand = await http('GET', `/minds-tasks/egress-candidates?scopePath=${encodeURIComponent(LINKEDIN_SCOPE)}`);
  const applied = new Set<string>(cand.payload.governing?.applied ?? []);
  const keep = (b: any) => !['constraint', 'preference', 'mistake'].includes(String(b.type)) || applied.has(b.memoryId);
  const bind = ({ memoryId, version, scopePath, recordSha256, utf8Bytes }: any) => ({ memoryId, version, scopePath, recordSha256, utf8Bytes });
  const byId = (a: any, b: any) => a.memoryId.localeCompare(b.memoryId);
  const prepared = await http('POST', '/minds-tasks/prepare', {
    taskVariant: 'creation.continue_work',
    requestId: `req_${crypto.randomUUID()}`,
    brief: 'Repurpose "Sea Breeze and Neon" as a LinkedIn post: English, first person, professional without hype, fully readable above the fold.',
    scopePath: LINKEDIN_SCOPE,
    selectedExactBindings: (cand.payload.exact ?? []).filter(keep).map(bind).sort(byId),
    selectedParentBindings: (cand.payload.parents ?? []).filter(keep).map(bind).sort(byId),
  });
  if (prepared.status !== 200) {
    console.log(JSON.stringify({ outcome: 'sample_seed_failed', step: 'prepare', status: prepared.status, error: prepared.payload.error }));
    process.exit(1);
  }
  const d = prepared.payload;
  const confirmed = await http('POST', '/minds-tasks/confirm', { requestId: d.requestId, confirmationToken: d.confirmationToken, prepareRequestSha256: d.prepareRequestSha256, requestSha256: d.requestSha256, payloadSha256: d.payloadSha256, renderedManifestSha256: d.renderedManifestSha256, authorityHead: d.authorityHead });
  if (confirmed.status !== 202) {
    console.log(JSON.stringify({ outcome: 'sample_seed_failed', step: 'confirm', status: confirmed.status, error: confirmed.payload.error }));
    process.exit(1);
  }
  for (let i = 0; i < 200; i += 1) {
    const task = await http('GET', `/minds-tasks/${String(confirmed.payload.actionId)}`);
    if (String(task.payload.task?.actionState ?? '').startsWith('settled_')) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  summary['settledTask'] = confirmed.payload.actionId;
} else {
  summary['settledTask'] = `existing:${String(settledLinkedIn.preparation.actionId)}`;
}
await http('GET', '/creator-cards'); // runs the continuity pass (Outcome → Proposal)

// 3. the correction — a soft boundary recorded after the settlement (INV-3: boundary only).
const view = await http('GET', '/continuity');
const existingCorrection = ((view.payload.constraints as readonly any[]) ?? []).find((c) => c.subject === CORRECTION.subject && c.status === 'active');
if (existingCorrection === undefined) {
  const remembered = await http('POST', '/continuity/constraints', { statement: CORRECTION.statement, class: 'soft', scopePath: PROJECT_SCOPE, source: 'explicit_correction', subject: CORRECTION.subject, note: SEEDER });
  summary['correction'] = remembered.status === 200 ? remembered.payload.memoryId : `failed:${String(remembered.payload.error)}`;
} else {
  summary['correction'] = `existing:${String(existingCorrection.memoryId)}`;
}

// 4. the pending proposal (created by the pass; nothing auto-approves it).
const after = await http('GET', '/continuity');
const pending = ((after.payload.proposals as readonly any[]) ?? []).filter((p) => p.status === 'pending');
summary['pendingProposals'] = pending.map((p) => p.proposalId);
summary['attentionItems'] = after.payload.attention?.count ?? null;
summary['authorizations'] = ((after.payload.authorizations as readonly any[]) ?? []).length;
console.log(JSON.stringify({ outcome: 'sample_seed_ready', ...summary }));
