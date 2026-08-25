import {
  ConfirmedMindsTaskPreparationSchema,
  type ConfirmedMindsTaskPreparation,
  type MindsPrincipalBinding,
} from '@continuum/contracts';
import {
  MindsAuditRecordV2Schema,
  MindsApiError,
  type MindsClientPort,
  type MindsInvocationScopedClientPort,
  type MindsInvocationTransportContext,
  type MindsMessage,
  type MindsRecoveryPort,
} from '@continuum/minds-adapter';
import {
  canonicalJson,
  sha256CanonicalJson,
  sha256Utf8,
} from '@continuum/memory-kernel';
import type {
  BeginConfirmedMindsTaskAttemptInput,
  MindsTaskProjection,
} from '@continuum/storage-sqlite';
import { describe, expect, it, vi } from 'vitest';

import {
  MindsTaskRecovery,
  MindsTaskRunner,
  mindsTaskPreflightRetryDelayMs,
  mindsTaskRecoveryDelayMs,
  type MindsTaskClaim,
  type MindsTaskRecoveryAuthority,
  type MindsTaskRunnerAuthority,
  type RecoverableMindsTask,
} from '../src/index.js';

const WORKSPACE_ID = 'wsp_11111111-1111-4111-8111-111111111111';
const ACTION_ID = 'acn_22222222-2222-4222-8222-222222222222';
const PREPARATION_ID = 'mtp_33333333-3333-4333-8333-333333333333';
const REQUEST_ID = 'req_44444444-4444-4444-8444-444444444444';
const USER_ID = 'usr_55555555-5555-4555-8555-555555555555';
const MIND_ID = '66666666-6666-4666-8666-666666666666';
const PROPOSAL_ID = 'prp_77777777-7777-4777-8777-777777777777';
const ALIAS = 'ctm-0123456789abcdefabcd-conversation';
const NONCE = 'nonce_0123456789abcdefghijklmnop';
const CONFIRMED_AT = '2026-08-12T12:00:00.000Z';
const SEND_BY = '2026-08-12T12:10:00.000Z';
const RUN_AT = '2026-08-12T12:00:01.000Z';
const DIGEST_A = `sha256:${'a'.repeat(64)}`;

/** Exact preparation-side derivation; a made-up nonce would be corrupt. */
const CONTEXT_NONCE = sha256Utf8(
  `continuum.minds-grounded-context.v1\u0000${NONCE}`,
).slice(0, 16);

const preparationFixture = (): ConfirmedMindsTaskPreparation => {
  const canonicalProviderRequest = {
    protocol: 'continuum.minds-task.v2' as const,
    task: 'conversation' as const,
    taskVariant: 'conversation.grounded_recall' as const,
    responseNonce: NONCE,
    instruction: 'Return exactly one JSON object.',
    allowedMemoryIds: [],
    privateInput: {
      protocol: 'continuum.grounded-context.v1' as const,
      workspaceId: WORKSPACE_ID,
      contextNonce: CONTEXT_NONCE,
      question: 'What did we decide?',
      scopePath: '/',
      activeMemories: [],
      unresolvedConflicts: [],
      prohibitedMemoryIds: [],
    },
    outputSchema: { type: 'object' },
    responseFormatExample: { result: { answer: 'example' } },
  };
  const requestSha256 = sha256CanonicalJson(canonicalProviderRequest);
  const payloadSha256 = sha256CanonicalJson(
    canonicalProviderRequest.privateInput,
  );
  return ConfirmedMindsTaskPreparationSchema.parse({
    protocol: 'continuum.confirmed-minds-task-preparation.v1',
    preparationId: PREPARATION_ID,
    actionId: ACTION_ID,
    taskId: ACTION_ID,
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID,
    mindId: MIND_ID,
    transportTask: 'conversation',
    taskVariant: 'conversation.grounded_recall',
    executionMode: 'minds_paid',
    alias: ALIAS,
    selectedMemoryBindings: [],
    canonicalProviderRequest,
    payloadSha256,
    prepareRequestSha256: DIGEST_A,
    requestSha256,
    renderedManifestSha256: DIGEST_A,
    confirmationTokenSha256: DIGEST_A,
    authorityHead: { sequence: 1, digest: DIGEST_A },
    responseNonceSha256: `sha256:${sha256Utf8(NONCE)}`,
    confirmedBy: USER_ID,
    confirmedAt: CONFIRMED_AT,
    sendBy: SEND_BY,
    safetyPolicy: {
      protocol: 'continuum.minds-task-safety-policy.v1',
      baseUnresolvedPerMind: 1,
      maxDifferentAliasOverrides: 1,
      attentionAfterMs: 300_000,
      circuitOpenAfterMs: 900_000,
      attemptWindowMs: 86_400_000,
      automaticRecoveryHorizonMs: 86_400_000,
      attemptBudgetScope: 'continuum_instance_minds_credential',
      preflightRetryMs: 30_000,
      minimumCognitionBalance: 1,
      maxAttemptedSendsPerWindow: 8,
      maxSendDelayMs: 600_000,
      allowOneDifferentAliasOverride: true,
    },
    runtimeAuthorization: {
      protocol: 'continuum.minds-task-runtime-authorization.v1',
      preparationId: PREPARATION_ID,
      actionId: ACTION_ID,
      requestSha256,
      servicePrincipalId: 'svc_00000000-0000-4000-8000-000000000101',
      mode: 'single_post_then_get_only',
      allowedPreStartOperations: [
        'mind.get',
        'balance.get',
        'conversation.get',
        'conversation.ensure_idempotent',
        'conversation.history.get',
      ],
      allowedSendOperation: 'message.send_once_after_started',
      allowedPostStartProviderReads: [
        'mind.get',
        'balance.get',
        'conversation.get',
        'conversation.history.get',
        'usage.get_optional',
      ],
      allowedLocalTransitions: [
        'completion_unknown',
        'reconciling',
        'settled_succeeded',
        'settled_failed',
      ],
    },
  });
};

const projectionFixture = (
  actionState: MindsTaskProjection['actionState'] = 'authorized',
): MindsTaskProjection => ({
  preparation: preparationFixture(),
  actionState,
  latestAudit: null,
  latestControlKind: null,
  paused: false,
  dispatchEligibility: actionState === 'authorized' ? 'eligible' : 'not_applicable',
  recoveryAutomation:
    actionState === 'authorized' ? 'not_started' : 'running',
  resultRef: null,
  unread: false,
  revisionVector: [],
});

class FakeAuthority
  implements MindsTaskRunnerAuthority, MindsTaskRecoveryAuthority
{
  projection = projectionFixture();
  beginDisposition: 'committed' | 'already_committed' = 'committed';
  beginInputs: BeginConfirmedMindsTaskAttemptInput[] = [];
  waitingReasons: string[] = [];
  refusePreflightWaiting = false;
  attentionCommits: {
    readonly kind: string;
    readonly occurredAt: string;
    readonly startedEventId: string;
  }[] = [];
  blockedReasons: string[] = [];
  expiredCount = 0;
  initialUnknownCount = 0;
  reconciliationBeginCount = 0;
  reconciliationUnknownCount = 0;
  exhaustedCount = 0;
  finalizedCandidates: unknown[] = [];
  finalizedInvalid: unknown[] = [];
  started: RecoverableMindsTask | null = null;
  throwAfterCommittedBegin = false;
  seat: MindsPrincipalBinding | null = {
    protocol: 'continuum.minds-principal-binding.v1',
    bindingId: 'mpb_88888888-8888-4888-8888-888888888888',
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    mindId: MIND_ID,
    operatorUserId: USER_ID,
    taskAliases: {
      capture: 'ctm-0123456789abcdefabcd-capture',
      conversation: ALIAS,
      creation: 'ctm-0123456789abcdefabcd-creation',
      explanation: 'ctm-0123456789abcdefabcd-explanation',
      followup: 'ctm-0123456789abcdefabcd-followup',
      probe: 'ctm-0123456789abcdefabcd-probe',
    },
    permittedOutboundTasks: ['conversation'],
    introduceAuthorization: {
      evidenceClass: 'operator_attested',
      interactionId: null,
      acknowledgedAt: CONFIRMED_AT,
      tenetSha256: DIGEST_A,
      tenetSummary: 'test-only standing instruction',
    },
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    capabilityManifestVersion: 'continuum.capabilities.v1',
    supersedesBindingId: null,
    boundAt: CONFIRMED_AT,
  };

  claimNextMindsTask(): MindsTaskClaim {
    if (this.projection.actionState === 'authorized') {
      return {
        disposition: 'dispatch_allowed',
        task: {
          projection: this.projection,
          authorizationProposalId: PROPOSAL_ID,
        },
      };
    }
    if (
      this.started !== null &&
      ['started', 'completion_unknown', 'reconciling'].includes(
        this.projection.actionState,
      )
    ) {
      return {
        disposition: 'recover_only',
        task: { ...this.started, projection: this.projection },
      };
    }
    return { disposition: 'none' };
  }

  getMindsTaskProjection(): MindsTaskProjection | null {
    return this.projection;
  }

  getActiveMindsPrincipalBinding(): MindsPrincipalBinding | null {
    return this.seat;
  }

  beginConfirmedMindsTaskAttempt(
    input: BeginConfirmedMindsTaskAttemptInput,
  ): { readonly disposition: 'committed' | 'already_committed' } {
    this.beginInputs.push(input);
    const startedAudit = MindsAuditRecordV2Schema.parse(input.startedAudit.record);
    this.projection = {
      ...this.projection,
      actionState: 'started',
      dispatchEligibility: 'not_applicable',
      recoveryAutomation: 'running',
      latestAudit: startedAudit,
    };
    this.started = {
      projection: this.projection,
      authorizationProposalId: PROPOSAL_ID,
      startedEventId: input.event.actionEventId,
      startedAt: input.event.occurredAt,
      interactionId: input.startedAudit.interactionId,
      startedAudit,
      recoveryCycleOrdinal: 0,
    };
    if (this.throwAfterCommittedBegin) {
      throw new Error('lost begin response after durable commit');
    }
    return { disposition: this.beginDisposition };
  }

  commitMindsTaskDispatchExpired(): { readonly disposition: 'committed' } {
    this.expiredCount += 1;
    this.projection = {
      ...this.projection,
      dispatchEligibility: 'expired',
    };
    return { disposition: 'committed' };
  }

  commitMindsTaskDispatchBlocked(input: {
    readonly reasonCode: 'MIND_BINDING_MISMATCH' | 'NONCE_PREEXISTED';
  }): { readonly disposition: 'committed' } {
    this.blockedReasons.push(input.reasonCode);
    this.projection = {
      ...this.projection,
      dispatchEligibility: 'blocked',
    };
    return { disposition: 'committed' };
  }

  commitMindsTaskPreflightWaiting(input: {
    readonly reasonCode: string;
  }): { readonly disposition: 'committed' } {
    if (this.refusePreflightWaiting) {
      throw new Error('Minds task preflight_waiting identity drift');
    }
    this.waitingReasons.push(input.reasonCode);
    this.projection = { ...this.projection, dispatchEligibility: 'waiting' };
    return { disposition: 'committed' };
  }

  commitMindsTaskAttention(input: {
    readonly kind: 'attention_due' | 'circuit_opened';
    readonly occurredAt: string;
    readonly startedEventId: string;
  }): { readonly disposition: 'committed' } {
    this.attentionCommits.push({
      kind: input.kind,
      occurredAt: input.occurredAt,
      startedEventId: input.startedEventId,
    });
    return { disposition: 'committed' };
  }

  commitInitialMindsTaskUnknown(): { readonly disposition: 'committed' } {
    this.initialUnknownCount += 1;
    this.projection = {
      ...this.projection,
      actionState: 'completion_unknown',
    };
    return { disposition: 'committed' };
  }

  beginMindsTaskReconciliation(): { readonly disposition: 'committed' } {
    this.reconciliationBeginCount += 1;
    this.projection = { ...this.projection, actionState: 'reconciling' };
    return { disposition: 'committed' };
  }

  finishMindsTaskReconciliationUnknown(): {
    readonly disposition: 'committed';
  } {
    this.reconciliationUnknownCount += 1;
    this.projection = {
      ...this.projection,
      actionState: 'completion_unknown',
    };
    return { disposition: 'committed' };
  }

  commitMindsRecoveryWindowExhausted(): {
    readonly disposition: 'committed';
  } {
    this.exhaustedCount += 1;
    this.projection = {
      ...this.projection,
      recoveryAutomation: 'exhausted',
    };
    return { disposition: 'committed' };
  }

  commitMindsTaskRecoveryCandidate(input: unknown): {
    readonly disposition: 'committed';
  } {
    this.finalizedCandidates.push(input);
    this.projection = {
      ...this.projection,
      actionState: 'settled_succeeded',
      recoveryAutomation: 'terminal',
    };
    return { disposition: 'committed' };
  }

  commitMindsTaskRecoveryInvalid(input: unknown): {
    readonly disposition: 'committed';
  } {
    this.finalizedInvalid.push(input);
    this.projection = {
      ...this.projection,
      actionState: 'settled_failed',
      recoveryAutomation: 'terminal',
    };
    return { disposition: 'committed' };
  }
}

interface FakeTransportOptions {
  readonly balance?: number;
  readonly mindId?: string;
  readonly historyBefore?: readonly MindsMessage[];
  readonly historyAfterSend?: readonly MindsMessage[];
  readonly sendError?: Error;
  readonly onSend?: () => void;
  readonly holdMindUntilAbort?: boolean;
  readonly holdEnsureUntilAbort?: boolean;
  readonly holdSendUntilAbort?: boolean;
  readonly holdRecoveryHistoryUntilAbort?: boolean;
  readonly initialHistoryNotFound?: boolean;
}

const fakeTransport = (options: FakeTransportOptions = {}) => {
  const calls: string[] = [];
  const contexts: MindsInvocationTransportContext[] = [];
  const sentInputs: Array<{ readonly alias: string; readonly messageText: string }> = [];
  let sent = false;
  let conversationEnsured = false;
  const scoped: MindsClientPort = {
    async getMind(_mindId, signal) {
      calls.push('mind.get');
      if (options.holdMindUntilAbort === true) {
        await new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          });
        });
      }
      return {
        mindId: options.mindId ?? MIND_ID,
        isEnabled: true,
      };
    },
    async getCognitionBalance() {
      calls.push('balance.get');
      return { mindId: MIND_ID, cognition: options.balance ?? 10 };
    },
    async ensureConversation(alias, mindId) {
      calls.push('conversation.ensure');
      if (options.holdEnsureUntilAbort === true) {
        await new Promise<void>((_resolve, reject) => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          // The Runner always supplies its per-cycle signal.
          const signal = arguments[2] as AbortSignal | undefined;
          signal?.addEventListener('abort', () => reject(error), {
            once: true,
          });
        });
      }
      conversationEnsured = true;
      return { conversationId: 'conversation-1', alias, mindId };
    },
    async getLatestHistoryFingerprint() {
      return undefined;
    },
    async sendMessage(input) {
      calls.push('message.send');
      sentInputs.push({ alias: input.alias, messageText: input.messageText });
      options.onSend?.();
      sent = true;
      if (options.holdSendUntilAbort === true) {
        await new Promise<void>((_resolve, reject) => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          input.signal?.addEventListener('abort', () => reject(error), {
            once: true,
          });
        });
      }
      if (options.sendError !== undefined) throw options.sendError;
      return {};
    },
    async waitForReply() {
      throw new Error('Runner must not use the synchronous wait surface');
    },
    async getHistory(_alias, historyOptions) {
      calls.push('history.get');
      if (
        !sent &&
        !conversationEnsured &&
        options.initialHistoryNotFound === true
      ) {
        throw new MindsApiError({
          status: 404,
          code: 'not_found',
          message: 'conversation does not exist',
        });
      }
      if (sent && options.holdRecoveryHistoryUntilAbort === true) {
        await new Promise<void>((_resolve, reject) => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          historyOptions.signal?.addEventListener('abort', () => reject(error), {
            once: true,
          });
        });
      }
      return sent
        ? (options.historyAfterSend ?? options.historyBefore ?? [])
        : (options.historyBefore ?? []);
    },
  };
  const transport: MindsInvocationScopedClientPort = {
    ...scoped,
    forInvocation(context) {
      contexts.push(context);
      return scoped;
    },
  };
  return { calls, contexts, sentInputs, transport, scoped };
};

const runnerFixture = (input: {
  readonly authority?: FakeAuthority;
  readonly transport?: ReturnType<typeof fakeTransport>;
  readonly clock?: () => string;
}) => {
  const authority = input.authority ?? new FakeAuthority();
  const transport = input.transport ?? fakeTransport();
  const recovery = new MindsTaskRecovery({
    authority,
    recoveryPortForInvocation: () => transport.scoped,
    clock: input.clock ?? (() => RUN_AT),
  });
  const runner = new MindsTaskRunner({
    authority,
    transport: transport.transport,
    recovery,
    clock: input.clock ?? (() => RUN_AT),
  });
  return { authority, recovery, runner, transport };
};

describe('MindsTaskRunner at-most-once dispatch', () => {
  it('derives bounded restart-stable recovery backoff without randomness', () => {
    const first = mindsTaskRecoveryDelayMs(ACTION_ID, 0);
    const second = mindsTaskRecoveryDelayMs(ACTION_ID, 1);
    expect(first).toBe(mindsTaskRecoveryDelayMs(ACTION_ID, 0));
    expect(first).toBeGreaterThanOrEqual(4_500);
    expect(first).toBeLessThanOrEqual(5_500);
    expect(second).toBeGreaterThanOrEqual(13_500);
    expect(second).toBeLessThanOrEqual(16_500);
  });
  it('atomically commits STARTED before one exact Broker-bound send', async () => {
    const authority = new FakeAuthority();
    const transport = fakeTransport({
      onSend: () => {
        expect(authority.beginInputs).toHaveLength(1);
        expect(authority.projection.actionState).toBe('started');
      },
    });
    const { runner } = runnerFixture({ authority, transport });

    await runner.runOnce();

    expect(transport.calls.filter((call) => call === 'message.send')).toHaveLength(1);
    expect(transport.contexts).toHaveLength(1);
    expect(transport.contexts[0]).toMatchObject({
      actionId: ACTION_ID,
      preparationId: PREPARATION_ID,
      workspaceId: WORKSPACE_ID,
      requestSha256: preparationFixture().requestSha256,
      egressApproval: {
        workspaceId: WORKSPACE_ID,
        task: 'conversation',
        payloadSha256: preparationFixture().payloadSha256,
        approvedBy: USER_ID,
        approvedAt: CONFIRMED_AT,
        expiresAt: SEND_BY,
      },
    });
    expect(transport.sentInputs).toEqual([
      {
        alias: ALIAS,
        messageText: canonicalJson(
          preparationFixture().canonicalProviderRequest,
        ),
      },
    ]);
    expect(authority.beginInputs[0]?.startedAudit.record).toMatchObject({
      phase: 'STARTED',
      actionId: ACTION_ID,
      preparationId: PREPARATION_ID,
      deliveryPath: 'none',
    });
  });

  it('never treats already_committed as permission to POST', async () => {
    const authority = new FakeAuthority();
    authority.beginDisposition = 'already_committed';
    const transport = fakeTransport();
    const { runner } = runnerFixture({ authority, transport });

    const result = await runner.runOnce();

    expect(result.disposition).toBe('recover_only');
    expect(transport.calls).not.toContain('message.send');
    expect(transport.calls).toContain('history.get');
  });

  it('declares attention at the policy threshold, from durable STARTED, not 24 hours later', async () => {
    // The policy has always said five minutes. Nothing on a schedule read it,
    // so an unknown paid task stayed silent until the 24-hour horizon.
    const authority = new FakeAuthority();
    const transport = fakeTransport();
    let now = RUN_AT;
    const { runner } = runnerFixture({
      authority,
      transport,
      clock: () => now,
    });

    await runner.runOnce();
    expect(authority.started).not.toBeNull();
    const startedAt = authority.started!.startedAt;
    // One second after STARTED there is nothing to say yet.
    expect(authority.attentionCommits).toEqual([]);

    now = new Date(Date.parse(startedAt) + 300_000).toISOString();
    await runner.runOnce();
    now = new Date(Date.parse(startedAt) + 420_000).toISOString();
    await runner.runOnce();

    // The instant is derived from durable STARTED plus the confirmed policy,
    // so the later look records the same instant rather than "when I noticed".
    expect(authority.attentionCommits).toEqual([
      {
        kind: 'attention_due',
        occurredAt: new Date(Date.parse(startedAt) + 300_000).toISOString(),
        startedEventId: authority.started!.startedEventId,
      },
      {
        kind: 'attention_due',
        occurredAt: new Date(Date.parse(startedAt) + 300_000).toISOString(),
        startedEventId: authority.started!.startedEventId,
      },
    ]);
  });

  it('keeps checking when the preflight note is refused instead of failing the round', async () => {
    const authority = new FakeAuthority();
    authority.refusePreflightWaiting = true;
    const transport = fakeTransport({ balance: 0.5 });
    const { runner } = runnerFixture({ authority, transport });

    const result = await runner.runOnce();

    // The refusal is reported honestly and the send never happens, but it is
    // no longer an unexplained RUNNER_UNEXPECTED_FAILURE.
    expect(result).toEqual({
      disposition: 'transient_failure',
      reasonCode: 'PREFLIGHT_WAITING_COMMIT_FAILED',
    });
    expect(transport.calls).not.toContain('message.send');
  });

  it('treats a lost begin response with observed STARTED state as GET-only', async () => {
    const authority = new FakeAuthority();
    authority.throwAfterCommittedBegin = true;
    const transport = fakeTransport();
    const { runner } = runnerFixture({ authority, transport });

    const result = await runner.runOnce();

    expect(result.disposition).toBe('recover_only');
    expect(transport.calls).not.toContain('message.send');
    expect(authority.initialUnknownCount).toBe(1);
  });

  it('keeps low-balance preflight authorized with zero create/start/send', async () => {
    const authority = new FakeAuthority();
    const transport = fakeTransport({ balance: 0.5 });
    const { runner } = runnerFixture({ authority, transport });

    await runner.runOnce();

    expect(authority.waitingReasons).toEqual(['BALANCE_BELOW_FLOOR']);
    expect(authority.beginInputs).toHaveLength(0);
    expect(transport.calls).not.toContain('conversation.ensure');
    expect(transport.calls).not.toContain('message.send');
  });

  it('blocks local seat-binding drift before constructing a Broker invocation', async () => {
    const authority = new FakeAuthority();
    authority.seat = authority.seat === null
      ? null
      : { ...authority.seat, operatorUserId: 'usr_99999999-9999-4999-8999-999999999999' };
    const transport = fakeTransport();
    const { runner } = runnerFixture({ authority, transport });

    const result = await runner.runOnce();

    expect(result).toMatchObject({
      disposition: 'dispatch_blocked',
      reasonCode: 'MIND_BINDING_MISMATCH',
    });
    expect(transport.contexts).toHaveLength(0);
    expect(transport.calls).toHaveLength(0);
    expect(authority.beginInputs).toHaveLength(0);
  });

  it('reclaims an authorized preflight-waiting task and sends after reads recover', async () => {
    const authority = new FakeAuthority();
    authority.projection = {
      ...authority.projection,
      dispatchEligibility: 'waiting',
      latestControlKind: 'preflight_waiting',
    };
    const transport = fakeTransport({ balance: 10 });
    const { runner } = runnerFixture({ authority, transport });

    await runner.runOnce();

    expect(authority.beginInputs).toHaveLength(1);
    expect(
      transport.calls.filter((call) => call === 'message.send'),
    ).toHaveLength(1);
  });

  it('permanently blocks a nonce found in pre-send history', async () => {
    const authority = new FakeAuthority();
    const transport = fakeTransport({
      historyBefore: [
        {
          fingerprint: 'old-nonce-row',
          messageText: canonicalJson({ responseNonce: NONCE }),
          senderType: 0,
          senderId: MIND_ID,
          alias: ALIAS,
        },
      ],
    });
    const { runner } = runnerFixture({ authority, transport });

    await runner.runOnce();

    expect(authority.blockedReasons).toEqual(['NONCE_PREEXISTED']);
    expect(authority.beginInputs).toHaveLength(0);
    expect(transport.calls).not.toContain('conversation.ensure');
    expect(transport.calls).not.toContain('message.send');
  });

  it('rejects unusable existing history before conversation ensure', async () => {
    const authority = new FakeAuthority();
    const transport = fakeTransport({
      historyBefore: [{ messageText: 'row without a fingerprint' }],
    });
    const { runner } = runnerFixture({ authority, transport });

    await runner.runOnce();

    expect(authority.waitingReasons).toEqual(['HISTORY_SNAPSHOT_UNUSABLE']);
    expect(transport.calls).not.toContain('conversation.ensure');
    expect(authority.beginInputs).toHaveLength(0);
  });

  it('treats typed pre-ensure history not_found as an empty snapshot for a new alias', async () => {
    const authority = new FakeAuthority();
    const transport = fakeTransport({ initialHistoryNotFound: true });
    const { runner } = runnerFixture({ authority, transport });

    await runner.runOnce();

    expect(transport.calls).toContain('conversation.ensure');
    expect(authority.beginInputs).toHaveLength(1);
    expect(
      transport.calls.filter((call) => call === 'message.send'),
    ).toHaveLength(1);
  });

  it('expires an authorized claim before constructing any Broker invocation', async () => {
    const authority = new FakeAuthority();
    const transport = fakeTransport();
    const { runner } = runnerFixture({
      authority,
      transport,
      clock: () => '2026-08-12T12:10:00.001Z',
    });

    const result = await runner.runOnce();

    expect(result.disposition).toBe('dispatch_expired');
    expect(authority.expiredCount).toBe(1);
    expect(transport.contexts).toHaveLength(0);
    expect(transport.calls).toHaveLength(0);
  });

  it.each([
    ['409 conflict', new Error('409 conflict')],
    ['timeout', new Error('request timeout')],
    ['connection reset', new Error('socket reset')],
  ])(
    'records %s as uncertain once and restart recovery remains GET-only',
    async (_name, sendError) => {
    const authority = new FakeAuthority();
    const transport = fakeTransport({ sendError });
    const { runner } = runnerFixture({ authority, transport });

    await runner.runOnce();
    await runner.runOnce();

    expect(transport.calls.filter((call) => call === 'message.send')).toHaveLength(1);
    expect(authority.initialUnknownCount).toBe(1);
    expect(transport.calls.filter((call) => call === 'history.get').length).toBeGreaterThan(2);
    },
  );

  it('coalesces concurrent claims and stop aborts preflight without a later send', async () => {
    const authority = new FakeAuthority();
    const transport = fakeTransport({ holdMindUntilAbort: true });
    const { runner } = runnerFixture({ authority, transport });
    const first = runner.runOnce();
    const second = runner.runOnce();
    await vi.waitFor(() => expect(transport.calls).toContain('mind.get'));

    await runner.stop();
    await Promise.all([first, second]);
    runner.wake();
    await Promise.resolve();

    expect(transport.calls.filter((call) => call === 'mind.get')).toHaveLength(1);
    expect(transport.calls).not.toContain('message.send');
  });

  it.each([
    ['ensure', { holdEnsureUntilAbort: true }, 'conversation.ensure'],
    ['message POST', { holdSendUntilAbort: true }, 'message.send'],
    [
      'recovery GET',
      { holdRecoveryHistoryUntilAbort: true },
      'history.get',
    ],
  ] as const)(
    'drains stop during %s without granting a second POST',
    async (_name, transportOptions, barrierCall) => {
      const authority = new FakeAuthority();
      const transport = fakeTransport(transportOptions);
      const { runner } = runnerFixture({ authority, transport });
      const running = runner.runOnce();
      await vi.waitFor(() =>
        expect(transport.calls).toContain(barrierCall),
      );

      await runner.stop();
      await running;
      runner.wake();
      await Promise.resolve();

      expect(
        transport.calls.filter((call) => call === 'message.send').length,
      ).toBeLessThanOrEqual(1);
      if (barrierCall === 'message.send' || _name === 'recovery GET') {
        expect(authority.initialUnknownCount).toBeLessThanOrEqual(1);
      } else {
        expect(authority.beginInputs).toHaveLength(0);
      }
    },
  );

  it('resolves two independent Runner claims through committed-only CAS', async () => {
    const authority = new FakeAuthority();
    let beginCalls = 0;
    const originalBegin = authority.beginConfirmedMindsTaskAttempt.bind(authority);
    authority.beginConfirmedMindsTaskAttempt = (input) => {
      originalBegin(input);
      beginCalls += 1;
      return {
        disposition: beginCalls === 1 ? 'committed' : 'already_committed',
      };
    };
    const transport = fakeTransport();
    const first = runnerFixture({ authority, transport }).runner;
    const second = runnerFixture({ authority, transport }).runner;

    await Promise.all([first.runOnce(), second.runOnce()]);

    expect(beginCalls).toBe(2);
    expect(
      transport.calls.filter((call) => call === 'message.send'),
    ).toHaveLength(1);
  });

  it('restarts with a new Runner instance and recovers a STARTED task with GET only', async () => {
    const authority = new FakeAuthority();
    const transport = fakeTransport({ sendError: new Error('timeout') });
    const first = runnerFixture({ authority, transport }).runner;
    await first.runOnce();
    await first.stop();

    const restarted = runnerFixture({ authority, transport }).runner;
    const result = await restarted.runOnce();

    expect(result.disposition).toBe('recover_only');
    expect(
      transport.calls.filter((call) => call === 'message.send'),
    ).toHaveLength(1);
    expect(transport.calls.filter((call) => call === 'history.get').length).toBeGreaterThan(2);
  });

  it('lets a durable pause abort the matching in-flight recovery only', async () => {
    const authority = new FakeAuthority();
    const transport = fakeTransport({
      sendError: new Error('timeout'),
      holdRecoveryHistoryUntilAbort: true,
    });
    const first = runnerFixture({ authority, transport }).runner;
    await first.runOnce();

    const restarted = runnerFixture({ authority, transport }).runner;
    const running = restarted.runOnce();
    await vi.waitFor(() =>
      expect(
        transport.calls.filter((call) => call === 'history.get').length,
      ).toBeGreaterThan(2),
    );
    authority.projection = { ...authority.projection, paused: true };

    expect(restarted.abortRecovery(ACTION_ID)).toBe(true);
    expect(restarted.abortRecovery('acn_99999999-9999-4999-8999-999999999999')).toBe(false);
    const result = await running;

    expect(result).toMatchObject({
      disposition: 'recover_only',
      recovery: { disposition: 'paused' },
    });
    expect(
      transport.calls.filter((call) => call === 'message.send'),
    ).toHaveLength(1);
  });

  it('refuses to abort the one paid POST, even for a durably paused task', async () => {
    // Aborting mid-send cannot un-spend the Cognition, and the pause that
    // triggered the abort is exactly what makes the unknown-settlement path
    // return early — so cutting here would leave a charged send with nothing
    // but STARTED on disk.
    const authority = new FakeAuthority();
    const transport = fakeTransport({ holdSendUntilAbort: true });
    const { runner } = runnerFixture({ authority, transport });

    const running = runner.runOnce();
    await vi.waitFor(() =>
      expect(transport.calls).toContain('message.send'),
    );
    authority.projection = { ...authority.projection, paused: true };

    expect(runner.abortRecovery(ACTION_ID)).toBe(false);
    expect(transport.calls.filter((call) => call === 'message.send')).toHaveLength(1);

    // The send is still in flight; only stopping the Runner ends it, and the
    // dispatch is then recorded as unknown rather than silently dropped.
    await runner.stop();
    const result = await running;
    expect(result).toMatchObject({
      disposition: 'dispatch_unknown',
      // The pause must not suppress the record of a send that already left.
      recovery: { disposition: 'completion_unknown' },
    });
    expect(authority.initialUnknownCount).toBe(1);
  });
});

describe('MindsTaskRecovery GET-only authority', () => {
  const startedFixture = async (): Promise<{
    readonly authority: FakeAuthority;
    readonly task: RecoverableMindsTask;
  }> => {
    const authority = new FakeAuthority();
    const transport = fakeTransport();
    const { runner } = runnerFixture({ authority, transport });
    await runner.runOnce();
    if (authority.started === null) throw new Error('expected STARTED fixture');
    authority.projection = {
      ...authority.projection,
      actionState: 'started',
    };
    return { authority, task: { ...authority.started, projection: authority.projection } };
  };

  it('strictly matches a recovered reply then delegates one durable finalizer', async () => {
    const { authority, task } = await startedFixture();
    // Zero citations with an empty confirmed context is only honest as a
    // high-uncertainty abstention; the deep validator settles anything else
    // as failed. The nonce must echo the preparation-derived context nonce.
    const reply = canonicalJson({
      protocol: 'continuum.minds-task-reply.v2',
      taskVariant: 'conversation.grounded_recall',
      responseNonce: NONCE,
      result: {
        protocol: 'continuum.grounded-answer.v1',
        contextNonce: CONTEXT_NONCE,
        answer: 'No confirmed memory supports an answer.',
        usedMemoryIds: [],
        uncertainty: 'high',
        unsupportedClaims: [],
      },
    });
    let reads = 0;
    const port: MindsRecoveryPort = {
      async getMind() {
        reads += 1;
        return { mindId: MIND_ID, isEnabled: true };
      },
      async getCognitionBalance() {
        reads += 1;
        return { mindId: MIND_ID, cognition: 9 };
      },
      async getHistory() {
        reads += 1;
        return [
          {
            alias: ALIAS,
            senderType: 0,
            senderId: MIND_ID,
            fingerprint: 'opaque-new-reply',
            messageText: reply,
          },
        ];
      },
    };
    const recovery = new MindsTaskRecovery({
      authority,
      recoveryPortForInvocation: () => port,
      clock: () => '2026-08-12T12:00:02.000Z',
    });

    const result = await recovery.recover(task);

    expect(result.disposition).toBe('settled_succeeded');
    expect(reads).toBe(3);
    expect(authority.finalizedCandidates).toHaveLength(1);
    expect(authority.finalizedCandidates[0]).toMatchObject({
      completedAudit: {
        phase: 'COMPLETED',
        replyFingerprint: expect.stringMatching(/^sha256:/u),
      },
    });
  });

  it('does zero Provider reads when paused, exhausted, or locally misbound', async () => {
    const { authority, task } = await startedFixture();
    let reads = 0;
    const port: MindsRecoveryPort = {
      async getMind() {
        reads += 1;
        return { mindId: MIND_ID, isEnabled: true };
      },
      async getCognitionBalance() {
        reads += 1;
        return { mindId: MIND_ID, cognition: 9 };
      },
      async getHistory() {
        reads += 1;
        return [];
      },
    };
    const recovery = new MindsTaskRecovery({
      authority,
      recoveryPortForInvocation: () => port,
      clock: () => '2026-08-12T12:00:02.000Z',
    });

    authority.projection = { ...authority.projection, paused: true };
    await recovery.recover(task);
    authority.projection = {
      ...authority.projection,
      paused: false,
      recoveryAutomation: 'exhausted',
    };
    await recovery.recover(task);
    authority.projection = {
      ...authority.projection,
      recoveryAutomation: 'running',
    };
    await recovery.recover({
      ...task,
      startedAudit: MindsAuditRecordV2Schema.parse({
        ...task.startedAudit,
        requestSha256: DIGEST_A,
      }),
    });

    expect(reads).toBe(0);
  });

  it('rechecks durable pause after claim and before the first Provider GET', async () => {
    const { authority, task } = await startedFixture();
    authority.projection = { ...authority.projection, paused: true };
    let reads = 0;
    const recovery = new MindsTaskRecovery({
      authority,
      recoveryPortForInvocation: () => ({
        async getMind() {
          reads += 1;
          return { mindId: MIND_ID, isEnabled: true };
        },
        async getCognitionBalance() {
          reads += 1;
          return { mindId: MIND_ID, cognition: 9 };
        },
        async getHistory() {
          reads += 1;
          return [];
        },
      }),
      clock: () => '2026-08-12T12:00:02.000Z',
    });

    const result = await recovery.recover(task);

    expect(result.disposition).toBe('paused');
    expect(reads).toBe(0);
  });

  it('turns a no-reply STARTED task into durable unknown without any POST surface', async () => {
    const { authority, task } = await startedFixture();
    const port: MindsRecoveryPort = {
      async getMind() {
        return { mindId: MIND_ID, isEnabled: true };
      },
      async getCognitionBalance() {
        return { mindId: MIND_ID, cognition: 9 };
      },
      async getHistory() {
        return [];
      },
    };
    const recovery = new MindsTaskRecovery({
      authority,
      recoveryPortForInvocation: () => port,
      clock: () => '2026-08-12T12:00:02.000Z',
    });

    const result = await recovery.recover(task);

    expect(result.disposition).toBe('completion_unknown');
    expect(authority.initialUnknownCount).toBeGreaterThanOrEqual(1);
  });

  it('keeps a task unknown across a single history-GET transport failure and recovers on the next cycle', async () => {
    // W3.1(3): one failed recovery read must not fabricate an outcome, must
    // not open any POST surface (MindsRecoveryPort structurally has none),
    // and must leave the bounded GET-only loop able to continue. The next
    // cycle with a healthy transport proceeds normally.
    const { authority, task } = await startedFixture();
    let historyCalls = 0;
    const port: MindsRecoveryPort = {
      async getMind() {
        return { mindId: MIND_ID, isEnabled: true };
      },
      async getCognitionBalance() {
        return { mindId: MIND_ID, cognition: 9 };
      },
      async getHistory() {
        historyCalls += 1;
        if (historyCalls === 1) throw new Error('socket reset mid-read');
        return [];
      },
    };
    const recovery = new MindsTaskRecovery({
      authority,
      recoveryPortForInvocation: () => port,
      clock: () => '2026-08-12T12:00:02.000Z',
    });

    const failedRead = await recovery.recover(task);
    expect(failedRead.disposition).toBe('completion_unknown');
    expect(['completion_unknown', 'reconciling']).toContain(
      authority.projection.actionState,
    );

    const claim = authority.claimNextMindsTask();
    expect(claim.disposition).toBe('recover_only');
    if (claim.disposition !== 'recover_only') throw new Error('unreachable');
    const nextCycle = await recovery.recover(claim.task);
    expect(nextCycle.disposition).toBe('completion_unknown');
    expect(historyCalls).toBeGreaterThanOrEqual(2);
  });

  it('stops automatic recovery at the confirmed horizon before any GET', async () => {
    const { authority, task } = await startedFixture();
    let reads = 0;
    const port: MindsRecoveryPort = {
      async getMind() {
        reads += 1;
        return { mindId: MIND_ID };
      },
      async getCognitionBalance() {
        reads += 1;
        return { mindId: MIND_ID, cognition: 9 };
      },
      async getHistory() {
        reads += 1;
        return [];
      },
    };
    const recovery = new MindsTaskRecovery({
      authority,
      recoveryPortForInvocation: () => port,
      clock: () => '2026-08-13T12:00:01.000Z',
    });

    const result = await recovery.recover(task);

    expect(result.disposition).toBe('recovery_window_exhausted');
    expect(authority.exhaustedCount).toBe(1);
    expect(authority.projection.actionState).toBe('completion_unknown');
    expect(reads).toBe(0);
  });

  it('allows exactly one bounded GET cycle for an explicit exhausted check_once claim', async () => {
    const { authority, task } = await startedFixture();
    authority.projection = {
      ...authority.projection,
      actionState: 'completion_unknown',
      recoveryAutomation: 'exhausted',
      latestControlKind: 'check_once_requested',
    };
    let reads = 0;
    const port: MindsRecoveryPort = {
      async getMind() {
        reads += 1;
        return { mindId: MIND_ID, isEnabled: true };
      },
      async getCognitionBalance() {
        reads += 1;
        return { mindId: MIND_ID, cognition: 9 };
      },
      async getHistory() {
        reads += 1;
        return [];
      },
    };
    const recovery = new MindsTaskRecovery({
      authority,
      recoveryPortForInvocation: () => port,
      clock: () => '2026-08-14T12:00:01.000Z',
    });

    const result = await recovery.recover({
      ...task,
      projection: authority.projection,
      recoveryMode: 'check_once',
      checkOnceRequestId: REQUEST_ID,
    });

    expect(result.disposition).toBe('completion_unknown');
    expect(reads).toBe(3);
    expect(authority.exhaustedCount).toBe(0);
    expect(authority.reconciliationBeginCount).toBe(1);
    expect(authority.reconciliationUnknownCount).toBe(1);
  });

  it('does not let an unbound check_once request bypass sticky exhaustion', async () => {
    const { authority, task } = await startedFixture();
    authority.projection = {
      ...authority.projection,
      actionState: 'completion_unknown',
      recoveryAutomation: 'exhausted',
      latestControlKind: 'recovery_window_exhausted',
    };
    let reads = 0;
    const port: MindsRecoveryPort = {
      async getMind() {
        reads += 1;
        return { mindId: MIND_ID, isEnabled: true };
      },
      async getCognitionBalance() {
        reads += 1;
        return { mindId: MIND_ID, cognition: 9 };
      },
      async getHistory() {
        reads += 1;
        return [];
      },
    };
    const recovery = new MindsTaskRecovery({
      authority,
      recoveryPortForInvocation: () => port,
      clock: () => '2026-08-14T12:00:01.000Z',
    });

    const result = await recovery.recover({
      ...task,
      projection: authority.projection,
      recoveryMode: 'check_once',
      checkOnceRequestId: REQUEST_ID,
    });

    expect(result.disposition).toBe('recovery_principal_mismatch');
    expect(reads).toBe(0);
  });
});

describe('mindsTaskPreflightRetryDelayMs', () => {
  const NOW = '2026-08-14T14:06:37.000Z';

  it('keeps the policy cadence while the send window comfortably remains', () => {
    expect(
      mindsTaskPreflightRetryDelayMs(30_000, NOW, '2026-08-14T14:08:00.000Z'),
    ).toBe(30_000);
  });

  it('clamps the final retry to land strictly inside the send window', () => {
    // With a fixed cadence the decisive wake parked past sendBy, so a
    // transport that recovered in the last interval never got its attempt
    // and the terminal expiry itself waited out the full interval
    // (observed live 2026-08-14). Landing at exactly sendBy is just as
    // fatal: the store refuses STARTED at the boundary, so `remaining`
    // must never be returned unshaved.
    expect(
      mindsTaskPreflightRetryDelayMs(30_000, NOW, '2026-08-14T14:06:47.000Z'),
    ).toBe(9_999);
  });

  it('never floors a nearly-closed window up past its own deadline', () => {
    // remaining = 100ms. The old Math.max(250, …) floor overshot sendBy and
    // guaranteed the wake could only record expiry.
    expect(
      mindsTaskPreflightRetryDelayMs(30_000, NOW, '2026-08-14T14:06:37.100Z'),
    ).toBe(99);
  });

  it('gives a one-millisecond-open window its structural last attempt', () => {
    expect(
      mindsTaskPreflightRetryDelayMs(30_000, NOW, '2026-08-14T14:06:37.001Z'),
    ).toBe(1);
  });

  it('wakes promptly once the window has already lapsed', () => {
    expect(
      mindsTaskPreflightRetryDelayMs(30_000, NOW, '2026-08-14T14:06:36.000Z'),
    ).toBe(250);
  });

  it('wakes promptly at the exact deadline, where only expiry is legal', () => {
    expect(mindsTaskPreflightRetryDelayMs(30_000, NOW, NOW)).toBe(250);
  });

  it('falls back to the policy cadence on an unparseable deadline', () => {
    expect(mindsTaskPreflightRetryDelayMs(30_000, NOW, 'not-a-time')).toBe(
      30_000,
    );
  });
});
