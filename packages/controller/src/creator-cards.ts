/**
 * Creator task cards (W3.3/W3.4) — a DERIVED view, never storage.
 *
 * Open platform tasks live as data in existing authority: an active memory
 * of type `commitment` whose subject follows
 *
 *   open-task:<platform>[:after=<platform>]
 *
 * and whose scopePath ends in `…/tasks/<platform>`. Card states derive from
 * exactly two durable inputs — those memories and the durable Minds task
 * settlement state — so every state (including the autonomous ready-flip of
 * a dependent card when its dependency settles) is recomputable at any time,
 * is idempotent across recomputation, and survives a full restart because
 * both inputs are authority-backed. Zero human input and zero POSTs are
 * involved in a flip: it is the same derivation run over new authority.
 *
 * Provenance: a card that became ready because a dependency settled records
 * which settlement advanced it (the dependency's actionId and settlement
 * time).
 */
import type { MemoryRecord } from '@continuum/contracts';

export interface CreatorCardTaskInput {
  readonly actionId: string;
  readonly taskVariant: string;
  readonly actionState: string;
  /** The task's bound scope path (template v1 records it in privateInput). */
  readonly scopePath: string;
  /** Settlement instant for settled tasks; null before settlement. */
  readonly settledAt: string | null;
  readonly resultRef: { readonly kind: string; readonly id: string } | null;
}

export type CreatorCardState = 'ready' | 'waiting_on' | 'running' | 'settled';

export interface CreatorCard {
  readonly platform: string;
  readonly title: string;
  readonly memoryId: string;
  readonly memoryVersion: number;
  readonly scopePath: string;
  readonly state: CreatorCardState;
  readonly dependsOnPlatform: string | null;
  /** Which settlement advanced this card to ready; null unless it has a
   *  settled dependency. */
  readonly advancedBy: {
    readonly actionId: string;
    readonly settledAt: string | null;
  } | null;
  readonly latestTask: {
    readonly actionId: string;
    readonly actionState: string;
    readonly resultRef: { readonly kind: string; readonly id: string } | null;
  } | null;
}

const OPEN_TASK_SUBJECT = /^open-task:([a-z0-9_-]+)(?::after=([a-z0-9_-]+))?$/u;

const RUNNING_STATES = new Set([
  'requested',
  'authorized',
  'started',
  'completion_unknown',
  'reconciling',
]);

export interface DeriveCreatorCardsInput {
  readonly openTaskMemories: readonly MemoryRecord[];
  readonly tasks: readonly CreatorCardTaskInput[];
}

export const deriveCreatorCards = (
  input: DeriveCreatorCardsInput,
): readonly CreatorCard[] => {
  const parsed = input.openTaskMemories
    .map((memory) => {
      const match = OPEN_TASK_SUBJECT.exec(memory.subject);
      if (match === null || memory.type !== 'commitment') return null;
      return {
        memory,
        platform: match[1] as string,
        dependsOnPlatform: match[2] ?? null,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((left, right) =>
      left.memory.createdAt < right.memory.createdAt
        ? -1
        : left.memory.createdAt > right.memory.createdAt
          ? 1
          : left.platform < right.platform
            ? -1
            : 1,
    );

  const tasksForScope = (scopePath: string): readonly CreatorCardTaskInput[] =>
    input.tasks
      .filter(
        (task) =>
          task.taskVariant === 'creation.continue_work' &&
          task.scopePath === scopePath,
      )
      .sort((left, right) =>
        left.actionId < right.actionId ? -1 : left.actionId > right.actionId ? 1 : 0,
      );

  const settlementFor = (
    scopePath: string,
  ): CreatorCardTaskInput | null =>
    tasksForScope(scopePath).find(
      (task) => task.actionState === 'settled_succeeded',
    ) ?? null;

  const scopeByPlatform = new Map(
    parsed.map((entry) => [entry.platform, entry.memory.scopePath]),
  );

  return parsed.map(({ memory, platform, dependsOnPlatform }) => {
    const own = tasksForScope(memory.scopePath);
    const settled = settlementFor(memory.scopePath);
    const running =
      settled === null
        ? (own.find((task) => RUNNING_STATES.has(task.actionState)) ?? null)
        : null;
    const dependencyScope =
      dependsOnPlatform === null
        ? null
        : (scopeByPlatform.get(dependsOnPlatform) ?? null);
    const dependencySettlement =
      dependencyScope === null ? null : settlementFor(dependencyScope);
    const state: CreatorCardState =
      settled !== null
        ? 'settled'
        : running !== null
          ? 'running'
          : dependsOnPlatform !== null && dependencySettlement === null
            ? 'waiting_on'
            : 'ready';
    const latest = settled ?? running ?? own.at(-1) ?? null;
    return {
      platform,
      title: memory.canonicalClaim,
      memoryId: memory.memoryId,
      memoryVersion: memory.version,
      scopePath: memory.scopePath,
      state,
      dependsOnPlatform,
      advancedBy:
        dependencySettlement === null
          ? null
          : {
              actionId: dependencySettlement.actionId,
              settledAt: dependencySettlement.settledAt,
            },
      latestTask:
        latest === null
          ? null
          : {
              actionId: latest.actionId,
              actionState: latest.actionState,
              resultRef: latest.resultRef,
            },
    };
  });
};
