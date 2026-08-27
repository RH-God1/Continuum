/**
 * Durable confirmation challenges (Phase E2.3, Moon 2026-08-27).
 *
 * Until now every pending confirmation (a prepared, not-yet-confirmed Minds
 * task — human or autonomously prepared) lived only in the API process. A
 * restart silently discarded it: the owner's next Confirm met
 * `CONFIRMATION_CHALLENGE_GONE` with no record that anything had been
 * pending. This journal makes pending confirmations survive a restart,
 * keeps their TTL, and records every outcome.
 *
 * Shape, deliberately:
 *   - ONE new table, `confirmation_challenge_events`, append-only: rows are
 *     only ever inserted (`issued`, then exactly one of `consumed`,
 *     `discarded`, `expired`). No UPDATE, no DELETE, no ALTER.
 *   - In its OWN SQLite file next to the authority database, never inside
 *     it: the existing ledger schema (v14, Anchor-checkpointed) is not
 *     modified, and bearer secrets with a 10-minute TTL do not enter the
 *     append-only authority. Moon may later rule to move it (roadmap).
 *   - The live set is DERIVED on open: `issued` rows with no terminal row
 *     and an unexpired `expires_at_ms`; expired-but-unterminated rows get an
 *     `expired` row appended at that moment (lazy TTL), so the ledger
 *     always explains why a challenge is no longer live.
 *   - The file is created 0600; it holds confirmation tokens and response
 *     nonces, which is why it stays local and short-lived.
 */
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const CONFIRMATION_CHALLENGE_JOURNAL_PROTOCOL =
  'continuum.confirmation-challenge-journal.v1';

export type ChallengeTerminalKind = 'consumed' | 'discarded' | 'expired';

export interface JournaledChallenge {
  readonly workspaceId: string;
  readonly requestId: string;
  readonly confirmationToken: string;
  readonly expiresAtMs: number;
  /** The full in-process challenge minus derived fields; JSON, opaque here. */
  readonly record: Record<string, unknown>;
}

interface Row {
  readonly workspace_id: string;
  readonly request_id: string;
  readonly confirmation_token: string;
  readonly expires_at_ms: number;
  readonly record_json: string;
}

const DDL = `
CREATE TABLE IF NOT EXISTS confirmation_challenge_events (
  event_sequence INTEGER PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  confirmation_token TEXT NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('issued','consumed','discarded','expired')),
  expires_at_ms INTEGER NOT NULL,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS confirmation_challenge_request
  ON confirmation_challenge_events (workspace_id, request_id, event_sequence);
`;

export class ConfirmationChallengeJournal {
  readonly #database: DatabaseSync;
  readonly #path: string;
  readonly #nowIso: () => string;

  private constructor(database: DatabaseSync, path: string, nowIso: () => string) {
    this.#database = database;
    this.#path = path;
    this.#nowIso = nowIso;
  }

  static open(path: string, options: { readonly nowIso?: () => string } = {}): ConfirmationChallengeJournal {
    mkdirSync(dirname(path), { recursive: true });
    const fresh = !existsSync(path);
    const database = new DatabaseSync(path);
    if (fresh) chmodSync(path, 0o600);
    database.exec(DDL);
    return new ConfirmationChallengeJournal(
      database,
      path,
      options.nowIso ?? (() => new Date().toISOString()),
    );
  }

  get path(): string {
    return this.#path;
  }

  appendIssued(challenge: JournaledChallenge): void {
    this.#append(challenge, 'issued');
  }

  appendTerminal(
    challenge: Pick<JournaledChallenge, 'workspaceId' | 'requestId' | 'confirmationToken' | 'expiresAtMs'>,
    kind: ChallengeTerminalKind,
  ): void {
    this.#append({ ...challenge, record: { outcome: kind } }, kind);
  }

  /**
   * Live challenges at `nowMs`: issued, not terminated, not expired. Expired
   * unterminated rows receive their `expired` row here so the ledger stays
   * explanatory; they are not returned.
   */
  loadLive(nowMs: number): readonly JournaledChallenge[] {
    const rows = this.#database
      .prepare(
        `SELECT issued.workspace_id, issued.request_id, issued.confirmation_token,
                issued.expires_at_ms, issued.record_json
         FROM confirmation_challenge_events AS issued
         WHERE issued.event_kind = 'issued'
           AND NOT EXISTS (
             SELECT 1 FROM confirmation_challenge_events AS later
             WHERE later.workspace_id = issued.workspace_id
               AND later.request_id = issued.request_id
               AND later.confirmation_token = issued.confirmation_token
               AND later.event_kind <> 'issued'
               AND later.event_sequence > issued.event_sequence
           )
         ORDER BY issued.event_sequence`,
      )
      .all() as unknown as Row[];
    const live: JournaledChallenge[] = [];
    for (const row of rows) {
      const challenge: JournaledChallenge = {
        workspaceId: row.workspace_id,
        requestId: row.request_id,
        confirmationToken: row.confirmation_token,
        expiresAtMs: Number(row.expires_at_ms),
        record: JSON.parse(row.record_json) as Record<string, unknown>,
      };
      if (challenge.expiresAtMs < nowMs) {
        this.appendTerminal(challenge, 'expired');
        continue;
      }
      live.push(challenge);
    }
    return Object.freeze(live);
  }

  /** Row count per kind — evidence for the append-only property. */
  counts(): Readonly<Record<'issued' | ChallengeTerminalKind, number>> {
    const rows = this.#database
      .prepare(
        `SELECT event_kind, COUNT(*) AS n FROM confirmation_challenge_events GROUP BY event_kind`,
      )
      .all() as unknown as { event_kind: string; n: number }[];
    const counts = { issued: 0, consumed: 0, discarded: 0, expired: 0 };
    for (const row of rows) {
      if (row.event_kind in counts) counts[row.event_kind as keyof typeof counts] = Number(row.n);
    }
    return Object.freeze(counts);
  }

  close(): void {
    this.#database.close();
  }

  #append(challenge: JournaledChallenge, kind: 'issued' | ChallengeTerminalKind): void {
    this.#database
      .prepare(
        `INSERT INTO confirmation_challenge_events
           (workspace_id, request_id, confirmation_token, event_kind, expires_at_ms, record_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        challenge.workspaceId,
        challenge.requestId,
        challenge.confirmationToken,
        kind,
        challenge.expiresAtMs,
        JSON.stringify(challenge.record),
        this.#nowIso(),
      );
  }
}
