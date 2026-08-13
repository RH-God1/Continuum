import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MemoryProposalSchema,
  type MemoryCandidate,
  type SourceEvent,
} from '@continuum/contracts';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import {
  MindsRuntimeControl,
  VerifiableMindsAdapter,
  createMindsEgressApproval,
  type MindsAuditRecord,
  type MindsClientPort,
} from '@continuum/minds-adapter';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { afterEach, describe, expect, it } from 'vitest';

import {
  CaptureToMemoryController,
  MindsBackedCaptureExtractor,
  SQLiteMindsAuditSink,
  deterministicId,
  type CaptureExtractionResult,
  type CaptureMemoryExtractor,
  type CaptureSourceInput,
} from '../src/index.js';

const T0 = '2026-08-05T10:00:00.000Z';
const T1 = '2026-08-05T10:01:00.000Z';
const T2 = '2026-08-05T10:02:00.000Z';
const T3 = '2026-08-05T10:03:00.000Z';
const T4 = '2026-08-05T10:04:00.000Z';
const T5 = '2026-08-05T10:05:00.000Z';

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const digest = (value: number): `sha256:${string}` =>
  `sha256:${value.toString(16).padStart(64, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const USER_ID = prefixedId('usr', 1);
const REVIEWER_ID = prefixedId('usr', 2);
const SERVICE_ID = prefixedId('svc', 1);
const TASK_TEMP_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../.agent-tmp/CONTINUUM-STEP7',
);

const captureInput = (
  overrides: Partial<CaptureSourceInput> = {},
): CaptureSourceInput => ({
  requestId: prefixedId('req', 1),
  workspaceId: WORKSPACE_ID,
  sourceType: 'meeting',
  authorId: USER_ID,
  rawText: '🎨我们决定采用暖色模拟胶片作为主视觉。',
  occurredAt: T0,
  createdAt: T1,
  ...overrides,
});

const decisionCandidate = (
  source: SourceEvent,
  overrides: Partial<MemoryCandidate> = {},
): MemoryCandidate => {
  const quote = '暖色模拟胶片';
  const startOffset = source.rawText.indexOf(quote);
  return {
    type: 'decision',
    subject: '主视觉风格',
    canonicalClaim: '采用暖色模拟胶片作为主视觉',
    conflictKey: 'visual.primary_style',
    scopePath: '/project/neon-garden',
    epistemicMode: 'observed',
    quote,
    startOffset,
    endOffset: startOffset + quote.length,
    offsetUnit: 'utf16_code_unit',
    rationale: '会议中出现了明确的决定措辞',
    ...overrides,
  };
};

const extractionResult = (
  source: SourceEvent,
  candidates: readonly MemoryCandidate[] = [decisionCandidate(source)],
  value = 1,
): CaptureExtractionResult => {
  const replyFingerprint = digest(100 + value);
  return {
    proposal: {
      protocol: 'continuum.memory.v1',
      sourceEventId: source.sourceEventId,
      candidates,
    },
    receipt: {
      protocol: 'continuum.minds-invocation-receipt.v1',
      interactionId: prefixedId('min', value),
      task: 'capture',
      alias: 'ctm-00000000000000000000-capture',
      requestSha256: sha256CanonicalJson(source),
      replySha256: digest(200 + value),
      replyFingerprint,
      deliveryPath: 'wait_for_reply',
      historyFingerprintBefore: null,
      cognitionBalanceBefore: 50,
      completedAt: T2,
    },
    completedAudit: {
      protocol: 'continuum.minds-audit.v1',
      interactionId: prefixedId('min', value),
      phase: 'COMPLETED',
      task: 'capture',
      workspaceId: source.workspaceId,
      alias: 'ctm-00000000000000000000-capture',
      requestSha256: sha256CanonicalJson(source),
      replySha256: digest(200 + value),
      replyFingerprint,
      deliveryPath: 'wait_for_reply',
      cognitionBalanceBefore: 50,
      errorCode: null,
      occurredAt: T2,
    },
    replyFingerprint,
    completedAt: T2,
  };
};

class FunctionalExtractor implements CaptureMemoryExtractor {
  calls = 0;
  readonly #factory: (source: SourceEvent) => CaptureExtractionResult;

  constructor(factory: (source: SourceEvent) => CaptureExtractionResult) {
    this.#factory = factory;
  }

  async extract(source: SourceEvent): Promise<CaptureExtractionResult> {
    this.calls += 1;
    return this.#factory(source);
  }
}

const inMemoryStore = (): ContinuumSQLiteStore =>
  ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });

const controllerWith = (
  store: ContinuumSQLiteStore,
  extractor: CaptureMemoryExtractor,
): CaptureToMemoryController =>
  new CaptureToMemoryController({
    store,
    extractor,
    controllerServiceId: SERVICE_ID,
  });

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('Capture-to-Memory controller', () => {
  it('runs source capture through exact evidence, pending review, and human activation', async () => {
    const store = inMemoryStore();
    const extractor = new FunctionalExtractor((source) =>
      extractionResult(source, [
        decisionCandidate(source, { modelConfidence: 0.999 }),
      ]),
    );
    const controller = controllerWith(store, extractor);

    const capture = await controller.capture(captureInput());
    expect(capture.extractionDisposition).toBe('new');
    expect(capture.memories).toHaveLength(1);
    expect(capture.memories[0]?.memory).toMatchObject({
      status: 'pending_review',
      version: 3,
      epistemicMode: 'observed',
    });
    expect(capture.memories[0]?.memory).not.toHaveProperty('modelConfidence');
    expect(capture.memories[0]?.evidence[0]).toMatchObject({
      quote: '暖色模拟胶片',
      offsetUnit: 'utf16_code_unit',
      sourceEventId: capture.source.sourceEventId,
    });

    const active = controller.reviewMemory({
      requestId: prefixedId('req', 2),
      memoryId: capture.memories[0]!.memory.memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      decidedBy: REVIEWER_ID,
      decidedAt: T3,
      rationale: '确认这是正式项目决定',
    });
    expect(active.memory).toMatchObject({
      status: 'active',
      version: 4,
      epistemicMode: 'human_approved',
    });
    expect(store.readEvents(WORKSPACE_ID).map((event) => event.event_type)).toEqual([
      'SOURCE_CAPTURED',
      'MEMORY_PROPOSED',
      'EVIDENCE_BOUND',
      'MEMORY_SUBMITTED_FOR_REVIEW',
      'MEMORY_APPROVED',
    ]);
    store.close();
  });

  it('fails closed on the Minds-backed extractor: the paid capture path is permanently disabled', async () => {
    // Converted from 'integrates the local Minds protocol adapter, durable
    // audit, and controller': the synchronous VerifiableMindsAdapter engine
    // is closed (LEGACY_SYNC_EXECUTION_DISABLED), so a Minds-backed capture
    // rejects instead of producing STARTED/COMPLETED audits. Capture still
    // persists its SOURCE_CAPTURED event first — that write precedes the
    // extractor by design — but no extraction, memory, or audit row lands
    // and the transport port is never touched.
    const store = inMemoryStore();
    const mindId = '11111111-1111-4111-8111-111111111111';
    const portCalls: string[] = [];
    const port: MindsClientPort = {
      async getMind(requestedMindId) {
        portCalls.push('getMind');
        return { mindId: requestedMindId, isEnabled: true };
      },
      async getCognitionBalance(requestedMindId) {
        portCalls.push('getCognitionBalance');
        return { mindId: requestedMindId, cognition: 25 };
      },
      async ensureConversation(alias, requestedMindId) {
        portCalls.push('ensureConversation');
        return { conversationId: 'local-contract', alias, mindId: requestedMindId };
      },
      async getLatestHistoryFingerprint() {
        portCalls.push('getLatestHistoryFingerprint');
        return 'before-local-contract';
      },
      async sendMessage() {
        portCalls.push('sendMessage');
        return { accepted: true };
      },
      async waitForReply() {
        portCalls.push('waitForReply');
        return { timedOut: true } as const;
      },
      async getHistory() {
        portCalls.push('getHistory');
        return [];
      },
    };
    const adapter = new VerifiableMindsAdapter({
      admission: { assertCanInvoke: () => undefined },
      mindId,
      client: port,
      audit: new SQLiteMindsAuditSink(store),
      runtimeControl: new MindsRuntimeControl({
        maxCallsPerWindow: 10,
        windowMs: 60_000,
      }),
      minimumCognitionBalance: 1,
      maxPromptUtf8Bytes: 250_000,
      timeoutMs: 5_000,
      now: () => new Date(T2),
      interactionIdFactory: () => prefixedId('min', 70),
    });
    let authorizationCalls = 0;
    const extractor = new MindsBackedCaptureExtractor(
      adapter,
      async (source) => {
        authorizationCalls += 1;
        return {
          egressApproval: createMindsEgressApproval({
            workspaceId: source.workspaceId,
            task: 'capture',
            privateInput: source,
            approvedBy: USER_ID,
            approvedAt: T1,
            expiresAt: T3,
          }),
        };
      },
    );

    await expect(
      controllerWith(store, extractor).capture(
        captureInput({ requestId: prefixedId('req', 70) }),
      ),
    ).rejects.toMatchObject({
      name: 'MindsAdapterError',
      code: 'LEGACY_SYNC_EXECUTION_DISABLED',
    });
    // MindsBackedCaptureExtractor.extract awaits its authorization provider
    // first, then the closed adapter rejects before any port or audit work.
    expect(authorizationCalls).toBe(1);
    expect(portCalls).toEqual([]);
    expect(store.status()).toMatchObject({
      eventCount: 1,
      mindsAuditCount: 0,
      validatedExtractionCount: 0,
    });
    expect(store.listMindsAuditRecords(WORKSPACE_ID)).toEqual([]);
    expect(store.listMemories(WORKSPACE_ID)).toEqual([]);
    store.close();
  });

  it('replays an exact capture retry from the validated extraction cache', async () => {
    const store = inMemoryStore();
    const extractor = new FunctionalExtractor((source) => extractionResult(source));
    const controller = controllerWith(store, extractor);

    const first = await controller.capture(captureInput());
    const second = await controller.capture(captureInput());
    expect(first.extractionDisposition).toBe('new');
    expect(second.extractionDisposition).toBe('recovered');
    expect(extractor.calls).toBe(1);
    expect(store.status()).toMatchObject({
      eventCount: 4,
      validatedExtractionCount: 1,
    });
    store.close();
  });

  it('rejects request-id payload drift before making a second extraction call', async () => {
    const store = inMemoryStore();
    const extractor = new FunctionalExtractor((source) => extractionResult(source));
    const controller = controllerWith(store, extractor);
    await controller.capture(captureInput());

    await expect(
      controller.capture(captureInput({ rawText: '同一个请求却改变了正文' })),
    ).rejects.toThrow(/conflicts with an existing event/u);
    expect(extractor.calls).toBe(1);
    expect(store.status().eventCount).toBe(4);
    store.close();
  });

  it('rejects a fabricated source ID and persists no proposal', async () => {
    const store = inMemoryStore();
    const extractor = new FunctionalExtractor((source) => ({
      ...extractionResult(source),
      proposal: {
        protocol: 'continuum.memory.v1',
        sourceEventId: prefixedId('src', 999),
        candidates: [decisionCandidate(source)],
      },
    }));
    const controller = controllerWith(store, extractor);

    await expect(controller.capture(captureInput())).rejects.toThrow(
      /different source event/u,
    );
    expect(store.status()).toMatchObject({
      eventCount: 1,
      validatedExtractionCount: 0,
    });
    expect(store.listMemories(WORKSPACE_ID)).toEqual([]);
    store.close();
  });

  it('rejects a quote whose UTF-16 offsets do not match the immutable source', async () => {
    const store = inMemoryStore();
    const extractor = new FunctionalExtractor((source) => {
      const valid = decisionCandidate(source);
      return extractionResult(source, [
        {
          ...valid,
          startOffset: valid.startOffset + 1,
          endOffset: valid.endOffset + 1,
        },
      ]);
    });
    const controller = controllerWith(store, extractor);

    await expect(controller.capture(captureInput())).rejects.toThrow(
      /quote and offsets do not match/u,
    );
    expect(store.status()).toMatchObject({
      eventCount: 1,
      validatedExtractionCount: 0,
    });
    expect(store.listMemories(WORKSPACE_ID)).toEqual([]);
    store.close();
  });

  it('rejects model attempts to assign an authoritative status', async () => {
    const store = inMemoryStore();
    const extractor = new FunctionalExtractor((source) => {
      const raw = extractionResult(source);
      return {
        ...raw,
        proposal: {
          ...(raw.proposal as Record<string, unknown>),
          candidates: [{ ...decisionCandidate(source), status: 'active' }],
        },
      };
    });
    const controller = controllerWith(store, extractor);

    await expect(controller.capture(captureInput())).rejects.toThrow();
    expect(store.status().eventCount).toBe(1);
    expect(store.listMemories(WORKSPACE_ID)).toEqual([]);
    store.close();
  });

  it('prevalidates every candidate so one bad quote cannot partially write a batch', async () => {
    const store = inMemoryStore();
    const extractor = new FunctionalExtractor((source) => {
      const first = decisionCandidate(source);
      const second = decisionCandidate(source, {
        subject: '第二候选',
        canonicalClaim: '另一个候选',
        conflictKey: 'visual.secondary_style',
        startOffset: first.startOffset + 1,
        endOffset: first.endOffset + 1,
      });
      return extractionResult(source, [first, second]);
    });
    const controller = controllerWith(store, extractor);

    await expect(controller.capture(captureInput())).rejects.toThrow(
      /quote and offsets do not match/u,
    );
    expect(store.status()).toMatchObject({
      eventCount: 1,
      validatedExtractionCount: 0,
    });
    expect(store.listMemories(WORKSPACE_ID)).toEqual([]);
    store.close();
  });

  it('rejects duplicate candidates and keeps simulations outside capture authority', async () => {
    const duplicateStore = inMemoryStore();
    const duplicateExtractor = new FunctionalExtractor((source) => {
      const candidate = decisionCandidate(source);
      return extractionResult(source, [candidate, candidate]);
    });
    await expect(
      controllerWith(duplicateStore, duplicateExtractor).capture(captureInput()),
    ).rejects.toThrow(/duplicate memory candidate/u);
    expect(duplicateStore.listMemories(WORKSPACE_ID)).toEqual([]);
    duplicateStore.close();

    const simulationStore = inMemoryStore();
    const simulationExtractor = new FunctionalExtractor((source) =>
      extractionResult(source, [
        decisionCandidate(source, {
          type: 'simulation',
          epistemicMode: 'simulation',
        }),
      ]),
    );
    await expect(
      controllerWith(simulationStore, simulationExtractor).capture(captureInput()),
    ).rejects.toThrow(/cannot promote a simulation/u);
    expect(simulationStore.listMemories(WORKSPACE_ID)).toEqual([]);
    simulationStore.close();
  });

  it('supports rejection but never converts it into authoritative memory', async () => {
    const store = inMemoryStore();
    const controller = controllerWith(
      store,
      new FunctionalExtractor((source) => extractionResult(source)),
    );
    const captured = await controller.capture(captureInput());
    const rejected = controller.reviewMemory({
      requestId: prefixedId('req', 3),
      memoryId: captured.memories[0]!.memory.memoryId,
      expectedVersion: 3,
      action: 'REJECT',
      decidedBy: REVIEWER_ID,
      decidedAt: T3,
      rationale: '这不是正式决定',
    });
    expect(rejected.memory).toMatchObject({
      status: 'rejected',
      version: 4,
      epistemicMode: 'observed',
    });
    store.close();
  });

  it('retracts an active memory through a human decision while preserving its event history', async () => {
    const store = inMemoryStore();
    const controller = controllerWith(
      store,
      new FunctionalExtractor((source) => extractionResult(source)),
    );
    const captured = await controller.capture(captureInput());
    const memoryId = captured.memories[0]!.memory.memoryId;
    const active = controller.reviewMemory({
      requestId: prefixedId('req', 90),
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      decidedBy: REVIEWER_ID,
      decidedAt: T3,
      rationale: '确认采用',
    });
    expect(active.memory.status).toBe('active');

    const retraction = {
      requestId: prefixedId('req', 91),
      memoryId,
      expectedVersion: 4,
      action: 'RETRACT' as const,
      decidedBy: REVIEWER_ID,
      decidedAt: T4,
      rationale: '这项决定已经不再有效',
    };
    expect(controller.reviewMemory(retraction).memory).toMatchObject({
      status: 'retracted',
      version: 5,
      epistemicMode: 'human_approved',
    });
    expect(controller.reviewMemory(retraction).memory.status).toBe('retracted');
    expect(
      store.readEvents(WORKSPACE_ID).map((event) => event.event_type),
    ).toEqual([
      'SOURCE_CAPTURED',
      'MEMORY_PROPOSED',
      'EVIDENCE_BOUND',
      'MEMORY_SUBMITTED_FOR_REVIEW',
      'MEMORY_APPROVED',
      'MEMORY_RETRACTED',
    ]);
    expect(() =>
      controller.reviewMemory({
        ...retraction,
        requestId: prefixedId('req', 92),
      }),
    ).toThrow(/stale or conflicts with a completed decision/u);
    store.close();
  });

  it('expires an approved time-bounded memory at its exact validity boundary', async () => {
    const store = inMemoryStore();
    const controller = controllerWith(
      store,
      new FunctionalExtractor((source) =>
        extractionResult(source, [
          decisionCandidate(source, { validUntil: T4 }),
        ]),
      ),
    );
    const captured = await controller.capture(captureInput());
    const memoryId = captured.memories[0]!.memory.memoryId;
    expect(captured.memories[0]!.memory.validUntil).toBe(T4);
    controller.reviewMemory({
      requestId: prefixedId('req', 93),
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      decidedBy: REVIEWER_ID,
      decidedAt: T3,
      rationale: '只在约定窗口内有效',
    });

    expect(controller.expireMemories(WORKSPACE_ID, T3)).toEqual([]);
    const expired = controller.expireMemories(WORKSPACE_ID, T4);
    expect(expired).toHaveLength(1);
    expect(expired[0]).toMatchObject({
      memoryId,
      status: 'expired',
      version: 5,
      validUntil: T4,
      epistemicMode: 'human_approved',
    });
    expect(controller.expireMemories(WORKSPACE_ID, T5)).toEqual([]);
    expect(
      store.readEvents(WORKSPACE_ID).map((event) => event.event_type),
    ).toEqual([
      'SOURCE_CAPTURED',
      'MEMORY_PROPOSED',
      'EVIDENCE_BOUND',
      'MEMORY_SUBMITTED_FOR_REVIEW',
      'MEMORY_APPROVED',
      'MEMORY_EXPIRED',
    ]);
    store.close();
  });

  it('makes an exact approval retry idempotent and rejects a competing stale approval', async () => {
    const store = inMemoryStore();
    const controller = controllerWith(
      store,
      new FunctionalExtractor((source) => extractionResult(source)),
    );
    const captured = await controller.capture(captureInput());
    const memoryId = captured.memories[0]!.memory.memoryId;
    const approval = {
      requestId: prefixedId('req', 4),
      memoryId,
      expectedVersion: 3,
      action: 'APPROVE' as const,
      decidedBy: REVIEWER_ID,
      decidedAt: T3,
      rationale: null,
    };
    expect(controller.reviewMemory(approval).memory.status).toBe('active');
    expect(controller.reviewMemory(approval).memory.status).toBe('active');
    expect(() =>
      controller.reviewMemory({
        ...approval,
        requestId: prefixedId('req', 5),
      }),
    ).toThrow(/stale or conflicts with a completed decision/u);
    expect(store.status().eventCount).toBe(5);
    store.close();
  });

  it('recovers the validated extraction and active state after a process restart', async () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'case-'));
    temporaryDirectories.push(root);
    mkdirSync(root, { recursive: true });
    const databasePath = join(root, 'continuum.sqlite');
    const firstStore = ContinuumSQLiteStore.open({ databasePath });
    const firstExtractor = new FunctionalExtractor((source) =>
      extractionResult(source),
    );
    const firstController = controllerWith(firstStore, firstExtractor);
    const captured = await firstController.capture(captureInput());
    firstController.reviewMemory({
      requestId: prefixedId('req', 6),
      memoryId: captured.memories[0]!.memory.memoryId,
      expectedVersion: 3,
      action: 'APPROVE',
      decidedBy: REVIEWER_ID,
      decidedAt: T3,
      rationale: null,
    });
    firstStore.close();

    const secondStore = ContinuumSQLiteStore.open({ databasePath });
    const forbiddenExtractor = new FunctionalExtractor(() => {
      throw new Error('extractor must not be called during cache recovery');
    });
    const secondController = controllerWith(secondStore, forbiddenExtractor);
    const recovered = await secondController.capture(captureInput());
    expect(recovered.extractionDisposition).toBe('recovered');
    expect(recovered.memories[0]?.memory).toMatchObject({
      status: 'active',
      version: 4,
    });
    expect(forbiddenExtractor.calls).toBe(0);
    expect(secondStore.status()).toMatchObject({
      mode: 'READ_WRITE',
      eventCount: 5,
      validatedExtractionCount: 1,
    });
    secondStore.close();
  });
});

const approveInput = (
  memoryId: string,
  requestSeed: number,
  decidedAt: string,
) => ({
  requestId: prefixedId('req', requestSeed),
  memoryId,
  expectedVersion: 3,
  action: 'APPROVE' as const,
  decidedBy: REVIEWER_ID,
  decidedAt,
  rationale: null,
});

const conflictSetup = async (
  store: ContinuumSQLiteStore,
): Promise<{
  controller: CaptureToMemoryController;
  activeId: string;
  conflictedId: string;
  conflictedVersion: number;
}> => {
  let call = 0;
  const controller = controllerWith(
    store,
    new FunctionalExtractor((source) => {
      call += 1;
      return extractionResult(
        source,
        [
          call === 1
            ? decisionCandidate(source)
            : decisionCandidate(source, {
                canonicalClaim: '改用冷色霓虹作为主视觉',
              }),
        ],
        call,
      );
    }),
  );
  const first = await controller.capture(captureInput());
  const activeId = first.memories[0]!.memory.memoryId;
  controller.reviewMemory(approveInput(activeId, 11, T3));
  const second = await controller.capture(
    captureInput({ requestId: prefixedId('req', 12) }),
  );
  const conflicted = controller.reviewMemory(
    approveInput(second.memories[0]!.memory.memoryId, 13, T4),
  );
  return {
    controller,
    activeId,
    conflictedId: conflicted.memory.memoryId,
    conflictedVersion: conflicted.memory.version,
  };
};

describe('Step 7.5 atomic completion handoff', () => {
  it('recovers after a crash between the atomic commit and the event batch without a second Minds call', async () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'crash-'));
    temporaryDirectories.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const store = ContinuumSQLiteStore.open({ databasePath });
    const extractor = new FunctionalExtractor((source) =>
      extractionResult(source),
    );
    const controller = controllerWith(store, extractor);

    (store as unknown as Record<string, unknown>)['appendDomainEvents'] =
      () => {
        throw new Error('simulated crash after atomic completion commit');
      };
    await expect(controller.capture(captureInput())).rejects.toThrow(
      /simulated crash/u,
    );
    delete (store as unknown as Record<string, unknown>)['appendDomainEvents'];

    expect(store.status()).toMatchObject({
      eventCount: 1,
      mindsAuditCount: 1,
      validatedExtractionCount: 1,
    });

    const recovered = await controller.capture(captureInput());
    expect(recovered.extractionDisposition).toBe('recovered');
    expect(recovered.memories[0]?.memory.status).toBe('pending_review');
    expect(extractor.calls).toBe(1);
    store.close();

    const reopened = ContinuumSQLiteStore.open({ databasePath });
    expect(reopened.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      eventCount: 4,
      mindsAuditCount: 1,
      validatedExtractionCount: 1,
    });
    reopened.close();
  });
});

describe('Step 8 conflict admission and resolution', () => {
  it('intercepts an approval that contradicts an active memory and parks it as a conflict set', async () => {
    const store = inMemoryStore();
    const { controller, activeId, conflictedId } = await conflictSetup(store);

    const item = controller.reviewMemory(approveInput(conflictedId, 13, T4));
    expect(item.memory).toMatchObject({ status: 'conflicted', version: 4 });
    expect(item.unresolvedConflicts).toHaveLength(1);
    expect(item.unresolvedConflicts[0]).toMatchObject({
      existingMemoryId: activeId,
      proposedMemoryId: conflictedId,
      status: 'unresolved',
    });
    expect(store.getMemory(activeId)).toMatchObject({ status: 'active' });
    expect(
      store.readEvents(WORKSPACE_ID).map((event) => event.event_type),
    ).toContain('CONFLICT_DETECTED');
    expect(() =>
      controller.reviewMemory({
        ...approveInput(conflictedId, 14, T4),
        expectedVersion: 4,
      }),
    ).toThrow(/stale|pending review/u);
    store.close();
  });

  it('KEEP_EXISTING rejects the candidate, resolves the set, and reconstructs on exact retry', async () => {
    const store = inMemoryStore();
    const { controller, activeId, conflictedId, conflictedVersion } =
      await conflictSetup(store);
    const request = {
      requestId: prefixedId('req', 20),
      memoryId: conflictedId,
      expectedVersion: conflictedVersion,
      action: 'KEEP_EXISTING' as const,
      decidedBy: REVIEWER_ID,
      decidedAt: T5,
      rationale: '保留现有方向',
    };
    const result = controller.resolveConflicts(request);
    expect(result.outcome).toMatchObject({
      action: 'KEEP_EXISTING',
      rejectedMemoryId: conflictedId,
      activatedMemoryId: null,
      supersededMemoryIds: [],
    });
    expect(result.proposed.memory.status).toBe('rejected');
    expect(result.replacement).toBeNull();
    expect(result.conflicts[0]).toMatchObject({
      status: 'resolved',
      resolution: 'KEEP_EXISTING',
      resolvedBy: REVIEWER_ID,
    });
    expect(store.getMemory(activeId)).toMatchObject({ status: 'active' });

    const retried = controller.resolveConflicts(request);
    expect(retried.outcome).toEqual(result.outcome);
    expect(() =>
      controller.resolveConflicts({
        ...request,
        requestId: prefixedId('req', 21),
      }),
    ).toThrow(/stale|not conflicted/u);
    store.close();
  });

  it('SUPERSEDE_EXISTING activates the candidate over every conflicting active and survives replay', async () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'supersede-'));
    temporaryDirectories.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const store = ContinuumSQLiteStore.open({ databasePath });

    let call = 0;
    const plans = [
      { scopePath: '/project/neon-garden', canonicalClaim: '采用暖色胶片' },
      { scopePath: '/project/aurora', canonicalClaim: '采用暖色胶片' },
      { scopePath: '/project', canonicalClaim: '全线改用冷色霓虹' },
    ] as const;
    const controller = controllerWith(
      store,
      new FunctionalExtractor((source) => {
        call += 1;
        return extractionResult(
          source,
          [decisionCandidate(source, plans[call - 1])],
          call,
        );
      }),
    );
    const ids: string[] = [];
    for (const [index] of plans.entries()) {
      const captured = await controller.capture(
        captureInput({ requestId: prefixedId('req', 30 + index) }),
      );
      ids.push(captured.memories[0]!.memory.memoryId);
    }
    controller.reviewMemory(approveInput(ids[0]!, 40, T3));
    controller.reviewMemory(approveInput(ids[1]!, 41, T3));
    const conflicted = controller.reviewMemory(approveInput(ids[2]!, 42, T4));
    expect(conflicted.memory.status).toBe('conflicted');
    expect(conflicted.unresolvedConflicts).toHaveLength(2);

    const result = controller.resolveConflicts({
      requestId: prefixedId('req', 43),
      memoryId: ids[2]!,
      expectedVersion: conflicted.memory.version,
      action: 'SUPERSEDE_EXISTING',
      decidedBy: REVIEWER_ID,
      decidedAt: T5,
      rationale: '新的全线方向覆盖旧决定',
    });
    expect(result.outcome).toMatchObject({
      action: 'SUPERSEDE_EXISTING',
      activatedMemoryId: ids[2],
      supersededMemoryIds: [ids[0], ids[1]].sort(),
    });
    expect(result.proposed.memory).toMatchObject({
      status: 'active',
      epistemicMode: 'human_approved',
    });
    for (const supersededId of [ids[0]!, ids[1]!]) {
      expect(store.getMemory(supersededId)).toMatchObject({
        status: 'superseded',
        supersededBy: ids[2],
      });
    }
    store.close();

    const reopened = ContinuumSQLiteStore.open({ databasePath });
    expect(reopened.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
    });
    expect(reopened.getMemory(ids[2]!)).toMatchObject({ status: 'active' });
    expect(reopened.getMemory(ids[0]!)).toMatchObject({
      status: 'superseded',
      supersededBy: ids[2],
    });
    expect(
      reopened.listConflictsForProposedMemory(ids[2]!, 'resolved'),
    ).toHaveLength(2);
    reopened.close();
  });

  it('MERGE_INTO_NEW activates a human-sourced correction that supersedes the old active', async () => {
    const store = inMemoryStore();
    const { controller, activeId, conflictedId, conflictedVersion } =
      await conflictSetup(store);
    const statement = '主视觉保留暖色胶片，同时加入冷色霓虹点缀';
    const result = controller.resolveConflicts({
      requestId: prefixedId('req', 50),
      memoryId: conflictedId,
      expectedVersion: conflictedVersion,
      action: 'MERGE_INTO_NEW',
      decidedBy: REVIEWER_ID,
      decidedAt: T5,
      rationale: '两个方向合并为一个明确表述',
      correction: { statement },
    });
    expect(result.replacement).not.toBeNull();
    const replacement = result.replacement!;
    expect(replacement.memory).toMatchObject({
      status: 'active',
      epistemicMode: 'human_approved',
      canonicalClaim: statement,
      supersedes: [activeId],
    });
    expect(replacement.source).toMatchObject({
      sourceType: 'manual',
      authorId: REVIEWER_ID,
      rawText: statement,
    });
    expect(replacement.evidence[0]).toMatchObject({
      quote: statement,
      startOffset: 0,
      endOffset: statement.length,
    });
    expect(result.proposed.memory.status).toBe('rejected');
    expect(store.getMemory(activeId)).toMatchObject({
      status: 'superseded',
      supersededBy: replacement.memory.memoryId,
    });
    expect(result.outcome).toMatchObject({
      action: 'MERGE_INTO_NEW',
      activatedMemoryId: replacement.memory.memoryId,
      rejectedMemoryId: conflictedId,
      supersededMemoryIds: [activeId],
    });
    expect(result.outcome.correctionSourceEventId).toBe(
      replacement.source.sourceEventId,
    );
    store.close();
  });

  it('SPLIT_SCOPE requires a strict descendant scope and rescopes the correction', async () => {
    const store = inMemoryStore();
    const { controller, activeId, conflictedId, conflictedVersion } =
      await conflictSetup(store);
    const base = {
      memoryId: conflictedId,
      expectedVersion: conflictedVersion,
      action: 'SPLIT_SCOPE' as const,
      decidedBy: REVIEWER_ID,
      decidedAt: T5,
      rationale: '仅印刷物改用冷色',
    };
    expect(() =>
      controller.resolveConflicts({
        ...base,
        requestId: prefixedId('req', 60),
        correction: { statement: '印刷物改用冷色霓虹' },
      }),
    ).toThrow(/narrower scopePath/u);
    expect(() =>
      controller.resolveConflicts({
        ...base,
        requestId: prefixedId('req', 61),
        correction: {
          statement: '印刷物改用冷色霓虹',
          scopePath: '/somewhere/else',
        },
      }),
    ).toThrow(/strict descendant/u);

    const result = controller.resolveConflicts({
      ...base,
      requestId: prefixedId('req', 62),
      correction: {
        statement: '印刷物改用冷色霓虹',
        scopePath: '/project/neon-garden/print',
      },
    });
    expect(result.replacement!.memory).toMatchObject({
      status: 'active',
      scopePath: '/project/neon-garden/print',
      supersedes: [activeId],
    });
    expect(store.getMemory(activeId)).toMatchObject({ status: 'superseded' });
    expect(result.proposed.memory.status).toBe('rejected');
    store.close();
  });

  it('fails closed when a resolution would contradict an active memory outside the conflict set', async () => {
    const store = inMemoryStore();
    let call = 0;
    const plans = [
      { scopePath: '/project/neon-garden', canonicalClaim: '采用暖色胶片' },
      { scopePath: '/project', canonicalClaim: '全线改用冷色霓虹' },
      { scopePath: '/project/aurora', canonicalClaim: '极光项目使用水彩' },
    ] as const;
    const controller = controllerWith(
      store,
      new FunctionalExtractor((source) => {
        call += 1;
        return extractionResult(
          source,
          [decisionCandidate(source, plans[call - 1])],
          call,
        );
      }),
    );
    const ids: string[] = [];
    for (const [index] of plans.entries()) {
      const captured = await controller.capture(
        captureInput({ requestId: prefixedId('req', 70 + index) }),
      );
      ids.push(captured.memories[0]!.memory.memoryId);
    }
    controller.reviewMemory(approveInput(ids[0]!, 80, T3));
    const conflicted = controller.reviewMemory(approveInput(ids[1]!, 81, T4));
    expect(conflicted.memory.status).toBe('conflicted');
    expect(conflicted.unresolvedConflicts).toHaveLength(1);
    const lateActive = controller.reviewMemory(approveInput(ids[2]!, 82, T4));
    expect(lateActive.memory.status).toBe('active');

    expect(() =>
      controller.resolveConflicts({
        requestId: prefixedId('req', 83),
        memoryId: ids[1]!,
        expectedVersion: conflicted.memory.version,
        action: 'SUPERSEDE_EXISTING',
        decidedBy: REVIEWER_ID,
        decidedAt: T5,
        rationale: null,
      }),
    ).toThrow(/would contradict other active memories/u);
    expect(store.getMemory(ids[1]!)).toMatchObject({ status: 'conflicted' });
    expect(store.getMemory(ids[0]!)).toMatchObject({ status: 'active' });
    expect(store.getMemory(ids[2]!)).toMatchObject({ status: 'active' });
    store.close();
  });
});

describe('durable Minds audit bridge', () => {
  it('persists lifecycle phases but refuses to persist a capture completion alone', async () => {
    const store = inMemoryStore();
    const sink = new SQLiteMindsAuditSink(store);
    const base = {
      protocol: 'continuum.minds-audit.v1' as const,
      interactionId: prefixedId('min', 80),
      task: 'capture' as const,
      workspaceId: WORKSPACE_ID,
      alias: 'ctm-00000000000000000000-capture',
      requestSha256: digest(80),
      cognitionBalanceBefore: 50,
      errorCode: null,
    };
    const started: MindsAuditRecord = {
      ...base,
      phase: 'STARTED',
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: null,
      occurredAt: T1,
    };
    const completed: MindsAuditRecord = {
      ...base,
      phase: 'COMPLETED',
      replySha256: digest(81),
      replyFingerprint: digest(82),
      deliveryPath: 'wait_for_reply',
      occurredAt: T2,
    };
    await sink.append(started);
    await expect(sink.append(completed)).rejects.toThrow(
      /commitCaptureCompletion/u,
    );
    expect(store.listMindsAuditRecords(WORKSPACE_ID)).toEqual([started]);
    store.close();
  });
});

describe('deterministic controller IDs', () => {
  it('are stable, namespace-separated UUIDv4-shaped identifiers', () => {
    const first = deterministicId('mem', 'continuum.test.v1', ['same']);
    expect(first).toBe(
      deterministicId('mem', 'continuum.test.v1', ['same']),
    );
    expect(first).not.toBe(
      deterministicId('mem', 'continuum.test.v2', ['same']),
    );
    expect(first).toMatch(
      /^mem_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/u,
    );
  });

  it('keeps proposal parsing strict before IDs are assigned by the controller', () => {
    expect(() =>
      MemoryProposalSchema.parse({
        protocol: 'continuum.memory.v1',
        sourceEventId: prefixedId('src', 1),
        candidates: [],
      }),
    ).toThrow();
  });
});
