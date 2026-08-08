import { describe, expect, it } from 'vitest';

import type { CapabilityGap } from '@continuum/contracts';

import {
  CAPABILITY_REGISTRY,
  concludeAcquisition,
  criticIsIndependent,
  proposeAcquisition,
  reviewNoveltyClaim,
  shadowTestAcquisition,
  summarizeCriticReviews,
  type NoveltyClaim,
  type ShadowTestHarness,
} from '../src/index.js';

const WORKSPACE = 'wsp_11111111-1111-4111-8111-111111111111';
const OWNER = 'usr_55555555-5555-4555-8555-555555555555';
const T0 = '2026-08-08T07:00:00.000Z';

const gap = (capabilityId: string): CapabilityGap => ({
  protocol: 'continuum.capability-gap.v1',
  gapId: 'cgp_00000000-0000-4000-8000-000000000001',
  workspaceId: WORKSPACE,
  requiredCapabilityId: capabilityId,
  availability: 'absent',
  neededForGoalId: null,
  neededForTaskId: null,
  detail: 'a plan needs this and the registry does not contain it',
  status: 'open',
  createdBy: OWNER,
  createdAt: T0,
});

const checks = {
  permissionsReviewed: true,
  inputContractReviewed: true,
  costReviewed: true,
};

const workingHarness: ShadowTestHarness = {
  async rehearse() {
    return { output: { ok: true }, detail: 'rehearsed with no external effect' };
  },
};

const brokenHarness: ShadowTestHarness = {
  async rehearse() {
    throw new Error('candidate exploded during rehearsal');
  },
};

describe('capability acquisition', () => {
  it('refuses registration before any shadow test', () => {
    const candidate = proposeAcquisition({
      workspaceId: WORKSPACE,
      gap: gap('instagram.publish.reel'),
      origin: 'minds_skill',
      riskNotes: 'external side effect; owner consent per use',
      checks,
      createdBy: OWNER,
      at: T0,
    });
    expect(candidate.status).toBe('proposed');
    const verdict = concludeAcquisition(candidate);
    expect(verdict.registered).toBe(false);
    expect(verdict.reason).toMatch(/no shadow test/u);
  });

  it('records a failed shadow test as failed, not as absent', async () => {
    const candidate = proposeAcquisition({
      workspaceId: WORKSPACE,
      gap: gap('instagram.publish.reel'),
      origin: 'minds_skill',
      riskNotes: 'external side effect',
      checks,
      createdBy: OWNER,
      at: T0,
    });
    const tested = await shadowTestAcquisition(
      brokenHarness,
      candidate,
      { sample: 'input' },
      T0,
    );
    // Swallowing the throw would let a candidate reach registration with no
    // evidence in either direction.
    expect(tested.shadowTest?.passed).toBe(false);
    expect(tested.shadowTest?.detail).toMatch(/exploded/u);
    expect(tested.status).toBe('shadow_tested');
    expect(concludeAcquisition(tested).registered).toBe(false);
  });

  it('refuses registration even when the shadow test passes, if no adapter shipped', async () => {
    // This is the boundary: a passing rehearsal does not grant the system a
    // new permitted action. Only code that a person wrote and shipped does.
    const candidate = proposeAcquisition({
      workspaceId: WORKSPACE,
      gap: gap('instagram.publish.reel'),
      origin: 'minds_skill',
      riskNotes: 'external side effect',
      checks,
      createdBy: OWNER,
      at: T0,
    });
    const tested = await shadowTestAcquisition(
      workingHarness,
      candidate,
      { sample: 'input' },
      T0,
    );
    expect(tested.shadowTest?.passed).toBe(true);
    const verdict = concludeAcquisition(tested);
    expect(verdict.registered).toBe(false);
    expect(verdict.reason).toMatch(/does not extend its own permitted actions/u);
    expect(verdict.candidate.status).toBe('shadow_tested');
  });

  it('registers only when the shadow test passed AND the capability really shipped', async () => {
    const shipped = CAPABILITY_REGISTRY[0]!.capabilityId;
    const candidate = proposeAcquisition({
      workspaceId: WORKSPACE,
      gap: gap(shipped),
      origin: 'local_adapter',
      riskNotes: 'already present in the compiled registry',
      checks,
      createdBy: OWNER,
      at: T0,
    });
    const tested = await shadowTestAcquisition(
      workingHarness,
      candidate,
      { sample: 'input' },
      T0,
    );
    const verdict = concludeAcquisition(tested);
    expect(verdict.registered).toBe(true);
    expect(verdict.candidate.status).toBe('registered');
  });

  it('binds the shadow test to the exact input and output it saw', async () => {
    const candidate = proposeAcquisition({
      workspaceId: WORKSPACE,
      gap: gap('instagram.publish.reel'),
      origin: 'minds_skill',
      riskNotes: 'external',
      checks,
      createdBy: OWNER,
      at: T0,
    });
    const a = await shadowTestAcquisition(workingHarness, candidate, { x: 1 }, T0);
    const b = await shadowTestAcquisition(workingHarness, candidate, { x: 2 }, T0);
    expect(a.shadowTest?.inputSha256).not.toBe(b.shadowTest?.inputSha256);
    expect(a.shadowTest?.outputSha256).toBe(b.shadowTest?.outputSha256);
  });
});

describe('the independent critic', () => {
  const claim = (overrides: Partial<NoveltyClaim> = {}): NoveltyClaim => ({
    subject: 'Correction propagation',
    claim: 'Corrections reach everything built on the corrected fact.',
    claimedCapabilityIds: [],
    acknowledgedPriorArt: [],
    claimedMechanism:
      'traverses declared dependency edges and preserves the path to every affected item',
    evidenceAnchors: ['packages/agency/test/agency-engines.test.ts'],
    ...overrides,
  });

  it('never reports itself as independent', () => {
    expect(criticIsIndependent).toBe(false);
    expect(reviewNoveltyClaim(claim()).independent).toBe(false);
    expect(summarizeCriticReviews([reviewNoveltyClaim(claim())]).independent).toBe(
      false,
    );
  });

  it('refuses to grade a claim nobody can check', () => {
    expect(reviewNoveltyClaim(claim({ evidenceAnchors: [] })).verdict).toBe(
      'UNSUPPORTED_CLAIM',
    );
    expect(reviewNoveltyClaim(claim({ claimedMechanism: '   ' })).verdict).toBe(
      'UNSUPPORTED_CLAIM',
    );
  });

  it('calls an existing capability with no acknowledgement a rename', () => {
    // The exact failure the critic exists for: shipping something that
    // already exists under a new name and calling it innovation.
    const review = reviewNoveltyClaim(
      claim({
        subject: 'Go/No-Go Controller',
        claimedCapabilityIds: ['memory.review.approve', 'conflict.resolve'],
        acknowledgedPriorArt: [],
      }),
    );
    expect(review.verdict).toBe('RENAMED_EXISTING');
    expect(review.preexistingCapabilityIds).toEqual([
      'conflict.resolve',
      'memory.review.approve',
    ]);
  });

  it('calls the same thing EXISTING when the proposer says so', () => {
    const review = reviewNoveltyClaim(
      claim({
        subject: 'Go/No-Go Controller',
        claimedCapabilityIds: ['memory.review.approve'],
        acknowledgedPriorArt: ['the existing ProposalGate already does this'],
      }),
    );
    expect(review.verdict).toBe('EXISTING');
  });

  it('distinguishes a recombination from an original', () => {
    expect(
      reviewNoveltyClaim(
        claim({ acknowledgedPriorArt: ['saga pattern', 'idempotency keys'] }),
      ).verdict,
    ).toBe('COMBINATION_INNOVATION');
    expect(reviewNoveltyClaim(claim()).verdict).toBe('ORIGINAL');
  });

  it('treats one uncheckable claim as poisoning the whole set', () => {
    const summary = summarizeCriticReviews([
      reviewNoveltyClaim(claim()),
      reviewNoveltyClaim(claim({ evidenceAnchors: [] })),
    ]);
    expect(summary.counts.UNSUPPORTED_CLAIM).toBe(1);
    expect(summary.headline).toMatch(/treat the set as unsupported/u);
  });
});
