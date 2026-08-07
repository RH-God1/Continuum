import {
  ConstraintRecordSchema,
  type ConstraintRecord,
  type PolicyVerdict,
  type PrincipalKind,
} from '@continuum/contracts';
import { cloneAndFreezeJson } from '@continuum/memory-kernel';
import { scopesOverlap } from '@continuum/memory-domain';

/**
 * The constraint graph answers one machine question — which declared
 * constraints bind THIS proposal — and one human question: why. It never
 * loosens: applicable caps compose by strictest(), so an incorrect or stale
 * constraint can only over-restrict, never authorise. Precision comes from
 * scope, not from trusting the caller's summary of the rule.
 *
 * Idea provenance: continuum_original. The failure it exists to prevent is
 * a real one — a single natural-language sentence ("X is off limits") read
 * later as a blanket ban on everything adjacent to X, because the stored
 * form kept no scope, no exceptions, and no relations.
 */

const VERDICT_SEVERITY: Readonly<Record<PolicyVerdict, number>> = {
  ALLOW: 0,
  CONFIRM_REQUIRED: 1,
  SIMULATION_ONLY: 2,
  FORBIDDEN: 3,
};

export const strictestVerdict = (
  left: PolicyVerdict,
  right: PolicyVerdict,
): PolicyVerdict =>
  VERDICT_SEVERITY[left] >= VERDICT_SEVERITY[right] ? left : right;

export interface ConstraintQuery {
  readonly capabilityId: string;
  readonly principalKind: PrincipalKind;
  readonly scopePath: string;
}

export interface AppliedConstraint {
  readonly constraintId: string;
  readonly statement: string;
  readonly effect: ConstraintRecord['effect'];
  /** Null when the constraint is declarative — it informs but cannot cap. */
  readonly cap: PolicyVerdict | null;
  readonly reason: string;
}

export interface ConstraintResolution {
  readonly applied: readonly AppliedConstraint[];
  /** Constraints in scope that carry no machine cap; surfaced, never silent. */
  readonly advisory: readonly AppliedConstraint[];
  readonly cap: PolicyVerdict | null;
  readonly consideredConstraintIds: readonly string[];
  readonly excluded: readonly {
    readonly constraintId: string;
    readonly reason:
      | 'superseded'
      | 'withdrawn'
      | 'capability_out_of_scope'
      | 'principal_out_of_scope'
      | 'scope_disjoint';
  }[];
}

const capabilityInScope = (
  constraint: ConstraintRecord,
  capabilityId: string,
): boolean => {
  const { capabilityIds, capabilityPrefixes } = constraint.scope;
  if (capabilityIds.length === 0 && capabilityPrefixes.length === 0) {
    // A constraint that names no capability governs the whole surface.
    return true;
  }
  return (
    capabilityIds.includes(capabilityId) ||
    capabilityPrefixes.some((prefix) => capabilityId.startsWith(prefix))
  );
};

const principalInScope = (
  constraint: ConstraintRecord,
  principalKind: PrincipalKind,
): boolean =>
  constraint.scope.principalKinds.length === 0 ||
  constraint.scope.principalKinds.includes(principalKind);

/**
 * Resolve the live constraint set for one query. Superseded and withdrawn
 * constraints are never applied — but they are reported in `excluded`, so
 * "this rule did not bind" is auditable rather than invisible.
 *
 * `does_not_override` is deliberately NOT a mechanism for one constraint to
 * cancel another: both stay live and both caps apply. It records that a
 * later permission does not repeal an earlier prohibition, which is the
 * exact confusion the relation exists to prevent. Repeal is supersession.
 */
export const resolveConstraints = (
  rawConstraints: readonly ConstraintRecord[],
  query: ConstraintQuery,
): ConstraintResolution => {
  const constraints = rawConstraints.map((entry) =>
    ConstraintRecordSchema.parse(entry),
  );
  const applied: AppliedConstraint[] = [];
  const advisory: AppliedConstraint[] = [];
  const excluded: ConstraintResolution['excluded'][number][] = [];
  let cap: PolicyVerdict | null = null;

  for (const constraint of [...constraints].sort((left, right) =>
    left.constraintId.localeCompare(right.constraintId),
  )) {
    if (constraint.status === 'superseded' || constraint.status === 'withdrawn') {
      excluded.push({
        constraintId: constraint.constraintId,
        reason: constraint.status,
      });
      continue;
    }
    if (!capabilityInScope(constraint, query.capabilityId)) {
      excluded.push({
        constraintId: constraint.constraintId,
        reason: 'capability_out_of_scope',
      });
      continue;
    }
    if (!principalInScope(constraint, query.principalKind)) {
      excluded.push({
        constraintId: constraint.constraintId,
        reason: 'principal_out_of_scope',
      });
      continue;
    }
    if (!scopesOverlap(constraint.scope.scopePath, query.scopePath)) {
      excluded.push({
        constraintId: constraint.constraintId,
        reason: 'scope_disjoint',
      });
      continue;
    }
    if (constraint.machineCheck.kind === 'verdict_cap') {
      const entry: AppliedConstraint = {
        constraintId: constraint.constraintId,
        statement: constraint.statement,
        effect: constraint.effect,
        cap: constraint.machineCheck.cap,
        reason: `constraint ${constraint.constraintId} caps ${query.capabilityId} at ${constraint.machineCheck.cap}`,
      };
      applied.push(entry);
      cap = cap === null ? entry.cap! : strictestVerdict(cap, entry.cap!);
    } else {
      advisory.push({
        constraintId: constraint.constraintId,
        statement: constraint.statement,
        effect: constraint.effect,
        cap: null,
        reason: `constraint ${constraint.constraintId} applies to ${query.capabilityId} but declares no machine check`,
      });
    }
  }

  return cloneAndFreezeJson({
    applied,
    advisory,
    cap,
    consideredConstraintIds: constraints
      .map((entry) => entry.constraintId)
      .sort(),
    excluded,
  }) as ConstraintResolution;
};

/**
 * Structural review of a constraint set: cycles and dangling references are
 * defects the graph can detect for itself, and a graph that cannot be
 * explained cannot be trusted to govern actions.
 */
export interface ConstraintGraphIssue {
  readonly constraintId: string;
  readonly issue: 'dangling_relation' | 'relation_cycle' | 'orphan_supersession';
  readonly detail: string;
}

export const auditConstraintGraph = (
  rawConstraints: readonly ConstraintRecord[],
): readonly ConstraintGraphIssue[] => {
  const constraints = rawConstraints.map((entry) =>
    ConstraintRecordSchema.parse(entry),
  );
  const byId = new Map(
    constraints.map((constraint) => [constraint.constraintId, constraint]),
  );
  const issues: ConstraintGraphIssue[] = [];

  for (const constraint of constraints) {
    for (const relation of constraint.relations) {
      if (!byId.has(relation.constraintId)) {
        issues.push({
          constraintId: constraint.constraintId,
          issue: 'dangling_relation',
          detail: `relation ${relation.kind} names unknown constraint ${relation.constraintId}`,
        });
      }
    }
    if (
      constraint.supersedesConstraintId !== null &&
      !byId.has(constraint.supersedesConstraintId)
    ) {
      issues.push({
        constraintId: constraint.constraintId,
        issue: 'orphan_supersession',
        detail: `supersedes unknown constraint ${constraint.supersedesConstraintId}`,
      });
    }
  }

  // Cycle detection over refines/depends_on: those are ordering claims, and
  // a cycle means the set cannot be read in any consistent order.
  const orderingEdges = new Map<string, string[]>();
  for (const constraint of constraints) {
    orderingEdges.set(
      constraint.constraintId,
      constraint.relations
        .filter(
          (relation) =>
            relation.kind === 'refines' || relation.kind === 'depends_on',
        )
        .map((relation) => relation.constraintId)
        .filter((id) => byId.has(id)),
    );
  }
  const state = new Map<string, 'visiting' | 'done'>();
  const walk = (id: string, path: readonly string[]): void => {
    const current = state.get(id);
    if (current === 'done') return;
    if (current === 'visiting') {
      issues.push({
        constraintId: id,
        issue: 'relation_cycle',
        detail: `ordering cycle: ${[...path, id].join(' -> ')}`,
      });
      return;
    }
    state.set(id, 'visiting');
    for (const next of orderingEdges.get(id) ?? []) {
      walk(next, [...path, id]);
    }
    state.set(id, 'done');
  };
  for (const constraint of [...constraints].sort((left, right) =>
    left.constraintId.localeCompare(right.constraintId),
  )) {
    walk(constraint.constraintId, []);
  }

  return Object.freeze(issues.map((issue) => Object.freeze(issue)));
};
