import {
  type CapabilityGap,
  type PlanTaskRecord,
  type PlanTaskStatus,
} from '@continuum/contracts';
import { cloneAndFreezeJson } from '@continuum/memory-kernel';

/**
 * The planning engine turns "suggestions in a chat" into a recoverable
 * state machine. Its one non-negotiable rule: a task is done_verified only
 * when a verification record exists. "The code is written" and "the action
 * ran" are both strictly weaker states, and the engine will not promote
 * across that boundary on its own.
 *
 * Idea provenance: continuum_original (verification-gated completion,
 * capability-gap-derived blocking); goal/task/dependency modelling is
 * industry_standard.
 */

export interface PlanEnvironment {
  /** Capability IDs the registry actually holds. */
  readonly registeredCapabilityIds: readonly string[];
  /** Capability IDs the current principal may actually reach right now. */
  readonly reachableCapabilityIds: readonly string[];
  /** Verified outcome observation ids, by task. */
  readonly verifiedObservationsByTask: Readonly<Record<string, number>>;
  /**
   * Manual conditions proved outside this pure engine. The exact statement
   * and a non-empty evidence identity are both required; absence fails closed.
   */
  readonly manualPreconditionEvidenceByTask?: Readonly<
    Record<
      string,
      readonly { readonly statement: string; readonly evidenceId: string }[]
    >
  >;
}

export interface DerivedTaskState {
  readonly taskId: string;
  readonly currentStatus: PlanTaskStatus;
  readonly derivedStatus: PlanTaskStatus;
  readonly reasons: readonly string[];
  readonly unmetDependencies: readonly string[];
  readonly missingCapabilities: readonly string[];
  readonly unreachableCapabilities: readonly string[];
  readonly unmetManualPreconditions: readonly string[];
}

const TERMINAL: ReadonlySet<PlanTaskStatus> = new Set([
  'done_verified',
  'abandoned',
]);

/**
 * Derive each task's honest status from stored facts. Deterministic and
 * total: the same plan plus the same environment always yields the same
 * derivation, which is what lets the desk show a plan without a background
 * process mutating it.
 */
export const derivePlanState = (
  tasks: readonly PlanTaskRecord[],
  environment: PlanEnvironment,
): readonly DerivedTaskState[] => {
  const registered = new Set(environment.registeredCapabilityIds);
  const reachable = new Set(environment.reachableCapabilityIds);
  const byId = new Map(tasks.map((task) => [task.taskId, task]));

  const results = [...tasks]
    .sort((left, right) => left.taskId.localeCompare(right.taskId))
    .map((task): DerivedTaskState => {
      const reasons: string[] = [];
      const unmetDependencies: string[] = [];
      const missingCapabilities: string[] = [];
      const unreachableCapabilities: string[] = [];
      const unmetManualPreconditions: string[] = [];
      const manualEvidence = new Set(
        (environment.manualPreconditionEvidenceByTask?.[task.taskId] ?? [])
          .filter((entry) => entry.evidenceId.trim().length > 0)
          .map((entry) => entry.statement),
      );

      for (const dependencyId of task.dependsOnTaskIds) {
        const dependency = byId.get(dependencyId);
        if (dependency === undefined) {
          unmetDependencies.push(dependencyId);
          reasons.push(`dependency ${dependencyId} is not in this plan`);
          continue;
        }
        if (dependency.status !== 'done_verified') {
          unmetDependencies.push(dependencyId);
          reasons.push(
            `dependency ${dependencyId} is ${dependency.status}, not done_verified`,
          );
        }
      }

      for (const precondition of task.preconditions) {
        if (precondition.kind === 'task_done') {
          const dependency = byId.get(precondition.taskId);
          if (dependency?.status !== 'done_verified') {
            unmetDependencies.push(precondition.taskId);
            reasons.push(
              `precondition task ${precondition.taskId} is not done_verified`,
            );
          }
        } else if (precondition.kind === 'capability_available') {
          if (!registered.has(precondition.capabilityId)) {
            missingCapabilities.push(precondition.capabilityId);
          } else if (!reachable.has(precondition.capabilityId)) {
            unreachableCapabilities.push(precondition.capabilityId);
          }
        } else {
          if (!manualEvidence.has(precondition.statement)) {
            unmetManualPreconditions.push(precondition.statement);
            reasons.push(
              `manual precondition needs explicit evidence: ${precondition.statement}`,
            );
          }
        }
      }

      for (const capabilityId of task.requiredCapabilityIds) {
        if (!registered.has(capabilityId)) {
          missingCapabilities.push(capabilityId);
          reasons.push(
            `required capability ${capabilityId} is absent from the registry`,
          );
        } else if (!reachable.has(capabilityId)) {
          unreachableCapabilities.push(capabilityId);
          reasons.push(
            `required capability ${capabilityId} is registered but not reachable by the acting principal`,
          );
        }
      }

      const verifiedObservations =
        environment.verifiedObservationsByTask[task.taskId] ?? 0;

      let derivedStatus: PlanTaskStatus = task.status;
      if (TERMINAL.has(task.status)) {
        derivedStatus = task.status;
      } else if (
        missingCapabilities.length > 0 ||
        unreachableCapabilities.length > 0 ||
        unmetDependencies.length > 0 ||
        unmetManualPreconditions.length > 0
      ) {
        derivedStatus = 'blocked';
      } else if (task.status === 'done_unverified') {
        // The one promotion the engine performs — and only when an
        // independent verification record exists for this task.
        derivedStatus =
          verifiedObservations > 0 ? 'done_verified' : 'done_unverified';
        if (verifiedObservations === 0) {
          reasons.push(
            'completion is claimed but no verified outcome observation is bound to this task',
          );
        }
      } else if (task.status === 'pending' || task.status === 'blocked') {
        derivedStatus = 'ready';
        if (task.status === 'blocked') {
          reasons.push(
            'stored status is blocked, but no dependency, capability, or manual precondition is currently unmet',
          );
        }
      }

      return {
        taskId: task.taskId,
        currentStatus: task.status,
        derivedStatus,
        reasons,
        unmetDependencies: [...new Set(unmetDependencies)].sort(),
        missingCapabilities: [...new Set(missingCapabilities)].sort(),
        unreachableCapabilities: [...new Set(unreachableCapabilities)].sort(),
        unmetManualPreconditions: [
          ...new Set(unmetManualPreconditions),
        ].sort(),
      };
    });

  return cloneAndFreezeJson(results) as readonly DerivedTaskState[];
};

/** Cycles make a plan unexecutable; detect them rather than looping forever. */
export const findPlanCycles = (
  tasks: readonly PlanTaskRecord[],
): readonly (readonly string[])[] => {
  const edges = new Map<string, readonly string[]>(
    tasks.map((task) => [
      task.taskId,
      [
        ...task.dependsOnTaskIds,
        ...task.preconditions
          .filter((precondition) => precondition.kind === 'task_done')
          .map((precondition) =>
            precondition.kind === 'task_done' ? precondition.taskId : '',
          ),
      ].filter((id) => id !== ''),
    ]),
  );
  const cycles: string[][] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const walk = (taskId: string, path: readonly string[]): void => {
    const current = state.get(taskId);
    if (current === 'done') return;
    if (current === 'visiting') {
      const start = path.indexOf(taskId);
      cycles.push([...path.slice(start === -1 ? 0 : start), taskId]);
      return;
    }
    state.set(taskId, 'visiting');
    for (const next of edges.get(taskId) ?? []) {
      if (edges.has(next)) walk(next, [...path, taskId]);
    }
    state.set(taskId, 'done');
  };
  for (const taskId of [...edges.keys()].sort()) walk(taskId, []);
  return Object.freeze(cycles.map((cycle) => Object.freeze(cycle)));
};

export interface CapabilityGapSeed {
  readonly requiredCapabilityId: string;
  readonly availability: CapabilityGap['availability'];
  readonly taskId: string;
  readonly goalId: string;
  readonly detail: string;
}

/**
 * Turn derived blockers into honest gap seeds. 'absent' (the registry has
 * never held it) and 'gated' (it exists but this principal cannot reach it)
 * demand different repairs — acquisition versus delegation/consent — and
 * collapsing them is how a system ends up inventing a tool it does not have.
 */
export const deriveCapabilityGaps = (
  tasks: readonly PlanTaskRecord[],
  derived: readonly DerivedTaskState[],
): readonly CapabilityGapSeed[] => {
  const byId = new Map(tasks.map((task) => [task.taskId, task]));
  const seeds: CapabilityGapSeed[] = [];
  for (const state of derived) {
    const task = byId.get(state.taskId);
    if (task === undefined) continue;
    for (const capabilityId of state.missingCapabilities) {
      seeds.push({
        requiredCapabilityId: capabilityId,
        availability: 'absent',
        taskId: task.taskId,
        goalId: task.goalId,
        detail: `task ${task.taskId} requires ${capabilityId}, which the capability registry does not contain; execution is unavailable until it is built and registered`,
      });
    }
    for (const capabilityId of state.unreachableCapabilities) {
      seeds.push({
        requiredCapabilityId: capabilityId,
        availability: 'gated',
        taskId: task.taskId,
        goalId: task.goalId,
        detail: `task ${task.taskId} requires ${capabilityId}, which is registered but not reachable by the acting principal; this is a delegation or consent gap, not a missing tool`,
      });
    }
  }
  return cloneAndFreezeJson(seeds) as readonly CapabilityGapSeed[];
};
