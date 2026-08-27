/**
 * Shared stub-lane helpers for the continuity rehearsals (Phase G2 core story,
 * Phase H session-boundary proof): real file authority + Anchor + simulated
 * transport, zero spend. Extracted verbatim from continuity-core-story.test.ts.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect } from 'vitest';

import { conversationAlias } from '@continuum/minds-adapter';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { createContinuumApiServer, type ContinuumApiServer } from '../../src/index.js';

export const id = (prefix: string, value: number): string => `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
export const OWNER = id('usr', 1);
export const WORKSPACE = id('wsp', 1);
export const MIND = '00000000-0000-4000-8000-000000000d03';
export const PROJECT = '/creator/hong-kong-notes';
export const LINKEDIN = `${PROJECT}/tasks/linkedin_post`;
export const X = `${PROJECT}/tasks/x_thread`;
export const TASKS = ['capture', 'conversation', 'creation', 'explanation', 'followup', 'probe'] as const;

export const running: ContinuumApiServer[] = [];
export const dirs: string[] = [];
/** Register with `afterEach(cleanup)` in every test file that uses these helpers. */
export const cleanup = async (): Promise<void> => { for (const s of running.splice(0)) await s.stop(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); };

// The dev lane's simulated transport, including the G2 behaviours under test.
export const stubTransport = () => {
  const sent = new Map<string, { messageText: string; fingerprint: string }[]>();
  let counter = 0;
  const reply = (messageText: string) => {
    const envelope = JSON.parse(messageText) as { taskVariant: string; responseNonce: string; allowedMemoryIds: string[]; privateInput: Record<string, unknown> };
    const ctx = envelope.privateInput;
    const facts = (ctx['projectFacts'] as { claim?: string }[]) ?? [];
    const factLine = String(facts[0]?.claim ?? ctx['brief'] ?? '');
    const style = ((ctx['voiceAndStyle'] as { claim?: string }[]) ?? []).map((e) => `遵循纠正：${String(e.claim ?? '')}`);
    const hard = [...(((ctx['hardConstraints'] as { entries?: { claim?: string }[] })?.entries) ?? [])].map((e) => String(e.claim ?? ''));
    const forbidden = hard.flatMap((c) => [...c.matchAll(/forbid:\s*"([^"]+)"/gu)].map((m) => m[1] ?? ''));
    const build = (attempt: number) => ['A', 'B', 'C'].map((v) => ({
      protocol: 'continuum.simulation-proposal.v1', title: `draft ${v}`,
      description: [attempt === 0 ? String(ctx['brief'] ?? '') : '（已按硬约束重生成）', factLine, ...style].join('\n'),
      respectsMemoryIds: envelope.allowedMemoryIds, challengesMemoryIds: [], constraintWarnings: attempt === 0 ? [] : ['regenerated:1'], simulation: true,
    }));
    let concepts = build(0);
    if (forbidden.some((p) => JSON.stringify(concepts).includes(p))) concepts = build(1);
    return JSON.stringify({ protocol: 'continuum.minds-task-reply.v2', taskVariant: envelope.taskVariant, responseNonce: envelope.responseNonce, result: { protocol: 'continuum.simulation-list.v1', concepts } });
  };
  const scoped = {
    async getMind(mindId: string) { return { mindId, isEnabled: true }; },
    async getCognitionBalance(mindId: string) { return { mindId, cognition: 999 }; },
    async ensureConversation(alias: string, mindId: string) { return { conversationId: `cnv-${alias}`, alias, mindId }; },
    async getLatestHistoryFingerprint() { return undefined; },
    async sendMessage(input: { alias: string; messageText: string }) { counter += 1; const rows = sent.get(input.alias) ?? []; rows.push({ messageText: input.messageText, fingerprint: `fp-${String(counter)}` }); sent.set(input.alias, rows); return {}; },
    async waitForReply(): Promise<never> { throw new Error('no sync wait'); },
    async getHistory(alias: string) { return (sent.get(alias) ?? []).flatMap((row, i) => [{ alias, senderType: 1, senderId: OWNER, fingerprint: row.fingerprint, messageText: row.messageText }, { alias, senderType: 0, senderId: MIND, fingerprint: `fr-${String(i)}`, messageText: reply(row.messageText) }]); },
  };
  return { ...scoped, forInvocation: () => scoped };
};

interface Paths { databasePath: string; journalAnchorPath: string; journalPath: string; continuityPath: string }
export const bootstrap = (): Paths => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'continuum-g2-'))); dirs.push(dir);
  mkdirSync(join(dir, 'db'), { recursive: true }); mkdirSync(join(dir, 'anchor'), { recursive: true });
  const paths = { databasePath: join(dir, 'db', 'continuum.sqlite'), journalAnchorPath: join(dir, 'anchor', 'anchor.sqlite'), journalPath: join(dir, 'db', 'challenges.sqlite'), continuityPath: join(dir, 'db', 'continuity.sqlite') };
  const now = '2026-08-27T09:00:00.000Z';
  const seed = ContinuumSQLiteStore.open({ databasePath: paths.databasePath, journalAnchorPath: paths.journalAnchorPath, allowJournalAnchorBootstrap: true });
  seed.recordWorkspaceOperatorBinding({ protocol: 'continuum.workspace-operator-binding.v1', bindingId: id('wob', 4), bindingVersion: 1, workspaceId: WORKSPACE, operatorUserId: OWNER, supersedesBindingId: null, boundAt: now, reason: 'g2 test operator' });
  seed.recordMindsPrincipalBinding({ protocol: 'continuum.minds-principal-binding.v1', bindingId: id('mpb', 5), bindingVersion: 1, workspaceId: WORKSPACE, mindId: MIND, operatorUserId: OWNER, taskAliases: Object.fromEntries(TASKS.map((t) => [t, conversationAlias(WORKSPACE, t)])), permittedOutboundTasks: [...TASKS], introduceAuthorization: { evidenceClass: 'operator_attested', interactionId: null, acknowledgedAt: now, tenetSha256: `sha256:${'d'.repeat(64)}`, tenetSummary: 'test seat' }, protocolVersion: 'continuum.protocol.v1', policyVersion: 'continuum.policy.v1', capabilityManifestVersion: 'continuum.capabilities.v1', supersedesBindingId: null, boundAt: now });
  seed.close();
  return paths;
};

// The Runner stamps settlements with the wall clock; keep the injected clock
// just behind it so derived due times can be crossed with a tick.
export let clockMs = Date.now() - 30_000;
export const tick = (ms = 1_000): void => { clockMs += ms; };
/** Read the injected clock (importing modules must not assign the live binding). */
export const nowMs = (): number => clockMs;
export const start = async (paths: Paths): Promise<string> => {
  const server = createContinuumApiServer({
    databasePath: paths.databasePath, journalAnchorPath: paths.journalAnchorPath, operatorUserId: OWNER, defaultWorkspaceId: WORKSPACE, mindId: MIND, webIndexPath: null,
    studioMode: 'demo', mindsTaskRunnerTransport: stubTransport() as never, mindsTaskPaidAttemptCap: 8, followUpGraceMs: 0, followUpPollMs: 200,
    confirmationChallengeJournalPath: paths.journalPath, continuityStorePath: paths.continuityPath, now: () => new Date(clockMs).toISOString(),
    onRuntimeError: (error) => { console.error('[g2 runtime]', error.message, error.stack?.split('\n').slice(1, 4).join(' | ')); },
  });
  running.push(server);
  return `http://127.0.0.1:${String(await server.start(0))}`;
};
export const stop = async (): Promise<void> => { await running.pop()!.stop(); };
export const ws = (rest: string): string => `/api/workspaces/${encodeURIComponent(WORKSPACE)}${rest}`;
export const post = async (base: string, path: string, body: unknown) => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) }); return { status: r.status, payload: await r.json() as any }; };
export const get = async (base: string, path: string) => { const r = await fetch(`${base}${path}`); return { status: r.status, payload: await r.json() as any }; };

export const seedMemory = async (base: string, seed: { type: string; subject: string; claim: string; scopePath: string }) => {
  const noteBody = { ...seed, note: null };
  const presented = await post(base, ws('/notes/presentation'), noteBody); expect(presented.status).toBe(200);
  const captured = await post(base, ws('/notes'), { ...noteBody, renderedContextSha256: presented.payload.renderedContextSha256 }); expect(captured.status).toBe(200);
  const pending = await get(base, ws('/pending'));
  const c = (pending.payload.pending as any[]).find((m) => m.subject === seed.subject);
  const reviewBody = { memoryId: c.memoryId, expectedVersion: c.version, action: 'APPROVE', rationale: 'g2 seed' };
  const rp = await post(base, ws('/review/presentation'), reviewBody);
  const approved = await post(base, ws('/review'), { ...reviewBody, renderedContextSha256: rp.payload.renderedContextSha256 }); expect(approved.status).toBe(200);
  return String(c.memoryId);
};
export const seedProject = async (base: string) => {
  await seedMemory(base, { type: 'commitment', subject: 'open-task:linkedin_post', claim: 'LinkedIn post', scopePath: LINKEDIN });
  await seedMemory(base, { type: 'commitment', subject: 'open-task:x_thread:after=linkedin_post', claim: 'X thread after LinkedIn', scopePath: X });
  await seedMemory(base, { type: 'project_state', subject: 'project.facts', claim: 'The piece is about a creator continuity experiment.', scopePath: PROJECT });
  tick();
};
export const runTask = async (base: string, scopePath: string): Promise<{ actionId: string; draft: string }> => {
  const cand = await get(base, ws(`/minds-tasks/egress-candidates?scopePath=${encodeURIComponent(scopePath)}`)); expect(cand.status).toBe(200);
  const applied = new Set<string>(cand.payload.governing.applied);
  const keep = (b: any) => !['constraint', 'preference', 'mistake'].includes(b.type) || applied.has(b.memoryId);
  const bind = ({ memoryId, version, scopePath: sp, recordSha256, utf8Bytes }: any) => ({ memoryId, version, scopePath: sp, recordSha256, utf8Bytes });
  const byId = (a: any, b: any) => a.memoryId.localeCompare(b.memoryId);
  const prepared = await post(base, ws('/minds-tasks/prepare'), { taskVariant: 'creation.continue_work', requestId: `req_${crypto.randomUUID()}`, brief: 'continue the piece', scopePath, selectedExactBindings: (cand.payload.exact ?? []).filter(keep).map(bind).sort(byId), selectedParentBindings: (cand.payload.parents ?? []).filter(keep).map(bind).sort(byId) });
  expect(prepared.status).toBe(200);
  const d = prepared.payload;
  const confirmed = await post(base, ws('/minds-tasks/confirm'), { requestId: d.requestId, confirmationToken: d.confirmationToken, prepareRequestSha256: d.prepareRequestSha256, requestSha256: d.requestSha256, payloadSha256: d.payloadSha256, renderedManifestSha256: d.renderedManifestSha256, authorityHead: d.authorityHead });
  expect(confirmed.status).toBe(202);
  const actionId = String(confirmed.payload.actionId);
  for (let i = 0; i < 120; i += 1) { const t = await get(base, ws(`/minds-tasks/${actionId}`)); if (String(t.payload.task?.actionState ?? '').startsWith('settled_')) break; await new Promise((r) => setTimeout(r, 100)); }
  await get(base, ws('/creator-cards')); // runs the continuity pass through the derivation
  await new Promise((r) => setTimeout(r, 400));
  const result = await get(base, ws(`/minds-tasks/${actionId}/result`));
  return { actionId, draft: JSON.stringify(result.payload) };
};

