import {
  CONTINUUM_POLICY_VERSION,
  CONTINUUM_PROTOCOL_VERSION,
  ProposalEnvelopeSchema,
  type PrincipalBinding,
  type ProposalEnvelope,
  type ProvenanceLabel,
  type MemoryCandidate,
  type SourceEvent,
} from '@continuum/contracts';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import { combineTaint, sourceProvenance } from '@continuum/memory-domain';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { describe, expect, it } from 'vitest';

import {
  CAPABILITY_REGISTRY,
  deriveCapabilityRiskLevel,
  CaptureToMemoryController,
  ProposalGate,
  evaluateProposal,
  findCapability,
  type CaptureExtractionResult,
  type CaptureMemoryExtractor,
  type CaptureSourceInput,
} from '../src/index.js';

const T0 = '2026-08-05T10:00:00.000Z';
const T1 = '2026-08-05T10:01:00.000Z';
const T2 = '2026-08-05T10:02:00.000Z';
const T3 = '2026-08-05T10:03:00.000Z';
const T4 = '2026-08-05T10:04:00.000Z';
const T_LATER = '2026-08-05T10:30:00.000Z';

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const digest = (value: number): `sha256:${string}` =>
  `sha256:${value.toString(16).padStart(64, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const USER_ID = prefixedId('usr', 1);
const REVIEWER_ID = prefixedId('usr', 2);
const SERVICE_ID = prefixedId('svc', 1);

const principal = (
  kind: PrincipalBinding['kind'],
  overrides: Partial<PrincipalBinding> = {},
): PrincipalBinding => ({
  protocol: 'continuum.principal-binding.v1',
  principalId: kind === 'human' ? REVIEWER_ID : prefixedId('svc', 9),
  kind,
  displayName: kind === 'human' ? 'operator r' : `${kind} principal`,
  workspaceId: WORKSPACE_ID,
  mindId: kind === 'mind' ? '11111111-1111-4111-8111-111111111111' : null,
  ruleId: kind === 'worker' ? 'attention.staleness' : null,
  ruleVersion: kind === 'worker' ? 'v1' : null,
  ...overrides,
});

const syntheticProposal = (
  capabilityId: string,
  kind: PrincipalBinding['kind'],
  evidenceTaint: ProvenanceLabel,
): ProposalEnvelope =>
  ProposalEnvelopeSchema.parse({
    protocol: 'continuum.proposal.v1',
    proposalId: prefixedId('prp', 500),
    requestId: prefixedId('req', 500),
    workspaceId: WORKSPACE_ID,
    capabilityId,
    principal: principal(kind),
    inputSha256: digest(1),
    evidenceMemoryIds: [],
    evidenceSourceIds: [],
    evidenceTaint,
    basedOnProjectionCursor: {
      workspaceId: WORKSPACE_ID,
      sequence: 0,
      digest: `sha256:${'0'.repeat(64)}`,
    },
    sliceSha256: digest(2),
    protocolVersion: CONTINUUM_PROTOCOL_VERSION,
    policyVersion: CONTINUUM_POLICY_VERSION,
    createdAt: T1,
  });

const captureInput = (
  overrides: Partial<CaptureSourceInput> = {},
): CaptureSourceInput => ({
  requestId: prefixedId('req', 1),
  workspaceId: WORKSPACE_ID,
  sourceType: 'manual',
  authorId: USER_ID,
  rawText: '🎯我们决定采用暖色模拟胶片作为主视觉。',
  occurredAt: T0,
  createdAt: T1,
  ...overrides,
});

const decisionCandidate = (
  source: SourceEvent,
  overrides: Partial<MemoryCandidate> = {},
): MemoryCandidate => {
  const quote = '暖色模拟胶片';
  const startOffset = source.rawText.indexOf(quote);
  return {
    type: 'decision',
    subject: '主视觉风格',
    canonicalClaim: '采用暖色模拟胶片作为主视觉',
    conflictKey: 'visual.primary_style',
    scopePath: '/project/neon-garden',
    epistemicMode: 'observed',
    quote,
    startOffset,
    endOffset: startOffset + quote.length,
    offsetUnit: 'utf16_code_unit',
    rationale: null,
    ...overrides,
  };
};

class FunctionalExtractor implements CaptureMemoryExtractor {
  #call = 0;

  async extract(source: SourceEvent): Promise<CaptureExtractionResult> {
    this.#call += 1;
    const value = this.#call;
    const replyFingerprint = digest(100 + value);
    const shared = {
      interactionId: prefixedId('min', value),
      alias: 'ctm-00000000000000000000-capture',
      requestSha256: sha256CanonicalJson(source),
      replySha256: digest(200 + value),
      replyFingerprint,
    };
    return {
      proposal: {
        protocol: 'continuum.memory.v1',
        sourceEventId: source.sourceEventId,
        candidates: [decisionCandidate(source)],
      },
      receipt: {
        protocol: 'continuum.minds-invocation-receipt.v1',
        ...shared,
        task: 'capture',
        deliveryPath: 'wait_for_reply',
        historyFingerprintBefore: null,
        cognitionBalanceBefore: 50,
        completedAt: T2,
      },
      completedAudit: {
        protocol: 'continuum.minds-audit.v1',
        ...shared,
        phase: 'COMPLETED',
        task: 'capture',
        workspaceId: source.workspaceId,
        deliveryPath: 'wait_for_reply',
        cognitionBalanceBefore: 50,
        errorCode: null,
        occurredAt: T2,
      },
      replyFingerprint,
      completedAt: T2,
    };
  }
}

const harness = async (
  sourceType: CaptureSourceInput['sourceType'] = 'manual',
): Promise<{
  store: ContinuumSQLiteStore;
  controller: CaptureToMemoryController;
  gate: ProposalGate;
  memoryId: string;
}> => {
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });
  const controller = new CaptureToMemoryController({
    store,
    extractor: new FunctionalExtractor(),
    controllerServiceId: SERVICE_ID,
  });
  const captured = await controller.capture(captureInput({ sourceType }));
  const gate = new ProposalGate({ store, controller });
  return {
    store,
    controller,
    gate,
    memoryId: captured.memories[0]!.memory.memoryId,
  };
};

const confirmation = (renderedContextSha256: `sha256:${string}` | null) => ({
  confirmedBy: REVIEWER_ID,
  confirmedAt: T3,
  renderedContextSha256,
});

describe('generative capability registry properties', () => {
  it('every capability refuses every disallowed principal kind outright', () => {
    const kinds = ['human', 'mind', 'worker', 'service'] as const;
    for (const capability of CAPABILITY_REGISTRY) {
      for (const kind of kinds) {
        if (capability.allowedPrincipals.includes(kind)) continue;
        const decision = evaluateProposal(
          syntheticProposal(capability.capabilityId, kind, 'user_authored'),
          T1,
        );
        expect(decision.verdict).toBe('FORBIDDEN');
      }
    }
  });

  it('external_untrusted evidence never lands below the declared taint cap', () => {
    const severity = {
      ALLOW: 0,
      CONFIRM_REQUIRED: 1,
      SIMULATION_ONLY: 2,
      FORBIDDEN: 3,
    } as const;
    for (const capability of CAPABILITY_REGISTRY) {
      if (!capability.taintSensitive) continue;
      for (const kind of capability.allowedPrincipals) {
        const decision = evaluateProposal(
          syntheticProposal(
            capability.capabilityId,
            kind,
            'external_untrusted',
          ),
          T1,
        );
        expect(
          severity[decision.verdict],
          `${capability.capabilityId} for ${kind}`,
        ).toBeGreaterThanOrEqual(severity[capability.taintCap]);
      }
    }
  });

  it('every decision is deterministic, versioned, and expires strictly after issuance', () => {
    for (const capability of CAPABILITY_REGISTRY) {
      const kind = capability.allowedPrincipals[0]!;
      const proposal = syntheticProposal(
        capability.capabilityId,
        kind,
        'user_authored',
      );
      const first = evaluateProposal(proposal, T1);
      const second = evaluateProposal(proposal, T1);
      expect(sha256CanonicalJson(second)).toBe(sha256CanonicalJson(first));
      expect(first.policyVersion).toBe(CONTINUUM_POLICY_VERSION);
      expect(first.expiresAt > first.decidedAt).toBe(true);
      expect(capability.obligations.decisionTtlMs).toBeGreaterThan(0);
    }
  });

  it('a mind self-approves nothing: no capability yields ALLOW for a mind', () => {
    for (const capability of CAPABILITY_REGISTRY) {
      if (!capability.allowedPrincipals.includes('mind')) continue;
      const decision = evaluateProposal(
        syntheticProposal(capability.capabilityId, 'mind', 'user_authored'),
        T1,
      );
      expect(decision.verdict).not.toBe('ALLOW');
    }
  });
});

describe('proposal gate: one codepath for every principal', () => {
  it('compiles a human review click into the generic envelope and executes with a receipt', async () => {
    const { store, gate, memoryId } = await harness();
    const compiled = gate.compileReview({
      requestId: prefixedId('req', 20),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    expect(compiled.proposal).toMatchObject({
      capabilityId: 'memory.review.approve',
      evidenceTaint: 'user_authored',
      evidenceMemoryIds: [memoryId],
    });
    expect(compiled.proposal.basedOnProjectionCursor.sequence).toBe(4);

    const decision = gate.decide(compiled, T3);
    expect(decision.verdict).toBe('CONFIRM_REQUIRED');
    expect(decision.obligations.requireRenderedContextHash).toBe(true);

    const execution = gate.execute(compiled, decision, {
      now: T4,
      confirmation: confirmation(compiled.confirmationPresentationSha256),
    });
    expect(execution.receipt.outcome).toBe('confirmed_executed');
    expect(execution.receipt.renderedContextSha256).toBe(
      compiled.confirmationPresentationSha256,
    );
    expect(execution.receipt.eventIds).toHaveLength(1);
    expect(execution.receipt.cursorAtExecution.sequence).toBe(5);
    expect(store.getMemory(memoryId)?.status).toBe('active');
    const stored = store.listGateReceipts(WORKSPACE_ID)[0]!;
    expect(stored.receiptFormatVersion).toBe(2);
    expect(stored.executionInput).toEqual(compiled.input);
    expect(stored.decision.proposalSha256).toBe(
      sha256CanonicalJson(compiled.proposal),
    );
    expect(stored.receipt.executionInputSha256).toBe(
      sha256CanonicalJson(compiled.input),
    );

    const replay = gate.execute(compiled, decision, {
      now: T4,
      confirmation: confirmation(compiled.confirmationPresentationSha256),
    });
    expect(replay.receipt.outcome).toBe('void_stale');
  });

  it('obliges a rendered-context hash before a human confirmation counts', async () => {
    const { gate, memoryId } = await harness();
    const compiled = gate.compileReview({
      requestId: prefixedId('req', 21),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const decision = gate.decide(compiled, T3);
    expect(() =>
      gate.execute(compiled, decision, {
        now: T4,
        confirmation: confirmation(null),
      }),
    ).toThrow(/rendered-context hash/u);
    expect(() =>
      gate.execute(compiled, decision, {
        now: T4,
        confirmation: confirmation(digest(999)),
      }),
    ).toThrow(/does not match the controller-rendered presentation/u);
  });

  it('binds human confirmation identity and causal time to the execution', async () => {
    const { store, gate, memoryId } = await harness();
    const compiled = gate.compileReview({
      requestId: prefixedId('req', 211),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const decision = gate.decide(compiled, T3);
    expect(() =>
      gate.execute(compiled, decision, {
        now: T4,
        confirmation: {
          ...confirmation(digest(211)),
          confirmedBy: USER_ID,
        },
      }),
    ).toThrow(/does not match the proposing principal/u);
    expect(() =>
      gate.execute(compiled, decision, {
        now: T2,
        confirmation: confirmation(digest(212)),
      }),
    ).toThrow(/cannot predate its policy decision/u);
    expect(store.getMemory(memoryId)?.status).toBe('pending_review');
    expect(store.listGateReceipts(WORKSPACE_ID)).toHaveLength(0);
  });

  it('rolls back an authority event when its gate receipt cannot be built', async () => {
    const { store, gate, memoryId } = await harness();
    const compiled = gate.compileReview({
      requestId: prefixedId('req', 212),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const decision = gate.decide(compiled, T3);
    const beforeEvents = store.readEvents(WORKSPACE_ID).length;
    const commit = store.commitAuthorityMutationWithGateReceipt.bind(store);
    Object.defineProperty(store, 'commitAuthorityMutationWithGateReceipt', {
      configurable: true,
      value: (
        input: Parameters<
          ContinuumSQLiteStore['commitAuthorityMutationWithGateReceipt']
        >[0],
      ) =>
        commit({
          ...input,
          buildReceipt: () => {
            throw new Error('injected receipt-build failure');
          },
        }),
    });
    const execution = gate.execute(compiled, decision, {
      now: T4,
      confirmation: confirmation(compiled.confirmationPresentationSha256),
    });
    expect(execution.receipt.outcome).toBe('failed');
    expect(execution.receipt.detail).toMatch(/receipt-build failure/u);
    expect(store.getMemory(memoryId)?.status).toBe('pending_review');
    expect(store.readEvents(WORKSPACE_ID)).toHaveLength(beforeEvents);
    expect(store.listGateReceipts(WORKSPACE_ID)).toHaveLength(1);
  });

  it('refuses a mind principal on memory authority and records the refusal as a receipt', async () => {
    const { gate, memoryId } = await harness();
    const compiled = gate.compileReview({
      requestId: prefixedId('req', 22),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      rationale: null,
      principal: principal('mind'),
      at: T3,
    });
    const decision = gate.decide(compiled, T3);
    expect(decision.verdict).toBe('FORBIDDEN');
    const execution = gate.execute(compiled, decision, {
      now: T4,
      confirmation: null,
    });
    expect(execution.receipt.outcome).toBe('rejected_forbidden');
    expect(execution.receipt.eventIds).toHaveLength(0);
  });

  it('derives external taint from chat-sourced evidence and re-derives it fail-closed', async () => {
    const { store, gate, memoryId } = await harness('chat');
    const compiled = gate.compileReview({
      requestId: prefixedId('req', 23),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    expect(compiled.proposal.evidenceTaint).toBe('external_untrusted');
    const source = store.getSource(compiled.proposal.evidenceSourceIds[0]!);
    expect(combineTaint([sourceProvenance(source)])).toBe(
      'external_untrusted',
    );
    const decision = gate.decide(compiled, T3);
    expect(decision.reasons.join('\n')).toMatch(/external_untrusted/u);

    const forged = {
      ...compiled,
      proposal: ProposalEnvelopeSchema.parse({
        ...compiled.proposal,
        evidenceTaint: 'user_authored',
      }),
    };
    expect(() => gate.decide(forged, T3)).toThrow(/does not re-derive/u);
  });

  it('rechecks exact input, proposal bytes, and stored-evidence taint at execution', async () => {
    const inputHarness = await harness();
    const reject = inputHarness.gate.compileReview({
      requestId: prefixedId('req', 231),
      workspaceId: WORKSPACE_ID,
      memoryId: inputHarness.memoryId,
      expectedVersion: 3,
      action: 'REJECT',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const rejectDecision = inputHarness.gate.decide(reject, T3);
    const swappedInput = {
      ...reject,
      input: { ...(reject.input as Record<string, unknown>), action: 'APPROVE' },
    };
    expect(() =>
      inputHarness.gate.execute(swappedInput, rejectDecision, {
        now: T4,
        confirmation: confirmation(digest(231)),
      }),
    ).toThrow(/execution input does not match/u);
    expect(inputHarness.store.getMemory(inputHarness.memoryId)?.status).toBe(
      'pending_review',
    );
    expect(inputHarness.store.listGateReceipts(WORKSPACE_ID)).toHaveLength(0);
    inputHarness.store.close();

    const proposalHarness = await harness();
    const proposal = proposalHarness.gate.compileReview({
      requestId: prefixedId('req', 232),
      workspaceId: WORKSPACE_ID,
      memoryId: proposalHarness.memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const proposalDecision = proposalHarness.gate.decide(proposal, T3);
    const changedProposal = {
      ...proposal,
      proposal: ProposalEnvelopeSchema.parse({
        ...proposal.proposal,
        createdAt: T2,
      }),
    };
    expect(() =>
      proposalHarness.gate.execute(changedProposal, proposalDecision, {
        now: T4,
        confirmation: confirmation(digest(232)),
      }),
    ).toThrow(/exact proposal envelope/u);
    expect(
      proposalHarness.store.getMemory(proposalHarness.memoryId)?.status,
    ).toBe('pending_review');
    proposalHarness.store.close();

    const taintHarness = await harness('chat');
    const tainted = taintHarness.gate.compileReview({
      requestId: prefixedId('req', 233),
      workspaceId: WORKSPACE_ID,
      memoryId: taintHarness.memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const forgedTaint = {
      ...tainted,
      proposal: ProposalEnvelopeSchema.parse({
        ...tainted.proposal,
        evidenceTaint: 'user_authored',
      }),
    };
    const forgedTaintDecision = evaluateProposal(forgedTaint.proposal, T3);
    expect(() =>
      taintHarness.gate.execute(forgedTaint, forgedTaintDecision, {
        now: T4,
        confirmation: confirmation(digest(233)),
      }),
    ).toThrow(/execution taint .* does not re-derive/u);
    expect(taintHarness.store.getMemory(taintHarness.memoryId)?.status).toBe(
      'pending_review',
    );
    taintHarness.store.close();
  });

  it('voids a stale proposal instead of executing against a changed world', async () => {
    const { controller, gate, memoryId } = await harness();
    const compiled = gate.compileReview({
      requestId: prefixedId('req', 24),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: 3,
      action: 'REJECT',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const decision = gate.decide(compiled, T3);
    controller.reviewMemory({
      requestId: prefixedId('req', 25),
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      decidedBy: REVIEWER_ID,
      decidedAt: T3,
      rationale: null,
    });
    const execution = gate.execute(compiled, decision, {
      now: T4,
      confirmation: confirmation(compiled.confirmationPresentationSha256),
    });
    expect(execution.receipt.outcome).toBe('void_stale');
  });

  it('voids an expired decision and rejects a forged one', async () => {
    const { gate, memoryId } = await harness();
    const compiled = gate.compileReview({
      requestId: prefixedId('req', 26),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const decision = gate.decide(compiled, T3);
    const expired = gate.execute(compiled, decision, {
      now: T_LATER,
      confirmation: confirmation(digest(79)),
    });
    expect(expired.receipt.outcome).toBe('void_expired');

    const forged = { ...decision, verdict: 'ALLOW' as const };
    expect(() =>
      gate.execute(compiled, forged, {
        now: T4,
        confirmation: confirmation(digest(79)),
      }),
    ).toThrow(/re-derive/u);
  });

  it('gives minds an autonomous lane only inside simulation space', () => {
    const simulation = evaluateProposal(
      syntheticProposal('simulation.continue', 'mind', 'user_authored'),
      T1,
    );
    expect(simulation.verdict).toBe('SIMULATION_ONLY');
    const worker = evaluateProposal(
      syntheticProposal('attention.emit', 'worker', 'system_derived'),
      T1,
    );
    expect(worker.verdict).toBe('ALLOW');
    expect(findCapability('attention.emit')?.obligations.rateLimitPerDay).toBe(
      7,
    );
  });
});

describe('capability manifest declarations (shared catalogue)', () => {
  it('every capability declares complete, non-empty manifest fields', () => {
    for (const capability of CAPABILITY_REGISTRY) {
      expect(capability.inputContract.length).toBeGreaterThan(8);
      expect(capability.outputContract.length).toBeGreaterThan(4);
      expect(capability.prerequisiteState.length).toBeGreaterThan(4);
      expect(capability.expectedEvents.length).toBeGreaterThanOrEqual(1);
      expect(capability.idempotencyRule.length).toBeGreaterThan(4);
      expect(capability.failureRecovery.length).toBeGreaterThan(4);
    }
  });

  it('derives the formal risk level from the axes and never stores it', () => {
    for (const capability of CAPABILITY_REGISTRY) {
      const risk = deriveCapabilityRiskLevel(capability);
      if (
        capability.effectDomain === 'external_egress' ||
        capability.effectDomain === 'memory_authority' ||
        capability.effectDomain === 'lineage_authority' ||
        capability.reversibility === 'irreversible'
      ) {
        expect(risk).toBe('high');
      } else {
        expect(['low', 'medium']).toContain(risk);
      }
      expect('riskLevel' in capability).toBe(false);
    }
  });
});
