/**
 * Continuity store (Phase G2) — the four objects' durable, append-only home:
 * Constraint metadata (constraints themselves are memory records), Proposal,
 * Authorization, Outcome, plus Abstention records. Its own SQLite file next
 * to the authority database (E2.3 / MD-8 pattern): the v14 authority schema
 * is untouched, and every row here is derived from or points at authority
 * records. Rows are only inserted; object state is the fold of its event
 * rows (`kind`), never an UPDATE.
 *
 * INV-1 lives in the shape: `listActiveAuthorizations` is the only read the
 * validator may consult for autonomy; constraint metadata and outcomes are
 * separate tables with separate accessors.
 */
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { ConstraintSource, Resolution } from './resolver.js';

export const CONTINUITY_STORE_PROTOCOL = 'continuum.continuity-store.v1';

export interface ConstraintMetaRecord {
  readonly memoryId: string;
  readonly workspaceId: string;
  readonly source: ConstraintSource;
  readonly classHint: 'hard' | 'soft';
  readonly correctionOrdinal: number;
  readonly note: string | null;
  readonly createdAt: string;
}

export interface OutcomeRecord {
  readonly outcomeId: string;
  readonly workspaceId: string;
  readonly actionId: string;
  readonly requestId: string;
  readonly scopePath: string;
  readonly status: 'ok' | 'blocked';
  readonly reason: string | null;
  readonly resolution: Resolution | null;
  readonly violations: readonly { readonly memoryId: string; readonly phrase: string; readonly where: string }[];
  readonly regenerated: number;
  readonly settledAt: string;
  readonly createdAt: string;
}

export type ProposalStatus = 'pending' | 'approved' | 'declined' | 'expired' | 'abstained' | 'executed';

export interface ProposalRecord {
  readonly proposalId: string;
  readonly workspaceId: string;
  readonly trigger: { readonly settledOutcomeRef: string; readonly scopePath: string };
  readonly proposedAction: { readonly capabilityId: string; readonly scopePath: string; readonly platform: string; readonly class: 'prepare' | 'send' };
  readonly whyThis: string;
  readonly whyNow: string;
  readonly reliesOn: readonly string[];
  readonly worthAttentionBecause: string;
  readonly expectedCost: { readonly spend: 0; readonly attentionItems: 1 };
  readonly proposedTime: string;
  readonly status: ProposalStatus;
  readonly authorizationRef: string | null;
  readonly decision: { readonly at: string; readonly reason: string | null; readonly by: string } | null;
  readonly validation: { readonly verdict: 'auto_approved' | 'human_required' | 'rejected'; readonly reasons: readonly string[] } | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AbstentionRecord {
  readonly abstentionId: string;
  readonly workspaceId: string;
  readonly trigger: { readonly settledOutcomeRef: string; readonly scopePath: string };
  readonly reason: 'not_worthy' | 'suppressing_constraint' | 'attention_budget_exhausted' | 'already_proposed' | 'no_candidate';
  readonly detail: string;
  readonly suppressingConstraintRef: string | null;
  readonly createdAt: string;
}

export interface AuthorizationRecord {
  readonly authorizationId: string;
  readonly workspaceId: string;
  readonly scopePath: string;
  readonly class: 'prepare' | 'send';
  readonly grantedBy: string;
  readonly expiresAt: string;
  readonly limits: { readonly maxUses: number | null; readonly maxPerDay: number | null };
  readonly backing: { readonly grantId: string | null; readonly actionRequestIds: readonly string[] };
  readonly status: 'active' | 'revoked' | 'expired';
  readonly revokedAt: string | null;
  readonly createdAt: string;
}

const DDL = `
CREATE TABLE IF NOT EXISTS constraint_meta (
  seq INTEGER PRIMARY KEY, memory_id TEXT NOT NULL, workspace_id TEXT NOT NULL,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)), created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS outcomes (
  seq INTEGER PRIMARY KEY, outcome_id TEXT NOT NULL UNIQUE, workspace_id TEXT NOT NULL, action_id TEXT NOT NULL UNIQUE,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)), created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS resolutions (
  seq INTEGER PRIMARY KEY, workspace_id TEXT NOT NULL, request_id TEXT NOT NULL,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)), created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS proposal_events (
  seq INTEGER PRIMARY KEY, proposal_id TEXT NOT NULL, workspace_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('issued','approved','declined','expired','executed')),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)), created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS abstentions (
  seq INTEGER PRIMARY KEY, abstention_id TEXT NOT NULL UNIQUE, workspace_id TEXT NOT NULL,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)), created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS authorization_events (
  seq INTEGER PRIMARY KEY, authorization_id TEXT NOT NULL, workspace_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('granted','revoked','expired')),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)), created_at TEXT NOT NULL
) STRICT;
`;

interface Row { readonly record_json: string; readonly kind?: string }

export class ContinuityStore {
  readonly #db: DatabaseSync;
  readonly #nowIso: () => string;
  readonly path: string;

  private constructor(db: DatabaseSync, path: string, nowIso: () => string) {
    this.#db = db; this.path = path; this.#nowIso = nowIso;
  }

  static open(path: string, options: { readonly nowIso?: () => string } = {}): ContinuityStore {
    mkdirSync(dirname(path), { recursive: true });
    const fresh = !existsSync(path);
    const db = new DatabaseSync(path);
    if (fresh) chmodSync(path, 0o600);
    db.exec(DDL);
    return new ContinuityStore(db, path, options.nowIso ?? (() => new Date().toISOString()));
  }

  close(): void { this.#db.close(); }

  // ---- constraint metadata (Constraint = memory record; this is its provenance) ----
  recordConstraintMeta(meta: Omit<ConstraintMetaRecord, 'createdAt' | 'correctionOrdinal'>): ConstraintMetaRecord {
    const ordinal = this.listConstraintMeta(meta.workspaceId).length + 1;
    const record: ConstraintMetaRecord = { ...meta, correctionOrdinal: ordinal, createdAt: this.#nowIso() };
    this.#db.prepare(`INSERT INTO constraint_meta (memory_id, workspace_id, record_json, created_at) VALUES (?, ?, ?, ?)`)
      .run(record.memoryId, record.workspaceId, JSON.stringify(record), record.createdAt);
    return record;
  }

  listConstraintMeta(workspaceId: string): readonly ConstraintMetaRecord[] {
    const rows = this.#db.prepare(`SELECT record_json FROM constraint_meta WHERE workspace_id = ? ORDER BY seq`).all(workspaceId) as unknown as Row[];
    return Object.freeze(rows.map((row) => JSON.parse(row.record_json) as ConstraintMetaRecord));
  }

  // ---- resolutions (at prepare time) and outcomes (at settlement) ----
  recordResolution(workspaceId: string, requestId: string, resolution: Resolution): void {
    this.#db.prepare(`INSERT INTO resolutions (workspace_id, request_id, record_json, created_at) VALUES (?, ?, ?, ?)`)
      .run(workspaceId, requestId, JSON.stringify(resolution), this.#nowIso());
  }

  getResolution(workspaceId: string, requestId: string): Resolution | null {
    const row = this.#db.prepare(`SELECT record_json FROM resolutions WHERE workspace_id = ? AND request_id = ? ORDER BY seq DESC LIMIT 1`).get(workspaceId, requestId) as unknown as Row | undefined;
    return row === undefined ? null : (JSON.parse(row.record_json) as Resolution);
  }

  recordOutcome(outcome: Omit<OutcomeRecord, 'createdAt'>): OutcomeRecord {
    const record: OutcomeRecord = { ...outcome, createdAt: this.#nowIso() };
    this.#db.prepare(`INSERT INTO outcomes (outcome_id, workspace_id, action_id, record_json, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(record.outcomeId, record.workspaceId, record.actionId, JSON.stringify(record), record.createdAt);
    return record;
  }

  getOutcomeByAction(workspaceId: string, actionId: string): OutcomeRecord | null {
    const row = this.#db.prepare(`SELECT record_json FROM outcomes WHERE workspace_id = ? AND action_id = ?`).get(workspaceId, actionId) as unknown as Row | undefined;
    return row === undefined ? null : (JSON.parse(row.record_json) as OutcomeRecord);
  }

  listOutcomes(workspaceId: string): readonly OutcomeRecord[] {
    const rows = this.#db.prepare(`SELECT record_json FROM outcomes WHERE workspace_id = ? ORDER BY seq DESC`).all(workspaceId) as unknown as Row[];
    return Object.freeze(rows.map((row) => JSON.parse(row.record_json) as OutcomeRecord));
  }

  // ---- proposals (event-folded) ----
  #appendProposal(kind: 'issued' | 'approved' | 'declined' | 'expired' | 'executed', record: ProposalRecord): void {
    this.#db.prepare(`INSERT INTO proposal_events (proposal_id, workspace_id, kind, record_json, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(record.proposalId, record.workspaceId, kind, JSON.stringify(record), record.updatedAt);
  }

  issueProposal(proposal: Omit<ProposalRecord, 'status' | 'decision' | 'createdAt' | 'updatedAt'> & { readonly status?: ProposalStatus }): ProposalRecord {
    const now = this.#nowIso();
    const record: ProposalRecord = { ...proposal, status: proposal.status ?? 'pending', decision: null, createdAt: now, updatedAt: now };
    this.#appendProposal('issued', record);
    return record;
  }

  transitionProposal(
    workspaceId: string,
    proposalId: string,
    kind: 'approved' | 'declined' | 'expired' | 'executed',
    patch: { readonly reason?: string | null; readonly by: string; readonly authorizationRef?: string | null; readonly validation?: ProposalRecord['validation'] },
  ): ProposalRecord | null {
    const current = this.getProposal(workspaceId, proposalId);
    if (current === null) return null;
    const now = this.#nowIso();
    const status: ProposalStatus = kind === 'approved' ? 'approved' : kind === 'declined' ? 'declined' : kind === 'expired' ? 'expired' : 'executed';
    const record: ProposalRecord = {
      ...current,
      status,
      authorizationRef: patch.authorizationRef ?? current.authorizationRef,
      validation: patch.validation ?? current.validation,
      decision: { at: now, reason: patch.reason ?? null, by: patch.by },
      updatedAt: now,
    };
    this.#appendProposal(kind, record);
    return record;
  }

  getProposal(workspaceId: string, proposalId: string): ProposalRecord | null {
    const row = this.#db.prepare(`SELECT record_json FROM proposal_events WHERE workspace_id = ? AND proposal_id = ? ORDER BY seq DESC LIMIT 1`).get(workspaceId, proposalId) as unknown as Row | undefined;
    return row === undefined ? null : (JSON.parse(row.record_json) as ProposalRecord);
  }

  listProposals(workspaceId: string): readonly ProposalRecord[] {
    const rows = this.#db.prepare(`SELECT record_json FROM proposal_events WHERE workspace_id = ? ORDER BY seq`).all(workspaceId) as unknown as Row[];
    const latest = new Map<string, ProposalRecord>();
    for (const row of rows) { const record = JSON.parse(row.record_json) as ProposalRecord; latest.set(record.proposalId, record); }
    return Object.freeze([...latest.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
  }

  // ---- abstentions ----
  recordAbstention(abstention: Omit<AbstentionRecord, 'createdAt'>): AbstentionRecord {
    const record: AbstentionRecord = { ...abstention, createdAt: this.#nowIso() };
    this.#db.prepare(`INSERT INTO abstentions (abstention_id, workspace_id, record_json, created_at) VALUES (?, ?, ?, ?)`)
      .run(record.abstentionId, record.workspaceId, JSON.stringify(record), record.createdAt);
    return record;
  }

  listAbstentions(workspaceId: string): readonly AbstentionRecord[] {
    const rows = this.#db.prepare(`SELECT record_json FROM abstentions WHERE workspace_id = ? ORDER BY seq DESC`).all(workspaceId) as unknown as Row[];
    return Object.freeze(rows.map((row) => JSON.parse(row.record_json) as AbstentionRecord));
  }

  // ---- authorizations (event-folded; the ONLY autonomy read for the validator) ----
  grantAuthorization(auth: Omit<AuthorizationRecord, 'status' | 'revokedAt' | 'createdAt'>): AuthorizationRecord {
    const record: AuthorizationRecord = { ...auth, status: 'active', revokedAt: null, createdAt: this.#nowIso() };
    this.#db.prepare(`INSERT INTO authorization_events (authorization_id, workspace_id, kind, record_json, created_at) VALUES (?, ?, 'granted', ?, ?)`)
      .run(record.authorizationId, record.workspaceId, JSON.stringify(record), record.createdAt);
    return record;
  }

  revokeAuthorization(workspaceId: string, authorizationId: string): AuthorizationRecord | null {
    const current = this.getAuthorization(workspaceId, authorizationId);
    if (current === null || current.status !== 'active') return current;
    const now = this.#nowIso();
    const record: AuthorizationRecord = { ...current, status: 'revoked', revokedAt: now };
    this.#db.prepare(`INSERT INTO authorization_events (authorization_id, workspace_id, kind, record_json, created_at) VALUES (?, ?, 'revoked', ?, ?)`)
      .run(record.authorizationId, record.workspaceId, JSON.stringify(record), now);
    return record;
  }

  getAuthorization(workspaceId: string, authorizationId: string): AuthorizationRecord | null {
    const row = this.#db.prepare(`SELECT record_json FROM authorization_events WHERE workspace_id = ? AND authorization_id = ? ORDER BY seq DESC LIMIT 1`).get(workspaceId, authorizationId) as unknown as Row | undefined;
    return row === undefined ? null : (JSON.parse(row.record_json) as AuthorizationRecord);
  }

  listAuthorizations(workspaceId: string): readonly AuthorizationRecord[] {
    const rows = this.#db.prepare(`SELECT record_json FROM authorization_events WHERE workspace_id = ? ORDER BY seq`).all(workspaceId) as unknown as Row[];
    const latest = new Map<string, AuthorizationRecord>();
    for (const row of rows) { const record = JSON.parse(row.record_json) as AuthorizationRecord; latest.set(record.authorizationId, record); }
    return Object.freeze([...latest.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
  }

  /** Active, unexpired authorizations covering `scopePath` for `cls` — INV-1's only input. */
  listActiveAuthorizations(workspaceId: string, now: string, scopePath?: string, cls?: 'prepare' | 'send'): readonly AuthorizationRecord[] {
    return Object.freeze(this.listAuthorizations(workspaceId).filter((auth) =>
      auth.status === 'active' &&
      auth.expiresAt > now &&
      (cls === undefined || auth.class === cls) &&
      (scopePath === undefined || scopePath === auth.scopePath || scopePath.startsWith(`${auth.scopePath.replace(/\/+$/u, '')}/`)),
    ));
  }

  counts(): Readonly<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const table of ['constraint_meta', 'outcomes', 'resolutions', 'proposal_events', 'abstentions', 'authorization_events']) {
      out[table] = Number((this.#db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
    }
    return Object.freeze(out);
  }
}
