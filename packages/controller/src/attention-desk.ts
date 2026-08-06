import {
  AttentionCardSchema,
  CanonicalTimestampSchema,
  WorkspaceIdSchema,
  type AttentionCard,
  type AttentionLifecycleEvent,
  type ExecutionReceipt,
  type PrincipalBinding,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  type JsonValue,
} from '@continuum/diel-memory-kernel';
import {
  ContinuumSQLiteStore,
  type StoredAttentionItem,
} from '@continuum/storage-sqlite';

import { deterministicId } from './ids.js';
import {
  ProposalGate,
  type GateConfirmation,
} from './proposal-gate.js';

export const ATTENTION_WORKER_SERVICE_ID =
  'svc_00000000-0000-4000-8000-000000000301';

/** ADR-002 hard cap: at most this many cards are ever pushed. */
export const ATTENTION_PUSH_BUDGET = 7;

/** Versioned deterministic ranking rules; dismissals feed back here. */
export const ATTENTION_RANKING_RULESET = 'v1';

const DISMISSAL_FEEDBACK_WINDOW_MS = 7 * 24 * 60 * 60 * 1_000;
const DISMISSAL_PENALTY_PER_HIT = 10;
const DISMISSAL_PENALTY_CAP = 30;
const AGE_DECAY_PER_DAY = 5;

const DAY_MS = 24 * 60 * 60 * 1_000;
const HOURS_72_MS = 72 * 60 * 60 * 1_000;

interface RuleContext {
  readonly store: ContinuumSQLiteStore;
  readonly workspaceId: string;
  readonly nowIso: string;
}

interface CardSeed {
  readonly kind: AttentionCard['kind'];
  readonly title: string;
  readonly body: string;
  readonly relatedMemoryIds: readonly string[];
  readonly relatedSimulationId: string | null;
  readonly dedupeKey: string;
  readonly pushPriority: number;
  readonly ttlMs: number;
}

interface AttentionRule {
  readonly ruleId: string;
  readonly ruleVersion: string;
  derive(context: RuleContext): readonly CardSeed[];
}

const trimmed = (value: string, max = 200): string =>
  value.length <= max ? value : `${value.slice(0, max)}…`;

/**
 * The registered deterministic worker rules (ADR-002: a worker may emit
 * only what its registered rule declares; the rule identity travels in the
 * principal binding and on every card).
 */
export const ATTENTION_RULES: readonly AttentionRule[] = [
  {
    ruleId: 'attention.review-pending',
    ruleVersion: 'v1',
    derive: ({ store, workspaceId }) =>
      store
        .listMemories(workspaceId)
        .filter(
          (memory) =>
            memory.status === 'pending_review' ||
            memory.status === 'conflicted',
        )
        .map((memory) => ({
          kind:
            memory.status === 'conflicted'
              ? ('conflict_open' as const)
              : ('review_pending' as const),
          title:
            memory.status === 'conflicted'
              ? `冲突待裁决：${trimmed(memory.subject, 60)}`
              : `候选待审：${trimmed(memory.subject, 60)}`,
          body: `${trimmed(memory.canonicalClaim)}（scope ${memory.scopePath}，v${String(memory.version)}）`,
          relatedMemoryIds: [memory.memoryId],
          relatedSimulationId: null,
          dedupeKey: `${memory.status === 'conflicted' ? 'conflict_open' : 'review_pending'}:${memory.memoryId}`,
          pushPriority: memory.status === 'conflicted' ? 90 : 80,
          ttlMs: 7 * DAY_MS,
        })),
  },
  {
    ruleId: 'attention.commitment-open',
    ruleVersion: 'v1',
    derive: ({ store, workspaceId }) =>
      store
        .listMemories(workspaceId)
        .filter(
          (memory) =>
            memory.status === 'active' && memory.type === 'commitment',
        )
        .map((memory) => ({
          kind: 'commitment_due' as const,
          title: `承诺在册：${trimmed(memory.subject, 60)}`,
          body: trimmed(memory.canonicalClaim),
          relatedMemoryIds: [memory.memoryId],
          relatedSimulationId: null,
          dedupeKey: `commitment_due:${memory.memoryId}`,
          pushPriority: 75,
          ttlMs: 7 * DAY_MS,
        })),
  },
  {
    ruleId: 'attention.simulation-ready',
    ruleVersion: 'v1',
    derive: ({ store, workspaceId }) =>
      store.listSimulationRecords(workspaceId).map((record) => ({
        kind: 'simulation_ready' as const,
        title: `延续草稿就绪：${trimmed(record.brief, 60)}`,
        body: record.concepts
          .map((concept, index) => `${String(index + 1)}. ${concept.title}`)
          .join('；'),
        relatedMemoryIds: [],
        relatedSimulationId: record.simulationId,
        dedupeKey: `simulation_ready:${record.simulationId}`,
        pushPriority: 60,
        ttlMs: HOURS_72_MS,
      })),
  },
  {
    ruleId: 'attention.dangling-interaction',
    ruleVersion: 'v1',
    derive: ({ store, workspaceId }) =>
      store
        .listDanglingMindsInteractions()
        .filter((interaction) => interaction.workspaceId === workspaceId)
        .map((interaction) => ({
        kind: 'dangling_interaction' as const,
        title: `悬空 Minds 调用：${interaction.task}`,
        body: `interaction ${interaction.interactionId} 只有 STARTED 记录；平台侧可能已产生回复并计费，重试是新的消耗（LIMITATIONS 12）。`,
          relatedMemoryIds: [],
          relatedSimulationId: null,
          dedupeKey: `dangling_interaction:${interaction.interactionId}`,
          pushPriority: 70,
          ttlMs: 2 * DAY_MS,
        })),
  },
];

export interface RankedAttentionItem {
  readonly item: StoredAttentionItem;
  readonly rankScore: number;
  readonly pushed: boolean;
  readonly rankingRuleset: string;
}

export interface AttentionSweepResult {
  readonly emitted: readonly AttentionCard[];
  readonly expiredCardIds: readonly string[];
  readonly resurfacedCardIds: readonly string[];
  readonly skippedOpenDedupe: number;
  readonly skippedByEmissionCap: number;
  readonly receipts: readonly ExecutionReceipt[];
}

export interface AttentionDeskOptions {
  readonly store: ContinuumSQLiteStore;
  readonly gate: ProposalGate;
}

/**
 * Step 11: the attention desk. Derivation is deterministic per registered
 * rule; every emission travels the proposal gate as the worker principal;
 * the push budget is a hard display cap (everything else stays queryable);
 * TTL expiry and snooze resurfacing are clock-truth maintenance events; and
 * dismissals feed the versioned ranking penalty.
 */
export class AttentionDeskController {
  readonly #store: ContinuumSQLiteStore;
  readonly #gate: ProposalGate;

  constructor(options: AttentionDeskOptions) {
    this.#store = options.store;
    this.#gate = options.gate;
  }

  #workerPrincipal(
    workspaceId: string,
    rule: AttentionRule,
  ): PrincipalBinding {
    return {
      protocol: 'continuum.principal-binding.v1',
      principalId: ATTENTION_WORKER_SERVICE_ID,
      kind: 'worker',
      displayName: `attention worker ${rule.ruleId}`,
      workspaceId,
      mindId: null,
      ruleId: rule.ruleId,
      ruleVersion: rule.ruleVersion,
    };
  }

  sweep(rawWorkspaceId: string, atIso: string): AttentionSweepResult {
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const now = CanonicalTimestampSchema.parse(atIso);
    const expiredCardIds = this.#expireOverdue(workspaceId, now);
    const resurfacedCardIds = this.#resurfaceSnoozed(workspaceId, now);

    const openKeys = new Set(
      this.#store
        .listAttentionItems(workspaceId, { states: ['active', 'snoozed'] })
        .map((item) => item.card.dedupeKey),
    );
    const emitted: AttentionCard[] = [];
    const receipts: ExecutionReceipt[] = [];
    let skippedOpenDedupe = 0;
    let skippedByEmissionCap = 0;
    const seeds: { rule: AttentionRule; seed: CardSeed }[] = [];
    for (const rule of ATTENTION_RULES) {
      for (const seed of rule.derive({
        store: this.#store,
        workspaceId,
        nowIso: now,
      })) {
        seeds.push({ rule, seed });
      }
    }
    // Highest-value candidates spend the daily emission allowance first.
    seeds.sort((a, b) =>
      b.seed.pushPriority !== a.seed.pushPriority
        ? b.seed.pushPriority - a.seed.pushPriority
        : a.seed.dedupeKey < b.seed.dedupeKey
          ? -1
          : 1,
    );
    for (const { rule, seed } of seeds) {
      if (openKeys.has(seed.dedupeKey)) {
        skippedOpenDedupe += 1;
        continue;
      }
      const generation = this.#store.countAttentionCardsByDedupe(
        workspaceId,
        seed.dedupeKey,
      );
      const card = AttentionCardSchema.parse({
        protocol: 'continuum.attention-card.v1',
        cardId: deterministicId('atc', 'continuum.attention-card.v1', [
          workspaceId,
          seed.dedupeKey,
          generation,
        ]),
        workspaceId,
        kind: seed.kind,
        title: seed.title,
        body: seed.body,
        relatedMemoryIds: [...seed.relatedMemoryIds],
        relatedSimulationId: seed.relatedSimulationId,
        ruleId: rule.ruleId,
        ruleVersion: rule.ruleVersion,
        dedupeKey: seed.dedupeKey,
        pushPriority: seed.pushPriority,
        createdAt: now,
        expiresAt: new Date(Date.parse(now) + seed.ttlMs).toISOString(),
      });
      const compiled = this.#gate.compileAttentionEmission({
        requestId: deterministicId('req', 'continuum.attention-emission.v1', [
          workspaceId,
          seed.dedupeKey,
          generation,
        ]) as `req_${string}`,
        workspaceId,
        card,
        principal: this.#workerPrincipal(workspaceId, rule),
        at: now,
      });
      const decision = this.#gate.decide(compiled, now);
      const execution = this.#gate.execute(compiled, decision, {
        now,
        confirmation: null,
      });
      receipts.push(execution.receipt);
      if (execution.receipt.outcome === 'executed') {
        emitted.push(card);
        openKeys.add(seed.dedupeKey);
      } else if (
        execution.receipt.outcome === 'failed' &&
        (execution.receipt.detail ?? '').includes('daily emission cap')
      ) {
        skippedByEmissionCap += 1;
      }
    }
    return Object.freeze({
      emitted,
      expiredCardIds,
      resurfacedCardIds,
      skippedOpenDedupe,
      skippedByEmissionCap,
      receipts,
    });
  }

  /**
   * The pushed set: TTL-live active cards ranked by the versioned rules,
   * hard-capped by the push budget. Everything else remains queryable but
   * is never pushed (ADR-002).
   */
  ranked(rawWorkspaceId: string, atIso: string): readonly RankedAttentionItem[] {
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const now = CanonicalTimestampSchema.parse(atIso);
    const nowMs = Date.parse(now);
    const dismissals = this.#store.countAttentionDismissalsByKind(
      workspaceId,
      new Date(nowMs - DISMISSAL_FEEDBACK_WINDOW_MS).toISOString(),
    );
    const live = this.#store
      .listAttentionItems(workspaceId, { states: ['active'] })
      .filter((item) => item.card.expiresAt > now);
    const scored = live.map((item) => {
      const dismissPenalty = Math.min(
        DISMISSAL_PENALTY_CAP,
        (dismissals[item.card.kind] ?? 0) * DISMISSAL_PENALTY_PER_HIT,
      );
      const ageDays = Math.max(
        0,
        (nowMs - Date.parse(item.card.createdAt)) / DAY_MS,
      );
      const ageDecay = Math.floor(ageDays) * AGE_DECAY_PER_DAY;
      return {
        item,
        rankScore: Math.max(
          0,
          item.card.pushPriority - dismissPenalty - ageDecay,
        ),
      };
    });
    scored.sort((a, b) =>
      b.rankScore !== a.rankScore
        ? b.rankScore - a.rankScore
        : a.item.card.cardId < b.item.card.cardId
          ? -1
          : 1,
    );
    return Object.freeze(
      scored.map((entry, index) => ({
        ...entry,
        pushed: index < ATTENTION_PUSH_BUDGET,
        rankingRuleset: ATTENTION_RANKING_RULESET,
      })),
    );
  }

  /** Human lifecycle action through the gate. */
  act(input: {
    readonly requestId: string;
    readonly workspaceId: string;
    readonly cardId: string;
    readonly action: 'dismissed' | 'snoozed' | 'acted';
    readonly snoozedUntil: string | null;
    readonly principal: PrincipalBinding;
    readonly at: string;
    readonly confirmation: GateConfirmation | null;
  }): { readonly receipt: ExecutionReceipt; readonly event: unknown } {
    const compiled = this.#gate.compileAttentionAction({
      requestId: input.requestId as `req_${string}`,
      workspaceId: input.workspaceId,
      cardId: input.cardId as `atc_${string}`,
      action: input.action,
      snoozedUntil: input.snoozedUntil,
      principal: input.principal,
      at: input.at,
    });
    const decision = this.#gate.decide(compiled, input.at);
    const execution = this.#gate.execute(compiled, decision, {
      now: input.at,
      confirmation: input.confirmation,
    });
    return { receipt: execution.receipt, event: execution.result };
  }

  #expireOverdue(workspaceId: string, now: string): readonly string[] {
    const overdue = this.#store
      .listAttentionItems(workspaceId, { states: ['active', 'snoozed'] })
      .filter((item) => item.card.expiresAt <= now);
    const events: AttentionLifecycleEvent[] = overdue.map((item) => ({
      protocol: 'continuum.attention-event.v1',
      attentionEventId: deterministicId('ate', 'continuum.attention-event.v1', [
        item.card.cardId,
        'expired',
        now,
      ]) as AttentionLifecycleEvent['attentionEventId'],
      workspaceId,
      cardId: item.card.cardId,
      kind: 'expired',
      actorPrincipalId: null,
      card: null,
      snoozedUntil: null,
      proposalId: null,
      occurredAt: now,
    }));
    if (events.length > 0) {
      this.#store.appendAttentionEvents(
        cloneAndFreezeJson(events as unknown as JsonValue) as unknown as AttentionLifecycleEvent[],
      );
    }
    return Object.freeze(overdue.map((item) => item.card.cardId));
  }

  #resurfaceSnoozed(workspaceId: string, now: string): readonly string[] {
    const due = this.#store
      .listAttentionItems(workspaceId, { states: ['snoozed'] })
      .filter(
        (item) =>
          item.snoozedUntil !== null &&
          item.snoozedUntil <= now &&
          item.card.expiresAt > now,
      );
    const events: AttentionLifecycleEvent[] = due.map((item) => ({
      protocol: 'continuum.attention-event.v1',
      attentionEventId: deterministicId('ate', 'continuum.attention-event.v1', [
        item.card.cardId,
        'surfaced',
        now,
      ]) as AttentionLifecycleEvent['attentionEventId'],
      workspaceId,
      cardId: item.card.cardId,
      kind: 'surfaced',
      actorPrincipalId: ATTENTION_WORKER_SERVICE_ID,
      card: null,
      snoozedUntil: null,
      proposalId: null,
      occurredAt: now,
    }));
    if (events.length > 0) {
      this.#store.appendAttentionEvents(
        cloneAndFreezeJson(events as unknown as JsonValue) as unknown as AttentionLifecycleEvent[],
      );
    }
    return Object.freeze(due.map((item) => item.card.cardId));
  }
}
