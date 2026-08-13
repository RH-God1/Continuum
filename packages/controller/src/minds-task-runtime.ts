import {
  ActionEventSchema,
  ConfirmedMindsTaskPreparationSchema,
  OutcomeObservationSchema,
  mindsCapabilityIdForVariant,
  type ActionEvent,
  type ConfirmedMindsTaskPreparation,
  type OutcomeObservation,
} from '@continuum/contracts';
import {
  MindsAuditRecordV2Schema,
  MindsEgressApprovalSchema,
  mindsHistorySnapshotDigest,
  type MindsInvocationTransportContext,
} from '@continuum/minds-adapter';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
  type Sha256Digest,
} from '@continuum/memory-kernel';
import type { AppendMindsAuditInput } from '@continuum/storage-sqlite';
import type { z } from 'zod';

import { deterministicId } from './ids.js';
import { CONTINUUM_API_CONTROLLER_SERVICE_ID } from './service-identities.js';

export const MINDS_TASK_RUNTIME_ADAPTER_ID = 'minds-secret-broker';

export type MindsTaskAuditV2 = z.infer<typeof MindsAuditRecordV2Schema>;

export const assertMindsTaskPreparationIntegrity = (
  rawPreparation: ConfirmedMindsTaskPreparation,
): ConfirmedMindsTaskPreparation => {
  const preparation = ConfirmedMindsTaskPreparationSchema.parse(rawPreparation);
  const request = preparation.canonicalProviderRequest;
  if (
    sha256CanonicalJson(request) !== preparation.requestSha256 ||
    sha256CanonicalJson(request.privateInput) !== preparation.payloadSha256 ||
    `sha256:${sha256Utf8(request.responseNonce)}` !==
      preparation.responseNonceSha256 ||
    preparation.runtimeAuthorization.servicePrincipalId !==
      CONTINUUM_API_CONTROLLER_SERVICE_ID ||
    preparation.runtimeAuthorization.actionId !== preparation.actionId ||
    preparation.runtimeAuthorization.preparationId !==
      preparation.preparationId ||
    preparation.runtimeAuthorization.requestSha256 !==
      preparation.requestSha256
  ) {
    throw new Error('Minds task Preparation integrity chain is invalid');
  }
  return preparation;
};

export const mindsTaskInteractionId = (
  preparation: ConfirmedMindsTaskPreparation,
): string =>
  deterministicId('min', 'continuum.minds-task-interaction.v1', [
    preparation.actionId,
    preparation.preparationId,
    preparation.requestSha256,
  ]);

export const mindsTaskInvocationContext = (
  rawPreparation: ConfirmedMindsTaskPreparation,
  interactionId: string,
): MindsInvocationTransportContext => {
  const preparation = assertMindsTaskPreparationIntegrity(rawPreparation);
  return cloneAndFreezeJson({
    actionId: preparation.actionId,
    preparationId: preparation.preparationId,
    interactionId,
    workspaceId: preparation.workspaceId,
    task: preparation.transportTask,
    requestSha256: preparation.requestSha256,
    egressApproval: MindsEgressApprovalSchema.parse({
      protocol: 'continuum.minds-egress-approval.v1',
      workspaceId: preparation.workspaceId,
      task: preparation.transportTask,
      payloadSha256: preparation.payloadSha256,
      approvedBy: preparation.confirmedBy,
      approvedAt: preparation.confirmedAt,
      expiresAt: preparation.sendBy,
    }),
  } as unknown as JsonValue) as unknown as MindsInvocationTransportContext;
};

const actionEvent = (input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly proposalId: string;
  readonly actionEventId: string;
  readonly kind: 'started' | 'settled' | 'reconciling';
  readonly occurredAt: string;
  readonly settlement: ActionEvent['settlement'];
}): ActionEvent =>
  ActionEventSchema.parse({
    protocol: 'continuum.action-event.v1',
    actionEventId: input.actionEventId,
    actionId: input.preparation.actionId,
    workspaceId: input.preparation.workspaceId,
    kind: input.kind,
    capabilityId: mindsCapabilityIdForVariant(input.preparation.taskVariant),
    effectKey: `minds-task:${input.preparation.actionId}`,
    attemptNumber: 1,
    request: null,
    settlement: input.settlement,
    adapterId: MINDS_TASK_RUNTIME_ADAPTER_ID,
    proposalId: input.proposalId,
    actorPrincipalId:
      input.preparation.runtimeAuthorization.servicePrincipalId,
    occurredAt: input.occurredAt,
  });

export const mindsTaskStartedEvent = (input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly proposalId: string;
  readonly interactionId: string;
  readonly occurredAt: string;
}): ActionEvent =>
  actionEvent({
    ...input,
    actionEventId: deterministicId(
      'ace',
      'continuum.minds-task-started.v1',
      [
        input.preparation.actionId,
        input.preparation.preparationId,
        input.interactionId,
      ],
    ),
    kind: 'started',
    settlement: null,
  });

export const mindsTaskUnknownSettlementEvent = (input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly proposalId: string;
  readonly cycleOrdinal: number;
  readonly occurredAt: string;
  readonly reconciled: boolean;
  readonly detail: string;
}): ActionEvent =>
  actionEvent({
    ...input,
    actionEventId: deterministicId(
      'ace',
      'continuum.minds-task-unknown.v1',
      [input.preparation.actionId, input.cycleOrdinal, input.reconciled],
    ),
    kind: 'settled',
    settlement: {
      outcome: 'completion_unknown',
      detail: input.detail,
      observationId: null,
      reconciled: input.reconciled,
    },
  });

export const mindsTaskOutcomeObservation = (input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly replySha256: Sha256Digest;
  readonly replyFingerprint: Sha256Digest;
  readonly observedAt: string;
}): OutcomeObservation =>
  OutcomeObservationSchema.parse({
    protocol: 'continuum.outcome-observation.v1',
    observationId: deterministicId(
      'obs',
      'continuum.minds-task-observation.v1',
      [input.preparation.actionId, input.replyFingerprint],
    ),
    actionId: input.preparation.actionId,
    workspaceId: input.preparation.workspaceId,
    method: 'reconciliation_read',
    adapterId: MINDS_TASK_RUNTIME_ADAPTER_ID,
    matchesExpected: true,
    expectedSha256: null,
    observedSha256: input.replySha256,
    observedSummary:
      `a nonce-bound ${input.preparation.taskVariant} reply was recovered ` +
      'and validated against the confirmed Preparation',
    detail: null,
    observedAt: input.observedAt,
  });

export const mindsTaskSettledEvent = (input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly proposalId: string;
  readonly outcome: 'succeeded' | 'failed';
  readonly replyFingerprint: Sha256Digest;
  readonly observationId: string | null;
  readonly reconciled: boolean;
  readonly detail: string;
  readonly occurredAt: string;
}): ActionEvent =>
  actionEvent({
    preparation: input.preparation,
    proposalId: input.proposalId,
    actionEventId: deterministicId(
      'ace',
      'continuum.minds-task-settled.v1',
      [input.preparation.actionId, input.outcome, input.replyFingerprint],
    ),
    kind: 'settled',
    occurredAt: input.occurredAt,
    settlement: {
      outcome: input.outcome,
      detail: input.detail,
      observationId: input.observationId,
      reconciled: input.reconciled,
    },
  });

export const mindsTaskReconcilingEvent = (input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly proposalId: string;
  readonly cycleOrdinal: number;
  readonly occurredAt: string;
}): ActionEvent =>
  actionEvent({
    ...input,
    actionEventId: deterministicId(
      'ace',
      'continuum.minds-task-reconciling.v1',
      [input.preparation.actionId, input.cycleOrdinal],
    ),
    kind: 'reconciling',
    settlement: null,
  });

const auditInput = (record: MindsTaskAuditV2): AppendMindsAuditInput => ({
  interactionId: record.interactionId,
  phase: record.phase,
  task: record.task,
  workspaceId: record.workspaceId,
  replyFingerprint: record.replyFingerprint,
  createdAt: record.occurredAt,
  actionId: record.actionId,
  preparationId: record.preparationId,
  taskVariant: record.taskVariant,
  record: record as unknown as JsonValue,
});

export const mindsTaskStartedAudit = (input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly interactionId: string;
  readonly occurredAt: string;
  readonly historySnapshotBefore: MindsTaskAuditV2['historySnapshotBefore'];
  readonly cognitionBalanceBefore: number;
}): AppendMindsAuditInput => {
  if (input.historySnapshotBefore === null) {
    throw new Error('Minds STARTED audit requires a pre-send history snapshot');
  }
  return auditInput(
    MindsAuditRecordV2Schema.parse({
      protocol: 'continuum.minds-audit.v2',
      interactionId: input.interactionId,
      actionId: input.preparation.actionId,
      preparationId: input.preparation.preparationId,
      phase: 'STARTED',
      task: input.preparation.transportTask,
      taskVariant: input.preparation.taskVariant,
      workspaceId: input.preparation.workspaceId,
      alias: input.preparation.alias,
      requestSha256: input.preparation.requestSha256,
      responseNonceSha256: input.preparation.responseNonceSha256,
      historySnapshotBefore: input.historySnapshotBefore,
      historySnapshotBeforeSha256: mindsHistorySnapshotDigest(
        input.historySnapshotBefore,
      ),
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: 'none',
      cognitionBalanceBefore: input.cognitionBalanceBefore,
      errorCode: null,
      occurredAt: input.occurredAt,
    }),
  );
};

export const mindsTaskLaterAudit = (input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly startedAudit: MindsTaskAuditV2;
  readonly phase: 'COMPLETION_UNKNOWN' | 'COMPLETED' | 'FAILED';
  readonly occurredAt: string;
  readonly replySha256: Sha256Digest | null;
  readonly replyFingerprint: Sha256Digest | null;
  readonly errorCode: string | null;
}): AppendMindsAuditInput =>
  auditInput(
    MindsAuditRecordV2Schema.parse({
      protocol: 'continuum.minds-audit.v2',
      interactionId: input.startedAudit.interactionId,
      actionId: input.preparation.actionId,
      preparationId: input.preparation.preparationId,
      phase: input.phase,
      task: input.preparation.transportTask,
      taskVariant: input.preparation.taskVariant,
      workspaceId: input.preparation.workspaceId,
      alias: input.preparation.alias,
      requestSha256: input.preparation.requestSha256,
      responseNonceSha256: input.preparation.responseNonceSha256,
      historySnapshotBefore: null,
      historySnapshotBeforeSha256:
        input.startedAudit.historySnapshotBeforeSha256,
      replySha256: input.replySha256,
      replyFingerprint: input.replyFingerprint,
      deliveryPath:
        input.phase === 'COMPLETED' ? 'history_recovery' : null,
      cognitionBalanceBefore: input.startedAudit.cognitionBalanceBefore,
      errorCode: input.errorCode,
      occurredAt: input.occurredAt,
    }),
  );
