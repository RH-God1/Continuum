import {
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
} from '@continuum/memory-kernel';
import {
  ContinuumSQLiteStore,
  type StoredAttentionItem,
} from '@continuum/storage-sqlite';

import { deterministicId } from './ids.js';
import {
  ATTENTION_RULE_REGISTRY,
  materializeAttentionCard,
  type AttentionCardSeed,
  type AttentionRuleDefinition,
} from './attention-rules.js';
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

export interface RankedAttentionItem {
  readonly item: StoredAttentionItem;
  readonly rankScore: number;
  readonly pushed: boolean;
  readonly rankingRuleset: string;
  /** Last explicit human-view event; null means no view has been recorded. */
  readonly viewedAt: string | null;
}

export interface AttentionSweepResult {
  readonly emitted: readonly AttentionCard[];
  readonly expiredCardIds: readonly string[];
  /** Cards retired early because their deterministic source condition vanished. */
  readonly retiredCardIds: readonly string[];
  readonly resurfacedCardIds: readonly string[];
  readonly skippedOpenDedupe: number;
  readonly skippedHandledDedupe: number;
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
    rule: AttentionRuleDefinition,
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

    const seeds: {
      rule: AttentionRuleDefinition;
      seed: AttentionCardSeed;
    }[] = [];
    for (const rule of ATTENTION_RULE_REGISTRY) {
      for (const seed of rule.derive({
        store: this.#store,
        workspaceId,
        nowIso: now,
      })) {
        seeds.push({ rule, seed });
      }
    }
    const retiredCardIds = this.#retireMissingConditions(
      workspaceId,
      now,
      new Set(seeds.map(({ seed }) => seed.dedupeKey)),
    );

    const openKeys = new Set(
      this.#store
        .listAttentionItems(workspaceId, { states: ['active', 'snoozed'] })
        .map((item) => item.card.dedupeKey),
    );
    // A human dismissal/act is a durable decision about this stable
    // underlying condition. Do not recreate the same card under a fresh ID;
    // a materially new condition must carry a new dedupe key. Expiry remains
    // different: it is system-driven TTL decay and may be derived again.
    const handledKeys = new Set(
      this.#store
        .listAttentionItems(workspaceId, { states: ['dismissed', 'acted'] })
        .map((item) => item.card.dedupeKey),
    );
    const emitted: AttentionCard[] = [];
    const receipts: ExecutionReceipt[] = [];
    let skippedOpenDedupe = 0;
    let skippedHandledDedupe = 0;
    let skippedByEmissionCap = 0;
    // Highest-value candidates spend the daily emission allowance first.
    seeds.sort((a, b) =>
      b.seed.pushPriority !== a.seed.pushPriority
        ? b.seed.pushPriority - a.seed.pushPriority
        : a.seed.dedupeKey < b.seed.dedupeKey
          ? -1
          : 1,
    );
    /**
     * Read the remaining allowance ONCE, before compiling anything.
     *
     * Every seed used to be compiled, decided, and executed even when the
     * daily cap was long exhausted. The over-cap rejection rolled back its
     * transaction but still appended a durable `attention.emit/failed` gate
     * receipt outside it, so a workspace with a backlog manufactured
     * thousands of "failed authority decisions" a day about work it had
     * simply deferred — into an append-only table, with every later sweep
     * (and every store open) re-scanning all of them.
     *
     * Hitting a scheduling cap is not a verdict about a proposal, so it
     * must not leave a verdict behind.
     */
    let remainingAllowance = Math.max(
      0,
      ATTENTION_PUSH_BUDGET -
        this.#store.countRecentCapabilityConsumptions(
          workspaceId,
          'attention.emit',
        ),
    );

    for (const { rule, seed } of seeds) {
      if (openKeys.has(seed.dedupeKey)) {
        skippedOpenDedupe += 1;
        continue;
      }
      if (handledKeys.has(seed.dedupeKey)) {
        skippedHandledDedupe += 1;
        continue;
      }
      const isEffectNotice = seed.kind === 'effect_notice';
      if (!isEffectNotice && remainingAllowance <= 0) {
        // Deferred, not refused: no gate call, no receipt, no row.
        skippedByEmissionCap += 1;
        continue;
      }
      const generation = this.#store.countAttentionCardsByDedupe(
        workspaceId,
        seed.dedupeKey,
      );
      const card = materializeAttentionCard(
        {
          store: this.#store,
          workspaceId,
          nowIso: now,
        },
        rule,
        seed,
      );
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
        if (!isEffectNotice) remainingAllowance -= 1;
      } else if (
        execution.receipt.outcome === 'failed' &&
        (execution.receipt.detail ?? '').includes('daily rate limit')
      ) {
        // A concurrent sweep spent the allowance between the count above
        // and this decision. Rare, and still not a verdict — but the gate
        // has already recorded it, so only the counter is corrected here.
        skippedByEmissionCap += 1;
        remainingAllowance = 0;
      }
    }
    return Object.freeze({
      emitted,
      expiredCardIds,
      retiredCardIds,
      resurfacedCardIds,
      skippedOpenDedupe,
      skippedHandledDedupe,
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
    const viewedAtByCard = new Map<string, string>();
    for (const event of this.#store.listAttentionEvents(workspaceId)) {
      if (event.kind === 'viewed') {
        viewedAtByCard.set(event.cardId, event.occurredAt);
      }
    }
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
        viewedAt: viewedAtByCard.get(entry.item.card.cardId) ?? null,
      })),
    );
  }

  /** Human lifecycle action through the gate. */
  act(input: {
    readonly requestId: string;
    readonly workspaceId: string;
    readonly cardId: string;
    readonly action: 'viewed' | 'dismissed' | 'snoozed' | 'acted';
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

  /**
   * Retire open cards whose registered rule no longer derives their stable
   * condition. The append-only event kind remains `expired` for schema/backward
   * compatibility; an event before card.expiresAt is unambiguously an early
   * condition retirement rather than TTL expiry.
   */
  #retireMissingConditions(
    workspaceId: string,
    now: string,
    liveDedupeKeys: ReadonlySet<string>,
  ): readonly string[] {
    const retired = this.#store
      .listAttentionItems(workspaceId, { states: ['active', 'snoozed'] })
      .filter((item) => !liveDedupeKeys.has(item.card.dedupeKey));
    const events: AttentionLifecycleEvent[] = retired.map((item) => ({
      protocol: 'continuum.attention-event.v1',
      attentionEventId: deterministicId('ate', 'continuum.attention-event.v1', [
        item.card.cardId,
        'condition-retired',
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
        cloneAndFreezeJson(
          events as unknown as JsonValue,
        ) as unknown as AttentionLifecycleEvent[],
      );
    }
    return Object.freeze(retired.map((item) => item.card.cardId));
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
