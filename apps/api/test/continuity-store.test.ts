import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ContinuityStore } from '../src/continuity/store.js';

/** Phase G2 · the sidecar continuity store: append-only, folded state, restart-durable (C4/AU1). */
const WS = 'wsp_00000000-0000-4000-8000-000000000001';
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const fresh = (): string => { const d = mkdtempSync(join(tmpdir(), 'continuum-continuity-')); dirs.push(d); return join(d, 'continuum-continuity.sqlite'); };

const proposal = (id: string) => ({
  proposalId: id, workspaceId: WS,
  trigger: { settledOutcomeRef: 'out_1', scopePath: '/creator/p/tasks/linkedin_post' },
  proposedAction: { capabilityId: 'creation.followup.prepare', scopePath: '/creator/p/tasks/x_thread', platform: 'x_thread', class: 'prepare' as const },
  whyThis: 'w', whyNow: 'n', reliesOn: ['out_1'], worthAttentionBecause: 'b',
  expectedCost: { spend: 0 as const, attentionItems: 1 as const }, proposedTime: '2026-08-27T12:00:03.000Z', authorizationRef: null, validation: null,
});

describe('ContinuityStore', () => {
  it('creates a 0600 file whose source never updates or deletes rows', () => {
    const path = fresh();
    const store = ContinuityStore.open(path);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    store.close();
    const source = readFileSync(new URL('../src/continuity/store.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/\b(UPDATE\s+\w+\s+SET|DELETE\s+FROM|ALTER\s+TABLE|DROP\s+(TABLE|INDEX))\b/u);
  });

  it('C4/AU1: pending proposals and active authorizations survive a close and re-open, with their event history intact', () => {
    const path = fresh();
    const a = ContinuityStore.open(path, { nowIso: () => '2026-08-27T12:00:00.000Z' });
    a.issueProposal(proposal('prp2_a'));
    a.issueProposal(proposal('prp2_b'));
    a.transitionProposal(WS, 'prp2_b', 'declined', { by: 'usr_x', reason: 'not now' });
    a.grantAuthorization({ authorizationId: 'aut_1', workspaceId: WS, scopePath: '/creator/p', class: 'prepare', grantedBy: 'usr_x', expiresAt: '2026-08-30T00:00:00.000Z', limits: { maxUses: null, maxPerDay: 2 }, backing: { grantId: 'dlg_1', actionRequestIds: [] } });
    a.grantAuthorization({ authorizationId: 'aut_2', workspaceId: WS, scopePath: '/creator/p', class: 'prepare', grantedBy: 'usr_x', expiresAt: '2026-08-30T00:00:00.000Z', limits: { maxUses: null, maxPerDay: null }, backing: { grantId: null, actionRequestIds: [] } });
    a.revokeAuthorization(WS, 'aut_2');
    a.close();
    const b = ContinuityStore.open(path);
    expect(b.listProposals(WS).map((p) => [p.proposalId, p.status]).sort()).toEqual([['prp2_a', 'pending'], ['prp2_b', 'declined']]);
    expect(b.getProposal(WS, 'prp2_b')?.decision).toEqual({ at: '2026-08-27T12:00:00.000Z', reason: 'not now', by: 'usr_x' });
    expect(b.listAuthorizations(WS).map((x) => [x.authorizationId, x.status])).toEqual([['aut_2', 'revoked'], ['aut_1', 'active']]);
    expect(b.listActiveAuthorizations(WS, '2026-08-28T00:00:00.000Z', '/creator/p/tasks/x_thread', 'prepare').map((x) => x.authorizationId)).toEqual(['aut_1']);
    expect(b.listActiveAuthorizations(WS, '2026-09-01T00:00:00.000Z')).toEqual([]);
    expect(b.counts()).toMatchObject({ proposal_events: 3, authorization_events: 3 });
    b.close();
  });

  it('keeps constraint metadata, resolutions, outcomes and abstentions per workspace with ordinals', () => {
    const store = ContinuityStore.open(fresh(), { nowIso: () => '2026-08-27T12:00:00.000Z' });
    const m1 = store.recordConstraintMeta({ memoryId: 'mem_1', workspaceId: WS, source: 'explicit_correction', classHint: 'soft', note: null });
    const m2 = store.recordConstraintMeta({ memoryId: 'mem_2', workspaceId: WS, source: 'decline_reason', classHint: 'hard', note: 'declined: no threads' });
    expect([m1.correctionOrdinal, m2.correctionOrdinal]).toEqual([1, 2]);
    expect(store.listConstraintMeta('wsp_00000000-0000-4000-8000-000000000002')).toEqual([]);
    store.recordResolution(WS, 'req_1', { protocol: 'continuum.constraint-resolution.v1', workspaceId: WS, scopePath: '/creator/p', resolvedAt: 'x', softCap: 5, applied: [], suppressed: [] });
    expect(store.getResolution(WS, 'req_1')?.scopePath).toBe('/creator/p');
    expect(store.getResolution(WS, 'req_missing')).toBeNull();
    store.recordOutcome({ outcomeId: 'out_1', workspaceId: WS, actionId: 'acn_1', requestId: 'req_1', scopePath: '/creator/p', status: 'ok', reason: null, resolution: null, violations: [], regenerated: 0, settledAt: 'x' });
    expect(store.getOutcomeByAction(WS, 'acn_1')?.status).toBe('ok');
    expect(() => store.recordOutcome({ outcomeId: 'out_dup', workspaceId: WS, actionId: 'acn_1', requestId: 'req_1', scopePath: '/creator/p', status: 'ok', reason: null, resolution: null, violations: [], regenerated: 0, settledAt: 'x' })).toThrow();
    store.recordAbstention({ abstentionId: 'abs_1', workspaceId: WS, trigger: { settledOutcomeRef: 'out_1', scopePath: '/creator/p' }, reason: 'no_candidate', detail: 'd', suppressingConstraintRef: null });
    expect(store.listAbstentions(WS)).toHaveLength(1);
    store.close();
  });
});
