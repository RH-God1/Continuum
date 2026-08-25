/**
 * Durable Minds task settlement finalizers (Schema 14).
 *
 * Covers `commitMindsTaskRecoveryCandidate` and
 * `commitMindsTaskRecoveryInvalid`: the one-transaction bundles that turn a
 * recovered Provider reply into settled_succeeded/settled_failed plus their
 * COMPLETED/FAILED v2 audits, outcome observation, per-variant domain
 * result, and terminal notification. Fixture builders are file-local copies
 * of the ones in minds-task-authority.test.ts (that file must stay
 * unchanged), extended so every task variant can be prepared, authorized,
 * and STARTED under its exact capability.
 *
 * Direct read-only SQLite connections are used only where no public read
 * API exists (notification rows, trust-lens rows), mirroring the
 * `latestEnqueuedNotificationId` pattern in minds-task-authority.test.ts.
 */
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it } from 'vitest';

import {
  mindsCapabilityIdForVariant,
  PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  PersonalTrustLensContextSchema,
  PersonalTrustLensExplanationSchema,
  transportTaskForVariant,
  type ActionEvent,
  type CanonicalJsonObject,
  type ConfirmedMindsTaskPreparation,
  type ExecutionReceipt,
  type MindsTaskGateExecutionReference,
  type HumanApprovalDecision,
  type MemoryCandidate,
  type MemoryRecord,
  type MindsTaskVariant,
  type PolicyDecision,
  type ProposalEnvelope,
  type SourceEvent,
} from '@continuum/contracts';

import {
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';

import {
  bindEvidenceToMemory,
  materializeProposal,
  transitionMemory,
} from '@continuum/memory-domain';

import {
  ContinuumSQLiteStore,
  type AppendDomainEventInput,
  type CommitMindsTaskRecoveryCandidateStoreInput,
  type CommitMindsTaskRecoveryInvalidStoreInput,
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
    join(CANONICAL_TASK_TEMP_ROOT, 'minds-task-finalizer-'),
  );
  taskDirectories.push(directory);
  return directory;
};

const openStore = (
  databasePath: string,
  options: Parameters<typeof ContinuumSQLiteStore.open>[0] extends infer T
    ? Omit<T & object, 'databasePath'>
    : never = {},
): ContinuumSQLiteStore => {
  const store = ContinuumSQLiteStore.open({ databasePath, ...options });
  stores.push(store);
  return store;
};

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const directory of taskDirectories.splice(0)) {
    const safePrefix = `${CANONICAL_TASK_TEMP_ROOT}/minds-task-finalizer-`;
    if (!directory.startsWith(safePrefix)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`;

const DIGEST = `sha256:${sha256Utf8('minds-task-finalizer-fixture')}`;
const CREATED_AT = '2026-08-12T00:00:00.000Z';
const WORKSPACE_ID = prefixedId('wsp', 1);
const USER_ID = prefixedId('usr', 9);
const SERVICE_ID = prefixedId('svc', 10);
const MIND_ID = '00000000-0000-4000-8000-000000000011';
const STARTED_AT = '2026-08-12T00:00:10.000Z';
const SETTLED_AT = '2026-08-12T00:00:20.000Z';
const RECONCILED_SETTLED_AT = '2026-08-12T00:00:40.000Z';

/**
 * Copy of the authority-file preparation fixture with two deliberate
 * differences: maxAttemptedSendsPerWindow is 8 (every test here STARTs at
 * least one attempt, several tests START more than one in a single store,
 * and the budget is credential-wide), and the canonical provider request is
 * rebuilt per variant with its digests recomputed exactly as production
 * preparation does.
 */
const confirmedPreparationFixture = (
  seed = 100,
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
      maxAttemptedSendsPerWindow: 8,
      maxSendDelayMs: 60_000,
      allowOneDifferentAliasOverride: true,
    },
    runtimeAuthorization: {
      protocol: 'continuum.minds-task-runtime-authorization.v1',
      preparationId,
      actionId,
      requestSha256,
      servicePrincipalId: SERVICE_ID,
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

/** Per-variant preparation with the exact digests recomputed. */
const variantPreparationFixture = (
  seed: number,
  taskVariant: MindsTaskVariant,
  privateInput: CanonicalJsonObject,
  options: {
    readonly allowedMemoryIds?: readonly string[];
    readonly selectedMemoryBindings?: ConfirmedMindsTaskPreparation['selectedMemoryBindings'];
  } = {},
): ConfirmedMindsTaskPreparation => {
  const base = confirmedPreparationFixture(seed);
  const transportTask = transportTaskForVariant(taskVariant);
  const canonicalProviderRequest = {
    protocol: 'continuum.minds-task.v2' as const,
    task: transportTask,
    taskVariant,
    responseNonce: seed.toString(16).padStart(32, '0'),
    instruction: `Variant instruction ${String(seed)}`,
    allowedMemoryIds: [...(options.allowedMemoryIds ?? [])],
    privateInput,
    outputSchema: {},
    responseFormatExample: {},
  };
  const requestSha256 = sha256CanonicalJson(canonicalProviderRequest);
  return {
    ...base,
    transportTask,
    taskVariant,
    alias: `${`ctm-${seed.toString(16).padStart(20, '0')}`}-${transportTask}`,
    selectedMemoryBindings: options.selectedMemoryBindings ?? [],
    canonicalProviderRequest,
    payloadSha256: sha256CanonicalJson(privateInput),
    requestSha256,
    responseNonceSha256: `sha256:${sha256Utf8(canonicalProviderRequest.responseNonce)}`,
    runtimeAuthorization: {
      ...base.runtimeAuthorization,
      requestSha256,
    },
  };
};

const confirmedAuthorizationBundleFixture = (
  store: ContinuumSQLiteStore,
  preparation: ConfirmedMindsTaskPreparation,
  seed = 200,
): {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly actionEvents: readonly [ActionEvent, ActionEvent];
  readonly overrideEvent: null;
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: MindsTaskGateExecutionReference;
} => {
  const capabilityId = mindsCapabilityIdForVariant(preparation.taskVariant);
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
    evidenceMemoryIds: preparation.selectedMemoryBindings.map(
      ({ memoryId }) => memoryId,
    ),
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

type AuthorizationBundle = ReturnType<typeof confirmedAuthorizationBundleFixture>;

const confirmedMindsStartedBundleFixture = (
  preparation: ConfirmedMindsTaskPreparation,
  bundle: AuthorizationBundle,
  seed = 500,
  occurredAt = STARTED_AT,
): Parameters<ContinuumSQLiteStore['beginConfirmedMindsTaskAttempt']>[0] => {
  const started: ActionEvent = {
    protocol: 'continuum.action-event.v1',
    actionEventId: prefixedId('ace', seed),
    actionId: preparation.actionId,
    workspaceId: preparation.workspaceId,
    kind: 'started',
    capabilityId: bundle.executionInput.capabilityId,
    effectKey: bundle.executionInput.effectKey,
    attemptNumber: 1,
    request: null,
    settlement: null,
    adapterId: 'minds-secret-broker',
    proposalId: bundle.proposal.proposalId,
    actorPrincipalId: preparation.runtimeAuthorization.servicePrincipalId,
    occurredAt,
  };
  const interactionId = prefixedId('min', seed + 1);
  const historySnapshotBefore = {
    protocol: 'continuum.minds-history-snapshot.v1',
    capturedAt: occurredAt,
    rowCount: 0,
    fingerprintDigests: [] as string[],
    firstCursor: null,
    lastCursor: null,
    windowMayBeTruncated: false,
  } as const;
  const startedAudit = {
    interactionId,
    phase: 'STARTED',
    task: preparation.transportTask,
    workspaceId: preparation.workspaceId,
    replyFingerprint: null,
    createdAt: occurredAt,
    actionId: preparation.actionId,
    preparationId: preparation.preparationId,
    taskVariant: preparation.taskVariant,
    record: {
      protocol: 'continuum.minds-audit.v2',
      interactionId,
      phase: 'STARTED',
      task: preparation.transportTask,
      workspaceId: preparation.workspaceId,
      replyFingerprint: null,
      occurredAt,
      actionId: preparation.actionId,
      preparationId: preparation.preparationId,
      taskVariant: preparation.taskVariant,
      alias: preparation.alias,
      requestSha256: preparation.requestSha256,
      responseNonceSha256: preparation.responseNonceSha256,
      historySnapshotBefore,
      historySnapshotBeforeSha256: sha256CanonicalJson(historySnapshotBefore),
      replySha256: null,
      deliveryPath: 'none',
      cognitionBalanceBefore: 10,
      errorCode: null,
    },
  } as const;
  return { event: started, startedAudit };
};

type StartedBundle = ReturnType<typeof confirmedMindsStartedBundleFixture>;

const unknownMindsSettlementFixture = (
  preparation: ConfirmedMindsTaskPreparation,
  bundle: AuthorizationBundle,
  startedInput: StartedBundle,
  seed = 2_200,
  occurredAt = '2026-08-12T00:00:25.000Z',
  reconciled = false,
): {
  readonly event: ActionEvent;
  readonly audit: Parameters<ContinuumSQLiteStore['appendMindsAuditRecord']>[0];
} => ({
  event: {
    protocol: 'continuum.action-event.v1',
    actionEventId: prefixedId('ace', seed),
    actionId: preparation.actionId,
    workspaceId: preparation.workspaceId,
    kind: 'settled',
    capabilityId: bundle.executionInput.capabilityId,
    effectKey: bundle.executionInput.effectKey,
    attemptNumber: 1,
    request: null,
    settlement: {
      outcome: 'completion_unknown',
      detail: 'Minds Provider delivery remains unknown.',
      observationId: null,
      reconciled,
    },
    adapterId: 'minds-secret-broker',
    proposalId: bundle.proposal.proposalId,
    actorPrincipalId: preparation.runtimeAuthorization.servicePrincipalId,
    occurredAt,
  },
  audit: {
    interactionId: startedInput.startedAudit.interactionId,
    phase: 'COMPLETION_UNKNOWN',
    task: preparation.transportTask,
    workspaceId: preparation.workspaceId,
    replyFingerprint: null,
    createdAt: occurredAt,
    actionId: preparation.actionId,
    preparationId: preparation.preparationId,
    taskVariant: preparation.taskVariant,
    record: {
      protocol: 'continuum.minds-audit.v2',
      interactionId: startedInput.startedAudit.interactionId,
      actionId: preparation.actionId,
      preparationId: preparation.preparationId,
      phase: 'COMPLETION_UNKNOWN',
      task: preparation.transportTask,
      taskVariant: preparation.taskVariant,
      workspaceId: preparation.workspaceId,
      alias: preparation.alias,
      requestSha256: preparation.requestSha256,
      responseNonceSha256: preparation.responseNonceSha256,
      historySnapshotBefore: null,
      historySnapshotBeforeSha256: (
        startedInput.startedAudit.record as Record<string, JsonValue>
      )['historySnapshotBeforeSha256'] as JsonValue,
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: null,
      cognitionBalanceBefore: 10,
      errorCode: 'MESSAGE_SEND_OUTCOME_UNKNOWN',
      occurredAt,
    },
  },
});

const reconcilingMindsEventFixture = (
  preparation: ConfirmedMindsTaskPreparation,
  bundle: AuthorizationBundle,
  seed = 2_210,
  occurredAt = '2026-08-12T00:00:30.000Z',
): ActionEvent => ({
  protocol: 'continuum.action-event.v1',
  actionEventId: prefixedId('ace', seed),
  actionId: preparation.actionId,
  workspaceId: preparation.workspaceId,
  kind: 'reconciling',
  capabilityId: bundle.executionInput.capabilityId,
  effectKey: bundle.executionInput.effectKey,
  attemptNumber: 1,
  request: null,
  settlement: null,
  adapterId: 'minds-secret-broker',
  proposalId: bundle.proposal.proposalId,
  actorPrincipalId: preparation.runtimeAuthorization.servicePrincipalId,
  occurredAt,
});

/** Authorize + STARTED in one call; returns the started input for later. */
const authorizeAndStart = (
  store: ContinuumSQLiteStore,
  preparation: ConfirmedMindsTaskPreparation,
  bundleSeed: number,
  startedSeed: number,
): { readonly bundle: AuthorizationBundle; readonly started: StartedBundle } => {
  const bundle = confirmedAuthorizationBundleFixture(store, preparation, bundleSeed);
  expect(
    store.commitConfirmedMindsTaskAuthorization(bundle).disposition,
  ).toBe('committed');
  const started = confirmedMindsStartedBundleFixture(
    preparation,
    bundle,
    startedSeed,
  );
  expect(store.beginConfirmedMindsTaskAttempt(started).disposition).toBe(
    'committed',
  );
  return { bundle, started };
};

const replyDigests = (
  label: string,
): { readonly replySha256: string; readonly replyFingerprint: string } => ({
  replySha256: `sha256:${sha256Utf8(`reply-${label}`)}`,
  replyFingerprint: `sha256:${sha256Utf8(`fingerprint-${label}`)}`,
});

/** Success-settlement bundle mirroring the controller's runtime builders. */
const recoveryCandidateFixture = (
  store: ContinuumSQLiteStore,
  preparation: ConfirmedMindsTaskPreparation,
  bundle: AuthorizationBundle,
  startedInput: StartedBundle,
  options: {
    readonly seed: number;
    readonly result: JsonValue;
    readonly occurredAt?: string;
    readonly reconciled?: boolean;
    readonly replyLabel?: string;
  },
): {
  readonly input: CommitMindsTaskRecoveryCandidateStoreInput;
  readonly settledEvent: ActionEvent;
  readonly replySha256: string;
  readonly replyFingerprint: string;
} => {
  const occurredAt = options.occurredAt ?? SETTLED_AT;
  const reconciled = options.reconciled ?? false;
  const { replySha256, replyFingerprint } = replyDigests(
    options.replyLabel ?? String(options.seed),
  );
  const observationId = prefixedId('obs', options.seed + 1);
  const interactionId = startedInput.startedAudit.interactionId;
  const settledEvent: ActionEvent = {
    protocol: 'continuum.action-event.v1',
    actionEventId: prefixedId('ace', options.seed),
    actionId: preparation.actionId,
    workspaceId: preparation.workspaceId,
    kind: 'settled',
    capabilityId: bundle.executionInput.capabilityId,
    effectKey: bundle.executionInput.effectKey,
    attemptNumber: 1,
    request: null,
    settlement: {
      outcome: 'succeeded',
      detail: 'A nonce-bound reply was recovered and validated.',
      observationId,
      reconciled,
    },
    adapterId: 'minds-secret-broker',
    proposalId: bundle.proposal.proposalId,
    actorPrincipalId: preparation.runtimeAuthorization.servicePrincipalId,
    occurredAt,
  };
  const observation = {
    protocol: 'continuum.outcome-observation.v1',
    observationId,
    actionId: preparation.actionId,
    workspaceId: preparation.workspaceId,
    method: 'reconciliation_read',
    adapterId: 'minds-secret-broker',
    matchesExpected: true,
    expectedSha256: null,
    observedSha256: replySha256,
    observedSummary:
      `a nonce-bound ${preparation.taskVariant} reply was recovered and ` +
      'validated against the confirmed Preparation',
    detail: null,
    observedAt: occurredAt,
  };
  const startedRecord = startedInput.startedAudit.record as Record<
    string,
    JsonValue
  >;
  const completedAudit = {
    interactionId,
    phase: 'COMPLETED' as const,
    task: preparation.transportTask,
    workspaceId: preparation.workspaceId,
    replyFingerprint,
    createdAt: occurredAt,
    actionId: preparation.actionId,
    preparationId: preparation.preparationId,
    taskVariant: preparation.taskVariant,
    record: {
      protocol: 'continuum.minds-audit.v2',
      interactionId,
      actionId: preparation.actionId,
      preparationId: preparation.preparationId,
      phase: 'COMPLETED',
      task: preparation.transportTask,
      taskVariant: preparation.taskVariant,
      workspaceId: preparation.workspaceId,
      alias: preparation.alias,
      requestSha256: preparation.requestSha256,
      responseNonceSha256: preparation.responseNonceSha256,
      historySnapshotBefore: null,
      historySnapshotBeforeSha256: startedRecord[
        'historySnapshotBeforeSha256'
      ] as JsonValue,
      replySha256,
      replyFingerprint,
      deliveryPath: 'history_recovery',
      cognitionBalanceBefore: 10,
      errorCode: null,
      occurredAt,
    } as unknown as JsonValue,
  };
  const projection = store.getMindsTaskProjection(
    preparation.workspaceId,
    preparation.actionId,
  );
  if (projection === null) throw new Error('expected a task projection');
  const input: CommitMindsTaskRecoveryCandidateStoreInput = {
    task: {
      projection,
      authorizationProposalId: bundle.proposal.proposalId,
      interactionId,
      startedAudit: startedInput.startedAudit.record,
    },
    result: options.result,
    replySha256,
    replyFingerprint,
    completedAudit,
    settledEvent,
    observation,
    recoveredAt: occurredAt,
  };
  return { input, settledEvent, replySha256, replyFingerprint };
};

/** Deterministic-invalid settlement bundle (settled_failed + FAILED audit). */
const recoveryInvalidFixture = (
  store: ContinuumSQLiteStore,
  preparation: ConfirmedMindsTaskPreparation,
  bundle: AuthorizationBundle,
  startedInput: StartedBundle,
  options: {
    readonly seed: number;
    readonly occurredAt?: string;
    readonly reconciled?: boolean;
    readonly errorCode?: string;
  },
): {
  readonly input: CommitMindsTaskRecoveryInvalidStoreInput;
  readonly settledEvent: ActionEvent;
} => {
  const occurredAt = options.occurredAt ?? SETTLED_AT;
  const reconciled = options.reconciled ?? false;
  const errorCode = options.errorCode ?? 'REPLY_SCHEMA_INVALID';
  const { replySha256, replyFingerprint } = replyDigests(String(options.seed));
  const interactionId = startedInput.startedAudit.interactionId;
  const settledEvent: ActionEvent = {
    protocol: 'continuum.action-event.v1',
    actionEventId: prefixedId('ace', options.seed),
    actionId: preparation.actionId,
    workspaceId: preparation.workspaceId,
    kind: 'settled',
    capabilityId: bundle.executionInput.capabilityId,
    effectKey: bundle.executionInput.effectKey,
    attemptNumber: 1,
    request: null,
    settlement: {
      outcome: 'failed',
      detail: 'The recovered reply deterministically violates the protocol.',
      observationId: null,
      reconciled,
    },
    adapterId: 'minds-secret-broker',
    proposalId: bundle.proposal.proposalId,
    actorPrincipalId: preparation.runtimeAuthorization.servicePrincipalId,
    occurredAt,
  };
  const startedRecord = startedInput.startedAudit.record as Record<
    string,
    JsonValue
  >;
  // Lineage decides the interaction-audit phase: FAILED from `started`,
  // COMPLETED (with the invalid reply's digests, errorCode null) from
  // `reconciling`, because COMPLETION_UNKNOWN admits no later FAILED.
  const terminalPhase = reconciled ? ('COMPLETED' as const) : ('FAILED' as const);
  const failedAudit = {
    interactionId,
    phase: terminalPhase,
    task: preparation.transportTask,
    workspaceId: preparation.workspaceId,
    replyFingerprint: reconciled ? replyFingerprint : null,
    createdAt: occurredAt,
    actionId: preparation.actionId,
    preparationId: preparation.preparationId,
    taskVariant: preparation.taskVariant,
    record: {
      protocol: 'continuum.minds-audit.v2',
      interactionId,
      actionId: preparation.actionId,
      preparationId: preparation.preparationId,
      phase: terminalPhase,
      task: preparation.transportTask,
      taskVariant: preparation.taskVariant,
      workspaceId: preparation.workspaceId,
      alias: preparation.alias,
      requestSha256: preparation.requestSha256,
      responseNonceSha256: preparation.responseNonceSha256,
      historySnapshotBefore: null,
      historySnapshotBeforeSha256: startedRecord[
        'historySnapshotBeforeSha256'
      ] as JsonValue,
      replySha256: reconciled ? replySha256 : null,
      replyFingerprint: reconciled ? replyFingerprint : null,
      deliveryPath: reconciled ? 'history_recovery' : null,
      cognitionBalanceBefore: 10,
      errorCode: reconciled ? null : errorCode,
      occurredAt,
    } as unknown as JsonValue,
  };
  const projection = store.getMindsTaskProjection(
    preparation.workspaceId,
    preparation.actionId,
  );
  if (projection === null) throw new Error('expected a task projection');
  const input: CommitMindsTaskRecoveryInvalidStoreInput = {
    task: {
      projection,
      authorizationProposalId: bundle.proposal.proposalId,
      interactionId,
      startedAudit: startedInput.startedAudit.record,
    },
    replySha256,
    replyFingerprint,
    failedAudit,
    settledEvent,
    recoveredAt: occurredAt,
  };
  return { input, settledEvent };
};

// --------------------------------------------------------------------------
// Variant result payloads (shapes follow mindsTaskResultSchemaFor).
// --------------------------------------------------------------------------

const conflictExplanationResult = (): JsonValue => ({
  protocol: 'continuum.conflict-explanation.v1',
  summary: 'Both memories can stand: one is a scoped exception.',
  interpretation: 'LOCAL_EXCEPTION',
  usedMemoryIds: [prefixedId('mem', 61), prefixedId('mem', 62)],
  uncertainty: 'partial',
});

const operatorMessageResult = (): JsonValue => ({
  protocol: 'continuum.operator-message-reply.v1',
  text: 'Understood; the operator message was received and considered.',
});

const commitmentDraftResult = (): JsonValue => ({
  protocol: 'continuum.follow-up-draft.v1',
  text: 'Draft: follow up on the open commitment tomorrow morning.',
  basedOnMemoryIds: [prefixedId('mem', 63)],
  proposedAt: CREATED_AT,
  rationale: null,
});

const nativeRecallProbeResult = (): JsonValue => ({
  protocol: 'continuum.native-recall-probe-result.v1',
  observedText: 'The Mind reports no confident recollection of this topic.',
  abstained: true,
});

const GROUNDED_NONCE = '00ff00ff00ff00ff';
const GROUNDED_MEMORY_ID = prefixedId('mem', 64);

const groundedContextPrivateInput = (): CanonicalJsonObject => ({
  protocol: 'continuum.grounded-context.v1',
  workspaceId: WORKSPACE_ID,
  contextNonce: GROUNDED_NONCE,
  question: 'What visual direction did we commit to?',
  scopePath: '/',
  activeMemories: [
    {
      memoryId: GROUNDED_MEMORY_ID,
      version: 2,
      type: 'decision',
      canonicalClaim: 'Use warm analogue film texture',
      scopePath: '/',
      memoryDigest: DIGEST,
      sourceEventIds: [prefixedId('src', 65)],
    },
  ],
  unresolvedConflicts: [],
  prohibitedMemoryIds: [],
});

const groundedAnswerResult = (): JsonValue => ({
  protocol: 'continuum.grounded-answer.v1',
  contextNonce: GROUNDED_NONCE,
  answer: 'We committed to the warm analogue film texture direction.',
  usedMemoryIds: [GROUNDED_MEMORY_ID],
  uncertainty: 'none',
  unsupportedClaims: [],
});

const CAPTURE_QUOTE = 'we will use warm analogue film texture';
const CAPTURE_RAW_TEXT = `Meeting note: ${CAPTURE_QUOTE}.`;

const captureSourceFixture = (sourceSeed: number): SourceEvent => ({
  protocol: 'continuum.source-event.v1',
  sourceEventId: prefixedId('src', sourceSeed),
  workspaceId: WORKSPACE_ID,
  sourceType: 'meeting',
  authorId: USER_ID,
  rawText: CAPTURE_RAW_TEXT,
  rawTextSha256: `sha256:${sha256Utf8(CAPTURE_RAW_TEXT)}`,
  occurredAt: CREATED_AT,
  createdAt: CREATED_AT,
});

const appendCaptureSource = (
  store: ContinuumSQLiteStore,
  source: SourceEvent,
  eventSeed: number,
): void => {
  const input: AppendDomainEventInput = {
    workspaceId: source.workspaceId,
    eventId: prefixedId('evt', eventSeed),
    operationId: prefixedId('op', eventSeed),
    actorId: USER_ID,
    eventType: 'SOURCE_CAPTURED',
    createdAt: CREATED_AT,
    payload: { source },
  };
  store.appendDomainEvent(input);
};

const memoryProposalResult = (sourceEventId: string): JsonValue => ({
  protocol: 'continuum.memory.v1',
  sourceEventId,
  candidates: [
    {
      type: 'decision',
      subject: 'visual style',
      canonicalClaim: 'Use warm analogue film texture',
      conflictKey: 'visual.primary_style',
      scopePath: '/',
      epistemicMode: 'observed',
      quote: CAPTURE_QUOTE,
      startOffset: CAPTURE_RAW_TEXT.indexOf(CAPTURE_QUOTE),
      endOffset: CAPTURE_RAW_TEXT.indexOf(CAPTURE_QUOTE) + CAPTURE_QUOTE.length,
      offsetUnit: 'utf16_code_unit',
      rationale: null,
    },
  ],
});

const TRUST_LENS_CANDIDATE_ID = 'demo.candidate-app';
const TRUST_LENS_FINGERPRINT = `sha256:${sha256Utf8('candidate-surface')}`;

const trustLensPrivateInput = (): CanonicalJsonObject => ({
  candidateKind: 'app',
  candidateId: TRUST_LENS_CANDIDATE_ID,
  candidateFingerprint: TRUST_LENS_FINGERPRINT,
  publicEvidence: { observedSurfaces: ['network.fetch', 'filesystem.read'] },
});

const trustLensExplanationResult = (): JsonValue => ({
  protocol: 'continuum.personal-trust-lens-explanation.v1',
  candidateId: TRUST_LENS_CANDIDATE_ID,
  candidateFingerprint: TRUST_LENS_FINGERPRINT,
  summary: 'The candidate exposes a material but bounded capability surface.',
  fit: 'conditional_fit',
  recommendation: 'equip_only_with_conditions',
  benefits: [],
  concerns: [],
  conditions: [],
  unknowns: [],
  uncertainty: 'partial',
  boundary:
    'This explanation does not alter the deterministic Candidate Capability Report or make an equip decision.',
});

const DRIFT_MEMORY_ID = prefixedId('mem', 66);

const creationPrivateInput = (): CanonicalJsonObject => ({
  taskInput: {
    brief: 'Continue the warm analogue direction into the poster series.',
    scopePath: '/',
  },
  selectedMemories: [],
});

/**
 * Minimal sanctioned active-memory chain (ported from sqlite-store.test.ts):
 * SOURCE_CAPTURED → MEMORY_PROPOSED → EVIDENCE_BOUND →
 * MEMORY_SUBMITTED_FOR_REVIEW → MEMORY_APPROVED, all through the real
 * append-only journal so the projection and authority head are genuine.
 */
const seedActiveMemoryFixture = (store: ContinuumSQLiteStore): MemoryRecord => {
  const eventSeed = 9_500;
  const quote = 'we will continue the warm analogue direction';
  const rawText = `Planning note: ${quote}.`;
  const startOffset = rawText.indexOf(quote);
  const source: SourceEvent = {
    protocol: 'continuum.source-event.v1',
    sourceEventId: prefixedId('src', 9_400),
    workspaceId: WORKSPACE_ID,
    sourceType: 'meeting',
    authorId: USER_ID,
    rawText,
    rawTextSha256: `sha256:${sha256Utf8(rawText)}`,
    occurredAt: CREATED_AT,
    createdAt: CREATED_AT,
  };
  const candidate: MemoryCandidate = {
    type: 'decision',
    subject: 'visual style continuation',
    canonicalClaim: 'Continue the warm analogue direction',
    conflictKey: 'visual.continuation_style',
    scopePath: '/',
    epistemicMode: 'observed',
    quote,
    startOffset,
    endOffset: startOffset + quote.length,
    offsetUnit: 'utf16_code_unit',
    rationale: null,
    modelConfidence: 1,
  };
  const proposed = materializeProposal({
    memoryId: prefixedId('mem', 9_450),
    workspaceId: WORKSPACE_ID,
    candidate,
    createdAt: CREATED_AT,
  });
  const append = (
    offset: number,
    eventType: AppendDomainEventInput['eventType'],
    payload: unknown,
    actorId = prefixedId('svc', 2),
  ): void => {
    store.appendDomainEvent({
      workspaceId: WORKSPACE_ID,
      eventId: prefixedId('evt', eventSeed + offset),
      operationId: prefixedId('op', eventSeed + offset),
      actorId,
      eventType,
      createdAt: CREATED_AT,
      payload,
    });
  };
  append(0, 'SOURCE_CAPTURED', { source }, USER_ID);
  append(1, 'MEMORY_PROPOSED', {
    sourceEventId: source.sourceEventId,
    memory: proposed,
  });
  const bound = bindEvidenceToMemory(proposed, source, candidate, {
    memoryId: proposed.memoryId,
    expectedVersion: proposed.version,
    fromStatus: proposed.status,
    toStatus: 'evidence_bound',
    actor: { kind: 'controller', actorId: prefixedId('svc', 2) },
    occurredAt: CREATED_AT,
    supersededBy: null,
  });
  append(2, 'EVIDENCE_BOUND', { memory: bound.memory, binding: bound.binding });
  const pending = transitionMemory(bound.memory, {
    memoryId: bound.memory.memoryId,
    expectedVersion: bound.memory.version,
    fromStatus: bound.memory.status,
    toStatus: 'pending_review',
    actor: { kind: 'controller', actorId: prefixedId('svc', 2) },
    occurredAt: CREATED_AT,
    supersededBy: null,
  });
  append(3, 'MEMORY_SUBMITTED_FOR_REVIEW', { memory: pending });
  const approved = transitionMemory(pending, {
    memoryId: pending.memoryId,
    expectedVersion: pending.version,
    fromStatus: pending.status,
    toStatus: 'active',
    actor: { kind: 'human', actorId: USER_ID },
    occurredAt: CREATED_AT,
    supersededBy: null,
  });
  const decision: HumanApprovalDecision = {
    protocol: 'continuum.human-approval.v1',
    memoryId: approved.memoryId,
    expectedVersion: pending.version,
    decision: 'APPROVE',
    decidedBy: USER_ID,
    decidedAt: CREATED_AT,
    rationale: 'Explicit human approval in the Continuum review gate.',
  };
  append(4, 'MEMORY_APPROVED', { memory: approved, decision }, USER_ID);
  return approved;
};

const simulationListResult = (citedMemoryIds: readonly string[]): JsonValue => ({
  protocol: 'continuum.simulation-list.v1',
  concepts: [0, 1, 2].map((index) => ({
    protocol: 'continuum.simulation-proposal.v1',
    title: `Concept ${String(index + 1)}`,
    description: 'A poster concept continuing the confirmed direction.',
    respectsMemoryIds: index === 0 ? [...citedMemoryIds] : [],
    challengesMemoryIds: [],
    constraintWarnings: [],
    simulation: true,
  })),
});

// --------------------------------------------------------------------------
// Read-only row helpers (only where no public read API exists).
// --------------------------------------------------------------------------

const terminalEnqueueRow = (
  databasePath: string,
  actionId: string,
): {
  readonly notificationEventId: string;
  readonly sourceEventId: string;
  readonly channel: string;
} => {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const rows = database
      .prepare(
        `SELECT notification_event_id, source_event_id, channel
         FROM minds_task_notification_events
         WHERE action_id = ? AND event_kind = 'terminal_enqueued'
         ORDER BY notification_sequence`,
      )
      .all(actionId) as {
      notification_event_id: string;
      source_event_id: string;
      channel: string;
    }[];
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    return {
      notificationEventId: row.notification_event_id,
      sourceEventId: row.source_event_id,
      channel: row.channel,
    };
  } finally {
    database.close();
  }
};

const countRowsForAction = (
  databasePath: string,
  table:
    | 'minds_operational_results'
    | 'minds_task_notification_events'
    | 'outcome_observations',
  actionId: string,
): number => {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const row = database
      .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE action_id = ?`)
      .get(actionId) as { n: number };
    return row.n;
  } finally {
    database.close();
  }
};

const trustLensRow = (
  databasePath: string,
  workspaceId: string,
  requestId: string,
): { readonly count: number; readonly record: Record<string, unknown> | null } => {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const rows = database
      .prepare(
        `SELECT record_json FROM trust_lens_explanations
         WHERE workspace_id = ? AND request_id = ?`,
      )
      .all(workspaceId, requestId) as { record_json: string }[];
    return {
      count: rows.length,
      record:
        rows.length === 1
          ? (JSON.parse(rows[0]!.record_json) as Record<string, unknown>)
          : null,
    };
  } finally {
    database.close();
  }
};

const auditsFor = (
  store: ContinuumSQLiteStore,
  preparation: ConfirmedMindsTaskPreparation,
): readonly Record<string, JsonValue>[] =>
  store.listMindsAuditRecordsForAction(
    preparation.workspaceId,
    preparation.actionId,
  ) as readonly Record<string, JsonValue>[];

const projectionOf = (
  store: ContinuumSQLiteStore,
  preparation: ConfirmedMindsTaskPreparation,
): NonNullable<ReturnType<ContinuumSQLiteStore['getMindsTaskProjection']>> => {
  const projection = store.getMindsTaskProjection(
    preparation.workspaceId,
    preparation.actionId,
  );
  if (projection === null) throw new Error('expected a task projection');
  return projection;
};

describe('Schema 14 Minds task settlement finalizers', () => {
  it('settles a grounded recall candidate end-to-end with an idempotent replay and a causal terminal notification', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = variantPreparationFixture(
      3_000,
      'conversation.grounded_recall',
      groundedContextPrivateInput(),
    );
    const { bundle, started } = authorizeAndStart(store, preparation, 3_100, 3_200);

    const candidate = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 3_300,
      result: groundedAnswerResult(),
    });
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('committed');

    const settled = projectionOf(store, preparation);
    expect(settled).toMatchObject({
      actionState: 'settled_succeeded',
      recoveryAutomation: 'terminal',
      paused: false,
      unread: true,
    });
    expect(settled.latestAudit).toMatchObject({
      phase: 'COMPLETED',
      replySha256: candidate.replySha256,
      replyFingerprint: candidate.replyFingerprint,
      errorCode: null,
    });

    const stored = store.getGroundedReceiptByRequestId(preparation.requestId);
    expect(stored).not.toBeNull();
    expect(stored!.receipt).toMatchObject({
      requestId: preparation.requestId,
      workspaceId: preparation.workspaceId,
      contextNonce: GROUNDED_NONCE,
      contextSha256: preparation.payloadSha256,
      answerOrigin: 'mind',
      interactionId: started.startedAudit.interactionId,
      replyFingerprint: candidate.replyFingerprint,
      createdAt: candidate.settledEvent.occurredAt,
    });
    expect(stored!.answer).toEqual(groundedAnswerResult());

    // The owner's read-back. This assertion block used to read
    // `resultRef: null`, which pinned the defect instead of the requirement:
    // grounded recall settles into grounded_receipts, the reader decides from
    // resultRef whether a read-back exists at all, and nothing in the product
    // ever selected answer_json — so a paid answer sitting in the database was
    // reported to the owner as "no result".
    expect(settled.resultRef).toEqual({
      kind: 'grounded_answer',
      id: stored!.receipt.receiptId,
    });
    const readBack = store.getMindsTaskGroundedResultByActionId(
      preparation.workspaceId,
      preparation.actionId,
    );
    expect(readBack).not.toBeNull();
    expect(readBack!.record).toMatchObject({
      protocol: 'continuum.minds-task-grounded-result-view.v1',
      resultId: stored!.receipt.receiptId,
      actionId: preparation.actionId,
      taskVariant: 'conversation.grounded_recall',
      resultKind: 'grounded_answer',
      authorityEffect: 'none',
      interactionId: started.startedAudit.interactionId,
      answerOrigin: 'mind',
    });
    // The bytes handed back are the stored answer verbatim, not a summary.
    expect(readBack!.record.result).toEqual(groundedAnswerResult());
    // The operational path stays empty for this variant: the two readers are
    // disjoint, so the route's fallback can never double-answer.
    expect(
      store.getMindsOperationalResultByActionId(
        preparation.workspaceId,
        preparation.actionId,
      ),
    ).toBeNull();

    // Terminal notification causality: the enqueue cites the settled event.
    const enqueue = terminalEnqueueRow(databasePath, preparation.actionId);
    expect(enqueue.sourceEventId).toBe(candidate.settledEvent.actionEventId);
    expect(enqueue.channel).toBe('inbox');

    // Byte-identical replay writes nothing new.
    const vectorAfterCommit = settled.revisionVector;
    const auditsAfterCommit = auditsFor(store, preparation);
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('already_committed');
    const replayed = projectionOf(store, preparation);
    expect(replayed.revisionVector).toEqual(vectorAfterCommit);
    expect(auditsFor(store, preparation)).toEqual(auditsAfterCommit);
    expect(
      countRowsForAction(databasePath, 'outcome_observations', preparation.actionId),
    ).toBe(1);

    // The owner read flow accepts the terminal enqueue and clears unread.
    expect(
      store.commitMindsTaskNotificationRead({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: USER_ID,
        occurredAt: '2026-08-12T00:01:05.000Z',
        enqueuedNotificationEventIds: [enqueue.notificationEventId],
      }).disposition,
    ).toBe('committed');
    expect(projectionOf(store, preparation).unread).toBe(false);

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
    expect(projectionOf(reopened, preparation).actionState).toBe(
      'settled_succeeded',
    );
    expect(
      reopened.getGroundedReceiptByRequestId(preparation.requestId),
    ).toEqual(stored);
    // Restart is where a read path that only existed in memory would vanish:
    // the read-back is rebuilt from the reopened database, not carried over.
    expect(projectionOf(reopened, preparation).resultRef).toEqual({
      kind: 'grounded_answer',
      id: stored!.receipt.receiptId,
    });
    expect(
      reopened.getMindsTaskGroundedResultByActionId(
        preparation.workspaceId,
        preparation.actionId,
      ),
    ).toEqual(readBack);
  });

  it('settles a reconciled candidate whose settlement carries reconciled: true', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(3_400);
    const { bundle, started } = authorizeAndStart(store, preparation, 3_500, 3_600);

    const unknown = unknownMindsSettlementFixture(preparation, bundle, started, 3_700);
    expect(
      store.commitInitialMindsTaskUnknown({
        actionId: preparation.actionId,
        interactionId: started.startedAudit.interactionId,
        unknownSettlementEvent: unknown.event,
        unknownAudit: unknown.audit,
      }).disposition,
    ).toBe('committed');
    expect(
      store.beginMindsTaskReconciliation({
        actionId: preparation.actionId,
        reconcilingEvent: reconcilingMindsEventFixture(preparation, bundle, 3_710),
      }).disposition,
    ).toBe('committed');
    expect(projectionOf(store, preparation).actionState).toBe('reconciling');

    // A non-reconciled settlement is a lineage lie and must not commit.
    const lying = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 3_720,
      result: conflictExplanationResult(),
      occurredAt: RECONCILED_SETTLED_AT,
      reconciled: false,
    });
    expect(() => store.commitMindsTaskRecoveryCandidate(lying.input)).toThrow(
      /misstates its reconciliation lineage/u,
    );
    expect(projectionOf(store, preparation).actionState).toBe('reconciling');

    const candidate = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 3_730,
      result: conflictExplanationResult(),
      occurredAt: RECONCILED_SETTLED_AT,
      reconciled: true,
    });
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('committed');
    const settled = projectionOf(store, preparation);
    expect(settled.actionState).toBe('settled_succeeded');
    expect(settled.resultRef).toMatchObject({ kind: 'non_authoritative_output' });
    expect(store.claimNextMindsTask()).toEqual({ disposition: 'none' });
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('already_committed');

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
    expect(projectionOf(reopened, preparation).resultRef).toMatchObject({
      kind: 'non_authoritative_output',
    });
  });

  it('commits the deterministic-invalid finalizer with zero domain writes and replays it', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(3_800);
    const { bundle, started } = authorizeAndStart(store, preparation, 3_900, 4_000);

    const invalid = recoveryInvalidFixture(store, preparation, bundle, started, {
      seed: 4_100,
      errorCode: 'REPLY_SCHEMA_INVALID',
    });
    expect(
      store.commitMindsTaskRecoveryInvalid(invalid.input).disposition,
    ).toBe('committed');

    const settled = projectionOf(store, preparation);
    expect(settled).toMatchObject({
      actionState: 'settled_failed',
      recoveryAutomation: 'terminal',
      unread: true,
      resultRef: null,
    });
    const failedAudit = auditsFor(store, preparation).find(
      (record) => record['phase'] === 'FAILED',
    );
    expect(failedAudit).toMatchObject({
      errorCode: 'REPLY_SCHEMA_INVALID',
      replySha256: null,
      replyFingerprint: null,
    });
    // No observation, no domain result — only the failure notification.
    expect(
      countRowsForAction(databasePath, 'outcome_observations', preparation.actionId),
    ).toBe(0);
    expect(
      countRowsForAction(
        databasePath,
        'minds_operational_results',
        preparation.actionId,
      ),
    ).toBe(0);
    const enqueue = terminalEnqueueRow(databasePath, preparation.actionId);
    expect(enqueue.sourceEventId).toBe(invalid.settledEvent.actionEventId);

    const vector = settled.revisionVector;
    expect(
      store.commitMindsTaskRecoveryInvalid(invalid.input).disposition,
    ).toBe('already_committed');
    expect(projectionOf(store, preparation).revisionVector).toEqual(vector);

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
    expect(projectionOf(reopened, preparation).actionState).toBe('settled_failed');
  });

  it('writes exactly one validated extraction for a capture settlement bound to the confirmed source', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const source = captureSourceFixture(4_200);
    appendCaptureSource(store, source, 4_210);
    const preparation = variantPreparationFixture(
      4_300,
      'capture.memory_extraction',
      { taskInput: { sourceEventId: source.sourceEventId } },
    );
    const { bundle, started } = authorizeAndStart(store, preparation, 4_400, 4_500);

    const candidate = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 4_600,
      result: memoryProposalResult(source.sourceEventId),
    });
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('committed');

    const extraction = store.getValidatedExtraction(source.sourceEventId);
    expect(extraction).not.toBeNull();
    expect(extraction).toMatchObject({
      sourceEventId: source.sourceEventId,
      workspaceId: preparation.workspaceId,
      replyFingerprint: candidate.replyFingerprint,
      proposal: memoryProposalResult(source.sourceEventId),
    });
    expect(extraction!.receipt).toMatchObject({
      protocol: 'continuum.minds-invocation-receipt.v1',
      task: 'capture',
      alias: preparation.alias,
      replySha256: candidate.replySha256,
      replyFingerprint: candidate.replyFingerprint,
      deliveryPath: 'history_recovery',
      completedAt: candidate.settledEvent.occurredAt,
    });
    expect(projectionOf(store, preparation).resultRef).toBeNull();

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
    expect(reopened.getValidatedExtraction(source.sourceEventId)).toEqual(
      extraction,
    );
  });

  it('routes operator-message, commitment-draft, and native-recall settlements to exactly one operational result row', () => {
    const cases = [
      ['followup.operator_message', operatorMessageResult()],
      ['followup.commitment_draft', commitmentDraftResult()],
      ['probe.native_recall', nativeRecallProbeResult()],
    ] as const satisfies readonly (readonly [MindsTaskVariant, JsonValue])[];
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const settledActions: string[] = [];
    for (const [index, [variant, result]] of cases.entries()) {
      const seed = 5_000 + index * 400;
      const preparation = variantPreparationFixture(seed, variant, {
        taskInput: { note: `bounded private payload ${String(index)}` },
      });
      const { bundle, started } = authorizeAndStart(
        store,
        preparation,
        seed + 100,
        seed + 200,
      );
      const candidate = recoveryCandidateFixture(
        store,
        preparation,
        bundle,
        started,
        { seed: seed + 300, result },
      );
      expect(
        store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
      ).toBe('committed');
      const settled = projectionOf(store, preparation);
      expect(settled.actionState).toBe('settled_succeeded');
      expect(settled.resultRef).toMatchObject({
        kind: 'non_authoritative_output',
      });
      expect(
        countRowsForAction(
          databasePath,
          'minds_operational_results',
          preparation.actionId,
        ),
      ).toBe(1);
      // A resultRef only proves a result exists. This is the owner's read
      // path for the bytes they actually paid for.
      expect(
        store.getMindsOperationalResultByActionId(
          WORKSPACE_ID,
          preparation.actionId,
        )?.record,
      ).toMatchObject({
        actionId: preparation.actionId,
        taskVariant: variant,
        resultKind: 'non_authoritative_output',
        authorityEffect: 'none',
        result,
      });
      settledActions.push(preparation.actionId);
    }

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
    for (const actionId of settledActions) {
      expect(
        reopened.getMindsTaskProjection(WORKSPACE_ID, actionId)?.actionState,
      ).toBe('settled_succeeded');
      expect(
        reopened.getMindsOperationalResultByActionId(WORKSPACE_ID, actionId)
          ?.record.result,
      ).toBeDefined();
    }
  });

  it('settles a trust lens task as a v2 record readable by both read APIs', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = variantPreparationFixture(
      6_000,
      'explanation.personal_trust_lens',
      trustLensPrivateInput(),
    );
    const { bundle, started } = authorizeAndStart(store, preparation, 6_100, 6_200);
    const candidate = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 6_300,
      result: trustLensExplanationResult(),
    });
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('committed');
    const row = trustLensRow(databasePath, preparation.workspaceId, preparation.requestId);
    expect(row.count).toBe(1);
    expect(row.record?.['protocol']).toBe(
      'continuum.personal-trust-lens-record.v2',
    );
    const listed = store.listPersonalTrustLensExplanations(preparation.workspaceId);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.record.protocol).toBe(
      'continuum.personal-trust-lens-record.v2',
    );
    expect(
      store.getPersonalTrustLensExplanationByRequestId(
        preparation.workspaceId,
        preparation.requestId,
      ),
    ).not.toBeNull();
    store.close();
    const reopened = openStore(databasePath, { inspectOnly: true });
    if (reopened.status().issues.length > 0) {
      console.log('REOPEN-ISSUES', JSON.stringify(reopened.status().issues));
    }
    expect(reopened.status().mode).toBe('INSPECTION');
    expect(reopened.status().issues).toHaveLength(0);
  });

  it('settles undrifted creation into a mind-provider simulation record', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = variantPreparationFixture(
      6_500,
      'creation.continue_work',
      creationPrivateInput(),
    );
    const { bundle, started } = authorizeAndStart(store, preparation, 6_600, 6_700);
    const candidate = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 6_800,
      result: simulationListResult([]),
    });
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('committed');
    const simulation = store.getSimulationByRequestId(
      preparation.workspaceId,
      preparation.requestId,
    );
    expect(simulation?.record.provider).toBe('mind');
    expect(simulation?.record.interactionId).toBe(
      started.startedAudit.interactionId,
    );
    expect(projectionOf(store, preparation).resultRef).toEqual({
      kind: 'simulation',
      id: simulation?.record.simulationId,
    });
    store.close();
    const reopened = openStore(databasePath, { inspectOnly: true });
    if (reopened.status().issues.length > 0) {
      console.log('REOPEN-ISSUES', JSON.stringify(reopened.status().issues));
    }
    expect(reopened.status().mode).toBe('INSPECTION');
    expect(reopened.status().issues).toHaveLength(0);
  });

  it('settles drifted creation as a non-authoritative recovered draft only', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = variantPreparationFixture(
      7_000,
      'creation.continue_work',
      creationPrivateInput(),
      {
        allowedMemoryIds: [DRIFT_MEMORY_ID],
        selectedMemoryBindings: [
          {
            memoryId: DRIFT_MEMORY_ID,
            version: 3,
            scopePath: '/',
            recordSha256: DIGEST,
            utf8Bytes: 64,
          },
        ],
      },
    );
    const { bundle, started } = authorizeAndStart(store, preparation, 7_100, 7_200);
    const candidate = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 7_300,
      result: simulationListResult([DRIFT_MEMORY_ID]),
    });
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('committed');
    const settled = projectionOf(store, preparation);
    expect(settled.resultRef).toEqual({
      kind: 'authority_drifted_draft',
      id: expect.stringMatching(/^mor_/u),
    });
    expect(
      store.getSimulationByRequestId(preparation.workspaceId, preparation.requestId),
    ).toBeNull();
    store.close();
    const reopened = openStore(databasePath, { inspectOnly: true });
    if (reopened.status().issues.length > 0) {
      console.log('REOPEN-ISSUES', JSON.stringify(reopened.status().issues));
    }
    expect(reopened.status().mode).toBe('INSPECTION');
    expect(reopened.status().issues).toHaveLength(0);
  });

  it('lists legacy v1 interactions grouped, workspace-scoped, newest-last-activity first', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    expect(store.listLegacyMindsInteractions(WORKSPACE_ID)).toEqual([]);
    const LEGACY_ALIAS = 'ctm-00000000000000000001-explanation';
    // Non-terminal legacy phases were written by the pre-task v1 append path,
    // which still exists for exactly these rows.
    const legacyAudit = (
      interactionId: string,
      phase: 'STARTED' | 'COMPLETION_UNKNOWN',
      occurredAt: string,
      workspaceId = WORKSPACE_ID,
    ) => {
      store.appendMindsAuditRecord({
        interactionId,
        phase,
        task: 'explanation',
        workspaceId,
        replyFingerprint: null,
        createdAt: occurredAt,
        record: {
          protocol: 'continuum.minds-audit.v1',
          interactionId,
          phase,
          task: 'explanation',
          workspaceId,
          alias: LEGACY_ALIAS,
          requestSha256: DIGEST,
          replySha256: null,
          replyFingerprint: null,
          deliveryPath: phase === 'STARTED' ? 'none' : null,
          cognitionBalanceBefore: 5,
          errorCode: phase === 'COMPLETION_UNKNOWN' ? 'TIMEOUT' : null,
          occurredAt,
        } as unknown as JsonValue,
      });
    };
    // A legacy COMPLETED explanation audit has exactly one writer, the atomic
    // v1 Trust Lens commit — the same path that settled the real pre-task
    // interactions this partition exists to surface.
    const commitLegacyExplanationCompletion = (
      interactionId: string,
      completedAt: string,
    ): string => {
      const requestId = prefixedId('req', 9_010);
      const context = PersonalTrustLensContextSchema.parse({
        protocol: 'continuum.personal-trust-lens-context.v1',
        requestId,
        workspaceId: WORKSPACE_ID,
        question: 'Is this legacy candidate a fit?',
        reportSha256: `sha256:${sha256Utf8('legacy-report')}`,
        candidate: {
          kind: 'skill',
          id: 'legacy-candidate',
          name: 'Legacy Candidate',
          provider: 'Minds',
          version: null,
          observableSurfaceFingerprint: `sha256:${sha256Utf8('legacy-surface')}`,
        },
        evidenceCompleteness: 'limited',
        assessment: {
          label: 'INDETERMINATE',
          summary: 'The catalog does not expose a complete tool surface.',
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
          level: 'unknown',
          basis: 'unknown',
          summary: `${dimension} remains unknown`,
          evidenceIds: ['ev.unknown.1'],
        })),
        blastRadius: [],
        signals: [],
        evidence: {
          observed: [],
          inferred: [],
          unknown: [
            {
              id: 'ev.unknown.1',
              kind: 'unknown',
              statement: 'Tool metadata is not exposed.',
              sourceField: 'tools',
              toolName: null,
            },
          ],
        },
        approvedContext: [],
        preparedAt: completedAt,
      });
      const explanation = PersonalTrustLensExplanationSchema.parse({
        protocol: 'continuum.personal-trust-lens-explanation.v1',
        candidateId: context.candidate.id,
        candidateFingerprint: context.candidate.observableSurfaceFingerprint,
        summary: 'More catalog evidence is needed before a fit judgment.',
        fit: 'insufficient_context',
        recommendation: 'need_more_information',
        benefits: [],
        concerns: [],
        conditions: [],
        unknowns: [
          {
            text: 'The effective tool surface is unknown.',
            evidenceIds: ['ev.unknown.1'],
            contextIds: [],
          },
        ],
        uncertainty: 'high',
        boundary: PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
      });
      const requestSha256 = `sha256:${sha256Utf8('legacy-request')}`;
      const replySha256 = `sha256:${sha256Utf8('legacy-reply')}`;
      const replyFingerprint = `sha256:${sha256Utf8('legacy-reply-fingerprint')}`;
      const completedAudit = {
        protocol: 'continuum.minds-audit.v1',
        interactionId,
        phase: 'COMPLETED',
        task: 'explanation',
        workspaceId: WORKSPACE_ID,
        alias: LEGACY_ALIAS,
        requestSha256,
        replySha256,
        replyFingerprint,
        deliveryPath: 'wait_for_reply',
        cognitionBalanceBefore: 5,
        errorCode: null,
        occurredAt: completedAt,
      };
      const committed = store.commitPersonalTrustLensExplanation({
        audit: {
          interactionId,
          phase: 'COMPLETED',
          task: 'explanation',
          workspaceId: WORKSPACE_ID,
          replyFingerprint,
          createdAt: completedAt,
          record: completedAudit as unknown as JsonValue,
        },
        record: {
          protocol: 'continuum.personal-trust-lens-record.v1',
          context,
          explanation,
          invocationReceipt: {
            protocol: 'continuum.minds-invocation-receipt.v1',
            interactionId,
            task: 'explanation',
            alias: LEGACY_ALIAS,
            requestSha256,
            replySha256,
            replyFingerprint,
            deliveryPath: 'wait_for_reply',
            historyFingerprintBefore: null,
            cognitionBalanceBefore: 5,
            completedAt,
          },
          receipt: {
            protocol: 'continuum.personal-trust-lens-receipt.v1',
            explanationId: prefixedId('tle', 9_011),
            requestId,
            workspaceId: WORKSPACE_ID,
            candidateKind: context.candidate.kind,
            candidateId: context.candidate.id,
            candidateFingerprint: context.candidate.observableSurfaceFingerprint,
            reportSha256: context.reportSha256,
            contextSha256: sha256CanonicalJson(context as unknown as JsonValue),
            explanationSha256: sha256CanonicalJson(
              explanation as unknown as JsonValue,
            ),
            interactionId,
            replyFingerprint,
            createdAt: completedAt,
          },
        },
      });
      expect(committed.disposition).toBe('committed');
      return replyFingerprint;
    };
    const settledId = prefixedId('min', 9_000);
    const danglingId = prefixedId('min', 9_001);
    const unknownId = prefixedId('min', 9_003);
    const foreignId = prefixedId('min', 9_002);
    legacyAudit(settledId, 'STARTED', '2026-08-11T10:00:00.000Z');
    legacyAudit(danglingId, 'STARTED', '2026-08-11T11:00:00.000Z');
    legacyAudit(unknownId, 'STARTED', '2026-08-11T11:30:00.000Z');
    legacyAudit(unknownId, 'COMPLETION_UNKNOWN', '2026-08-11T11:45:00.000Z');
    const settledFingerprint = commitLegacyExplanationCompletion(
      settledId,
      '2026-08-11T12:00:00.000Z',
    );
    legacyAudit(foreignId, 'STARTED', '2026-08-11T13:00:00.000Z', prefixedId('wsp', 77));

    const legacy = store.listLegacyMindsInteractions(WORKSPACE_ID);
    expect(legacy).toHaveLength(3);
    expect(legacy[0]).toMatchObject({
      interactionId: settledId,
      task: 'explanation',
      phases: ['STARTED', 'COMPLETED'],
      latestPhase: 'COMPLETED',
      firstAt: '2026-08-11T10:00:00.000Z',
      lastAt: '2026-08-11T12:00:00.000Z',
      replyFingerprint: settledFingerprint,
    });
    expect(legacy[1]).toMatchObject({
      interactionId: unknownId,
      phases: ['STARTED', 'COMPLETION_UNKNOWN'],
      latestPhase: 'COMPLETION_UNKNOWN',
      firstAt: '2026-08-11T11:30:00.000Z',
      lastAt: '2026-08-11T11:45:00.000Z',
      replyFingerprint: null,
    });
    expect(legacy[2]).toMatchObject({
      interactionId: danglingId,
      latestPhase: 'STARTED',
      replyFingerprint: null,
    });
    // The limit bounds interactions (not audit rows), newest activity first.
    expect(
      store
        .listLegacyMindsInteractions(WORKSPACE_ID, { limit: 1 })
        .map((entry) => entry.interactionId),
    ).toEqual([settledId]);
    for (const limit of [0, 101, 1.5]) {
      expect(() =>
        store.listLegacyMindsInteractions(WORKSPACE_ID, { limit }),
      ).toThrow(/integer from 1 to 100/u);
    }
    // Workspace isolation holds in both directions.
    expect(
      store
        .listLegacyMindsInteractions(prefixedId('wsp', 77))
        .map((entry) => entry.interactionId),
    ).toEqual([foreignId]);
    // The revision vector's legacy head moves with legacy appends, so
    // pollers that skip unchanged revisions still see settle-unknown output.
    const listingOptions = {
      view: 'all',
      limit: 50,
      before: null,
    } as const;
    const vectorWithLegacy = store.listMindsTaskProjections(
      WORKSPACE_ID,
      listingOptions,
    ).revisionVector;
    expect(vectorWithLegacy[6]).toBeGreaterThan(0);
    legacyAudit(danglingId, 'COMPLETION_UNKNOWN', '2026-08-11T14:00:00.000Z');
    const vectorAfterLegacyAppend = store.listMindsTaskProjections(
      WORKSPACE_ID,
      listingOptions,
    ).revisionVector;
    expect(vectorAfterLegacyAppend[6]).toBeGreaterThan(vectorWithLegacy[6]!);
    expect(
      store
        .listLegacyMindsInteractions(WORKSPACE_ID)
        .map((entry) => entry.interactionId),
    ).toEqual([danglingId, settledId, unknownId]);
    // Confirmed-task (v2, action-bound) audits never enter the legacy list,
    // and never move the legacy revision head.
    const preparation = confirmedPreparationFixture(9_100);
    authorizeAndStart(store, preparation, 9_110, 9_120);
    expect(store.listLegacyMindsInteractions(WORKSPACE_ID)).toHaveLength(3);
    const vectorAfterDurableStart = store.listMindsTaskProjections(
      WORKSPACE_ID,
      listingOptions,
    ).revisionVector;
    expect(vectorAfterDurableStart[6]).toBe(vectorAfterLegacyAppend[6]);
    expect(vectorAfterDurableStart[2]).toBeGreaterThan(
      vectorAfterLegacyAppend[2]!,
    );
    store.close();
    // The seeded mixture is one the authority verifier itself accepts.
    const reopened = openStore(databasePath, { inspectOnly: true });
    expect(reopened.status().mode).toBe('INSPECTION');
    expect(reopened.status().issues).toHaveLength(0);
  });

  it('settles cited undrifted creation into a simulation record with lineage edges', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const active = seedActiveMemoryFixture(store);
    const preparation = variantPreparationFixture(
      8_000,
      'creation.continue_work',
      creationPrivateInput(),
      {
        allowedMemoryIds: [active.memoryId],
        selectedMemoryBindings: [
          {
            memoryId: active.memoryId,
            version: active.version,
            scopePath: active.scopePath,
            recordSha256: DIGEST,
            utf8Bytes: 64,
          },
        ],
      },
    );
    const { bundle, started } = authorizeAndStart(store, preparation, 8_100, 8_200);
    const candidate = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 8_300,
      result: simulationListResult([active.memoryId]),
    });
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('committed');
    // The undrifted lane owns exactly the simulation authority: a durable
    // mind-provider record, no non-authoritative operational row.
    const simulation = store.getSimulationByRequestId(
      preparation.workspaceId,
      preparation.requestId,
    );
    expect(simulation?.record.provider).toBe('mind');
    expect(
      simulation?.record.concepts[0]?.respectsMemoryIds,
    ).toEqual([active.memoryId]);
    // W3 read-only resolver: a settled creation is readable from the task
    // projection the same way grounded recall is (LIMITATIONS #165 class).
    expect(projectionOf(store, preparation).resultRef).toEqual({
      kind: 'simulation',
      id: simulation?.record.simulationId,
    });
    // Replay writes nothing new.
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('already_committed');
    store.close();
    // Reopen integrity is the lineage proof: the managed-lineage verifier
    // requires the simulation→memory depends_on edge under the original
    // action.request authority, so a missing or misbound edge fails here.
    const reopened = openStore(databasePath, { inspectOnly: true });
    expect(reopened.status().mode).toBe('INSPECTION');
    expect(reopened.status().issues).toHaveLength(0);
  });

  it('settles a reconciled invalid reply as failed with a COMPLETED interaction audit', () => {
    const directory = taskDirectory();
    const store = openStore(join(taskDirectory(), 'continuum.sqlite'));
    void directory;
    const preparation = confirmedPreparationFixture(7_400);
    const { bundle, started } = authorizeAndStart(store, preparation, 7_500, 7_600);
    const unknown = unknownMindsSettlementFixture(preparation, bundle, started, 7_700);
    store.commitInitialMindsTaskUnknown({
      actionId: preparation.actionId,
      interactionId: started.startedAudit.interactionId,
      unknownSettlementEvent: unknown.event,
      unknownAudit: unknown.audit,
    });
    store.beginMindsTaskReconciliation({
      actionId: preparation.actionId,
      reconcilingEvent: reconcilingMindsEventFixture(preparation, bundle, 7_710),
    });
    const invalid = recoveryInvalidFixture(store, preparation, bundle, started, {
      seed: 7_720,
      occurredAt: RECONCILED_SETTLED_AT,
      reconciled: true,
    });
    expect(
      store.commitMindsTaskRecoveryInvalid(invalid.input).disposition,
    ).toBe('committed');
    // Replay is idempotent and writes nothing new.
    expect(
      store.commitMindsTaskRecoveryInvalid(invalid.input).disposition,
    ).toBe('already_committed');
    const settled = projectionOf(store, preparation);
    expect(settled.actionState).toBe('settled_failed');
    expect(settled.unread).toBe(true);
    const phases = store
      .listMindsAuditRecordsForAction(preparation.workspaceId, preparation.actionId)
      .map((record) => (record as Record<string, JsonValue>)['phase']);
    expect(phases).toEqual(['STARTED', 'COMPLETION_UNKNOWN', 'COMPLETED']);
  });

  it('rejects every drifted candidate leg atomically and still settles the exact bundle afterwards', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(8_000);
    const { bundle, started } = authorizeAndStart(store, preparation, 8_100, 8_200);
    const good = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 8_300,
      result: conflictExplanationResult(),
    });
    const input = good.input;

    const rejected: readonly (readonly [
      string,
      CommitMindsTaskRecoveryCandidateStoreInput,
      RegExp,
    ])[] = [
      [
        'foreign authorization proposal',
        {
          ...input,
          task: {
            ...input.task,
            authorizationProposalId: prefixedId('prp', 9_999),
          },
        },
        /different authorization proposal/u,
      ],
      [
        'foreign interaction',
        {
          ...input,
          task: { ...input.task, interactionId: prefixedId('min', 9_998) },
        },
        /names a different interaction/u,
      ],
      [
        'foreign service actor',
        {
          ...input,
          settledEvent: {
            ...good.settledEvent,
            actorPrincipalId: prefixedId('svc', 9_997),
          },
        },
        /drifts its fixed authority/u,
      ],
      [
        'non-canonical effect key',
        {
          ...input,
          settledEvent: {
            ...good.settledEvent,
            effectKey: `custom:${preparation.actionId}`,
          },
        },
        /drifts its fixed authority/u,
      ],
      [
        'failed outcome smuggled into the success finalizer',
        {
          ...input,
          settledEvent: {
            ...good.settledEvent,
            settlement: {
              ...good.settledEvent.settlement!,
              outcome: 'failed' as const,
            },
          },
        },
        /drifts its expected outcome/u,
      ],
      [
        'reconciliation lineage lie',
        {
          ...input,
          settledEvent: {
            ...good.settledEvent,
            settlement: {
              ...good.settledEvent.settlement!,
              reconciled: true,
            },
          },
        },
        /misstates its reconciliation lineage/u,
      ],
      [
        'observation digest mismatch',
        {
          ...input,
          observation: {
            ...(input.observation as Record<string, unknown>),
            observedSha256: `sha256:${sha256Utf8('some-other-reply')}`,
          },
        },
        /does not bind its outcome observation/u,
      ],
      [
        'audit createdAt drift',
        {
          ...input,
          completedAudit: {
            ...input.completedAudit,
            createdAt: '2026-08-12T00:00:21.000Z',
            record: {
              ...(input.completedAudit.record as Record<string, JsonValue>),
              occurredAt: '2026-08-12T00:00:21.000Z',
            },
          },
        },
        /COMPLETED audit does not match its Preparation/u,
      ],
      [
        'audit record requestSha256 drift',
        {
          ...input,
          completedAudit: {
            ...input.completedAudit,
            record: {
              ...(input.completedAudit.record as Record<string, JsonValue>),
              requestSha256: DIGEST,
            },
          },
        },
        /COMPLETED audit does not match its Preparation/u,
      ],
    ];

    const before = projectionOf(store, preparation);
    expect(before.actionState).toBe('started');
    for (const [label, drifted, message] of rejected) {
      expect(
        () => store.commitMindsTaskRecoveryCandidate(drifted),
        label,
      ).toThrow(message);
      const after = projectionOf(store, preparation);
      expect(after.actionState, label).toBe('started');
      expect(after.revisionVector, label).toEqual(before.revisionVector);
      expect(after.unread, label).toBe(false);
      expect(after.resultRef, label).toBeNull();
      expect(auditsFor(store, preparation), label).toHaveLength(1);
      expect(
        countRowsForAction(
          databasePath,
          'outcome_observations',
          preparation.actionId,
        ),
        label,
      ).toBe(0);
    }

    // The untouched bundle still commits: the rejections were input-scoped.
    expect(
      store.commitMindsTaskRecoveryCandidate(input).disposition,
    ).toBe('committed');
    expect(projectionOf(store, preparation).actionState).toBe(
      'settled_succeeded',
    );

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
  });

  it('rejects a candidate whose reply fingerprint was already settled by another interaction, leaving the loser recoverable', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const first = confirmedPreparationFixture(8_600);
    const firstStart = authorizeAndStart(store, first, 8_700, 8_800);
    const firstCandidate = recoveryCandidateFixture(
      store,
      first,
      firstStart.bundle,
      firstStart.started,
      { seed: 8_900, result: conflictExplanationResult(), replyLabel: 'shared' },
    );
    expect(
      store.commitMindsTaskRecoveryCandidate(firstCandidate.input).disposition,
    ).toBe('committed');

    const second = confirmedPreparationFixture(9_000);
    const secondStart = authorizeAndStart(store, second, 9_100, 9_200);
    const collision = recoveryCandidateFixture(
      store,
      second,
      secondStart.bundle,
      secondStart.started,
      { seed: 9_300, result: conflictExplanationResult(), replyLabel: 'shared' },
    );
    const before = projectionOf(store, second);
    expect(() =>
      store.commitMindsTaskRecoveryCandidate(collision.input),
    ).toThrow(/already recorded by another interaction/u);
    const after = projectionOf(store, second);
    expect(after.actionState).toBe('started');
    expect(after.revisionVector).toEqual(before.revisionVector);
    expect(auditsFor(store, second)).toHaveLength(1);
    expect(store.claimNextMindsTask()).toMatchObject({
      disposition: 'recover_only',
      task: { projection: { preparation: { actionId: second.actionId } } },
    });

    const fresh = recoveryCandidateFixture(
      store,
      second,
      secondStart.bundle,
      secondStart.started,
      { seed: 9_400, result: conflictExplanationResult(), replyLabel: 'fresh' },
    );
    expect(
      store.commitMindsTaskRecoveryCandidate(fresh.input).disposition,
    ).toBe('committed');

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
  });

  it('lets a durable pause win the race against a late candidate and settles after resume', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(9_600);
    const { bundle, started } = authorizeAndStart(store, preparation, 9_700, 9_800);
    expect(
      store.commitMindsTaskPause({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: USER_ID,
        requestId: prefixedId('req', 9_900),
        occurredAt: '2026-08-12T00:00:15.000Z',
      }).disposition,
    ).toBe('committed');

    const candidate = recoveryCandidateFixture(store, preparation, bundle, started, {
      seed: 10_000,
      result: conflictExplanationResult(),
    });
    const paused = projectionOf(store, preparation);
    expect(paused.paused).toBe(true);
    expect(() =>
      store.commitMindsTaskRecoveryCandidate(candidate.input),
    ).toThrow(/blocked by an active pause/u);
    const stillPaused = projectionOf(store, preparation);
    expect(stillPaused.actionState).toBe('started');
    expect(stillPaused.revisionVector).toEqual(paused.revisionVector);
    expect(auditsFor(store, preparation)).toHaveLength(1);

    expect(
      store.commitMindsTaskResume({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: USER_ID,
        requestId: prefixedId('req', 9_901),
        occurredAt: '2026-08-12T00:00:16.000Z',
      }).disposition,
    ).toBe('committed');
    expect(
      store.commitMindsTaskRecoveryCandidate(candidate.input).disposition,
    ).toBe('committed');
    expect(projectionOf(store, preparation).actionState).toBe(
      'settled_succeeded',
    );

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
  });
});
