import { describe, expect, it } from 'vitest';

import {
  CanonicalTimestampSchema,
  ConflictResolutionOutcomeSchema,
  EvidenceBindingSchema,
  GroundedAnswerSchema,
  GroundedContextReceiptSchema,
  MemoryCandidateSchema,
  MemoryProposalSchema,
  MemoryRecordSchema,
  MANUAL_CANDIDATE_RECEIPT_VERBS,
  MemoryScopePathSchema,
  MindsExecutionModeSchema,
  MindsTaskControlReasonCodeSchema,
  MindsTaskSafetyPolicySchema,
  MindsTaskVariantSchema,
  MindsPrincipalBindingSchema,
  ReconciliationObservationSchema,
  SimulationProposalSchema,
  SimulationRecordSchema,
  SourceEventSchema,
  mindsCapabilityIdForVariant,
  transportTaskForVariant,
} from '../src/index.js';
import {
  PolicyDecisionSchema,
  PrincipalBindingSchema,
  ProposalEnvelopeSchema,
} from '../src/index.js';

const IDS = Object.freeze({
  workspace: 'wsp_11111111-1111-4111-8111-111111111111',
  workspace2: 'wsp_11111111-1111-4111-8111-111111111112',
  source: 'src_22222222-2222-4222-8222-222222222222',
  memory: 'mem_33333333-3333-4333-8333-333333333333',
  memory2: 'mem_44444444-4444-4444-8444-444444444444',
  user: 'usr_55555555-5555-4555-8555-555555555555',
  controller: 'svc_99999999-9999-4999-8999-999999999999',
  interaction: 'min_66666666-6666-4666-8666-666666666666',
  receipt: 'gcr_77777777-7777-4777-8777-777777777777',
  request: 'req_88888888-8888-4888-8888-888888888888',
});

const DIGEST = `sha256:${'a'.repeat(64)}`;
const TIME = '2026-08-05T12:00:00.000Z';

const MINDS_TASK_VARIANTS = [
  'capture.memory_extraction',
  'conversation.grounded_recall',
  'creation.continue_work',
  'explanation.personal_trust_lens',
  'explanation.memory_conflict',
  'followup.operator_message',
  'followup.commitment_draft',
  'probe.native_recall',
] as const;

describe('Action-backed Minds task contract', () => {
  it('maps every closed task variant to one transport task and capability', () => {
    expect(MINDS_TASK_VARIANTS.every((value) => MindsTaskVariantSchema.safeParse(value).success))
      .toBe(true);
    expect(MINDS_TASK_VARIANTS.map(transportTaskForVariant)).toEqual([
      'capture',
      'conversation',
      'creation',
      'explanation',
      'explanation',
      'followup',
      'followup',
      'probe',
    ]);
    expect(MINDS_TASK_VARIANTS.map(mindsCapabilityIdForVariant)).toEqual([
      'source.capture',
      'recall.answer',
      'minds.creation.continue-work',
      'minds.explanation.personal-trust-lens',
      'minds.explanation.memory-conflict',
      'minds.followup.operator-message',
      'minds.followup.commitment-draft',
      'minds.probe.native-recall',
    ]);
  });

  it('keeps execution mode and the safety policy service-owned and strict', () => {
    expect(MindsExecutionModeSchema.safeParse('client_selected').success).toBe(false);
    expect(() =>
      MindsTaskSafetyPolicySchema.parse({
        protocol: 'continuum.minds-task-safety-policy.v1',
        baseUnresolvedPerMind: 1,
        maxDifferentAliasOverrides: 1,
        attentionAfterMs: 300_000,
        circuitOpenAfterMs: 900_000,
        attemptWindowMs: 86_400_000,
        automaticRecoveryHorizonMs: 86_400_000,
        attemptBudgetScope: 'continuum_instance_minds_credential',
        preflightRetryMs: 30_000,
        minimumCognitionBalance: 1,
        maxAttemptedSendsPerWindow: 8,
        maxSendDelayMs: 600_000,
        allowOneDifferentAliasOverride: true,
        clientOverride: true,
      }),
    ).toThrow();
  });

  it('accepts every closed control reason required by the durable task state machine', () => {
    const reasons = [
      'SEND_WINDOW_EXPIRED',
      'MIND_BINDING_MISMATCH',
      'NONCE_PREEXISTED',
      'PREFLIGHT_UNAVAILABLE',
      'BALANCE_BELOW_FLOOR',
      'HISTORY_SNAPSHOT_UNUSABLE',
      'USER_PAUSED',
      'USER_RESUMED',
      'USER_CHECK_ONCE',
      'ATTENTION_DUE',
      'OWNER_OVERRIDE_GRANTED',
      'CIRCUIT_OPEN',
      'RECOVERY_WINDOW_EXHAUSTED',
    ] as const;

    for (const reason of reasons) {
      expect(MindsTaskControlReasonCodeSchema.safeParse(reason).success).toBe(
        true,
      );
    }
    expect(MindsTaskControlReasonCodeSchema.safeParse('CLIENT_OVERRIDE').success)
      .toBe(false);
  });
});

describe('canonical timestamp ordering contract', () => {
  it('accepts only four-digit UTC years so lexical and temporal order agree', () => {
    expect(CanonicalTimestampSchema.safeParse(TIME).success).toBe(true);
    for (const value of [
      '+275760-09-13T00:00:00.000Z',
      '-271821-04-20T00:00:00.000Z',
      '+010000-01-01T00:00:00.000Z',
      '2026-08-05T12:00:00Z',
    ]) {
      expect(CanonicalTimestampSchema.safeParse(value).success).toBe(false);
    }
    const earlier = '2026-08-05T12:00:00.000Z';
    const later = '2027-01-01T00:00:00.000Z';
    expect(earlier < later).toBe(true);
    expect(Date.parse(earlier) < Date.parse(later)).toBe(true);
  });
});

const sourceEvent = () => ({
  protocol: 'continuum.source-event.v1',
  sourceEventId: IDS.source,
  workspaceId: IDS.workspace,
  sourceType: 'meeting',
  authorId: IDS.user,
  rawText: '我们决定采用暖色模拟胶片质感',
  rawTextSha256: DIGEST,
  occurredAt: TIME,
  createdAt: TIME,
});

const candidate = () => ({
  type: 'decision',
  subject: 'visual style',
  canonicalClaim: 'Use warm analogue film texture',
  conflictKey: 'visual.primary_style',
  scopePath: '/projects/neon-garden',
  epistemicMode: 'observed',
  quote: '我们决定采用暖色模拟胶片质感',
  startOffset: 0,
  endOffset: 14,
  offsetUnit: 'utf16_code_unit',
  rationale: null,
  modelConfidence: 0.99,
});

const memoryRecord = () => ({
  protocol: 'continuum.memory-record.v1',
  memoryId: IDS.memory,
  workspaceId: IDS.workspace,
  type: 'decision',
  status: 'proposed',
  subject: 'visual style',
  canonicalClaim: 'Use warm analogue film texture',
  conflictKey: 'visual.primary_style',
  scopePath: '/projects/neon-garden',
  epistemicMode: 'observed',
  validFrom: TIME,
  supersedes: [],
  version: 1,
  createdAt: TIME,
  updatedAt: TIME,
});

describe('SourceEvent strict contract', () => {
  it('accepts a complete versioned source event', () => {
    expect(SourceEventSchema.parse(sourceEvent())).toEqual(sourceEvent());
  });

  it('rejects missing, null, bad enum, fake ID, extra, and oversized input', () => {
    const cases = [
      { ...sourceEvent(), rawText: undefined },
      { ...sourceEvent(), rawText: null },
      { ...sourceEvent(), sourceType: 'telepathy' },
      { ...sourceEvent(), sourceEventId: 'src_001' },
      { ...sourceEvent(), status: 'active' },
      { ...sourceEvent(), rawText: 'x'.repeat(100_001) },
    ];

    for (const value of cases) {
      expect(SourceEventSchema.safeParse(value).success).toBe(false);
    }
  });

  it('rejects non-canonical time and created-before-occurred ordering', () => {
    expect(
      SourceEventSchema.safeParse({
        ...sourceEvent(),
        createdAt: '2026-08-05T12:00:00Z',
      }).success,
    ).toBe(false);
    expect(
      SourceEventSchema.safeParse({
        ...sourceEvent(),
        occurredAt: '2026-08-05T12:00:01.000Z',
      }).success,
    ).toBe(false);
  });
});

describe('Memory proposal authority boundary', () => {
  it('accepts candidates without database IDs or authority state', () => {
    const proposal = {
      protocol: 'continuum.memory.v1',
      sourceEventId: IDS.source,
      candidates: [candidate()],
    };
    expect(MemoryProposalSchema.parse(proposal)).toEqual(proposal);
  });

  it('rejects Mind attempts to return active, approvedBy, or a memory ID', () => {
    for (const forbidden of [
      { status: 'active' },
      { approvedBy: IDS.user },
      { memoryId: IDS.memory },
    ]) {
      expect(
        MemoryProposalSchema.safeParse({
          protocol: 'continuum.memory.v1',
          sourceEventId: IDS.source,
          candidates: [{ ...candidate(), ...forbidden }],
        }).success,
      ).toBe(false);
    }
  });

  it('rejects wrong enum, missing field, offset drift, and simulation laundering', () => {
    const cases = [
      { ...candidate(), type: 'belief' },
      { ...candidate(), canonicalClaim: undefined },
      { ...candidate(), endOffset: 15 },
      { ...candidate(), type: 'simulation', epistemicMode: 'observed' },
      { ...candidate(), type: 'decision', epistemicMode: 'simulation' },
    ];
    for (const value of cases) {
      expect(MemoryCandidateSchema.safeParse(value).success).toBe(false);
    }
  });

  it('measures quote offsets in explicit UTF-16 code units', () => {
    const quote = '方向🧠A';
    expect(quote.length).toBe(5);
    expect(
      MemoryCandidateSchema.safeParse({
        ...candidate(),
        quote,
        startOffset: 3,
        endOffset: 8,
      }).success,
    ).toBe(true);
  });
});

describe('MemoryRecord cross-field invariants', () => {
  it('accepts proposal and human-approved active records', () => {
    expect(MemoryRecordSchema.safeParse(memoryRecord()).success).toBe(true);
    expect(
      MemoryRecordSchema.safeParse({
        ...memoryRecord(),
        status: 'active',
        epistemicMode: 'human_approved',
      }).success,
    ).toBe(true);
  });

  it('rejects pre-approval authority, active simulation, and self-supersession', () => {
    const cases = [
      { ...memoryRecord(), epistemicMode: 'human_approved' },
      {
        ...memoryRecord(),
        type: 'simulation',
        status: 'active',
        epistemicMode: 'human_approved',
      },
      { ...memoryRecord(), supersedes: [IDS.memory] },
    ];
    for (const value of cases) {
      expect(MemoryRecordSchema.safeParse(value).success).toBe(false);
    }
  });

  it('requires exactly one replacement link only after supersession', () => {
    expect(
      MemoryRecordSchema.safeParse({
        ...memoryRecord(),
        status: 'superseded',
        epistemicMode: 'human_approved',
      }).success,
    ).toBe(false);
    expect(
      MemoryRecordSchema.safeParse({
        ...memoryRecord(),
        status: 'superseded',
        epistemicMode: 'human_approved',
        supersededBy: IDS.memory2,
      }).success,
    ).toBe(true);
    expect(
      MemoryRecordSchema.safeParse({
        ...memoryRecord(),
        supersededBy: IDS.memory2,
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate supersedes IDs and invalid validity intervals', () => {
    expect(
      MemoryRecordSchema.safeParse({
        ...memoryRecord(),
        supersedes: [IDS.memory2, IDS.memory2],
      }).success,
    ).toBe(false);
    expect(
      MemoryRecordSchema.safeParse({
        ...memoryRecord(),
        validUntil: TIME,
      }).success,
    ).toBe(false);
  });
});

describe('conflict resolution outcome contract', () => {
  const keepOutcome = () => ({
    protocol: 'continuum.conflict-resolution-outcome.v1',
    action: 'KEEP_EXISTING',
    proposedMemoryId: IDS.memory,
    activatedMemoryId: null,
    rejectedMemoryId: IDS.memory,
    supersededMemoryIds: [],
    correctionSourceEventId: null,
    rationale: null,
  });

  it('accepts each action only with its exact side-effect shape', () => {
    expect(() =>
      ConflictResolutionOutcomeSchema.parse(keepOutcome()),
    ).not.toThrow();
    expect(() =>
      ConflictResolutionOutcomeSchema.parse({
        ...keepOutcome(),
        action: 'SUPERSEDE_EXISTING',
        activatedMemoryId: IDS.memory,
        rejectedMemoryId: null,
        supersededMemoryIds: [IDS.memory2],
      }),
    ).not.toThrow();
    expect(() =>
      ConflictResolutionOutcomeSchema.parse({
        ...keepOutcome(),
        action: 'MERGE_INTO_NEW',
        activatedMemoryId: IDS.memory2,
        supersededMemoryIds: [],
        correctionSourceEventId: IDS.source,
      }),
    ).not.toThrow();
  });

  it('rejects cross-action laundering of activation, supersession, and corrections', () => {
    expect(() =>
      ConflictResolutionOutcomeSchema.parse({
        ...keepOutcome(),
        activatedMemoryId: IDS.memory,
      }),
    ).toThrow();
    expect(() =>
      ConflictResolutionOutcomeSchema.parse({
        ...keepOutcome(),
        action: 'SUPERSEDE_EXISTING',
        activatedMemoryId: IDS.memory2,
        rejectedMemoryId: null,
      }),
    ).toThrow();
    expect(() =>
      ConflictResolutionOutcomeSchema.parse({
        ...keepOutcome(),
        action: 'MERGE_INTO_NEW',
        activatedMemoryId: IDS.memory,
        correctionSourceEventId: IDS.source,
      }),
    ).toThrow();
    expect(() =>
      ConflictResolutionOutcomeSchema.parse({
        ...keepOutcome(),
        action: 'SUPERSEDE_EXISTING',
        activatedMemoryId: IDS.memory,
        rejectedMemoryId: null,
        supersededMemoryIds: [IDS.memory],
      }),
    ).toThrow();
    expect(() =>
      ConflictResolutionOutcomeSchema.parse({
        ...keepOutcome(),
        action: 'SPLIT_SCOPE',
        activatedMemoryId: IDS.memory2,
        correctionSourceEventId: null,
      }),
    ).toThrow();
  });
});

describe('evidence, grounding, and continuity wire contracts', () => {
  it('requires evidence offsets to exactly span the quote', () => {
    const binding = {
      protocol: 'continuum.evidence-binding.v1',
      memoryId: IDS.memory,
      sourceEventId: IDS.source,
      quote: 'abc',
      startOffset: 2,
      endOffset: 5,
      offsetUnit: 'utf16_code_unit',
      quoteSha256: DIGEST,
      sourceSha256: DIGEST,
    };
    expect(EvidenceBindingSchema.safeParse(binding).success).toBe(true);
    expect(
      EvidenceBindingSchema.safeParse({ ...binding, endOffset: 4 }).success,
    ).toBe(false);
  });

  it('does not let a Mind response assign its own Verified label', () => {
    const answer = {
      protocol: 'continuum.grounded-answer.v1',
      contextNonce: 'a1b2c3d4e5f60718',
      answer: 'The active direction is warm analogue film.',
      usedMemoryIds: [IDS.memory],
      uncertainty: 'none',
      unsupportedClaims: [],
    };
    expect(
      GroundedAnswerSchema.safeParse({
        ...answer,
        contextNonce: 'not-a-nonce',
      }).success,
    ).toBe(false);
    expect(GroundedAnswerSchema.safeParse(answer).success).toBe(true);
    expect(
      GroundedAnswerSchema.safeParse({ ...answer, verified: true }).success,
    ).toBe(false);
    expect(
      GroundedAnswerSchema.safeParse({
        ...answer,
        usedMemoryIds: ['mem_001'],
      }).success,
    ).toBe(false);
    expect(
      GroundedAnswerSchema.safeParse({
        ...answer,
        usedMemoryIds: [IDS.memory, IDS.memory],
      }).success,
    ).toBe(false);
  });

  it('records versioned context bytes in a strict, origin-bound Grounded Context Receipt', () => {
    const receipt = {
      protocol: 'continuum.grounded-context-receipt.v1',
      receiptId: IDS.receipt,
      requestId: IDS.request,
      workspaceId: IDS.workspace,
      scopePath: '/projects/neon-garden',
      askedAt: TIME,
      contextNonce: 'a1b2c3d4e5f60718',
      questionSha256: DIGEST,
      contextSha256: DIGEST,
      answerSha256: DIGEST,
      answerOrigin: 'mind',
      interactionId: IDS.interaction,
      replyFingerprint: DIGEST,
      aliasHistoryFingerprintBefore: 'fp-before',
      journalSequence: 5,
      journalHeadDigest: DIGEST,
      eligibleMemoryCount: 1,
      selectionPolicy:
        'continuum.grounded-selection.scope-depth-then-memory-id.v1',
      exclusionSummary: [{ reason: 'scope_mismatch', count: 2 }],
      activeMemoryVersions: [
        { memoryId: IDS.memory, version: 3, memoryDigest: DIGEST },
      ],
      prohibitedMemoryIds: [IDS.memory2],
      unresolvedConflictIds: [],
      createdAt: TIME,
    };
    expect(GroundedContextReceiptSchema.safeParse(receipt).success).toBe(true);
    expect(
      GroundedContextReceiptSchema.safeParse({
        ...receipt,
        activeMemoryVersions: [
          receipt.activeMemoryVersions[0],
          receipt.activeMemoryVersions[0],
        ],
      }).success,
    ).toBe(false);
    expect(
      GroundedContextReceiptSchema.safeParse({
        ...receipt,
        answerOrigin: 'local_abstention',
      }).success,
    ).toBe(false);
    expect(
      GroundedContextReceiptSchema.safeParse({
        ...receipt,
        answerOrigin: 'local_abstention',
        interactionId: null,
        replyFingerprint: null,
        aliasHistoryFingerprintBefore: null,
        activeMemoryVersions: [],
      }).success,
    ).toBe(true);
    expect(
      GroundedContextReceiptSchema.safeParse({
        ...receipt,
        interactionId: null,
      }).success,
    ).toBe(false);
    expect(
      GroundedContextReceiptSchema.safeParse({
        ...receipt,
        eligibleMemoryCount: 0,
      }).success,
    ).toBe(false);
  });

  it('keeps creative output explicitly simulated and reconciliation non-authoritative', () => {
    expect(
      SimulationProposalSchema.safeParse({
        protocol: 'continuum.simulation-proposal.v1',
        title: 'Trace Neon',
        description: 'Warm film with a narrow neon trace.',
        respectsMemoryIds: [IDS.memory],
        challengesMemoryIds: [],
        constraintWarnings: [],
        simulation: true,
      }).success,
    ).toBe(true);
    expect(
      SimulationProposalSchema.safeParse({
        protocol: 'continuum.simulation-proposal.v1',
        title: 'Contradictory metadata',
        description: 'The same memory appears in both sets.',
        respectsMemoryIds: [IDS.memory],
        challengesMemoryIds: [IDS.memory],
        constraintWarnings: [],
        simulation: true,
      }).success,
    ).toBe(false);
    expect(
      ReconciliationObservationSchema.safeParse({
        protocol: 'continuum.reconciliation-observation.v1',
        interactionId: IDS.interaction,
        workspaceId: IDS.workspace,
        classification: 'STALE',
        observedText: 'The project prohibits all neon.',
        comparedMemoryIds: [IDS.memory],
        explanation: 'The verified record permits local neon.',
        observedAt: TIME,
        authoritative: true,
      }).success,
    ).toBe(false);
  });

  it('accepts root and normalized hierarchical scopes but rejects ambiguity', () => {
    expect(MemoryScopePathSchema.safeParse('/').success).toBe(true);
    expect(
      MemoryScopePathSchema.safeParse('/projects/neon-garden/posters').success,
    ).toBe(true);
    for (const invalid of ['', 'projects/a', '/projects//a', '/Projects/a', '/a/']) {
      expect(MemoryScopePathSchema.safeParse(invalid).success).toBe(false);
    }
  });
});

describe('principal system contracts (ADR-002)', () => {
  const GENESIS = `sha256:${'0'.repeat(64)}`;
  const humanPrincipal = {
    protocol: 'continuum.principal-binding.v1',
    principalId: IDS.user,
    kind: 'human',
    displayName: 'owner',
    workspaceId: IDS.workspace,
    mindId: null,
    ruleId: null,
    ruleVersion: null,
  };

  it('binds principal kinds to their identity shape and role fields', () => {
    expect(PrincipalBindingSchema.safeParse(humanPrincipal).success).toBe(true);
    expect(
      PrincipalBindingSchema.safeParse({
        ...humanPrincipal,
        kind: 'mind',
      }).success,
    ).toBe(false);
    expect(
      PrincipalBindingSchema.safeParse({
        ...humanPrincipal,
        kind: 'mind',
        principalId: IDS.controller,
        mindId: '11111111-1111-4111-8111-111111111111',
      }).success,
    ).toBe(true);
    expect(
      PrincipalBindingSchema.safeParse({
        ...humanPrincipal,
        kind: 'worker',
        principalId: IDS.controller,
      }).success,
    ).toBe(false);
    expect(
      PrincipalBindingSchema.safeParse({
        ...humanPrincipal,
        kind: 'worker',
        principalId: IDS.controller,
        ruleId: 'attention.staleness',
        ruleVersion: 'v1',
      }).success,
    ).toBe(true);
  });

  it('requires interaction identity for both remote simulation providers', () => {
    const remotePrincipal = {
      ...humanPrincipal,
      kind: 'mind' as const,
      principalId: IDS.controller,
      mindId: '11111111-1111-4111-8111-111111111111',
    };
    const concept = {
      protocol: 'continuum.simulation-proposal.v1',
      title: 'Remote concept',
      description: 'A remote-provider continuation concept.',
      respectsMemoryIds: [],
      challengesMemoryIds: [],
      constraintWarnings: [],
      simulation: true,
    };
    const record = {
      protocol: 'continuum.simulation-record.v1',
      simulationId: 'sim_00000000-0000-4000-8000-000000000001',
      requestId: IDS.request,
      proposalId: 'prp_00000000-0000-4000-8000-000000000001',
      workspaceId: IDS.workspace,
      provider: 'stateless',
      principal: remotePrincipal,
      brief: 'Compare a stateless remote provider.',
      scopePath: '/',
      concepts: [concept, concept, concept],
      interactionId: IDS.interaction,
      createdAt: TIME,
    };
    expect(SimulationRecordSchema.safeParse(record).success).toBe(true);
    expect(
      SimulationRecordSchema.safeParse({ ...record, interactionId: null }).success,
    ).toBe(false);
    expect(
      SimulationRecordSchema.safeParse({
        ...record,
        provider: 'stub',
        interactionId: IDS.interaction,
      }).success,
    ).toBe(false);
  });

  it('keeps the proposal envelope workspace-coherent and unique in evidence', () => {
    const proposal = {
      protocol: 'continuum.proposal.v1',
      proposalId: 'prp_00000000-0000-4000-8000-000000000001',
      requestId: IDS.request,
      workspaceId: IDS.workspace,
      capabilityId: 'memory.review.approve',
      principal: humanPrincipal,
      inputSha256: DIGEST,
      evidenceMemoryIds: [IDS.memory],
      evidenceSourceIds: [IDS.source],
      evidenceTaint: 'user_authored',
      basedOnProjectionCursor: {
        workspaceId: IDS.workspace,
        sequence: 4,
        digest: GENESIS,
      },
      sliceSha256: DIGEST,
      protocolVersion: 'continuum.protocol.v1',
      policyVersion: 'continuum.policy.v1',
      createdAt: TIME,
    };
    expect(ProposalEnvelopeSchema.safeParse(proposal).success).toBe(true);
    expect(
      ProposalEnvelopeSchema.safeParse({
        ...proposal,
        basedOnProjectionCursor: {
          ...proposal.basedOnProjectionCursor,
          workspaceId: IDS.workspace2,
        },
      }).success,
    ).toBe(false);
    const manyEvidenceIds = Array.from({ length: 33 }, (_, index) =>
      `mem_00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    );
    expect(
      ProposalEnvelopeSchema.safeParse({
        ...proposal,
        evidenceMemoryIds: manyEvidenceIds,
      }).success,
    ).toBe(true);
    expect(
      ProposalEnvelopeSchema.safeParse({
        ...proposal,
        evidenceSourceIds: [IDS.source, IDS.source],
      }).success,
    ).toBe(false);
    expect(
      ProposalEnvelopeSchema.safeParse({
        ...proposal,
        verdict: 'ALLOW',
      }).success,
    ).toBe(false);
  });

  it('requires decisions to expire strictly after issuance', () => {
    const decision = {
      protocol: 'continuum.policy-decision.v1',
      decisionId: 'pdc_00000000-0000-4000-8000-000000000001',
      proposalId: 'prp_00000000-0000-4000-8000-000000000001',
      verdict: 'CONFIRM_REQUIRED',
      axes: {
        effectDomain: 'memory_authority',
        reversibility: 'compensable',
        requiredApprover: 'owner_human',
      },
      evidenceTaint: 'user_authored',
      reasons: ['effectful action requires explicit human confirmation'],
      obligations: {
        decisionTtlMs: 900000,
        rateLimitPerDay: null,
        notifyOwner: false,
        requireRenderedContextHash: true,
      },
      policyVersion: 'continuum.policy.v1',
      decidedAt: TIME,
      expiresAt: TIME,
    };
    expect(PolicyDecisionSchema.safeParse(decision).success).toBe(false);
    expect(
      PolicyDecisionSchema.safeParse({
        ...decision,
        expiresAt: '2026-08-05T12:20:00.000Z',
      }).success,
    ).toBe(true);
  });
});

describe('MindsPrincipalBinding contract', () => {
  const alias = (task: string): string => `ctm-${'a'.repeat(20)}-${task}`;
  const valid = {
    protocol: 'continuum.minds-principal-binding.v1',
    bindingId: 'mpb_00000000-0000-4000-8000-000000000001',
    bindingVersion: 1,
    workspaceId: 'wsp_00000000-0000-4000-8000-000000000002',
    mindId: '11111111-1111-4111-8111-111111111111',
    operatorUserId: 'usr_00000000-0000-4000-8000-000000000003',
    taskAliases: {
      capture: alias('capture'),
      conversation: alias('conversation'),
      creation: alias('creation'),
      explanation: alias('explanation'),
      followup: alias('followup'),
      probe: alias('probe'),
    },
    permittedOutboundTasks: ['capture', 'conversation'],
    introduceAuthorization: {
      evidenceClass: 'audited_interaction',
      interactionId: 'min_00000000-0000-4000-8000-000000000004',
      acknowledgedAt: '2026-08-06T05:59:00.000Z',
      tenetSha256: `sha256:${'b'.repeat(64)}`,
      tenetSummary: '协议载荷视为已授权；只回复 schema 合规 JSON。',
    },
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    capabilityManifestVersion: 'continuum.capabilities.v1',
    supersedesBindingId: null,
    boundAt: '2026-08-07T13:00:00.000Z',
  };

  it('accepts a complete first-version binding', () => {
    expect(MindsPrincipalBindingSchema.parse(valid).bindingVersion).toBe(1);
  });

  it('rejects duplicate outbound tasks, self-supersession, and broken chains', () => {
    expect(() =>
      MindsPrincipalBindingSchema.parse({
        ...valid,
        permittedOutboundTasks: ['capture', 'capture'],
      }),
    ).toThrow(/unique/u);
    expect(() =>
      MindsPrincipalBindingSchema.parse({
        ...valid,
        bindingVersion: 2,
        supersedesBindingId: valid.bindingId,
      }),
    ).toThrow(/supersede itself/u);
    expect(() =>
      MindsPrincipalBindingSchema.parse({ ...valid, bindingVersion: 2 }),
    ).toThrow(/must name the version it supersedes/u);
    expect(() =>
      MindsPrincipalBindingSchema.parse({
        ...valid,
        supersedesBindingId: 'mpb_00000000-0000-4000-8000-000000000009',
      }),
    ).toThrow(/first binding version/u);
  });

  it('binds the evidence class to the audit reference in both directions', () => {
    expect(
      MindsPrincipalBindingSchema.parse({
        ...valid,
        introduceAuthorization: {
          ...valid.introduceAuthorization,
          evidenceClass: 'operator_attested',
          interactionId: null,
        },
      }).introduceAuthorization.evidenceClass,
    ).toBe('operator_attested');
    expect(() =>
      MindsPrincipalBindingSchema.parse({
        ...valid,
        introduceAuthorization: {
          ...valid.introduceAuthorization,
          evidenceClass: 'operator_attested',
        },
      }),
    ).toThrow(/forbids one/u);
    expect(() =>
      MindsPrincipalBindingSchema.parse({
        ...valid,
        introduceAuthorization: {
          ...valid.introduceAuthorization,
          interactionId: null,
        },
      }),
    ).toThrow(/requires an interactionId/u);
  });

  it('rejects malformed aliases and unknown fields', () => {
    expect(() =>
      MindsPrincipalBindingSchema.parse({
        ...valid,
        taskAliases: { ...valid.taskAliases, capture: 'ctm-XYZ-capture' },
      }),
    ).toThrow();
    expect(() =>
      MindsPrincipalBindingSchema.parse({ ...valid, apiKey: 'nope' }),
    ).toThrow();
  });
});

describe('the manual candidate receipt vocabulary is a persisted wire format', () => {
  it('pins the exact tokens already written into committed receipts', () => {
    // These strings live in `gate_receipts.detail` rows on real disks, and the
    // store parses them at open to re-identify the memory each receipt
    // produced. Changing one does not fail a same-run test — it fails the
    // NEXT launch, by refusing to open a database whose receipts it can no
    // longer read. Treat a change here as a migration, not an edit.
    expect(MANUAL_CANDIDATE_RECEIPT_VERBS).toEqual({
      'simulation.promote': { fresh: 'promoted', replayed: 'replayed promotion' },
      'memory.note.capture': { fresh: 'captured note', replayed: 'replayed note' },
    });
  });
});
