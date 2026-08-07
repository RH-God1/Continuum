import {
  BoundedTextSchema,
  CanonicalTimestampSchema,
  MemoryScopePathSchema,
  PrincipalBindingSchema,
  RequestIdSchema,
  WorkspaceIdSchema,
  type ExecutionReceipt,
  type PolicyDecision,
  type SimulationProposal,
  type SimulationProvider,
  type SimulationRecord,
} from '@continuum/contracts';
import { verifySimulationConcepts } from '@continuum/memory-domain';
import type { CreativeContext } from '@continuum/minds-adapter';
import {
  ContinuumSQLiteStore,
  type AppendMindsAuditInput,
} from '@continuum/storage-sqlite';
import { z } from 'zod';

import { assembleCreativeSlice, hashCreativeSlice } from './creative-slice.js';
import { ProposalGate } from './proposal-gate.js';

export interface ContinuationDraft {
  readonly concepts: readonly SimulationProposal[];
  readonly interactionId: string | null;
  readonly completedAudit: AppendMindsAuditInput | null;
}

/**
 * The generation port of Step 10. The stub principal, a stateless model, and
 * the persistent Mind all implement this one interface — which is what makes
 * the three-principal comparison a configuration change, not an
 * architecture change (ADR-002).
 */
export interface ContinuationProvider {
  readonly kind: SimulationProvider;
  generate(context: CreativeContext): Promise<ContinuationDraft>;
}

export const ContinueWorkRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    brief: BoundedTextSchema,
    scopePath: MemoryScopePathSchema.default('/'),
    principal: PrincipalBindingSchema,
    at: CanonicalTimestampSchema,
  })
  .strict();

export type ContinueWorkRequest = z.input<typeof ContinueWorkRequestSchema>;

export interface ContinueWorkResult {
  readonly replayed: boolean;
  readonly record: SimulationRecord | null;
  readonly decision: PolicyDecision | null;
  readonly receipt: ExecutionReceipt;
}

export interface ContinueWorkControllerOptions {
  readonly store: ContinuumSQLiteStore;
  readonly gate: ProposalGate;
  readonly provider: ContinuationProvider;
}

const DISPATCHED_OUTCOMES = new Set<ExecutionReceipt['outcome']>([
  'simulated',
  'executed',
  'confirmed_executed',
]);

/**
 * Step 10 loop: assemble the creative slice → generate (any provider) →
 * re-verify citations locally → compile the generic proposal envelope →
 * deterministic policy decision → gate execution into simulation space.
 * (workspaceId, requestId) is the idempotency key: replays return only the
 * same workspace's stored batch, and a lost race adopts that winner instead
 * of double-spending or disclosing another workspace's result.
 */
export class ContinueWorkController {
  readonly #store: ContinuumSQLiteStore;
  readonly #gate: ProposalGate;
  readonly #provider: ContinuationProvider;

  constructor(options: ContinueWorkControllerOptions) {
    this.#store = options.store;
    this.#gate = options.gate;
    this.#provider = options.provider;
  }

  async continueWork(
    rawRequest: ContinueWorkRequest,
  ): Promise<ContinueWorkResult> {
    const request = ContinueWorkRequestSchema.parse(rawRequest);
    const replayed = this.#replay(request.workspaceId, request.requestId);
    if (replayed !== null) return replayed;

    const slice = assembleCreativeSlice(
      this.#store,
      request.workspaceId,
      request.scopePath,
    );
    // Hashed BEFORE generation: live generation takes minutes, and the CAS
    // window must cover it — any slice movement during generation voids.
    const sliceSha256 = hashCreativeSlice(slice);
    const context: CreativeContext = {
      workspaceId: request.workspaceId,
      brief: request.brief,
      activeMemories: [...slice.activeMemories],
      rejectedMemories: [...slice.rejectedMemories],
      unresolvedConflicts: [...slice.unresolvedConflicts],
    };
    const draft = await this.#provider.generate(context);
    // The adapter already enforces this for live replies; re-verifying here
    // covers every provider, so a stub can no more cite an unknown memory
    // than a Mind can.
    verifySimulationConcepts(
      draft.concepts,
      [...slice.activeMemories, ...slice.rejectedMemories].map(
        (memory) => memory.memoryId,
      ),
    );
    const compiled = this.#gate.compileContinuation({
      requestId: request.requestId,
      workspaceId: request.workspaceId,
      brief: request.brief,
      scopePath: request.scopePath,
      provider: this.#provider.kind,
      concepts: draft.concepts as [
        SimulationProposal,
        SimulationProposal,
        SimulationProposal,
      ],
      interactionId: draft.interactionId,
      sliceSha256: sliceSha256 as `sha256:${string}`,
      principal: request.principal,
      at: request.at,
    });
    const decision = this.#gate.decide(compiled, request.at);
    const execution = this.#gate.execute(compiled, decision, {
      now: request.at,
      confirmation: null,
      continuation: { completedAudit: draft.completedAudit },
    });
    if (execution.receipt.outcome === 'failed') {
      const raced = this.#replay(request.workspaceId, request.requestId);
      if (raced !== null) return raced;
    }
    return Object.freeze({
      replayed: false,
      record: DISPATCHED_OUTCOMES.has(execution.receipt.outcome)
        ? (execution.result as SimulationRecord)
        : null,
      decision,
      receipt: execution.receipt,
    });
  }

  #replay(workspaceId: string, requestId: string): ContinueWorkResult | null {
    const stored = this.#store.getSimulationByRequestId(workspaceId, requestId);
    if (stored === null) return null;
    return Object.freeze({
      replayed: true,
      record: stored.record,
      decision: stored.decision,
      receipt: stored.receipt,
    });
  }
}
