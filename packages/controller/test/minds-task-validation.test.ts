import { describe, expect, it } from 'vitest';

import { buildMindsTaskEnvelopeV2 } from '@continuum/minds-adapter';
import type { ConfirmedMindsTaskPreparation } from '@continuum/contracts';

import { mindsTaskResultSchemaFor } from '../src/minds-task-preparation.js';
import { validateMindsTaskDomainResult } from '../src/minds-task-validation.js';

const FINGERPRINT = `sha256:${'b'.repeat(64)}`;
const MEMORY = 'mem_66666666-6666-4666-8666-666666666666';
const NONCE = 'a'.repeat(40);

const publicEvidence = {
  evidence: {
    observed: [{ id: 'observed-tool-surface' }],
    inferred: [],
    unknown: [],
  },
};

const personalContext = [
  {
    contextId: 'ctx.operator.question',
    kind: 'question',
    text: 'Does this candidate fit how I currently work?',
  },
  {
    contextId: 'ctx.operator.statement',
    kind: 'temporary_context',
    text: 'Evaluating tools for this handoff round only.',
  },
  {
    contextId: `ctx.memory.${MEMORY}`,
    kind: 'personal_memory',
    memoryId: MEMORY,
    version: 1,
    type: 'commitment',
    subject: 'Current milestone',
    canonicalClaim: 'The local milestone is ready for review.',
    scopePath: '/project',
  },
];

const basePrivateInput = {
  candidateKind: 'app',
  candidateId: 'candidate-1',
  candidateFingerprint: FINGERPRINT,
  publicEvidence,
};

const preparationFor = (
  privateInput: Record<string, unknown>,
  allowedMemoryIds: readonly string[],
): ConfirmedMindsTaskPreparation => {
  const built = buildMindsTaskEnvelopeV2({
    task: 'explanation',
    taskVariant: 'explanation.personal_trust_lens',
    responseNonce: NONCE,
    allowedMemoryIds,
    privateInput: privateInput as never,
    resultSchema: mindsTaskResultSchemaFor('explanation.personal_trust_lens'),
  });
  return {
    taskVariant: 'explanation.personal_trust_lens',
    canonicalProviderRequest: built.envelope,
  } as unknown as ConfirmedMindsTaskPreparation;
};

const explanationCiting = (contextIds: readonly string[]): unknown => ({
  protocol: 'continuum.personal-trust-lens-explanation.v1',
  candidateId: 'candidate-1',
  candidateFingerprint: FINGERPRINT,
  summary: 'Grounded in the owner question and one disclosed memory.',
  fit: 'conditional_fit',
  recommendation: 'equip_only_with_conditions',
  benefits: [
    {
      text: 'Matches the current milestone workflow.',
      evidenceIds: ['observed-tool-surface'],
      contextIds: [...contextIds],
    },
  ],
  concerns: [],
  conditions: [],
  unknowns: [],
  uncertainty: 'partial',
  boundary:
    'This explanation does not alter the deterministic Candidate Capability Report or make an equip decision.',
});

describe('personal Trust Lens context citations in deep validation', () => {
  it('accepts a reply that cites exactly the confirmed personal disclosure entries', () => {
    const preparation = preparationFor(
      { ...basePrivateInput, personalContext },
      [MEMORY],
    );
    expect(
      validateMindsTaskDomainResult(
        preparation,
        explanationCiting(['ctx.operator.question', `ctx.memory.${MEMORY}`]),
      ),
    ).toEqual({ disposition: 'valid' });
  });

  it('refuses a schema-shaped contextId that was never disclosed', () => {
    const preparation = preparationFor(
      { ...basePrivateInput, personalContext },
      [MEMORY],
    );
    expect(
      validateMindsTaskDomainResult(
        preparation,
        explanationCiting(['ctx.operator.undisclosed-claim']),
      ),
    ).toEqual({ disposition: 'invalid', code: 'TRUST_LENS_CITATION_INVALID' });
  });

  it('still refuses every contextId against a legacy zero-personal preparation', () => {
    const preparation = preparationFor(basePrivateInput, []);
    expect(
      validateMindsTaskDomainResult(
        preparation,
        explanationCiting(['ctx.operator.question']),
      ),
    ).toEqual({ disposition: 'invalid', code: 'TRUST_LENS_CITATION_INVALID' });
  });

  it('still accepts a citation-free reply against a legacy zero-personal preparation', () => {
    const preparation = preparationFor(basePrivateInput, []);
    expect(
      validateMindsTaskDomainResult(preparation, explanationCiting([])),
    ).toEqual({ disposition: 'valid' });
  });

  it('treats a personal memory outside the confirmed allowlist as corrupt authority, not a bad reply', () => {
    const preparation = preparationFor(
      { ...basePrivateInput, personalContext },
      [],
    );
    expect(() =>
      validateMindsTaskDomainResult(preparation, explanationCiting([])),
    ).toThrow(/private input is corrupt/u);
  });

  it('treats a memory contextId that does not encode its memoryId as corrupt authority', () => {
    const mismatched = [
      {
        ...personalContext[2],
        contextId: 'ctx.memory.mem_00000000-0000-4000-8000-000000000000',
      },
    ];
    const preparation = preparationFor(
      { ...basePrivateInput, personalContext: mismatched },
      [MEMORY],
    );
    expect(() =>
      validateMindsTaskDomainResult(preparation, explanationCiting([])),
    ).toThrow(/private input is corrupt/u);
  });

  it('treats duplicate context ids as corrupt authority', () => {
    const duplicated = [personalContext[0], personalContext[0]];
    const preparation = preparationFor(
      { ...basePrivateInput, personalContext: duplicated },
      [],
    );
    expect(() =>
      validateMindsTaskDomainResult(preparation, explanationCiting([])),
    ).toThrow(/private input is corrupt/u);
  });
});
