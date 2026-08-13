import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import {
  GroundedMemoryContextSchema,
  type GroundedMemoryContext,
  type MemoryCandidate,
  type SourceEvent,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';
import { conversationAlias } from '@continuum/minds-adapter';
import {
  GROUNDED_LOCAL_ABSTENTION_TEXT,
} from '@continuum/memory-domain';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { afterEach, describe, expect, it } from 'vitest';

import {
  CaptureToMemoryController,
  GroundedRecallController,
  SQLiteMindsAuditSink,
  StoreBackedMindsAdmission,
  buildEgressManifest,
  CAPABILITY_MANIFEST_VERSION,
  resolveLiveEnvironment,
  runLivePreflight,
  type CaptureExtractionResult,
  type CaptureMemoryExtractor,
  type CaptureSourceInput,
  type GroundedAnswerProvider,
  type GroundedAnswerProviderResult,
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
  '../../../.agent-tmp/CONTINUUM-STEP9',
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
    rationale: null,
    ...overrides,
  };
};

const extractionResult = (
  source: SourceEvent,
  candidates: readonly MemoryCandidate[],
  value: number,
): CaptureExtractionResult => {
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
      candidates,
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
};

class FunctionalExtractor implements CaptureMemoryExtractor {
  #call = 0;
  readonly #plans: readonly Partial<MemoryCandidate>[];

  constructor(plans: readonly Partial<MemoryCandidate>[]) {
    this.#plans = plans;
  }

  async extract(source: SourceEvent): Promise<CaptureExtractionResult> {
    this.#call += 1;
    return extractionResult(
      source,
      [decisionCandidate(source, this.#plans[this.#call - 1])],
      this.#call,
    );
  }
}

class FunctionalAnswerer implements GroundedAnswerProvider {
  calls = 0;
  lastContext: GroundedMemoryContext | null = null;
  overrides: (context: GroundedMemoryContext) => Record<string, unknown>;
  auditOverrides: Record<string, unknown> = {};

  constructor(
    overrides: (
      context: GroundedMemoryContext,
    ) => Record<string, unknown> = () => ({}),
  ) {
    this.overrides = overrides;
  }

  async answer(
    context: GroundedMemoryContext,
  ): Promise<GroundedAnswerProviderResult> {
    this.calls += 1;
    this.lastContext = GroundedMemoryContextSchema.parse(context);
    const replyFingerprint = digest(500 + this.calls);
    const shared = {
      interactionId: prefixedId('min', 500 + this.calls),
      alias: 'ctm-00000000000000000000-conversation',
      requestSha256: digest(600 + this.calls),
      replySha256: digest(700 + this.calls),
      replyFingerprint,
    };
    return {
      value: {
        protocol: 'continuum.grounded-answer.v1',
        contextNonce: context.contextNonce,
        answer: '基于已验证记忆：主视觉采用暖色模拟胶片。',
        usedMemoryIds: context.activeMemories.map((entry) => entry.memoryId),
        uncertainty: 'partial',
        unsupportedClaims: [],
        ...this.overrides(context),
      },
      receipt: {
        protocol: 'continuum.minds-invocation-receipt.v1',
        ...shared,
        task: 'conversation',
        deliveryPath: 'wait_for_reply',
        historyFingerprintBefore: 'fp-before',
        cognitionBalanceBefore: 40,
        completedAt: T4,
      },
      completedAudit: {
        protocol: 'continuum.minds-audit.v1',
        ...shared,
        phase: 'COMPLETED',
        task: 'conversation',
        workspaceId: WORKSPACE_ID,
        deliveryPath: 'wait_for_reply',
        cognitionBalanceBefore: 40,
        errorCode: null,
        occurredAt: T4,
        ...this.auditOverrides,
      },
    };
  }
}

const inMemoryStore = (): ContinuumSQLiteStore =>
  ContinuumSQLiteStore.open({ databasePath: ':memory:', allowInMemory: true });

const seedActiveMemory = async (
  store: ContinuumSQLiteStore,
  plans: readonly Partial<MemoryCandidate>[] = [{}],
): Promise<{ capture: CaptureToMemoryController; memoryIds: string[] }> => {
  const capture = new CaptureToMemoryController({
    store,
    extractor: new FunctionalExtractor(plans),
    controllerServiceId: SERVICE_ID,
  });
  const memoryIds: string[] = [];
  for (const [index] of plans.entries()) {
    const captured = await capture.capture(
      captureInput({ requestId: prefixedId('req', 10 + index) }),
    );
    memoryIds.push(captured.memories[0]!.memory.memoryId);
  }
  return { capture, memoryIds };
};

const approve = (
  capture: CaptureToMemoryController,
  memoryId: string,
  requestSeed: number,
): void => {
  capture.reviewMemory({
    requestId: prefixedId('req', requestSeed),
    memoryId,
    expectedVersion: 3,
    action: 'APPROVE',
    decidedBy: REVIEWER_ID,
    decidedAt: T3,
    rationale: null,
  });
};

const recallInput = (requestSeed: number, overrides: Record<string, unknown> = {}) => ({
  requestId: prefixedId('req', requestSeed),
  workspaceId: WORKSPACE_ID,
  question: '当前的主视觉方向是什么？',
  scopePath: '/project',
  askedAt: T4,
  ...overrides,
});

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('Step 9 grounded recall', () => {
  it('answers from a verified context with a self-binding receipt and atomic audit pairing', async () => {
    const store = inMemoryStore();
    const { capture, memoryIds } = await seedActiveMemory(store);
    approve(capture, memoryIds[0]!, 20);
    const provider = new FunctionalAnswerer();
    const recall = new GroundedRecallController({ store, provider });

    const result = await recall.answerGrounded(recallInput(30));
    expect(result.disposition).toBe('answered');
    expect(result.answerOrigin).toBe('mind');
    expect(result.answer.usedMemoryIds).toEqual([memoryIds[0]]);
    expect(result.staleMemoryIds).toEqual([]);
    expect(result.receipt).toMatchObject({
      workspaceId: WORKSPACE_ID,
      scopePath: '/project',
      answerOrigin: 'mind',
      eligibleMemoryCount: 1,
      journalSequence: 5,
      aliasHistoryFingerprintBefore: 'fp-before',
    });
    expect(result.receipt.activeMemoryVersions).toHaveLength(1);
    expect(provider.lastContext).toMatchObject({
      workspaceId: WORKSPACE_ID,
      scopePath: '/project',
      prohibitedMemoryIds: [],
    });
    expect(provider.lastContext?.contextNonce).toBe(result.receipt.contextNonce);
    expect(store.status()).toMatchObject({
      groundedReceiptCount: 1,
      mindsAuditCount: 2,
    });
    store.close();
  });

  it('filters ineligible memories into the prohibited set and the exclusion histogram', async () => {
    const store = inMemoryStore();
    const { capture, memoryIds } = await seedActiveMemory(store, [
      {},
      {
        canonicalClaim: '被拒绝的候选',
        conflictKey: 'visual.rejected_direction',
      },
    ]);
    approve(capture, memoryIds[0]!, 20);
    capture.reviewMemory({
      requestId: prefixedId('req', 21),
      memoryId: memoryIds[1]!,
      expectedVersion: 3,
      action: 'REJECT',
      decidedBy: REVIEWER_ID,
      decidedAt: T3,
      rationale: null,
    });
    const provider = new FunctionalAnswerer();
    const recall = new GroundedRecallController({ store, provider });

    const result = await recall.answerGrounded(recallInput(31));
    expect(result.answerOrigin).toBe('mind');
    expect(provider.lastContext?.activeMemories.map((m) => m.memoryId)).toEqual(
      [memoryIds[0]],
    );
    expect(provider.lastContext?.prohibitedMemoryIds).toEqual([memoryIds[1]]);
    expect(
      result.receipt.exclusionSummary.find(
        (entry) => entry.reason === 'status_not_active',
      )?.count,
    ).toBe(1);
    store.close();
  });

  it('abstains locally without any provider call when nothing is eligible in scope', async () => {
    const store = inMemoryStore();
    const { capture, memoryIds } = await seedActiveMemory(store);
    approve(capture, memoryIds[0]!, 20);
    const provider = new FunctionalAnswerer();
    const recall = new GroundedRecallController({ store, provider });

    const result = await recall.answerGrounded(
      recallInput(32, { scopePath: '/elsewhere' }),
    );
    expect(result.disposition).toBe('answered');
    expect(result.answerOrigin).toBe('local_abstention');
    expect(result.answer.answer).toBe(GROUNDED_LOCAL_ABSTENTION_TEXT);
    expect(result.answer.uncertainty).toBe('high');
    expect(provider.calls).toBe(0);
    expect(
      result.receipt.exclusionSummary.some(
        (entry) => entry.reason === 'scope_mismatch',
      ),
    ).toBe(true);
    expect(store.status()).toMatchObject({
      groundedReceiptCount: 1,
      mindsAuditCount: 1,
    });
    store.close();
  });

  it('replays by request identity, fails closed on drift, and annotates staleness after supersession', async () => {
    const store = inMemoryStore();
    const { capture, memoryIds } = await seedActiveMemory(store, [
      {},
      { canonicalClaim: '改用冷色霓虹作为主视觉' },
    ]);
    approve(capture, memoryIds[0]!, 20);
    const provider = new FunctionalAnswerer();
    const recall = new GroundedRecallController({ store, provider });

    const first = await recall.answerGrounded(recallInput(33));
    expect(first.disposition).toBe('answered');
    const replay = await recall.answerGrounded(recallInput(33));
    expect(replay.disposition).toBe('replayed');
    expect(replay.staleMemoryIds).toEqual([]);
    expect(provider.calls).toBe(1);
    await expect(
      recall.answerGrounded(recallInput(33, { question: '换了一个问题？' })),
    ).rejects.toThrow(/identity drift: question/u);
    await expect(
      recall.answerGrounded(recallInput(33, { scopePath: '/project/neon-garden' })),
    ).rejects.toThrow(/identity drift: scope/u);

    const conflicted = capture.reviewMemory({
      requestId: prefixedId('req', 22),
      memoryId: memoryIds[1]!,
      expectedVersion: 3,
      action: 'APPROVE',
      decidedBy: REVIEWER_ID,
      decidedAt: T4,
      rationale: null,
    });
    expect(conflicted.memory.status).toBe('conflicted');
    capture.resolveConflicts({
      requestId: prefixedId('req', 23),
      memoryId: memoryIds[1]!,
      expectedVersion: conflicted.memory.version,
      action: 'SUPERSEDE_EXISTING',
      decidedBy: REVIEWER_ID,
      decidedAt: T5,
      rationale: null,
    });
    const stale = await recall.answerGrounded(recallInput(33));
    expect(stale.disposition).toBe('replayed');
    expect(stale.staleMemoryIds).toEqual([memoryIds[0]]);
    store.close();
  });

  it('rejects a provider citing outside the context and records the rejection as FAILED', async () => {
    const store = inMemoryStore();
    const { capture, memoryIds } = await seedActiveMemory(store);
    approve(capture, memoryIds[0]!, 20);
    const foreignId = prefixedId('mem', 999);
    const provider = new FunctionalAnswerer(() => ({
      usedMemoryIds: [foreignId],
    }));
    const recall = new GroundedRecallController({ store, provider });

    await expect(recall.answerGrounded(recallInput(34))).rejects.toThrow(
      /outside the supplied context/u,
    );
    const phases = store
      .listMindsAuditRecords(WORKSPACE_ID)
      .map((record) => (record as { phase: string; errorCode: string | null }));
    expect(
      phases.some(
        (record) =>
          record.phase === 'FAILED' &&
          record.errorCode === 'CONTROLLER_REJECTED',
      ),
    ).toBe(true);
    expect(store.status().groundedReceiptCount).toBe(0);
    store.close();
  });

  it('rejects nonce drift and cross-workspace audits from a mis-wired provider', async () => {
    const store = inMemoryStore();
    const { capture, memoryIds } = await seedActiveMemory(store);
    approve(capture, memoryIds[0]!, 20);

    const badNonce = new FunctionalAnswerer(() => ({
      contextNonce: 'ffffffffffffffff',
    }));
    await expect(
      new GroundedRecallController({ store, provider: badNonce }).answerGrounded(
        recallInput(35),
      ),
    ).rejects.toThrow(/does not echo/u);

    const foreignWorkspace = new FunctionalAnswerer();
    foreignWorkspace.auditOverrides = { workspaceId: prefixedId('wsp', 9) };
    await expect(
      new GroundedRecallController({
        store,
        provider: foreignWorkspace,
      }).answerGrounded(recallInput(36)),
    ).rejects.toThrow(/workspace boundary/u);
    store.close();
  });

  it('classifies an honest zero-citation reply as a mind abstention and pairs its audit', async () => {
    const store = inMemoryStore();
    const { capture, memoryIds } = await seedActiveMemory(store);
    approve(capture, memoryIds[0]!, 20);
    const provider = new FunctionalAnswerer(() => ({
      usedMemoryIds: [],
      uncertainty: 'high',
      answer: '我的已验证记忆不足以回答这个问题。',
    }));
    const recall = new GroundedRecallController({ store, provider });

    const result = await recall.answerGrounded(recallInput(37));
    expect(result.answerOrigin).toBe('mind_abstention');
    expect(result.disposition).toBe('answered');
    expect(store.status()).toMatchObject({
      groundedReceiptCount: 1,
      mindsAuditCount: 2,
    });
    store.close();
  });

  it('fails closed when the byte budget cannot carry any eligible memory', async () => {
    const store = inMemoryStore();
    const { capture, memoryIds } = await seedActiveMemory(store, [
      { canonicalClaim: '采用暖色模拟胶片作为主视觉。'.repeat(200) },
    ]);
    approve(capture, memoryIds[0]!, 20);
    const provider = new FunctionalAnswerer();
    const recall = new GroundedRecallController({
      store,
      provider,
      contextByteBudget: 1_024,
    });
    await expect(recall.answerGrounded(recallInput(38))).rejects.toThrow(
      /byte budget/u,
    );
    expect(provider.calls).toBe(0);
    expect(store.status().groundedReceiptCount).toBe(0);
    store.close();
  });

  it('survives restart: replays the persisted receipt and passes pairing verification', async () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'recall-'));
    temporaryDirectories.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const store = ContinuumSQLiteStore.open({ databasePath });
    const { capture, memoryIds } = await seedActiveMemory(store);
    approve(capture, memoryIds[0]!, 20);
    const provider = new FunctionalAnswerer();
    const first = await new GroundedRecallController({
      store,
      provider,
    }).answerGrounded(recallInput(39));
    expect(first.disposition).toBe('answered');
    store.close();

    const reopened = ContinuumSQLiteStore.open({ databasePath });
    expect(reopened.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      groundedReceiptCount: 1,
    });
    const replayProvider = new FunctionalAnswerer();
    const replayed = await new GroundedRecallController({
      store: reopened,
      provider: replayProvider,
    }).answerGrounded(recallInput(39));
    expect(replayed.disposition).toBe('replayed');
    expect(replayed.answer).toEqual(first.answer);
    expect(replayProvider.calls).toBe(0);
    reopened.close();
  });

  it('refuses to recall from a store whose integrity verification failed', async () => {
    mkdirSync(TASK_TEMP_ROOT, { recursive: true });
    const root = mkdtempSync(join(TASK_TEMP_ROOT, 'integrity-'));
    temporaryDirectories.push(root);
    const databasePath = join(root, 'continuum.sqlite');
    const store = ContinuumSQLiteStore.open({ databasePath });
    const { capture, memoryIds } = await seedActiveMemory(store);
    approve(capture, memoryIds[0]!, 20);
    store.close();

    const raw = new DatabaseSync(databasePath, { defensive: false });
    raw.exec(`
      DROP TRIGGER memory_events_no_update;
      UPDATE memory_events
      SET payload_json = replace(payload_json, '暖色', '冷色')
      WHERE event_type = 'MEMORY_PROPOSED';
    `);
    raw.close();

    const damaged = ContinuumSQLiteStore.open({ databasePath });
    const provider = new FunctionalAnswerer();
    const recall = new GroundedRecallController({ store: damaged, provider });
    await expect(recall.answerGrounded(recallInput(40))).rejects.toThrow(
      /integrity is not verified/u,
    );
    expect(provider.calls).toBe(0);
    damaged.close();
  });
});

describe('live connection gates', () => {
  it('resolves the live environment fail-closed with named remediation', () => {
    const empty = resolveLiveEnvironment({});
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.problems.join('\n')).toMatch(/CONTINUUM_MIND_ID/u);
      expect(empty.problems.join('\n')).toMatch(
        /CONTINUUM_JOURNAL_ANCHOR_PATH/u,
      );
      expect(empty.problems.join('\n')).not.toMatch(/sk-|key-value/u);
    }
    const resolved = resolveLiveEnvironment({
      CONTINUUM_MIND_ID: '11111111-1111-4111-8111-111111111111',
      CONTINUUM_DB_PATH: '/var/lib/continuum/continuum.sqlite',
      CONTINUUM_JOURNAL_ANCHOR_PATH:
        '/var/lib/continuum-anchor/continuum-anchor.sqlite',
      CONTINUUM_OPERATOR_USER_ID: USER_ID,
    });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.config).toMatchObject({
        minimumCognitionBalance: 1,
        maxCompletedCallsPerDay: 8,
      });
    }
    const zeroFloor = resolveLiveEnvironment({
      CONTINUUM_MIND_ID: '11111111-1111-4111-8111-111111111111',
      CONTINUUM_DB_PATH: '/var/lib/continuum/continuum.sqlite',
      CONTINUUM_JOURNAL_ANCHOR_PATH:
        '/var/lib/continuum-anchor/continuum-anchor.sqlite',
      CONTINUUM_OPERATOR_USER_ID: USER_ID,
      CONTINUUM_MIN_COGNITION_FLOOR: '0',
    });
    expect(zeroFloor.ok).toBe(false);
  });

  it('blocks spends on dangling STARTED interactions and the durable daily cap', async () => {
    const store = inMemoryStore();
    const sink = new SQLiteMindsAuditSink(store);
    const startedInteraction = prefixedId('min', 900);
    await sink.append({
      protocol: 'continuum.minds-audit.v1',
      interactionId: startedInteraction,
      phase: 'STARTED',
      task: 'capture',
      workspaceId: WORKSPACE_ID,
      alias: 'ctm-00000000000000000000-capture',
      requestSha256: digest(900),
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: 'none',
      cognitionBalanceBefore: null,
      errorCode: null,
      occurredAt: T1,
    });
    const config = {
      mindId: '11111111-1111-4111-8111-111111111111',
      databasePath: '/var/lib/continuum/continuum.sqlite',
      journalAnchorPath:
        '/var/lib/continuum-anchor/continuum-anchor.sqlite',
      operatorUserId: USER_ID,
      minimumCognitionBalance: 1,
      maxCompletedCallsPerDay: 1,
    };
    const blocked = runLivePreflight(store, config, T0, []);
    expect(blocked.blocked).toBe(true);
    expect(blocked.reasons.join('\n')).toContain(startedInteraction);
    expect(blocked.reasons.join('\n')).toContain(
      `--acknowledge-dangling ${startedInteraction}`,
    );
    expect(blocked.reasons.join('\n')).not.toContain(
      '--acknowledge-dangling=',
    );

    const acknowledged = runLivePreflight(store, config, T0, [
      startedInteraction,
    ]);
    expect(acknowledged.blocked).toBe(false);
    expect(acknowledged.remainingInWindow).toBe(1);

    store.appendMindsAuditRecord({
      interactionId: prefixedId('min', 901),
      phase: 'COMPLETED',
      task: 'probe',
      workspaceId: WORKSPACE_ID,
      replyFingerprint: digest(901),
      createdAt: T2,
      record: {
        protocol: 'continuum.minds-audit.v1',
        interactionId: prefixedId('min', 901),
        phase: 'COMPLETED',
        task: 'probe',
        workspaceId: WORKSPACE_ID,
        alias: 'ctm-00000000000000000000-probe',
        requestSha256: digest(902),
        replySha256: digest(903),
        replyFingerprint: digest(901),
        deliveryPath: 'wait_for_reply',
        cognitionBalanceBefore: 10,
        errorCode: null,
        occurredAt: T2,
      },
    });
    const capped = runLivePreflight(store, config, T0, [startedInteraction]);
    expect(capped.blocked).toBe(true);
    expect(capped.reasons.join('\n')).toMatch(/daily live-call cap/u);
    store.close();
  });

  it('builds an egress manifest bound to the exact payload hash', () => {
    const context = GroundedMemoryContextSchema.parse({
      protocol: 'continuum.grounded-context.v1',
      workspaceId: WORKSPACE_ID,
      contextNonce: 'a1b2c3d4e5f60718',
      question: '当前方向？',
      scopePath: '/project',
      activeMemories: [],
      unresolvedConflicts: [],
      prohibitedMemoryIds: [],
    });
    const manifest = buildEgressManifest(context);
    expect(manifest).toMatchObject({
      workspaceId: WORKSPACE_ID,
      memoryCount: 0,
      conflictCount: 0,
    });
    expect(manifest.payloadSha256).toBe(sha256CanonicalJson(context));
    expect(manifest.payload).toEqual(context);
    expect(manifest.topLevelFields).toEqual(
      Object.keys(context).sort(),
    );
    expect(manifest.task).toBe('conversation');
    expect(manifest.utf8Bytes).toBeGreaterThan(0);
  });

  it('enforces operator binding, spend consent, and the registry decision TTL at adapter admission', () => {
    const store = inMemoryStore();
    store.recordWorkspaceOperatorBinding({
      protocol: 'continuum.workspace-operator-binding.v1',
      bindingId: prefixedId('wob', 910),
      bindingVersion: 1,
      workspaceId: WORKSPACE_ID,
      operatorUserId: USER_ID,
      supersedesBindingId: null,
      boundAt: T0,
      reason: 'test owner authority',
    });
    store.recordMindsPrincipalBinding({
      protocol: 'continuum.minds-principal-binding.v1',
      bindingId: prefixedId('mpb', 911),
      bindingVersion: 1,
      workspaceId: WORKSPACE_ID,
      mindId: '11111111-1111-4111-8111-111111111111',
      operatorUserId: USER_ID,
      taskAliases: {
        capture: conversationAlias(WORKSPACE_ID, 'capture'),
        conversation: conversationAlias(WORKSPACE_ID, 'conversation'),
        creation: conversationAlias(WORKSPACE_ID, 'creation'),
        explanation: conversationAlias(WORKSPACE_ID, 'explanation'),
        followup: conversationAlias(WORKSPACE_ID, 'followup'),
        probe: conversationAlias(WORKSPACE_ID, 'probe'),
      },
      permittedOutboundTasks: ['conversation'],
      introduceAuthorization: {
        evidenceClass: 'operator_attested',
        interactionId: null,
        acknowledgedAt: T0,
        tenetSha256: digest(911),
        tenetSummary: 'test-only standing instruction',
      },
      protocolVersion: 'continuum.protocol.v1',
      policyVersion: 'continuum.policy.v1',
      capabilityManifestVersion: CAPABILITY_MANIFEST_VERSION,
      supersedesBindingId: null,
      boundAt: T0,
    });
    const config = {
      mindId: '11111111-1111-4111-8111-111111111111',
      databasePath: '/var/lib/continuum/continuum.sqlite',
      journalAnchorPath:
        '/var/lib/continuum-anchor/continuum-anchor.sqlite',
      operatorUserId: USER_ID,
      minimumCognitionBalance: 1,
      maxCompletedCallsPerDay: 8,
    };
    const input = cloneAndFreezeJson({
      protocol: 'continuum.grounded-context.v1',
      workspaceId: WORKSPACE_ID,
      contextNonce: 'a1b2c3d4e5f60718',
      question: '当前方向？',
      scopePath: '/',
      activeMemories: [],
      unresolvedConflicts: [],
      prohibitedMemoryIds: [],
    }) as JsonValue;
    const admission = new StoreBackedMindsAdmission({
      store,
      config,
      windowStartIso: () => T0,
      acknowledgedInteractionIds: () => [],
      cognitionSpendApproved: () => true,
      personalMemoryEgressApproved: () => false,
    });
    const common = {
      task: 'conversation' as const,
      workspaceId: WORKSPACE_ID,
      privateInput: input,
      attemptedAt: T1,
    };
    expect(() =>
      admission.assertCanInvoke({
        ...common,
        egressApproval: {
          protocol: 'continuum.minds-egress-approval.v1',
          workspaceId: WORKSPACE_ID,
          task: 'conversation',
          payloadSha256: sha256CanonicalJson(input),
          approvedBy: USER_ID,
          approvedAt: T0,
          expiresAt: '2026-08-05T10:15:00.000Z',
        },
      }),
    ).not.toThrow();
    expect(() =>
      admission.assertCanInvoke({
        ...common,
        egressApproval: {
          protocol: 'continuum.minds-egress-approval.v1',
          workspaceId: WORKSPACE_ID,
          task: 'conversation',
          payloadSha256: sha256CanonicalJson(input),
          approvedBy: USER_ID,
          approvedAt: T0,
          expiresAt: '2026-08-05T10:15:00.001Z',
        },
      }),
    ).toThrow(/capability-registry decision window/u);
    expect(() =>
      admission.assertCanInvoke({
        ...common,
        task: 'capture',
        egressApproval: {
          protocol: 'continuum.minds-egress-approval.v1',
          workspaceId: WORKSPACE_ID,
          task: 'capture',
          payloadSha256: sha256CanonicalJson(input),
          approvedBy: USER_ID,
          approvedAt: T0,
          expiresAt: '2026-08-05T10:15:00.000Z',
        },
      }),
    ).toThrow(/active seat binding/u);
    store.close();
  });
});
