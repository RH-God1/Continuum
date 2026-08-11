import {
  AttentionCardSchema,
  type AttentionCard,
  type AttentionCardKind,
} from '@continuum/contracts';
import type { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { findCapability as findCapabilityDefinition } from './capabilities.js';
import { deterministicId } from './ids.js';

const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * How far back an executed effect still deserves a notice. Bounded so the
 * rule stays deterministic AND cannot grow without limit as the receipt
 * trail grows.
 */
const NOTIFY_WINDOW_MS = 3 * DAY_MS;

/**
 * A capability worth telling the owner about: one whose effect lands
 * somewhere other than the attention surface. Excluding the attention
 * domain is what stops a notice about a notice.
 */
const notifiableCapability = (capabilityId: string): boolean => {
  const capability = findCapabilityDefinition(capabilityId);
  return capability !== null && capability.effectDomain !== 'attention';
};
const withinNotifyWindow = (completedAt: string, nowIso: string): boolean => {
  const completed = Date.parse(completedAt);
  const now = Date.parse(nowIso);
  return (
    Number.isFinite(completed) &&
    Number.isFinite(now) &&
    completed <= now &&
    now - completed <= NOTIFY_WINDOW_MS
  );
};
const HOURS_72_MS = 72 * 60 * 60 * 1_000;

const trimmed = (value: string, max = 200): string =>
  value.length <= max ? value : `${value.slice(0, max)}…`;

export interface AttentionRuleContext {
  readonly store: ContinuumSQLiteStore;
  readonly workspaceId: string;
  readonly nowIso: string;
}

export interface AttentionCardSeed {
  readonly kind: AttentionCard['kind'];
  readonly title: string;
  readonly body: string;
  readonly relatedMemoryIds: readonly string[];
  readonly relatedSimulationId: string | null;
  readonly dedupeKey: string;
  readonly pushPriority: number;
  readonly ttlMs: number;
}

/**
 * Authority for the worker-rule surface. Each registration owns both its
 * allowed vocabulary and the deterministic derivation that produces the
 * complete card. ProposalGate re-runs this derivation against current store
 * state, so a compromised worker cannot keep the right kind while replacing
 * the title, body, target, priority, TTL, or dedupe identity.
 */
export interface AttentionRuleDefinition {
  readonly ruleId: string;
  readonly ruleVersion: string;
  readonly allowedCardKinds: readonly AttentionCardKind[];
  derive(context: AttentionRuleContext): readonly AttentionCardSeed[];
}

export const ATTENTION_RULE_REGISTRY: readonly AttentionRuleDefinition[] =
  Object.freeze([
    Object.freeze({
      ruleId: 'attention.review-pending',
      ruleVersion: 'v1',
      allowedCardKinds: Object.freeze([
        'review_pending',
        'conflict_open',
      ] as const),
      derive: ({ store, workspaceId }: AttentionRuleContext) =>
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
    }),
    Object.freeze({
      ruleId: 'attention.commitment-open',
      ruleVersion: 'v1',
      allowedCardKinds: Object.freeze(['commitment_due'] as const),
      derive: ({ store, workspaceId }: AttentionRuleContext) =>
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
    }),
    Object.freeze({
      ruleId: 'attention.simulation-ready',
      ruleVersion: 'v1',
      allowedCardKinds: Object.freeze(['simulation_ready'] as const),
      derive: ({ store, workspaceId }: AttentionRuleContext) =>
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
    }),
    Object.freeze({
      ruleId: 'attention.dangling-interaction',
      ruleVersion: 'v1',
      allowedCardKinds: Object.freeze(['dangling_interaction'] as const),
      derive: ({ store, workspaceId }: AttentionRuleContext) =>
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
    }),
    /**
     * The notifyOwner obligation, actually enforced. Capabilities declare
     * `notifyOwner: true` in the registry and the policy carries it into
     * every decision; until this rule existed nothing read it, so the
     * obligation was metadata. Now a successful execution of such a
     * capability deterministically produces a card the owner sees.
     */
    Object.freeze({
      ruleId: 'attention.effect-notice',
      ruleVersion: 'v1',
      allowedCardKinds: Object.freeze(['effect_notice'] as const),
      derive: ({ store, workspaceId, nowIso }: AttentionRuleContext) =>
        store
          .listGateReceipts(workspaceId, {
            since: new Date(
              Date.parse(nowIso) - NOTIFY_WINDOW_MS,
            ).toISOString(),
          })
          .filter(
            (entry) =>
              entry.decision.obligations.notifyOwner &&
              // Never notify about the notification surface itself. An
              // emission is a gate execution that also declares
              // notifyOwner, so without this the rule would notice its own
              // card, emit another, and amplify without bound.
              notifiableCapability(entry.proposal.capabilityId) &&
              (entry.receipt.outcome === 'executed' ||
                entry.receipt.outcome === 'confirmed_executed') &&
              withinNotifyWindow(entry.receipt.completedAt, nowIso),
          )
          .map((entry) => ({
            kind: 'effect_notice' as const,
            title: `已执行需告知的操作：${trimmed(entry.proposal.capabilityId, 60)}`,
            body: `${trimmed(entry.receipt.detail ?? '（无细节）', 400)}（裁决 ${entry.decision.verdict}，回执 ${entry.receipt.outcome}，于 ${entry.receipt.completedAt}）`,
            relatedMemoryIds: [],
            relatedSimulationId: null,
            dedupeKey: `effect_notice:${entry.proposal.proposalId}`,
            pushPriority: 70,
            ttlMs: 3 * DAY_MS,
          })),
    }),
    /**
     * An action whose outcome is not established is the one thing the
     * owner must not discover by accident. Surfacing it is what makes
     * completion_unknown a queue item rather than a silent hole.
     */
    Object.freeze({
      ruleId: 'attention.unsettled-action',
      ruleVersion: 'v1',
      allowedCardKinds: Object.freeze(['action_unsettled'] as const),
      derive: ({ store, workspaceId }: AttentionRuleContext) =>
        store.listUnsettledActions(workspaceId).map((state) => ({
          kind: 'action_unsettled' as const,
          title: `动作结果待确认：${trimmed(state.capabilityId, 60)}`,
          body: `动作 ${state.actionId} 处于 ${state.state}（尝试 ${String(state.attemptNumber)} 次，effectKey ${state.effectKey}）。真实世界状态尚未确定，请执行对账。`,
          relatedMemoryIds: [],
          relatedSimulationId: null,
          dedupeKey: `action_unsettled:${state.actionId}`,
          pushPriority: 95,
          ttlMs: 30 * DAY_MS,
        })),
    }),
    /**
     * A capability the plan needs but the system does not have (absent) or
     * this principal cannot reach (gated). Two different repairs, so the
     * card says which.
     */
    Object.freeze({
      ruleId: 'attention.capability-gap',
      ruleVersion: 'v1',
      allowedCardKinds: Object.freeze(['capability_gap'] as const),
      derive: ({ store, workspaceId }: AttentionRuleContext) =>
        store
          .listAgencyRecords(workspaceId, {
            kinds: ['gap'],
            statuses: ['open', 'acquiring'],
          })
          .flatMap((entry) =>
            entry.record.protocol === 'continuum.capability-gap.v1'
              ? [
                  {
                    kind: 'capability_gap' as const,
                    title: `缺少能力：${trimmed(entry.record.requiredCapabilityId, 60)}（${entry.record.availability}）`,
                    body: trimmed(entry.record.detail, 400),
                    relatedMemoryIds: [],
                    relatedSimulationId: null,
                    dedupeKey: `capability_gap:${entry.record.gapId}`,
                    pushPriority:
                      entry.record.availability === 'absent' ? 60 : 65,
                    ttlMs: 30 * DAY_MS,
                  },
                ]
              : [],
          ),
    }),
    /**
     * A correction produced repair candidates. Continuum never applies
     * them, so if this card is never surfaced the repair never happens.
     */
    Object.freeze({
      ruleId: 'attention.repair-open',
      ruleVersion: 'v1',
      allowedCardKinds: Object.freeze(['repair_open'] as const),
      derive: ({ store, workspaceId }: AttentionRuleContext) =>
        store
          .listAgencyRecords(workspaceId, {
            kinds: ['repair'],
            statuses: ['open'],
          })
          .flatMap((entry) =>
            entry.record.protocol === 'continuum.repair-proposal.v1'
              ? [
                  {
                    kind: 'repair_open' as const,
                    title: `待决修复：${trimmed(entry.record.correctionSummary, 60)}`,
                    body: `${trimmed(entry.record.recommendation, 400)}（受影响 ${String(entry.record.affected.length)} 项）`,
                    relatedMemoryIds: [],
                    relatedSimulationId: null,
                    dedupeKey: `repair_open:${entry.record.repairProposalId}`,
                    pushPriority: 85,
                    ttlMs: 30 * DAY_MS,
                  },
                ]
              : [],
          ),
    }),
  ]);

const RULE_INDEX = new Map(
  ATTENTION_RULE_REGISTRY.map((definition) => [
    `${definition.ruleId}@${definition.ruleVersion}`,
    definition,
  ]),
);

if (RULE_INDEX.size !== ATTENTION_RULE_REGISTRY.length) {
  throw new Error('attention rule registry contains duplicate identities');
}

for (const definition of ATTENTION_RULE_REGISTRY) {
  if (
    definition.allowedCardKinds.length === 0 ||
    new Set(definition.allowedCardKinds).size !==
      definition.allowedCardKinds.length
  ) {
    throw new Error(
      `attention rule ${definition.ruleId}@${definition.ruleVersion} has an empty or duplicate card-kind scope`,
    );
  }
}

export const findAttentionRule = (
  ruleId: string,
  ruleVersion: string,
): AttentionRuleDefinition | null =>
  RULE_INDEX.get(`${ruleId}@${ruleVersion}`) ?? null;

export const attentionRuleAllowsCardKind = (
  ruleId: string,
  ruleVersion: string,
  kind: AttentionCardKind,
): boolean =>
  findAttentionRule(ruleId, ruleVersion)?.allowedCardKinds.includes(kind) ??
  false;

export const materializeAttentionCard = (
  context: AttentionRuleContext,
  rule: AttentionRuleDefinition,
  seed: AttentionCardSeed,
): AttentionCard => {
  if (!rule.allowedCardKinds.includes(seed.kind)) {
    throw new Error(
      `attention derivation ${rule.ruleId}@${rule.ruleVersion} emitted unauthorized kind ${seed.kind}`,
    );
  }
  const generation = context.store.countAttentionCardsByDedupe(
    context.workspaceId,
    seed.dedupeKey,
  );
  return AttentionCardSchema.parse({
    protocol: 'continuum.attention-card.v1',
    cardId: deterministicId('atc', 'continuum.attention-card.v1', [
      context.workspaceId,
      seed.dedupeKey,
      generation,
    ]),
    workspaceId: context.workspaceId,
    kind: seed.kind,
    title: seed.title,
    body: seed.body,
    relatedMemoryIds: [...seed.relatedMemoryIds],
    relatedSimulationId: seed.relatedSimulationId,
    ruleId: rule.ruleId,
    ruleVersion: rule.ruleVersion,
    dedupeKey: seed.dedupeKey,
    pushPriority: seed.pushPriority,
    createdAt: context.nowIso,
    expiresAt: new Date(Date.parse(context.nowIso) + seed.ttlMs).toISOString(),
  });
};
