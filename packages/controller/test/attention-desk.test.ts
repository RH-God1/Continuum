import {
  type MemoryCandidate,
  type PrincipalBinding,
  type SourceEvent,
} from '@continuum/contracts';
import { sha256CanonicalJson } from '@continuum/diel-memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { describe, expect, it } from 'vitest';

import {
  ATTENTION_PUSH_BUDGET,
  AttentionDeskController,
  CaptureToMemoryController,
  ContinueWorkController,
  ProposalGate,
  StubContinuationProvider,
  type CaptureExtractionResult,
  type CaptureMemoryExtractor,
  type CaptureSourceInput,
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
  capture(value: number, sourceType?: CaptureSourceInput['sourceType']): Promise<string>;
  approve(memoryId: string, requestValue: number): void;
  simulate(requestValue: number): Promise<string>;
}

const openHarness = (): Harness => {
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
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
          renderedContextSha256: digest(7),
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

  it('caps daily emissions and hard-caps the pushed set across days', async () => {
    const harness = openHarness();
    for (let index = 1; index <= 9; index += 1) {
      await harness.capture(index);
    }
    const day1 = harness.desk.sweep(WORKSPACE_ID, T5);
    expect(day1.emitted).toHaveLength(7);
    expect(day1.skippedByEmissionCap).toBe(2);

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

    // Re-emission for the same simulation gets a fresh card, now penalised.
    const resweep = harness.desk.sweep(WORKSPACE_ID, T_DAY2);
    expect(
      resweep.emitted.some((card) => card.kind === 'simulation_ready'),
    ).toBe(true);
    const after = harness.desk.ranked(WORKSPACE_ID, T_DAY2);
    const simulationAfter = after.find(
      (entry) => entry.item.card.kind === 'simulation_ready',
    );
    expect(simulationAfter?.rankScore).toBe(50);
    expect(simulationAfter?.rankingRuleset).toBe('v1');
    harness.store.close();
  });

  it('a dismissal over externally tainted evidence requires confirmation', async () => {
    const harness = openHarness();
    await harness.capture(1, 'chat');
    harness.desk.sweep(WORKSPACE_ID, T5);
    const card = harness.desk.ranked(WORKSPACE_ID, T6)[0]!.item.card;
    expect(() =>
      harness.desk.act({
        requestId: prefixedId('req', 7_101),
        workspaceId: WORKSPACE_ID,
        cardId: card.cardId,
        action: 'dismissed',
        snoozedUntil: null,
        principal: humanPrincipal,
        at: T6,
        confirmation: null,
      }),
    ).toThrow(/explicit human confirmation/u);
    const confirmed = harness.desk.act({
      requestId: prefixedId('req', 7_101),
      workspaceId: WORKSPACE_ID,
      cardId: card.cardId,
      action: 'dismissed',
      snoozedUntil: null,
      principal: humanPrincipal,
      at: T6,
      confirmation: {
        confirmedBy: REVIEWER_ID,
        confirmedAt: T6,
        renderedContextSha256: sha256CanonicalJson(card),
      },
    });
    expect(confirmed.receipt.outcome).toBe('confirmed_executed');
    expect(confirmed.receipt.renderedContextSha256).toBe(
      sha256CanonicalJson(card),
    );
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
    const generation = harness.store.countAttentionCardsByDedupe(
      WORKSPACE_ID,
      card.dedupeKey,
    );
    const nextCard = {
      ...card,
      cardId: prefixedId('atc', 42) as typeof card.cardId,
      createdAt: T6,
      expiresAt: '2026-08-12T10:06:00.000Z',
    };
    void generation;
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
    const sweep = harness.desk.sweep(WORKSPACE_ID, T5);
    const card = sweep.emitted[0]!;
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
        at: T6,
      }),
    ).toThrow(/own registered rule/u);
    harness.store.close();
  });
});
