import {
  AcquisitionCandidateSchema,
  type AcquisitionCandidate,
  type CapabilityGap,
} from '@continuum/contracts';
import { cloneAndFreezeJson, sha256CanonicalJson } from '@continuum/memory-kernel';

import { findCapability } from './capabilities.js';
import { deterministicId } from './ids.js';

const fail = (message: string): never => {
  throw new Error(message);
};

/**
 * Capability acquisition, with the boundary the owner's plan implied but
 * did not state: the search-and-shadow-test pipeline is real, and it ends
 * at a proposal for a human to implement. It never registers a capability
 * at runtime.
 *
 * That is not a missing feature. The capability registry is code, and code
 * changes travel code review and the machine gate; a system that could
 * extend its own permitted actions while running would have no boundary at
 * all — the gate would be checking a list the running process can edit.
 *
 * So `registered` here asserts two things, and refuses without both: a
 * shadow test that actually passed, AND the capability being present in
 * the compiled registry. The second is what makes the first honest.
 *
 * Idea provenance: video_inspired (skill/app acquisition), with the
 * no-runtime-self-extension boundary as a Continuum constraint.
 */

export interface ShadowTestHarness {
  /**
   * Run the candidate against a rehearsal input with NO external effect.
   * Returns what it produced so the result can be hashed and recorded.
   */
  rehearse(candidate: {
    readonly capabilityId: string;
    readonly origin: AcquisitionCandidate['origin'];
    readonly input: unknown;
  }): Promise<{ readonly output: unknown; readonly detail: string }>;
}

export interface AcquisitionProposalInput {
  readonly workspaceId: string;
  readonly gap: CapabilityGap;
  readonly origin: AcquisitionCandidate['origin'];
  readonly riskNotes: string;
  readonly checks: AcquisitionCandidate['checks'];
  readonly createdBy: string;
  readonly at: string;
}

/** A candidate as first proposed: no shadow test yet, so never registered. */
export const proposeAcquisition = (
  input: AcquisitionProposalInput,
): AcquisitionCandidate =>
  AcquisitionCandidateSchema.parse({
    protocol: 'continuum.acquisition-candidate.v1',
    candidateId: deterministicId(
      'acq',
      'continuum.acquisition-candidate.v1',
      [input.workspaceId, input.gap.gapId, input.origin],
    ),
    workspaceId: input.workspaceId,
    gapId: input.gap.gapId,
    capabilityId: input.gap.requiredCapabilityId,
    origin: input.origin,
    riskNotes: input.riskNotes,
    checks: input.checks,
    shadowTest: null,
    status: 'proposed',
    createdBy: input.createdBy,
    createdAt: input.at,
  });

/**
 * Rehearse the candidate and record what happened. A shadow test that
 * throws is a FAILED shadow test, not an absent one — swallowing it would
 * let a candidate reach registration with no evidence either way.
 */
export const shadowTestAcquisition = async (
  harness: ShadowTestHarness,
  candidate: AcquisitionCandidate,
  rehearsalInput: unknown,
  at: string,
): Promise<AcquisitionCandidate> => {
  const parsed = AcquisitionCandidateSchema.parse(candidate);
  if (parsed.status !== 'proposed') {
    fail(`candidate ${parsed.candidateId} is ${parsed.status}, not proposed`);
  }
  const inputSha256 = sha256CanonicalJson(
    cloneAndFreezeJson(rehearsalInput as never),
  );
  let passed = false;
  let detail: string;
  let outputSha256: string;
  try {
    const result = await harness.rehearse({
      capabilityId: parsed.capabilityId,
      origin: parsed.origin,
      input: rehearsalInput,
    });
    outputSha256 = sha256CanonicalJson(
      cloneAndFreezeJson(result.output as never),
    );
    detail = result.detail;
    passed = true;
  } catch (error) {
    outputSha256 = sha256CanonicalJson(cloneAndFreezeJson(null as never));
    detail = `shadow test threw: ${error instanceof Error ? error.message : String(error)}`;
    passed = false;
  }
  return AcquisitionCandidateSchema.parse({
    ...parsed,
    shadowTest: {
      testedAt: at,
      inputSha256,
      outputSha256,
      passed,
      detail: detail.slice(0, 8_000),
    },
    status: 'shadow_tested',
  });
};

export interface RegistrationVerdict {
  readonly candidate: AcquisitionCandidate;
  readonly registered: boolean;
  readonly reason: string;
}

/**
 * The gate between "it worked in rehearsal" and "the system may do this".
 * Registration is refused unless the shadow test passed AND the compiled
 * capability registry already contains the capability — i.e. a human wrote
 * the adapter, it passed review, and it shipped. Otherwise the candidate
 * stays `shadow_tested`, which is an accurate description of a thing that
 * has been tried but cannot yet be done.
 */
export const concludeAcquisition = (
  candidate: AcquisitionCandidate,
): RegistrationVerdict => {
  const parsed = AcquisitionCandidateSchema.parse(candidate);
  if (parsed.shadowTest === null) {
    return freezeVerdict(parsed, false, 'no shadow test has been recorded');
  }
  if (!parsed.shadowTest.passed) {
    return freezeVerdict(
      parsed,
      false,
      `the shadow test failed: ${parsed.shadowTest.detail}`,
    );
  }
  if (findCapability(parsed.capabilityId) === null) {
    return freezeVerdict(
      parsed,
      false,
      `the shadow test passed, but ${parsed.capabilityId} is not in the compiled capability registry; registration requires an adapter that a person wrote, reviewed, and shipped — Continuum does not extend its own permitted actions at runtime`,
    );
  }
  return freezeVerdict(
    AcquisitionCandidateSchema.parse({ ...parsed, status: 'registered' }),
    true,
    `${parsed.capabilityId} passed its shadow test and is present in the compiled registry`,
  );
};

const freezeVerdict = (
  candidate: AcquisitionCandidate,
  registered: boolean,
  reason: string,
): RegistrationVerdict =>
  cloneAndFreezeJson({
    candidate,
    registered,
    reason,
  } as never) as unknown as RegistrationVerdict;
