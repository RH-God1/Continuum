import {
  type MemoryCandidate,
  type PrincipalBinding,
  type SourceEvent,
} from '@continuum/contracts';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { describe, expect, it } from 'vitest';

import {
  ATTENTION_PUSH_BUDGET,
  AttentionDeskController,
  CaptureToMemoryController,
  ContinueWorkController,
  ProposalGate,
  StubContinuationProvider,
  findAttentionRule,
  materializeAttentionCard,
  type CaptureExtractionResult,
  type CaptureMemoryExtractor,
  type CaptureSourceInput,
  type ContinuationProvider,
} from '../src/index.js';

const T0 = '2026-08-05T10:00:00.000Z';
const T1 = '2026-08-05T10:01:00.000Z';
const T2 = '2026-08-05T10:02:00.000Z';
const T3 = '2026-08-05T10:03:00.000Z';
const T4 = '2026-08-05T10:04:00.000Z';
const T5 = '2026-08-05T10:05:00.000Z';
const T6 = '2026-08-05T10:06:00.000Z';
const T_DAY2 = '2026-08-06T12:00:00.000Z';
const T_SNOOZE_UNTIL = '2026-08-05T18:00:00.000Z';
const T_AFTER_SNOOZE = '2026-08-05T19:00:00.000Z';
const T_PAST_SIM_TTL = '2026-08-09T11:00:00.000Z';

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const digest = (value: number): `sha256:${string}` =>
  `sha256:${value.toString(16).padStart(64, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const USER_ID = prefixedId('usr', 1);
const REVIEWER_ID = prefixedId('usr', 2);
const SERVICE_ID = prefixedId('svc', 1);

const humanPrincipal: PrincipalBinding = {
  protocol: 'continuum.principal-binding.v1',
  principalId: REVIEWER_ID,
  kind: 'human',
  displayName: 'operator r',
  workspaceId: WORKSPACE_ID,
  mindId: null,
  ruleId: null,
  ruleVersion: null,
};

const mindPrincipal: PrincipalBinding = {
  protocol: 'continuum.principal-binding.v1',
  principalId: prefixedId('svc', 9),
  kind: 'mind',
  displayName: 'mind principal',
  workspaceId: WORKSPACE_ID,
  mindId: '11111111-1111-4111-8111-111111111111',
  ruleId: null,
  ruleVersion: null,
};

const captureInput = (
  value: number,
  overrides: Partial<CaptureSourceInput> = {},
): CaptureSourceInput => ({
  requestId: prefixedId('req', value),
  workspaceId: WORKSPACE_ID,
  sourceType: 'manual',
  authorId: USER_ID,
  rawText: `🎯我们决定采用暖色模拟胶片作为主视觉（第 ${String(value)} 号来源）。`,
  occurredAt: T0,
  createdAt: T1,
  ...overrides,
});

const candidate = (source: SourceEvent, value: number): MemoryCandidate => {
  const quote = '暖色模拟胶片';
  const startOffset = source.rawText.indexOf(quote);
  return {
    type: 'decision',
    subject: `主视觉风格 ${String(value)}`,
    canonicalClaim: `采用暖色模拟胶片作为主视觉（${String(value)}）`,
    conflictKey: `visual.primary_style_${String(value)}`,
    scopePath: '/project/neon-garden',
    epistemicMode: 'observed',
    quote,
    startOffset,
    endOffset: startOffset + quote.length,
    offsetUnit: 'utf16_code_unit',
    rationale: null,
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
        candidates: [candidate(source, value)],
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

interface Harness {
  readonly store: ContinuumSQLiteStore;
  readonly controller: CaptureToMemoryController;
  readonly gate: ProposalGate;
  readonly desk: AttentionDeskController;
  setTrustedNow(nowIso: string): void;
  capture(value: number, sourceType?: CaptureSourceInput['sourceType']): Promise<string>;
  approve(memoryId: string, requestValue: number): void;
  simulate(requestValue: number): Promise<string>;
}

const openHarness = (): Harness => {
  let trustedNow = T5;
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
    clock: () => trustedNow,
  });
  const controller = new CaptureToMemoryController({
    store,
    extractor: new FunctionalExtractor(),
    controllerServiceId: SERVICE_ID,
  });
  const gate = new ProposalGate({ store, controller });
  const desk = new AttentionDeskController({ store, gate });
  const continueWork = new ContinueWorkController({
    store,
    gate,
    provider: new StubContinuationProvider(),
  });
  return {
    store,
    controller,
    gate,
    desk,
    setTrustedNow(nowIso) {
      trustedNow = nowIso;
    },
    async capture(value, sourceType = 'manual') {
      const result = await controller.capture(captureInput(value, { sourceType }));
      return result.memories[0]!.memory.memoryId;
    },
    approve(memoryId, requestValue) {
      const memory = store.getMemory(memoryId);
      if (memory === null) throw new Error('fixture memory absent');
      const compiled = gate.compileReview({
        requestId: prefixedId('req', requestValue),
        workspaceId: WORKSPACE_ID,
        memoryId,
        expectedVersion: memory.version,
        action: 'APPROVE',
        rationale: null,
        principal: humanPrincipal,
        at: T3,
      });
      const decision = gate.decide(compiled, T3);
      const execution = gate.execute(compiled, decision, {
        now: T3,
        confirmation: {
          confirmedBy: REVIEWER_ID,
          confirmedAt: T3,
          renderedContextSha256: compiled.confirmationPresentationSha256,
        },
      });
      if (execution.receipt.outcome !== 'confirmed_executed') {
        throw new Error(`fixture approval failed: ${execution.receipt.outcome}`);
      }
    },
    async simulate(requestValue) {
      const result = await continueWork.continueWork({
        requestId: prefixedId('req', requestValue),
        workspaceId: WORKSPACE_ID,
        brief: '继续推进霓虹花园',
        principal: mindPrincipal,
        at: T4,
      });
      if (result.record === null) throw new Error('fixture simulation failed');
      return result.record.simulationId;
    },
  };
};

describe('Step 11: attention desk', () => {
  it('sweep derives cards per registered rule and emits them through the gate', async () => {
    const harness = openHarness();
    await harness.capture(1);
    await harness.simulate(50);
    const sweep = harness.desk.sweep(WORKSPACE_ID, T5);
    expect(sweep.emitted.map((card) => card.kind).sort()).toEqual([
      'review_pending',
      'simulation_ready',
    ]);
    expect(
      sweep.receipts.every((receipt) => receipt.outcome === 'executed'),
    ).toBe(true);
    const receipts = harness.store.listGateReceipts(WORKSPACE_ID);
    const emissionReceipts = receipts.filter(
      (entry) => entry.proposal.capabilityId === 'attention.emit',
    );
    expect(emissionReceipts).toHaveLength(2);
    expect(
      emissionReceipts.every(
        (entry) =>
          entry.proposal.principal.kind === 'worker' &&
          entry.decision.verdict === 'ALLOW',
      ),
    ).toBe(true);

    const again = harness.desk.sweep(WORKSPACE_ID, T6);
    expect(again.emitted).toHaveLength(0);
    expect(again.skippedOpenDedupe).toBe(2);
    harness.store.close();
  });

  it('does not manufacture a failed receipt for every deferred card', async () => {
    /**
     * The over-cap path used to compile, decide, and execute every seed
     * regardless of the remaining allowance. The rejection rolled back its
     * transaction but appended a durable `attention.emit/failed` gate
     * receipt OUTSIDE it — so a workspace with a backlog wrote thousands of
     * fabricated "failed authority decisions" a day into an append-only
     * table with no prune path, and every later sweep (and every store
     * open) rescanned all of them.
     *
     * Hitting a scheduling cap is not a verdict about a proposal.
     */
    const harness = openHarness();
    for (let index = 1; index <= 20; index += 1) {
      await harness.capture(index);
    }

    const first = harness.desk.sweep(WORKSPACE_ID, T5);
    expect(first.emitted.length).toBeGreaterThan(0);
    const afterFirst = harness.store
      .listGateReceipts(WORKSPACE_ID)
      .filter((entry) => entry.proposal.capabilityId === 'attention.emit');

    // Sweep repeatedly with the allowance already spent.
    for (let pass = 0; pass < 5; pass += 1) {
      harness.desk.sweep(WORKSPACE_ID, T5);
    }
    const afterMany = harness.store
      .listGateReceipts(WORKSPACE_ID)
      .filter((entry) => entry.proposal.capabilityId === 'attention.emit');

    // Not one new receipt: the deferred seeds never reached the gate.
    expect(afterMany.length).toBe(afterFirst.length);
    expect(
      afterMany.some((entry) => entry.receipt.outcome === 'failed'),
    ).toBe(false);

    // And the deferral is still reported rather than silently dropped.
    const deferred = harness.desk.sweep(WORKSPACE_ID, T5);
    expect(deferred.emitted).toHaveLength(0);
    expect(deferred.skippedByEmissionCap).toBeGreaterThan(0);
    harness.store.close();
  });

  it('caps daily emissions and hard-caps the pushed set across days', async () => {
    const harness = openHarness();
    for (let index = 1; index <= 9; index += 1) {
      await harness.capture(index);
    }
    const day1 = harness.desk.sweep(WORKSPACE_ID, T5);
    expect(day1.emitted).toHaveLength(7);
    expect(day1.skippedByEmissionCap).toBe(2);

    harness.setTrustedNow(T_DAY2);
    const day2 = harness.desk.sweep(WORKSPACE_ID, T_DAY2);
    expect(day2.emitted).toHaveLength(2);

    const ranked = harness.desk.ranked(WORKSPACE_ID, T_DAY2);
    expect(ranked).toHaveLength(9);
    expect(ranked.filter((entry) => entry.pushed)).toHaveLength(
      ATTENTION_PUSH_BUDGET,
    );
    expect(ranked.filter((entry) => !entry.pushed)).toHaveLength(2);
    harness.store.close();
  });

  it('dismissals feed the versioned ranking penalty for that card kind', async () => {
    const harness = openHarness();
    await harness.capture(1);
    await harness.simulate(50);
    harness.desk.sweep(WORKSPACE_ID, T5);
    const before = harness.desk.ranked(WORKSPACE_ID, T6);
    const simulationBefore = before.find(
      (entry) => entry.item.card.kind === 'simulation_ready',
    );
    expect(simulationBefore?.rankScore).toBe(60);

    const target = simulationBefore!.item.card;
    const acted = harness.desk.act({
      requestId: prefixedId('req', 7_001),
      workspaceId: WORKSPACE_ID,
      cardId: target.cardId,
      action: 'dismissed',
      snoozedUntil: null,
      principal: humanPrincipal,
      at: T6,
      confirmation: null,
    });
    expect(acted.receipt.outcome).toBe('executed');

    // The handled condition stays closed. A genuinely new simulation gets a
    // different dedupe identity, while the kind-level dismissal feedback
    // still lowers its ranking score.
    await harness.simulate(51);
    const resweep = harness.desk.sweep(WORKSPACE_ID, T_DAY2);
    const newlyEmitted = resweep.emitted.filter(
      (card) => card.kind === 'simulation_ready',
    );
    expect(newlyEmitted).toHaveLength(1);
    expect(newlyEmitted[0]?.dedupeKey).not.toBe(target.dedupeKey);
    expect(resweep.skippedHandledDedupe).toBe(1);
    const after = harness.desk.ranked(WORKSPACE_ID, T_DAY2);
    const simulationAfter = after.find(
      (entry) => entry.item.card.cardId === newlyEmitted[0]?.cardId,
    );
    expect(simulationAfter?.rankScore).toBe(50);
    expect(simulationAfter?.rankingRuleset).toBe('v1');
    harness.store.close();
  });

  it('quarantines externally tainted content before it reaches the attention surface', async () => {
    const harness = openHarness();
    await harness.capture(1, 'chat');
    const sweep = harness.desk.sweep(WORKSPACE_ID, T5);
    expect(sweep.emitted).toHaveLength(0);
    expect(sweep.receipts.map((receipt) => receipt.outcome)).toEqual([
      'simulated',
    ]);
    expect(harness.desk.ranked(WORKSPACE_ID, T6)).toHaveLength(0);
    expect(harness.store.listGateReceipts(WORKSPACE_ID)[0]).toMatchObject({
      decision: {
        verdict: 'SIMULATION_ONLY',
        evidenceTaint: 'external_untrusted',
      },
      proposal: { capabilityId: 'attention.emit' },
    });
    harness.store.close();
  });

  it('keeps a remote simulation tainted even when it cites no memory', async () => {
    const harness = openHarness();
    const interactionId = prefixedId('min', 8_001);
    const replyFingerprint = digest(8_002);
    const remoteProvider: ContinuationProvider = {
      kind: 'stateless',
      generate: async (context) => {
        const local = await new StubContinuationProvider().generate(context);
        return {
          concepts: local.concepts,
          interactionId,
          completedAudit: {
            interactionId,
            phase: 'COMPLETED',
            task: 'creation',
            workspaceId: WORKSPACE_ID,
            replyFingerprint,
            createdAt: T4,
            record: {
              protocol: 'continuum.minds-audit.v1',
              interactionId,
              phase: 'COMPLETED',
              task: 'creation',
              workspaceId: WORKSPACE_ID,
              replyFingerprint,
              occurredAt: T4,
            },
          },
        };
      },
    };
    const remoteContinuation = new ContinueWorkController({
      store: harness.store,
      gate: harness.gate,
      provider: remoteProvider,
    });
    const continued = await remoteContinuation.continueWork({
      requestId: prefixedId('req', 8_003),
      workspaceId: WORKSPACE_ID,
      brief: '远端但无记忆引用的模拟',
      principal: mindPrincipal,
      at: T4,
    });
    expect(continued.record?.provider).toBe('stateless');
    expect(
      continued.record?.concepts.every(
        (concept) =>
          concept.respectsMemoryIds.length === 0 &&
          concept.challengesMemoryIds.length === 0,
      ),
    ).toBe(true);

    const sweep = harness.desk.sweep(WORKSPACE_ID, T5);
    expect(sweep.emitted).toHaveLength(0);
    expect(sweep.receipts.map((receipt) => receipt.outcome)).toEqual([
      'simulated',
    ]);
    const emission = harness.store
      .listGateReceipts(WORKSPACE_ID)
      .find((entry) => entry.proposal.capabilityId === 'attention.emit');
    expect(emission).toMatchObject({
      proposal: { evidenceTaint: 'external_untrusted' },
      decision: {
        evidenceTaint: 'external_untrusted',
        verdict: 'SIMULATION_ONLY',
      },
    });
    harness.store.close();
  });

  it('snoozed cards leave the pushed set and resurface after snoozedUntil', async () => {
    const harness = openHarness();
    await harness.capture(1);
    harness.desk.sweep(WORKSPACE_ID, T5);
    const card = harness.desk.ranked(WORKSPACE_ID, T6)[0]!.item.card;
    harness.desk.act({
      requestId: prefixedId('req', 7_201),
      workspaceId: WORKSPACE_ID,
      cardId: card.cardId,
      action: 'snoozed',
      snoozedUntil: T_SNOOZE_UNTIL,
      principal: humanPrincipal,
      at: T6,
      confirmation: null,
    });
    expect(harness.desk.ranked(WORKSPACE_ID, T6)).toHaveLength(0);

    const sweep = harness.desk.sweep(WORKSPACE_ID, T_AFTER_SNOOZE);
    expect(sweep.resurfacedCardIds).toEqual([card.cardId]);
    expect(sweep.emitted).toHaveLength(0);
    const ranked = harness.desk.ranked(WORKSPACE_ID, T_AFTER_SNOOZE);
    expect(ranked).toHaveLength(1);
    expect(ranked[0]?.item.card.cardId).toBe(card.cardId);
    harness.store.close();
  });

  it('records an explicit human view without closing or authorizing the card content', async () => {
    const harness = openHarness();
    await harness.capture(1);
    harness.desk.sweep(WORKSPACE_ID, T5);
    const before = harness.desk.ranked(WORKSPACE_ID, T6)[0]!;
    expect(before.viewedAt).toBeNull();

    const viewed = harness.desk.act({
      requestId: prefixedId('req', 7_220),
      workspaceId: WORKSPACE_ID,
      cardId: before.item.card.cardId,
      action: 'viewed',
      snoozedUntil: null,
      principal: humanPrincipal,
      at: T6,
      confirmation: null,
    });
    expect(viewed.receipt.outcome).toBe('executed');
    expect(viewed.event).toMatchObject({ kind: 'viewed' });
    expect(harness.store.getAttentionItem(before.item.card.cardId)?.state).toBe(
      'active',
    );
    expect(harness.desk.ranked(WORKSPACE_ID, T6)[0]?.viewedAt).toBe(T6);
    expect(
      harness.store
        .listGateReceipts(WORKSPACE_ID)
        .at(-1)?.proposal.capabilityId,
    ).toBe('attention.view');
    harness.store.close();
  });

  it('TTL expiry retires cards from the surface as lifecycle events', async () => {
    const harness = openHarness();
    await harness.capture(1);
    await harness.simulate(50);
    harness.desk.sweep(WORKSPACE_ID, T5);
    const sweep = harness.desk.sweep(WORKSPACE_ID, T_PAST_SIM_TTL);
    // The 72h simulation card expires; the 7-day review card survives and
    // the expired condition re-emits nothing (its simulation still exists,
    // so a fresh card is derived and emitted for it).
    expect(sweep.expiredCardIds.length).toBeGreaterThanOrEqual(1);
    const states = harness.store
      .listAttentionItems(WORKSPACE_ID)
      .map((item) => item.state);
    expect(states).toContain('expired');
    const ranked = harness.desk.ranked(WORKSPACE_ID, T_PAST_SIM_TTL);
    expect(
      ranked.every((entry) => entry.item.card.expiresAt > T_PAST_SIM_TTL),
    ).toBe(true);
    harness.store.close();
  });

  it('retires a card as soon as its deterministic source condition disappears', async () => {
    const harness = openHarness();
    const memoryId = await harness.capture(1);
    const first = harness.desk.sweep(WORKSPACE_ID, T5);
    expect(first.emitted).toHaveLength(1);
    const cardId = first.emitted[0]!.cardId;

    harness.approve(memoryId, 7_250);
    const second = harness.desk.sweep(WORKSPACE_ID, T6);
    expect(second.retiredCardIds).toEqual([cardId]);
    expect(second.expiredCardIds).toEqual([]);
    expect(harness.store.getAttentionItem(cardId)?.state).toBe('expired');
    expect(harness.desk.ranked(WORKSPACE_ID, T6)).toHaveLength(0);
    const retirement = harness.store
      .listAttentionEvents(WORKSPACE_ID)
      .find((event) => event.cardId === cardId && event.kind === 'expired');
    expect(retirement?.occurredAt).toBe(T6);
    expect(retirement?.actorPrincipalId).toBeNull();
    harness.store.close();
  });

  it('emission voids as stale when the underlying memory moves before execute', async () => {
    const harness = openHarness();
    const memoryId = await harness.capture(1);
    const seedSweep = harness.desk.sweep(WORKSPACE_ID, T5);
    expect(seedSweep.emitted).toHaveLength(1);
    const card = seedSweep.emitted[0]!;
    harness.desk.act({
      requestId: prefixedId('req', 7_301),
      workspaceId: WORKSPACE_ID,
      cardId: card.cardId,
      action: 'dismissed',
      snoozedUntil: null,
      principal: humanPrincipal,
      at: T5,
      confirmation: null,
    });
    const rule = findAttentionRule(card.ruleId, card.ruleVersion)!;
    const context = {
      store: harness.store,
      workspaceId: WORKSPACE_ID,
      nowIso: T6,
    };
    const seed = rule
      .derive(context)
      .find((entry) => entry.dedupeKey === card.dedupeKey)!;
    const nextCard = materializeAttentionCard(context, rule, seed);
    const compiled = harness.gate.compileAttentionEmission({
      requestId: prefixedId('req', 7_302) as `req_${string}`,
      workspaceId: WORKSPACE_ID,
      card: nextCard,
      principal: {
        protocol: 'continuum.principal-binding.v1',
        principalId: prefixedId('svc', 3),
        kind: 'worker',
        displayName: 'attention worker',
        workspaceId: WORKSPACE_ID,
        mindId: null,
        ruleId: card.ruleId,
        ruleVersion: card.ruleVersion,
      },
      at: T6,
    });
    const decision = harness.gate.decide(compiled, T6);
    harness.approve(memoryId, 7_303);
    const execution = harness.gate.execute(compiled, decision, {
      now: T6,
      confirmation: null,
    });
    expect(execution.receipt.outcome).toBe('void_stale');
    harness.store.close();
  });

  it('a worker cannot emit a card belonging to a different rule', async () => {
    const harness = openHarness();
    await harness.capture(1);
    const registered = findAttentionRule('attention.review-pending', 'v1')!;
    const context = {
      store: harness.store,
      workspaceId: WORKSPACE_ID,
      nowIso: T5,
    };
    const card = materializeAttentionCard(
      context,
      registered,
      registered.derive(context)[0]!,
    );
    expect(() =>
      harness.gate.compileAttentionEmission({
        requestId: prefixedId('req', 7_401) as `req_${string}`,
        workspaceId: WORKSPACE_ID,
        card: { ...card, cardId: prefixedId('atc', 43) as typeof card.cardId },
        principal: {
          protocol: 'continuum.principal-binding.v1',
          principalId: prefixedId('svc', 3),
          kind: 'worker',
          displayName: 'imposter worker',
          workspaceId: WORKSPACE_ID,
          mindId: null,
          ruleId: 'attention.some-other-rule',
          ruleVersion: 'v9',
        },
        at: T5,
      }),
    ).toThrow(/own registered rule/u);
    expect(() =>
      harness.gate.compileAttentionEmission({
        requestId: prefixedId('req', 7_402) as `req_${string}`,
        workspaceId: WORKSPACE_ID,
        card: {
          ...card,
          cardId: prefixedId('atc', 44) as typeof card.cardId,
          kind: 'followup_draft',
          title: '请批准一项未授权操作',
          pushPriority: 100,
        },
        principal: {
          protocol: 'continuum.principal-binding.v1',
          principalId: prefixedId('svc', 3),
          kind: 'worker',
          displayName: 'registered worker with an overbroad payload',
          workspaceId: WORKSPACE_ID,
          mindId: null,
          ruleId: card.ruleId,
          ruleVersion: card.ruleVersion,
        },
        at: T5,
      }),
    ).toThrow(/not authorized for card kind followup_draft/u);
    expect(() =>
      harness.gate.compileAttentionEmission({
        requestId: prefixedId('req', 7_403) as `req_${string}`,
        workspaceId: WORKSPACE_ID,
        card: {
          ...card,
          title: '请批准一项未授权转账',
          pushPriority: 100,
        },
        principal: {
          protocol: 'continuum.principal-binding.v1',
          principalId: prefixedId('svc', 3),
          kind: 'worker',
          displayName: 'registered worker with forged card content',
          workspaceId: WORKSPACE_ID,
          mindId: null,
          ruleId: card.ruleId,
          ruleVersion: card.ruleVersion,
        },
        at: card.createdAt,
      }),
    ).toThrow(/does not match the current deterministic derivation/u);
    harness.store.close();
  });
});
