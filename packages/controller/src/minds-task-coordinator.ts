import {
  ActionEventSchema,
  ActionIdSchema,
  CanonicalTimestampSchema,
  ConfirmedMindsTaskPreparationSchema,
  ExecutionReceiptSchema,
  MindsTaskControlEventSchema,
  MindsTaskGateExecutionReferenceSchema,
  MindsTaskProviderRequestV2Schema,
  MindsTaskSafetyPolicySchema,
  PrincipalBindingSchema,
  RequestIdSchema,
  SelectedMemoryBindingSchema,
  Sha256DigestSchema,
  WorkspaceAuthorityHeadSchema,
  WorkspaceIdSchema,
  mindsCapabilityIdForVariant,
  type ActionEvent,
  type ConfirmedMindsTaskPreparation,
  type ExecutionReceipt,
  type MindsTaskControlEvent,
  type MindsTaskGateExecutionReference,
  type MindsTaskSafetyPolicy,
  type PolicyDecision,
  type PrincipalBinding,
  type ProposalEnvelope,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import type {
  ConfirmedMindsTaskAuthorizationInput,
  MindsTaskProjection,
} from '@continuum/storage-sqlite';
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
} from 'node:fs';
import { dirname, isAbsolute, join, parse as parsePath } from 'node:path';
import { z } from 'zod';

import { deterministicId } from './ids.js';
import type { MindsTaskPreparationPreview } from './minds-task-preparation.js';
import { evaluateMindsTaskSafety } from './minds-task-safety.js';
import {
  assertPlatformValidatorsPassing,
  validateCreationPlatformContract,
} from './platform-validators.js';
import type { CompiledProposal } from './proposal-gate.js';
import { CONTINUUM_API_CONTROLLER_SERVICE_ID } from './service-identities.js';

const fail = (message: string): never => {
  throw new Error(message);
};

/** Production remains fail-closed until an explicit rollout raises the cap. */
export const DEFAULT_MINDS_TASK_SAFETY_POLICY = Object.freeze(
  MindsTaskSafetyPolicySchema.parse({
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
    maxAttemptedSendsPerWindow: 0,
    maxSendDelayMs: 600_000,
    allowOneDifferentAliasOverride: true,
  }),
);

export interface MindsTaskConfirmationPresentation {
  readonly protocol: 'continuum.minds-task-authorization-presentation.v1';
  readonly rendererVersion: 1;
  readonly preparationPreview: MindsTaskPreparationPreview['presentation'];
  readonly identities: {
    readonly requestId: string;
    readonly preparationId: string;
    readonly actionId: string;
    readonly taskId: string;
  };
  readonly bindings: {
    readonly workspaceId: string;
    readonly mindId: string;
    readonly alias: string;
    readonly transportTask: string;
    readonly taskVariant: string;
    readonly authorityHead: { readonly sequence: number; readonly digest: string };
    readonly prepareRequestSha256: string;
    readonly requestSha256: string;
    readonly payloadSha256: string;
    readonly responseNonceSha256: string;
    readonly previewManifestSha256: string;
  };
  readonly safetyPolicy: MindsTaskSafetyPolicy;
  readonly runtimeAuthorization: ConfirmedMindsTaskPreparation['runtimeAuthorization'];
  readonly confirmationSemantics: {
    readonly confirmedAt: 'SERVER_CLOCK_AT_ATOMIC_CONFIRM';
    readonly sendBy: 'SERVER_CONFIRMED_AT_PLUS_MAX_SEND_DELAY';
    readonly maxSendDelayMs: number;
    readonly providerPostsAuthorized: 1;
    readonly providerPostOccursDuringConfirmation: false;
    readonly confirmationTokenDisplayedOrPersisted: false;
  };
}

const identitiesFor = (
  current: MindsTaskPreparationPreview,
): { readonly actionId: string; readonly preparationId: string } => {
  const actionId = deterministicId('acn', 'continuum.minds-task-action.v1', [
    current.workspaceId,
    current.taskVariant,
    current.requestId,
  ]);
  return {
    actionId,
    preparationId: `mtp_${actionId.slice('acn_'.length)}`,
  };
};

const runtimeAuthorizationFor = (
  current: MindsTaskPreparationPreview,
  actionId: string,
  preparationId: string,
): ConfirmedMindsTaskPreparation['runtimeAuthorization'] => ({
  protocol: 'continuum.minds-task-runtime-authorization.v1',
  preparationId,
  actionId,
  requestSha256: current.requestSha256,
  servicePrincipalId: CONTINUUM_API_CONTROLLER_SERVICE_ID,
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
});

const validatePreview = (
  current: MindsTaskPreparationPreview,
): MindsTaskPreparationPreview => {
  WorkspaceIdSchema.parse(current.workspaceId);
  RequestIdSchema.parse(current.requestId);
  const authorityHead = WorkspaceAuthorityHeadSchema.parse(current.authorityHead);
  const providerRequest = MindsTaskProviderRequestV2Schema.parse(
    current.canonicalProviderRequest,
  );
  const selected = current.selectedMemoryBindings.map((binding) =>
    SelectedMemoryBindingSchema.parse(binding),
  );
  const expectedValidators =
    current.taskVariant === 'creation.continue_work'
      ? validateCreationPlatformContract(
          providerRequest.privateInput['platformContract'],
        )
      : [];
  if (!Array.isArray(current.presentation.validators)) {
    fail('Minds task preview is missing server-computed validators');
  }
  const selectedIds = selected.map(({ memoryId }) => memoryId);
  if (
    current.taskVariant !== providerRequest.taskVariant ||
    current.transportTask !== providerRequest.task ||
    current.presentation.workspaceId !== current.workspaceId ||
    current.presentation.mindId !== current.mindId ||
    current.presentation.alias !== current.alias ||
    current.presentation.transportTask !== current.transportTask ||
    current.presentation.taskVariant !== current.taskVariant ||
    sha256CanonicalJson(
      current.presentation.validators as unknown as JsonValue,
    ) !== sha256CanonicalJson(expectedValidators as unknown as JsonValue) ||
    selectedIds.length !== providerRequest.allowedMemoryIds.length ||
    selectedIds.some((memoryId, index) =>
      memoryId !== providerRequest.allowedMemoryIds[index])
  ) {
    fail('Minds task preview does not bind one exact preparation');
  }
  assertPlatformValidatorsPassing(current.presentation.validators);
  const requestSha256 = sha256CanonicalJson(providerRequest);
  const payloadSha256 = sha256CanonicalJson(providerRequest.privateInput);
  const responseNonceSha256 = `sha256:${sha256Utf8(providerRequest.responseNonce)}`;
  const previewManifestSha256 = sha256CanonicalJson(
    current.presentation as unknown as JsonValue,
  );
  if (
    current.requestSha256 !== requestSha256 ||
    current.payloadSha256 !== payloadSha256 ||
    current.responseNonceSha256 !== responseNonceSha256 ||
    current.renderedManifestSha256 !== previewManifestSha256 ||
    current.presentation.providerRequestSha256 !== requestSha256 ||
    current.authorityHead.sequence !== authorityHead.sequence ||
    current.authorityHead.digest !== authorityHead.digest
  ) {
    fail('Minds task preview digest does not rehash from server-owned content');
  }
  Sha256DigestSchema.parse(current.prepareRequestSha256);
  return current;
};

export const buildMindsTaskConfirmationPresentation = (input: {
  readonly current: MindsTaskPreparationPreview;
  readonly safetyPolicy: MindsTaskSafetyPolicy;
}): MindsTaskConfirmationPresentation => {
  const current = validatePreview(input.current);
  const safetyPolicy = MindsTaskSafetyPolicySchema.parse(input.safetyPolicy);
  const { actionId, preparationId } = identitiesFor(current);
  return cloneAndFreezeJson({
    protocol: 'continuum.minds-task-authorization-presentation.v1',
    rendererVersion: 1,
    preparationPreview: current.presentation,
    identities: {
      requestId: current.requestId,
      preparationId,
      actionId,
      taskId: actionId,
    },
    bindings: {
      workspaceId: current.workspaceId,
      mindId: current.mindId,
      alias: current.alias,
      transportTask: current.transportTask,
      taskVariant: current.taskVariant,
      authorityHead: current.authorityHead,
      prepareRequestSha256: current.prepareRequestSha256,
      requestSha256: current.requestSha256,
      payloadSha256: current.payloadSha256,
      responseNonceSha256: current.responseNonceSha256,
      previewManifestSha256: current.renderedManifestSha256,
    },
    safetyPolicy,
    runtimeAuthorization: runtimeAuthorizationFor(
      current,
      actionId,
      preparationId,
    ),
    confirmationSemantics: {
      confirmedAt: 'SERVER_CLOCK_AT_ATOMIC_CONFIRM',
      sendBy: 'SERVER_CONFIRMED_AT_PLUS_MAX_SEND_DELAY',
      maxSendDelayMs: safetyPolicy.maxSendDelayMs,
      providerPostsAuthorized: 1,
      providerPostOccursDuringConfirmation: false,
      confirmationTokenDisplayedOrPersisted: false,
    },
  } as unknown as JsonValue) as unknown as MindsTaskConfirmationPresentation;
};

interface DeferredMindsGate {
  compileDeferredMindsActionRequest(input: {
    readonly current: MindsTaskPreparationPreview;
    readonly preparation: ConfirmedMindsTaskPreparation;
    readonly principal: PrincipalBinding;
    readonly at: string;
  }): CompiledProposal;
  decide(compiled: CompiledProposal, decidedAtIso: string): PolicyDecision;
}

interface MindsTaskAuthorizationStore {
  status(): {
    readonly databasePath: string;
    readonly journalAnchorPath: string | null;
  };
  getWorkspaceJournalHead(workspaceId: string): {
    readonly sequence: number;
    readonly digest: string;
  };
  listUnresolvedMindsTaskProjectionsForMind(
    workspaceId: string,
    mindId: string,
  ): readonly MindsTaskProjection[];
  countCredentialWideAttemptedMindsSendsSince(sinceIso: string): number;
  commitConfirmedMindsTaskAuthorization(
    input: ConfirmedMindsTaskAuthorizationInput,
  ): { readonly disposition: 'committed' | 'already_committed'; readonly actionId: string };
}

export interface MindsTaskCoordinatorOptions {
  readonly store: MindsTaskAuthorizationStore;
  readonly gate: DeferredMindsGate;
  readonly clock?: () => string;
  /** Trusted server rollout configuration; never sourced from HTTP input. */
  readonly safetyPolicy?: MindsTaskSafetyPolicy;
}

const ConfirmInputSchema = z
  .object({
    current: z.unknown(),
    confirmationToken: z.string().uuid(),
    principal: PrincipalBindingSchema,
    renderedContextSha256: Sha256DigestSchema,
    overrideForActionId: ActionIdSchema.nullable(),
  })
  .strict();

export interface ConfirmMindsTaskInput {
  readonly current: MindsTaskPreparationPreview;
  readonly confirmationToken: string;
  readonly principal: PrincipalBinding;
  readonly renderedContextSha256: string;
  readonly overrideForActionId: string | null;
}

export interface ConfirmedMindsTaskResult {
  readonly actionId: string;
  readonly taskId: string;
  readonly state: 'authorized';
  readonly disposition: 'committed' | 'already_committed';
}

const pathComponents = (path: string): readonly string[] => {
  const root = parsePath(path).root;
  const relative = path.slice(root.length).split('/').filter(Boolean);
  const components: string[] = [root];
  let current = root;
  for (const part of relative) {
    current = join(current, part);
    components.push(current);
  }
  return components;
};

const assertPrivateDirectoryChain = (directory: string): void => {
  for (const component of pathComponents(directory)) {
    const status = lstatSync(component);
    if (status.isSymbolicLink() || !status.isDirectory() || (status.mode & 0o022) !== 0) {
      fail('private authority permissions require non-writable, non-symlink directories');
    }
  }
};

const assertPrivateAuthorityFile = (path: string): void => {
  if (!isAbsolute(path)) fail('private authority permissions require absolute paths');
  assertPrivateDirectoryChain(dirname(path));
  const before = lstatSync(path);
  const getuid = process.getuid;
  if (
    before.isSymbolicLink() ||
    !before.isFile() ||
    before.nlink !== 1 ||
    (typeof getuid === 'function' && before.uid !== getuid.call(process)) ||
    (before.mode & 0o077) !== 0
  ) {
    fail('private authority permissions require owner-only regular files');
  }
  const descriptor = openSync(path, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const opened = fstatSync(descriptor);
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.dev !== before.dev ||
      opened.ino !== before.ino
    ) {
      fail('private authority permissions changed during no-follow verification');
    }
  } finally {
    closeSync(descriptor);
  }
};

export const assertPrivateMindsTaskAuthority = (status: {
  readonly databasePath: string;
  readonly journalAnchorPath: string | null;
}): void => {
  if (status.databasePath === ':memory:') return;
  if (status.journalAnchorPath === null) {
    fail('private authority permissions require a configured journal Anchor');
  }
  for (const path of [
    status.databasePath,
    status.journalAnchorPath,
    `${status.databasePath}-wal`,
    `${status.databasePath}-shm`,
  ]) {
    if (path !== null && existsSync(path)) assertPrivateAuthorityFile(path);
  }
};

const actionEvents = (parts: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly proposal: ProposalEnvelope;
  readonly executionInput: MindsTaskGateExecutionReference;
}): readonly [ActionEvent, ActionEvent] => {
  const { preparation, proposal, executionInput } = parts;
  const base = {
    protocol: 'continuum.action-event.v1' as const,
    actionId: preparation.actionId,
    workspaceId: preparation.workspaceId,
    capabilityId: executionInput.capabilityId,
    effectKey: executionInput.effectKey,
    attemptNumber: 1,
    settlement: null,
    adapterId: null,
    proposalId: proposal.proposalId,
    actorPrincipalId: preparation.confirmedBy,
    occurredAt: preparation.confirmedAt,
  };
  const request = {
    protocol: 'continuum.action-request.v1' as const,
    actionId: preparation.actionId,
    workspaceId: preparation.workspaceId,
    capabilityId: executionInput.capabilityId,
    params: executionInput.params,
    effectKey: executionInput.effectKey,
    scopePath: executionInput.scopePath,
    goalId: null,
    taskId: null,
    expectedOutcomeSha256: null,
    requestedByPrincipalId: preparation.confirmedBy,
    createdAt: preparation.confirmedAt,
  };
  return [
    ActionEventSchema.parse({
      ...base,
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        proposal.proposalId,
        'requested',
      ]),
      kind: 'requested',
      request,
    }),
    ActionEventSchema.parse({
      ...base,
      actionEventId: deterministicId('ace', 'continuum.action-event.v1', [
        proposal.proposalId,
        'authorized',
      ]),
      kind: 'authorized',
      request: null,
    }),
  ];
};

export class MindsTaskCoordinator {
  readonly #store: MindsTaskAuthorizationStore;
  readonly #gate: DeferredMindsGate;
  readonly #clock: () => string;
  readonly #safetyPolicy: MindsTaskSafetyPolicy;

  constructor(options: MindsTaskCoordinatorOptions) {
    this.#store = options.store;
    this.#gate = options.gate;
    this.#clock = options.clock ?? (() => new Date().toISOString());
    this.#safetyPolicy = MindsTaskSafetyPolicySchema.parse(
      options.safetyPolicy ?? DEFAULT_MINDS_TASK_SAFETY_POLICY,
    );
  }

  buildAuthorizationBundle(rawInput: ConfirmMindsTaskInput): ConfirmedMindsTaskAuthorizationInput {
    const parsed = ConfirmInputSchema.parse(rawInput);
    const current = validatePreview(parsed.current as MindsTaskPreparationPreview);
    const principal = PrincipalBindingSchema.parse(parsed.principal);
    if (principal.kind !== 'human' || principal.workspaceId !== current.workspaceId) {
      fail('Minds task confirmation requires the same Workspace human principal');
    }
    const confirmedAt = CanonicalTimestampSchema.parse(this.#clock());
    const currentHead = this.#store.getWorkspaceJournalHead(current.workspaceId);
    if (
      currentHead.sequence !== current.authorityHead.sequence ||
      currentHead.digest !== current.authorityHead.digest
    ) {
      fail('Minds task authority head drifted after preparation');
    }
    assertPrivateMindsTaskAuthority(this.#store.status());
    const confirmationPresentation = buildMindsTaskConfirmationPresentation({
      current,
      safetyPolicy: this.#safetyPolicy,
    });
    const renderedContextSha256 = sha256CanonicalJson(
      confirmationPresentation as unknown as JsonValue,
    );
    if (parsed.renderedContextSha256 !== renderedContextSha256) {
      fail('confirmation hash does not match the controller-rendered presentation');
    }
    const windowStart = new Date(
      Date.parse(confirmedAt) - this.#safetyPolicy.attemptWindowMs,
    ).toISOString();
    const unresolved = this.#store
      .listUnresolvedMindsTaskProjectionsForMind(current.workspaceId, current.mindId)
      .map((projection) => ({
        actionId: projection.preparation.actionId,
        alias: projection.preparation.alias,
        ageMs: Math.max(
          0,
          Date.parse(confirmedAt) - Date.parse(projection.preparation.confirmedAt),
        ),
        responseConflict:
          projection.latestAudit?.['responseConflict'] === true,
      }));
    const safety = evaluateMindsTaskSafety({
      credentialWideAttemptedSendsInWindow:
        this.#store.countCredentialWideAttemptedMindsSendsSince(windowStart),
      requestedAlias: current.alias,
      overrideForActionId: parsed.overrideForActionId,
      policy: this.#safetyPolicy,
      unresolved,
    });
    if (!safety.allowed) fail(`${safety.code}: ${safety.detail}`);

    const { actionId, preparationId } = identitiesFor(current);
    const sendBy = new Date(
      Date.parse(confirmedAt) + this.#safetyPolicy.maxSendDelayMs,
    ).toISOString();
    const preparation = ConfirmedMindsTaskPreparationSchema.parse({
      protocol: 'continuum.confirmed-minds-task-preparation.v1',
      preparationId,
      actionId,
      taskId: actionId,
      requestId: current.requestId,
      workspaceId: current.workspaceId,
      mindId: current.mindId,
      transportTask: current.transportTask,
      taskVariant: current.taskVariant,
      executionMode: 'minds_paid',
      alias: current.alias,
      selectedMemoryBindings: current.selectedMemoryBindings,
      canonicalProviderRequest: current.canonicalProviderRequest,
      payloadSha256: current.payloadSha256,
      prepareRequestSha256: current.prepareRequestSha256,
      requestSha256: current.requestSha256,
      renderedManifestSha256: renderedContextSha256,
      confirmationTokenSha256: `sha256:${sha256Utf8(parsed.confirmationToken)}`,
      authorityHead: current.authorityHead,
      responseNonceSha256: current.responseNonceSha256,
      confirmedBy: principal.principalId,
      confirmedAt,
      sendBy,
      safetyPolicy: this.#safetyPolicy,
      runtimeAuthorization: runtimeAuthorizationFor(
        current,
        actionId,
        preparationId,
      ),
    });
    const compiled = this.#gate.compileDeferredMindsActionRequest({
      current,
      preparation,
      principal,
      at: confirmedAt,
    });
    const executionInput = MindsTaskGateExecutionReferenceSchema.parse(
      compiled.input,
    );
    const decision = this.#gate.decide(compiled, confirmedAt);
    if (
      decision.verdict !== 'CONFIRM_REQUIRED' ||
      decision.axes.effectDomain !== 'external_egress' ||
      decision.axes.requiredApprover !== 'owner_human' ||
      !decision.obligations.requireRenderedContextHash
    ) {
      fail('deferred Minds policy did not require exact external-egress confirmation');
    }
    const events = actionEvents({
      preparation,
      proposal: compiled.proposal,
      executionInput,
    });
    const receipt: ExecutionReceipt = ExecutionReceiptSchema.parse({
      protocol: 'continuum.execution-receipt.v1',
      proposalId: compiled.proposal.proposalId,
      decisionId: decision.decisionId,
      outcome: 'confirmed_executed',
      executionInputSha256: sha256CanonicalJson(executionInput),
      cursorAtExecution: {
        workspaceId: current.workspaceId,
        ...currentHead,
      },
      renderedContextSha256,
      // ExecutionReceipt.eventIds is the legacy evt_ memory-journal link.
      // Action authority is bound separately by this atomic bundle.
      eventIds: [],
      detail: 'Confirmed Minds task authorization committed locally; no Provider operation was performed.',
      completedAt: confirmedAt,
    });
    let overrideEvent: MindsTaskControlEvent | null = null;
    if (safety.allowed && safety.overrideUsed) {
      const unresolvedActionId = safety.unresolvedActionId;
      const seed = deterministicId('ace', 'continuum.minds-task-override.v1', [
        actionId,
        unresolvedActionId,
      ]);
      overrideEvent = MindsTaskControlEventSchema.parse({
        protocol: 'continuum.minds-task-control-event.v1',
        controlEventId: `mtc_${seed.slice('ace_'.length)}`,
        actionId,
        workspaceId: current.workspaceId,
        kind: 'override_granted',
        requestId: null,
        preparationId,
        relatedActionId: unresolvedActionId,
        sourceActionEventId: null,
        reasonCode: 'OWNER_OVERRIDE_GRANTED',
        actorId: principal.principalId,
        occurredAt: confirmedAt,
      });
    }
    return {
      preparation,
      actionEvents: events,
      overrideEvent,
      proposal: compiled.proposal,
      decision,
      receipt,
      executionInput,
    };
  }

  /**
   * Render the only confirmation object accepted by confirm(). The caller
   * supplies no clock, Action identity, runtime tuple, rollout policy, or
   * send window; those remain server-owned and are bound by the returned
   * digest when the UI creates its one-time confirmation challenge.
   */
  renderConfirmation(
    current: MindsTaskPreparationPreview,
  ): MindsTaskConfirmationPresentation {
    return buildMindsTaskConfirmationPresentation({
      current,
      safetyPolicy: this.#safetyPolicy,
    });
  }

  confirm(rawInput: ConfirmMindsTaskInput): ConfirmedMindsTaskResult {
    const bundle = this.buildAuthorizationBundle(rawInput);
    const committed = this.#store.commitConfirmedMindsTaskAuthorization(bundle);
    return Object.freeze({
      actionId: committed.actionId,
      taskId: committed.actionId,
      state: 'authorized' as const,
      disposition: committed.disposition,
    });
  }
}

export const isDeferredMindsExecutionInput = (input: JsonValue): boolean => {
  const parsed = MindsTaskGateExecutionReferenceSchema.safeParse(input);
  return (
    parsed.success &&
    mindsCapabilityIdForVariant(parsed.data.params.taskVariant) ===
      parsed.data.capabilityId
  );
};
