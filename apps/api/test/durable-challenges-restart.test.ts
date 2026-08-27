import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { conversationAlias } from '@continuum/minds-adapter';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { ConfirmationChallengeJournal } from '../src/challenge-journal.js';
import { createContinuumApiServer, type ContinuumApiServer } from '../src/index.js';

/**
 * E2.3 — stub-lane restart proof. A pending confirmation prepared by process
 * A is confirmed after a FULL STOP and a fresh process B on the same
 * authority pair + challenge journal; the task then settles through the
 * in-process simulated transport (zero spend). Expiry and discard survive
 * the restart too. Nothing in the authority schema changes.
 */
const id = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const OWNER = id('usr', 1);
const WORKSPACE = id('wsp', 1);
const MIND = '00000000-0000-4000-8000-000000000d03';
const PROJECT_SCOPE = '/creator/hong-kong-notes';
const LINKEDIN_SCOPE = `${PROJECT_SCOPE}/tasks/linkedin_post`;
const TASKS = ['capture', 'conversation', 'creation', 'explanation', 'followup', 'probe'] as const;

const running: ContinuumApiServer[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The dev lane's in-process simulated transport, reduced to what a settle needs. */
const stubTransport = () => {
  const sent = new Map<string, { messageText: string; fingerprint: string }[]>();
  let counter = 0;
  const scoped = {
    async getMind(mindId: string) {
      return { mindId, isEnabled: true };
    },
    async getCognitionBalance(mindId: string) {
      return { mindId, cognition: 999 };
    },
    async ensureConversation(alias: string, mindId: string) {
      return { conversationId: `cnv-test-${alias}`, alias, mindId };
    },
    async getLatestHistoryFingerprint() {
      return undefined;
    },
    async sendMessage(input: { readonly alias: string; readonly messageText: string }) {
      counter += 1;
      const rows = sent.get(input.alias) ?? [];
      rows.push({ messageText: input.messageText, fingerprint: `fp-sent-${String(counter)}` });
      sent.set(input.alias, rows);
      return {};
    },
    async waitForReply(): Promise<never> {
      throw new Error('Runner must not use the synchronous wait surface');
    },
    async getHistory(alias: string) {
      return (sent.get(alias) ?? []).flatMap((row, index) => {
        const envelope = JSON.parse(row.messageText) as { taskVariant: string; responseNonce: string; allowedMemoryIds: string[] };
        return [
          { alias, senderType: 1, senderId: OWNER, fingerprint: row.fingerprint, messageText: row.messageText },
          {
            alias,
            senderType: 0,
            senderId: MIND,
            fingerprint: `fp-reply-${String(index + 1)}`,
            messageText: JSON.stringify({
              protocol: 'continuum.minds-task-reply.v2',
              taskVariant: envelope.taskVariant,
              responseNonce: envelope.responseNonce,
              result: {
                protocol: 'continuum.simulation-list.v1',
                // The simulation-list contract carries three drafts, like the dev lane.
                concepts: ['A', 'B', 'C'].map((variant) => ({
                  protocol: 'continuum.simulation-proposal.v1',
                  title: `restart proof draft ${variant}`,
                  description: `settled after a full stop and restart (simulated, ${variant})`,
                  respectsMemoryIds: envelope.allowedMemoryIds,
                  challengesMemoryIds: [],
                  constraintWarnings: [],
                  simulation: true,
                })),
              },
            }),
          },
        ];
      });
    },
  };
  return { ...scoped, forInvocation: () => scoped };
};

const bootstrapAuthority = (dir: string): { databasePath: string; journalAnchorPath: string; journalPath: string } => {
  mkdirSync(join(dir, 'db'), { recursive: true });
  mkdirSync(join(dir, 'anchor'), { recursive: true });
  const databasePath = join(dir, 'db', 'continuum.sqlite');
  const journalAnchorPath = join(dir, 'anchor', 'continuum-anchor.sqlite');
  const journalPath = join(dir, 'db', 'continuum-challenges.sqlite');
  const now = '2026-08-27T09:00:00.000Z';
  const seed = ContinuumSQLiteStore.open({ databasePath, journalAnchorPath, allowJournalAnchorBootstrap: true });
  seed.recordWorkspaceOperatorBinding({
    protocol: 'continuum.workspace-operator-binding.v1',
    bindingId: id('wob', 4),
    bindingVersion: 1,
    workspaceId: WORKSPACE,
    operatorUserId: OWNER,
    supersedesBindingId: null,
    boundAt: now,
    reason: 'restart proof operator (test fixture, zero spend)',
  });
  seed.recordMindsPrincipalBinding({
    protocol: 'continuum.minds-principal-binding.v1',
    bindingId: id('mpb', 5),
    bindingVersion: 1,
    workspaceId: WORKSPACE,
    mindId: MIND,
    operatorUserId: OWNER,
    taskAliases: Object.fromEntries(TASKS.map((task) => [task, conversationAlias(WORKSPACE, task)])),
    permittedOutboundTasks: [...TASKS],
    introduceAuthorization: {
      evidenceClass: 'operator_attested',
      interactionId: null,
      acknowledgedAt: now,
      tenetSha256: `sha256:${'d'.repeat(64)}`,
      tenetSummary: 'test simulated seat; every reply is simulated',
    },
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    capabilityManifestVersion: 'continuum.capabilities.v1',
    supersedesBindingId: null,
    boundAt: now,
  });
  seed.close();
  return { databasePath, journalAnchorPath, journalPath };
};

let clockMs = Date.parse('2026-08-27T09:05:00.000Z');
const start = async (
  paths: { databasePath: string; journalAnchorPath: string; journalPath: string },
): Promise<string> => {
  const server = createContinuumApiServer({
    databasePath: paths.databasePath,
    journalAnchorPath: paths.journalAnchorPath,
    operatorUserId: OWNER,
    defaultWorkspaceId: WORKSPACE,
    mindId: MIND,
    webIndexPath: null,
    studioMode: 'demo',
    mindsTaskRunnerTransport: stubTransport() as never,
    mindsTaskPaidAttemptCap: 8,
    followUpPollMs: 60_000,
    confirmationChallengeJournalPath: paths.journalPath,
    now: () => new Date(clockMs).toISOString(),
  });
  running.push(server);
  const port = await server.start(0);
  return `http://127.0.0.1:${String(port)}`;
};

const ws = (rest: string): string => `/api/workspaces/${encodeURIComponent(WORKSPACE)}${rest}`;
const post = async (base: string, path: string, body: unknown): Promise<{ status: number; payload: any }> => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body),
  });
  return { status: response.status, payload: await response.json() };
};
const get = async (base: string, path: string): Promise<{ status: number; payload: any }> => {
  const response = await fetch(`${base}${path}`);
  return { status: response.status, payload: await response.json() };
};

const seedMemory = async (base: string, seed: { type: string; subject: string; claim: string; scopePath: string }): Promise<void> => {
  const noteBody = { ...seed, note: null };
  const presented = await post(base, ws('/notes/presentation'), noteBody);
  expect(presented.status).toBe(200);
  const captured = await post(base, ws('/notes'), { ...noteBody, renderedContextSha256: presented.payload.renderedContextSha256 });
  expect(captured.status).toBe(200);
  const pending = await get(base, ws('/pending'));
  const candidate = (pending.payload.pending as any[]).find((memory) => memory.subject === seed.subject);
  const reviewBody = { memoryId: candidate.memoryId, expectedVersion: candidate.version, action: 'APPROVE', rationale: 'restart proof seed' };
  const reviewPresented = await post(base, ws('/review/presentation'), reviewBody);
  const approved = await post(base, ws('/review'), { ...reviewBody, renderedContextSha256: reviewPresented.payload.renderedContextSha256 });
  expect(approved.status).toBe(200);
};

const prepare = async (base: string): Promise<any> => {
  const candidates = await get(base, ws(`/minds-tasks/egress-candidates?scopePath=${encodeURIComponent(LINKEDIN_SCOPE)}`));
  expect(candidates.status).toBe(200);
  const binding = ({ memoryId, version, scopePath, recordSha256, utf8Bytes }: any) => ({ memoryId, version, scopePath, recordSha256, utf8Bytes });
  const byId = (a: any, b: any) => a.memoryId.localeCompare(b.memoryId);
  const prepared = await post(base, ws('/minds-tasks/prepare'), {
    taskVariant: 'creation.continue_work',
    requestId: `req_${crypto.randomUUID()}`,
    brief: 'restart proof',
    scopePath: LINKEDIN_SCOPE,
    selectedExactBindings: (candidates.payload.exact ?? []).map(binding).sort(byId),
    selectedParentBindings: (candidates.payload.parents ?? []).map(binding).sort(byId),
  });
  expect(prepared.status).toBe(200);
  return prepared.payload;
};

const confirmBody = (dto: any) => ({
  requestId: dto.requestId,
  confirmationToken: dto.confirmationToken,
  prepareRequestSha256: dto.prepareRequestSha256,
  requestSha256: dto.requestSha256,
  payloadSha256: dto.payloadSha256,
  renderedManifestSha256: dto.renderedManifestSha256,
  authorityHead: dto.authorityHead,
});

const settledState = async (base: string, actionId: string): Promise<string> => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const task = await get(base, ws(`/minds-tasks/${actionId}`));
    const state = String(task.payload.task?.actionState ?? task.payload.actionState ?? '');
    if (state.startsWith('settled_')) return state;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return 'timeout';
};

describe('durable confirmation challenges across a full stop and restart (E2.3, stub lane)', () => {
  it('confirms in process B a challenge prepared in process A, then settles it — zero spend', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'continuum-durable-challenges-')));
    dirs.push(dir);
    const paths = bootstrapAuthority(dir);

    const a = await start(paths);
    await seedMemory(a, { type: 'commitment', subject: 'open-task:linkedin_post', claim: 'LinkedIn post', scopePath: LINKEDIN_SCOPE });
    await seedMemory(a, { type: 'preference', subject: 'voice.style', claim: 'first person, no hype', scopePath: PROJECT_SCOPE });
    clockMs += 1_000; // eligibility is evaluated strictly after a memory's approval instant
    const dto = await prepare(a);
    expect((await get(a, '/api/health')).payload.pendingConfirms).toBe(1);
    // FULL STOP of process A — before E2.3 this was where the pending
    // confirmation silently vanished.
    await running.pop()!.stop();
    const journal = ConfirmationChallengeJournal.open(paths.journalPath);
    expect(journal.counts()).toEqual({ issued: 1, consumed: 0, discarded: 0, expired: 0 });
    journal.close();

    clockMs += 60_000; // one minute later, well inside the 10-minute TTL
    const b = await start(paths);
    expect((await get(b, '/api/health')).payload.pendingConfirms).toBe(1);
    const confirmed = await post(b, ws('/minds-tasks/confirm'), confirmBody(dto));
    expect(confirmed.status).toBe(202);
    expect(confirmed.payload.disposition).toBe('committed');
    expect(await settledState(b, confirmed.payload.actionId)).toBe('settled_succeeded');
    expect((await get(b, '/api/health')).payload.pendingConfirms).toBe(0);
    const again = await post(b, ws('/minds-tasks/confirm'), confirmBody(dto));
    expect(again.payload.disposition).toBe('already_committed');
    await running.pop()!.stop();
    const after = ConfirmationChallengeJournal.open(paths.journalPath);
    expect(after.counts()).toEqual({ issued: 1, consumed: 1, discarded: 0, expired: 0 });
    after.close();
  });

  it('expires a journaled challenge across a restart instead of reviving it, and keeps a discard', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'continuum-durable-challenges-')));
    dirs.push(dir);
    const paths = bootstrapAuthority(dir);
    const a = await start(paths);
    await seedMemory(a, { type: 'commitment', subject: 'open-task:linkedin_post', claim: 'LinkedIn post', scopePath: LINKEDIN_SCOPE });
    clockMs += 1_000;
    const expiring = await prepare(a);
    const discarded = await prepare(a);
    const released = await post(a, ws('/minds-tasks/discard'), { requestId: discarded.requestId });
    expect(released.payload.disposition).toBe('discarded');
    await running.pop()!.stop();

    clockMs += 11 * 60_000; // past the 10-minute TTL
    const b = await start(paths);
    expect((await get(b, '/api/health')).payload.pendingConfirms).toBe(0);
    const expired = await post(b, ws('/minds-tasks/confirm'), confirmBody(expiring));
    expect(expired.status).toBe(410);
    const gone = await post(b, ws('/minds-tasks/confirm'), confirmBody(discarded));
    expect(gone.status).toBe(410);
    await running.pop()!.stop();
    const journal = ConfirmationChallengeJournal.open(paths.journalPath);
    expect(journal.counts()).toEqual({ issued: 2, consumed: 0, discarded: 1, expired: 1 });
    journal.close();
  });
});
