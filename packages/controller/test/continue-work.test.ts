import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import {
  type MemoryCandidate,
  type PrincipalBinding,
  type SimulationRecord,
  type SourceEvent,
} from '@continuum/contracts';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { afterEach, describe, expect, it } from 'vitest';

import {
  CaptureToMemoryController,
  ContinueWorkController,
  ProposalGate,
  StubContinuationProvider,
  assembleCreativeSlice,
  hashCreativeSlice,
  type CaptureExtractionResult,
  type CaptureMemoryExtractor,
  type CaptureSourceInput,
  type ContinuationProvider,
} from '../src/index.js';

const T0 = '2026-08-05T10:00:00.000Z';
const T1 = '2026-08-05T10:01:00.000Z';
const T2 = '2026-08-05T10:02:00.000Z';
const T3 = '2026-08-05T10:03:00.000Z';
const T4 = '2026-08-05T10:04:00.000Z';
const T5 = '2026-08-05T10:05:00.000Z';
const T_EXPIRED = '2026-08-05T10:20:00.000Z';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const digest = (value: number): `sha256:${string}` =>
  `sha256:${value.toString(16).padStart(64, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const USER_ID = prefixedId('usr', 1);
const REVIEWER_ID = prefixedId('usr', 2);
const SERVICE_ID = prefixedId('svc', 1);
const MIND_UUID = '11111111-1111-4111-8111-111111111111';

const principal = (
  kind: PrincipalBinding['kind'],
): PrincipalBinding => ({
  protocol: 'continuum.principal-binding.v1',
  principalId: kind === 'human' ? REVIEWER_ID : prefixedId('svc', 9),
  kind,
  displayName: kind === 'human' ? 'operator r' : `${kind} principal`,
  workspaceId: WORKSPACE_ID,
  mindId: kind === 'mind' ? MIND_UUID : null,
  ruleId: kind === 'worker' ? 'attention.staleness' : null,
  ruleVersion: kind === 'worker' ? 'v1' : null,
});

const captureInput = (
  value: number,
  overrides: Partial<CaptureSourceInput> = {},
): CaptureSourceInput => ({
  requestId: prefixedId('req', value),
  workspaceId: WORKSPACE_ID,
  sourceType: 'manual',
  authorId: USER_ID,
  rawText: `🎯我们决定采用暖色模拟胶片作为主视觉（第 ${String(value)} 号来源）。`,
  occurredAt: T0,
  createdAt: T1,
  ...overrides,
});

const candidate = (
  source: SourceEvent,
  value: number,
): MemoryCandidate => {
  const quote = '暖色模拟胶片';
  const startOffset = source.rawText.indexOf(quote);
  return {
    type: 'decision',
    subject: `主视觉风格 ${String(value)}`,
    canonicalClaim: `采用暖色模拟胶片作为主视觉（${String(value)}）`,
    conflictKey: `visual.primary_style_${String(value)}`,
    scopePath: '/project/neon-garden',
    epistemicMode: 'observed',
    quote,
    startOffset,
    endOffset: startOffset + quote.length,
    offsetUnit: 'utf16_code_unit',
    rationale: null,
  };
};

class FunctionalExtractor implements CaptureMemoryExtractor {
  #call = 0;

  async extract(source: SourceEvent): Promise<CaptureExtractionResult> {
    this.#call += 1;
    const value = this.#call;
    const replyFingerprint = digest(100 + value);
    const shared = {
      interactionId: prefixedId('min', value),
      alias: 'ctm-00000000000000000000-capture',
      requestSha256: sha256CanonicalJson(source),
      replySha256: digest(200 + value),
      replyFingerprint,
    };
    return {
      proposal: {
        protocol: 'continuum.memory.v1',
        sourceEventId: source.sourceEventId,
        candidates: [candidate(source, value)],
      },
      receipt: {
        protocol: 'continuum.minds-invocation-receipt.v1',
        ...shared,
        task: 'capture',
        deliveryPath: 'wait_for_reply',
        historyFingerprintBefore: null,
        cognitionBalanceBefore: 50,
        completedAt: T2,
      },
      completedAudit: {
        protocol: 'continuum.minds-audit.v1',
        ...shared,
        phase: 'COMPLETED',
        task: 'capture',
        workspaceId: source.workspaceId,
        deliveryPath: 'wait_for_reply',
        cognitionBalanceBefore: 50,
        errorCode: null,
        occurredAt: T2,
      },
      replyFingerprint,
      completedAt: T2,
    };
  }
}

interface Harness {
  readonly store: ContinuumSQLiteStore;
  readonly controller: CaptureToMemoryController;
  readonly gate: ProposalGate;
  readonly continueWork: ContinueWorkController;
  readonly memoryId: string;
  captureAnother(value: number): Promise<string>;
  approve(memoryId: string, requestValue: number): void;
}

let requestCounter = 0;

const openHarness = async (
  databasePath: string | null = null,
  provider: ContinuationProvider = new StubContinuationProvider(),
): Promise<Harness> => {
  const store =
    databasePath === null
      ? ContinuumSQLiteStore.open({
          databasePath: ':memory:',
          allowInMemory: true,
        })
      : ContinuumSQLiteStore.open({ databasePath });
  const controller = new CaptureToMemoryController({
    store,
    extractor: new FunctionalExtractor(),
    controllerServiceId: SERVICE_ID,
  });
  const gate = new ProposalGate({ store, controller });
  const continueWork = new ContinueWorkController({ store, gate, provider });
  const approve = (memoryId: string, requestValue: number): void => {
    const memory = store.getMemory(memoryId);
    if (memory === null) throw new Error('fixture memory is absent');
    const compiled = gate.compileReview({
      requestId: prefixedId('req', requestValue),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: memory.version,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const decision = gate.decide(compiled, T3);
    const execution = gate.execute(compiled, decision, {
      now: T3,
      confirmation: {
        confirmedBy: REVIEWER_ID,
        confirmedAt: T3,
        renderedContextSha256: compiled.confirmationPresentationSha256,
      },
    });
    if (execution.receipt.outcome !== 'confirmed_executed') {
      throw new Error(`fixture approval failed: ${execution.receipt.outcome}`);
    }
  };
  const captured = await controller.capture(captureInput(1));
  const memoryId = captured.memories[0]!.memory.memoryId;
  approve(memoryId, 800);
  return {
    store,
    controller,
    gate,
    continueWork,
    memoryId,
    async captureAnother(value: number): Promise<string> {
      const next = await controller.capture(captureInput(value));
      return next.memories[0]!.memory.memoryId;
    },
    approve,
  };
};

const continuationRequest = (
  kind: PrincipalBinding['kind'],
  value?: number,
): {
  requestId: string;
  workspaceId: string;
  brief: string;
  principal: PrincipalBinding;
  at: string;
} => {
  requestCounter += 1;
  return {
    requestId: prefixedId('req', value ?? 1_000 + requestCounter),
    workspaceId: WORKSPACE_ID,
    brief: '继续推进霓虹花园视觉方案的下一章',
    principal: principal(kind),
    at: T4,
  };
};

const tempRoots: string[] = [];
afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('Step 10: the stub principal drives the whole loop at zero spend', () => {
  it('a mind principal lands in simulation space with a durable, paired record', async () => {
    const harness = await openHarness();
    const result = await harness.continueWork.continueWork(
      continuationRequest('mind'),
    );
    expect(result.replayed).toBe(false);
    expect(result.decision?.verdict).toBe('SIMULATION_ONLY');
    expect(result.receipt.outcome).toBe('simulated');
    const record = result.record as SimulationRecord;
    expect(record.provider).toBe('stub');
    expect(record.interactionId).toBeNull();
    expect(record.concepts).toHaveLength(3);
    expect(record.concepts[0]!.respectsMemoryIds).toContain(harness.memoryId);
    expect(record.concepts.every((concept) => concept.simulation)).toBe(true);

    const citedMemoryIds = [
      ...new Set(
        record.concepts.flatMap((concept) => [
          ...concept.respectsMemoryIds,
          ...concept.challengesMemoryIds,
        ]),
      ),
    ].sort();
    const citationEdges = harness.store
      .listImpactEdges(record.workspaceId)
      .filter(
        (edge) =>
          edge.from.kind === 'simulation' &&
          edge.from.id === record.simulationId &&
          edge.edgeKind === 'depends_on',
      );
    expect(citationEdges).toHaveLength(citedMemoryIds.length);
    expect(
      citationEdges.map((edge) => edge.to).sort((left, right) =>
        left.id.localeCompare(right.id),
      ),
    ).toEqual(
      citedMemoryIds.map((memoryId) => ({ kind: 'memory', id: memoryId })),
    );
    expect(
      citationEdges.every(
        (edge) =>
          edge.workspaceId === record.workspaceId &&
          edge.proposalId === record.proposalId,
      ),
    ).toBe(true);

    const stored = harness.store.getSimulationByRequestId(
      record.workspaceId,
      record.requestId,
    );
    expect(stored?.record.simulationId).toBe(record.simulationId);
    expect(stored?.receipt.outcome).toBe('simulated');
    const status = harness.store.status();
    expect(status.simulationCount).toBe(1);
    // The fixture approval also travelled the gate, so its receipt is in
    // the durable trail alongside the simulation receipt.
    expect(status.gateReceiptCount).toBe(2);
    const authorityMemory = harness.store.getMemory(harness.memoryId);
    expect(authorityMemory?.status).toBe('active');
    harness.store.close();
  });

  it('a human principal self-approves into simulation space as executed', async () => {
    const harness = await openHarness();
    const result = await harness.continueWork.continueWork(
      continuationRequest('human'),
    );
    expect(result.decision?.verdict).toBe('ALLOW');
    expect(result.receipt.outcome).toBe('executed');
    expect(result.record?.principal.kind).toBe('human');
    harness.store.close();
  });

  it('a worker principal is refused outright and leaves no record', async () => {
    const harness = await openHarness();
    const result = await harness.continueWork.continueWork(
      continuationRequest('worker'),
    );
    expect(result.decision?.verdict).toBe('FORBIDDEN');
    expect(result.receipt.outcome).toBe('rejected_forbidden');
    expect(result.record).toBeNull();
    expect(harness.store.status().simulationCount).toBe(0);
    const receipts = harness.store.listGateReceipts(WORKSPACE_ID);
    expect(
      receipts.some(
        (entry) =>
          entry.proposal.capabilityId === 'simulation.continue' &&
          entry.receipt.outcome === 'rejected_forbidden',
      ),
    ).toBe(true);
    harness.store.close();
  });

  it('the same requestId replays the stored batch instead of regenerating', async () => {
    const harness = await openHarness();
    const request = continuationRequest('mind');
    const first = await harness.continueWork.continueWork(request);
    const second = await harness.continueWork.continueWork(request);
    expect(second.replayed).toBe(true);
    expect(second.record?.simulationId).toBe(first.record?.simulationId);
    expect(second.record?.concepts).toEqual(first.record?.concepts);
    expect(harness.store.status().simulationCount).toBe(1);
    harness.store.close();
  });

  it('the stub principal is a pure function of the creative slice', async () => {
    const harness = await openHarness();
    const provider = new StubContinuationProvider();
    const slice = {
      workspaceId: WORKSPACE_ID,
      brief: '同一份简报',
      activeMemories: [harness.store.getMemory(harness.memoryId)!],
      rejectedMemories: [],
      unresolvedConflicts: [],
    };
    const first = await provider.generate(slice);
    const second = await provider.generate(slice);
    expect(sha256CanonicalJson(second.concepts)).toBe(
      sha256CanonicalJson(first.concepts),
    );
    harness.store.close();
  });

  it('voids as stale when the creative slice moves between compile and execute', async () => {
    const harness = await openHarness();
    const provider = new StubContinuationProvider();
    const slice = harness.store.getMemory(harness.memoryId)!;
    const draft = await provider.generate({
      workspaceId: WORKSPACE_ID,
      brief: '过时性测试',
      activeMemories: [slice],
      rejectedMemories: [],
      unresolvedConflicts: [],
    });
    const compiled = harness.gate.compileContinuation({
      requestId: prefixedId('req', 2_001),
      workspaceId: WORKSPACE_ID,
      brief: '过时性测试',
      scopePath: '/',
      provider: 'stub',
      concepts: draft.concepts as never,
      interactionId: null,
      sliceSha256: hashCreativeSlice(
        assembleCreativeSlice(harness.store, WORKSPACE_ID, '/'),
      ) as `sha256:${string}`,
      principal: principal('mind'),
      at: T4,
    });
    const decision = harness.gate.decide(compiled, T4);
    // The slice moves: a new memory is approved into the active set.
    const newMemoryId = await harness.captureAnother(2);
    harness.approve(newMemoryId, 2_002);
    const execution = harness.gate.execute(compiled, decision, {
      now: T5,
      confirmation: null,
    });
    expect(execution.receipt.outcome).toBe('void_stale');
    expect(
      harness.store.getSimulationByRequestId(
        WORKSPACE_ID,
        prefixedId('req', 2_001),
      ),
    ).toBeNull();
    harness.store.close();
  });

  it('REGRESSION: the CAS window covers the generation itself, not just compile→execute', async () => {
    // Live generation takes minutes. If the slice hash were recomputed at
    // compile time, a slice that moved DURING generation would be silently
    // blessed. The hash must be taken before generation and stamped verbatim.
    const harness = await openHarness();
    const provider = new StubContinuationProvider();
    const preGenerationSlice = assembleCreativeSlice(
      harness.store,
      WORKSPACE_ID,
      '/',
    );
    const preGenerationHash = hashCreativeSlice(preGenerationSlice);
    const draft = await provider.generate({
      workspaceId: WORKSPACE_ID,
      brief: '生成窗口测试',
      activeMemories: [...preGenerationSlice.activeMemories],
      rejectedMemories: [],
      unresolvedConflicts: [],
    });
    // The slice moves while "generation" is still in flight.
    const newMemoryId = await harness.captureAnother(3);
    harness.approve(newMemoryId, 2_202);
    // Compile happens after the move, but carries the pre-generation hash.
    const compiled = harness.gate.compileContinuation({
      requestId: prefixedId('req', 2_201),
      workspaceId: WORKSPACE_ID,
      brief: '生成窗口测试',
      scopePath: '/',
      provider: 'stub',
      concepts: draft.concepts as never,
      interactionId: null,
      sliceSha256: preGenerationHash as `sha256:${string}`,
      principal: principal('mind'),
      at: T4,
    });
    const decision = harness.gate.decide(compiled, T4);
    const execution = harness.gate.execute(compiled, decision, {
      now: T4,
      confirmation: null,
    });
    expect(execution.receipt.outcome).toBe('void_stale');
    expect(harness.store.status().simulationCount).toBe(0);
    harness.store.close();
  });

  it('REGRESSION: an 8000-character brief still lands (descriptions are snipped)', async () => {
    const harness = await openHarness();
    const request = {
      ...continuationRequest('mind'),
      brief: '很'.repeat(8_000),
    };
    const result = await harness.continueWork.continueWork(request);
    expect(result.receipt.outcome).toBe('simulated');
    expect(result.record?.brief).toHaveLength(8_000);
    expect(
      result.record?.concepts.every(
        (concept) => concept.description.length <= 8_000,
      ),
    ).toBe(true);
    harness.store.close();
  });

  it('REGRESSION: replay returns the committed outcome even after a later failed duplicate', async () => {
    const harness = await openHarness();
    const request = continuationRequest('mind');
    const first = await harness.continueWork.continueWork(request);
    expect(first.receipt.outcome).toBe('simulated');

    // A duplicate attempt bypassing the controller's replay guard: same
    // requestId compiled and executed directly hits the UNIQUE constraint
    // and persists a 'failed' receipt under the same proposal.
    const provider = new StubContinuationProvider();
    const slice = assembleCreativeSlice(harness.store, WORKSPACE_ID, '/');
    const draft = await provider.generate({
      workspaceId: WORKSPACE_ID,
      brief: request.brief,
      activeMemories: [...slice.activeMemories],
      rejectedMemories: [],
      unresolvedConflicts: [],
    });
    const compiled = harness.gate.compileContinuation({
      requestId: request.requestId as `req_${string}`,
      workspaceId: WORKSPACE_ID,
      brief: request.brief,
      scopePath: '/',
      provider: 'stub',
      concepts: draft.concepts as never,
      interactionId: null,
      sliceSha256: hashCreativeSlice(slice) as `sha256:${string}`,
      principal: principal('mind'),
      at: T5,
    });
    const decision = harness.gate.decide(compiled, T5);
    const duplicate = harness.gate.execute(compiled, decision, {
      now: T5,
      confirmation: null,
    });
    expect(duplicate.receipt.outcome).toBe('failed');

    const replayed = await harness.continueWork.continueWork(request);
    expect(replayed.replayed).toBe(true);
    expect(replayed.receipt.outcome).toBe('simulated');
    expect(replayed.record?.simulationId).toBe(first.record?.simulationId);
    harness.store.close();
  });

  it('voids as expired past the decision TTL', async () => {
    const harness = await openHarness();
    const provider = new StubContinuationProvider();
    const draft = await provider.generate({
      workspaceId: WORKSPACE_ID,
      brief: '过期测试',
      activeMemories: [harness.store.getMemory(harness.memoryId)!],
      rejectedMemories: [],
      unresolvedConflicts: [],
    });
    const compiled = harness.gate.compileContinuation({
      requestId: prefixedId('req', 2_101),
      workspaceId: WORKSPACE_ID,
      brief: '过期测试',
      scopePath: '/',
      provider: 'stub',
      concepts: draft.concepts as never,
      interactionId: null,
      sliceSha256: hashCreativeSlice(
        assembleCreativeSlice(harness.store, WORKSPACE_ID, '/'),
      ) as `sha256:${string}`,
      principal: principal('mind'),
      at: T4,
    });
    const decision = harness.gate.decide(compiled, T4);
    const execution = harness.gate.execute(compiled, decision, {
      now: T_EXPIRED,
      confirmation: null,
    });
    expect(execution.receipt.outcome).toBe('void_expired');
    harness.store.close();
  });

  it('a concept citing a memory outside the creative slice is refused locally', async () => {
    const harness = await openHarness();
    const cheatingProvider: ContinuationProvider = {
      kind: 'stub',
      generate: async (context) => {
        const honest = await new StubContinuationProvider().generate(context);
        const forged = honest.concepts.map((concept, index) =>
          index === 0
            ? {
                ...concept,
                respectsMemoryIds: [prefixedId('mem', 999)],
              }
            : concept,
        );
        return { ...honest, concepts: forged };
      },
    };
    const cheatingController = new ContinueWorkController({
      store: harness.store,
      gate: harness.gate,
      provider: cheatingProvider,
    });
    await expect(
      cheatingController.continueWork(continuationRequest('mind')),
    ).rejects.toThrow(/unknown Memory ID/u);
    expect(harness.store.status().simulationCount).toBe(0);
    harness.store.close();
  });

  it('taint from external evidence is recorded on the decision without capping simulation', async () => {
    const store = ContinuumSQLiteStore.open({
      databasePath: ':memory:',
      allowInMemory: true,
    });
    const controller = new CaptureToMemoryController({
      store,
      extractor: new FunctionalExtractor(),
      controllerServiceId: SERVICE_ID,
    });
    const gate = new ProposalGate({ store, controller });
    const continueWork = new ContinueWorkController({
      store,
      gate,
      provider: new StubContinuationProvider(),
    });
    const captured = await controller.capture(
      captureInput(1, { sourceType: 'chat' }),
    );
    const memoryId = captured.memories[0]!.memory.memoryId;
    const memory = store.getMemory(memoryId)!;
    const compiled = gate.compileReview({
      requestId: prefixedId('req', 3_000),
      workspaceId: WORKSPACE_ID,
      memoryId,
      expectedVersion: memory.version,
      action: 'APPROVE',
      rationale: null,
      principal: principal('human'),
      at: T3,
    });
    const decision = gate.decide(compiled, T3);
    gate.execute(compiled, decision, {
      now: T3,
      confirmation: {
        confirmedBy: REVIEWER_ID,
        confirmedAt: T3,
        renderedContextSha256: compiled.confirmationPresentationSha256,
      },
    });
    const result = await continueWork.continueWork(
      continuationRequest('mind'),
    );
    expect(result.decision?.evidenceTaint).toBe('external_untrusted');
    expect(result.receipt.outcome).toBe('simulated');
    store.close();
  });

  it('enforces the declared daily rate limit as a failed receipt', async () => {
    const harness = await openHarness();
    for (let index = 0; index < 64; index += 1) {
      const result = await harness.continueWork.continueWork(
        continuationRequest('mind', 4_000 + index),
      );
      expect(result.receipt.outcome).toBe('simulated');
    }
    // The caller backdates every semantic timestamp by years. Enforcement is
    // bound to the store's trusted host clock, so this cannot open a new
    // caller-chosen window.
    const overCap = await harness.continueWork.continueWork({
      ...continuationRequest('mind', 4_900),
      at: '2020-01-01T00:00:00.000Z',
    });
    expect(overCap.receipt.outcome).toBe('failed');
    expect(overCap.receipt.detail).toMatch(/rate limit/u);
    expect(harness.store.status().simulationCount).toBe(64);
    harness.store.close();
  });

  it('survives reopen with pairing verified, and tampering fails the store closed', async () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'continue-work-'));
    tempRoots.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const harness = await openHarness(databasePath);
    const request = continuationRequest('mind');
    const result = await harness.continueWork.continueWork(request);
    expect(result.receipt.outcome).toBe('simulated');
    harness.store.close();

    const reopened = ContinuumSQLiteStore.open({ databasePath });
    expect(
      reopened.status().mode,
      reopened.status().issues.join('\n'),
    ).toBe('READ_WRITE');
    expect(
      reopened.getSimulationByRequestId(
        request.workspaceId,
        request.requestId,
      )?.record.simulationId,
    ).toBe(result.record?.simulationId);
    reopened.close();

    const missingEdge = new DatabaseSync(databasePath);
    missingEdge.exec('DROP TRIGGER impact_edges_no_delete');
    missingEdge.exec(
      `DELETE FROM impact_edges WHERE from_kind = 'simulation' AND from_id = '${result.record!.simulationId}'`,
    );
    missingEdge.close();
    const missingLineage = ContinuumSQLiteStore.open({ databasePath });
    expect(missingLineage.status().mode).toBe(
      'READ_ONLY_INTEGRITY_FAILURE',
    );
    expect(
      missingLineage
        .status()
        .issues.some((issue) =>
          issue.includes('required managed impact relationship'),
        ),
    ).toBe(true);
    missingLineage.close();

    // Restore only the disposable test pair by recreating the fixture. The
    // missing-lineage assertion above already proved open-time failure; the
    // existing gate-receipt tamper below remains a separate corruption case.
    rmSync(databasePath, { force: true });
    const replacement = await openHarness(databasePath);
    const replacementResult = await replacement.continueWork.continueWork(
      continuationRequest('mind'),
    );
    expect(replacementResult.receipt.outcome).toBe('simulated');
    replacement.store.close();

    const raw = new DatabaseSync(databasePath);
    raw.exec('DROP TRIGGER gate_receipts_no_delete');
    raw.exec(
      `DELETE FROM gate_receipts WHERE capability_id = 'simulation.continue'`,
    );
    raw.close();
    const tampered = ContinuumSQLiteStore.open({ databasePath });
    expect(tampered.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(
      tampered
        .status()
        .issues.some(
          (issue) =>
            issue.includes('lacks its dispatching gate receipt') ||
            issue.includes('lacks its successful gate receipt'),
        ),
    ).toBe(true);
    tampered.close();
  });
});
