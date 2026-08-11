import {
  type AgencyRecordKind,
  type CapabilityGap,
  type CapabilityReliability,
  type ConstraintRecord,
  type ContextPackage,
  type DecisionRecord,
  type DelegationGrant,
  type GoalRecord,
  type ImpactNode,
  type IntentRecord,
  type PlanTaskRecord,
  type PrincipalBinding,
  type RepairProposal,
} from '@continuum/contracts';
import {
  compileContextPackage,
  computeCapabilityReliability,
  deriveCapabilityGaps,
  derivePlanState,
  findPlanCycles,
  interpretReliability,
  resolveDelegation,
  summarizeRepair,
  traverseImpact,
  type DerivedTaskState,
  type ReliabilityReading,
} from '@continuum/agency';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import {
  CAPABILITY_REGISTRY,
  deriveCapabilityRiskLevel,
} from './capabilities.js';
import { delegationRequiredFor, previewBaseVerdict } from './policy.js';
import { deterministicId } from './ids.js';
import type { ProposalGate } from './proposal-gate.js';

export interface AgencyDeskOptions {
  readonly store: ContinuumSQLiteStore;
  readonly gate: ProposalGate;
}

/**
 * The read side of the agency layer, plus the one write it originates:
 * repair proposals. Everything here is derived on demand from stored
 * authority — there is no background process quietly recomputing state, so
 * what the desk shows is always a projection of what is actually recorded.
 */
export class AgencyDeskController {
  readonly #store: ContinuumSQLiteStore;
  readonly #gate: ProposalGate;

  constructor(options: AgencyDeskOptions) {
    this.#store = options.store;
    this.#gate = options.gate;
  }

  #records<T>(
    workspaceId: string,
    kind: AgencyRecordKind,
    protocol: string,
  ): readonly T[] {
    return this.#store
      .listAgencyRecords(workspaceId, { kinds: [kind] })
      .map((entry) => entry.record)
      .filter((record) => record.protocol === protocol) as unknown as readonly T[];
  }

  intents(workspaceId: string): readonly IntentRecord[] {
    return this.#records<IntentRecord>(
      workspaceId,
      'intent',
      'continuum.intent-record.v1',
    );
  }

  constraints(workspaceId: string): readonly ConstraintRecord[] {
    return this.#records<ConstraintRecord>(
      workspaceId,
      'constraint',
      'continuum.constraint-record.v1',
    );
  }

  decisions(workspaceId: string): readonly DecisionRecord[] {
    return this.#records<DecisionRecord>(
      workspaceId,
      'decision',
      'continuum.decision-record.v1',
    );
  }

  goals(workspaceId: string): readonly GoalRecord[] {
    return this.#records<GoalRecord>(
      workspaceId,
      'goal',
      'continuum.goal-record.v1',
    );
  }

  tasks(workspaceId: string): readonly PlanTaskRecord[] {
    return this.#records<PlanTaskRecord>(
      workspaceId,
      'task',
      'continuum.plan-task.v1',
    );
  }

  grants(workspaceId: string): readonly DelegationGrant[] {
    return this.#records<DelegationGrant>(
      workspaceId,
      'delegation',
      'continuum.delegation-grant.v1',
    );
  }

  /** Repair proposals were write-only: filed, then unreadable. */
  repairs(workspaceId: string): readonly RepairProposal[] {
    return this.#records<RepairProposal>(
      workspaceId,
      'repair',
      'continuum.repair-proposal.v1',
    );
  }

  gaps(workspaceId: string): readonly CapabilityGap[] {
    return this.#records<CapabilityGap>(
      workspaceId,
      'gap',
      'continuum.capability-gap.v1',
    );
  }

  /**
   * Which capabilities the given principal could actually invoke right now,
   * evaluated through the real policy — not a hand-maintained list that
   * drifts from what the gate would decide.
   */
  reachableCapabilities(
    workspaceId: string,
    principal: PrincipalBinding,
    nowIso: string,
    scopePath = '/',
  ): readonly string[] {
    const dispatchable = new Set(this.#gate.reachableCapabilityIds());
    const grants = this.grants(workspaceId);
    // An exhausted grant is not a live one. Omitting the use counts here
    // made the desk advertise a capability the gate would refuse — and
    // counting them here rather than asking the store made it advertise
    // one whose last use was reserved but not yet settled.
    const usesByGrantId =
      principal.kind === 'human'
        ? {}
        : this.#store.delegationUsesByGrantId(workspaceId);
    return CAPABILITY_REGISTRY.filter((capability) => {
      if (!dispatchable.has(capability.capabilityId)) return false;
      // The real policy decides what a principal may ask for. Re-deriving
      // those rules here is how this list drifted from the gate: it used
      // to demand a grant for EVERY capability, including simulation,
      // which policy deliberately exempts.
      if (
        previewBaseVerdict(capability.capabilityId, principal.kind) ===
        'FORBIDDEN'
      ) {
        return false;
      }
      if (!delegationRequiredFor(capability.effectDomain, principal.kind)) {
        return true;
      }
      return resolveDelegation(grants, {
        principalId: principal.principalId,
        principalKind: principal.kind,
        capabilityId: capability.capabilityId,
        scopePath,
        now: nowIso,
        usesByGrantId,
      }).granted;
    })
      .map((capability) => capability.capabilityId)
      .sort();
  }

  /** Honest plan state: derived from stored facts, promoted only on evidence. */
  planState(
    workspaceId: string,
    principal: PrincipalBinding,
    nowIso: string,
  ): {
    readonly tasks: readonly DerivedTaskState[];
    readonly cycles: readonly (readonly string[])[];
    readonly gapSeeds: ReturnType<typeof deriveCapabilityGaps>;
  } {
    const tasks = this.tasks(workspaceId);
    const verifiedObservationsByTask: Record<string, number> = {};
    for (const state of this.#store.listActionStates(workspaceId)) {
      if (state.taskId === null || !state.verified) continue;
      verifiedObservationsByTask[state.taskId] =
        (verifiedObservationsByTask[state.taskId] ?? 0) + 1;
    }
    const derived = derivePlanState(tasks, {
      registeredCapabilityIds: CAPABILITY_REGISTRY.map(
        (entry) => entry.capabilityId,
      ),
      reachableCapabilityIds: this.reachableCapabilities(
        workspaceId,
        principal,
        nowIso,
      ),
      verifiedObservationsByTask,
    });
    return {
      tasks: derived,
      cycles: findPlanCycles(tasks),
      gapSeeds: deriveCapabilityGaps(tasks, derived),
    };
  }

  /**
   * Two-sided reliability per capability, computed from receipts and action
   * events. Reported for every registered capability, including ones with
   * no history — an empty ledger reads as 'insufficient_evidence', which is
   * different from (and more honest than) a default assumption of risk.
   */
  reliability(
    workspaceId: string,
    nowIso: string,
  ): readonly {
    readonly reliability: CapabilityReliability;
    readonly reading: ReliabilityReading;
  }[] {
    const actionEvents = this.#store.listActionEvents(workspaceId);
    const receipts = this.#store.listGateReceipts(workspaceId).map((entry) => ({
      capabilityId: entry.proposal.capabilityId,
      outcome: entry.receipt.outcome,
      completedAt: entry.receipt.completedAt,
      verdict: entry.decision.verdict,
    }));
    const verifiedObservationIds: string[] = [];
    for (const state of this.#store.listActionStates(workspaceId)) {
      for (const observation of this.#store.listOutcomeObservations(
        state.actionId,
      )) {
        if (observation.matchesExpected) {
          verifiedObservationIds.push(observation.observationId);
        }
      }
    }
    /**
     * Owner corrections, from a real source rather than a hardcoded zero.
     * A repair proposal filed against an ACTION is precisely the owner
     * saying "the result this produced was wrong" — it is already durable,
     * already gate-born, and already carries the reason. Counting it here
     * is what lets the ledger price the quality of a capability's output,
     * not just whether its effect landed.
     */
    const correctionsByCapability: Record<string, number> = {};
    const capabilityOfAction = new Map(
      this.#store
        .listActionStates(workspaceId)
        .map((state) => [state.actionId, state.capabilityId]),
    );
    for (const record of this.#records<RepairProposal>(
      workspaceId,
      'repair',
      'continuum.repair-proposal.v1',
    )) {
      if (record.correctedRef.kind !== 'action') continue;
      const capabilityId = capabilityOfAction.get(record.correctedRef.id);
      if (capabilityId === undefined) continue;
      correctionsByCapability[capabilityId] =
        (correctionsByCapability[capabilityId] ?? 0) + 1;
    }

    return CAPABILITY_REGISTRY.map((capability) => {
      const reliability = computeCapabilityReliability({
        capabilityId: capability.capabilityId,
        actionEvents,
        gateReceipts: receipts,
        verifiedObservationIds,
        userCorrectionCount:
          correctionsByCapability[capability.capabilityId] ?? 0,
        windowTo: nowIso,
      });
      return { reliability, reading: interpretReliability(reliability) };
    });
  }

  /**
   * Compile the verified world-slice for a reasoning seat. The verdict
   * preview beside each capability is the REAL policy's answer for that
   * principal, so a Mind is told what it may actually ask for rather than
   * discovering the refusal after proposing.
   */
  compileContext(input: {
    readonly workspaceId: string;
    readonly purpose: string;
    readonly scopePath: string;
    readonly goalId: string | null;
    readonly principal: PrincipalBinding;
    readonly now: string;
  }): ContextPackage {
    const reachable = new Set(
      this.reachableCapabilities(
        input.workspaceId,
        input.principal,
        input.now,
      ),
    );
    const capabilities = CAPABILITY_REGISTRY.filter((capability) =>
      reachable.has(capability.capabilityId),
    ).map((capability) => ({
      capabilityId: capability.capabilityId,
      riskLevel: deriveCapabilityRiskLevel(capability),
      // The gate's own function, not a second copy of its rules.
      mindVerdictPreview: previewBaseVerdict(
        capability.capabilityId,
        input.principal.kind,
      ),
    }));

    const unresolved = this.#store
      .listConflicts(input.workspaceId)
      .filter((conflict) => conflict.status === 'unresolved');
    const unsettled = this.#store.listUnsettledActions(input.workspaceId);

    return compileContextPackage({
      contextId: deterministicId('ctx', 'continuum.context-package.v1', [
        input.workspaceId,
        input.purpose,
        input.scopePath,
        input.now,
      ]),
      workspaceId: input.workspaceId,
      purpose: input.purpose,
      scopePath: input.scopePath,
      goalId: input.goalId,
      intents: this.intents(input.workspaceId),
      constraints: this.constraints(input.workspaceId),
      decisions: this.decisions(input.workspaceId),
      goals: this.goals(input.workspaceId),
      tasks: this.tasks(input.workspaceId),
      memories: this.#store.listMemories(input.workspaceId).map((memory) => ({
        memoryId: memory.memoryId,
        statement: memory.canonicalClaim,
        scopePath: memory.scopePath,
        status: memory.status,
      })),
      openAttentionCardIds: this.#store
        .listAttentionItems(input.workspaceId, { states: ['active', 'snoozed'] })
        .map((item) => item.card.cardId),
      capabilities,
      capabilityGaps: this.gaps(input.workspaceId),
      unknowns: unsettled.map(
        (state) =>
          `action ${state.actionId} (${state.capabilityId}) is ${state.state}: its real-world outcome is not yet established`,
      ),
      conflicts: unresolved.map(
        (conflict) =>
          `memory ${conflict.proposedMemoryId} conflicts with ${conflict.existingMemoryId} and is awaiting adjudication`,
      ),
      compiledAt: input.now,
    });
  }

  /**
   * Build a repair proposal for a correction. The traversal explains itself
   * (every affected item carries the path that reached it), and executed
   * effects are classified as candidates for an owner decision — this
   * method proposes, and the gate is what writes.
   */
  buildRepairProposal(input: {
    readonly workspaceId: string;
    readonly correctedRef: ImpactNode;
    readonly correctionSummary: string;
    readonly createdBy: string;
    readonly at: string;
    readonly maxNodes?: number;
    readonly maxDepth?: number;
  }): RepairProposal {
    this.#assertCorrectedRefExists(input.workspaceId, input.correctedRef);
    const executedActionIds = this.#store
      .listActionStates(input.workspaceId)
      .filter((state) => state.verified || state.state === 'completion_unknown')
      .map((state) => state.actionId);
    const traversal = traverseImpact(
      this.#store.listImpactEdges(input.workspaceId),
      input.correctedRef,
      {
        executedActionIds,
        ...(input.maxNodes === undefined ? {} : { maxNodes: input.maxNodes }),
        ...(input.maxDepth === undefined ? {} : { maxDepth: input.maxDepth }),
      },
    );
    const recommendation = summarizeRepair(input.correctionSummary, traversal);
    return {
      protocol: 'continuum.repair-proposal.v1',
      /**
       * The identity must cover everything the record body carries, or a
       * second repair on the same correction collides with the first and
       * can never be filed — the id is derived, so the caller has no way
       * to resolve it.
       */
      repairProposalId: deterministicId(
        'rpr',
        'continuum.repair-proposal.v1',
        [
          input.workspaceId,
          input.correctedRef.kind,
          input.correctedRef.id,
          input.correctionSummary,
          input.at,
        ],
      ),
      workspaceId: input.workspaceId,
      correctedRef: input.correctedRef,
      correctionSummary: input.correctionSummary,
      // The traversal reports its own truncation; slicing here silently
      // would reintroduce exactly what it refuses to do.
      affected: traversal.affected.slice(0, 64).map((entry) => ({
        ref: entry.ref,
        path: entry.path.slice(0, 16),
        assessment: entry.assessment,
        reason: entry.reason,
      })),
      recommendation: traversal.truncated
        ? `${recommendation.summary} 覆盖上限：本提案最多列出 64 项受影响内容，实际影响可能更多。`
        : recommendation.summary,
      status: 'open',
      createdBy: input.createdBy,
      createdAt: input.at,
    };
  }

  /**
   * An empty traversal is meaningful only for an object that actually
   * exists.  Without this admission check, a typo produced the same
   * "nothing downstream" conclusion as a real object with no dependants.
   */
  #assertCorrectedRefExists(workspaceId: string, ref: ImpactNode): void {
    let exists = false;
    switch (ref.kind) {
      case 'memory': {
        const memory = this.#store.getMemory(ref.id);
        exists = memory !== null && memory.workspaceId === workspaceId;
        break;
      }
      case 'source': {
        const source = this.#store.getSource(ref.id);
        exists = source !== null && source.workspaceId === workspaceId;
        break;
      }
      case 'intent':
      case 'constraint':
      case 'decision':
      case 'goal':
      case 'task': {
        const stored = this.#store.getAgencyRecord(workspaceId, ref.id);
        exists = stored !== null && stored.recordKind === ref.kind;
        break;
      }
      case 'action': {
        const action = this.#store.getActionState(ref.id);
        exists = action !== null && action.workspaceId === workspaceId;
        break;
      }
      case 'simulation':
        exists = this.#store
          .listSimulationRecords(workspaceId)
          .some((record) => record.simulationId === ref.id);
        break;
      case 'external_object':
        exists =
          this.#store.listImpactEdges(workspaceId, { touching: ref }).length > 0;
        break;
    }
    if (!exists) {
      throw new Error(
        `corrected ${ref.kind} ${JSON.stringify(ref.id)} does not exist in workspace ${workspaceId}`,
      );
    }
  }

  /**
   * Turn derived blockers into gap records. Nothing is written here — the
   * caller declares the returned seeds through the gate, so a gap is as
   * auditable as any other declaration.
   */
  buildCapabilityGaps(input: {
    readonly workspaceId: string;
    readonly principal: PrincipalBinding;
    readonly createdBy: string;
    readonly at: string;
  }): readonly CapabilityGap[] {
    const { gapSeeds } = this.planState(
      input.workspaceId,
      input.principal,
      input.at,
    );
    const existing = new Set(
      this.gaps(input.workspaceId)
        .filter((gap) => gap.status === 'open' || gap.status === 'acquiring')
        .map((gap) => `${gap.requiredCapabilityId}:${gap.neededForTaskId ?? ''}`),
    );
    const seen = new Set<string>();
    const gaps: CapabilityGap[] = [];
    for (const seed of gapSeeds) {
      const key = `${seed.requiredCapabilityId}:${seed.taskId}`;
      if (existing.has(key) || seen.has(key)) continue;
      seen.add(key);
      gaps.push({
        protocol: 'continuum.capability-gap.v1',
        gapId: deterministicId('cgp', 'continuum.capability-gap.v1', [
          input.workspaceId,
          seed.requiredCapabilityId,
          seed.taskId,
        ]),
        workspaceId: input.workspaceId,
        requiredCapabilityId: seed.requiredCapabilityId,
        availability: seed.availability,
        neededForGoalId: seed.goalId,
        neededForTaskId: seed.taskId,
        detail: seed.detail,
        status: 'open',
        createdBy: input.createdBy,
        createdAt: input.at,
      });
    }
    return Object.freeze(gaps);
  }

  /**
   * Actions whose real-world state is unresolved. This is the queue a
   * reconciliation pass works from; leaving it empty by pretending a
   * timeout was a failure is the specific dishonesty the action journal
   * exists to prevent.
   */
  unsettledActions(workspaceId: string): ReturnType<
    ContinuumSQLiteStore['listUnsettledActions']
  > {
    return this.#store.listUnsettledActions(workspaceId);
  }
}
