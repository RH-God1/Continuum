import { describe, expect, it } from 'vitest';

import {
  PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  PersonalTrustLensContextSchema,
  PersonalTrustLensExplanationRecordSchema,
  PersonalTrustLensExplanationSchema,
} from '../src/index.js';

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(seed).padStart(12, '0')}`;
const digest = (seed: string): `sha256:${string}` =>
  `sha256:${seed.padStart(64, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const REQUEST_ID = prefixedId('req', 2);
const INTERACTION_ID = prefixedId('min', 3);
const EXPLANATION_ID = prefixedId('tle', 4);
const T0 = '2026-08-08T12:00:00.000Z';

const context = () => ({
  protocol: 'continuum.personal-trust-lens-context.v1' as const,
  requestId: REQUEST_ID,
  workspaceId: WORKSPACE_ID,
  question: 'Is this candidate a fit for my workflow?',
  reportSha256: digest('1'),
  candidate: {
    kind: 'app' as const,
    id: 'github',
    name: 'GitHub',
    provider: 'Minds',
    version: '1',
    observableSurfaceFingerprint: digest('2'),
  },
  evidenceCompleteness: 'partial' as const,
  assessment: {
    label: 'MATERIAL_OBSERVED_CAPABILITY_SURFACE' as const,
    summary: 'The public surface contains read and write operations.',
  },
  capabilityExposure: [
    'read',
    'write',
    'delete',
    'communicate',
    'financial',
    'authority',
  ].map((dimension) => ({
    dimension,
    level: dimension === 'read' ? ('high' as const) : ('unknown' as const),
    basis: 'observed' as const,
    summary: `${dimension} finding`,
    evidenceIds: ['ev.public.1'],
  })),
  blastRadius: [],
  signals: [],
  evidence: {
    observed: [
      {
        id: 'ev.public.1',
        kind: 'observed' as const,
        statement: 'A public catalog tool was observed.',
        sourceField: 'tools[0]',
        toolName: 'list_repositories',
      },
    ],
    inferred: [],
    unknown: [],
  },
  approvedContext: [
    {
      contextId: 'ctx.operator.001',
      sourceKind: 'operator_statement' as const,
      sourceId: null,
      statement: 'Do not publish on my behalf.',
      sourceDigest: null,
    },
  ],
  preparedAt: T0,
});

const explanation = () => ({
  protocol: 'continuum.personal-trust-lens-explanation.v1' as const,
  candidateId: 'github',
  candidateFingerprint: digest('2'),
  summary: 'Useful for inspection, but writes need a separate operator decision.',
  fit: 'conditional_fit' as const,
  recommendation: 'equip_only_with_conditions' as const,
  benefits: [
    {
      text: 'Repository inspection matches the stated workflow.',
      evidenceIds: ['ev.public.1'],
      contextIds: ['ctx.operator.001'],
    },
  ],
  concerns: [],
  conditions: [],
  unknowns: [],
  uncertainty: 'partial' as const,
  boundary: PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
});

describe('Personal Trust Lens wire boundaries', () => {
  it('accepts exactly six deterministic dimensions with bound evidence', () => {
    const parsed = PersonalTrustLensContextSchema.parse(context());
    expect(parsed.capabilityExposure).toHaveLength(6);
    expect(parsed.approvedContext[0]?.sourceKind).toBe('operator_statement');
  });

  it('rejects missing dimensions and invented deterministic citations', () => {
    const missing = context();
    missing.capabilityExposure.pop();
    expect(() => PersonalTrustLensContextSchema.parse(missing)).toThrow();

    const invented = context();
    invented.capabilityExposure[0]!.evidenceIds = ['ev.not.supplied'];
    expect(() => PersonalTrustLensContextSchema.parse(invented)).toThrow(
      /must cite supplied evidence/u,
    );
  });

  it('requires the explicit non-authority boundary and an internally bound record', () => {
    expect(() =>
      PersonalTrustLensExplanationSchema.parse({
        ...explanation(),
        boundary: 'This candidate is approved for equip.',
      }),
    ).toThrow();

    const invocationReceipt = {
      protocol: 'continuum.minds-invocation-receipt.v1' as const,
      interactionId: INTERACTION_ID,
      task: 'explanation' as const,
      alias: 'ptl-explanation',
      requestSha256: digest('3'),
      replySha256: digest('4'),
      replyFingerprint: digest('5'),
      deliveryPath: 'wait_for_reply' as const,
      historyFingerprintBefore: null,
      cognitionBalanceBefore: 20,
      completedAt: T0,
    };
    const record = {
      protocol: 'continuum.personal-trust-lens-record.v1' as const,
      context: context(),
      explanation: explanation(),
      invocationReceipt,
      receipt: {
        protocol: 'continuum.personal-trust-lens-receipt.v1' as const,
        explanationId: EXPLANATION_ID,
        requestId: REQUEST_ID,
        workspaceId: WORKSPACE_ID,
        candidateKind: 'app' as const,
        candidateId: 'github',
        candidateFingerprint: digest('2'),
        reportSha256: digest('1'),
        contextSha256: digest('6'),
        explanationSha256: digest('7'),
        interactionId: INTERACTION_ID,
        replyFingerprint: digest('5'),
        createdAt: T0,
      },
    };
    expect(PersonalTrustLensExplanationRecordSchema.parse(record).receipt.requestId)
      .toBe(REQUEST_ID);
    expect(() =>
      PersonalTrustLensExplanationRecordSchema.parse({
        ...record,
        explanation: { ...record.explanation, candidateId: 'different' },
      }),
    ).toThrow(/not internally bound/u);
  });
});
