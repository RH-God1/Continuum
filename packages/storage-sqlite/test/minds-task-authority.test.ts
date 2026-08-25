import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it } from 'vitest';

import {
  type ActionEvent,
  type ConfirmedMindsTaskPreparation,
  type ExecutionReceipt,
  type MindsTaskGateExecutionReference,
  type PolicyDecision,
  type ProposalEnvelope,
} from '@continuum/contracts';

import {
  canonicalJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';

import {
  CONTINUUM_SQLITE_APPLICATION_ID,
  CONTINUUM_SQLITE_SCHEMA_V13_COMPAT,
  CONTINUUM_SQLITE_SCHEMA_VERSION,
  CONTINUUM_SQLITE_V13_TO_V14,
  ContinuumSQLiteStore,
} from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });
const CANONICAL_TASK_TEMP_ROOT = realpathSync(TASK_TEMP_ROOT);

const taskDirectories: string[] = [];
const stores: ContinuumSQLiteStore[] = [];
let v13PairSequence = 0;

const taskDirectory = (): string => {
  const directory = mkdtempSync(
    join(CANONICAL_TASK_TEMP_ROOT, 'minds-task-authority-'),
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
    const safePrefix = `${CANONICAL_TASK_TEMP_ROOT}/minds-task-authority-`;
    if (!directory.startsWith(safePrefix)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`;

const DIGEST = `sha256:${sha256Utf8('minds-task-authority-fixture')}`;
const CREATED_AT = '2026-08-12T00:00:00.000Z';
const WORKSPACE_ID = prefixedId('wsp', 1);
const ACTION_ID = prefixedId('acn', 2);
const REQUEST_ID = prefixedId('req', 3);
const PREPARATION_ID = prefixedId('mtp', 4);
const INTERACTION_ID = prefixedId('min', 5);
const USER_ID = prefixedId('usr', 9);
const SERVICE_ID = prefixedId('svc', 10);
const MIND_ID = '00000000-0000-4000-8000-000000000011';

const readUserVersion = (databasePath: string): number => {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const row = database.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    return row.user_version;
  } finally {
    database.close();
  }
};

const readAnchorProtocol = (anchorPath: string): string => {
  const anchor = new DatabaseSync(anchorPath, { readOnly: true });
  try {
    const row = anchor
      .prepare(
        `SELECT heads_json FROM anchor_checkpoints
         ORDER BY checkpoint_sequence DESC LIMIT 1`,
      )
      .get() as { heads_json: string };
    const payload = JSON.parse(row.heads_json) as
      | readonly unknown[]
      | { readonly protocol?: string; readonly version?: number };
    if (Array.isArray(payload)) return 'continuum.journal-anchor.v1';
    const object = payload as {
      readonly protocol?: string;
      readonly version?: number;
    };
    if (typeof object.protocol === 'string') return object.protocol;
    return `continuum.journal-anchor.v${String(object.version)}`;
  } finally {
    anchor.close();
  }
};

const readJournalMode = (databasePath: string): string => {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const row = database.prepare('PRAGMA journal_mode').get() as {
      journal_mode: string;
    };
    return row.journal_mode;
  } finally {
    database.close();
  }
};

const createV13Pair = (): {
  readonly databasePath: string;
  readonly anchorPath: string;
} => {
  const directory = taskDirectory();
  const databaseDirectory = join(directory, 'database');
  const anchorDirectory = join(directory, 'anchor');
  mkdirSync(databaseDirectory);
  mkdirSync(anchorDirectory);
  const databasePath = join(databaseDirectory, 'continuum.sqlite');
  const anchorPath = join(anchorDirectory, 'continuum-anchor.sqlite');
  const database = new DatabaseSync(databasePath);
  v13PairSequence += 1;
  try {
    database.exec(CONTINUUM_SQLITE_SCHEMA_V13_COMPAT);
    database.exec(
      `PRAGMA application_id = ${String(CONTINUUM_SQLITE_APPLICATION_ID)};
       PRAGMA user_version = 13;`,
    );
    database
      .prepare(
        `INSERT INTO continuum_instance (singleton, instance_id, created_at)
         VALUES (1, ?, ?)`,
      )
      .run(prefixedId('cdb', 10_000 + v13PairSequence), CREATED_AT);
  } finally {
    database.close();
  }
  const store = openStore(databasePath, {
    journalAnchorPath: anchorPath,
    allowJournalAnchorBootstrap: true,
    clock: () => CREATED_AT,
  });
  expect(store.status().authorityIntegrity).toBe('verified');
  store.close();
  return { databasePath, anchorPath };
};

const artifactSnapshot = (
  databasePath: string,
  anchorPath: string,
): Readonly<Record<string, string>> => {
  const paths = [databasePath, anchorPath, `${databasePath}-wal`, `${databasePath}-shm`];
  const directoryEntries = [
    ...readdirSync(join(databasePath, '..')).map((name) => `db:${name}`),
    ...readdirSync(join(anchorPath, '..')).map((name) => `anchor:${name}`),
  ].sort();
  const snapshot: Record<string, string> = {
    directoryEntries: JSON.stringify(directoryEntries),
  };
  for (const path of paths) {
    try {
      snapshot[path] = createHash('sha256').update(readFileSync(path)).digest('hex');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw error;
      snapshot[path] = 'ABSENT';
    }
  }
  return snapshot;
};

type MindsAuthorityTable =
  | 'minds_task_preparations'
  | 'minds_task_control_events'
  | 'minds_task_notification_events'
  | 'minds_operational_results';

const authorityFixture = (
  table: MindsAuthorityTable,
): {
  readonly columns: readonly string[];
  readonly values: readonly (string | null)[];
} => {
  const preparation = {
    protocol: 'continuum.confirmed-minds-task-preparation.v1',
    preparationId: PREPARATION_ID,
    actionId: ACTION_ID,
    taskId: ACTION_ID,
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID,
    mindId: MIND_ID,
    transportTask: 'explanation',
    taskVariant: 'explanation.memory_conflict',
    executionMode: 'minds_paid',
    alias: 'ctm-00000000000000000001-explanation',
    selectedMemoryBindings: [],
    canonicalProviderRequest: {
      protocol: 'continuum.minds-task.v2',
      task: 'explanation',
      taskVariant: 'explanation.memory_conflict',
      responseNonce: '0123456789abcdef0123456789abcdef',
      instruction: 'Explain the supplied conflict without resolving it.',
      allowedMemoryIds: [],
      privateInput: {},
      outputSchema: {},
      responseFormatExample: {},
    },
    payloadSha256: DIGEST,
    prepareRequestSha256: DIGEST,
    requestSha256: DIGEST,
    renderedManifestSha256: DIGEST,
    confirmationTokenSha256: DIGEST,
    authorityHead: { sequence: 0, digest: DIGEST },
    responseNonceSha256: DIGEST,
    confirmedBy: USER_ID,
    sendBy: '2026-08-12T00:01:00.000Z',
    confirmedAt: CREATED_AT,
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
      preparationId: PREPARATION_ID,
      actionId: ACTION_ID,
      requestSha256: DIGEST,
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
  } as const;
  const control = {
    protocol: 'continuum.minds-task-control-event.v1',
    controlEventId: prefixedId('mtc', 6),
    actionId: ACTION_ID,
    workspaceId: WORKSPACE_ID,
    kind: 'dispatch_expired',
    reasonCode: 'SEND_WINDOW_EXPIRED',
    requestId: null,
    preparationId: null,
    relatedActionId: null,
    sourceActionEventId: null,
    actorId: SERVICE_ID,
    occurredAt: CREATED_AT,
  } as const;
  const notification = {
    protocol: 'continuum.minds-task-notification-event.v1',
    notificationEventId: prefixedId('mtn', 7),
    actionId: ACTION_ID,
    workspaceId: WORKSPACE_ID,
    kind: 'attention_enqueued',
    sourceEventId: control.controlEventId,
    relatedNotificationEventId: null,
    channel: 'inbox',
    actorId: SERVICE_ID,
    occurredAt: CREATED_AT,
  } as const;
  const result = {
    protocol: 'continuum.minds-operational-result.v1',
    resultId: prefixedId('mor', 8),
    actionId: ACTION_ID,
    workspaceId: WORKSPACE_ID,
    taskVariant: 'explanation.memory_conflict',
    resultKind: 'non_authoritative_output',
    authorityEffect: 'none',
    interactionId: INTERACTION_ID,
    replyFingerprint: DIGEST,
    result: {},
    createdAt: CREATED_AT,
  } as const;
  const recordByTable = {
    minds_task_preparations: preparation,
    minds_task_control_events: control,
    minds_task_notification_events: notification,
    minds_operational_results: result,
  } as const;
  const record = recordByTable[table] as unknown as JsonValue;
  const json = canonicalJson(record);
  const digest = sha256CanonicalJson(record);
  switch (table) {
    case 'minds_task_preparations':
      return {
        columns: [
          'preparation_id', 'action_id', 'request_id', 'workspace_id',
          'task_variant', 'alias', 'payload_sha256',
          'rendered_manifest_sha256', 'send_by', 'record_json',
          'record_digest', 'created_at',
        ],
        values: [
          preparation.preparationId, preparation.actionId,
          preparation.requestId, preparation.workspaceId,
          preparation.taskVariant, preparation.alias,
          preparation.payloadSha256, preparation.renderedManifestSha256,
          preparation.sendBy, json, digest, preparation.confirmedAt,
        ],
      };
    case 'minds_task_control_events':
      return {
        columns: [
          'control_event_id', 'action_id', 'workspace_id', 'event_kind',
          'reason_code', 'request_id', 'preparation_id', 'related_action_id',
          'source_action_event_id', 'record_json', 'record_digest', 'created_at',
        ],
        values: [
          control.controlEventId, control.actionId, control.workspaceId,
          control.kind, control.reasonCode, control.requestId,
          control.preparationId, control.relatedActionId,
          control.sourceActionEventId, json, digest, control.occurredAt,
        ],
      };
    case 'minds_task_notification_events':
      return {
        columns: [
          'notification_event_id', 'action_id', 'workspace_id', 'event_kind',
          'source_event_id', 'related_notification_event_id', 'channel',
          'record_json', 'record_digest', 'created_at',
        ],
        values: [
          notification.notificationEventId, notification.actionId,
          notification.workspaceId, notification.kind,
          notification.sourceEventId, notification.relatedNotificationEventId,
          notification.channel, json, digest, notification.occurredAt,
        ],
      };
    case 'minds_operational_results':
      return {
        columns: [
          'result_id', 'action_id', 'workspace_id', 'task_variant',
          'result_kind', 'authority_effect', 'interaction_id',
          'reply_fingerprint', 'record_json', 'record_digest', 'created_at',
        ],
        values: [
          result.resultId, result.actionId, result.workspaceId,
          result.taskVariant, result.resultKind, result.authorityEffect,
          result.interactionId, result.replyFingerprint, json, digest,
          result.createdAt,
        ],
      };
  }
};

const insertAuthorityFixture = (
  databasePath: string,
  table: MindsAuthorityTable,
): void => {
  const fixture = authorityFixture(table);
  const database = new DatabaseSync(databasePath);
  try {
    const placeholders = fixture.columns.map(() => '?').join(', ');
    database
      .prepare(
        `INSERT INTO ${table} (${fixture.columns.join(', ')})
         VALUES (${placeholders})`,
      )
      .run(...fixture.values);
  } finally {
    database.close();
  }
};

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
      maxAttemptedSendsPerWindow: 1,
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
  const event = (kind: 'requested' | 'authorized', offset: number): ActionEvent => ({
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

const confirmedMindsStartedBundleFixture = (
  preparation: ConfirmedMindsTaskPreparation,
  bundle: ReturnType<typeof confirmedAuthorizationBundleFixture>,
  seed = 500,
  occurredAt = '2026-08-12T00:00:10.000Z',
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
    adapterId: 'minds-adapter',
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

const seedConfirmedMindsStarted = (
  store: ContinuumSQLiteStore,
  preparation: ConfirmedMindsTaskPreparation,
  bundle: ReturnType<typeof confirmedAuthorizationBundleFixture>,
  seed = 500,
  occurredAt = '2026-08-12T00:00:10.000Z',
): ActionEvent => {
  const input = confirmedMindsStartedBundleFixture(
    preparation,
    bundle,
    seed,
    occurredAt,
  );
  store.beginConfirmedMindsTaskAttempt(input);
  return input.event;
};

const unknownMindsSettlementFixture = (
  preparation: ConfirmedMindsTaskPreparation,
  bundle: ReturnType<typeof confirmedAuthorizationBundleFixture>,
  startedInput: ReturnType<typeof confirmedMindsStartedBundleFixture>,
  seed = 2_200,
  occurredAt = '2026-08-12T00:00:20.000Z',
  reconciled = false,
): {
  readonly event: ActionEvent;
  readonly audit: Parameters<
    ContinuumSQLiteStore['appendMindsAuditRecord']
  >[0];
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
    adapterId: 'minds-adapter',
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
  bundle: ReturnType<typeof confirmedAuthorizationBundleFixture>,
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
  adapterId: 'minds-adapter',
  proposalId: bundle.proposal.proposalId,
  actorPrincipalId: preparation.runtimeAuthorization.servicePrincipalId,
  occurredAt,
});

const latestEnqueuedNotificationId = (
  databasePath: string,
  actionId: string,
): string => {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const row = database
      .prepare(
        `SELECT notification_event_id FROM minds_task_notification_events
         WHERE action_id = ? AND event_kind IN
               ('attention_enqueued','terminal_enqueued')
         ORDER BY notification_sequence DESC LIMIT 1`,
      )
      .get(actionId) as { notification_event_id: string } | undefined;
    if (row === undefined) throw new Error('expected notification enqueue');
    return row.notification_event_id;
  } finally {
    database.close();
  }
};

const tamperPreparedMindsDatabase = (
  databasePath: string,
  sql: string,
): void => {
  const raw = new DatabaseSync(databasePath, { defensive: false });
  try {
    raw.exec(sql);
  } finally {
    raw.close();
  }
};

describe('Schema 14 Minds task authority foundation', () => {
  it('atomically commits an exact confirmed authorization, replays it, and rejects identity drift', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const preparation = confirmedPreparationFixture();
    const bundle = confirmedAuthorizationBundleFixture(store, preparation);

    expect(
      store.commitConfirmedMindsTaskAuthorization(bundle).disposition,
    ).toBe('committed');
    expect(
      store.commitConfirmedMindsTaskAuthorization(bundle).disposition,
    ).toBe('already_committed');
    expect(() =>
      store.commitConfirmedMindsTaskAuthorization({
        ...bundle,
        preparation: {
          ...preparation,
          payloadSha256: `sha256:${sha256Utf8('drifted-payload')}`,
        },
      }),
    ).toThrow(/request identity drift/u);

    const projection = store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    );
    expect(projection).toMatchObject({
      preparation,
      actionState: 'authorized',
      dispatchEligibility: 'eligible',
      paused: false,
      unread: false,
    });
    expect(
      store.getMindsTaskProjection(
        prefixedId('wsp', 999),
        preparation.actionId,
      ),
    ).toBeNull();
    expect(store.listMindsAuditRecordsForAction(
      preparation.workspaceId,
      preparation.actionId,
    )).toEqual([]);
    const gate = store.listGateReceipts(preparation.workspaceId).at(-1);
    expect(gate?.executionInput).toEqual(bundle.executionInput);
    expect(JSON.stringify(gate)).not.toContain('Private question');
    expect(JSON.stringify(gate)).not.toContain('private-100');
  });

  it('rejects a Gate reference that does not bind the exact Preparation with zero writes', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const preparation = confirmedPreparationFixture(300);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 400);

    expect(() =>
      store.commitConfirmedMindsTaskAuthorization({
        ...bundle,
        executionInput: {
          ...bundle.executionInput,
          params: {
            ...bundle.executionInput.params,
            preparationSha256: `sha256:${sha256Utf8('wrong-preparation')}`,
          },
        },
      }),
    ).toThrow(/preparation.*digest/u);
    expect(
      store.listMindsTaskProjections(preparation.workspaceId, {
        view: 'open_or_unread',
        limit: 50,
        before: null,
      }).tasks,
    ).toEqual([]);
    expect(store.listGateReceipts(preparation.workspaceId)).toEqual([]);
  });

  it('recomputes private request and nonce digests instead of trusting a self-consistent Preparation', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const base = confirmedPreparationFixture(450);
    const forgedPreparation = {
      ...base,
      payloadSha256: `sha256:${sha256Utf8('self-consistent-but-false')}`,
    };
    const bundle = confirmedAuthorizationBundleFixture(
      store,
      forgedPreparation,
      460,
    );

    expect(() =>
      store.commitConfirmedMindsTaskAuthorization(bundle),
    ).toThrow(/payload.*privateInput/u);
    expect(
      store.listMindsTaskProjections(base.workspaceId, {
        view: 'all',
        limit: 50,
        before: null,
      }).tasks,
    ).toEqual([]);
    expect(store.listGateReceipts(base.workspaceId)).toEqual([]);
  });

  it('requires the canonical task effect key and root scope', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const preparation = confirmedPreparationFixture(470);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 480);
    const driftedInput = {
      ...bundle.executionInput,
      effectKey: `custom:${preparation.actionId}`,
    };
    const proposal = {
      ...bundle.proposal,
      inputSha256: sha256CanonicalJson(driftedInput),
    };
    const decision = {
      ...bundle.decision,
      proposalSha256: sha256CanonicalJson(proposal),
    };
    const receipt = {
      ...bundle.receipt,
      executionInputSha256: sha256CanonicalJson(driftedInput),
      decisionId: decision.decisionId,
    };
    const actionEvents = bundle.actionEvents.map((event) => ({
      ...event,
      effectKey: driftedInput.effectKey,
      request:
        event.request === null
          ? null
          : { ...event.request, effectKey: driftedInput.effectKey },
    })) as unknown as readonly [ActionEvent, ActionEvent];
    expect(() =>
      store.commitConfirmedMindsTaskAuthorization({
        ...bundle,
        executionInput: driftedInput,
        proposal,
        decision,
        receipt,
        actionEvents,
      }),
    ).toThrow(/canonical.*effect key/u);
  });

  it('commits service control and notification lifecycle bundles with exact idempotency and revision vectors', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(600);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 700);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    const initialVector = store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )!.revisionVector;

    expect(() =>
      store.commitMindsTaskPause({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: USER_ID,
        requestId: prefixedId('req', 710),
        occurredAt: '2026-08-12T00:00:20.000Z',
      }),
    ).toThrow(/cannot.*authorized/u);
    expect(
      store.commitMindsTaskPreflightWaiting({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: SERVICE_ID,
        occurredAt: '2026-08-12T00:00:20.000Z',
        reasonCode: 'PREFLIGHT_UNAVAILABLE',
      }).disposition,
    ).toBe('committed');
    expect(
      store.commitMindsTaskPreflightWaiting({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: SERVICE_ID,
        occurredAt: '2026-08-12T00:00:20.000Z',
        reasonCode: 'PREFLIGHT_UNAVAILABLE',
      }).disposition,
    ).toBe('already_committed');
    // A preflight outage outlives one retry, so the next honest observation
    // of the same fact arrives at a later clock reading. That is a replay of
    // one durable fact, not identity drift — rejecting it threw out of the
    // Runner as an unexplained failure and dropped the retry cadence.
    expect(
      store.commitMindsTaskPreflightWaiting({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: SERVICE_ID,
        occurredAt: '2026-08-12T00:00:50.000Z',
        reasonCode: 'PREFLIGHT_UNAVAILABLE',
      }).disposition,
    ).toBe('already_committed');
    expect(() =>
      store.commitMindsTaskDispatchExpired({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: SERVICE_ID,
        occurredAt: '2026-08-12T00:00:59.000Z',
      }),
    ).toThrow(/send window/u);
    expect(
      store.commitMindsTaskDispatchExpired({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: SERVICE_ID,
        occurredAt: preparation.sendBy,
      }).disposition,
    ).toBe('committed');
    expect(
      store.commitMindsTaskDispatchExpired({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: SERVICE_ID,
        occurredAt: preparation.sendBy,
      }).disposition,
    ).toBe('already_committed');

    const enqueuedNotificationEventId = latestEnqueuedNotificationId(
      databasePath,
      preparation.actionId,
    );
    expect(() =>
      store.commitMindsTaskNotificationRead({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: prefixedId('usr', 99_999),
        occurredAt: '2026-08-12T00:01:00.000Z',
        enqueuedNotificationEventIds: [enqueuedNotificationEventId],
      }),
    ).toThrow(/confirmed Workspace owner/u);
    expect(store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )?.unread).toBe(true);
    const claim = store.claimMindsTaskNotificationDelivery({
      workspaceId: preparation.workspaceId,
      actionId: preparation.actionId,
      actorId: SERVICE_ID,
      occurredAt: '2026-08-12T00:01:01.000Z',
      enqueuedNotificationEventId,
    });
    expect(claim).toMatchObject({ disposition: 'committed' });
    expect(claim.claimEventId).toMatch(/^mtn_/u);
    expect(
      store.claimMindsTaskNotificationDelivery({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: SERVICE_ID,
        occurredAt: '2026-08-12T00:01:01.000Z',
        enqueuedNotificationEventId,
      }),
    ).toEqual({
      disposition: 'already_committed',
      claimEventId: claim.claimEventId,
    });
    expect(
      store.commitMindsTaskNotificationDelivery({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: SERVICE_ID,
        occurredAt: '2026-08-12T00:01:02.000Z',
        claimedNotificationEventId: claim.claimEventId!,
      }).disposition,
    ).toBe('committed');
    expect(
      store.commitMindsTaskNotificationRead({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: USER_ID,
        occurredAt: '2026-08-12T00:01:03.000Z',
        enqueuedNotificationEventIds: [enqueuedNotificationEventId],
      }).disposition,
    ).toBe('committed');
    const projection = store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )!;
    expect(projection).toMatchObject({
      latestControlKind: 'dispatch_expired',
      dispatchEligibility: 'expired',
      unread: false,
    });
    expect(projection.revisionVector).not.toEqual(initialVector);
    expect(projection.revisionVector[3]).toBeGreaterThan(initialVector[3]!);
    expect(projection.revisionVector[4]).toBeGreaterThan(initialVector[4]!);
  });

  it('keeps pause, resume, exhausted recovery, and check-once as distinct durable controls', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const preparation = confirmedPreparationFixture(800);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 900);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    const started = seedConfirmedMindsStarted(store, preparation, bundle, 910);

    expect(
      store.commitMindsTaskPause({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: USER_ID,
        requestId: prefixedId('req', 911),
        occurredAt: '2026-08-12T00:00:20.000Z',
      }).disposition,
    ).toBe('committed');
    expect(store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )).toMatchObject({ paused: true, recoveryAutomation: 'paused' });
    // A user command is still keyed by its requestId, and one request id
    // means exactly one command: reusing the pause's key for a resume is
    // drift. Relaxing the service-side replay check must not relax this.
    expect(() =>
      store.commitMindsTaskResume({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: USER_ID,
        requestId: prefixedId('req', 911),
        occurredAt: '2026-08-12T00:00:21.000Z',
      }),
    ).toThrow(/identity drift/u);
    expect(
      store.commitMindsTaskResume({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: USER_ID,
        requestId: prefixedId('req', 912),
        occurredAt: '2026-08-12T00:00:21.000Z',
      }).disposition,
    ).toBe('committed');
    expect(
      store.commitMindsRecoveryWindowExhausted({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: SERVICE_ID,
        occurredAt: '2026-08-12T00:00:30.000Z',
        startedEventId: started.actionEventId,
      }).disposition,
    ).toBe('committed');
    expect(
      store.commitMindsTaskCheckOnce({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: USER_ID,
        requestId: prefixedId('req', 913),
        occurredAt: '2026-08-12T00:00:31.000Z',
      }).disposition,
    ).toBe('committed');
    expect(store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )).toMatchObject({
      paused: false,
      latestControlKind: 'check_once_requested',
      recoveryAutomation: 'exhausted',
      unread: true,
    });
    expect(store.countCredentialWideAttemptedMindsSendsSince(CREATED_AT)).toBe(1);
    expect(store.countCompletedAuditsSince(CREATED_AT)).toBe(0);
  });

  it('makes STARTED and its v2 audit one idempotent reservation and blocks the generic attempt path', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(920);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 930);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    const started: ActionEvent = {
      protocol: 'continuum.action-event.v1',
      actionEventId: prefixedId('ace', 940),
      actionId: preparation.actionId,
      workspaceId: preparation.workspaceId,
      kind: 'started',
      capabilityId: bundle.executionInput.capabilityId,
      effectKey: bundle.executionInput.effectKey,
      attemptNumber: 1,
      request: null,
      settlement: null,
      adapterId: 'minds-adapter',
      proposalId: bundle.proposal.proposalId,
      actorPrincipalId: SERVICE_ID,
      occurredAt: '2026-08-12T00:00:10.000Z',
    };
    expect(() =>
      store.beginActionAttempt(started, {
        proposalId: bundle.proposal.proposalId,
        capabilityId: bundle.executionInput.capabilityId,
        rateLimitPerDay: null,
        delegationGrantId: null,
      }),
    ).toThrow(/beginConfirmedMindsTaskAttempt/u);
    const committed = seedConfirmedMindsStarted(store, preparation, bundle, 940);
    expect(committed).toEqual(started);
    expect(store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )).toMatchObject({ actionState: 'started' });
    expect(store.countCredentialWideAttemptedMindsSendsSince(CREATED_AT)).toBe(1);
    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
    expect(reopened.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )).toMatchObject({ actionState: 'started' });
  });

  it('rechecks permanent dispatch controls inside STARTED admission and writes no attempt', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const preparation = confirmedPreparationFixture(950);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 960);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    store.commitMindsTaskDispatchBlocked({
      workspaceId: preparation.workspaceId,
      actionId: preparation.actionId,
      actorId: SERVICE_ID,
      occurredAt: '2026-08-12T00:00:05.000Z',
      reasonCode: 'MIND_BINDING_MISMATCH',
    });
    const attempt = confirmedMindsStartedBundleFixture(
      preparation,
      bundle,
      970,
    );

    expect(() => store.beginConfirmedMindsTaskAttempt(attempt)).toThrow(
      /permanently blocked/u,
    );
    expect(store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )).toMatchObject({ actionState: 'authorized' });
    expect(
      store.listMindsAuditRecordsForAction(
        preparation.workspaceId,
        preparation.actionId,
      ),
    ).toEqual([]);
    expect(store.countCredentialWideAttemptedMindsSendsSince(CREATED_AT)).toBe(0);
  });

  it('enforces the attempted-send cap across Workspaces without partially starting the loser', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const workspaceTwo = prefixedId('wsp', 9_800);
    const first = confirmedPreparationFixture(980);
    const second = confirmedPreparationFixture(990, {
      workspaceId: workspaceTwo,
    });
    const firstBundle = confirmedAuthorizationBundleFixture(store, first, 1_000);
    const secondBundle = confirmedAuthorizationBundleFixture(store, second, 1_010);
    store.commitConfirmedMindsTaskAuthorization(firstBundle);
    store.commitConfirmedMindsTaskAuthorization(secondBundle);
    seedConfirmedMindsStarted(store, first, firstBundle, 1_020);

    expect(() =>
      store.beginConfirmedMindsTaskAttempt(
        confirmedMindsStartedBundleFixture(second, secondBundle, 1_030),
      ),
    ).toThrow(/attempted-send budget/u);
    expect(store.getMindsTaskProjection(
      second.workspaceId,
      second.actionId,
    )).toMatchObject({ actionState: 'authorized' });
    expect(
      store.listMindsAuditRecordsForAction(second.workspaceId, second.actionId),
    ).toEqual([]);
    expect(store.countCredentialWideAttemptedMindsSendsSince(CREATED_AT)).toBe(1);
  });

  it('rechecks the persisted spend circuit per seat before starting a later task', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const safetyPolicy = {
      ...confirmedPreparationFixture(1_040).safetyPolicy,
      maxAttemptedSendsPerWindow: 8,
    };
    const first = confirmedPreparationFixture(1_040, { safetyPolicy });
    const firstBundle = confirmedAuthorizationBundleFixture(store, first, 1_050);
    store.commitConfirmedMindsTaskAuthorization(firstBundle);
    const firstStarted = seedConfirmedMindsStarted(
      store,
      first,
      firstBundle,
      1_060,
    );
    store.commitMindsTaskAttention({
      workspaceId: first.workspaceId,
      actionId: first.actionId,
      actorId: SERVICE_ID,
      kind: 'circuit_opened',
      occurredAt: '2026-08-12T00:13:00.000Z',
      startedEventId: firstStarted.actionEventId,
    });

    const second = confirmedPreparationFixture(1_070, {
      confirmedAt: '2026-08-12T00:14:00.000Z',
      sendBy: '2026-08-12T00:15:00.000Z',
      safetyPolicy,
    });
    const secondBundle = confirmedAuthorizationBundleFixture(store, second, 1_080);
    store.commitConfirmedMindsTaskAuthorization(secondBundle);

    expect(() =>
      store.beginConfirmedMindsTaskAttempt(
        confirmedMindsStartedBundleFixture(
          second,
          secondBundle,
          1_090,
          '2026-08-12T00:14:10.000Z',
        ),
      ),
    ).toThrow(/spend circuit is open/u);
    expect(store.getMindsTaskProjection(
      second.workspaceId,
      second.actionId,
    )).toMatchObject({ actionState: 'authorized' });
    expect(
      store.listMindsAuditRecordsForAction(second.workspaceId, second.actionId),
    ).toEqual([]);

    // The circuit is a per-seat spend brake, not a kill switch for the whole
    // install: another Mind's task must still be able to start. An unanswered
    // paid task stays completion_unknown by design, so an instance-wide
    // refusal would have had no reachable exit.
    const otherSeat = confirmedPreparationFixture(1_100, {
      mindId: '00000000-0000-4000-8000-0000000009f1',
      confirmedAt: '2026-08-12T00:14:00.000Z',
      sendBy: '2026-08-12T00:15:00.000Z',
      safetyPolicy,
    });
    const otherBundle = confirmedAuthorizationBundleFixture(
      store,
      otherSeat,
      1_110,
    );
    store.commitConfirmedMindsTaskAuthorization(otherBundle);
    expect(
      store.beginConfirmedMindsTaskAttempt(
        confirmedMindsStartedBundleFixture(
          otherSeat,
          otherBundle,
          1_120,
          '2026-08-12T00:14:20.000Z',
        ),
      ).disposition,
    ).toBe('committed');
  });

  it('finds an exact confirmed task by Workspace and request without creating an identity oracle', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const preparation = confirmedPreparationFixture(2_000);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 2_010);
    store.commitConfirmedMindsTaskAuthorization(bundle);

    expect(
      store.findConfirmedMindsTaskByRequest(
        preparation.workspaceId,
        preparation.requestId,
      ),
    ).toEqual(preparation);
    expect(
      store.findConfirmedMindsTaskByRequest(
        prefixedId('wsp', 2_020),
        preparation.requestId,
      ),
    ).toBeNull();
    expect(
      store.findConfirmedMindsTaskByRequest(
        preparation.workspaceId,
        prefixedId('req', 2_021),
      ),
    ).toBeNull();
  });

  it('claims recovery before dispatch and reconstructs every recovery identity from durable rows', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const dispatchPreparation = confirmedPreparationFixture(2_030, {
      safetyPolicy: {
        ...confirmedPreparationFixture(2_030).safetyPolicy,
        maxAttemptedSendsPerWindow: 8,
      },
    });
    const dispatchBundle = confirmedAuthorizationBundleFixture(
      store,
      dispatchPreparation,
      2_040,
    );
    store.commitConfirmedMindsTaskAuthorization(dispatchBundle);

    expect(store.claimNextMindsTask()).toMatchObject({
      disposition: 'dispatch_allowed',
      task: {
        authorizationProposalId: dispatchBundle.proposal.proposalId,
        projection: { actionState: 'authorized' },
      },
    });

    const recoveryPreparation = confirmedPreparationFixture(2_050, {
      confirmedAt: '2026-08-12T00:00:02.000Z',
      sendBy: '2026-08-12T00:01:02.000Z',
      safetyPolicy: {
        ...confirmedPreparationFixture(2_050).safetyPolicy,
        maxAttemptedSendsPerWindow: 8,
      },
    });
    const recoveryBundle = confirmedAuthorizationBundleFixture(
      store,
      recoveryPreparation,
      2_060,
    );
    store.commitConfirmedMindsTaskAuthorization(recoveryBundle);
    const startedInput = confirmedMindsStartedBundleFixture(
      recoveryPreparation,
      recoveryBundle,
      2_070,
      '2026-08-12T00:00:10.000Z',
    );
    store.beginConfirmedMindsTaskAttempt(startedInput);

    expect(store.claimNextMindsTask()).toMatchObject({
      disposition: 'recover_only',
      task: {
        authorizationProposalId: recoveryBundle.proposal.proposalId,
        startedEventId: startedInput.event.actionEventId,
        startedAt: startedInput.event.occurredAt,
        interactionId: startedInput.startedAudit.interactionId,
        startedAudit: startedInput.startedAudit.record,
        recoveryCycleOrdinal: 0,
        projection: { actionState: 'started' },
      },
    });
  });

  it('rotates the recovery claim to the least-attempted paid task instead of starving the later one', () => {
    // Two tasks are paid and unresolved at once. The claim used to order the
    // recovery tier by preparation order alone, so every round went to the
    // earlier task and the later one waited out the earlier task's entire
    // recovery horizon (up to 24 hours) without a single GET. The tier now
    // rotates by ascending reconciling count, preparation order as
    // tie-break.
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const generous = (seed: number) => ({
      ...confirmedPreparationFixture(seed).safetyPolicy,
      maxAttemptedSendsPerWindow: 8,
    });

    const first = confirmedPreparationFixture(2_900, {
      safetyPolicy: generous(2_900),
    });
    const firstBundle = confirmedAuthorizationBundleFixture(store, first, 2_910);
    store.commitConfirmedMindsTaskAuthorization(firstBundle);
    const firstStarted = confirmedMindsStartedBundleFixture(
      first,
      firstBundle,
      2_920,
    );
    store.beginConfirmedMindsTaskAttempt(firstStarted);
    const firstUnknown = unknownMindsSettlementFixture(
      first,
      firstBundle,
      firstStarted,
      2_930,
    );
    store.commitInitialMindsTaskUnknown({
      actionId: first.actionId,
      interactionId: firstStarted.startedAudit.interactionId,
      unknownSettlementEvent: firstUnknown.event,
      unknownAudit: firstUnknown.audit,
    });

    const second = confirmedPreparationFixture(2_940, {
      safetyPolicy: generous(2_940),
    });
    const secondBundle = confirmedAuthorizationBundleFixture(
      store,
      second,
      2_950,
    );
    store.commitConfirmedMindsTaskAuthorization(secondBundle);
    const secondStarted = confirmedMindsStartedBundleFixture(
      second,
      secondBundle,
      2_960,
    );
    store.beginConfirmedMindsTaskAttempt(secondStarted);
    const secondUnknown = unknownMindsSettlementFixture(
      second,
      secondBundle,
      secondStarted,
      2_970,
    );
    store.commitInitialMindsTaskUnknown({
      actionId: second.actionId,
      interactionId: secondStarted.startedAudit.interactionId,
      unknownSettlementEvent: secondUnknown.event,
      unknownAudit: secondUnknown.audit,
    });

    // Zero rounds each: preparation order breaks the tie.
    expect(store.claimNextMindsTask()).toMatchObject({
      disposition: 'recover_only',
      task: {
        projection: { preparation: { actionId: first.actionId } },
        recoveryCycleOrdinal: 0,
      },
    });

    // The first task consumes its round; the claim must now rotate to the
    // second task instead of handing the first task every wake.
    expect(
      store.beginMindsTaskReconciliation({
        actionId: first.actionId,
        reconcilingEvent: reconcilingMindsEventFixture(
          first,
          firstBundle,
          2_980,
        ),
      }).disposition,
    ).toBe('committed');
    expect(store.claimNextMindsTask()).toMatchObject({
      disposition: 'recover_only',
      task: {
        projection: { preparation: { actionId: second.actionId } },
        recoveryCycleOrdinal: 0,
      },
    });

    // One round each: back to preparation order.
    expect(
      store.beginMindsTaskReconciliation({
        actionId: second.actionId,
        reconcilingEvent: reconcilingMindsEventFixture(
          second,
          secondBundle,
          2_990,
        ),
      }).disposition,
    ).toBe('committed');
    expect(store.claimNextMindsTask()).toMatchObject({
      disposition: 'recover_only',
      task: {
        projection: { preparation: { actionId: first.actionId } },
        recoveryCycleOrdinal: 1,
      },
    });
  });

  it('never claims expired, permanently blocked, paused, exhausted, or terminal tasks for dispatch', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const expired = confirmedPreparationFixture(2_080);
    const expiredBundle = confirmedAuthorizationBundleFixture(store, expired, 2_090);
    store.commitConfirmedMindsTaskAuthorization(expiredBundle);
    store.commitMindsTaskDispatchExpired({
      workspaceId: expired.workspaceId,
      actionId: expired.actionId,
      actorId: SERVICE_ID,
      occurredAt: expired.sendBy,
    });

    expect(store.claimNextMindsTask()).toEqual({ disposition: 'none' });
  });

  it('atomically commits initial unknown, reconciliation, and repeated unknown without a new Gate receipt', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(2_100, {
      safetyPolicy: {
        ...confirmedPreparationFixture(2_100).safetyPolicy,
        maxAttemptedSendsPerWindow: 8,
      },
    });
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 2_110);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    const startedInput = confirmedMindsStartedBundleFixture(
      preparation,
      bundle,
      2_120,
    );
    store.beginConfirmedMindsTaskAttempt(startedInput);
    const gateCount = store.listGateReceipts(preparation.workspaceId).length;
    const initialUnknown = unknownMindsSettlementFixture(
      preparation,
      bundle,
      startedInput,
      2_130,
    );

    expect(
      store.commitInitialMindsTaskUnknown({
        actionId: preparation.actionId,
        interactionId: startedInput.startedAudit.interactionId,
        unknownSettlementEvent: initialUnknown.event,
        unknownAudit: initialUnknown.audit,
      }).disposition,
    ).toBe('committed');
    expect(
      store.commitInitialMindsTaskUnknown({
        actionId: preparation.actionId,
        interactionId: startedInput.startedAudit.interactionId,
        unknownSettlementEvent: initialUnknown.event,
        unknownAudit: initialUnknown.audit,
      }).disposition,
    ).toBe('already_committed');
    expect(store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )).toMatchObject({ actionState: 'completion_unknown' });

    const reconcilingEvent = reconcilingMindsEventFixture(
      preparation,
      bundle,
      2_140,
    );
    expect(
      store.beginMindsTaskReconciliation({
        actionId: preparation.actionId,
        reconcilingEvent,
      }).disposition,
    ).toBe('committed');
    expect(store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )).toMatchObject({ actionState: 'reconciling' });

    const laterUnknown = unknownMindsSettlementFixture(
      preparation,
      bundle,
      startedInput,
      2_150,
      '2026-08-12T00:00:40.000Z',
      true,
    );
    expect(
      store.finishMindsTaskReconciliationUnknown({
        actionId: preparation.actionId,
        unknownSettlementEvent: laterUnknown.event,
      }).disposition,
    ).toBe('committed');
    expect(store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )).toMatchObject({ actionState: 'completion_unknown' });
    expect(
      store.listMindsAuditRecordsForAction(
        preparation.workspaceId,
        preparation.actionId,
      ).filter(
        (record) =>
          (record as Record<string, JsonValue>)['phase'] ===
          'COMPLETION_UNKNOWN',
      ),
    ).toHaveLength(1);
    expect(store.listGateReceipts(preparation.workspaceId)).toHaveLength(gateCount);

    store.close();
    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('verified');
    expect(reopened.claimNextMindsTask()).toMatchObject({
      disposition: 'recover_only',
      task: { recoveryCycleOrdinal: 1 },
    });
  });

  it('rolls back unknown settlement and projection when its paired audit conflicts', () => {
    const directory = taskDirectory();
    const store = openStore(join(directory, 'continuum.sqlite'));
    const preparation = confirmedPreparationFixture(2_160, {
      safetyPolicy: {
        ...confirmedPreparationFixture(2_160).safetyPolicy,
        maxAttemptedSendsPerWindow: 8,
      },
    });
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 2_170);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    const startedInput = confirmedMindsStartedBundleFixture(preparation, bundle, 2_180);
    store.beginConfirmedMindsTaskAttempt(startedInput);
    const unknown = unknownMindsSettlementFixture(
      preparation,
      bundle,
      startedInput,
      2_190,
    );
    const driftedAudit = {
      ...unknown.audit,
      record: {
        ...(unknown.audit.record as Record<string, JsonValue>),
        requestSha256: DIGEST,
      },
    };

    expect(() =>
      store.commitInitialMindsTaskUnknown({
        actionId: preparation.actionId,
        interactionId: startedInput.startedAudit.interactionId,
        unknownSettlementEvent: unknown.event,
        unknownAudit: driftedAudit,
      }),
    ).toThrow(/audit.*Preparation|audit.*match|index/iu);
    expect(store.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    )).toMatchObject({ actionState: 'started' });
    expect(
      store.listMindsAuditRecordsForAction(
        preparation.workspaceId,
        preparation.actionId,
      ),
    ).toHaveLength(1);
  });

  it('fails closed on reopen when a Preparation loses its exact requested Action', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(1_100);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 1_110);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    store.close();
    const before = readFileSync(databasePath);

    tamperPreparedMindsDatabase(databasePath, `
      DROP TRIGGER action_events_no_delete;
      DELETE FROM action_events
      WHERE action_id = '${preparation.actionId}' AND event_kind = 'requested';
      CREATE TRIGGER action_events_no_delete
      BEFORE DELETE ON action_events
      BEGIN
        SELECT RAISE(ABORT, 'action_events is append-only');
      END;
    `);
    const tampered = readFileSync(databasePath);
    expect(tampered.equals(before)).toBe(false);

    const reopened = openStore(databasePath, { inspectOnly: true });
    expect(reopened.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(reopened.status().issues.join('\n')).toMatch(
      /Prepared Minds task.*requested.*authorized|action event sequence gap/u,
    );
    reopened.close();
    expect(readFileSync(databasePath).equals(tampered)).toBe(true);
  });

  it('fails closed on reopen when STARTED loses its uniquely paired v2 audit', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(1_120);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 1_130);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    seedConfirmedMindsStarted(store, preparation, bundle, 1_140);
    store.close();

    tamperPreparedMindsDatabase(databasePath, `
      DROP TRIGGER mind_audit_events_no_delete;
      DELETE FROM mind_audit_events
      WHERE action_id = '${preparation.actionId}' AND phase = 'STARTED';
      CREATE TRIGGER mind_audit_events_no_delete
      BEFORE DELETE ON mind_audit_events
      BEGIN
        SELECT RAISE(ABORT, 'mind_audit_events is append-only');
      END;
    `);
    const afterTamper = readFileSync(databasePath);

    const reopened = openStore(databasePath, { inspectOnly: true });
    expect(reopened.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(reopened.status().issues.join('\n')).toMatch(
      /Prepared Minds task.*STARTED.*v2 audit/u,
    );
    reopened.close();
    expect(readFileSync(databasePath).equals(afterTamper)).toBe(true);
  });

  it('fails closed on reopen when the STARTED Action drifts its fixed service actor', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(1_150);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 1_160);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    seedConfirmedMindsStarted(store, preparation, bundle, 1_170);
    store.close();

    const raw = new DatabaseSync(databasePath, { defensive: false });
    try {
      const row = raw
        .prepare(
          `SELECT action_sequence, event_json FROM action_events
           WHERE action_id = ? AND event_kind = 'started'`,
        )
        .get(preparation.actionId) as {
        action_sequence: number;
        event_json: string;
      };
      const event = JSON.parse(row.event_json) as ActionEvent;
      const drifted = {
        ...event,
        actorPrincipalId: prefixedId('svc', 99_900),
      };
      raw.exec('DROP TRIGGER action_events_no_update');
      raw
        .prepare(
          `UPDATE action_events SET event_json = ?, event_digest = ?
           WHERE action_sequence = ?`,
        )
        .run(
          canonicalJson(drifted as unknown as JsonValue),
          sha256CanonicalJson(drifted),
          row.action_sequence,
        );
      raw.exec(`
        CREATE TRIGGER action_events_no_update
        BEFORE UPDATE ON action_events
        BEGIN
          SELECT RAISE(ABORT, 'action_events is append-only');
        END;
      `);
    } finally {
      raw.close();
    }

    const reopened = openStore(databasePath, { inspectOnly: true });
    expect(reopened.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(reopened.status().issues.join('\n')).toMatch(
      /Prepared Minds task.*STARTED.*fixed authority/u,
    );
  });

  it('fails closed on duplicate STARTED and duplicate original action.request receipt', () => {
    const duplicateStartedPath = join(taskDirectory(), 'continuum.sqlite');
    const first = openStore(duplicateStartedPath);
    const preparation = confirmedPreparationFixture(1_180);
    const bundle = confirmedAuthorizationBundleFixture(first, preparation, 1_190);
    first.commitConfirmedMindsTaskAuthorization(bundle);
    const started = seedConfirmedMindsStarted(first, preparation, bundle, 1_200);
    first.close();
    const duplicate = {
      ...started,
      actionEventId: prefixedId('ace', 1_201),
    };
    tamperPreparedMindsDatabase(duplicateStartedPath, `
      INSERT INTO action_events (
        action_event_id, action_id, workspace_id, event_kind,
        capability_id, effect_key, attempt_number, proposal_id,
        event_json, event_digest, created_at
      ) VALUES (
        '${duplicate.actionEventId}', '${duplicate.actionId}',
        '${duplicate.workspaceId}', 'started', '${duplicate.capabilityId}',
        '${duplicate.effectKey}', 1, '${duplicate.proposalId}',
        '${canonicalJson(duplicate as unknown as JsonValue)}',
        '${sha256CanonicalJson(duplicate)}', '${duplicate.occurredAt}'
      );
    `);
    const duplicateStarted = openStore(duplicateStartedPath, {
      inspectOnly: true,
    });
    expect(duplicateStarted.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(duplicateStarted.status().issues.join('\n')).toMatch(
      /more than one STARTED|illegally leaves state started/u,
    );

    const duplicateReceiptPath = join(taskDirectory(), 'continuum.sqlite');
    const second = openStore(duplicateReceiptPath);
    const secondPreparation = confirmedPreparationFixture(1_210);
    const secondBundle = confirmedAuthorizationBundleFixture(
      second,
      secondPreparation,
      1_220,
    );
    second.commitConfirmedMindsTaskAuthorization(secondBundle);
    second.close();
    tamperPreparedMindsDatabase(duplicateReceiptPath, `
      INSERT INTO gate_receipts (
        proposal_id, request_id, workspace_id, capability_id,
        principal_kind, principal_id, verdict, outcome,
        receipt_format_version, execution_input_json, execution_input_digest,
        proposal_json, proposal_digest, decision_json, decision_digest,
        receipt_json, receipt_digest, created_at
      )
      SELECT proposal_id, request_id, workspace_id, capability_id,
             principal_kind, principal_id, verdict, outcome,
             receipt_format_version, execution_input_json,
             execution_input_digest, proposal_json, proposal_digest,
             decision_json, decision_digest, receipt_json, receipt_digest,
             created_at
      FROM gate_receipts WHERE proposal_id = '${secondBundle.proposal.proposalId}';
    `);
    const duplicateReceipt = openStore(duplicateReceiptPath, {
      inspectOnly: true,
    });
    expect(duplicateReceipt.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(duplicateReceipt.status().issues.join('\n')).toMatch(
      /exactly one original action.request receipt/u,
    );
  });

  it('fails closed when the original action.request receipt is missing', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(1_225);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 1_226);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    store.close();
    tamperPreparedMindsDatabase(databasePath, `
      DROP TRIGGER gate_receipts_no_delete;
      DELETE FROM gate_receipts
      WHERE proposal_id = '${bundle.proposal.proposalId}';
      CREATE TRIGGER gate_receipts_no_delete
      BEFORE DELETE ON gate_receipts
      BEGIN
        SELECT RAISE(ABORT, 'gate_receipts is append-only');
      END;
    `);
    const reopened = openStore(databasePath, { inspectOnly: true });
    expect(reopened.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(reopened.status().issues.join('\n')).toMatch(
      /exactly one original action.request receipt/u,
    );
  });

  it('fails closed on a self-consistently rehashed STARTED v2 audit drift', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(1_230);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 1_240);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    seedConfirmedMindsStarted(store, preparation, bundle, 1_250);
    store.close();
    const raw = new DatabaseSync(databasePath, { defensive: false });
    try {
      const row = raw
        .prepare(
          `SELECT audit_sequence, record_json FROM mind_audit_events
           WHERE action_id = ? AND phase = 'STARTED'`,
        )
        .get(preparation.actionId) as {
        audit_sequence: number;
        record_json: string;
      };
      const record = JSON.parse(row.record_json) as Record<string, JsonValue>;
      const drifted = { ...record, requestSha256: DIGEST };
      raw.exec('DROP TRIGGER mind_audit_events_no_update');
      raw
        .prepare(
          `UPDATE mind_audit_events SET record_json = ?, record_digest = ?
           WHERE audit_sequence = ?`,
        )
        .run(
          canonicalJson(drifted),
          sha256CanonicalJson(drifted),
          row.audit_sequence,
        );
      raw.exec(`
        CREATE TRIGGER mind_audit_events_no_update
        BEFORE UPDATE ON mind_audit_events
        BEGIN
          SELECT RAISE(ABORT, 'mind_audit_events is append-only');
        END;
      `);
    } finally {
      raw.close();
    }
    const reopened = openStore(databasePath, { inspectOnly: true });
    expect(reopened.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(reopened.status().issues.join('\n')).toMatch(
      /STARTED v2 audit drifts Preparation or Action/u,
    );
  });

  it('fails closed when the rebuildable Action projection drifts from Prepared authority', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(1_255);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 1_256);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    store.close();
    tamperPreparedMindsDatabase(databasePath, `
      UPDATE action_state SET state = 'started', attempt_number = 1
      WHERE action_id = '${preparation.actionId}';
    `);
    const reopened = openStore(databasePath, { inspectOnly: true });
    expect(reopened.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(reopened.status().issues.join('\n')).toMatch(
      /action projection row.*diverges from the journal/u,
    );
  });

  it('rejects an orphan Minds Action and ordinary open makes no authority write on failure', () => {
    const databasePath = join(taskDirectory(), 'continuum.sqlite');
    const store = openStore(databasePath);
    const preparation = confirmedPreparationFixture(1_260);
    const bundle = confirmedAuthorizationBundleFixture(store, preparation, 1_270);
    store.commitConfirmedMindsTaskAuthorization(bundle);
    store.close();
    tamperPreparedMindsDatabase(databasePath, `
      DROP TRIGGER minds_task_preparations_no_delete;
      DELETE FROM minds_task_preparations
      WHERE action_id = '${preparation.actionId}';
      CREATE TRIGGER minds_task_preparations_no_delete
      BEFORE DELETE ON minds_task_preparations
      BEGIN
        SELECT RAISE(ABORT, 'minds_task_preparations is append-only');
      END;
    `);
    const beforeOpen = readFileSync(databasePath);
    const reopened = openStore(databasePath);
    expect(reopened.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(reopened.status().issues.join('\n')).toMatch(
      /Minds task Action.*no confirmed Preparation/u,
    );
    reopened.close();
    expect(readFileSync(databasePath).equals(beforeOpen)).toBe(true);
  });

  it('bootstraps schema 14 with explicit Minds task capability and four append-only journals', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const store = openStore(databasePath);

    expect(CONTINUUM_SQLITE_SCHEMA_VERSION).toBe(14);
    expect(store.status().schemaCapabilities).toEqual({
      mindsTaskAuthority: 'available_schema_14',
    });
    expect(readUserVersion(databasePath)).toBe(14);

    const database = new DatabaseSync(databasePath, { readOnly: true });
    try {
      const tables = new Set(
        (database
          .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
          .all() as { name: string }[]).map(({ name }) => name),
      );
      expect(tables).toEqual(
        expect.objectContaining({
          size: expect.any(Number),
        }),
      );
      for (const table of [
        'minds_task_preparations',
        'minds_task_control_events',
        'minds_task_notification_events',
        'minds_operational_results',
      ]) {
        expect(tables.has(table)).toBe(true);
      }
      const auditColumns = new Set(
        (database.prepare("PRAGMA table_info('mind_audit_events')").all() as {
          name: string;
        }[]).map(({ name }) => name),
      );
      expect(auditColumns.has('action_id')).toBe(true);
      expect(auditColumns.has('preparation_id')).toBe(true);
      expect(auditColumns.has('task_variant')).toBe(true);
    } finally {
      database.close();
    }
  });

  it.each([
    [
      'append-only trigger',
      'DROP TRIGGER minds_task_preparations_no_delete',
      "SELECT 1 FROM sqlite_schema WHERE type = 'trigger' AND name = 'minds_task_preparations_no_delete'",
    ],
    [
      'task identity index',
      'DROP INDEX minds_task_preparations_workspace_created',
      "SELECT 1 FROM sqlite_schema WHERE type = 'index' AND name = 'minds_task_preparations_workspace_created'",
    ],
  ])(
    'rejects a Schema 14 database missing its %s instead of silently repairing it',
    (_objectKind, tamperSql, presenceSql) => {
      const directory = taskDirectory();
      const databasePath = join(directory, 'continuum.sqlite');
      const initial = openStore(databasePath);
      initial.close();

      const raw = new DatabaseSync(databasePath);
      try {
        raw.exec(tamperSql);
        expect(raw.prepare(presenceSql).get()).toBeUndefined();
      } finally {
        raw.close();
      }

      expect(() => openStore(databasePath)).toThrow(
        /Schema 14 Minds task authority schema shape is incomplete/u,
      );

      const after = new DatabaseSync(databasePath, { readOnly: true });
      try {
        expect(after.prepare(presenceSql).get()).toBeUndefined();
      } finally {
        after.close();
      }
    },
  );

  it('reports a tampered Schema 14 manifest during byte-preserving inspection', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const initial = openStore(databasePath);
    initial.close();

    const raw = new DatabaseSync(databasePath);
    try {
      raw.exec('DROP TRIGGER minds_task_preparations_no_delete');
    } finally {
      raw.close();
    }
    const before = readFileSync(databasePath);

    const inspection = openStore(databasePath, { inspectOnly: true });
    expect(inspection.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      issues: expect.arrayContaining([
        expect.stringMatching(/Schema 14 Minds task authority schema shape is incomplete/u),
      ]),
    });
    inspection.close();

    expect(readFileSync(databasePath).equals(before)).toBe(true);
  });

  it('rejects a same-named non-STRICT task journal instead of accepting an inert shape', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const initial = openStore(databasePath);
    initial.close();

    const raw = new DatabaseSync(databasePath);
    try {
      raw.exec(`
        DROP TABLE minds_operational_results;
        CREATE TABLE minds_operational_results (
          result_sequence INTEGER PRIMARY KEY,
          result_id TEXT,
          action_id TEXT,
          workspace_id TEXT,
          task_variant TEXT,
          result_kind TEXT,
          authority_effect TEXT,
          interaction_id TEXT,
          reply_fingerprint TEXT,
          record_json TEXT,
          record_digest TEXT,
          created_at TEXT
        );
      `);
      const table = raw
        .prepare(
          `SELECT strict FROM pragma_table_list
           WHERE schema = 'main' AND name = 'minds_operational_results'`,
        )
        .get() as { strict: number };
      expect(table.strict).toBe(0);
    } finally {
      raw.close();
    }

    expect(() => openStore(databasePath)).toThrow(
      /Schema 14 Minds task authority schema shape is incomplete/u,
    );
  });

  it('rejects a Schema 14 audit table whose all-or-none v2 index constraint was removed', () => {
    const directory = taskDirectory();
    const databasePath = join(directory, 'continuum.sqlite');
    const initial = openStore(databasePath);
    initial.close();

    const raw = new DatabaseSync(databasePath);
    try {
      raw.exec(`
        DROP TABLE mind_audit_events;
        CREATE TABLE mind_audit_events (
          audit_sequence INTEGER PRIMARY KEY,
          interaction_id TEXT NOT NULL,
          phase TEXT NOT NULL,
          task TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          reply_fingerprint TEXT,
          action_id TEXT,
          preparation_id TEXT,
          task_variant TEXT,
          record_json TEXT NOT NULL CHECK (json_valid(record_json)),
          record_digest TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE (interaction_id, phase)
        ) STRICT;
        CREATE UNIQUE INDEX mind_audit_completed_capture_reply
          ON mind_audit_events (reply_fingerprint)
          WHERE phase = 'COMPLETED' AND task = 'capture';
        CREATE INDEX mind_audit_workspace_sequence
          ON mind_audit_events (workspace_id, audit_sequence);
        CREATE UNIQUE INDEX mind_audit_v2_action_phase
          ON mind_audit_events (workspace_id, action_id, phase)
          WHERE action_id IS NOT NULL;
      `);
    } finally {
      raw.close();
    }

    expect(() => openStore(databasePath)).toThrow(
      /Schema 14 Minds task authority schema shape is incomplete/u,
    );
  });

  it('keeps a v13 pair operable and byte-profile compatible without automatic migration', () => {
    expect(
      createHash('sha256')
        .update(CONTINUUM_SQLITE_SCHEMA_V13_COMPAT)
        .digest('hex'),
    ).toBe('c5100671ff349473b6c05572645c09d75713717121e98ff8e0f0a6cb48c79cc3');
    const { databasePath, anchorPath } = createV13Pair();
    const store = openStore(databasePath, {
      journalAnchorPath: anchorPath,
      clock: () => '2026-08-12T00:00:01.000Z',
    });
    expect(store.status().schemaCapabilities).toEqual({
      mindsTaskAuthority: 'unavailable_schema_13',
    });
    store.appendMindsAuditRecord({
      interactionId: INTERACTION_ID,
      phase: 'STARTED',
      task: 'capture',
      workspaceId: WORKSPACE_ID,
      replyFingerprint: null,
      createdAt: CREATED_AT,
      record: {
        protocol: 'continuum.minds-audit.v1',
        interactionId: INTERACTION_ID,
        phase: 'STARTED',
        task: 'capture',
        workspaceId: WORKSPACE_ID,
        replyFingerprint: null,
        occurredAt: CREATED_AT,
      },
    });
    store.close();

    expect(readUserVersion(databasePath)).toBe(13);
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v4');
    const raw = new DatabaseSync(databasePath, { readOnly: true });
    try {
      const v14Tables = raw
        .prepare(
          `SELECT name FROM sqlite_schema
           WHERE name IN (
             'minds_task_preparations', 'minds_task_control_events',
             'minds_task_notification_events', 'minds_operational_results'
           )`,
        )
        .all();
      expect(v14Tables).toEqual([]);
    } finally {
      raw.close();
    }
  });

  it('rejects a v14-required open before touching a v13 database or Anchor', () => {
    const { databasePath, anchorPath } = createV13Pair();
    const before = artifactSnapshot(databasePath, anchorPath);
    expect(() =>
      ContinuumSQLiteStore.open({
        databasePath,
        journalAnchorPath: anchorPath,
        requireMindsTaskAuthority: true,
      }),
    ).toThrow(/MINDS_TASK_MIGRATION_REQUIRED/u);
    expect(artifactSnapshot(databasePath, anchorPath)).toEqual(before);
  });

  it('verifies the v13 database and Anchor pair before an authorized clone migration', () => {
    const first = createV13Pair();
    const second = createV13Pair();
    const before = artifactSnapshot(first.databasePath, second.anchorPath);
    expect(() =>
      ContinuumSQLiteStore.open({
        databasePath: first.databasePath,
        journalAnchorPath: second.anchorPath,
        allowSchemaMigration: true,
      }),
    ).toThrow(/pre-migration v13.*Anchor verification failed/u);
    expect(artifactSnapshot(first.databasePath, second.anchorPath)).toEqual(before);
    expect(readUserVersion(first.databasePath)).toBe(13);
    expect(readAnchorProtocol(second.anchorPath)).toBe(
      'continuum.journal-anchor.v4',
    );
  });

  it('refuses an Anchor-bound v13 migration when its Anchor path is omitted', () => {
    const { databasePath, anchorPath } = createV13Pair();
    const before = artifactSnapshot(databasePath, anchorPath);
    expect(() =>
      ContinuumSQLiteStore.open({
        databasePath,
        allowSchemaMigration: true,
      }),
    ).toThrow(/Anchor-bound Schema 13 migration requires its existing Anchor path/u);
    expect(readUserVersion(databasePath)).toBe(13);
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v4');
    expect(artifactSnapshot(databasePath, anchorPath)).toEqual(before);
  });

  it('refuses to promote a v13 pair whose legacy Anchor does not cover every v13 authority journal', () => {
    const { databasePath, anchorPath } = createV13Pair();
    const anchor = new DatabaseSync(anchorPath);
    try {
      const latest = anchor
        .prepare(
          `SELECT database_instance_id, created_at
           FROM anchor_checkpoints ORDER BY checkpoint_sequence DESC LIMIT 1`,
        )
        .get() as { database_instance_id: string; created_at: string };
      const v1Payload: JsonValue = [];
      anchor
        .prepare(
          `INSERT INTO anchor_checkpoints (
             database_instance_id, heads_json, heads_digest, created_at
           ) VALUES (?, ?, ?, ?)`,
        )
        .run(
          latest.database_instance_id,
          canonicalJson(v1Payload),
          sha256CanonicalJson(v1Payload),
          latest.created_at,
        );
    } finally {
      anchor.close();
    }
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v1');
    const before = artifactSnapshot(databasePath, anchorPath);

    expect(() =>
      openStore(databasePath, {
        journalAnchorPath: anchorPath,
        allowSchemaMigration: true,
      }),
    ).toThrow(/Schema 13 migration requires.*Anchor v4/u);
    expect(artifactSnapshot(databasePath, anchorPath)).toEqual(before);
    expect(readUserVersion(databasePath)).toBe(13);
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v1');
  });

  it('atomically rolls back Schema 14 when the Anchor v5 checkpoint fails', () => {
    const { databasePath, anchorPath } = createV13Pair();
    const anchor = new DatabaseSync(anchorPath);
    try {
      anchor.exec(`
        CREATE TRIGGER fail_schema_14_anchor_checkpoint
        BEFORE INSERT ON anchor_checkpoints
        BEGIN
          SELECT RAISE(ABORT, 'injected Anchor v5 checkpoint failure');
        END;
      `);
    } finally {
      anchor.close();
    }
    const beforeMigration = artifactSnapshot(databasePath, anchorPath);

    let migrationError: unknown;
    try {
      const attempted = openStore(databasePath, {
        journalAnchorPath: anchorPath,
        allowSchemaMigration: true,
      });
      attempted.close();
    } catch (error) {
      migrationError = error;
    }

    // Both artifacts must stay on the last complete pair. A v14 primary with
    // a v4 Anchor is never an acceptable failed-migration state.
    expect(readUserVersion(databasePath)).toBe(13);
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v4');
    const raw = new DatabaseSync(databasePath, { readOnly: true });
    try {
      expect(
        (raw.prepare("PRAGMA table_info('mind_audit_events')").all() as {
          name: string;
        }[]).map(({ name }) => name),
      ).not.toEqual(
        expect.arrayContaining(['action_id', 'preparation_id', 'task_variant']),
      );
      expect(
        raw
          .prepare(
            `SELECT name FROM sqlite_schema
             WHERE type = 'table' AND name IN (
               'minds_task_preparations', 'minds_task_control_events',
               'minds_task_notification_events', 'minds_operational_results'
             )`,
          )
          .all(),
      ).toEqual([]);
    } finally {
      raw.close();
    }
    expect(migrationError).toBeInstanceOf(Error);
    expect((migrationError as Error).message).toMatch(
      /injected Anchor v5 checkpoint failure/u,
    );
    expect(artifactSnapshot(databasePath, anchorPath)).toEqual(beforeMigration);

    const recovered = openStore(databasePath, { journalAnchorPath: anchorPath });
    expect(recovered.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      schemaCapabilities: {
        mindsTaskAuthority: 'unavailable_schema_13',
      },
    });
  });

  it('fails closed on the v14-primary/v4-Anchor signature of an interrupted legacy migration', () => {
    const { databasePath, anchorPath } = createV13Pair();
    const primary = new DatabaseSync(databasePath);
    try {
      // Reproduce the exact state the old primary-first migration left when
      // its later Anchor checkpoint failed.
      primary.exec(CONTINUUM_SQLITE_V13_TO_V14);
    } finally {
      primary.close();
    }
    expect(readUserVersion(databasePath)).toBe(14);
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v4');

    const interrupted = openStore(databasePath, {
      journalAnchorPath: anchorPath,
    });
    expect(interrupted.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
      journalTailAnchor: 'failed',
    });
    expect(interrupted.status().issues.join('\n')).toMatch(
      /Schema 14 primary.*Anchor v4.*incomplete migration/u,
    );
  });

  it('fails closed when Schema 14 is paired with any pre-v5 Anchor payload', () => {
    const directory = taskDirectory();
    const databaseDirectory = join(directory, 'database');
    const anchorDirectory = join(directory, 'anchor');
    mkdirSync(databaseDirectory);
    mkdirSync(anchorDirectory);
    const databasePath = join(databaseDirectory, 'continuum.sqlite');
    const anchorPath = join(anchorDirectory, 'continuum-anchor.sqlite');

    const initial = openStore(databasePath, {
      journalAnchorPath: anchorPath,
      allowJournalAnchorBootstrap: true,
      clock: () => CREATED_AT,
    });
    expect(initial.status().journalTailAnchor).toBe('verified');
    initial.close();

    const anchor = new DatabaseSync(anchorPath);
    try {
      const latest = anchor
        .prepare(
          `SELECT database_instance_id, created_at
           FROM anchor_checkpoints ORDER BY checkpoint_sequence DESC LIMIT 1`,
        )
        .get() as { database_instance_id: string; created_at: string };
      const legacyPayload: JsonValue = [];
      anchor
        .prepare(
          `INSERT INTO anchor_checkpoints (
             database_instance_id, heads_json, heads_digest, created_at
           ) VALUES (?, ?, ?, ?)`,
        )
        .run(
          latest.database_instance_id,
          canonicalJson(legacyPayload),
          sha256CanonicalJson(legacyPayload),
          latest.created_at,
        );
    } finally {
      anchor.close();
    }

    const mismatched = openStore(databasePath, {
      journalAnchorPath: anchorPath,
    });
    expect(mismatched.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
      journalTailAnchor: 'failed',
    });
    expect(mismatched.status().issues.join('\n')).toMatch(
      /Schema 14 primary.*Anchor v1.*incomplete migration/u,
    );
  });

  it('rejects indexed v2 Minds audit writes on v13 and preserves v1 JSON during explicit clone migration', () => {
    const { databasePath, anchorPath } = createV13Pair();
    const v13 = openStore(databasePath, { journalAnchorPath: anchorPath });
    const v2Record = {
      protocol: 'continuum.minds-audit.v2',
      interactionId: INTERACTION_ID,
      phase: 'STARTED',
      task: 'explanation',
      workspaceId: WORKSPACE_ID,
      replyFingerprint: null,
      occurredAt: CREATED_AT,
      actionId: ACTION_ID,
      preparationId: PREPARATION_ID,
      taskVariant: 'explanation.memory_conflict',
    } as const;
    expect(() =>
      v13.appendMindsAuditRecord({
        interactionId: INTERACTION_ID,
        phase: 'STARTED',
        task: 'explanation',
        workspaceId: WORKSPACE_ID,
        replyFingerprint: null,
        createdAt: CREATED_AT,
        actionId: ACTION_ID,
        preparationId: PREPARATION_ID,
        taskVariant: 'explanation.memory_conflict',
        record: v2Record,
      }),
    ).toThrow(/MINDS_TASK_MIGRATION_REQUIRED/u);
    v13.close();

    const sourceDatabasePath = `${databasePath}.source-v13`;
    const sourceAnchorPath = `${anchorPath}.source-v4`;
    copyFileSync(databasePath, sourceDatabasePath);
    copyFileSync(anchorPath, sourceAnchorPath);

    const migrated = openStore(databasePath, {
      journalAnchorPath: anchorPath,
      allowSchemaMigration: true,
    });
    migrated.appendMindsAuditRecord({
      interactionId: INTERACTION_ID,
      phase: 'STARTED',
      task: 'explanation',
      workspaceId: WORKSPACE_ID,
      replyFingerprint: null,
      createdAt: CREATED_AT,
      actionId: ACTION_ID,
      preparationId: PREPARATION_ID,
      taskVariant: 'explanation.memory_conflict',
      record: v2Record,
    });
    expect(migrated.listMindsAuditRecordsForAction(WORKSPACE_ID, ACTION_ID)).toEqual([
      v2Record,
    ]);
    migrated.close();
    expect(readUserVersion(databasePath)).toBe(14);
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v5');
    expect(readJournalMode(databasePath)).toBe('delete');
    expect(readJournalMode(anchorPath)).toBe('delete');

    copyFileSync(sourceDatabasePath, databasePath);
    copyFileSync(sourceAnchorPath, anchorPath);
    const restored = openStore(databasePath, { journalAnchorPath: anchorPath });
    expect(restored.status()).toMatchObject({
      authorityIntegrity: 'verified',
      schemaCapabilities: {
        mindsTaskAuthority: 'unavailable_schema_13',
      },
    });
    restored.close();
    expect(readUserVersion(databasePath)).toBe(13);
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v4');
  });

  it.each([
    ['minds_task_preparations', 'preparation_sequence'],
    ['minds_task_control_events', 'control_sequence'],
    ['minds_task_notification_events', 'notification_sequence'],
    ['minds_operational_results', 'result_sequence'],
  ] as const)('detects a truncated %s tail through Anchor v5', (table, sequence) => {
    const directory = taskDirectory();
    const databaseDirectory = join(directory, 'database');
    const anchorDirectory = join(directory, 'anchor');
    mkdirSync(databaseDirectory);
    mkdirSync(anchorDirectory);
    const databasePath = join(databaseDirectory, 'continuum.sqlite');
    const anchorPath = join(anchorDirectory, 'continuum-anchor.sqlite');

    const initial = openStore(databasePath);
    if (table === 'minds_task_preparations') {
      const preparation = confirmedPreparationFixture(20_000);
      initial.commitConfirmedMindsTaskAuthorization(
        confirmedAuthorizationBundleFixture(initial, preparation, 20_100),
      );
    }
    initial.close();
    if (table !== 'minds_task_preparations') {
      insertAuthorityFixture(databasePath, table);
    }
    const anchored = openStore(databasePath, {
      journalAnchorPath: anchorPath,
      allowJournalAnchorBootstrap: true,
      clock: () => CREATED_AT,
    });
    expect(anchored.status().journalTailAnchor).toBe('verified');
    anchored.close();
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v5');

    const raw = new DatabaseSync(databasePath);
    try {
      expect(() =>
        raw.exec(`UPDATE ${table} SET ${sequence} = ${sequence}`),
      ).toThrow(/append-only/u);
      raw.exec(`DROP TRIGGER ${table}_no_delete`);
      raw.exec(
        `DELETE FROM ${table}
         WHERE ${sequence} = (SELECT MAX(${sequence}) FROM ${table})`,
      );
      // Restore the released schema object so this case isolates the Anchor
      // tail check. Missing triggers have their own fail-closed regression
      // above and must no longer be silently repaired during open.
      raw.exec(`
        CREATE TRIGGER ${table}_no_delete
        BEFORE DELETE ON ${table}
        BEGIN
          SELECT RAISE(ABORT, '${table} is append-only');
        END;
      `);
    } finally {
      raw.close();
    }
    const damaged = openStore(databasePath, { journalAnchorPath: anchorPath });
    expect(damaged.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(damaged.status().issues.join('\n')).toMatch(/external journal anchor/u);
  });
});
