import { z } from 'zod';

import { EffectKeySchema } from './agency.js';
import {
  ActionEventIdSchema,
  ActionIdSchema,
  CanonicalTimestampSchema,
  InteractionIdSchema,
  MemoryIdSchema,
  MemoryScopePathSchema,
  MindsOperationalResultIdSchema,
  MindsTaskControlEventIdSchema,
  MindsTaskNotificationEventIdSchema,
  MindsTaskPreparationIdSchema,
  PrincipalIdSchema,
  RequestIdSchema,
  ServiceIdSchema,
  Sha256DigestSchema,
  UserIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';
import { CapabilityIdSchema } from './proposal.js';

/**
 * The six Provider transport tasks are deliberately coarser than product
 * variants. A variant always maps to exactly one transport task and one
 * capability; neither mapping may be supplied by a client.
 */
export const MindsTransportTaskSchema = z.enum([
  'capture',
  'conversation',
  'creation',
  'explanation',
  'followup',
  'probe',
]);

export const MindsAuditPhaseSchema = z.enum([
  'STARTED',
  'COMPLETION_UNKNOWN',
  'COMPLETED',
  'FAILED',
  'REJECTED',
]);

export const MindsAliasSchema = z
  .string()
  .regex(
    /^ctm-[0-9a-f]{20}-(?:capture|conversation|creation|explanation|followup|probe)$/u,
  );

export const MindsTaskVariantSchema = z.enum([
  'capture.memory_extraction',
  'conversation.grounded_recall',
  'creation.continue_work',
  'explanation.personal_trust_lens',
  'explanation.memory_conflict',
  'followup.operator_message',
  'followup.commitment_draft',
  'probe.native_recall',
]);

export const MindsExecutionModeSchema = z.enum([
  'continuum_local',
  'minds_paid',
  'simulation',
]);

export type MindsTransportTask = z.infer<typeof MindsTransportTaskSchema>;
export type MindsAuditPhase = z.infer<typeof MindsAuditPhaseSchema>;
export type MindsTaskVariant = z.infer<typeof MindsTaskVariantSchema>;
export type MindsExecutionMode = z.infer<typeof MindsExecutionModeSchema>;

const TRANSPORT_BY_VARIANT = {
  'capture.memory_extraction': 'capture',
  'conversation.grounded_recall': 'conversation',
  'creation.continue_work': 'creation',
  'explanation.personal_trust_lens': 'explanation',
  'explanation.memory_conflict': 'explanation',
  'followup.operator_message': 'followup',
  'followup.commitment_draft': 'followup',
  'probe.native_recall': 'probe',
} as const satisfies Readonly<Record<MindsTaskVariant, MindsTransportTask>>;

const CAPABILITY_BY_VARIANT = {
  'capture.memory_extraction': 'source.capture',
  'conversation.grounded_recall': 'recall.answer',
  'creation.continue_work': 'minds.creation.continue-work',
  'explanation.personal_trust_lens':
    'minds.explanation.personal-trust-lens',
  'explanation.memory_conflict': 'minds.explanation.memory-conflict',
  'followup.operator_message': 'minds.followup.operator-message',
  'followup.commitment_draft': 'minds.followup.commitment-draft',
  'probe.native_recall': 'minds.probe.native-recall',
} as const satisfies Readonly<Record<MindsTaskVariant, string>>;

export const transportTaskForVariant = (
  variant: MindsTaskVariant,
): MindsTransportTask => TRANSPORT_BY_VARIANT[variant];

export const mindsCapabilityIdForVariant = (
  variant: MindsTaskVariant,
): string => CAPABILITY_BY_VARIANT[variant];

export const MindsTaskSafetyPolicySchema = z
  .object({
    protocol: z.literal('continuum.minds-task-safety-policy.v1'),
    baseUnresolvedPerMind: z.literal(1),
    maxDifferentAliasOverrides: z.literal(1),
    attentionAfterMs: z.literal(300_000),
    circuitOpenAfterMs: z.literal(900_000),
    attemptWindowMs: z.literal(86_400_000),
    automaticRecoveryHorizonMs: z.literal(86_400_000),
    attemptBudgetScope: z.literal('continuum_instance_minds_credential'),
    preflightRetryMs: z.literal(30_000),
    minimumCognitionBalance: z.number().finite().positive().max(1_000_000_000),
    maxAttemptedSendsPerWindow: z.number().int().min(0).max(8),
    maxSendDelayMs: z.number().int().min(1).max(600_000),
    allowOneDifferentAliasOverride: z.literal(true),
  })
  .strict();

export type MindsTaskSafetyPolicy = z.infer<
  typeof MindsTaskSafetyPolicySchema
>;

export type CanonicalJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly CanonicalJsonValue[]
  | { readonly [key: string]: CanonicalJsonValue };

export type CanonicalJsonObject = {
  readonly [key: string]: CanonicalJsonValue;
};

export const CanonicalJsonValueSchema: z.ZodType<CanonicalJsonValue> = z.lazy(
  () =>
    z.union([
      z.null(),
      z.boolean(),
      z.number().finite(),
      z.string(),
      z.array(CanonicalJsonValueSchema),
      z.record(z.string(), CanonicalJsonValueSchema),
    ]),
);

export const CanonicalJsonObjectSchema: z.ZodType<CanonicalJsonObject> =
  z.record(z.string(), CanonicalJsonValueSchema);

export const MindsTaskProviderRequestV2Schema = z
  .object({
    protocol: z.literal('continuum.minds-task.v2'),
    task: MindsTransportTaskSchema,
    taskVariant: MindsTaskVariantSchema,
    responseNonce: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/u),
    instruction: z.string().min(1).max(2_000),
    allowedMemoryIds: z.array(MemoryIdSchema).max(64),
    privateInput: CanonicalJsonObjectSchema,
    outputSchema: CanonicalJsonObjectSchema,
    responseFormatExample: CanonicalJsonObjectSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (transportTaskForVariant(value.taskVariant) !== value.task) {
      context.addIssue({
        code: 'custom',
        path: ['task'],
        message: 'transport task does not match task variant',
      });
    }
    const sorted = [...value.allowedMemoryIds].sort();
    if (
      new Set(value.allowedMemoryIds).size !== value.allowedMemoryIds.length ||
      sorted.some((memoryId, index) => memoryId !== value.allowedMemoryIds[index])
    ) {
      context.addIssue({
        code: 'custom',
        path: ['allowedMemoryIds'],
        message: 'allowed memory IDs must be unique and strictly sorted',
      });
    }
  });

export type MindsTaskProviderRequestV2 = z.infer<
  typeof MindsTaskProviderRequestV2Schema
>;

export const MindsTaskActionParamsSchema = z
  .object({
    protocol: z.literal('continuum.minds-task-action-params.v1'),
    preparationId: MindsTaskPreparationIdSchema,
    preparationSha256: Sha256DigestSchema,
    transportTask: MindsTransportTaskSchema,
    taskVariant: MindsTaskVariantSchema,
    payloadSha256: Sha256DigestSchema,
    prepareRequestSha256: Sha256DigestSchema,
    requestSha256: Sha256DigestSchema,
    renderedManifestSha256: Sha256DigestSchema,
    sendBy: CanonicalTimestampSchema,
  })
  .strict();

export const SelectedMemoryBindingSchema = z
  .object({
    memoryId: MemoryIdSchema,
    version: z.number().int().positive(),
    scopePath: MemoryScopePathSchema,
    recordSha256: Sha256DigestSchema,
    utf8Bytes: z.number().int().nonnegative().max(1_048_576),
  })
  .strict();

export const WorkspaceAuthorityHeadSchema = z
  .object({
    sequence: z.number().int().nonnegative(),
    digest: Sha256DigestSchema,
  })
  .strict();

export const MindsTaskRuntimeAuthorizationSchema = z
  .object({
    protocol: z.literal('continuum.minds-task-runtime-authorization.v1'),
    preparationId: MindsTaskPreparationIdSchema,
    actionId: ActionIdSchema,
    requestSha256: Sha256DigestSchema,
    servicePrincipalId: ServiceIdSchema,
    mode: z.literal('single_post_then_get_only'),
    allowedPreStartOperations: z.tuple([
      z.literal('mind.get'),
      z.literal('balance.get'),
      z.literal('conversation.get'),
      z.literal('conversation.ensure_idempotent'),
      z.literal('conversation.history.get'),
    ]),
    allowedSendOperation: z.literal('message.send_once_after_started'),
    allowedPostStartProviderReads: z.tuple([
      z.literal('mind.get'),
      z.literal('balance.get'),
      z.literal('conversation.get'),
      z.literal('conversation.history.get'),
      z.literal('usage.get_optional'),
    ]),
    allowedLocalTransitions: z.tuple([
      z.literal('completion_unknown'),
      z.literal('reconciling'),
      z.literal('settled_succeeded'),
      z.literal('settled_failed'),
    ]),
  })
  .strict();

export const ConfirmedMindsTaskPreparationSchema = z
  .object({
    protocol: z.literal('continuum.confirmed-minds-task-preparation.v1'),
    preparationId: MindsTaskPreparationIdSchema,
    actionId: ActionIdSchema,
    taskId: ActionIdSchema,
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    mindId: z.string().uuid(),
    transportTask: MindsTransportTaskSchema,
    taskVariant: MindsTaskVariantSchema,
    executionMode: z.literal('minds_paid'),
    alias: MindsAliasSchema,
    selectedMemoryBindings: z.array(SelectedMemoryBindingSchema).max(64),
    canonicalProviderRequest: MindsTaskProviderRequestV2Schema,
    payloadSha256: Sha256DigestSchema,
    prepareRequestSha256: Sha256DigestSchema,
    requestSha256: Sha256DigestSchema,
    renderedManifestSha256: Sha256DigestSchema,
    confirmationTokenSha256: Sha256DigestSchema,
    authorityHead: WorkspaceAuthorityHeadSchema,
    responseNonceSha256: Sha256DigestSchema,
    confirmedBy: UserIdSchema,
    confirmedAt: CanonicalTimestampSchema,
    sendBy: CanonicalTimestampSchema,
    safetyPolicy: MindsTaskSafetyPolicySchema,
    runtimeAuthorization: MindsTaskRuntimeAuthorizationSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (path: readonly (string | number)[], message: string): void => {
      context.addIssue({ code: 'custom', path: [...path], message });
    };
    if (value.taskId !== value.actionId) {
      issue(['taskId'], 'taskId must equal actionId');
    }
    if (value.sendBy <= value.confirmedAt) {
      issue(['sendBy'], 'sendBy must follow confirmation');
    }
    const latestSend = new Date(
      Date.parse(value.confirmedAt) + value.safetyPolicy.maxSendDelayMs,
    ).toISOString();
    if (value.sendBy > latestSend) {
      issue(['sendBy'], 'sendBy exceeds the safety-policy send window');
    }
    if (transportTaskForVariant(value.taskVariant) !== value.transportTask) {
      issue(['transportTask'], 'transport task does not match task variant');
    }
    if (
      value.canonicalProviderRequest.taskVariant !== value.taskVariant ||
      value.canonicalProviderRequest.task !== value.transportTask
    ) {
      issue(
        ['canonicalProviderRequest'],
        'provider request does not match the confirmed task variant',
      );
    }
    const suffix = value.alias.slice(value.alias.lastIndexOf('-') + 1);
    if (suffix !== value.transportTask) {
      issue(['alias'], 'alias suffix does not match transport task');
    }
    const selectedIds = value.selectedMemoryBindings.map(({ memoryId }) => memoryId);
    if (
      new Set(selectedIds).size !== selectedIds.length ||
      [...selectedIds].sort().some((memoryId, index) => memoryId !== selectedIds[index]) ||
      selectedIds.length !== value.canonicalProviderRequest.allowedMemoryIds.length ||
      selectedIds.some(
        (memoryId, index) =>
          memoryId !== value.canonicalProviderRequest.allowedMemoryIds[index],
      )
    ) {
      issue(
        ['selectedMemoryBindings'],
        'selected memory bindings must exactly match sorted allowed memory IDs',
      );
    }
    if (value.runtimeAuthorization.actionId !== value.actionId) {
      issue(
        ['runtimeAuthorization', 'actionId'],
        'runtime authorization must bind the action',
      );
    }
    if (value.runtimeAuthorization.preparationId !== value.preparationId) {
      issue(
        ['runtimeAuthorization', 'preparationId'],
        'runtime authorization must bind the preparation',
      );
    }
    if (value.runtimeAuthorization.requestSha256 !== value.requestSha256) {
      issue(
        ['runtimeAuthorization', 'requestSha256'],
        'runtime authorization must bind the provider request',
      );
    }
  });

export type ConfirmedMindsTaskPreparation = z.infer<
  typeof ConfirmedMindsTaskPreparationSchema
>;

/**
 * Bounded reference persisted in the generic Gate journal. The private
 * Provider request exists only in the bound Preparation journal.
 */
export const MindsTaskGateExecutionReferenceSchema = z
  .object({
    kind: z.literal('action.request'),
    requestId: RequestIdSchema,
    actionId: ActionIdSchema,
    capabilityId: CapabilityIdSchema,
    params: MindsTaskActionParamsSchema,
    effectKey: EffectKeySchema,
    goalId: z.null(),
    taskId: z.null(),
    scopePath: MemoryScopePathSchema,
  })
  .strict();

export type MindsTaskGateExecutionReference = z.infer<
  typeof MindsTaskGateExecutionReferenceSchema
>;

export const MindsCostObservationSchema = z
  .object({
    kind: z.enum([
      'balance_observed',
      'usage_window_observed',
      'provider_per_call_unavailable',
    ]),
    observedAt: CanonicalTimestampSchema,
    windowStart: CanonicalTimestampSchema.nullable(),
    windowEnd: CanonicalTimestampSchema.nullable(),
    balance: z.number().finite().nonnegative().nullable(),
    usagePayloadSha256: Sha256DigestSchema.nullable(),
    attribution: z.literal('account_or_window_only'),
  })
  .strict();

export const MindsTaskControlKindSchema = z.enum([
  'dispatch_expired',
  'dispatch_blocked',
  'preflight_waiting',
  'paused',
  'resumed',
  'check_once_requested',
  'attention_due',
  'override_granted',
  'circuit_opened',
  'recovery_window_exhausted',
]);

export const MindsTaskControlReasonCodeSchema = z.enum([
  'SEND_WINDOW_EXPIRED',
  'MIND_BINDING_MISMATCH',
  'NONCE_PREEXISTED',
  'PREFLIGHT_UNAVAILABLE',
  'BALANCE_BELOW_FLOOR',
  'HISTORY_SNAPSHOT_UNUSABLE',
  'USER_PAUSED',
  'USER_RESUMED',
  'USER_CHECK_ONCE',
  'ATTENTION_DUE',
  'OWNER_OVERRIDE_GRANTED',
  'CIRCUIT_OPEN',
  'RECOVERY_WINDOW_EXHAUSTED',
]);

export const MindsTaskNotificationKindSchema = z.enum([
  'attention_enqueued',
  'terminal_enqueued',
  'delivery_claimed',
  'delivered',
  'read',
]);

export const MindsTaskControlEventSchema = z
  .object({
    protocol: z.literal('continuum.minds-task-control-event.v1'),
    controlEventId: MindsTaskControlEventIdSchema,
    actionId: ActionIdSchema,
    workspaceId: WorkspaceIdSchema,
    kind: MindsTaskControlKindSchema,
    requestId: RequestIdSchema.nullable(),
    preparationId: MindsTaskPreparationIdSchema.nullable(),
    relatedActionId: ActionIdSchema.nullable(),
    sourceActionEventId: ActionEventIdSchema.nullable(),
    reasonCode: MindsTaskControlReasonCodeSchema,
    actorId: PrincipalIdSchema,
    occurredAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const isOverride = value.kind === 'override_granted';
    const isUserRecoveryCommand =
      value.kind === 'paused' ||
      value.kind === 'resumed' ||
      value.kind === 'check_once_requested';
    const citesStarted =
      value.kind === 'attention_due' ||
      value.kind === 'circuit_opened' ||
      value.kind === 'recovery_window_exhausted';
    const invalidBinding = isOverride
      ? value.preparationId === null || value.relatedActionId === null
      : value.preparationId !== null || value.relatedActionId !== null;
    if (invalidBinding) {
      context.addIssue({
        code: 'custom',
        message:
          'exactly override_granted binds preparationId and relatedActionId',
      });
    }
    if (isUserRecoveryCommand !== (value.requestId !== null)) {
      context.addIssue({
        code: 'custom',
        path: ['requestId'],
        message:
          'exactly paused, resumed, and check_once_requested require a requestId',
      });
    }
    if (citesStarted !== (value.sourceActionEventId !== null)) {
      context.addIssue({
        code: 'custom',
        path: ['sourceActionEventId'],
        message:
          'attention, circuit, and recovery horizon events must cite STARTED',
      });
    }
    const reasonsByKind = {
      dispatch_expired: ['SEND_WINDOW_EXPIRED'],
      dispatch_blocked: ['MIND_BINDING_MISMATCH', 'NONCE_PREEXISTED'],
      preflight_waiting: [
        'PREFLIGHT_UNAVAILABLE',
        'BALANCE_BELOW_FLOOR',
        'HISTORY_SNAPSHOT_UNUSABLE',
      ],
      paused: ['USER_PAUSED'],
      resumed: ['USER_RESUMED'],
      check_once_requested: ['USER_CHECK_ONCE'],
      attention_due: ['ATTENTION_DUE'],
      override_granted: ['OWNER_OVERRIDE_GRANTED'],
      circuit_opened: ['CIRCUIT_OPEN'],
      recovery_window_exhausted: ['RECOVERY_WINDOW_EXHAUSTED'],
    } as const;
    if (!(reasonsByKind[value.kind] as readonly string[]).includes(value.reasonCode)) {
      context.addIssue({
        code: 'custom',
        path: ['reasonCode'],
        message: 'reasonCode does not match kind',
      });
    }
  });

export const MindsTaskNotificationEventSchema = z
  .object({
    protocol: z.literal('continuum.minds-task-notification-event.v1'),
    notificationEventId: MindsTaskNotificationEventIdSchema,
    actionId: ActionIdSchema,
    workspaceId: WorkspaceIdSchema,
    kind: MindsTaskNotificationKindSchema,
    sourceEventId: z.union([
      ActionEventIdSchema,
      MindsTaskControlEventIdSchema,
    ]),
    relatedNotificationEventId:
      MindsTaskNotificationEventIdSchema.nullable(),
    channel: z.enum(['inbox', 'browser_local']),
    actorId: PrincipalIdSchema,
    occurredAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const isEnqueue =
      value.kind === 'attention_enqueued' || value.kind === 'terminal_enqueued';
    if (isEnqueue === (value.relatedNotificationEventId !== null)) {
      context.addIssue({
        code: 'custom',
        path: ['relatedNotificationEventId'],
        message:
          'enqueue has no related event; delivery/read must reference its enqueue event',
      });
    }
    const isBrowserDelivery =
      value.kind === 'delivery_claimed' || value.kind === 'delivered';
    if (isBrowserDelivery !== (value.channel === 'browser_local')) {
      context.addIssue({
        code: 'custom',
        path: ['channel'],
        message:
          'exactly delivery claim and delivery observation use browser_local',
      });
    }
    if (
      value.kind === 'terminal_enqueued' &&
      !value.sourceEventId.startsWith('ace_')
    ) {
      context.addIssue({
        code: 'custom',
        path: ['sourceEventId'],
        message: 'terminal enqueue must cite its Action event',
      });
    }
    if (
      value.kind === 'attention_enqueued' &&
      !value.sourceEventId.startsWith('mtc_')
    ) {
      context.addIssue({
        code: 'custom',
        path: ['sourceEventId'],
        message: 'attention enqueue must cite its control event',
      });
    }
  });

export type MindsTaskControlKind = z.infer<
  typeof MindsTaskControlKindSchema
>;
export type MindsTaskControlEvent = z.infer<
  typeof MindsTaskControlEventSchema
>;
export type MindsTaskNotificationEvent = z.infer<
  typeof MindsTaskNotificationEventSchema
>;

export const MindsOperationalResultSchema = z
  .object({
    protocol: z.literal('continuum.minds-operational-result.v1'),
    resultId: MindsOperationalResultIdSchema,
    actionId: ActionIdSchema,
    workspaceId: WorkspaceIdSchema,
    taskVariant: z.enum([
      'creation.continue_work',
      'explanation.memory_conflict',
      'followup.operator_message',
      'followup.commitment_draft',
      'probe.native_recall',
    ]),
    interactionId: InteractionIdSchema,
    replyFingerprint: Sha256DigestSchema,
    resultKind: z.enum([
      'authority_drifted_draft',
      'non_authoritative_output',
    ]),
    authorityEffect: z.literal('none'),
    result: CanonicalJsonObjectSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const creationDrift = value.taskVariant === 'creation.continue_work';
    if (creationDrift !== (value.resultKind === 'authority_drifted_draft')) {
      context.addIssue({
        code: 'custom',
        message: 'only creation.continue_work uses authority_drifted_draft',
      });
    }
  });

export type MindsOperationalResult = z.infer<
  typeof MindsOperationalResultSchema
>;
