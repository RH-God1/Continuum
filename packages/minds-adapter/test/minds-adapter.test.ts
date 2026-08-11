import { describe, expect, it } from 'vitest';

import {
  PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  PersonalTrustLensContextSchema,
  type GroundedMemoryContext,
  type MemoryConflict,
  type MemoryProposal,
  type MemoryRecord,
  type PersonalTrustLensContext,
  type SourceEvent,
} from '@continuum/contracts';
import {
  canonicalJson,
  sha256CanonicalJson,
  sha256Utf8,
} from '@continuum/memory-kernel';

import {
  InMemoryMindsAuditSink,
  MindsAdapterError,
  MindsApiError,
  MindsRuntimeControl,
  VerifiableMindsAdapter,
  conversationAlias,
  createMindsEgressApproval,
  createMindsClientFromEnvironment,
  parseSingleJsonReply,
  type CreativeContext,
  type FollowUpContext,
  type MindsClientPort,
  type MindsInvocationTransportContext,
  type MindsMessage,
  type MindsTask,
  type NativeRecallProbe,
} from '../src/index.js';

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`;

const T0 = '2026-08-05T12:00:00.000Z';
const T1 = '2026-08-05T12:01:00.000Z';
const T2 = '2026-08-05T12:02:00.000Z';
const MIND_ID = '11111111-1111-4111-8111-111111111111';
const WORKSPACE_ID = prefixedId('wsp', 1);
const USER_ID = prefixedId('usr', 2);
const SOURCE_ID = prefixedId('src', 3);
const MEMORY_ID = prefixedId('mem', 4);
const MEMORY_ID_2 = prefixedId('mem', 5);

const digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;

const sourceText = '我们决定采用暖色模拟胶片质感。';
const quote = '采用暖色模拟胶片质感';
const quoteStart = sourceText.indexOf(quote);

const source: SourceEvent = {
  protocol: 'continuum.source-event.v1',
  sourceEventId: SOURCE_ID,
  workspaceId: WORKSPACE_ID,
  sourceType: 'meeting',
  authorId: USER_ID,
  rawText: sourceText,
  rawTextSha256: digest(sourceText),
  occurredAt: T0,
  createdAt: T0,
};

const proposal = (
  sourceEventId = SOURCE_ID,
): MemoryProposal => ({
  protocol: 'continuum.memory.v1',
  sourceEventId,
  candidates: [
    {
      type: 'decision',
      subject: 'visual style',
      canonicalClaim: 'Use warm analogue film texture',
      conflictKey: 'visual.primary_style',
      scopePath: '/projects/neon-garden',
      epistemicMode: 'observed',
      quote,
      startOffset: quoteStart,
      endOffset: quoteStart + quote.length,
      offsetUnit: 'utf16_code_unit',
      rationale: 'Explicitly stated in the meeting.',
      modelConfidence: 0.99,
    },
  ],
});

const memory = (
  memoryId: string,
  status: MemoryRecord['status'],
  epistemicMode: MemoryRecord['epistemicMode'],
  version: number,
  overrides: Partial<MemoryRecord> = {},
): MemoryRecord => ({
  protocol: 'continuum.memory-record.v1',
  memoryId,
  workspaceId: WORKSPACE_ID,
  type: 'decision',
  status,
  subject: 'visual style',
  canonicalClaim:
    memoryId === MEMORY_ID
      ? 'Use warm analogue film texture'
      : 'Use full-frame cyberpunk neon',
  conflictKey: 'visual.primary_style',
  scopePath: '/projects/neon-garden',
  epistemicMode,
  validFrom: T0,
  supersedes: [],
  version,
  createdAt: T0,
  updatedAt: status === 'active' ? T1 : T0,
  ...overrides,
});

class FakeMindsPort implements MindsClientPort {
  enabled = true;
  cognition = 100;
  waitReply: MindsMessage | null = {
    fingerprint: 'fp-reply-1',
    messageText: canonicalJson(proposal()),
    senderType: 0,
    senderId: MIND_ID,
  };
  history: MindsMessage[] = [];
  /**
   * Rows visible before the prompt is sent — the adapter samples its
   * freshness watermark from these; `history` models the post-send state
   * used by recovery. Default: a human row so the watermark is 'fp-before'
   * and every 'fp-…' reply fingerprint used in these tests sorts after it.
   */
  historyBefore: MindsMessage[] = [
    { fingerprint: 'fp-before', messageText: 'earlier turn', senderType: 1 },
  ];
  failure: unknown = null;
  readonly calls: string[] = [];
  sentPrompt: string | null = null;
  ensureConversationSignal: AbortSignal | undefined;
  sendMessageSignal: AbortSignal | undefined;
  readonly invocationContexts: MindsInvocationTransportContext[] = [];
  onForInvocation: (() => void) | null = null;
  #historyCalls = 0;

  forInvocation(context: MindsInvocationTransportContext): MindsClientPort {
    this.onForInvocation?.();
    this.invocationContexts.push(context);
    return this;
  }

  async getMind(mindId: string) {
    this.calls.push('getMind');
    this.#maybeFail();
    return { mindId, isEnabled: this.enabled };
  }

  async getCognitionBalance(mindId: string) {
    this.calls.push('getCognitionBalance');
    this.#maybeFail();
    return { mindId, cognition: this.cognition };
  }

  async ensureConversation(
    alias: string,
    mindId: string,
    signal?: AbortSignal,
  ) {
    this.calls.push('ensureConversation');
    this.#maybeFail();
    this.ensureConversationSignal = signal;
    return { conversationId: 'conversation-1', alias, mindId };
  }

  async getLatestHistoryFingerprint() {
    this.calls.push('getLatestHistoryFingerprint');
    this.#maybeFail();
    return 'fp-before';
  }

  async sendMessage(input: {
    readonly alias: string;
    readonly messageText: string;
    readonly signal?: AbortSignal;
  }) {
    this.calls.push('sendMessage');
    this.#maybeFail();
    this.sentPrompt = input.messageText;
    this.sendMessageSignal = input.signal;
    return { accepted: true };
  }

  async waitForReply() {
    this.calls.push('waitForReply');
    this.#maybeFail();
    return this.waitReply === null
      ? ({ timedOut: true } as const)
      : ({ timedOut: false, reply: this.waitReply } as const);
  }

  /** Per-call fault hook: call 1 is the pre-send watermark sample. */
  onGetHistory: ((call: number) => void) | null = null;

  async getHistory() {
    this.calls.push('getHistory');
    this.#maybeFail();
    this.#historyCalls += 1;
    this.onGetHistory?.(this.#historyCalls);
    return this.#historyCalls === 1
      ? [...this.historyBefore]
      : [...this.history];
  }

  #maybeFail(): void {
    if (this.failure !== null) throw this.failure;
  }
}

interface Harness {
  readonly adapter: VerifiableMindsAdapter;
  readonly audit: InMemoryMindsAuditSink;
  readonly control: MindsRuntimeControl;
}

const harness = (
  port: FakeMindsPort,
  options: {
    minimumCognitionBalance?: number;
    maxCallsPerWindow?: number;
    maxPromptUtf8Bytes?: number;
    admission?: ConstructorParameters<typeof VerifiableMindsAdapter>[0]['admission'];
    sleep?: (milliseconds: number) => Promise<void>;
  } = {},
): Harness => {
  const audit = new InMemoryMindsAuditSink();
  const control = new MindsRuntimeControl({
    maxCallsPerWindow: options.maxCallsPerWindow ?? 100,
    windowMs: 60_000,
  });
  let interaction = 0;
  const adapter = new VerifiableMindsAdapter({
    admission: options.admission ?? { assertCanInvoke: () => undefined },
    mindId: MIND_ID,
    client: port,
    audit,
    runtimeControl: control,
    minimumCognitionBalance: options.minimumCognitionBalance ?? 1,
    maxPromptUtf8Bytes: options.maxPromptUtf8Bytes ?? 250_000,
    timeoutMs: 5_000,
    now: () => new Date(T1),
    interactionIdFactory: () => prefixedId('min', 100 + ++interaction),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
  });
  return { adapter, audit, control };
};

const authorization = (
  task: MindsTask,
  privateInput: unknown,
  overrides: Partial<ReturnType<typeof createMindsEgressApproval>> = {},
) => ({
  egressApproval: {
    ...createMindsEgressApproval({
      workspaceId: WORKSPACE_ID,
      task,
      privateInput,
      approvedBy: USER_ID,
      approvedAt: T0,
      expiresAt: T2,
    }),
    ...overrides,
  },
});

const personalTrustLensContext = (): PersonalTrustLensContext =>
  PersonalTrustLensContextSchema.parse({
    protocol: 'continuum.personal-trust-lens-context.v1',
    requestId: prefixedId('req', 301),
    workspaceId: WORKSPACE_ID,
    question: 'Does this fit a read-mostly workflow?',
    reportSha256: digest('trust-report'),
    candidate: {
      kind: 'app',
      id: 'github',
      name: 'GitHub',
      provider: 'Minds',
      version: '1',
      observableSurfaceFingerprint: digest('trust-candidate'),
    },
    evidenceCompleteness: 'partial',
    assessment: {
      label: 'MATERIAL_OBSERVED_CAPABILITY_SURFACE',
      summary: 'Read and write tools are visible in the public catalog.',
    },
    capabilityExposure: [
      'read',
      'write',
      'delete',
      'communicate',
      'financial',
      'authority',
    ].map((dimension) => ({
      dimension,
      level: dimension === 'read' ? 'high' : 'unknown',
      basis: 'observed',
      summary: `${dimension} finding`,
      evidenceIds: ['ev.public.1'],
    })),
    blastRadius: [],
    signals: [],
    evidence: {
      observed: [
        {
          id: 'ev.public.1',
          kind: 'observed',
          statement: 'The catalog exposes repository listing.',
          sourceField: 'tools[0]',
          toolName: 'list_repositories',
        },
      ],
      inferred: [],
      unknown: [],
    },
    approvedContext: [
      {
        contextId: 'ctx.operator.001',
        sourceKind: 'operator_statement',
        sourceId: null,
        statement: 'I do not want automated publishing.',
        sourceDigest: null,
      },
    ],
    preparedAt: T0,
  });

const expectAdapterCode = async (
  promise: Promise<unknown>,
  code: MindsAdapterError['code'],
): Promise<void> => {
  try {
    await promise;
    throw new Error('expected adapter call to fail');
  } catch (error) {
    expect(error).toBeInstanceOf(MindsAdapterError);
    expect((error as MindsAdapterError).code).toBe(code);
  }
};

describe('Minds protocol foundations', () => {
  it('derives stable, purpose-separated, bounded aliases without exposing workspace IDs', () => {
    const capture = conversationAlias(WORKSPACE_ID, 'capture');
    expect(capture).toMatch(/^ctm-[0-9a-f]{20}-capture$/u);
    expect(capture).not.toContain(WORKSPACE_ID);
    expect(conversationAlias(WORKSPACE_ID, 'capture')).toBe(capture);
    expect(conversationAlias(WORKSPACE_ID, 'probe')).not.toBe(capture);
    expect(
      conversationAlias(prefixedId('wsp', 999), 'capture'),
    ).not.toBe(capture);
  });

  it('accepts exact JSON or one JSON fence and rejects prose, empty, and multiple values', () => {
    expect(parseSingleJsonReply('{"ok":true}')).toEqual({ ok: true });
    expect(parseSingleJsonReply('```json\n{"ok":true}\n```')).toEqual({
      ok: true,
    });
    expect(() => parseSingleJsonReply('Here: {"ok":true}')).toThrow(
      /exactly one JSON/u,
    );
    expect(() => parseSingleJsonReply('{"ok":true}\n{"ok":false}')).toThrow(
      /exactly one JSON/u,
    );
    expect(() => parseSingleJsonReply('  ')).toThrow(/empty/u);
  });

  it('refuses to construct the first-party client without a server key', () => {
    expect(() => createMindsClientFromEnvironment({})).toThrow(
      /MINDS_BUILDER_API_KEY is not configured/u,
    );
    expect(() =>
      createMindsClientFromEnvironment({ MINDS_BUILDER_API_KEY: '  \n' }),
    ).toThrow(/MINDS_BUILDER_API_KEY is not configured/u);
  });

  it('does not retain raw upstream causes or reflected auth material in adapter errors', async () => {
    const secretSentinel = 'test-only-secret-sentinel';
    const port = new FakeMindsPort();
    port.failure = new Error(`X-Api-Key: ${secretSentinel}`);
    const { adapter } = harness(port);
    let failure!: MindsAdapterError;
    try {
      await adapter.extractMemory(source, authorization('capture', source));
      throw new Error('expected adapter call to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(MindsAdapterError);
      failure = error as MindsAdapterError;
    }
    expect(failure.code).toBe('UPSTREAM');
    const inspectable = [
      failure.message,
      failure.stack ?? '',
      ...Object.getOwnPropertyNames(failure),
    ].join('\n');
    expect(inspectable).not.toContain(secretSentinel);
    expect(inspectable).not.toContain('X-Api-Key');
    expect('cause' in failure).toBe(false);

    const localSecretSentinel = 'test-only-local-secret-sentinel';
    const killed = harness(new FakeMindsPort());
    killed.control.disable(localSecretSentinel);
    let killedFailure!: MindsAdapterError;
    try {
      await killed.adapter.extractMemory(
        source,
        authorization('capture', source),
      );
      throw new Error('expected disabled adapter call to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(MindsAdapterError);
      killedFailure = error as MindsAdapterError;
    }
    expect(killedFailure.code).toBe('KILL_SWITCH');
    expect(killedFailure.message).not.toContain(localSecretSentinel);
    expect(killedFailure.stack ?? '').not.toContain(localSecretSentinel);
  });

  it('distinguishes a local Broker outage from an unspecified upstream failure', async () => {
    const port = new FakeMindsPort();
    port.failure = Object.assign(
      new Error('Minds Broker transport failed (broker_unavailable)'),
      { code: 'broker_unavailable', status: 0 },
    );
    const { adapter } = harness(port);
    await expect(
      adapter.extractMemory(source, authorization('capture', source)),
    ).rejects.toMatchObject({
      name: 'MindsAdapterError',
      code: 'BROKER_UNAVAILABLE',
      status: null,
      message: 'Minds Secret Broker is unavailable or not authorized',
    });
  });
});

describe('extractMemory delivery and fail-closed gates', () => {
  it('sends a complete structured contract and returns a receipt without auditing raw text', async () => {
    const port = new FakeMindsPort();
    const { adapter, audit } = harness(port);
    const result = await adapter.extractMemory(
      source,
      authorization('capture', source),
    );

    expect(result.value).toEqual(proposal());
    expect(result.receipt).toMatchObject({
      task: 'capture',
      deliveryPath: 'wait_for_reply',
      cognitionBalanceBefore: 100,
    });
    expect(port.calls).toEqual([
      'getMind',
      'getCognitionBalance',
      'ensureConversation',
      'getHistory',
      'sendMessage',
      'waitForReply',
    ]);
    expect(result.receipt.historyFingerprintBefore).toBe('fp-before');
    expect(port.invocationContexts).toHaveLength(1);
    expect(port.invocationContexts[0]).toMatchObject({
      interactionId: result.receipt.interactionId,
      workspaceId: WORKSPACE_ID,
      task: 'capture',
      requestSha256: result.receipt.requestSha256,
      egressApproval: authorization('capture', source).egressApproval,
    });
    const sent = JSON.parse(port.sentPrompt ?? '') as Record<string, unknown>;
    expect(sent).toMatchObject({
      protocol: 'continuum.minds-task.v1',
      task: 'capture',
      allowedMemoryIds: [],
      prohibitedMemoryIds: [],
      privateInput: source,
    });
    expect(sent['outputSchema']).toBeTypeOf('object');
    expect(sent['correctExample']).toBeTypeOf('object');
    expect(audit.records().map((record) => record.phase)).toEqual(['STARTED']);
    expect(result.completedAudit).toMatchObject({
      phase: 'COMPLETED',
      task: 'capture',
      interactionId: result.receipt.interactionId,
      replyFingerprint: result.receipt.replyFingerprint,
      replySha256: result.receipt.replySha256,
      deliveryPath: 'wait_for_reply',
    });
    expect(
      canonicalJson([...audit.records(), result.completedAudit]),
    ).not.toContain(source.rawText);
  });

  it('creates the Broker invocation scope only after durable admission succeeds', async () => {
    const port = new FakeMindsPort();
    let admitted = false;
    port.onForInvocation = () => {
      expect(admitted).toBe(true);
    };
    const { adapter, audit } = harness(port, {
      admission: {
        assertCanInvoke: () => {
          admitted = true;
        },
      },
    });

    await adapter.extractMemory(source, authorization('capture', source));
    expect(port.invocationContexts).toHaveLength(1);
    expect(audit.records()[0]?.phase).toBe('STARTED');
  });

  it('propagates the caller abort signal across conversation creation and the spending send', async () => {
    const port = new FakeMindsPort();
    const { adapter } = harness(port);
    const abort = new AbortController();
    await adapter.extractMemory(source, {
      ...authorization('capture', source),
      signal: abort.signal,
    });
    expect(port.ensureConversationSignal).toBe(abort.signal);
    expect(port.sendMessageSignal).toBe(abort.signal);
  });

  it('recovers a valid reply from history after wait timeout', async () => {
    const port = new FakeMindsPort();
    port.waitReply = null;
    port.history = [
      {
        fingerprint: 'fp-human',
        messageText: 'echo',
        senderType: 1,
      },
      {
        fingerprint: 'fp-history-mind',
        messageText: canonicalJson(proposal()),
        senderType: 0,
        senderId: MIND_ID,
      },
    ];
    const { adapter } = harness(port);
    const result = await adapter.extractMemory(
      source,
      authorization('capture', source),
    );
    expect(result.receipt.deliveryPath).toBe('history_recovery');
    expect(port.calls.at(-1)).toBe('getHistory');
  });

  it('rejects invalid JSON and a fabricated Source ID without producing completion', async () => {
    const invalidJsonPort = new FakeMindsPort();
    invalidJsonPort.waitReply = {
      fingerprint: 'fp-invalid-json',
      messageText: 'I extracted this: {"bad":true}',
      senderType: 0,
      senderId: MIND_ID,
    };
    const invalidJson = harness(invalidJsonPort);
    await expectAdapterCode(
      invalidJson.adapter.extractMemory(
        source,
        authorization('capture', source),
      ),
      'PROTOCOL_INVALID',
    );
    expect(invalidJson.audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'FAILED',
    ]);

    const fakeSourcePort = new FakeMindsPort();
    fakeSourcePort.waitReply = {
      fingerprint: 'fp-fake-source',
      messageText: canonicalJson(proposal(prefixedId('src', 999))),
      senderType: 0,
      senderId: MIND_ID,
    };
    const fakeSource = harness(fakeSourcePort);
    await expectAdapterCode(
      fakeSource.adapter.extractMemory(
        source,
        authorization('capture', source),
      ),
      'PROTOCOL_INVALID',
    );
  });

  it('rejects quote/offset drift and duplicate candidates before any completion exists', async () => {
    const badOffsetPort = new FakeMindsPort();
    const shifted = proposal();
    badOffsetPort.waitReply = {
      fingerprint: 'fp-bad-offset',
      messageText: canonicalJson({
        ...shifted,
        candidates: [
          {
            ...shifted.candidates[0]!,
            startOffset: shifted.candidates[0]!.startOffset + 1,
            endOffset: shifted.candidates[0]!.endOffset + 1,
          },
        ],
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    badOffsetPort.historyBefore = [];
    const badOffset = harness(badOffsetPort);
    await expectAdapterCode(
      badOffset.adapter.extractMemory(source, authorization('capture', source)),
      'PROTOCOL_INVALID',
    );
    expect(badOffset.audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'FAILED',
    ]);

    const duplicatePort = new FakeMindsPort();
    const base = proposal();
    duplicatePort.waitReply = {
      fingerprint: 'fp-duplicate-candidates',
      messageText: canonicalJson({
        ...base,
        candidates: [base.candidates[0]!, base.candidates[0]!],
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    const duplicate = harness(duplicatePort);
    await expectAdapterCode(
      duplicate.adapter.extractMemory(source, authorization('capture', source)),
      'PROTOCOL_INVALID',
    );
  });

  it('requires an exact, current, short-lived egress approval before any API call', async () => {
    const port = new FakeMindsPort();
    const { adapter, audit } = harness(port);
    await expectAdapterCode(
      adapter.extractMemory(
        source,
        authorization('capture', { ...source, rawText: 'different' }),
      ),
      'EGRESS_DENIED',
    );
    await expectAdapterCode(
      adapter.extractMemory(
        source,
        authorization('capture', source, { expiresAt: T1 }),
      ),
      'EGRESS_DENIED',
    );
    expect(port.calls).toEqual([]);
    expect(audit.records().map((record) => record.phase)).toEqual([
      'REJECTED',
      'REJECTED',
    ]);
  });

  it('records a local rejection and performs zero client work when admission refuses', async () => {
    const port = new FakeMindsPort();
    const rejected = harness(port, {
      admission: {
        assertCanInvoke: () => {
          throw new MindsAdapterError(
            'EGRESS_DENIED',
            'test admission refused before metered work',
          );
        },
      },
    });
    await expectAdapterCode(
      rejected.adapter.extractMemory(
        source,
        authorization('capture', source),
      ),
      'EGRESS_DENIED',
    );
    expect(port.calls).toEqual([]);
    expect(rejected.audit.records().map((record) => record.phase)).toEqual([
      'REJECTED',
    ]);
  });

  it('stops before the API when the local kill switch or prompt budget is active', async () => {
    const killedPort = new FakeMindsPort();
    const killed = harness(killedPort);
    killed.control.disable('owner activated emergency stop');
    await expectAdapterCode(
      killed.adapter.extractMemory(
        source,
        authorization('capture', source),
      ),
      'KILL_SWITCH',
    );
    expect(killedPort.calls).toEqual([]);

    const boundedPort = new FakeMindsPort();
    const bounded = harness(boundedPort, { maxPromptUtf8Bytes: 32 });
    await expectAdapterCode(
      bounded.adapter.extractMemory(
        source,
        authorization('capture', source),
      ),
      'COGNITION_BUDGET',
    );
    expect(boundedPort.calls).toEqual([]);
  });

  it('fails before sending when the remote Mind is disabled or Cognition is low', async () => {
    const disabledPort = new FakeMindsPort();
    disabledPort.enabled = false;
    const disabled = harness(disabledPort);
    await expectAdapterCode(
      disabled.adapter.extractMemory(
        source,
        authorization('capture', source),
      ),
      'MIND_DISABLED',
    );
    expect(disabledPort.calls).toEqual(['getMind']);

    const lowPort = new FakeMindsPort();
    lowPort.cognition = 0.5;
    const low = harness(lowPort, { minimumCognitionBalance: 1 });
    await expectAdapterCode(
      low.adapter.extractMemory(
        source,
        authorization('capture', source),
      ),
      'COGNITION_BUDGET',
    );
    expect(lowPort.calls).not.toContain('sendMessage');
  });

  it('maps 401 and 429 without leaking upstream details', async () => {
    for (const [status, code] of [
      [401, 'AUTHENTICATION'],
      [429, 'RATE_LIMITED'],
    ] as const) {
      const port = new FakeMindsPort();
      port.failure = Object.assign(new Error('sensitive upstream detail'), {
        status,
      });
      const { adapter } = harness(port);
      await expectAdapterCode(
        adapter.extractMemory(source, authorization('capture', source)),
        code,
      );
    }
  });

  it('hands off the completion audit for atomic commit instead of persisting it', async () => {
    const port = new FakeMindsPort();
    const { adapter, audit } = harness(port);
    const first = await adapter.extractMemory(
      source,
      authorization('capture', source),
    );
    const second = await adapter.extractMemory(
      source,
      authorization('capture', source),
    );
    expect(first.completedAudit.replyFingerprint).toBe(
      second.completedAudit.replyFingerprint,
    );
    expect(first.completedAudit.interactionId).not.toBe(
      second.completedAudit.interactionId,
    );
    expect(
      audit.records().filter((record) => record.phase === 'COMPLETED'),
    ).toHaveLength(0);
  });

  it('enforces the local call window independently of the upstream service', async () => {
    const port = new FakeMindsPort();
    const { adapter } = harness(port, { maxCallsPerWindow: 1 });
    await adapter.extractMemory(source, authorization('capture', source));
    await expectAdapterCode(
      adapter.extractMemory(source, authorization('capture', source)),
      'LOCAL_RATE_LIMIT',
    );
    expect(port.calls.filter((call) => call === 'sendMessage')).toHaveLength(1);
  });

  it('returns an explicit timeout when neither wait nor history yields a Mind reply', async () => {
    const port = new FakeMindsPort();
    port.waitReply = null;
    port.history = [];
    const { adapter, audit } = harness(port);
    await expectAdapterCode(
      adapter.extractMemory(source, authorization('capture', source)),
      'TIMEOUT',
    );
    expect(audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'COMPLETION_UNKNOWN',
    ]);
  });
});

describe('all approved Minds task contracts', () => {
  const active = memory(MEMORY_ID, 'active', 'human_approved', 4);
  const proposed = memory(MEMORY_ID_2, 'pending_review', 'observed', 3);
  const conflict: MemoryConflict = {
    protocol: 'continuum.memory-conflict.v1',
    conflictId: prefixedId('cfl', 6),
    workspaceId: WORKSPACE_ID,
    conflictKey: 'visual.primary_style',
    existingMemoryId: active.memoryId,
    proposedMemoryId: proposed.memoryId,
    status: 'unresolved',
    detectedAt: T1,
    resolution: null,
    resolvedAt: null,
    resolvedBy: null,
  };

  const CONTEXT_NONCE = 'a1b2c3d4e5f60718';

  it('validates Grounded Answer IDs, nonce echo, and honesty against the supplied context', async () => {
    const context: GroundedMemoryContext = {
      protocol: 'continuum.grounded-context.v1',
      workspaceId: WORKSPACE_ID,
      contextNonce: CONTEXT_NONCE,
      question: 'What is the current visual direction?',
      scopePath: '/projects/neon-garden',
      activeMemories: [
        {
          memoryId: active.memoryId,
          version: active.version,
          type: 'decision',
          canonicalClaim: active.canonicalClaim,
          scopePath: active.scopePath,
          memoryDigest: sha256CanonicalJson(active),
          sourceEventIds: [SOURCE_ID],
        },
      ],
      unresolvedConflicts: [],
      prohibitedMemoryIds: [MEMORY_ID_2],
    };
    const validAnswer = {
      protocol: 'continuum.grounded-answer.v1',
      contextNonce: CONTEXT_NONCE,
      answer: 'The project uses warm analogue film texture.',
      usedMemoryIds: [MEMORY_ID],
      uncertainty: 'none',
      unsupportedClaims: [],
    };
    const port = new FakeMindsPort();
    port.waitReply = {
      fingerprint: 'fp-grounded',
      messageText: canonicalJson(validAnswer),
      senderType: 0,
      senderId: MIND_ID,
    };
    const { adapter } = harness(port);
    const result = await adapter.answerWithGroundedMemory(
      context,
      authorization('conversation', context),
    );
    expect(result.value.usedMemoryIds).toEqual([MEMORY_ID]);
    expect(result.receipt.historyFingerprintBefore).toBe('fp-before');

    const invalidCases = [
      {
        fingerprint: 'fp-grounded-disallowed',
        reply: { ...validAnswer, usedMemoryIds: [MEMORY_ID_2] },
      },
      {
        fingerprint: 'fp-grounded-foreign-nonce',
        reply: { ...validAnswer, contextNonce: 'ffffffffffffffff' },
      },
      {
        fingerprint: 'fp-grounded-confident-empty',
        reply: { ...validAnswer, usedMemoryIds: [], uncertainty: 'partial' },
      },
      {
        fingerprint: 'fp-grounded-unsupported-none',
        reply: {
          ...validAnswer,
          unsupportedClaims: ['an unverifiable side claim'],
        },
      },
    ];
    for (const invalidCase of invalidCases) {
      const invalidPort = new FakeMindsPort();
      invalidPort.waitReply = {
        fingerprint: invalidCase.fingerprint,
        messageText: canonicalJson(invalidCase.reply),
        senderType: 0,
        senderId: MIND_ID,
      };
      const invalid = harness(invalidPort);
      await expectAdapterCode(
        invalid.adapter.answerWithGroundedMemory(
          context,
          authorization('conversation', context),
        ),
        'HONESTY_VIOLATION',
      );
      const failed = invalid.audit.records().at(-1);
      expect(failed).toMatchObject({
        phase: 'FAILED',
        errorCode: 'HONESTY_VIOLATION',
      });
      expect(failed?.replySha256).not.toBeNull();
    }

    const abstentionPort = new FakeMindsPort();
    abstentionPort.waitReply = {
      fingerprint: 'fp-grounded-abstention',
      messageText: canonicalJson({
        ...validAnswer,
        answer: 'I do not have verified memory for that.',
        usedMemoryIds: [],
        uncertainty: 'high',
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    const abstention = harness(abstentionPort);
    const abstained = await abstention.adapter.answerWithGroundedMemory(
      context,
      authorization('conversation', context),
    );
    expect(abstained.value.usedMemoryIds).toEqual([]);
    expect(abstained.value.uncertainty).toBe('high');
  });

  it('rejects replies that echo the embedded format example, wholly or per concept', async () => {
    // Live 2026-08-06: the real Mind returned correctExample verbatim for a
    // creation task and it sailed through schema + citation checks.
    const creative: CreativeContext = {
      workspaceId: WORKSPACE_ID,
      brief: 'Create three event-poster directions.',
      activeMemories: [active],
      rejectedMemories: [],
      unresolvedConflicts: [],
    };
    const exampleConcepts = [1, 2, 3].map((index) => ({
      protocol: 'continuum.simulation-proposal.v1',
      title: `Concept ${String(index)}`,
      description: 'A hypothetical direction that does not modify authority.',
      respectsMemoryIds: [MEMORY_ID],
      challengesMemoryIds: [],
      constraintWarnings: [],
      simulation: true,
    }));

    const wholeEchoPort = new FakeMindsPort();
    wholeEchoPort.waitReply = {
      fingerprint: 'fp-echo-whole',
      messageText: canonicalJson({
        protocol: 'continuum.simulation-list.v1',
        concepts: exampleConcepts,
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    const wholeEcho = harness(wholeEchoPort);
    await expectAdapterCode(
      wholeEcho.adapter.continueCreativeWork(
        creative,
        authorization('creation', creative),
      ),
      'PROTOCOL_INVALID',
    );
    expect(wholeEcho.audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'FAILED',
    ]);

    const partialEchoPort = new FakeMindsPort();
    partialEchoPort.waitReply = {
      fingerprint: 'fp-echo-partial',
      messageText: canonicalJson({
        protocol: 'continuum.simulation-list.v1',
        concepts: [
          exampleConcepts[0],
          {
            ...exampleConcepts[1],
            title: 'Real direction',
            description: 'Ship the demo storyboard tonight.',
          },
          {
            ...exampleConcepts[2],
            title: 'Another real direction',
            description: 'Cut the walkthrough to ninety seconds.',
          },
        ],
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    const partialEcho = harness(partialEchoPort);
    await expectAdapterCode(
      partialEcho.adapter.continueCreativeWork(
        creative,
        authorization('creation', creative),
      ),
      'PROTOCOL_INVALID',
    );
    expect(partialEcho.audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'FAILED',
    ]);

    // Title reuse alone stays legal: the guard demands title AND description
    // both match an example item before calling it an echo.
    const titleReusePort = new FakeMindsPort();
    titleReusePort.waitReply = {
      fingerprint: 'fp-title-reuse',
      messageText: canonicalJson({
        protocol: 'continuum.simulation-list.v1',
        concepts: [
          {
            ...exampleConcepts[0],
            description: 'Storyboard the demo around the verified-memory loop.',
          },
          {
            ...exampleConcepts[1],
            title: 'Variation',
            description: 'Reframe the pitch around receipts.',
          },
          {
            ...exampleConcepts[2],
            title: 'Smallest step',
            description: 'Record the sixty-second capture demo.',
          },
        ],
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    const titleReuse = harness(titleReusePort);
    const accepted = await titleReuse.adapter.continueCreativeWork(
      creative,
      authorization('creation', creative),
    );
    expect(accepted.value).toHaveLength(3);
    expect(accepted.completedAudit.phase).toBe('COMPLETED');
    expect(titleReuse.audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
    ]);
  });

  it('supports conflict explanation, exactly three simulations, follow-up, and isolated probe', async () => {
    const conflictInput = {
      workspaceId: WORKSPACE_ID,
      conflict,
      existingMemory: active,
      proposedMemory: proposed,
    };
    const conflictPort = new FakeMindsPort();
    conflictPort.waitReply = {
      fingerprint: 'fp-conflict',
      messageText: canonicalJson({
        protocol: 'continuum.conflict-explanation.v1',
        summary: 'This appears to be a local exception.',
        interpretation: 'LOCAL_EXCEPTION',
        usedMemoryIds: [MEMORY_ID, MEMORY_ID_2],
        uncertainty: 'partial',
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    const conflictHarness = harness(conflictPort);
    expect(
      (
        await conflictHarness.adapter.explainConflict(
          conflictInput,
          authorization('explanation', conflictInput),
        )
      ).value.interpretation,
    ).toBe('LOCAL_EXCEPTION');

    const creative: CreativeContext = {
      workspaceId: WORKSPACE_ID,
      brief: 'Create three event-poster directions.',
      activeMemories: [active],
      rejectedMemories: [],
      unresolvedConflicts: [conflict],
    };
    const creativePort = new FakeMindsPort();
    creativePort.waitReply = {
      fingerprint: 'fp-creative',
      messageText: canonicalJson({
        protocol: 'continuum.simulation-list.v1',
        concepts: [1, 2, 3].map((index) => ({
          protocol: 'continuum.simulation-proposal.v1',
          title: `Direction ${String(index)}`,
          description: 'A hypothetical poster direction.',
          respectsMemoryIds: [MEMORY_ID],
          challengesMemoryIds: [],
          constraintWarnings: [],
          simulation: true,
        })),
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    const creativeHarness = harness(creativePort);
    expect(
      (
        await creativeHarness.adapter.continueCreativeWork(
          creative,
          authorization('creation', creative),
        )
      ).value,
    ).toHaveLength(3);

    const followUp: FollowUpContext = {
      workspaceId: WORKSPACE_ID,
      now: T1,
      commitments: [
        {
          protocol: 'continuum.commitment.v1',
          memoryId: MEMORY_ID,
          dueAt: T1,
          completionStatus: 'open',
        },
      ],
      activeMemories: [active],
    };
    const followUpPort = new FakeMindsPort();
    followUpPort.waitReply = {
      fingerprint: 'fp-followup',
      messageText: canonicalJson({
        protocol: 'continuum.follow-up-draft.v1',
        text: 'You planned to complete the narrative before poster work.',
        basedOnMemoryIds: [MEMORY_ID],
        proposedAt: T1,
        rationale: 'The commitment is due.',
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    const followUpHarness = harness(followUpPort);
    expect(
      (
        await followUpHarness.adapter.draftFollowUp(
          followUp,
          authorization('followup', followUp),
        )
      ).value.basedOnMemoryIds,
    ).toEqual([MEMORY_ID]);

    const probe: NativeRecallProbe = {
      workspaceId: WORKSPACE_ID,
      question: 'What do you remember about the visual direction?',
      isolationMode: 'NO_VERIFIED_MEMORY_INJECTED',
    };
    const probePort = new FakeMindsPort();
    probePort.waitReply = {
      fingerprint: 'fp-probe',
      messageText: canonicalJson({
        protocol: 'continuum.native-recall-probe-result.v1',
        observedText: 'I do not know.',
        abstained: true,
      }),
      senderType: 0,
      senderId: MIND_ID,
    };
    const probeHarness = harness(probePort);
    expect(
      (
        await probeHarness.adapter.probeNativeRecall(
          probe,
          authorization('probe', probe),
        )
      ).value.abstained,
    ).toBe(true);
  });
});

describe('Personal Trust Lens explanation task', () => {
  const reply = (evidenceId: string) => ({
    protocol: 'continuum.personal-trust-lens-explanation.v1' as const,
    candidateId: 'github',
    candidateFingerprint: digest('trust-candidate'),
    summary: 'The observed read surface is useful, while write behavior needs conditions.',
    fit: 'conditional_fit' as const,
    recommendation: 'equip_only_with_conditions' as const,
    benefits: [
      {
        text: 'Repository inspection supports the read-mostly workflow.',
        evidenceIds: [evidenceId],
        contextIds: ['ctx.operator.001'],
      },
    ],
    concerns: [],
    conditions: [],
    unknowns: [],
    uncertainty: 'partial' as const,
    boundary: PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  });

  it('returns a structured explanation bound to approved evidence and context', async () => {
    const context = personalTrustLensContext();
    const port = new FakeMindsPort();
    port.waitReply = {
      fingerprint: 'fp-trust-valid',
      messageText: canonicalJson(reply('ev.public.1')),
      senderType: 0,
      senderId: MIND_ID,
    };
    const { adapter, audit } = harness(port);
    const result = await adapter.explainBazaarCandidate(
      context,
      authorization('explanation', context),
    );
    expect(result.value.fit).toBe('conditional_fit');
    expect(result.value.benefits[0]?.contextIds).toEqual(['ctx.operator.001']);
    expect(result.receipt.task).toBe('explanation');
    // The adapter persists STARTED immediately, then hands COMPLETED to the
    // controller so it can be committed atomically with the explanation.
    expect(audit.records().map((record) => record.phase)).toEqual(['STARTED']);
    expect(result.completedAudit.phase).toBe('COMPLETED');
  });

  it('rejects a well-shaped reply that cites evidence outside the approved payload', async () => {
    const context = personalTrustLensContext();
    const port = new FakeMindsPort();
    port.waitReply = {
      fingerprint: 'fp-trust-invalid',
      messageText: canonicalJson(reply('ev.invented')),
      senderType: 0,
      senderId: MIND_ID,
    };
    const { adapter, audit } = harness(port);
    await expectAdapterCode(
      adapter.explainBazaarCandidate(
        context,
        authorization('explanation', context),
      ),
      'PROTOCOL_INVALID',
    );
    expect(audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'FAILED',
    ]);
  });
});

describe('platform HTML transport framing (observed live 2026-08-06)', () => {
  const proposalJson =
    '{"protocol":"continuum.memory.v1","sourceEventId":"src_00000000-0000-4000-8000-000000000001","candidates":[]}';

  it('unwraps a single HTML-framed JSON object with entities and breaks', () => {
    const wrapped = `<p>${proposalJson
      .replaceAll('"', '&quot;')
      .replace(',', ',<br>')}</p>`;
    expect(parseSingleJsonReply(wrapped)).toEqual(JSON.parse(proposalJson));
    expect(
      parseSingleJsonReply(`<pre><code>${proposalJson}</code></pre>`),
    ).toEqual(JSON.parse(proposalJson));
  });

  it('still rejects prose around JSON, HTML or not', () => {
    expect(() =>
      parseSingleJsonReply(`<p>好的，给你：</p><p>${proposalJson}</p>`),
    ).toThrow(/exactly one JSON value/u);
    expect(() =>
      parseSingleJsonReply(`sure thing: ${proposalJson}`),
    ).toThrow(/exactly one JSON value/u);
    expect(() => parseSingleJsonReply('<p>先不动。</p>')).toThrow(
      /exactly one JSON value/u,
    );
  });

  it('keeps plain and fenced replies working unchanged', () => {
    expect(parseSingleJsonReply(proposalJson)).toEqual(
      JSON.parse(proposalJson),
    );
    expect(
      parseSingleJsonReply('```json\n' + proposalJson + '\n```'),
    ).toEqual(JSON.parse(proposalJson));
  });
});

describe('history recovery ordering (observed newest-first live 2026-08-06)', () => {
  const mindRow = (fingerprint: string, text: string): MindsMessage => ({
    fingerprint,
    messageText: text,
    senderType: 0,
    senderId: MIND_ID,
  });

  it('selects the newest matching reply by fingerprint regardless of row order', async () => {
    const newest = mindRow(
      '0001785995533018_new',
      canonicalJson(proposal()),
    );
    const older = mindRow('0001785995121338_old', '<p>先不动。</p>');
    for (const rows of [
      [newest, older],
      [older, newest],
    ]) {
      const port = new FakeMindsPort();
      port.historyBefore = [];
      port.waitReply = null;
      port.history = rows;
      const { adapter } = harness(port);
      const result = await adapter.extractMemory(
        source,
        authorization('capture', source),
      );
      expect(result.receipt.deliveryPath).toBe('history_recovery');
      expect(result.receipt.replySha256).toBe(
        digest(canonicalJson(proposal())),
      );
    }
  });
});

describe('reply freshness watermark (live silent-Mind misattribution, 2026-08-06)', () => {
  it('refuses before the paid send when non-empty history has no usable fingerprint', async () => {
    const stale: MindsMessage = {
      messageText: canonicalJson(proposal()),
      senderType: 0,
      senderId: MIND_ID,
    };
    const port = new FakeMindsPort();
    port.historyBefore = [stale];
    port.waitReply = stale;
    port.history = [stale];
    const { adapter, audit } = harness(port);
    await expectAdapterCode(
      adapter.extractMemory(source, authorization('capture', source)),
      'PROTOCOL_INVALID',
    );
    expect(port.calls).not.toContain('sendMessage');
    expect(audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'FAILED',
    ]);
  });

  it('does not accept a fingerprint-less SSE row after a real watermark', async () => {
    const port = new FakeMindsPort();
    port.historyBefore = [
      { fingerprint: 'fp-before', messageText: 'old turn', senderType: 1 },
    ];
    port.waitReply = {
      messageText: canonicalJson(proposal()),
      senderType: 0,
      senderId: MIND_ID,
    };
    port.history = [];
    const { adapter } = harness(port);
    await expectAdapterCode(
      adapter.extractMemory(source, authorization('capture', source)),
      'TIMEOUT',
    );
  });

  it('never attributes a pre-send reply to the new prompt and times out honestly', async () => {
    const stale: MindsMessage = {
      fingerprint: 'fp-before',
      messageText: '<p>收到。已记成 tenet。</p>',
      senderType: 0,
      senderId: MIND_ID,
    };
    const port = new FakeMindsPort();
    port.historyBefore = [stale];
    port.waitReply = null;
    port.history = [stale];
    const { adapter, audit } = harness(port);
    await expectAdapterCode(
      adapter.extractMemory(source, authorization('capture', source)),
      'TIMEOUT',
    );
    expect(audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'COMPLETION_UNKNOWN',
    ]);
  });

  it('rejects a stale SSE reply but accepts a genuinely newer one from recovery', async () => {
    const port = new FakeMindsPort();
    port.historyBefore = [
      { fingerprint: 'fp-m', messageText: 'old turn', senderType: 1 },
    ];
    port.waitReply = {
      fingerprint: 'fp-a-stale',
      messageText: canonicalJson(proposal()),
      senderType: 0,
      senderId: MIND_ID,
    };
    port.history = [
      {
        fingerprint: 'fp-z-newer',
        messageText: canonicalJson(proposal()),
        senderType: 0,
        senderId: MIND_ID,
      },
    ];
    const { adapter } = harness(port);
    const result = await adapter.extractMemory(
      source,
      authorization('capture', source),
    );
    expect(result.receipt.deliveryPath).toBe('history_recovery');
    expect(result.receipt.historyFingerprintBefore).toBe('fp-m');
  });
});

describe('history recovery poll resilience (live 2026-08-11 transport-failed poll)', () => {
  const transportFailure = () =>
    new MindsApiError({
      status: 0,
      code: 'broker_transport_failed',
      message: 'Minds Broker transport failed (broker_transport_failed)',
    });

  const lateReply = (): MindsMessage => ({
    fingerprint: 'fp-late',
    messageText: canonicalJson(proposal()),
    senderType: 0,
    senderId: MIND_ID,
  });

  it('retries a transient recovery poll and adopts the already-paid reply', async () => {
    const port = new FakeMindsPort();
    port.waitReply = null;
    port.history = [lateReply()];
    // Call 1 is the pre-send watermark; call 2 is the first recovery read.
    port.onGetHistory = (call) => {
      if (call === 2) throw transportFailure();
    };
    const sleeps: number[] = [];
    const { adapter, audit } = harness(port, {
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
      },
    });
    const result = await adapter.extractMemory(
      source,
      authorization('capture', source),
    );
    expect(result.receipt.deliveryPath).toBe('history_recovery');
    expect(result.receipt.replyFingerprint).toBeDefined();
    expect(sleeps).toEqual([2_000]);
    expect(port.calls.filter((call) => call === 'getHistory')).toHaveLength(3);
    // The failure never produced a terminal audit: the invocation completed.
    expect(
      audit.records().map((record) => record.phase),
    ).toEqual(['STARTED']);
  });

  it('surfaces COMPLETION_UNKNOWN honestly when every bounded recovery attempt fails', async () => {
    const port = new FakeMindsPort();
    port.waitReply = null;
    port.onGetHistory = (call) => {
      if (call >= 2) throw transportFailure();
    };
    const sleeps: number[] = [];
    const { adapter, audit } = harness(port, {
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
      },
    });
    await expectAdapterCode(
      adapter.extractMemory(source, authorization('capture', source)),
      'BROKER_UNAVAILABLE',
    );
    expect(audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'COMPLETION_UNKNOWN',
    ]);
    // Watermark read + exactly HISTORY_RECOVERY_ATTEMPTS bounded attempts.
    expect(port.calls.filter((call) => call === 'getHistory')).toHaveLength(4);
    expect(sleeps).toEqual([2_000, 2_000]);
  });

  it('never retries an untyped recovery error', async () => {
    const port = new FakeMindsPort();
    port.waitReply = null;
    port.onGetHistory = (call) => {
      if (call >= 2) throw new Error('local bug, not a transport condition');
    };
    const sleeps: number[] = [];
    const { adapter, audit } = harness(port, {
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
      },
    });
    await expectAdapterCode(
      adapter.extractMemory(source, authorization('capture', source)),
      'UPSTREAM',
    );
    expect(audit.records().map((record) => record.phase)).toEqual([
      'STARTED',
      'COMPLETION_UNKNOWN',
    ]);
    expect(port.calls.filter((call) => call === 'getHistory')).toHaveLength(2);
    expect(sleeps).toEqual([]);
  });
});
