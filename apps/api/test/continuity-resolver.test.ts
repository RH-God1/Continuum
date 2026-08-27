import { describe, expect, it } from 'vitest';

import {
  SOFT_GOVERNING_CAP,
  checkHardConstraints,
  constraintClassOf,
  extractForbiddenPhrases,
  resolveConstraints,
  scopeContains,
  type ResolvableRecord,
} from '../src/continuity/resolver.js';

/** Phase G2 · D2 resolver, INV-4 scope isolation, INV-5 hard-rule extraction. */
const WS = 'wsp_00000000-0000-4000-8000-000000000001';
const OTHER = 'wsp_00000000-0000-4000-8000-000000000002';
const PROJECT = '/creator/hong-kong-notes';
const LANE = `${PROJECT}/tasks/linkedin_post`;
const NOW = '2026-08-27T12:00:00.000Z';

let n = 0;
const rec = (over: Partial<ResolvableRecord> & { type: string }): ResolvableRecord => {
  n += 1;
  return {
    memoryId: `mem_${String(n).padStart(4, '0')}`,
    workspaceId: WS,
    version: 1,
    subject: `s.${String(n)}`,
    canonicalClaim: `claim ${String(n)}`,
    scopePath: PROJECT,
    status: 'active',
    validFrom: '2026-08-01T00:00:00.000Z',
    supersedes: [],
    createdAt: `2026-08-0${String(Math.min(9, n))}T00:00:00.000Z`,
    ...over,
  };
};

describe('resolver classes and scope', () => {
  it('maps memory types to constraint classes and treats others as not constraints', () => {
    expect(constraintClassOf('constraint')).toBe('hard');
    expect(constraintClassOf('mistake')).toBe('hard');
    expect(constraintClassOf('preference')).toBe('soft');
    expect(constraintClassOf('project_state')).toBeNull();
    expect(constraintClassOf('commitment')).toBeNull();
  });
  it('scope containment is ancestor-or-equal, never sibling', () => {
    expect(scopeContains(PROJECT, LANE)).toBe(true);
    expect(scopeContains(LANE, LANE)).toBe(true);
    expect(scopeContains(`${PROJECT}/tasks/x_thread`, LANE)).toBe(false);
    expect(scopeContains('/creator/other', LANE)).toBe(false);
  });
});

describe('INV-4 SCOPE_ISOLATION (contamination test)', () => {
  it('a hard constraint from another workspace never enters the governing set, even at the same scope', () => {
    const foreign = rec({ type: 'constraint', workspaceId: OTHER, scopePath: LANE, canonicalClaim: 'forbid:"revolutionary"' });
    const own = rec({ type: 'constraint', scopePath: LANE, canonicalClaim: 'no exclamation marks' });
    const r = resolveConstraints({ workspaceId: WS, scopePath: LANE, now: NOW, records: [foreign, own] });
    expect(r.applied.map((a) => a.memoryId)).toEqual([own.memoryId]);
    expect(r.suppressed).toEqual([expect.objectContaining({ memoryId: foreign.memoryId, reason: 'other_workspace' })]);
    // and the foreign phrase is not enforced on this workspace's output
    expect(checkHardConstraints([{ where: 'draft', text: 'a revolutionary idea' }], [own])).toEqual([]);
  });
});

describe('D2 precedence, cap, expiry, supersession', () => {
  it('applies every hard constraint in scope and caps soft ones at K by precedence', () => {
    const hard = [rec({ type: 'constraint' }), rec({ type: 'mistake', scopePath: LANE })];
    const soft = Array.from({ length: SOFT_GOVERNING_CAP + 2 }, () => rec({ type: 'preference' }));
    const r = resolveConstraints({ workspaceId: WS, scopePath: LANE, now: NOW, records: [...soft, ...hard] });
    expect(r.applied.filter((a) => a.class === 'hard')).toHaveLength(2);
    expect(r.applied.filter((a) => a.class === 'soft')).toHaveLength(SOFT_GOVERNING_CAP);
    expect(r.suppressed.filter((s) => s.reason === 'soft_cap_exceeded')).toHaveLength(2);
  });
  it('orders explicit_supersede > narrower_scope > explicit > inferred, recency only within a tier', () => {
    const inferredNewest = rec({ type: 'preference', createdAt: '2026-08-20T00:00:00.000Z' });
    const explicitOld = rec({ type: 'preference', createdAt: '2026-08-02T00:00:00.000Z' });
    const narrower = rec({ type: 'preference', scopePath: LANE, createdAt: '2026-08-01T00:00:00.000Z' });
    const superseder = rec({ type: 'preference', supersedes: ['mem_old'], createdAt: '2026-08-01T00:00:00.000Z' });
    const explicitNewer = rec({ type: 'preference', createdAt: '2026-08-05T00:00:00.000Z' });
    const r = resolveConstraints({
      workspaceId: WS, scopePath: LANE, now: NOW,
      records: [inferredNewest, explicitOld, narrower, superseder, explicitNewer],
      meta: [{ memoryId: inferredNewest.memoryId, source: 'inferred' }],
      softCap: 3,
    });
    expect(r.applied.map((a) => a.memoryId)).toEqual([superseder.memoryId, narrower.memoryId, explicitNewer.memoryId]);
    expect(r.applied.map((a) => a.tier)).toEqual([1, 2, 3]);
    expect(r.suppressed.map((s) => [s.memoryId, s.reason])).toEqual([
      [explicitOld.memoryId, 'soft_cap_exceeded'],
      [inferredNewest.memoryId, 'soft_cap_exceeded'],
    ]);
  });
  it('honours expiry, not-yet-valid, superseded/retracted status and out-of-scope, each with its reason', () => {
    const expired = rec({ type: 'constraint', validUntil: '2026-08-26T00:00:00.000Z' });
    const future = rec({ type: 'constraint', validFrom: '2026-09-01T00:00:00.000Z' });
    const superseded = rec({ type: 'constraint', status: 'superseded', supersededBy: 'mem_x' });
    const retracted = rec({ type: 'preference', status: 'retracted' });
    const sibling = rec({ type: 'constraint', scopePath: `${PROJECT}/tasks/x_thread` });
    const live = rec({ type: 'constraint' });
    const r = resolveConstraints({ workspaceId: WS, scopePath: LANE, now: NOW, records: [expired, future, superseded, retracted, sibling, live] });
    expect(r.applied.map((a) => a.memoryId)).toEqual([live.memoryId]);
    expect(Object.fromEntries(r.suppressed.map((s) => [s.memoryId, s.reason]))).toEqual({
      [expired.memoryId]: 'expired',
      [future.memoryId]: 'not_yet_valid',
      [superseded.memoryId]: 'superseded',
      [retracted.memoryId]: 'not_active',
      [sibling.memoryId]: 'out_of_scope',
    });
  });
  it('is deterministic: identical inputs render identical resolutions', () => {
    const records = [rec({ type: 'preference' }), rec({ type: 'constraint' }), rec({ type: 'preference', scopePath: LANE })];
    const a = resolveConstraints({ workspaceId: WS, scopePath: LANE, now: NOW, records });
    const b = resolveConstraints({ workspaceId: WS, scopePath: LANE, now: NOW, records: [...records].reverse() });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('INV-5 hard-rule extraction and post-validation', () => {
  it('extracts forbid:"…", 禁用词：「…」 and a mistake record\'s quoted phrase', () => {
    expect(extractForbiddenPhrases({ type: 'constraint', canonicalClaim: 'Never hype. forbid:"revolutionary" forbid:"game-changing"' })).toEqual(['revolutionary', 'game-changing']);
    expect(extractForbiddenPhrases({ type: 'constraint', canonicalClaim: '不得夸大；禁用词：「颠覆」' })).toEqual(['颠覆']);
    expect(extractForbiddenPhrases({ type: 'mistake', canonicalClaim: '不再使用「革命性」这个词' })).toEqual(['革命性']);
    expect(extractForbiddenPhrases({ type: 'constraint', canonicalClaim: 'plain prose only' })).toEqual([]);
  });
  it('reports every violation with the constraint that owns it and where it occurred', () => {
    const hard = [
      { memoryId: 'mem_h1', type: 'constraint', canonicalClaim: 'forbid:"revolutionary"' },
      { memoryId: 'mem_h2', type: 'mistake', canonicalClaim: '不再使用「颠覆」' },
    ];
    const violations = checkHardConstraints(
      [{ where: 'concept[0].description', text: 'A revolutionary and 颠覆 idea' }, { where: 'concept[1].title', text: 'calm' }],
      hard,
    );
    expect(violations).toEqual([
      { memoryId: 'mem_h1', phrase: 'revolutionary', where: 'concept[0].description' },
      { memoryId: 'mem_h2', phrase: '颠覆', where: 'concept[0].description' },
    ]);
  });
});
