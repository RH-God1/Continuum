import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it } from 'vitest';

import { ConfirmationChallengeJournal } from '../src/challenge-journal.js';

/**
 * E2.3 — the durable confirmation-challenge journal: one append-only table in
 * its own file; the live set is derived; TTL is honoured across a re-open;
 * every outcome is a row.
 */
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const freshPath = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'continuum-challenge-journal-'));
  dirs.push(dir);
  return join(dir, 'nested', 'continuum-challenges.sqlite');
};

const challenge = (n: number, expiresAtMs: number) => ({
  workspaceId: 'wsp_00000000-0000-4000-8000-000000000001',
  requestId: `req_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  confirmationToken: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  expiresAtMs,
  record: { request: { requestId: `req_${String(n)}` }, preview: { n } },
});

describe('ConfirmationChallengeJournal (E2.3)', () => {
  it('creates its own 0600 file with exactly one table and never rewrites rows', () => {
    const path = freshPath();
    const journal = ConfirmationChallengeJournal.open(path, { nowIso: () => '2026-08-27T09:00:00.000Z' });
    expect(statSync(path).mode & 0o777).toBe(0o600);
    journal.appendIssued(challenge(1, 2_000));
    journal.appendTerminal(challenge(1, 2_000), 'consumed');
    journal.close();
    const raw = new DatabaseSync(path);
    const tables = raw.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name`).all() as { name: string }[];
    expect(tables.map((t) => t.name)).toEqual(['confirmation_challenge_events']);
    const rows = raw.prepare(`SELECT event_kind FROM confirmation_challenge_events ORDER BY event_sequence`).all() as { event_kind: string }[];
    expect(rows.map((r) => r.event_kind)).toEqual(['issued', 'consumed']);
    raw.close();
    const source = readFileSync(new URL('../src/challenge-journal.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/\b(UPDATE\s+\w+\s+SET|DELETE\s+FROM|ALTER\s+TABLE|DROP\s+(TABLE|INDEX))\b/u);
  });

  it('derives the live set across a re-open: consumed and discarded are gone, unexpired survive', () => {
    const path = freshPath();
    const first = ConfirmationChallengeJournal.open(path);
    first.appendIssued(challenge(1, 10_000));
    first.appendIssued(challenge(2, 10_000));
    first.appendIssued(challenge(3, 10_000));
    first.appendTerminal(challenge(1, 10_000), 'consumed');
    first.appendTerminal(challenge(3, 10_000), 'discarded');
    first.close();
    const second = ConfirmationChallengeJournal.open(path);
    const live = second.loadLive(5_000);
    expect(live.map((c) => c.requestId)).toEqual([challenge(2, 0).requestId]);
    expect(live[0]?.record).toEqual(challenge(2, 0).record);
    expect(second.counts()).toEqual({ issued: 3, consumed: 1, discarded: 1, expired: 0 });
    second.close();
  });

  it('honours the TTL on load and records the expiry as a row instead of forgetting it', () => {
    const path = freshPath();
    const journal = ConfirmationChallengeJournal.open(path);
    journal.appendIssued(challenge(4, 1_000));
    journal.appendIssued(challenge(5, 100_000));
    expect(journal.loadLive(50_000).map((c) => c.requestId)).toEqual([challenge(5, 0).requestId]);
    expect(journal.counts()).toEqual({ issued: 2, consumed: 0, discarded: 0, expired: 1 });
    // A second load does not append a second expiry row.
    journal.loadLive(60_000);
    expect(journal.counts().expired).toBe(1);
    journal.close();
  });
});
