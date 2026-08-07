import {
  AttentionCardSchema,
  type AttentionCard,
  type AttentionCardKind,
} from '@continuum/contracts';
import type { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { deterministicId } from './ids.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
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
