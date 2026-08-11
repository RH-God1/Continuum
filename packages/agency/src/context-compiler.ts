import {
  ContextPackageSchema,
  type CapabilityGap,
  type ConstraintRecord,
  type ContextPackage,
  type DecisionRecord,
  type GoalRecord,
  type IntentRecord,
  type PlanTaskRecord,
  type PolicyVerdict,
} from '@continuum/contracts';
import { cloneAndFreezeJson, sha256CanonicalJson } from '@continuum/memory-kernel';
import { scopesOverlap } from '@continuum/memory-domain';

/**
 * The context compiler is the membrane between stored authority and any
 * reasoning seat. Nothing reaches a Mind by simply existing in the
 * database: superseded declarations, out-of-scope records, and rejected
 * memories are filtered out — and every filtered item is listed in
 * `excluded` with its reason, so the withheld set is auditable instead of
 * invisible.
 *
 * Idea provenance: continuum_original (the exclusion audit and the
 * self-excluding content hash); the general "compile a context package
 * rather than concatenating history" shape is industry_standard.
 */

export interface CompilableMemory {
  readonly memoryId: string;
  readonly statement: string;
  readonly scopePath: string;
  readonly status: string;
}

export interface CompilableCapability {
  readonly capabilityId: string;
  readonly riskLevel: 'low' | 'medium' | 'high';
  readonly mindVerdictPreview: PolicyVerdict;
}

export interface ContextCompilerInput {
  readonly contextId: string;
  readonly workspaceId: string;
  readonly purpose: string;
  readonly scopePath: string;
  readonly goalId: string | null;
  readonly intents: readonly IntentRecord[];
  readonly constraints: readonly ConstraintRecord[];
  readonly decisions: readonly DecisionRecord[];
  readonly goals: readonly GoalRecord[];
  readonly tasks: readonly PlanTaskRecord[];
  readonly memories: readonly CompilableMemory[];
  readonly openAttentionCardIds: readonly string[];
  readonly capabilities: readonly CompilableCapability[];
  readonly capabilityGaps: readonly CapabilityGap[];
  readonly unknowns: readonly string[];
  readonly conflicts: readonly string[];
  readonly compiledAt: string;
}

/** Deterministic caps so a package cannot silently blow past its schema. */
const LIMITS = Object.freeze({
  intents: 32,
  constraints: 64,
  decisions: 32,
  memories: 128,
  goals: 32,
  tasks: 64,
  attention: 32,
  capabilities: 64,
  gaps: 32,
});

type Excluded = ContextPackage['excluded'][number];

const budgetTrim = <T>(
  entries: readonly T[],
  limit: number,
  ref: (entry: T) => Excluded['ref'],
  excluded: Excluded[],
): readonly T[] => {
  if (entries.length <= limit) return entries;
  for (const dropped of entries.slice(limit)) {
    excluded.push({ ref: ref(dropped), reason: 'budget' });
  }
  return entries.slice(0, limit);
};

/**
 * Cap a free-text list, replacing the tail with an explicit note rather
 * than dropping it silently.
 */
const withOverflowNote = (
  entries: readonly string[],
  limit: number,
  label: string,
  excluded: Excluded[],
): readonly string[] => {
  if (entries.length <= limit) return [...entries];
  const kept = entries.slice(0, limit - 1);
  entries.slice(limit - 1).forEach((entry, offset) => {
    excluded.push({
      ref: {
        kind: 'external_object',
        id: `context-budget:${label}:${String(limit - 1 + offset)}:${sha256CanonicalJson(entry)}`,
      },
      reason: 'budget',
    });
  });
  return [
    ...kept,
    `(+${String(entries.length - kept.length)} further ${label} entries omitted by the context budget)`,
  ];
};

const withExclusionOverflow = (
  entries: readonly Excluded[],
  limit: number,
): readonly Excluded[] => {
  if (entries.length <= limit) return [...entries];
  const kept = entries.slice(0, limit - 1);
  return [
    ...kept,
    {
      ref: {
        kind: 'external_object' as const,
        id: `context-budget:${String(entries.length - kept.length)}-further-exclusions-not-listed`,
      },
      reason: 'budget' as const,
    },
  ];
};

/**
 * Compile the verified world-slice. Ordering is deterministic (by id) so
 * the same stored state always produces the same package and the same
 * content hash — which is what lets a receipt bind the exact slice a
 * reasoning seat saw.
 */
export const compileContextPackage = (
  input: ContextCompilerInput,
): ContextPackage => {
  const excluded: Excluded[] = [];
  const requestedGoal =
    input.goalId === null
      ? null
      : input.goals.find((goal) => goal.goalId === input.goalId) ?? null;
  const requestedIntentIds = new Set(requestedGoal?.intentIds ?? []);
  const requestedDecisionIds = new Set(
    requestedGoal?.decisionRecordIds ?? [],
  );
  const requestedTaskIds = new Set(
    input.goalId === null
      ? []
      : input.tasks
          .filter((task) => task.goalId === input.goalId)
          .map((task) => task.taskId),
  );

  const activeIntents = [...input.intents]
    .sort((left, right) => left.intentId.localeCompare(right.intentId))
    .filter((intent) => {
      if (intent.status !== 'active') {
        excluded.push({
          ref: { kind: 'intent', id: intent.intentId },
          reason: intent.status === 'superseded' ? 'superseded' : 'withdrawn',
        });
        return false;
      }
      if (!scopesOverlap(intent.scope.scopePath, input.scopePath)) {
        excluded.push({
          ref: { kind: 'intent', id: intent.intentId },
          reason: 'out_of_scope',
        });
        return false;
      }
      if (input.goalId !== null && !requestedIntentIds.has(intent.intentId)) {
        excluded.push({
          ref: { kind: 'intent', id: intent.intentId },
          reason: 'out_of_scope',
        });
        return false;
      }
      return true;
    });

  const activeConstraints = [...input.constraints]
    .sort((left, right) => left.constraintId.localeCompare(right.constraintId))
    .filter((constraint) => {
      if (constraint.status !== 'active') {
        excluded.push({
          ref: { kind: 'constraint', id: constraint.constraintId },
          reason:
            constraint.status === 'superseded' ? 'superseded' : 'withdrawn',
        });
        return false;
      }
      // Constraints are deliberately NOT scope-filtered out of the package
      // even when their scope is narrower than the query: a reasoning seat
      // that cannot see a nearby prohibition will propose across it.
      return true;
    });

  const relevantDecisions = [...input.decisions]
    .sort((left, right) =>
      left.decisionRecordId.localeCompare(right.decisionRecordId),
    )
    .filter((decision) => {
      if (decision.status !== 'active') {
        excluded.push({
          ref: { kind: 'decision', id: decision.decisionRecordId },
          reason: 'superseded',
        });
        return false;
      }
      if (
        input.goalId !== null &&
        !requestedDecisionIds.has(decision.decisionRecordId)
      ) {
        excluded.push({
          ref: { kind: 'decision', id: decision.decisionRecordId },
          reason: 'out_of_scope',
        });
        return false;
      }
      return true;
    });

  const approvedMemories = [...input.memories]
    .sort((left, right) => left.memoryId.localeCompare(right.memoryId))
    .filter((memory) => {
      if (memory.status !== 'active') {
        excluded.push({
          ref: { kind: 'memory', id: memory.memoryId },
          reason: memory.status === 'rejected' ? 'rejected' : 'out_of_scope',
        });
        return false;
      }
      if (!scopesOverlap(memory.scopePath, input.scopePath)) {
        excluded.push({
          ref: { kind: 'memory', id: memory.memoryId },
          reason: 'out_of_scope',
        });
        return false;
      }
      return true;
    })
    .map((memory) => ({
      memoryId: memory.memoryId,
      statement: memory.statement,
      scopePath: memory.scopePath,
    }));

  const openGoals = [...input.goals]
    .sort((left, right) => left.goalId.localeCompare(right.goalId))
    .filter((goal) => {
      if (goal.status !== 'open') {
        excluded.push({
          ref: { kind: 'goal', id: goal.goalId },
          reason: 'out_of_scope',
        });
        return false;
      }
      if (input.goalId !== null && goal.goalId !== input.goalId) {
        excluded.push({
          ref: { kind: 'goal', id: goal.goalId },
          reason: 'out_of_scope',
        });
        return false;
      }
      return true;
    });

  const openGoalIds = new Set(openGoals.map((goal) => goal.goalId));
  const openTasks = [...input.tasks]
    .sort((left, right) => left.taskId.localeCompare(right.taskId))
    .filter((task) => {
      const terminal =
        task.status === 'done_verified' || task.status === 'abandoned';
      const outsideRequestedGoal =
        input.goalId !== null && task.goalId !== input.goalId;
      if (terminal || outsideRequestedGoal || !openGoalIds.has(task.goalId)) {
        excluded.push({
          ref: { kind: 'task', id: task.taskId },
          reason: 'out_of_scope',
        });
        return false;
      }
      return true;
    });

  const openGaps = [...input.capabilityGaps]
    .sort((left, right) => left.gapId.localeCompare(right.gapId))
    .filter((gap) => {
      if (gap.status === 'resolved' || gap.status === 'rejected') {
        excluded.push({
          ref: { kind: 'external_object', id: gap.gapId },
          reason: 'out_of_scope',
        });
        return false;
      }
      if (
        input.goalId !== null &&
        gap.neededForGoalId !== input.goalId &&
        (gap.neededForTaskId === null ||
          !requestedTaskIds.has(gap.neededForTaskId))
      ) {
        excluded.push({
          ref: { kind: 'external_object', id: gap.gapId },
          reason: 'out_of_scope',
        });
        return false;
      }
      return true;
    });

  const capabilities = [...input.capabilities].sort((left, right) =>
    left.capabilityId.localeCompare(right.capabilityId),
  );

  const draft = {
    protocol: 'continuum.context-package.v1' as const,
    contextId: input.contextId,
    workspaceId: input.workspaceId,
    purpose: input.purpose,
    scopePath: input.scopePath,
    goalId: input.goalId,
    activeIntents: budgetTrim(
      activeIntents,
      LIMITS.intents,
      (intent) => ({ kind: 'intent' as const, id: intent.intentId }),
      excluded,
    ),
    activeConstraints: budgetTrim(
      activeConstraints,
      LIMITS.constraints,
      (constraint) => ({
        kind: 'constraint' as const,
        id: constraint.constraintId,
      }),
      excluded,
    ),
    relevantDecisions: budgetTrim(
      relevantDecisions,
      LIMITS.decisions,
      (decision) => ({
        kind: 'decision' as const,
        id: decision.decisionRecordId,
      }),
      excluded,
    ),
    approvedMemories: budgetTrim(
      approvedMemories,
      LIMITS.memories,
      (memory) => ({ kind: 'memory' as const, id: memory.memoryId }),
      excluded,
    ),
    openGoals: budgetTrim(
      openGoals,
      LIMITS.goals,
      (goal) => ({ kind: 'goal' as const, id: goal.goalId }),
      excluded,
    ),
    openTasks: budgetTrim(
      openTasks,
      LIMITS.tasks,
      (task) => ({ kind: 'task' as const, id: task.taskId }),
      excluded,
    ),
    openAttentionCardIds: budgetTrim(
      [...input.openAttentionCardIds].sort(),
      LIMITS.attention,
      (cardId) => ({ kind: 'external_object' as const, id: `attention:${cardId}` }),
      excluded,
    ),
    availableCapabilities: budgetTrim(
      capabilities,
      LIMITS.capabilities,
      (capability) => ({
        kind: 'external_object' as const,
        id: `capability:${capability.capabilityId}`,
      }),
      excluded,
    ),
    capabilityGaps: budgetTrim(
      openGaps,
      LIMITS.gaps,
      (gap) => ({ kind: 'external_object' as const, id: gap.gapId }),
      excluded,
    ),
    unknowns: withOverflowNote(input.unknowns, 32, 'unknown', excluded),
    conflicts: withOverflowNote(input.conflicts, 32, 'conflict', excluded),
    // The exclusion audit is itself capped, so it must say when it was cut.
    // A silently truncated "here is everything withheld" list is the same
    // dishonesty the audit exists to prevent.
    excluded: withExclusionOverflow(excluded, 128),
    compiledAt: input.compiledAt,
  };

  // The hash covers the package with the hash field itself absent, so a
  // receipt can bind the exact compiled slice without circularity.
  const contentSha256 = sha256CanonicalJson(
    cloneAndFreezeJson(draft as unknown as Record<string, unknown>) as never,
  );
  return ContextPackageSchema.parse({ ...draft, contentSha256 });
};
