import { afterEach, describe, expect, it } from 'vitest';

import { LINKEDIN, PROJECT, WORKSPACE, bootstrap, cleanup, get, post, runTask, seedMemory, seedProject, start, stop, tick, ws } from './helpers/continuity-lane.js';

/**
 * Phase H · H0 — the deterministic two-session proof, as a gate test.
 *
 *   Session A: seed three lanes → LinkedIn settles (Platform A) → Continuum
 *              proposes the X thread → the creator's instruction becomes the
 *              governing brand-level constraint → the open proposal is
 *              superseded and re-issued citing it → clean stop.
 *   Session B: new server on the same authority pair; nothing re-entered
 *              (the only writes are "Yes, prepare it" and one confirm) →
 *              the acted-on proposal cites the Session-A constraint →
 *              Platform B (X) is prepared by the follow-up preparer under the
 *              approval's one-use delegation → confirmed → its Outcome cites
 *              the constraint → the next proposal (newsletter) cites it.
 *
 * Invariants asserted: A session identity (distinct processStartedAt /
 * lastRestartAt), B memory causality (reliesOn[] ∋ constraint on the acted-on
 * proposal AND on objects created in B), C negative claim (no memory created
 * after B started), D the derived boundary projection holds end to end.
 */
const NEWSLETTER = `${PROJECT}/tasks/newsletter_post`;
afterEach(cleanup);

describe('H0 — two-session continuity across a real process boundary', () => {
  it('Session B is governed by Session A\'s constraint without re-entry, and the preparer honours "Yes, prepare it"', async () => {
    const paths = bootstrap();
    const a = await start(paths);
    const healthA = await (await fetch(`${a}/api/health`)).json() as { lastRestartAt: string };
    await seedProject(a);
    await seedMemory(a, { type: 'commitment', subject: 'open-task:newsletter_post:after=x_thread', claim: 'newsletter paragraph after the X thread', scopePath: NEWSLETTER });
    tick();
    await runTask(a, LINKEDIN);
    const beforeCorrection = await get(a, ws('/continuity'));
    const proposalBefore = (beforeCorrection.payload.proposals as any[]).find((p) => p.status === 'pending' && p.proposedAction.platform === 'x_thread');
    expect(proposalBefore).toBeDefined();
    // H0.4 — the creator's instruction (Session A's only governing input)
    tick();
    const remembered = await post(a, ws('/continuity/constraints'), { statement: 'Stop using exaggerated hooks. Keep the tone professional.', class: 'soft', scopePath: PROJECT, source: 'explicit_correction' });
    expect(remembered.status).toBe(200);
    const constraintId = String(remembered.payload.memoryId);
    expect(proposalBefore.reliesOn).not.toContain(constraintId);
    await get(a, ws('/creator-cards'));
    const afterCorrection = await get(a, ws('/continuity'));
    const superseded = (afterCorrection.payload.proposals as any[]).find((p) => p.proposalId === proposalBefore.proposalId);
    expect(superseded.status).toBe('expired');
    expect(String(superseded.decision.reason)).toContain(`governing_set_changed:${constraintId}`);
    const reissued = (afterCorrection.payload.proposals as any[]).find((p) => p.status === 'pending' && p.proposedAction.platform === 'x_thread');
    expect(reissued.proposalId).toBe(`${proposalBefore.proposalId}_r1`);
    expect(reissued.reliesOn).toContain(constraintId);
    const memoriesA = ((await get(a, ws('/memories'))).payload.memories as any[]).length;
    // H0.5 — clean termination
    await stop();
    tick(5_000);

    // H0.6 — Session B; H0.7 — nothing re-entered
    const b = await start(paths);
    const healthB = await (await fetch(`${b}/api/health`)).json() as { lastRestartAt: string };
    expect(healthB.lastRestartAt).not.toBe(healthA.lastRestartAt); // invariant A (process-lifetime identity)
    await get(b, ws('/creator-cards'));
    const viewB = await get(b, ws('/continuity'));
    const actedOn = (viewB.payload.proposals as any[]).find((p) => p.status === 'pending' && p.proposedAction.platform === 'x_thread');
    expect(actedOn.proposalId).toBe(reissued.proposalId);
    expect(actedOn.reliesOn).toContain(constraintId); // invariant B (acted-on proposal)
    expect(((await get(b, ws('/memories'))).payload.memories as any[]).length).toBe(memoriesA); // invariant C (no re-entry)
    // "Continue this campaign." = approve; the preparer fires under the approval's own delegation
    const approved = await post(b, ws(`/continuity/proposals/${encodeURIComponent(actedOn.proposalId)}/approve`), {});
    expect(approved.status).toBe(200);
    expect(String((await get(b, ws('/continuity'))).payload.proposals.find((p: any) => p.proposalId === actedOn.proposalId).decision.reason)).toContain('preparer delegation dlg_');
    tick(300_000); // cross the derived due time (settledAt + grace) with the injected clock; each derivation wakes the preparer
    let held: string | null = null;
    for (let i = 0; i < 60 && held === null; i += 1) {
      await get(b, ws('/continuity')); // GET /continuity runs the pass and wakes the Runner → follow-up pass re-derives against the advanced clock
      const cards = (await get(b, ws('/creator-cards'))).payload.cards as any[];
      const x = cards.find((c) => c.platform === 'x_thread');
      if (x?.followUp?.status === 'prepared') held = String(x.followUp.prepared.prepareRequestId);
      else await new Promise((r) => setTimeout(r, 200));
    }
    if (held === null) {
      const cards = (await get(b, ws('/creator-cards'))).payload.cards as any[];
      console.error('[h0 test] x follow-up at timeout:', JSON.stringify(cards.find((c) => c.platform === 'x_thread')?.followUp));
    }
    expect(held).not.toBeNull();
    const challenge = await get(b, ws(`/minds-tasks/prepared?requestId=${encodeURIComponent(held as string)}`));
    expect(challenge.status).toBe(200);
    const d = challenge.payload;
    const confirmed = await post(b, ws('/minds-tasks/confirm'), { requestId: d.requestId, confirmationToken: d.confirmationToken, prepareRequestSha256: d.prepareRequestSha256, requestSha256: d.requestSha256, payloadSha256: d.payloadSha256, renderedManifestSha256: d.renderedManifestSha256, authorityHead: d.authorityHead });
    expect(confirmed.status).toBe(202);
    const actionId = String(confirmed.payload.actionId);
    for (let i = 0; i < 120; i += 1) { const t = await get(b, ws(`/minds-tasks/${actionId}`)); if (String(t.payload.task?.actionState ?? '').startsWith('settled_')) break; await new Promise((r) => setTimeout(r, 100)); }
    tick();
    await get(b, ws('/creator-cards'));
    const viewB2 = await get(b, ws('/continuity'));
    const outcomeX = (viewB2.payload.outcomes as any[]).find((o) => o.actionId === actionId);
    expect(outcomeX.status).toBe('ok');
    expect(outcomeX.resolution.applied.map((e: any) => e.memoryId)).toContain(constraintId); // invariant B (object created in B)
    const next = (viewB2.payload.proposals as any[]).find((p) => p.status === 'pending' && p.proposedAction.platform === 'newsletter_post');
    expect(next).toBeDefined();
    expect(next.reliesOn).toContain(constraintId); // invariant B (next proposal, created in B)
    expect(next.createdAt > healthB.lastRestartAt).toBe(true);
    // invariant D — the derived projection, assembled only from records above
    const projection = {
      sessionA: { startedAt: healthA.lastRestartAt, terminated: true },
      sessionB: { startedAt: healthB.lastRestartAt },
      inheritedMemory: constraintId,
      reInputOfGoverningConstraint: 'none',
      dayTwoProposalCitesConstraint: actedOn.reliesOn.includes(constraintId) && next.reliesOn.includes(constraintId),
    };
    expect(projection.sessionA.startedAt < projection.sessionB.startedAt).toBe(true);
    expect(projection.dayTwoProposalCitesConstraint).toBe(true);
    expect(WORKSPACE).toBe(outcomeX.workspaceId);
  }, 30_000);
});
