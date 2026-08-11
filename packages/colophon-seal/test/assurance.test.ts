import { describe, expect, it } from 'vitest';

import {
  ASSURANCE_PROGRAM_PROTOCOL,
  LOCAL_ASSURANCE_PROGRAM,
  assertCheckpointLifecycleTransition,
  classifyVerifierDisagreement,
  deriveDefectAssurance,
  deriveTrustIndependence,
  evaluateProductionGates,
} from '../src/index.js';

const digest = (digit: string) => `sha256:${digit.repeat(64)}` as const;

describe('orthogonal assurance program', () => {
  it('derives only the locally evidenced D2 and T0 levels', () => {
    expect(deriveDefectAssurance(LOCAL_ASSURANCE_PROGRAM)).toMatchObject({
      level: 'D2_naive_oracles_property_testing_fuzzing',
      evidence_status: 'local_gate_recorded_not_independent',
    });
    expect(deriveTrustIndependence(LOCAL_ASSURANCE_PROGRAM)).toMatchObject({
      level: 'T0_official_binary_only',
      public_spec: false,
      public_verifier: false,
    });
  });

  it('does not infer D3/D4 or T1/T2 from local tests', () => {
    const locallyStrong = {
      ...LOCAL_ASSURANCE_PROGRAM,
      protocol: ASSURANCE_PROGRAM_PROTOCOL,
      independently_reviewed_spec: true,
      independently_reviewed_corpus: true,
      independent_crypto_review: 'design' as const,
    };
    expect(deriveDefectAssurance(locallyStrong).level).toBe(
      'D3_independently_reviewed_spec_and_corpus',
    );
    expect(
      deriveDefectAssurance({
        ...locallyStrong,
        independent_spec_implementation: true,
      }).level,
    ).toBe('D3_independently_reviewed_spec_and_corpus');
    expect(
      deriveTrustIndependence({
        ...locallyStrong,
        public_spec: true,
        public_verifier: false,
        independently_buildable_verifier: true,
      }).level,
    ).toBe('T0_official_binary_only');
  });

  it('places heavy controls only on the named high-assurance gates', () => {
    const gates = evaluateProductionGates({
      evidenceLevel: 'A4_current_status_checked',
      nonEquivocationLevel: 'N2_consistency_validated_and_anchored',
      defectAssuranceLevel: 'D2_naive_oracles_property_testing_fuzzing',
      trustIndependenceLevel: 'T0_official_binary_only',
      independentCryptoReview: 'design',
      statusFreshness: {
        supersessionFresh: true,
        keyStatusFresh: true,
        anchorStatusFresh: true,
      },
    });
    expect(gates.find((gate) => gate.target === 'A3_external')).toEqual({
      target: 'A3_external',
      eligible: true,
      blockers: [],
    });
    expect(
      gates.find((gate) => gate.target === 'A4_external')?.blockers,
    ).toEqual([
      'DEFECT_ASSURANCE_BELOW_D4',
      'INDEPENDENT_IMPLEMENTATION_REVIEW_NOT_COMPLETED',
      'TRUST_INDEPENDENCE_BELOW_T2',
    ]);
    expect(
      gates.find((gate) => gate.target === 'cross_org_untrusted')?.blockers,
    ).toEqual(['TRUST_INDEPENDENCE_BELOW_T2']);
  });

  it('does not permit a checkpoint to become usable below N2', () => {
    expect(() =>
      assertCheckpointLifecycleTransition({
        from: 'externally_anchored',
        to: 'usable',
        nonEquivocationLevel: 'N1_externally_published',
      }),
    ).toThrow(/CHECKPOINT_USABLE_RECEIPT_POLICY_UNSATISFIED/u);
    expect(() =>
      assertCheckpointLifecycleTransition({
        from: 'externally_anchored',
        to: 'usable',
        nonEquivocationLevel: 'N2_consistency_validated_and_anchored',
      }),
    ).not.toThrow();
  });

  it('quarantines disagreement without majority, override, or official preference', () => {
    const disposition = classifyVerifierDisagreement([
      {
        verifierId: 'verifier-a',
        implementationId: 'official-core',
        decisionTranscriptDigest: digest('a'),
      },
      {
        verifierId: 'verifier-b',
        implementationId: 'independent-core',
        decisionTranscriptDigest: digest('b'),
      },
    ]);
    expect(disposition).toMatchObject({
      status: 'quarantined',
      manual_override: 'prohibited',
      majority_vote: 'prohibited',
      prefer_official: 'prohibited',
      clarification_required: true,
    });
  });

  it('rejects duplicate verifier identities instead of counting them twice', () => {
    expect(() =>
      classifyVerifierDisagreement([
        {
          verifierId: 'verifier-a',
          implementationId: 'official-core',
          decisionTranscriptDigest: digest('a'),
        },
        {
          verifierId: 'verifier-a',
          implementationId: 'copied-core',
          decisionTranscriptDigest: digest('a'),
        },
      ]),
    ).toThrow(/VERIFIER_ID_DUPLICATE/u);
  });

  it('rejects malformed verifier identities and transcript digests at runtime', () => {
    expect(() =>
      classifyVerifierDisagreement([
        {
          verifierId: '../verifier-a',
          implementationId: 'official-core',
          decisionTranscriptDigest: digest('a'),
        },
        {
          verifierId: 'verifier-b',
          implementationId: 'independent-core',
          decisionTranscriptDigest: digest('b'),
        },
      ]),
    ).toThrow();
    expect(() =>
      classifyVerifierDisagreement([
        {
          verifierId: 'verifier-a',
          implementationId: 'official-core',
          decisionTranscriptDigest: 'not-a-digest' as ReturnType<typeof digest>,
        },
        {
          verifierId: 'verifier-b',
          implementationId: 'independent-core',
          decisionTranscriptDigest: digest('b'),
        },
      ]),
    ).toThrow();
  });
});
