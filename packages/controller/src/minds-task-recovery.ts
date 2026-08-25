import {
  ConfirmedMindsTaskPreparationSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  type ActionEvent,
  type ConfirmedMindsTaskPreparation,
  type OutcomeObservation,
} from '@continuum/contracts';
import {
  MindsAuditRecordV2Schema,
  recoverMindsTaskHistory,
  type MindsInvocationTransportContext,
  type MindsRecoveryPort,
} from '@continuum/minds-adapter';
import {
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
  type Sha256Digest,
} from '@continuum/memory-kernel';
import type {
  AppendMindsAuditInput,
  MindsTaskControlCommitResult,
  MindsTaskProjection,
} from '@continuum/storage-sqlite';

import { mindsTaskResultSchemaFor } from './minds-task-preparation.js';
import {
  assertMindsTaskPreparationIntegrity,
  mindsTaskInvocationContext,
  mindsTaskLaterAudit,
  mindsTaskOutcomeObservation,
  mindsTaskReconcilingEvent,
  mindsTaskSettledEvent,
  mindsTaskUnknownSettlementEvent,
  type MindsTaskAuditV2,
} from './minds-task-runtime.js';
import { validateMindsTaskDomainResult } from './minds-task-validation.js';
import { CONTINUUM_API_CONTROLLER_SERVICE_ID } from './service-identities.js';

export interface RecoverableMindsTask {
  readonly projection: MindsTaskProjection;
  /** Original confirmed action.request proposal; never a new recovery grant. */
  readonly authorizationProposalId: string;
  readonly startedEventId: string;
  readonly startedAt: string;
  readonly interactionId: string;
  readonly startedAudit: MindsTaskAuditV2;
  /** Derived from durable reconciling events, not an in-memory counter. */
  readonly recoveryCycleOrdinal: number;
  /** Explicit check-once is the only mode allowed through sticky exhaustion. */
  readonly recoveryMode?: 'automatic' | 'check_once';
  readonly checkOnceRequestId?: string;
}

export interface CommitInitialMindsTaskUnknownInput {
  readonly actionId: string;
  readonly interactionId: string;
  readonly unknownSettlementEvent: ActionEvent;
  readonly unknownAudit: AppendMindsAuditInput;
}

export interface BeginMindsTaskReconciliationInput {
  readonly actionId: string;
  readonly reconcilingEvent: ActionEvent;
}

export interface FinishMindsTaskReconciliationUnknownInput {
  readonly actionId: string;
  readonly unknownSettlementEvent: ActionEvent;
}

export interface CommitMindsTaskRecoveryCandidateInput {
  readonly task: RecoverableMindsTask;
  readonly result: JsonValue;
  readonly replySha256: Sha256Digest;
  readonly replyFingerprint: Sha256Digest;
  readonly completedAudit: AppendMindsAuditInput;
  /** Terminal settled_succeeded event binding the paired outcome observation. */
  readonly settledEvent: ActionEvent;
  readonly observation: OutcomeObservation;
  readonly recoveredAt: string;
}

export interface CommitMindsTaskRecoveryInvalidInput {
  readonly task: RecoverableMindsTask;
  readonly replySha256: Sha256Digest;
  readonly replyFingerprint: Sha256Digest;
  readonly failedAudit: AppendMindsAuditInput;
  /** Terminal settled_failed event; deterministic violations only. */
  readonly settledEvent: ActionEvent;
  readonly recoveredAt: string;
}

/**
 * This port is deliberately made only of narrow, transaction-owning Store
 * bundles. There is no raw Action/audit append fallback and no in-memory
 * settlement authority.
 */
export interface MindsTaskRecoveryAuthority {
  getMindsTaskProjection(
    workspaceId: string,
    actionId: string,
  ): MindsTaskProjection | null;
  commitInitialMindsTaskUnknown(
    input: CommitInitialMindsTaskUnknownInput,
  ): MindsTaskControlCommitResult;
  beginMindsTaskReconciliation(
    input: BeginMindsTaskReconciliationInput,
  ): MindsTaskControlCommitResult;
  finishMindsTaskReconciliationUnknown(
    input: FinishMindsTaskReconciliationUnknownInput,
  ): MindsTaskControlCommitResult;
  commitMindsRecoveryWindowExhausted(input: {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
    readonly startedEventId: string;
  }): MindsTaskControlCommitResult;
  /** Task-specific atomic domain result + Action settlement + audit + outbox. */
  commitMindsTaskRecoveryCandidate(
    input: CommitMindsTaskRecoveryCandidateInput,
  ): MindsTaskControlCommitResult;
  /** Deterministic protocol-invalid terminal bundle; transient errors never use it. */
  commitMindsTaskRecoveryInvalid(
    input: CommitMindsTaskRecoveryInvalidInput,
  ): MindsTaskControlCommitResult;
}

export type MindsTaskRecoveryResult =
  | { readonly disposition: 'paused' }
  | { readonly disposition: 'recovery_window_exhausted' }
  | { readonly disposition: 'recovery_principal_mismatch' }
  | { readonly disposition: 'completion_unknown'; readonly reasonCode: string }
  | { readonly disposition: 'settled_succeeded' }
  | { readonly disposition: 'settled_failed' }
  | { readonly disposition: 'transient_failure'; readonly reasonCode: string }
  | { readonly disposition: 'authority_conflict'; readonly reasonCode: string };

export interface MindsTaskRecoveryOptions {
  readonly authority: MindsTaskRecoveryAuthority;
  /** Factory receives exact Action/Preparation context but returns a GET-only type. */
  readonly recoveryPortForInvocation: (
    context: MindsInvocationTransportContext,
  ) => MindsRecoveryPort;
  readonly clock?: () => string;
}

const failureCode = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.name === 'AbortError') return 'ABORTED';
  return fallback;
};

const recoveryBinding = (
  rawTask: RecoverableMindsTask,
): {
  readonly task: RecoverableMindsTask;
  readonly preparation: ReturnType<typeof assertMindsTaskPreparationIntegrity>;
  readonly startedAudit: MindsTaskAuditV2;
} => {
  const preparation = assertMindsTaskPreparationIntegrity(
    ConfirmedMindsTaskPreparationSchema.parse(rawTask.projection.preparation),
  );
  const startedAudit = MindsAuditRecordV2Schema.parse(rawTask.startedAudit);
  const recoveryMode = rawTask.recoveryMode ?? 'automatic';
  const hasCheckOnceRequest = rawTask.checkOnceRequestId !== undefined;
  if (
    (recoveryMode === 'check_once') !== hasCheckOnceRequest ||
    (hasCheckOnceRequest &&
      (!RequestIdSchema.safeParse(rawTask.checkOnceRequestId).success ||
        rawTask.projection.recoveryAutomation !== 'exhausted' ||
        rawTask.projection.latestControlKind !== 'check_once_requested'))
  ) {
    throw new Error('Minds recovery check-once identity is invalid');
  }
  if (
    !Number.isSafeInteger(rawTask.recoveryCycleOrdinal) ||
    rawTask.recoveryCycleOrdinal < 0 ||
    rawTask.interactionId !== startedAudit.interactionId ||
    rawTask.startedAt !== startedAudit.occurredAt ||
    startedAudit.phase !== 'STARTED' ||
    startedAudit.actionId !== preparation.actionId ||
    startedAudit.preparationId !== preparation.preparationId ||
    startedAudit.workspaceId !== preparation.workspaceId ||
    startedAudit.task !== preparation.transportTask ||
    startedAudit.taskVariant !== preparation.taskVariant ||
    startedAudit.alias !== preparation.alias ||
    startedAudit.requestSha256 !== preparation.requestSha256 ||
    startedAudit.responseNonceSha256 !== preparation.responseNonceSha256 ||
    startedAudit.historySnapshotBefore === null ||
    sha256CanonicalJson(startedAudit.historySnapshotBefore) !==
      startedAudit.historySnapshotBeforeSha256 ||
    `sha256:${sha256Utf8(
      preparation.canonicalProviderRequest.responseNonce,
    )}` !== startedAudit.responseNonceSha256 ||
    preparation.runtimeAuthorization.servicePrincipalId !==
      CONTINUUM_API_CONTROLLER_SERVICE_ID
  ) {
    throw new Error('Minds recovery authority binding is invalid');
  }
  return { task: rawTask, preparation, startedAudit };
};

const asJsonValue = (value: unknown): JsonValue => {
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error('Minds result is not JSON');
  return JSON.parse(encoded) as JsonValue;
};

export class MindsTaskRecovery {
  readonly #authority: MindsTaskRecoveryAuthority;
  readonly #recoveryPortForInvocation: (
    context: MindsInvocationTransportContext,
  ) => MindsRecoveryPort;
  readonly #clock: () => string;

  constructor(options: MindsTaskRecoveryOptions) {
    this.#authority = options.authority;
    this.#recoveryPortForInvocation = options.recoveryPortForInvocation;
    this.#clock = options.clock ?? (() => new Date().toISOString());
  }

  /**
   * A message.send exception cannot prove non-delivery. Persist the initial
   * unknown transition immediately; this method performs no Provider call.
   */
  async recordDispatchUnknown(
    task: RecoverableMindsTask,
    reasonCode = 'MESSAGE_SEND_OUTCOME_UNKNOWN',
  ): Promise<MindsTaskRecoveryResult> {
    try {
      recoveryBinding(task);
    } catch {
      return { disposition: 'recovery_principal_mismatch' };
    }
    return await this.#finishUnknown(
      task,
      'started',
      this.#clock(),
      reasonCode,
      { recordsCompletedSend: true },
    );
  }

  async recover(
    rawTask: RecoverableMindsTask,
    signal?: AbortSignal,
  ): Promise<MindsTaskRecoveryResult> {
    let bound: ReturnType<typeof recoveryBinding>;
    try {
      bound = recoveryBinding(rawTask);
    } catch {
      return {
        disposition: 'recovery_principal_mismatch',
      };
    }
    const { task, preparation, startedAudit } = bound;
    let current: MindsTaskProjection | null;
    try {
      current = this.#authority.getMindsTaskProjection(
        preparation.workspaceId,
        preparation.actionId,
      );
    } catch {
      return {
        disposition: 'transient_failure',
        reasonCode: 'RECOVERY_AUTHORITY_UNAVAILABLE',
      };
    }
    if (current === null) {
      return {
        disposition: 'authority_conflict',
        reasonCode: 'RECOVERY_ACTION_MISSING',
      };
    }
    try {
      const authoritativePreparation = assertMindsTaskPreparationIntegrity(
        current.preparation,
      );
      if (
        sha256CanonicalJson(authoritativePreparation) !==
        sha256CanonicalJson(preparation)
      ) {
        throw new Error('Preparation changed after claim');
      }
    } catch {
      return { disposition: 'recovery_principal_mismatch' };
    }
    if (current.paused) return { disposition: 'paused' };
    const recoveryMode = task.recoveryMode ?? 'automatic';
    if (
      recoveryMode === 'check_once' &&
      (current.recoveryAutomation !== 'exhausted' ||
        current.latestControlKind !== 'check_once_requested')
    ) {
      return {
        disposition: 'authority_conflict',
        reasonCode: 'CHECK_ONCE_AUTHORITY_CHANGED',
      };
    }
    if (
      current.recoveryAutomation === 'exhausted' &&
      recoveryMode !== 'check_once'
    ) {
      return { disposition: 'recovery_window_exhausted' };
    }
    if (
      !['started', 'completion_unknown', 'reconciling'].includes(
        current.actionState,
      )
    ) {
      return {
        disposition: 'authority_conflict',
        reasonCode: 'ACTION_NOT_RECOVERABLE',
      };
    }

    const now = this.#clock();
    const ageMs = Date.parse(now) - Date.parse(task.startedAt);
    if (!Number.isFinite(ageMs) || ageMs < 0) {
      return {
        disposition: 'authority_conflict',
        reasonCode: 'RECOVERY_CLOCK_INVALID',
      };
    }
    if (
      recoveryMode === 'automatic' &&
      ageMs >= preparation.safetyPolicy.automaticRecoveryHorizonMs
    ) {
      if (
        current.actionState === 'started' ||
        current.actionState === 'reconciling'
      ) {
        const unknown = await this.#finishUnknown(
          task,
          current.actionState,
          now,
          'RECOVERY_WINDOW_EXHAUSTED',
        );
        if (unknown.disposition !== 'completion_unknown') return unknown;
      }
      try {
        this.#authority.commitMindsRecoveryWindowExhausted({
          workspaceId: preparation.workspaceId,
          actionId: preparation.actionId,
          actorId: CONTINUUM_API_CONTROLLER_SERVICE_ID,
          occurredAt: now,
          startedEventId: task.startedEventId,
        });
      } catch {
        return {
          disposition: 'authority_conflict',
          reasonCode: 'RECOVERY_HORIZON_COMMIT_FAILED',
        };
      }
      return { disposition: 'recovery_window_exhausted' };
    }

    let recoveryState = current.actionState;
    if (recoveryState === 'completion_unknown') {
      try {
        this.#authority.beginMindsTaskReconciliation({
          actionId: preparation.actionId,
          reconcilingEvent: mindsTaskReconcilingEvent({
            preparation,
            proposalId: task.authorizationProposalId,
            cycleOrdinal: task.recoveryCycleOrdinal,
            occurredAt: now,
          }),
        });
        recoveryState = 'reconciling';
      } catch {
        return {
          disposition: 'authority_conflict',
          reasonCode: 'RECONCILIATION_CLAIM_LOST',
        };
      }
    }

    const invocationContext = mindsTaskInvocationContext(
      preparation,
      task.interactionId,
    );
    const port = this.#recoveryPortForInvocation(invocationContext);
    try {
      const mind = await port.getMind(preparation.mindId, signal);
      if (mind.mindId !== preparation.mindId || mind.isEnabled !== true) {
        return await this.#finishUnknown(
          task,
          recoveryState,
          now,
          'RECOVERY_MIND_BINDING_MISMATCH',
        );
      }
      const balance = await port.getCognitionBalance(
        preparation.mindId,
        signal,
      );
      if (
        balance.mindId !== preparation.mindId ||
        !Number.isFinite(balance.cognition) ||
        balance.cognition < 0
      ) {
        return await this.#finishUnknown(
          task,
          recoveryState,
          now,
          'RECOVERY_BALANCE_INVALID',
        );
      }
    } catch (error) {
      if (signal?.aborted === true) {
        return { disposition: 'transient_failure', reasonCode: 'ABORTED' };
      }
      return await this.#finishUnknown(
        task,
        recoveryState,
        now,
        failureCode(error, 'RECOVERY_PREFLIGHT_UNAVAILABLE'),
      );
    }

    const selected = await recoverMindsTaskHistory(
      port,
      {
        actionId: preparation.actionId,
        preparationId: preparation.preparationId,
        interactionId: task.interactionId,
        workspaceId: preparation.workspaceId,
        mindId: preparation.mindId,
        alias: preparation.alias,
        task: preparation.transportTask,
        taskVariant: preparation.taskVariant,
        responseNonce: preparation.canonicalProviderRequest.responseNonce,
        responseNonceSha256: Sha256DigestSchema.parse(
          preparation.responseNonceSha256,
        ) as Sha256Digest,
        requestSha256: Sha256DigestSchema.parse(
          preparation.requestSha256,
        ) as Sha256Digest,
        historySnapshotBefore:
          startedAudit.historySnapshotBefore as NonNullable<
            MindsTaskAuditV2['historySnapshotBefore']
          >,
        resultSchema: mindsTaskResultSchemaFor(preparation.taskVariant),
      },
      signal,
    );

    const refreshed = this.#authority.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    );
    if (
      refreshed === null ||
      refreshed.paused ||
      (refreshed.recoveryAutomation === 'exhausted' &&
        recoveryMode !== 'check_once')
    ) {
      return refreshed?.paused === true
        ? { disposition: 'paused' }
        : {
            disposition: 'authority_conflict',
            reasonCode: 'RECOVERY_AUTHORITY_CHANGED',
          };
    }
    if (
      !['started', 'reconciling'].includes(refreshed.actionState)
    ) {
      return {
        disposition: 'authority_conflict',
        reasonCode: 'RECOVERY_ACTION_CAS_LOST',
      };
    }

    const recoveredAt = this.#clock();
    const reconciled = recoveryState === 'reconciling';
    if (selected.disposition === 'candidate') {
      // Deep per-variant validation runs before ANY terminal construction:
      // a schema-valid but semantically-invalid reply (bad citation, echo,
      // dishonest grounding) is a deterministic failure, never a success and
      // never an unknown that would keep paying recovery attention.
      let domain: ReturnType<typeof validateMindsTaskDomainResult>;
      try {
        domain = validateMindsTaskDomainResult(
          preparation,
          selected.parsed,
        );
      } catch {
        return { disposition: 'recovery_principal_mismatch' };
      }
      if (domain.disposition === 'invalid') {
        return this.#settleInvalid({
          task: { ...task, projection: refreshed },
          preparation,
          startedAudit,
          replySha256: selected.replySha256,
          replyFingerprint: selected.replyFingerprint,
          errorCode: domain.code,
          reconciled,
          recoveredAt,
        });
      }
      const completedAudit = mindsTaskLaterAudit({
        preparation,
        startedAudit,
        phase: 'COMPLETED',
        occurredAt: recoveredAt,
        replySha256: selected.replySha256,
        replyFingerprint: selected.replyFingerprint,
        errorCode: null,
      });
      const observation = mindsTaskOutcomeObservation({
        preparation,
        replySha256: selected.replySha256,
        replyFingerprint: selected.replyFingerprint,
        observedAt: recoveredAt,
      });
      const settledEvent = mindsTaskSettledEvent({
        preparation,
        proposalId: task.authorizationProposalId,
        outcome: 'succeeded',
        replyFingerprint: selected.replyFingerprint,
        observationId: observation.observationId,
        reconciled,
        detail: 'validated Minds reply recovered through GET-only history',
        occurredAt: recoveredAt,
      });
      try {
        this.#authority.commitMindsTaskRecoveryCandidate({
          task: { ...task, projection: refreshed },
          result: asJsonValue(selected.parsed),
          replySha256: selected.replySha256,
          replyFingerprint: selected.replyFingerprint,
          completedAudit,
          settledEvent,
          observation,
          recoveredAt,
        });
      } catch {
        return {
          disposition: 'transient_failure',
          reasonCode: 'FINALIZER_COMMIT_FAILED',
        };
      }
      return { disposition: 'settled_succeeded' };
    }
    if (selected.disposition === 'invalid') {
      return this.#settleInvalid({
        task: { ...task, projection: refreshed },
        preparation,
        startedAudit,
        replySha256: selected.replySha256,
        replyFingerprint: selected.replyFingerprint,
        errorCode: selected.code,
        reconciled,
        recoveredAt,
      });
    }

    const reasonCode =
      selected.disposition === 'ambiguous'
        ? selected.code
        : selected.disposition === 'history_order_unproven'
          ? 'HISTORY_ORDER_UNPROVEN'
          : selected.disposition === 'history_scan_limited'
            ? 'HISTORY_SCAN_LIMITED'
            : selected.disposition === 'transient_failure'
              ? 'RECOVERY_TRANSIENT_FAILURE'
              : 'REPLY_NOT_FOUND';
    return await this.#finishUnknown(
      { ...task, projection: refreshed },
      recoveryState,
      recoveredAt,
      reasonCode,
    );
  }

  #settleInvalid(input: {
    readonly task: RecoverableMindsTask;
    readonly preparation: ConfirmedMindsTaskPreparation;
    readonly startedAudit: MindsTaskAuditV2;
    readonly replySha256: Sha256Digest;
    readonly replyFingerprint: Sha256Digest;
    readonly errorCode: string;
    readonly reconciled: boolean;
    readonly recoveredAt: string;
  }): MindsTaskRecoveryResult {
    // Lineage decides the interaction-audit phase. A violating reply found
    // before any unknown transition closes the interaction FAILED; one found
    // through reconciliation closes it COMPLETED (the Provider did reply,
    // and COMPLETION_UNKNOWN admits no later FAILED), while the Action still
    // settles failed with the violation code in its settlement detail.
    const failedAudit = mindsTaskLaterAudit({
      preparation: input.preparation,
      startedAudit: input.startedAudit,
      phase: input.reconciled ? 'COMPLETED' : 'FAILED',
      occurredAt: input.recoveredAt,
      replySha256: input.reconciled ? input.replySha256 : null,
      replyFingerprint: input.reconciled ? input.replyFingerprint : null,
      errorCode: input.reconciled ? null : input.errorCode,
    });
    const settledEvent = mindsTaskSettledEvent({
      preparation: input.preparation,
      proposalId: input.task.authorizationProposalId,
      outcome: 'failed',
      replyFingerprint: input.replyFingerprint,
      observationId: null,
      reconciled: input.reconciled,
      detail: `Minds reply violated the task contract: ${input.errorCode}`,
      occurredAt: input.recoveredAt,
    });
    try {
      this.#authority.commitMindsTaskRecoveryInvalid({
        task: input.task,
        replySha256: input.replySha256,
        replyFingerprint: input.replyFingerprint,
        failedAudit,
        settledEvent,
        recoveredAt: input.recoveredAt,
      });
    } catch {
      return {
        disposition: 'transient_failure',
        reasonCode: 'INVALID_FINALIZER_COMMIT_FAILED',
      };
    }
    return { disposition: 'settled_failed' };
  }

  async #finishUnknown(
    task: RecoverableMindsTask,
    recoveryState: MindsTaskProjection['actionState'],
    occurredAt: string,
    reasonCode: string,
    options: { readonly recordsCompletedSend?: boolean } = {},
  ): Promise<MindsTaskRecoveryResult> {
    const preparation = assertMindsTaskPreparationIntegrity(
      task.projection.preparation,
    );
    const current = this.#authority.getMindsTaskProjection(
      preparation.workspaceId,
      preparation.actionId,
    );
    if (current === null) {
      return {
        disposition: 'authority_conflict',
        reasonCode: 'UNKNOWN_ACTION_MISSING',
      };
    }
    // "Stop checking" is not "forget that money left the machine". A send
    // that already happened must still be written down, or a pause (or an
    // exhausted window) landing in the same moment leaves a charged request
    // with nothing but STARTED on disk. Both guards below decide whether to
    // keep polling; neither may suppress the record of a completed send.
    if (options.recordsCompletedSend !== true) {
      if (current.paused) return { disposition: 'paused' };
      if (
        current.recoveryAutomation === 'exhausted' &&
        (task.recoveryMode ?? 'automatic') !== 'check_once'
      ) {
        return { disposition: 'recovery_window_exhausted' };
      }
    }
    if (
      (recoveryState === 'started' && current.actionState !== 'started') ||
      (recoveryState === 'reconciling' && current.actionState !== 'reconciling')
    ) {
      return {
        disposition: 'authority_conflict',
        reasonCode: 'UNKNOWN_ACTION_CAS_LOST',
      };
    }
    const unknownEvent = mindsTaskUnknownSettlementEvent({
      preparation,
      proposalId: task.authorizationProposalId,
      cycleOrdinal: task.recoveryCycleOrdinal,
      occurredAt,
      reconciled: recoveryState === 'reconciling',
      detail: `Minds outcome remains unknown: ${reasonCode}`,
    });
    try {
      if (recoveryState === 'started') {
        this.#authority.commitInitialMindsTaskUnknown({
          actionId: preparation.actionId,
          interactionId: task.interactionId,
          unknownSettlementEvent: unknownEvent,
          unknownAudit: mindsTaskLaterAudit({
            preparation,
            startedAudit: task.startedAudit,
            phase: 'COMPLETION_UNKNOWN',
            occurredAt,
            replySha256: null,
            replyFingerprint: null,
            errorCode: reasonCode,
          }),
        });
      } else {
        this.#authority.finishMindsTaskReconciliationUnknown({
          actionId: preparation.actionId,
          unknownSettlementEvent: unknownEvent,
        });
      }
    } catch {
      return {
        disposition: 'authority_conflict',
        reasonCode: 'UNKNOWN_COMMIT_FAILED',
      };
    }
    return { disposition: 'completion_unknown', reasonCode };
  }
}
