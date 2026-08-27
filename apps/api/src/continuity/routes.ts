/**
 * Continuity routes (Phase G2) — the HTTP surface for the four objects.
 *
 *   GET  /continuity                                   everything Studio's D4/T1/Proof surfaces need
 *   POST /continuity/constraints                       "Remember this" → Constraint ONLY (INV-3); never an authorization
 *   POST /continuity/constraints/:memoryId/retract     delete (retract through the human review gate)
 *   POST /continuity/constraints/:memoryId/supersede   edit (new statement superseding the old)
 *   POST /continuity/proposals/:id/decline             optional reason → candidate Constraint returned, nothing written yet (FB1)
 *   POST /continuity/proposals/:id/approve             human approval → standing prepare authorization for that lane
 *   POST /continuity/authorizations                    explicit grant (scope · prepare|send · expiry · limits) — INV-3's separate control
 *   POST /continuity/authorizations/:id/revoke         instant revoke (AU2)
 *
 * Human-gated writes (memory capture/approve, standing action requests,
 * delegation grants) are performed through the existing same-origin routes
 * via a loopback port, so every one of them still carries the gate's own
 * receipts. Nothing here spends, sends, or reads a credential.
 */
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { ContinuityStore } from './store.js';
import { constraintClassOf, type ResolvableRecord, type Resolution } from './resolver.js';

export const PROPOSAL_SUPPRESS_SUBJECT_PREFIX = 'proposal.suppress:';

export interface LoopbackPort {
  (method: 'GET' | 'POST', workspaceId: string, rest: string, body?: unknown): Promise<{ readonly status: number; readonly payload: any }>;
}

export interface ContinuityRouteOptions {
  readonly continuity: ContinuityStore;
  readonly operatorUserId: string;
  readonly nowIso: () => string;
  readonly loopback: LoopbackPort;
  readonly memories: (workspaceId: string) => readonly ResolvableRecord[];
  readonly resolveAt: (workspaceId: string, scopePath: string) => Resolution;
  readonly lanes: (workspaceId: string) => readonly { readonly platform: string; readonly scopePath: string; readonly dependsOnPlatform: string | null; readonly state: string }[];
  readonly projectScope: (workspaceId: string) => string | null;
  readonly attention: (workspaceId: string) => { readonly count: number; readonly pendingConfirmations: number; readonly pendingProposals: number; readonly budget: number };
  readonly refresh: (workspaceId: string) => void;
}

const ConstraintBody = z.object({
  statement: z.string().min(3).max(600),
  class: z.enum(['hard', 'soft']),
  scopePath: z.string().regex(/^\/[^\s]*$/u),
  source: z.enum(['explicit_correction', 'explicit_statement', 'decline_reason', 'inferred']).default('explicit_statement'),
  subject: z.string().min(1).max(120).optional(),
  expiresAt: z.string().datetime().optional(),
  note: z.string().max(400).optional(),
}).strict();

const DeclineBody = z.object({ reason: z.string().max(600).optional() }).strict();
const AuthorizationBody = z.object({
  scopePath: z.string().regex(/^\/[^\s]*$/u),
  class: z.enum(['prepare', 'send']),
  expiresAt: z.string().datetime(),
  maxPerDay: z.number().int().positive().max(100).nullable().default(null),
}).strict();

export class HttpRefusal extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9一-鿿]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 40) || 'statement';

export class ContinuityRoutes {
  readonly #o: ContinuityRouteOptions;
  constructor(options: ContinuityRouteOptions) { this.#o = options; }

  async handle(method: string, workspaceId: string, rest: string, readBody: () => Promise<unknown>): Promise<{ readonly status: number; readonly payload: unknown } | null> {
    if (!rest.startsWith('/continuity')) return null;
    const now = this.#o.nowIso();
    if (method === 'GET' && rest === '/continuity') return { status: 200, payload: this.snapshot(workspaceId, now) };
    if (method !== 'POST') return null;
    if (rest === '/continuity/constraints') return { status: 200, payload: await this.#remember(workspaceId, ConstraintBody.parse(await readBody())) };
    const retract = /^\/continuity\/constraints\/([^/]+)\/retract$/u.exec(rest);
    if (retract !== null) return { status: 200, payload: await this.#review(workspaceId, decodeURIComponent(retract[1] ?? ''), 'RETRACT', 'retracted from "What Continuum remembers"') };
    const supersede = /^\/continuity\/constraints\/([^/]+)\/supersede$/u.exec(rest);
    if (supersede !== null) {
      const body = ConstraintBody.parse(await readBody());
      const old = decodeURIComponent(supersede[1] ?? '');
      const created = await this.#remember(workspaceId, { ...body, source: 'explicit_correction', note: `supersedes ${old}` });
      await this.#review(workspaceId, old, 'RETRACT', `superseded by ${String((created as { memoryId: string }).memoryId)}`);
      return { status: 200, payload: { ...(created as Record<string, unknown>), superseded: old } };
    }
    const decline = /^\/continuity\/proposals\/([^/]+)\/decline$/u.exec(rest);
    if (decline !== null) return { status: 200, payload: this.#decline(workspaceId, decodeURIComponent(decline[1] ?? ''), DeclineBody.parse(await readBody()), now) };
    const approve = /^\/continuity\/proposals\/([^/]+)\/approve$/u.exec(rest);
    if (approve !== null) return { status: 200, payload: await this.#approve(workspaceId, decodeURIComponent(approve[1] ?? ''), now) };
    if (rest === '/continuity/authorizations') return { status: 200, payload: await this.#grant(workspaceId, AuthorizationBody.parse(await readBody()), now) };
    const revoke = /^\/continuity\/authorizations\/([^/]+)\/revoke$/u.exec(rest);
    if (revoke !== null) {
      const record = this.#o.continuity.revokeAuthorization(workspaceId, decodeURIComponent(revoke[1] ?? ''));
      if (record === null) throw new HttpRefusal(404, 'AUTHORIZATION_NOT_FOUND');
      this.#o.refresh(workspaceId);
      return { status: 200, payload: { authorization: record } };
    }
    return null;
  }

  snapshot(workspaceId: string, now: string): Record<string, unknown> {
    const memories = this.#o.memories(workspaceId);
    const meta = new Map(this.#o.continuity.listConstraintMeta(workspaceId).map((m) => [m.memoryId, m] as const));
    const constraints = memories
      .filter((m) => constraintClassOf(m.type) !== null)
      .map((m) => ({
        memoryId: m.memoryId, version: m.version, class: constraintClassOf(m.type), type: m.type, subject: m.subject, statement: m.canonicalClaim,
        scopePath: m.scopePath, status: m.status, validFrom: m.validFrom, expiresAt: m.validUntil ?? null, supersedes: m.supersedes, supersededBy: m.supersededBy ?? null,
        source: meta.get(m.memoryId)?.source ?? 'explicit_statement', correctionOrdinal: meta.get(m.memoryId)?.correctionOrdinal ?? null, createdAt: m.createdAt,
      }));
    const lanes = this.#o.lanes(workspaceId);
    const resolutions = lanes.map((lane) => ({ scopePath: lane.scopePath, platform: lane.platform, resolution: this.#o.resolveAt(workspaceId, lane.scopePath) }));
    return {
      protocol: 'continuum.continuity-view.v1',
      now,
      constraints,
      resolutions,
      proposals: this.#o.continuity.listProposals(workspaceId),
      abstentions: this.#o.continuity.listAbstentions(workspaceId),
      authorizations: this.#o.continuity.listAuthorizations(workspaceId),
      outcomes: this.#o.continuity.listOutcomes(workspaceId),
      attention: this.#o.attention(workspaceId),
    };
  }

  /** INV-3: "Remember this" writes a Constraint (a human-approved memory) and nothing else. */
  async #remember(workspaceId: string, body: z.infer<typeof ConstraintBody>): Promise<unknown> {
    const type = body.class === 'hard' ? 'constraint' : 'preference';
    const subject = body.subject ?? `${body.class === 'hard' ? 'rule' : 'style'}.${slug(body.statement)}`;
    const noteBody = { type, subject, claim: body.statement, scopePath: body.scopePath, note: null };
    const presented = await this.#o.loopback('POST', workspaceId, '/notes/presentation', noteBody);
    if (presented.status !== 200) throw new HttpRefusal(presented.status, String(presented.payload?.error ?? 'CONSTRAINT_PRESENTATION_FAILED'));
    const captured = await this.#o.loopback('POST', workspaceId, '/notes', { ...noteBody, renderedContextSha256: presented.payload.renderedContextSha256 });
    if (captured.status !== 200) throw new HttpRefusal(captured.status, String(captured.payload?.error ?? 'CONSTRAINT_CAPTURE_FAILED'));
    const pending = await this.#o.loopback('GET', workspaceId, '/pending');
    const candidate = ((pending.payload?.pending as readonly { memoryId: string; subject: string; version: number }[]) ?? []).find((m) => m.subject === subject);
    if (candidate === undefined) throw new HttpRefusal(409, 'CONSTRAINT_ALREADY_KNOWN');
    const reviewBody = { memoryId: candidate.memoryId, expectedVersion: candidate.version, action: 'APPROVE', rationale: `continuity:${body.source}${body.note ? ` · ${body.note}` : ''}` };
    const reviewPresented = await this.#o.loopback('POST', workspaceId, '/review/presentation', reviewBody);
    const approved = await this.#o.loopback('POST', workspaceId, '/review', { ...reviewBody, renderedContextSha256: reviewPresented.payload?.renderedContextSha256 });
    if (approved.status !== 200) throw new HttpRefusal(approved.status, String(approved.payload?.error ?? 'CONSTRAINT_APPROVAL_FAILED'));
    const meta = this.#o.continuity.recordConstraintMeta({ memoryId: candidate.memoryId, workspaceId, source: body.source, classHint: body.class, note: body.note ?? null });
    this.#o.refresh(workspaceId);
    return { memoryId: candidate.memoryId, subject, class: body.class, scopePath: body.scopePath, correctionOrdinal: meta.correctionOrdinal, source: body.source, authorizationWritten: false };
  }

  async #review(workspaceId: string, memoryId: string, action: 'RETRACT', rationale: string): Promise<unknown> {
    const memory = this.#o.memories(workspaceId).find((m) => m.memoryId === memoryId);
    if (memory === undefined) throw new HttpRefusal(404, 'CONSTRAINT_NOT_FOUND');
    const reviewBody = { memoryId, expectedVersion: memory.version, action, rationale: `continuity: ${rationale}` };
    const presented = await this.#o.loopback('POST', workspaceId, '/review/presentation', reviewBody);
    if (presented.status !== 200) throw new HttpRefusal(presented.status, String(presented.payload?.error ?? 'CONSTRAINT_REVIEW_FAILED'));
    const reviewed = await this.#o.loopback('POST', workspaceId, '/review', { ...reviewBody, renderedContextSha256: presented.payload.renderedContextSha256 });
    if (reviewed.status !== 200) throw new HttpRefusal(reviewed.status, String(reviewed.payload?.error ?? 'CONSTRAINT_REVIEW_FAILED'));
    this.#o.refresh(workspaceId);
    return { memoryId, action, status: reviewed.payload?.memory?.status ?? null };
  }

  /** FB1: a decline returns a candidate constraint; only a later explicit confirm (POST /continuity/constraints with source decline_reason) commits it. */
  #decline(workspaceId: string, proposalId: string, body: z.infer<typeof DeclineBody>, now: string): unknown {
    const proposal = this.#o.continuity.transitionProposal(workspaceId, proposalId, 'declined', { by: this.#o.operatorUserId, reason: body.reason ?? null });
    if (proposal === null) throw new HttpRefusal(404, 'PROPOSAL_NOT_FOUND');
    this.#o.refresh(workspaceId);
    const scope = this.#o.projectScope(workspaceId) ?? proposal.proposedAction.scopePath;
    const candidate = body.reason === undefined || body.reason.trim().length === 0 ? null : {
      statement: `Do not propose ${proposal.proposedAction.platform} follow-ups: ${body.reason.trim()}`,
      class: 'soft' as const,
      scopePath: scope,
      subject: `${PROPOSAL_SUPPRESS_SUBJECT_PREFIX}${proposal.proposedAction.platform}`,
      source: 'decline_reason' as const,
      inferred: { scope: scope === proposal.proposedAction.scopePath ? 'taskType' : 'workspace', class: 'soft' },
    };
    return { proposal, candidateConstraint: candidate, declinedAt: now };
  }

  /** Human approval of a pending proposal = the human's standing authorization for that lane's prepare. */
  async #approve(workspaceId: string, proposalId: string, now: string): Promise<unknown> {
    const proposal = this.#o.continuity.getProposal(workspaceId, proposalId);
    if (proposal === null) throw new HttpRefusal(404, 'PROPOSAL_NOT_FOUND');
    if (proposal.status !== 'pending') throw new HttpRefusal(409, 'PROPOSAL_NOT_PENDING');
    const requestId = await this.#standingRequest(workspaceId, proposal.proposedAction.scopePath);
    // Phase H · H0.3: without a delegation the preparer (a service principal) is
    // refused at execute time (Invariant 80) and "Yes, prepare it" never lands.
    // The approval therefore also declares a one-use, lane-scoped, 24 h grant.
    const expiresAt = new Date(Date.parse(now) + 24 * 3_600_000).toISOString();
    const grantId = await this.#declarePreparerDelegation(workspaceId, proposal.proposedAction.scopePath, expiresAt, 1, now);
    const record = this.#o.continuity.transitionProposal(workspaceId, proposalId, 'approved', { by: this.#o.operatorUserId, reason: `approved by you at ${now}; standing prepare request ${requestId}; preparer delegation ${grantId ?? 'not declared'} (one use, this lane, until ${expiresAt})` });
    this.#o.refresh(workspaceId);
    return { proposal: record, standingRequestId: requestId };
  }

  /** The follow-up preparer's DelegationGrant for one scope — the human's declaration through the existing agency gate (`/agency/presentation` → `/agency/declare`). */
  async #declarePreparerDelegation(workspaceId: string, scopePath: string, expiresAt: string, maxUses: number | null, now: string): Promise<string | null> {
    const grant = {
      protocol: 'continuum.delegation-grant.v1',
      grantId: `dlg_${randomUUID()}`,
      workspaceId,
      grantedBy: this.#o.operatorUserId,
      granteePrincipalId: 'svc_00000000-0000-4000-8000-000000000102',
      granteeKind: 'service',
      capabilityIds: ['creation.followup.prepare'],
      scopePath,
      expiresAt,
      maxUses,
      status: 'active',
      createdAt: now,
    };
    const presented = await this.#o.loopback('POST', workspaceId, '/agency/presentation', { record: grant, kind: 'declared', changeSummary: null });
    if (presented.status !== 200) return null;
    const declared = await this.#o.loopback('POST', workspaceId, '/agency/declare', { record: grant, kind: 'declared', changeSummary: null, renderedContextSha256: presented.payload.renderedContextSha256 });
    return declared.status === 200 ? grant.grantId : null;
  }

  async #standingRequest(workspaceId: string, scopePath: string): Promise<string> {
    const body = { capabilityId: 'creation.followup.prepare', params: { scopePath, selection: 'exact_and_parents' } };
    const presented = await this.#o.loopback('POST', workspaceId, '/actions/presentation', body);
    if (presented.status !== 200) throw new HttpRefusal(presented.status, String(presented.payload?.error ?? 'STANDING_REQUEST_PRESENTATION_FAILED'));
    const requested = await this.#o.loopback('POST', workspaceId, '/actions/request', { ...body, renderedContextSha256: presented.payload.renderedContextSha256 });
    if (requested.status !== 200 && requested.status !== 202) throw new HttpRefusal(requested.status, String(requested.payload?.error ?? 'STANDING_REQUEST_FAILED'));
    return String(requested.payload?.action?.actionId ?? requested.payload?.actionId ?? requested.payload?.request?.actionId ?? requested.payload?.state?.actionId ?? 'unknown');
  }

  /** AU1/AU2: an explicit grant — scope, prepare|send class, expiry, limits. `send` is recorded but never auto-approvable. */
  async #grant(workspaceId: string, body: z.infer<typeof AuthorizationBody>, now: string): Promise<unknown> {
    if (body.expiresAt <= now) throw new HttpRefusal(400, 'AUTHORIZATION_EXPIRY_IN_PAST');
    const actionRequestIds: string[] = [];
    let grantId: string | null = null;
    if (body.class === 'prepare') {
      // Standing prepare requests for every dependent lane in scope (the
      // human's own requests, through the gate), plus one delegation grant
      // for the follow-up preparer — the same shape scene 2 seeds by hand.
      for (const lane of this.#o.lanes(workspaceId)) {
        if (lane.dependsOnPlatform === null) continue;
        if (!(lane.scopePath === body.scopePath || lane.scopePath.startsWith(`${body.scopePath.replace(/\/+$/u, '')}/`))) continue;
        try { actionRequestIds.push(await this.#standingRequest(workspaceId, lane.scopePath)); } catch { /* an existing open request for the lane keeps its own id */ }
      }
      grantId = await this.#declarePreparerDelegation(workspaceId, body.scopePath, body.expiresAt, body.maxPerDay, now);
    }
    const record = this.#o.continuity.grantAuthorization({
      authorizationId: `aut_${randomUUID()}`, workspaceId, scopePath: body.scopePath, class: body.class, grantedBy: this.#o.operatorUserId,
      expiresAt: body.expiresAt, limits: { maxUses: null, maxPerDay: body.maxPerDay }, backing: { grantId, actionRequestIds },
    });
    this.#o.refresh(workspaceId);
    return { authorization: record, constraintWritten: false };
  }
}
