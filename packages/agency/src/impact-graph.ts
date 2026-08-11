import {
  type ImpactEdge,
  type ImpactNode,
  type RepairAssessment,
} from '@continuum/contracts';
import { cloneAndFreezeJson } from '@continuum/memory-kernel';

/**
 * Correction propagation. When a fact, decision, or constraint is
 * corrected, the question is not "update the record" but "what did we
 * already build, decide, or DO on top of the old version, and which of
 * those survive".
 *
 * Two rules keep this honest:
 *   1. The traversal preserves the path to every affected node. An
 *      unexplained repair claim is itself unverifiable.
 *   2. Nothing is auto-applied. Actions that already touched the world are
 *      classified as repair CANDIDATES; a human decides, and each repair
 *      re-enters the gate as its own confirmed action.
 *
 * Idea provenance: continuum_original.
 */

const nodeKey = (node: ImpactNode): string => `${node.kind}:${node.id}`;

export interface AffectedNode {
  readonly ref: ImpactNode;
  readonly path: readonly ImpactNode[];
  readonly assessment: RepairAssessment;
  readonly reason: string;
}

export interface TraversalOptions {
  /** Guard against pathological graphs; reported, never silent. */
  readonly maxNodes?: number;
  readonly maxDepth?: number;
  /**
   * Action ids whose real-world effect is verified as having happened.
   *
   * Required: when it was optional, omitting it made every already-executed
   * action assess as `needs_reassessment`, so the proposal stated in words
   * "No already-executed effects were found downstream of this correction"
   * about an action that HAD produced a verified effect on disk. Omission
   * answered permissively, on the honesty-critical field.
   */
  readonly executedActionIds: readonly string[];
}

export interface TraversalResult {
  readonly affected: readonly AffectedNode[];
  readonly truncated: boolean;
  readonly truncationReason: string | null;
  readonly visitedCount: number;
}

/**
 * Walk forward from the corrected node along dependency edges: X depends_on
 * / derived_from the corrected node means X may no longer hold; X produced
 * an external object means the object may need repair.
 */
export const traverseImpact = (
  edges: readonly ImpactEdge[],
  corrected: ImpactNode,
  options: TraversalOptions,
): TraversalResult => {
  const maxNodes = options.maxNodes ?? 64;
  const maxDepth = options.maxDepth ?? 8;
  const executedActions = new Set(options.executedActionIds);

  // Dependents of N: everything that declared it depends_on / derived_from
  // N, plus everything N produced or affects.
  const dependents = new Map<string, { to: ImpactNode; edge: ImpactEdge }[]>();
  for (const edge of [...edges].sort((left, right) =>
    left.impactEdgeId.localeCompare(right.impactEdgeId),
  )) {
    const anchor =
      edge.edgeKind === 'depends_on' || edge.edgeKind === 'derived_from'
        ? nodeKey(edge.to)
        : nodeKey(edge.from);
    const dependent =
      edge.edgeKind === 'depends_on' || edge.edgeKind === 'derived_from'
        ? edge.from
        : edge.to;
    const bucket = dependents.get(anchor) ?? [];
    bucket.push({ to: dependent, edge });
    dependents.set(anchor, bucket);
  }

  const affected: AffectedNode[] = [];
  const seen = new Set<string>([nodeKey(corrected)]);
  let truncated = false;
  let truncationReason: string | null = null;
  let visitedCount = 0;

  let frontier: { node: ImpactNode; path: readonly ImpactNode[] }[] = [
    { node: corrected, path: [corrected] },
  ];

  for (let depth = 0; depth < maxDepth && frontier.length > 0; depth += 1) {
    const next: { node: ImpactNode; path: readonly ImpactNode[] }[] = [];
    for (const current of frontier) {
      for (const step of dependents.get(nodeKey(current.node)) ?? []) {
        const key = nodeKey(step.to);
        if (seen.has(key)) continue;
        if (affected.length >= maxNodes) {
          truncated = true;
          truncationReason = `traversal stopped at the ${String(maxNodes)}-node bound; the impact set is larger than this report`;
          break;
        }
        seen.add(key);
        visitedCount += 1;
        const path = [...current.path, step.to];
        affected.push({
          ref: step.to,
          path,
          ...assess(step.to, executedActions),
        });
        next.push({ node: step.to, path });
      }
      if (truncated) break;
    }
    if (truncated) break;
    frontier = next;
  }
  if (!truncated && frontier.length > 0) {
    truncated = true;
    truncationReason = `traversal stopped at depth ${String(maxDepth)}; deeper dependents were not examined`;
  }

  return cloneAndFreezeJson({
    affected,
    truncated,
    truncationReason,
    visitedCount,
  }) as TraversalResult;
};

const assess = (
  node: ImpactNode,
  executedActions: ReadonlySet<string>,
): { assessment: RepairAssessment; reason: string } => {
  switch (node.kind) {
    case 'action':
      return executedActions.has(node.id)
        ? {
            assessment: 'already_executed_repair_candidate',
            reason:
              'this action already produced a verified real-world effect built on the corrected fact; reversing or amending it needs a human decision and its own gated action',
          }
        : {
            assessment: 'needs_reassessment',
            reason:
              'this action was planned or attempted on the corrected fact but has no verified effect; re-derive it before running',
          };
    case 'external_object':
      return {
        assessment: 'already_executed_repair_candidate',
        reason:
          'an object outside Continuum was created or changed from the corrected fact; Continuum cannot silently fix it',
      };
    case 'decision':
      return {
        assessment: 'needs_reassessment',
        reason:
          'this decision cited the corrected fact as evidence; confirm the chosen alternative still wins under the correction',
      };
    case 'task':
    case 'goal':
      return {
        assessment: 'needs_reassessment',
        reason:
          'this plan item was derived from the corrected fact; its completion condition may no longer be the right one',
      };
    case 'constraint':
    case 'intent':
      return {
        assessment: 'needs_reassessment',
        reason:
          'this declaration was justified by the corrected fact; check whether its scope or effect should change',
      };
    default:
      return {
        assessment: 'needs_reassessment',
        reason:
          'this record depends on the corrected fact and has not been re-checked',
      };
  }
};

export interface RepairRecommendation {
  readonly summary: string;
  readonly stillValid: readonly ImpactNode[];
  readonly needsReassessment: readonly ImpactNode[];
  readonly repairCandidates: readonly ImpactNode[];
}

/**
 * Turn a traversal into an owner-readable recommendation. Deliberately
 * conservative in one direction only: it never claims something is fine —
 * "still valid" is populated by explicit human assessment upstream, not by
 * the traversal — and it always names what it could not decide.
 */
export const summarizeRepair = (
  correctionSummary: string,
  result: TraversalResult,
): RepairRecommendation => {
  const byAssessment = (assessment: RepairAssessment): readonly ImpactNode[] =>
    result.affected
      .filter((entry) => entry.assessment === assessment)
      .map((entry) => entry.ref);

  const candidates = byAssessment('already_executed_repair_candidate');
  const reassess = byAssessment('needs_reassessment');
  const parts = [
    `Correction: ${correctionSummary}.`,
    candidates.length > 0
      ? `${String(candidates.length)} item(s) already produced real-world effects and need an explicit repair decision — Continuum will not undo them on its own.`
      : 'No already-executed effects were found downstream of this correction.',
    reassess.length > 0
      ? `${String(reassess.length)} item(s) were derived from the corrected fact and should be re-derived before further work.`
      : 'No derived plans or decisions require re-derivation.',
  ];
  if (result.truncated && result.truncationReason !== null) {
    parts.push(`Coverage limit: ${result.truncationReason}.`);
  }
  return cloneAndFreezeJson({
    summary: parts.join(' '),
    stillValid: byAssessment('still_valid'),
    needsReassessment: reassess,
    repairCandidates: candidates,
  }) as RepairRecommendation;
};
