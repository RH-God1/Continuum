/**
 * Closure proofs for the legacy synchronous paid Minds execution surface.
 *
 * `VerifiableMindsAdapter` is a permanent fail-closed shim: every task method
 * rejects with `LEGACY_SYNC_EXECUTION_DISABLED` before any transport call,
 * audit append, admission consultation, or rate-limit consumption. The
 * sync-engine behavior suites that used to live here ('extractMemory delivery
 * and fail-closed gates', 'all approved Minds task contracts', 'Personal
 * Trust Lens explanation task', 'history recovery ordering', 'reply freshness
 * watermark', 'history recovery poll resilience') were converted into the
 * closure describe below; their delivery/validation subjects now belong to
 * the durable Minds task pipeline (preparation, API-owned Runner, recovery)
 * and are covered by recovery.test.ts, the controller suites, and the API
 * suites. Pure protocol helpers that survive the closure keep direct tests.
 */
import { describe, expect, it } from 'vitest';

import {
  MindsTaskVariantSchema,
  PersonalTrustLensContextSchema,
  type GroundedMemoryContext,
  type MemoryConflict,
  type MemoryProposal,
  type MemoryRecord,
  type MindsTaskVariant,
  type PersonalTrustLensContext,
  type SourceEvent,
} from '@continuum/contracts';
import { sha256CanonicalJson, sha256Utf8 } from '@continuum/memory-kernel';

import {
  MindsAdapterError,
  MindsRuntimeControl,
  VerifiableMindsAdapter,
  conversationAlias,
  createMindsClientFromEnvironment,
  createMindsEgressApproval,
  isMindReply,
  mindsReplyFingerprint,
  parseSingleJsonReply,
  proposalValue,
  replyText,
  type CreativeContext,
  type FollowUpContext,
  type MindsAuditSink,
  type MindsClientPort,
  type MindsInvocationAdmission,
  type MindsInvocationResult,
  type MindsInvocationScopedClientPort,
  type MindsInvocationTransportContext,
  type MindsMessage,
  type MindsTask,
  type NativeRecallProbe,
  type VerifiableMindsAdapterOptions,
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

const proposal = (sourceEventId = SOURCE_ID): MemoryProposal => ({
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
});

/**
 * Fully instrumented transport double. Every MindsClientPort method and the
 * Broker invocation-scope factory records itself; the closed adapter must
 * leave all of them untouched.
 */
class InstrumentedMindsPort implements MindsInvocationScopedClientPort {
  readonly calls: string[] = [];
  readonly invocationContexts: MindsInvocationTransportContext[] = [];

  forInvocation(context: MindsInvocationTransportContext): MindsClientPort {
    this.calls.push('forInvocation');
    this.invocationContexts.push(context);
    return this;
  }

  async getMind(mindId: string) {
    this.calls.push('getMind');
    return { mindId, isEnabled: true };
  }

  async getCognitionBalance(mindId: string) {
    this.calls.push('getCognitionBalance');
    return { mindId, cognition: 100 };
  }

  async ensureConversation(alias: string, mindId: string) {
    this.calls.push('ensureConversation');
    return { conversationId: 'conversation-1', alias, mindId };
  }

  async getLatestHistoryFingerprint() {
    this.calls.push('getLatestHistoryFingerprint');
    return 'fp-before';
  }

  async sendMessage() {
    this.calls.push('sendMessage');
    return { accepted: true };
  }

  async waitForReply() {
    this.calls.push('waitForReply');
    return { timedOut: true } as const;
  }

  async getHistory(): Promise<readonly MindsMessage[]> {
    this.calls.push('getHistory');
    return [];
  }
}

class CountingAuditSink implements MindsAuditSink {
  appends = 0;

  async append(): Promise<void> {
    this.appends += 1;
  }
}

class CountingAdmission implements MindsInvocationAdmission {
  calls = 0;

  assertCanInvoke(): void {
    this.calls += 1;
  }
}

const closedHarness = () => {
  const port = new InstrumentedMindsPort();
  const audit = new CountingAuditSink();
  const admission = new CountingAdmission();
  const control = new MindsRuntimeControl({
    maxCallsPerWindow: 100,
    windowMs: 60_000,
  });
  const adapter = new VerifiableMindsAdapter({
    admission,
    mindId: MIND_ID,
    client: port,
    audit,
    runtimeControl: control,
    minimumCognitionBalance: 1,
    maxPromptUtf8Bytes: 250_000,
    timeoutMs: 5_000,
    now: () => new Date(T1),
    interactionIdFactory: () => prefixedId('min', 101),
  });
  return { adapter, port, audit, admission, control };
};

const authorization = (task: MindsTask, privateInput: unknown) => ({
  egressApproval: createMindsEgressApproval({
    workspaceId: WORKSPACE_ID,
    task,
    privateInput,
    approvedBy: USER_ID,
    approvedAt: T0,
    expiresAt: T2,
  }),
});

const activeMemory = memory(MEMORY_ID, 'active', 'human_approved', 4);
const proposedMemory = memory(MEMORY_ID_2, 'pending_review', 'observed', 3);

const conflict: MemoryConflict = {
  protocol: 'continuum.memory-conflict.v1',
  conflictId: prefixedId('cfl', 6),
  workspaceId: WORKSPACE_ID,
  conflictKey: 'visual.primary_style',
  existingMemoryId: activeMemory.memoryId,
  proposedMemoryId: proposedMemory.memoryId,
  status: 'unresolved',
  detectedAt: T1,
  resolution: null,
  resolvedAt: null,
  resolvedBy: null,
};

const conflictInput = {
  workspaceId: WORKSPACE_ID,
  conflict,
  existingMemory: activeMemory,
  proposedMemory: proposedMemory,
};

const groundedContext: GroundedMemoryContext = {
  protocol: 'continuum.grounded-context.v1',
  workspaceId: WORKSPACE_ID,
  contextNonce: 'a1b2c3d4e5f60718',
  question: 'What is the current visual direction?',
  scopePath: '/projects/neon-garden',
  activeMemories: [
    {
      memoryId: activeMemory.memoryId,
      version: activeMemory.version,
      type: 'decision',
      canonicalClaim: activeMemory.canonicalClaim,
      scopePath: activeMemory.scopePath,
      memoryDigest: sha256CanonicalJson(activeMemory),
      sourceEventIds: [SOURCE_ID],
    },
  ],
  unresolvedConflicts: [],
  prohibitedMemoryIds: [MEMORY_ID_2],
};

const creative: CreativeContext = {
  workspaceId: WORKSPACE_ID,
  brief: 'Create three event-poster directions.',
  activeMemories: [activeMemory],
  rejectedMemories: [],
  unresolvedConflicts: [conflict],
};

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
  activeMemories: [activeMemory],
};

const probe: NativeRecallProbe = {
  workspaceId: WORKSPACE_ID,
  question: 'What do you remember about the visual direction?',
  isolationMode: 'NO_VERIFIED_MEMORY_INJECTED',
};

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

const trustLensContext = personalTrustLensContext();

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
});

describe('closed legacy synchronous execution surface', () => {
  const closedSurfaceCases: ReadonlyArray<{
    readonly variant: MindsTaskVariant;
    readonly method: string;
    readonly invoke: (adapter: VerifiableMindsAdapter) => Promise<unknown>;
  }> = [
    {
      variant: 'capture.memory_extraction',
      method: 'extractMemory',
      invoke: (adapter) =>
        adapter.extractMemory(source, authorization('capture', source)),
    },
    {
      variant: 'conversation.grounded_recall',
      method: 'answerWithGroundedMemory',
      invoke: (adapter) =>
        adapter.answerWithGroundedMemory(
          groundedContext,
          authorization('conversation', groundedContext),
        ),
    },
    {
      variant: 'creation.continue_work',
      method: 'continueCreativeWork',
      invoke: (adapter) =>
        adapter.continueCreativeWork(
          creative,
          authorization('creation', creative),
        ),
    },
    {
      variant: 'explanation.personal_trust_lens',
      method: 'explainBazaarCandidate',
      invoke: (adapter) =>
        adapter.explainBazaarCandidate(
          trustLensContext,
          authorization('explanation', trustLensContext),
        ),
    },
    {
      variant: 'explanation.memory_conflict',
      method: 'explainConflict',
      invoke: (adapter) =>
        adapter.explainConflict(
          conflictInput,
          authorization('explanation', conflictInput),
        ),
    },
    {
      variant: 'followup.commitment_draft',
      method: 'draftFollowUp',
      invoke: (adapter) =>
        adapter.draftFollowUp(followUp, authorization('followup', followUp)),
    },
    {
      variant: 'probe.native_recall',
      method: 'probeNativeRecall',
      invoke: (adapter) =>
        adapter.probeNativeRecall(probe, authorization('probe', probe)),
    },
  ];

  for (const { variant, method, invoke } of closedSurfaceCases) {
    it(`${variant}: ${method} rejects with zero client, audit, admission, and rate-limit effects`, async () => {
      const { adapter, port, audit, admission, control } = closedHarness();

      const rejection = await invoke(adapter).then(
        () => {
          throw new Error('expected the closed adapter to reject');
        },
        (error: unknown) => error,
      );

      expect(rejection).toBeInstanceOf(MindsAdapterError);
      const failure = rejection as MindsAdapterError;
      expect(failure.code).toBe('LEGACY_SYNC_EXECUTION_DISABLED');
      // The message routes the caller to the only live paid path.
      expect(failure.message).toContain('minds-tasks/prepare');
      expect(failure.message).toContain('minds-tasks/confirm');
      // Error hygiene carried over from the old engine tests: the closed
      // error is a fixed local taxonomy object with no retained cause and
      // no fabricated upstream status.
      expect('cause' in failure).toBe(false);
      expect(failure.status).toBeNull();
      // The rejection precedes every side-effect boundary.
      expect(port.calls).toEqual([]);
      expect(port.invocationContexts).toEqual([]);
      expect(audit.appends).toBe(0);
      expect(admission.calls).toBe(0);
      expect(control.status(Date.parse(T1)).callsInWindow).toBe(0);
    });
  }

  it('followup.operator_message: the eighth task variant has no adapter method; its only synchronous sender fails closed in @continuum/controller', () => {
    // Keep the full eight-variant enumeration visible: seven variants
    // execute through the adapter methods proven closed above, and
    // followup.operator_message — whose sole synchronous executor was
    // sendAuditedOperatorMessage — is proven closed (PAID_PATH_MOVED) by
    // packages/controller/test/audited-operator-message.test.ts.
    expect(MindsTaskVariantSchema.options).toEqual([
      'capture.memory_extraction',
      'conversation.grounded_recall',
      'creation.continue_work',
      'explanation.personal_trust_lens',
      'explanation.memory_conflict',
      'followup.operator_message',
      'followup.commitment_draft',
      'probe.native_recall',
    ]);
  });

  it('a well-formed deprecated egress approval no longer licenses any execution', async () => {
    // createMindsEgressApproval survives (deprecated) so historical callers
    // compile; the approval it mints is still schema-valid but the closed
    // adapter rejects regardless of approval freshness or payload binding.
    const approval = createMindsEgressApproval({
      workspaceId: WORKSPACE_ID,
      task: 'capture',
      privateInput: source,
      approvedBy: USER_ID,
      approvedAt: T0,
      expiresAt: T2,
    });
    expect(approval).toMatchObject({
      protocol: 'continuum.minds-egress-approval.v1',
      workspaceId: WORKSPACE_ID,
      task: 'capture',
      approvedBy: USER_ID,
    });
    expect(approval.payloadSha256).toMatch(/^sha256:[0-9a-f]{64}$/u);

    const { adapter, port, audit } = closedHarness();
    await expect(
      adapter.extractMemory(source, { egressApproval: approval }),
    ).rejects.toMatchObject({
      name: 'MindsAdapterError',
      code: 'LEGACY_SYNC_EXECUTION_DISABLED',
    });
    expect(port.calls).toEqual([]);
    expect(audit.appends).toBe(0);
  });
});

describe('constructor validation still fails loudly at startup', () => {
  const validOptions = (): VerifiableMindsAdapterOptions => ({
    admission: new CountingAdmission(),
    mindId: MIND_ID,
    client: new InstrumentedMindsPort(),
    audit: new CountingAuditSink(),
    runtimeControl: new MindsRuntimeControl({
      maxCallsPerWindow: 100,
      windowMs: 60_000,
    }),
    minimumCognitionBalance: 1,
    maxPromptUtf8Bytes: 250_000,
    timeoutMs: 5_000,
  });

  it('rejects a non-UUID mindId', () => {
    expect(
      () => new VerifiableMindsAdapter({ ...validOptions(), mindId: 'not-a-uuid' }),
    ).toThrow();
  });

  it('rejects a negative or non-finite minimum Cognition balance', () => {
    for (const minimumCognitionBalance of [
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(
        () =>
          new VerifiableMindsAdapter({
            ...validOptions(),
            minimumCognitionBalance,
          }),
      ).toThrow(/non-negative/u);
    }
  });

  it('rejects an out-of-range prompt byte budget', () => {
    for (const maxPromptUtf8Bytes of [0, 1_048_577, 0.5]) {
      expect(
        () =>
          new VerifiableMindsAdapter({ ...validOptions(), maxPromptUtf8Bytes }),
      ).toThrow(/1 and 1048576/u);
    }
  });

  it('rejects an out-of-range timeout', () => {
    for (const timeoutMs of [999, 300_001, 1.5]) {
      expect(
        () => new VerifiableMindsAdapter({ ...validOptions(), timeoutMs }),
      ).toThrow(/1000 and 300000/u);
    }
  });

  it('constructs from valid options without touching client, audit, or admission', () => {
    const port = new InstrumentedMindsPort();
    const audit = new CountingAuditSink();
    const admission = new CountingAdmission();
    void new VerifiableMindsAdapter({
      ...validOptions(),
      client: port,
      audit,
      admission,
    });
    expect(port.calls).toEqual([]);
    expect(audit.appends).toBe(0);
    expect(admission.calls).toBe(0);
  });
});

describe('surviving pure reply helpers', () => {
  // These exports outlive the closed engine (settlement and recovery
  // tooling reuse them); the old engine suites exercised them only
  // indirectly, so the direct contracts are pinned here.
  it('replyText trims message text and rejects empty replies as PROTOCOL_INVALID', () => {
    expect(replyText({ messageText: '  answer  ' })).toBe('answer');
    const emptyReplies: readonly MindsMessage[] = [
      {},
      { messageText: null },
      { messageText: '' },
      { messageText: '   ' },
    ];
    for (const reply of emptyReplies) {
      let failure: unknown = null;
      try {
        replyText(reply);
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(MindsAdapterError);
      expect((failure as MindsAdapterError).code).toBe('PROTOCOL_INVALID');
    }
  });

  it('isMindReply filters prompt echoes, foreign aliases, and human senders', () => {
    const mindReply: MindsMessage = {
      messageText: 'answer',
      senderType: 0,
      senderId: MIND_ID,
    };
    expect(isMindReply(mindReply, MIND_ID, 'alias-a', 'prompt')).toBe(true);
    expect(
      isMindReply(
        { ...mindReply, messageText: ' prompt ' },
        MIND_ID,
        'alias-a',
        'prompt',
      ),
    ).toBe(false);
    expect(
      isMindReply({ ...mindReply, messageText: '  ' }, MIND_ID, 'alias-a', 'prompt'),
    ).toBe(false);
    expect(
      isMindReply({ ...mindReply, senderType: 1 }, MIND_ID, 'alias-a', 'prompt'),
    ).toBe(false);
    expect(
      isMindReply({ ...mindReply, alias: 'alias-b' }, MIND_ID, 'alias-a', 'prompt'),
    ).toBe(false);
    // senderType-less rows still attribute through the Mind identity.
    expect(
      isMindReply(
        { messageText: 'answer', senderType: null, mindId: MIND_ID },
        MIND_ID,
        'alias-a',
        'prompt',
      ),
    ).toBe(true);
  });

  it('mindsReplyFingerprint is deterministic and sensitive to alias, sender, and digest', () => {
    const reply: MindsMessage = { fingerprint: 'fp-1', senderId: MIND_ID };
    const base = mindsReplyFingerprint('alias-a', reply, digest('reply'));
    expect(base).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(mindsReplyFingerprint('alias-a', { ...reply }, digest('reply'))).toBe(
      base,
    );
    expect(
      mindsReplyFingerprint('alias-b', reply, digest('reply')),
    ).not.toBe(base);
    expect(
      mindsReplyFingerprint('alias-a', reply, digest('other')),
    ).not.toBe(base);
    expect(
      mindsReplyFingerprint(
        'alias-a',
        { ...reply, senderId: prefixedId('usr', 9) },
        digest('reply'),
      ),
    ).not.toBe(base);
  });

  it('proposalValue re-parses the proposal and rejects malformed values', () => {
    const invocation = {
      value: proposal(),
    } as MindsInvocationResult<MemoryProposal>;
    expect(proposalValue(invocation)).toEqual(proposal());
    expect(() =>
      proposalValue({
        value: { bad: true },
      } as unknown as MindsInvocationResult<MemoryProposal>),
    ).toThrow();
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
