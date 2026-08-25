/**
 * Expired-action dispatch skip (W2.2): the Runner, driving the real SQLite
 * authority, must never send for an `authorized` preparation whose send
 * window has lapsed — it settles that task as `dispatch_expired` with zero
 * Broker traffic — while a fresh authorized preparation in the same store
 * proceeds to its single send.
 *
 * Fixture builders are file-local copies of the ones in
 * packages/storage-sqlite/test/minds-task-authority.test.ts (that file must
 * stay unchanged), narrowed to the two-task scenario and adapted to the
 * Runner's real service identity. Synthetic data only — never a live DB copy.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import type {
  ActionEvent,
  ConfirmedMindsTaskPreparation,
  ExecutionReceipt,
  MindsPrincipalBinding,
  MindsTaskGateExecutionReference,
  PolicyDecision,
  ProposalEnvelope,
} from '@continuum/contracts';
import type {
  MindsClientPort,
  MindsInvocationScopedClientPort,
  MindsInvocationTransportContext,
} from '@continuum/minds-adapter';
import { sha256CanonicalJson, sha256Utf8 } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import {
  MindsTaskRecovery,
  MindsTaskRunner,
  mindsTaskRunnerAuthorityFromStore,
} from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });
const CANONICAL_TASK_TEMP_ROOT = realpathSync(TASK_TEMP_ROOT);

const taskDirectories: string[] = [];
const stores: ContinuumSQLiteStore[] = [];

const taskDirectory = (): string => {
  const directory = mkdtempSync(
    join(CANONICAL_TASK_TEMP_ROOT, 'minds-task-expired-dispatch-'),
  );
  taskDirectories.push(directory);
  return directory;
};

const openStore = (databasePath: string): ContinuumSQLiteStore => {
  const store = ContinuumSQLiteStore.open({ databasePath });
  stores.push(store);
  return store;
};

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const directory of taskDirectories.splice(0)) {
    const safePrefix = `${CANONICAL_TASK_TEMP_ROOT}/minds-task-expired-dispatch-`;
    if (!directory.startsWith(safePrefix)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`;

const DIGEST = `sha256:${sha256Utf8('minds-task-expired-dispatch-fixture')}`;
const CREATED_AT = '2026-08-12T00:00:00.000Z';
const WORKSPACE_ID = prefixedId('wsp', 1);
const USER_ID = prefixedId('usr', 9);
const MIND_ID = '00000000-0000-4000-8000-000000000011';
/** Must equal CONTINUUM_API_CONTROLLER_SERVICE_ID — the store verifies the
 *  STARTED actor against runtimeAuthorization.servicePrincipalId. */
const RUNNER_SERVICE_ID = 'svc_00000000-0000-4000-8000-000000000101';
const SEAT_EXPLANATION_ALIAS = 'ctm-0123456789abcdefabcd-explanation';
/** Between the lapsed sendBy (00:01) and the fresh sendBy (00:10). */
const RUN_AT = '2026-08-12T00:05:00.000Z';

const confirmedPreparationFixture = (
  seed: number,
  overrides: Partial<ConfirmedMindsTaskPreparation> = {},
): ConfirmedMindsTaskPreparation => {
  const actionId = prefixedId('acn', seed + 1);
  const preparationId = prefixedId('mtp', seed + 2);
  const requestId = prefixedId('req', seed + 3);
  const canonicalProviderRequest = {
    protocol: 'continuum.minds-task.v2' as const,
    task: 'explanation' as const,
    taskVariant: 'explanation.memory_conflict' as const,
    responseNonce: seed.toString(16).padStart(32, '0'),
    instruction: `Private question ${String(seed)}`,
    allowedMemoryIds: [],
    privateInput: { privateMemoryText: `private-${String(seed)}` },
    outputSchema: {},
    responseFormatExample: {},
  };
  const requestSha256 = sha256CanonicalJson(canonicalProviderRequest);
  return {
    protocol: 'continuum.confirmed-minds-task-preparation.v1',
    preparationId,
    actionId,
    taskId: actionId,
    requestId,
    workspaceId: WORKSPACE_ID,
    mindId: MIND_ID,
    transportTask: 'explanation',
    taskVariant: 'explanation.memory_conflict',
    executionMode: 'minds_paid',
    alias: `${`ctm-${seed.toString(16).padStart(20, '0')}`}-explanation`,
    selectedMemoryBindings: [],
    canonicalProviderRequest,
    payloadSha256: sha256CanonicalJson(canonicalProviderRequest.privateInput),
    prepareRequestSha256: `sha256:${sha256Utf8(`prepare-${String(seed)}`)}`,
    requestSha256,
    renderedManifestSha256: `sha256:${sha256Utf8(`manifest-${String(seed)}`)}`,
    confirmationTokenSha256: `sha256:${sha256Utf8(`confirmation-${String(seed)}`)}`,
    authorityHead: { sequence: 0, digest: DIGEST },
    responseNonceSha256: `sha256:${sha256Utf8(canonicalProviderRequest.responseNonce)}`,
    confirmedBy: USER_ID,
    confirmedAt: CREATED_AT,
    sendBy: '2026-08-12T00:01:00.000Z',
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
      maxAttemptedSendsPerWindow: 1,
      maxSendDelayMs: 60_000,
      allowOneDifferentAliasOverride: true,
    },
    runtimeAuthorization: {
      protocol: 'continuum.minds-task-runtime-authorization.v1',
      preparationId,
      actionId,
      requestSha256,
      servicePrincipalId: RUNNER_SERVICE_ID,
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
    ...overrides,
  };
};

const confirmedAuthorizationBundleFixture = (
  store: ContinuumSQLiteStore,
  preparation: ConfirmedMindsTaskPreparation,
  seed: number,
): {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly actionEvents: readonly [ActionEvent, ActionEvent];
  readonly overrideEvent: null;
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: MindsTaskGateExecutionReference;
} => {
  const capabilityId = 'minds.explanation.memory-conflict';
  const proposalId = prefixedId('prp', seed + 1);
  const executionInput: MindsTaskGateExecutionReference = {
    kind: 'action.request',
    requestId: preparation.requestId,
    actionId: preparation.actionId,
    capabilityId,
    params: {
      protocol: 'continuum.minds-task-action-params.v1',
      preparationId: preparation.preparationId,
      preparationSha256: sha256CanonicalJson(preparation),
      transportTask: preparation.transportTask,
      taskVariant: preparation.taskVariant,
      payloadSha256: preparation.payloadSha256,
      prepareRequestSha256: preparation.prepareRequestSha256,
      requestSha256: preparation.requestSha256,
      renderedManifestSha256: preparation.renderedManifestSha256,
      sendBy: preparation.sendBy,
    },
    effectKey: `minds-task:${preparation.actionId}`,
    goalId: null,
    taskId: null,
    scopePath: '/',
  };
  const cursor = {
    workspaceId: preparation.workspaceId,
    ...store.getWorkspaceJournalHead(preparation.workspaceId),
  };
  const proposal: ProposalEnvelope = {
    protocol: 'continuum.proposal.v1',
    proposalId,
    requestId: preparation.requestId,
    workspaceId: preparation.workspaceId,
    capabilityId: 'action.request',
    principal: {
      protocol: 'continuum.principal-binding.v1',
      principalId: preparation.confirmedBy,
      kind: 'human',
      displayName: 'Continuum owner',
      workspaceId: preparation.workspaceId,
      mindId: null,
      ruleId: null,
      ruleVersion: null,
    },
    inputSha256: sha256CanonicalJson(executionInput),
    evidenceMemoryIds: [],
    evidenceSourceIds: [],
    evidenceTaint: 'user_authored',
    basedOnProjectionCursor: cursor,
    sliceSha256: DIGEST,
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    createdAt: preparation.confirmedAt,
  };
  const decision: PolicyDecision = {
    protocol: 'continuum.policy-decision.v1',
    decisionId: prefixedId('pdc', seed + 2),
    proposalId,
    proposalSha256: sha256CanonicalJson(proposal),
    verdict: 'CONFIRM_REQUIRED',
    axes: {
      effectDomain: 'external_egress',
      reversibility: 'irreversible',
      requiredApprover: 'owner_human',
    },
    evidenceTaint: 'user_authored',
    reasons: ['Owner confirmed the exact bounded Minds task request.'],
    obligations: {
      decisionTtlMs: 900_000,
      rateLimitPerDay: null,
      notifyOwner: true,
      requireRenderedContextHash: true,
    },
    policyContext: {
      sliceSha256: DIGEST,
      appliedConstraintIds: [],
      delegationGrantId: null,
    },
    policyVersion: 'continuum.policy.v1',
    decidedAt: preparation.confirmedAt,
    expiresAt: '2026-08-12T00:15:00.000Z',
  };
  const receipt: ExecutionReceipt = {
    protocol: 'continuum.execution-receipt.v1',
    proposalId,
    decisionId: decision.decisionId,
    outcome: 'confirmed_executed',
    executionInputSha256: proposal.inputSha256,
    cursorAtExecution: cursor,
    renderedContextSha256: preparation.renderedManifestSha256,
    eventIds: [],
    detail: 'Confirmed Minds task authorization committed locally.',
    completedAt: preparation.confirmedAt,
  };
  const request = {
    protocol: 'continuum.action-request.v1' as const,
    actionId: preparation.actionId,
    workspaceId: preparation.workspaceId,
    capabilityId,
    params: executionInput.params,
    effectKey: executionInput.effectKey,
    scopePath: executionInput.scopePath,
    goalId: null,
    taskId: null,
    expectedOutcomeSha256: null,
    requestedByPrincipalId: preparation.confirmedBy,
    createdAt: preparation.confirmedAt,
  };
  const event = (
    kind: 'requested' | 'authorized',
    offset: number,
  ): ActionEvent => ({
    protocol: 'continuum.action-event.v1',
    actionEventId: prefixedId('ace', seed + offset),
    actionId: preparation.actionId,
    workspaceId: preparation.workspaceId,
    kind,
    capabilityId,
    effectKey: executionInput.effectKey,
    attemptNumber: 1,
    request: kind === 'requested' ? request : null,
    settlement: null,
    adapterId: null,
    proposalId,
    actorPrincipalId: preparation.confirmedBy,
    occurredAt: preparation.confirmedAt,
  });
  return {
    preparation,
    actionEvents: [event('requested', 3), event('authorized', 4)],
    overrideEvent: null,
    proposal,
    decision,
    receipt,
    executionInput,
  };
};

const seatBindingFixture = (): MindsPrincipalBinding => ({
  protocol: 'continuum.minds-principal-binding.v1',
  bindingId: prefixedId('mpb', 700),
  bindingVersion: 1,
  workspaceId: WORKSPACE_ID,
  mindId: MIND_ID,
  operatorUserId: USER_ID,
  taskAliases: {
    capture: 'ctm-0123456789abcdefabcd-capture',
    conversation: 'ctm-0123456789abcdefabcd-conversation',
    creation: 'ctm-0123456789abcdefabcd-creation',
    explanation: SEAT_EXPLANATION_ALIAS,
    followup: 'ctm-0123456789abcdefabcd-followup',
    probe: 'ctm-0123456789abcdefabcd-probe',
  },
  permittedOutboundTasks: ['explanation'],
  introduceAuthorization: {
    evidenceClass: 'operator_attested',
    interactionId: null,
    acknowledgedAt: CREATED_AT,
    tenetSha256: DIGEST,
    tenetSummary: 'test-only standing instruction',
  },
  protocolVersion: 'continuum.protocol.v1',
  policyVersion: 'continuum.policy.v1',
  capabilityManifestVersion: 'continuum.capabilities.v1',
  supersedesBindingId: null,
  boundAt: CREATED_AT,
});

const countingTransport = () => {
  const calls: string[] = [];
  const contexts: MindsInvocationTransportContext[] = [];
  const sentInputs: Array<{
    readonly alias: string;
    readonly messageText: string;
  }> = [];
  const scoped: MindsClientPort = {
    async getMind() {
      calls.push('mind.get');
      return { mindId: MIND_ID, isEnabled: true };
    },
    async getCognitionBalance() {
      calls.push('balance.get');
      return { mindId: MIND_ID, cognition: 10 };
    },
    async ensureConversation(alias, mindId) {
      calls.push('conversation.ensure');
      return { conversationId: 'conversation-1', alias, mindId };
    },
    async getLatestHistoryFingerprint() {
      return undefined;
    },
    async sendMessage(input) {
      calls.push('message.send');
      sentInputs.push({ alias: input.alias, messageText: input.messageText });
      return {};
    },
    async waitForReply() {
      throw new Error('Runner must not use the synchronous wait surface');
    },
    async getHistory() {
      calls.push('history.get');
      return [];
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

describe('expired-action dispatch skip over the real SQLite authority', () => {
  it('sends nothing for a lapsed authorized preparation and proceeds with the fresh one', async () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    store.recordMindsPrincipalBinding(seatBindingFixture());

    // Task one: authorized, send window already lapsed at RUN_AT, and zero
    // committed sends (no STARTED event exists).
    const expired = confirmedPreparationFixture(100);
    store.commitConfirmedMindsTaskAuthorization(
      confirmedAuthorizationBundleFixture(store, expired, 200),
    );

    // Task two: authorized and fresh — its window closes at 00:10, after
    // RUN_AT — bound to the seat's explanation alias so dispatch is legal.
    const fresh = confirmedPreparationFixture(300, {
      alias: SEAT_EXPLANATION_ALIAS,
      sendBy: '2026-08-12T00:10:00.000Z',
      safetyPolicy: {
        ...confirmedPreparationFixture(300).safetyPolicy,
        maxSendDelayMs: 600_000,
      },
    });
    store.commitConfirmedMindsTaskAuthorization(
      confirmedAuthorizationBundleFixture(store, fresh, 400),
    );

    const client = countingTransport();
    // The exact production adaptation the API uses to hand the Store to the
    // Runner (raw durable audits re-parsed before the Runner may trust them).
    const authority = mindsTaskRunnerAuthorityFromStore(store);
    const recovery = new MindsTaskRecovery({
      authority,
      recoveryPortForInvocation: () => client.scoped,
      clock: () => RUN_AT,
    });
    const runner = new MindsTaskRunner({
      authority,
      transport: client.transport,
      recovery,
      clock: () => RUN_AT,
    });

    // First claim is the earlier preparation: the Runner must settle it as
    // dispatch_expired before constructing any Broker invocation.
    const first = await runner.runOnce();
    expect(first.disposition).toBe('dispatch_expired');
    expect(client.calls).toHaveLength(0);
    expect(client.contexts).toHaveLength(0);

    const expiredProjection = store.getMindsTaskProjection(
      WORKSPACE_ID,
      expired.actionId,
    );
    expect(expiredProjection?.dispatchEligibility).toBe('expired');
    expect(expiredProjection?.actionState).toBe('authorized');
    expect(expiredProjection?.latestAudit).toBeNull();

    // Second claim is the fresh preparation: it proceeds to exactly one send.
    await runner.runOnce();
    expect(client.calls.filter((call) => call === 'message.send')).toHaveLength(1);
    expect(client.sentInputs).toHaveLength(1);
    expect(client.sentInputs[0]?.alias).toBe(SEAT_EXPLANATION_ALIAS);
    expect(client.contexts.map(({ actionId }) => actionId)).toEqual([
      fresh.actionId,
    ]);

    const freshProjection = store.getMindsTaskProjection(
      WORKSPACE_ID,
      fresh.actionId,
    );
    expect(['started', 'completion_unknown', 'reconciling']).toContain(
      freshProjection?.actionState,
    );

    // The lapsed task is terminal for dispatch: replaying the claim never
    // offers it again, and it still has zero sends.
    const nextClaim = store.claimNextMindsTask();
    if (nextClaim.disposition !== 'none') {
      expect(nextClaim.task.projection.preparation.actionId).not.toBe(
        expired.actionId,
      );
    }
    const expiredAfter = store.getMindsTaskProjection(
      WORKSPACE_ID,
      expired.actionId,
    );
    expect(expiredAfter?.dispatchEligibility).toBe('expired');
    expect(expiredAfter?.latestAudit).toBeNull();
    expect(
      client.sentInputs.filter(({ alias }) => alias === expired.alias),
    ).toHaveLength(0);
  });
});
