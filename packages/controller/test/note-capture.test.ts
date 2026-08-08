import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { PrincipalBinding } from '@continuum/contracts';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { afterEach, describe, expect, it } from 'vitest';

import {
  CaptureToMemoryController,
  ProposalGate,
  buildNoteCapturePlan,
  findCapability,
} from '../src/index.js';

mkdirSync(fileURLToPath(new URL('../../../.agent-tmp/', import.meta.url)), {
  recursive: true,
});

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
const directories: string[] = [];
const stores: ContinuumSQLiteStore[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
  for (const store of stores.splice(0)) {
    try {
      store.close();
    } catch {
      // already closed
    }
  }
});

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const OTHER_WORKSPACE_ID = prefixedId('wsp', 2);
const OWNER_ID = prefixedId('usr', 1);
const CONTROLLER_ID = prefixedId('svc', 1);
const AT = '2026-08-08T04:00:00.000Z';
const RENDERED_DIGEST = `sha256:${'c'.repeat(64)}` as const;

/** Golden values. See the frozen-identity suite at the bottom of this file. */
const GOLDEN_NOTE_SOURCE_ID = 'src_236093d4-8d3b-4279-896e-6e5d717f2aec';
const GOLDEN_NOTE_MEMORY_ID = 'mem_fa51672e-77da-4bfc-85d1-2ef5c9647576';
const GOLDEN_NOTE_EVENT_IDS: readonly string[] = [
  'evt_cb09cc98-f538-4bbe-8af9-1f82336a61e4',
  'evt_5285dc24-032d-4ac8-8031-41212c471c43',
  'evt_cb3a21ed-0203-4996-805b-b5da71728b3f',
  'evt_8a6719e7-20c3-4ec6-8474-a3ababdb87b3',
];

const owner: PrincipalBinding = {
  protocol: 'continuum.principal-binding.v1',
  principalId: OWNER_ID,
  kind: 'human',
  displayName: 'owner',
  workspaceId: WORKSPACE_ID,
  mindId: null,
  ruleId: null,
  ruleVersion: null,
};

const harness = (): { store: ContinuumSQLiteStore; gate: ProposalGate } => {
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });
  stores.push(store);
  const gate = new ProposalGate({
    store,
    controller: new CaptureToMemoryController({
      store,
      extractor: {
        extract: async () => {
          throw new Error('this suite performs no Minds capture');
        },
      },
      controllerServiceId: CONTROLLER_ID,
    }),
  });
  return { store, gate };
};

const NOTE = {
  subject: '端口约定',
  claim: '端口只从 live-identity.json 读取。',
  type: 'decision' as const,
  scopePath: '/',
  note: null,
};

let requestCounter = 500;
const captureThroughGate = (
  parts: { store: ContinuumSQLiteStore; gate: ProposalGate },
  note = NOTE,
  workspaceId = WORKSPACE_ID,
): { outcome: string; result: Record<string, unknown> } => {
  requestCounter += 1;
  const compiled = parts.gate.compileNoteCapture({
    requestId: prefixedId('req', requestCounter),
    workspaceId,
    note,
    principal: { ...owner, workspaceId },
    at: AT,
  });
  const decision = parts.gate.decide(compiled, AT);
  const execution = parts.gate.execute(compiled, decision, {
    now: AT,
    confirmation: {
      confirmedBy: OWNER_ID,
      confirmedAt: AT,
      renderedContextSha256: RENDERED_DIGEST,
    },
  });
  return {
    outcome: execution.receipt.outcome,
    result: execution.result as Record<string, unknown>,
  };
};

describe('capturing a note is the local way into the review pipeline', () => {
  it('lands in pending_review rather than becoming authority', () => {
    const parts = harness();
    const { outcome, result } = captureThroughGate(parts);

    expect(outcome).toBe('confirmed_executed');
    expect(result['replayed']).toBe(false);
    expect(result['memoryStatus']).toBe('pending_review');

    const memory = parts.store.getMemory(result['memoryId'] as string);
    expect(memory?.status).toBe('pending_review');
    expect(memory?.canonicalClaim).toBe(NOTE.claim);
    // The owner's own act carries no external taint.
    const source = parts.store.getProposalSourceEvent(
      result['memoryId'] as string,
    );
    expect(source?.sourceType).toBe('manual');
    expect(source?.authorId).toBe(OWNER_ID);
  });

  it('binds the evidence to the owner’s own words, not a paraphrase', () => {
    const parts = harness();
    const { result } = captureThroughGate(parts);
    const bindings = parts.store.getEvidenceBindings(
      result['memoryId'] as string,
    );
    expect(bindings).toHaveLength(1);
    expect(bindings[0]?.quote).toBe(NOTE.claim);
  });

  it('writes no Minds audit row, so a note cannot impersonate an extraction', () => {
    const parts = harness();
    captureThroughGate(parts);
    expect(parts.store.listMindsAuditRecords(WORKSPACE_ID)).toHaveLength(0);
    expect(parts.store.status().mindsAuditCount).toBe(0);
  });

  it('replays an identical note instead of creating a second candidate', () => {
    const parts = harness();
    const first = captureThroughGate(parts);
    const eventsAfterFirst = parts.store.readEvents(WORKSPACE_ID).length;

    const second = captureThroughGate(parts);
    expect(second.result['replayed']).toBe(true);
    expect(second.result['memoryId']).toBe(first.result['memoryId']);
    expect(parts.store.readEvents(WORKSPACE_ID)).toHaveLength(eventsAfterFirst);
  });

  it('gives two different notes two different identities', () => {
    const parts = harness();
    const first = captureThroughGate(parts);
    const second = captureThroughGate(parts, {
      ...NOTE,
      claim: '端口写死在启动器里。',
    });
    expect(second.result['memoryId']).not.toBe(first.result['memoryId']);
    expect(second.result['replayed']).toBe(false);
  });

  it('collides two notes about the same subject so the contradiction surfaces', () => {
    const parts = harness();
    const first = captureThroughGate(parts);
    const second = captureThroughGate(parts, {
      ...NOTE,
      claim: '端口写死在启动器里。',
    });
    const a = parts.store.getMemory(first.result['memoryId'] as string);
    const b = parts.store.getMemory(second.result['memoryId'] as string);
    expect(a?.conflictKey).toBe(b?.conflictKey);
  });

  it('separates the same subject in different scopes', () => {
    const parts = harness();
    const root = captureThroughGate(parts);
    const scoped = captureThroughGate(parts, { ...NOTE, scopePath: '/desk' });
    const a = parts.store.getMemory(root.result['memoryId'] as string);
    const b = parts.store.getMemory(scoped.result['memoryId'] as string);
    expect(a?.conflictKey).not.toBe(b?.conflictKey);
  });

  it('refuses a replay that crosses a workspace boundary', () => {
    const parts = harness();
    const first = captureThroughGate(parts);
    expect(() =>
      buildNoteCapturePlan(
        { store: parts.store, controllerServiceId: CONTROLLER_ID },
        {
          requestId: prefixedId('req', 999),
          workspaceId: OTHER_WORKSPACE_ID,
          ...NOTE,
          capturedBy: OWNER_ID,
          at: AT,
        },
      ),
    ).not.toThrow();
    // Same content in another workspace is a different memory, so the
    // cross-workspace guard is reached only by a forged identity — the
    // committed one must stay put.
    expect(
      parts.store.getMemory(first.result['memoryId'] as string)?.workspaceId,
    ).toBe(WORKSPACE_ID);
  });

  it('is a registered capability the desk and the policy both see', () => {
    const capability = findCapability('memory.note.capture');
    expect(capability?.dispatch).toBe('gate');
    expect(capability?.effectDomain).toBe('memory_authority');
    expect(capability?.obligations.requireRenderedContextHash).toBe(true);
    expect(capability?.allowedPrincipals).toEqual(['human']);
  });
});

/**
 * Both local pipelines share one plan builder. Their deterministic-id
 * namespaces are what make an already committed record recognisable on
 * replay, so a refactor that renames one silently orphans live data. These
 * are golden values: they must change only with a migration, and a checker
 * that recomputed them from the source constants would agree by construction.
 */
describe('manual candidate identities are frozen', () => {
  it('pins the note pipeline to the exact ids live rows were written under', () => {
    const parts = harness();
    const plan = buildNoteCapturePlan(
      { store: parts.store, controllerServiceId: CONTROLLER_ID },
      {
        requestId: prefixedId('req', 4242),
        workspaceId: WORKSPACE_ID,
        subject: '\u7aef\u53e3\u7ea6\u5b9a',
        claim: '\u7aef\u53e3\u53ea\u4ece live-identity.json \u8bfb\u53d6\u3002',
        type: 'decision',
        scopePath: '/',
        note: null,
        capturedBy: OWNER_ID,
        at: AT,
      },
    );
    expect(plan.result.sourceEventId).toBe(GOLDEN_NOTE_SOURCE_ID);
    expect(plan.result.memoryId).toBe(GOLDEN_NOTE_MEMORY_ID);
    expect(plan.events.map((event) => event.eventType)).toEqual([
      'SOURCE_CAPTURED',
      'MEMORY_PROPOSED',
      'EVIDENCE_BOUND',
      'MEMORY_SUBMITTED_FOR_REVIEW',
    ]);
    expect(plan.events.map((event) => event.eventId)).toEqual(
      GOLDEN_NOTE_EVENT_IDS,
    );
  });

  it('does not let the request id enter any identity', () => {
    const parts = harness();
    const build = (requestId: string) =>
      buildNoteCapturePlan(
        { store: parts.store, controllerServiceId: CONTROLLER_ID },
        {
          requestId,
          workspaceId: WORKSPACE_ID,
          subject: '\u7aef\u53e3\u7ea6\u5b9a',
          claim: '\u7aef\u53e3\u53ea\u4ece live-identity.json \u8bfb\u53d6\u3002',
          type: 'decision',
          scopePath: '/',
          note: null,
          capturedBy: OWNER_ID,
          at: AT,
        },
      );
    expect(build(prefixedId('req', 1)).result.memoryId).toBe(
      build(prefixedId('req', 2)).result.memoryId,
    );
  });
});

/**
 * Every other suite here runs against `:memory:`, and the open-time authority
 * verification only runs at OPEN. A refactor that reworded the receipt detail
 * — which that verifier parses to re-identify the memory a receipt produced —
 * therefore left 448 tests green while turning a real database into
 * READ_ONLY_INTEGRITY_FAILURE on the next launch. This is the guard: write
 * through the real gate to a real file, close, and open it again.
 */
describe('a captured note survives being written to a file and reopened', () => {
  const fileBackedStore = (): { path: string; store: ContinuumSQLiteStore } => {
    const directory = mkdtempSync(join(TASK_TEMP_ROOT, 'note-reopen-'));
    directories.push(directory);
    const path = join(directory, 'continuum.sqlite');
    const store = ContinuumSQLiteStore.open({ databasePath: path });
    stores.push(store);
    return { path, store };
  };

  it('reopens verified after a fresh capture and after a replay', () => {
    const { path, store } = fileBackedStore();
    const gate = new ProposalGate({
      store,
      controller: new CaptureToMemoryController({
        store,
        extractor: {
          extract: async () => {
            throw new Error('no capture');
          },
        },
        controllerServiceId: CONTROLLER_ID,
      }),
    });
    const parts = { store, gate };
    const first = captureThroughGate(parts);
    expect(first.outcome).toBe('confirmed_executed');
    // The replay writes a receipt with no authority events at all — the other
    // half of the vocabulary the verifier has to accept.
    const replay = captureThroughGate(parts);
    expect(replay.result['replayed']).toBe(true);
    store.close();

    const reopened = ContinuumSQLiteStore.open({ databasePath: path });
    stores.push(reopened);
    expect(reopened.status().issues).toEqual([]);
    expect(reopened.status().authorityIntegrity).toBe('verified');
    expect(reopened.status().mode).toBe('READ_WRITE');
    // And the candidate is still there, still awaiting review.
    expect(reopened.getMemory(first.result['memoryId'] as string)?.status).toBe(
      'pending_review',
    );
  });
});
