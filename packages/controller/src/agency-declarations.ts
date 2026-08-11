import {
  AgencyEventSchema,
  AgencyRecordSchema,
  ImpactEdgeSchema,
  agencyRecordId,
  agencyRecordKind,
  type AgencyEvent,
  type AgencyRecord,
  type ConstraintRecord,
  type ImpactEdge,
} from '@continuum/contracts';
import { auditConstraintGraph } from '@continuum/agency';
import { sha256CanonicalJson, type JsonValue } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { deterministicId } from './ids.js';

const fail = (message: string): never => {
  throw new Error(message);
};

export interface AgencyDeclarationInput {
  readonly requestId: string;
  readonly workspaceId: string;
  readonly record: AgencyRecord;
  readonly kind: 'declared' | 'updated';
  readonly changeSummary: string | null;
  readonly actorPrincipalId: string;
  readonly at: string;
  /** Dependency edges this declaration asserts (memory → decision, etc.). */
  readonly impactEdges: readonly {
    readonly from: ImpactEdge['from'];
    readonly to: ImpactEdge['to'];
    readonly edgeKind: ImpactEdge['edgeKind'];
    readonly detail: string | null;
  }[];
}

export interface AgencyDeclarationPlan {
  readonly events: readonly AgencyEvent[];
  readonly impactEdges: readonly ImpactEdge[];
  readonly recordId: string;
  readonly replayed: boolean;
}

/**
 * Build the exact event batch a declaration produces. A supersession is
 * always two events — the new record declared and the superseded record
 * flipped — so the ledger can never show two live versions of one
 * declaration, even for an instant.
 *
 * The builder is pure with respect to the store: it reads current state and
 * returns a plan. The gate commits it atomically with the receipt.
 */
export const buildAgencyDeclarationPlan = (
  store: ContinuumSQLiteStore,
  input: AgencyDeclarationInput,
  proposalId: string,
): AgencyDeclarationPlan => {
  const record = AgencyRecordSchema.parse(input.record);
  const recordId = agencyRecordId(record);
  const recordKind = agencyRecordKind(record);
  if (record.workspaceId !== input.workspaceId) {
    fail('agency declaration crosses the workspace boundary');
  }

  const existing = store.getAgencyRecord(input.workspaceId, recordId);
  if (input.kind === 'declared' && existing !== null) {
    /**
     * Record ids are caller-supplied, so "already exists" is not by itself
     * a replay. Only a byte-identical re-declaration is idempotent; a
     * DIFFERENT record under the same id is a collision, and returning a
     * success receipt for it would tell the owner their new text is
     * governing when the stored text is still the old one.
     */
    if (
      sha256CanonicalJson(record as unknown as JsonValue) !==
      sha256CanonicalJson(existing.record as unknown as JsonValue)
    ) {
      fail(
        `agency record ${recordId} already exists with different content; declare a new record or update the existing one`,
      );
    }
    return {
      events: [],
      impactEdges: [],
      recordId,
      replayed: true,
    };
  }
  if (input.kind === 'updated' && existing === null) {
    fail(`agency record ${recordId} cannot be updated before it is declared`);
  }

  /**
   * A constraint is only meaningful in relation to the others. Validating
   * it against its own schema cannot see a relation naming a constraint
   * that was never declared, an ordering cycle, or a supersession of
   * nothing — so the graph is audited WITH the new record included, and a
   * declaration that would corrupt it is refused rather than stored and
   * silently ignored at resolution time.
   */
  if (record.protocol === 'continuum.constraint-record.v1') {
    const existing = store
      .listAgencyRecords(input.workspaceId, { kinds: ['constraint'] })
      .map((entry) => entry.record)
      .filter(
        (entry): entry is ConstraintRecord =>
          entry.protocol === 'continuum.constraint-record.v1' &&
          entry.constraintId !== record.constraintId,
      );
    const issues = auditConstraintGraph([...existing, record]).filter(
      (issue) => issue.constraintId === record.constraintId,
    );
    if (issues.length > 0) {
      fail(
        `constraint graph would be inconsistent: ${issues
          .map((issue) => `${issue.issue} (${issue.detail})`)
          .join('; ')}`,
      );
    }
  }

  const events: AgencyEvent[] = [
    AgencyEventSchema.parse({
      protocol: 'continuum.agency-event.v1',
      agencyEventId: deterministicId('agy', 'continuum.agency-event.v1', [
        proposalId,
        recordId,
        input.kind,
      ]),
      workspaceId: input.workspaceId,
      recordKind,
      recordId,
      kind: input.kind,
      record,
      changeSummary: input.kind === 'updated' ? input.changeSummary : null,
      actorPrincipalId: input.actorPrincipalId,
      proposalId,
      occurredAt: input.at,
    }),
  ];

  const supersededId = supersededRecordId(record);
  if (input.kind === 'declared' && supersededId !== null) {
    const superseded =
      store.getAgencyRecord(input.workspaceId, supersededId) ??
      fail(`supersession names an undeclared record ${supersededId}`);
    if (superseded.status === 'superseded') {
      fail(`record ${supersededId} is already superseded`);
    }
    /**
     * A rule must not be repealable from outside the scope it governs.
     * Constraints are resolved at the NEW record's scope, so a declaration
     * at /unrelated naming supersedesConstraintId of a /finance rule saw
     * that rule excluded as scope-disjoint — it never got to cap the act
     * that killed it. The superseding record must therefore live at or
     * inside the scope of the one it replaces.
     */
    if (
      record.protocol === 'continuum.constraint-record.v1' &&
      superseded.record.protocol === 'continuum.constraint-record.v1'
    ) {
      const oldScope = superseded.record.scope.scopePath;
      const newScope = record.scope.scopePath;
      const contained =
        oldScope === '/' || newScope === oldScope || newScope.startsWith(`${oldScope}/`);
      if (!contained) {
        fail(
          `constraint ${supersededId} governs ${oldScope}; a replacement declared at ${newScope} is outside the scope it would repeal`,
        );
      }
    }
    events.push(
      AgencyEventSchema.parse({
        protocol: 'continuum.agency-event.v1',
        agencyEventId: deterministicId('agy', 'continuum.agency-event.v1', [
          proposalId,
          supersededId,
          'superseded',
        ]),
        workspaceId: input.workspaceId,
        recordKind,
        recordId: supersededId,
        kind: 'updated',
        record: { ...superseded.record, status: 'superseded' } as AgencyRecord,
        changeSummary: `superseded by ${recordId}`,
        actorPrincipalId: input.actorPrincipalId,
        proposalId,
        occurredAt: input.at,
      }),
    );
  }

  const impactEdges = input.impactEdges.map((edge, index) =>
    ImpactEdgeSchema.parse({
      protocol: 'continuum.impact-edge.v1',
      impactEdgeId: deterministicId('ime', 'continuum.impact-edge.v1', [
        proposalId,
        String(index),
        edge.from.kind,
        edge.from.id,
        edge.to.kind,
        edge.to.id,
        edge.edgeKind,
      ]),
      workspaceId: input.workspaceId,
      from: edge.from,
      to: edge.to,
      edgeKind: edge.edgeKind,
      detail: edge.detail,
      proposalId,
      createdAt: input.at,
    }),
  );

  return { events, impactEdges, recordId, replayed: false };
};

const supersededRecordId = (record: AgencyRecord): string | null => {
  switch (record.protocol) {
    case 'continuum.intent-record.v1':
      return record.supersedesIntentId;
    case 'continuum.constraint-record.v1':
      return record.supersedesConstraintId;
    case 'continuum.decision-record.v1':
      return record.supersedesDecisionRecordId;
    default:
      return null;
  }
};

/**
 * Edges a declaration implies about its own evidence, so the impact graph
 * is populated as a side effect of declaring rather than as a separate
 * discipline nobody remembers to follow.
 */
export const derivedEdgesForRecord = (
  record: AgencyRecord,
): AgencyDeclarationInput['impactEdges'] => {
  const recordId = agencyRecordId(record);
  const kind = agencyRecordKind(record);
  const node = {
    kind:
      kind === 'intent'
        ? ('intent' as const)
        : kind === 'constraint'
          ? ('constraint' as const)
          : kind === 'decision'
            ? ('decision' as const)
            : kind === 'goal'
              ? ('goal' as const)
              : kind === 'task'
                ? ('task' as const)
                : ('external_object' as const),
    id: recordId,
  };
  const edges: AgencyDeclarationInput['impactEdges'][number][] = [];
  const cite = (
    memoryIds: readonly string[],
    detail: string,
  ): void => {
    for (const memoryId of memoryIds) {
      edges.push({
        from: node,
        to: { kind: 'memory', id: memoryId },
        edgeKind: 'depends_on',
        detail,
      });
    }
  };

  switch (record.protocol) {
    case 'continuum.intent-record.v1':
    case 'continuum.constraint-record.v1':
      cite(record.evidenceMemoryIds, 'declared evidence');
      break;
    case 'continuum.decision-record.v1':
      cite(record.evidenceMemoryIds, 'decision evidence');
      for (const constraintId of record.constraintIds) {
        edges.push({
          from: node,
          to: { kind: 'constraint', id: constraintId },
          edgeKind: 'depends_on',
          detail: 'decision weighed this constraint',
        });
      }
      for (const intentId of record.intentIds) {
        edges.push({
          from: node,
          to: { kind: 'intent', id: intentId },
          edgeKind: 'depends_on',
          detail: 'decision serves this intent',
        });
      }
      break;
    case 'continuum.goal-record.v1':
      cite(record.evidenceMemoryIds, 'goal evidence');
      for (const decisionId of record.decisionRecordIds) {
        edges.push({
          from: node,
          to: { kind: 'decision', id: decisionId },
          edgeKind: 'derived_from',
          detail: 'goal derives from this decision',
        });
      }
      for (const intentId of record.intentIds) {
        // Without this edge, correcting an intent would not reach the goals
        // pursuing it — the correction would look contained when it is not.
        edges.push({
          from: node,
          to: { kind: 'intent', id: intentId },
          edgeKind: 'derived_from',
          detail: 'goal serves this intent',
        });
      }
      break;
    case 'continuum.plan-task.v1':
      edges.push({
        from: node,
        to: { kind: 'goal', id: record.goalId },
        edgeKind: 'derived_from',
        detail: 'task serves this goal',
      });
      break;
    default:
      break;
  }
  return edges;
};
