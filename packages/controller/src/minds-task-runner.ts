import type {
  ConfirmedMindsTaskPreparation,
  MindsPrincipalBinding,
} from '@continuum/contracts';
import {
  buildMindsHistorySnapshot,
  MindsAuditRecordV2Schema,
  MindsApiError,
  type MindsInvocationScopedClientPort,
  type MindsMessage,
} from '@continuum/minds-adapter';
import { canonicalJson, sha256Utf8 } from '@continuum/memory-kernel';
import type {
  BeginConfirmedMindsTaskAttemptInput,
  MindsTaskControlCommitResult,
  MindsTaskProjection,
} from '@continuum/storage-sqlite';

import {
  MindsTaskRecovery,
  type MindsTaskRecoveryAuthority,
  type MindsTaskRecoveryResult,
  type RecoverableMindsTask,
} from './minds-task-recovery.js';
import {
  assertMindsTaskPreparationIntegrity,
  mindsTaskInteractionId,
  mindsTaskInvocationContext,
  mindsTaskStartedAudit,
  mindsTaskStartedEvent,
} from './minds-task-runtime.js';
import { CONTINUUM_API_CONTROLLER_SERVICE_ID } from './service-identities.js';

export interface DispatchableMindsTask {
  readonly projection: MindsTaskProjection;
  /** Proposal that produced the durable authorized Action. */
  readonly authorizationProposalId: string;
}

export type MindsTaskClaim =
  | {
      readonly disposition: 'dispatch_allowed';
      readonly task: DispatchableMindsTask;
    }
  | {
      readonly disposition: 'recover_only';
      readonly task: RecoverableMindsTask;
    }
  | { readonly disposition: 'none' };

/**
 * API-owned claim plus transaction-owning Store bundles. The current Store
 * can already satisfy all methods except claim and the explicit recovery
 * bundles; this interface is the exact remaining integration seam.
 */
export interface MindsTaskRunnerAuthority extends MindsTaskRecoveryAuthority {
  claimNextMindsTask(): MindsTaskClaim;
  getActiveMindsPrincipalBinding(
    workspaceId: string,
    mindId: string,
  ): MindsPrincipalBinding | null;
  beginConfirmedMindsTaskAttempt(
    input: BeginConfirmedMindsTaskAttemptInput,
  ): { readonly disposition: 'committed' | 'already_committed' };
  commitMindsTaskDispatchExpired(input: {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
  }): MindsTaskControlCommitResult;
  commitMindsTaskDispatchBlocked(input: {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
    readonly reasonCode: 'MIND_BINDING_MISMATCH' | 'NONCE_PREEXISTED';
  }): MindsTaskControlCommitResult;
  commitMindsTaskPreflightWaiting(input: {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
    readonly reasonCode:
      | 'PREFLIGHT_UNAVAILABLE'
      | 'BALANCE_BELOW_FLOOR'
      | 'HISTORY_SNAPSHOT_UNUSABLE';
  }): MindsTaskControlCommitResult;
  commitMindsTaskAttention(input: {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
    readonly kind: 'attention_due' | 'circuit_opened';
    readonly startedEventId: string;
  }): MindsTaskControlCommitResult;
}

export type MindsTaskRunnerResult =
  | { readonly disposition: 'none' }
  | { readonly disposition: 'stopped' }
  | { readonly disposition: 'preflight_waiting'; readonly reasonCode: string }
  | { readonly disposition: 'dispatch_blocked'; readonly reasonCode: string }
  | { readonly disposition: 'dispatch_expired' }
  | { readonly disposition: 'claim_lost' }
  | { readonly disposition: 'recover_only'; readonly recovery: MindsTaskRecoveryResult }
  | { readonly disposition: 'dispatched'; readonly recovery: MindsTaskRecoveryResult }
  | { readonly disposition: 'dispatch_unknown'; readonly recovery: MindsTaskRecoveryResult }
  | { readonly disposition: 'transient_failure'; readonly reasonCode: string };

export interface MindsTaskRunnerOptions {
  readonly authority: MindsTaskRunnerAuthority;
  /** Production supplies the Keychain-backed Broker implementation. */
  readonly transport: MindsInvocationScopedClientPort;
  readonly recovery: MindsTaskRecovery;
  readonly clock?: () => string;
  readonly idleScanMs?: number;
}

const hasPreexistingNonce = (
  rows: readonly MindsMessage[],
  nonce: string,
): boolean =>
  rows.some(
    ({ messageText }) =>
      typeof messageText === 'string' && messageText.includes(nonce),
  );

const startedProjection = (
  prior: MindsTaskProjection,
  startedAudit: BeginConfirmedMindsTaskAttemptInput['startedAudit'],
): MindsTaskProjection => ({
  ...prior,
  actionState: 'started',
  latestAudit: MindsAuditRecordV2Schema.parse(startedAudit.record),
  dispatchEligibility: 'not_applicable',
  recoveryAutomation: 'running',
});

const abortResult = (): MindsTaskRunnerResult => ({
  disposition: 'transient_failure',
  reasonCode: 'ABORTED',
});

const historyAbsenceIsProven = (error: unknown): boolean =>
  error instanceof MindsApiError &&
  error.status === 404 &&
  error.code === 'not_found';

const RECOVERY_BACKOFF_MS = [
  5_000,
  15_000,
  30_000,
  60_000,
  120_000,
  300_000,
  900_000,
  1_800_000,
  3_600_000,
] as const;

/** Restart-stable ±10% jitter; no random/timer state becomes authority. */
export const mindsTaskRecoveryDelayMs = (
  actionId: string,
  cycleOrdinal: number,
): number => {
  if (!Number.isSafeInteger(cycleOrdinal) || cycleOrdinal < 0) {
    throw new Error('Minds recovery cycle ordinal is invalid');
  }
  const base =
    RECOVERY_BACKOFF_MS[
      Math.min(cycleOrdinal, RECOVERY_BACKOFF_MS.length - 1)
    ] as number;
  const sample = Number.parseInt(
    sha256Utf8(`${actionId}\u0000${String(cycleOrdinal)}`).slice(0, 8),
    16,
  );
  const factor = 0.9 + (sample / 0xffff_ffff) * 0.2;
  return Math.round(base * factor);
};

/**
 * Preflight retries never overshoot the send window: the final wake lands
 * strictly inside sendBy so a recovered transport still gets a last attempt
 * and the terminal expiry commits promptly, instead of a fixed cadence
 * parking the decisive wake past the deadline (observed live 2026-08-14).
 * Strictly inside matters: at now === sendBy the store already refuses
 * STARTED and only expiry is legal, so a wake clamped to exactly `remaining`
 * (or floored up past a nearly-closed window) structurally deleted the very
 * last attempt it existed to protect.
 */
export const mindsTaskPreflightRetryDelayMs = (
  preflightRetryMs: number,
  nowIso: string,
  sendByIso: string,
): number => {
  const remaining = Date.parse(sendByIso) - Date.parse(nowIso);
  if (!Number.isFinite(remaining)) return preflightRetryMs;
  if (remaining <= 0) return 250;
  return Math.max(1, Math.min(preflightRetryMs, remaining - 1));
};

/**
 * The instant a still-unknown paid task becomes due for the owner's
 * attention, as absolute epoch milliseconds. It is derived from the durable
 * STARTED time and the confirmed safety policy, never from when the Runner
 * happened to look, so every recomputation after a crash or restart lands on
 * exactly the same instant.
 */
const attentionDueMs = (task: RecoverableMindsTask): number =>
  Date.parse(task.startedAt) +
  task.projection.preparation.safetyPolicy.attentionAfterMs;

export class MindsTaskRunner {
  readonly #authority: MindsTaskRunnerAuthority;
  readonly #transport: MindsInvocationScopedClientPort;
  readonly #recovery: MindsTaskRecovery;
  readonly #clock: () => string;
  readonly #idleScanMs: number;
  #started = false;
  #stopped = false;
  #pendingWake = false;
  #runPromise: Promise<MindsTaskRunnerResult> | null = null;
  #controller: AbortController | null = null;
  #activeActionId: string | null = null;
  /** Set only for the duration of the single paid POST; never abortable. */
  #sendingActionId: string | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: MindsTaskRunnerOptions) {
    this.#authority = options.authority;
    this.#transport = options.transport;
    this.#recovery = options.recovery;
    this.#clock = options.clock ?? (() => new Date().toISOString());
    this.#idleScanMs = options.idleScanMs ?? 30_000;
  }

  start(): void {
    if (this.#stopped) throw new Error('stopped MindsTaskRunner cannot restart');
    if (this.#started) return;
    this.#started = true;
    this.wake();
  }

  wake(): void {
    if (this.#stopped) return;
    this.#pendingWake = true;
    if (this.#started && this.#runPromise === null) {
      queueMicrotask(() => void this.#drainWake());
    }
  }

  runOnce(): Promise<MindsTaskRunnerResult> {
    if (this.#stopped) return Promise.resolve({ disposition: 'stopped' });
    if (this.#runPromise !== null) return this.#runPromise;
    const controller = new AbortController();
    this.#controller = controller;
    const running = this.#runClaim(controller.signal)
      .catch((): MindsTaskRunnerResult => ({
        disposition: 'transient_failure',
        reasonCode: 'RUNNER_UNEXPECTED_FAILURE',
      }))
      .finally(() => {
        if (this.#controller === controller) this.#controller = null;
        this.#activeActionId = null;
        if (this.#runPromise === running) this.#runPromise = null;
        if (this.#started && !this.#stopped && this.#pendingWake) {
          queueMicrotask(() => void this.#drainWake());
        }
        // Safety net: several exit paths (dispatch_expired, dispatch_blocked,
        // claim_lost, aborts, or an authority commit throwing inside a wait)
        // used to return with NO timer armed, so the scan loop silently died
        // until the next external wake. Every run now guarantees a future
        // wake while the runner is live.
        if (
          this.#started &&
          !this.#stopped &&
          this.#timer === null &&
          !this.#pendingWake
        ) {
          this.#schedule(this.#idleScanMs);
        }
      });
    this.#runPromise = running;
    return running;
  }

  async stop(): Promise<void> {
    if (this.#stopped) {
      await this.#runPromise?.catch(() => undefined);
      return;
    }
    this.#stopped = true;
    this.#pendingWake = false;
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    this.#controller?.abort();
    await this.#runPromise?.catch(() => undefined);
  }

  /**
   * Called only after a durable pause control commits in the API layer.
   *
   * Refuses while that action is inside its one paid POST: the send is the
   * only irreversible step, and cutting it would spend Cognition while the
   * committed pause suppresses the unknown-settlement record. Everything it
   * can abort is a GET-only recovery cycle.
   */
  abortRecovery(actionId: string): boolean {
    if (
      this.#activeActionId !== actionId ||
      this.#sendingActionId === actionId ||
      this.#controller === null
    ) {
      return false;
    }
    this.#controller.abort();
    return true;
  }

  async #drainWake(): Promise<void> {
    if (this.#stopped || !this.#started || !this.#pendingWake) return;
    this.#pendingWake = false;
    await this.runOnce();
  }

  #schedule(milliseconds: number): void {
    if (!this.#started || this.#stopped) return;
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.wake();
    }, milliseconds);
    this.#timer.unref?.();
  }

  async #runClaim(signal: AbortSignal): Promise<MindsTaskRunnerResult> {
    if (this.#stopped) return { disposition: 'stopped' };
    let claim: MindsTaskClaim;
    try {
      claim = this.#authority.claimNextMindsTask();
    } catch {
      this.#schedule(this.#idleScanMs);
      return {
        disposition: 'transient_failure',
        reasonCode: 'CLAIM_UNAVAILABLE',
      };
    }
    if (claim.disposition === 'none') {
      this.#schedule(this.#idleScanMs);
      return claim;
    }
    if (claim.disposition === 'recover_only') {
      this.#activeActionId = claim.task.projection.preparation.actionId;
      this.#noteAttentionThreshold(claim.task);
      const recovery = await this.#recovery.recover(claim.task, signal);
      this.#activeActionId = null;
      this.#scheduleAfterRecovery(claim.task, recovery);
      return { disposition: 'recover_only', recovery };
    }
    return await this.#dispatch(claim.task, signal);
  }

  async #dispatch(
    task: DispatchableMindsTask,
    signal: AbortSignal,
  ): Promise<MindsTaskRunnerResult> {
    let preparation: ConfirmedMindsTaskPreparation;
    try {
      preparation = assertMindsTaskPreparationIntegrity(
        task.projection.preparation,
      );
    } catch {
      return {
        disposition: 'claim_lost',
      };
    }
    if (
      task.projection.actionState !== 'authorized' ||
      !['eligible', 'waiting'].includes(task.projection.dispatchEligibility)
    ) {
      return { disposition: 'claim_lost' };
    }
    if (this.#clock() >= preparation.sendBy) {
      this.#authority.commitMindsTaskDispatchExpired(
        this.#controlInput(preparation),
      );
      return { disposition: 'dispatch_expired' };
    }

    let seat: MindsPrincipalBinding | null;
    try {
      seat = this.#authority.getActiveMindsPrincipalBinding(
        preparation.workspaceId,
        preparation.mindId,
      );
    } catch {
      return this.#wait(preparation, 'PREFLIGHT_UNAVAILABLE');
    }
    if (
      seat === null ||
      seat.workspaceId !== preparation.workspaceId ||
      seat.mindId !== preparation.mindId ||
      seat.operatorUserId !== preparation.confirmedBy ||
      !seat.permittedOutboundTasks.includes(preparation.transportTask) ||
      seat.taskAliases[preparation.transportTask] !== preparation.alias
    ) {
      return this.#block(preparation, 'MIND_BINDING_MISMATCH');
    }

    const interactionId = mindsTaskInteractionId(preparation);
    const invocation = mindsTaskInvocationContext(preparation, interactionId);
    const client = this.#transport.forInvocation(invocation);
    let cognitionBalanceBefore: number;
    let preEnsureHistory: readonly MindsMessage[];
    try {
      const mind = await client.getMind(preparation.mindId, signal);
      if (
        mind.mindId !== preparation.mindId ||
        mind.isEnabled !== true
      ) {
        return this.#block(preparation, 'MIND_BINDING_MISMATCH');
      }
    } catch {
      if (signal.aborted) return abortResult();
      return this.#wait(preparation, 'PREFLIGHT_UNAVAILABLE');
    }
    try {
      const balance = await client.getCognitionBalance(
        preparation.mindId,
        signal,
      );
      if (
        balance.mindId !== preparation.mindId ||
        !Number.isFinite(balance.cognition) ||
        balance.cognition < 0
      ) {
        return this.#wait(preparation, 'PREFLIGHT_UNAVAILABLE');
      }
      cognitionBalanceBefore = balance.cognition;
      if (
        cognitionBalanceBefore <
        preparation.safetyPolicy.minimumCognitionBalance
      ) {
        return this.#wait(preparation, 'BALANCE_BELOW_FLOOR');
      }
      try {
        preEnsureHistory = await client.getHistory(preparation.alias, {
          limit: 200,
          signal,
        });
      } catch (error) {
        if (!historyAbsenceIsProven(error)) throw error;
        preEnsureHistory = [];
      }
    } catch {
      if (signal.aborted) return abortResult();
      return this.#wait(preparation, 'PREFLIGHT_UNAVAILABLE');
    }

    try {
      buildMindsHistorySnapshot({
        capturedAt: this.#clock(),
        rows: preEnsureHistory,
      });
    } catch {
      return this.#wait(preparation, 'HISTORY_SNAPSHOT_UNUSABLE');
    }
    if (
      hasPreexistingNonce(
        preEnsureHistory,
        preparation.canonicalProviderRequest.responseNonce,
      )
    ) {
      return this.#block(preparation, 'NONCE_PREEXISTED');
    }

    let snapshotRows: readonly MindsMessage[];
    try {
      const conversation = await client.ensureConversation(
        preparation.alias,
        preparation.mindId,
        signal,
      );
      if (
        (conversation.alias !== undefined &&
          conversation.alias !== null &&
          conversation.alias !== preparation.alias) ||
        (conversation.mindId !== undefined &&
          conversation.mindId !== preparation.mindId)
      ) {
        return this.#block(preparation, 'MIND_BINDING_MISMATCH');
      }
      try {
        snapshotRows = await client.getHistory(preparation.alias, {
          limit: 200,
          signal,
        });
      } catch (error) {
        // A conversation ensured this instant can still read back 404 for a
        // moment; proven absence IS the empty pre-send snapshot.
        if (!historyAbsenceIsProven(error)) throw error;
        snapshotRows = [];
      }
    } catch {
      if (signal.aborted) return abortResult();
      return this.#wait(preparation, 'PREFLIGHT_UNAVAILABLE');
    }

    if (
      hasPreexistingNonce(snapshotRows, preparation.canonicalProviderRequest.responseNonce)
    ) {
      return this.#block(preparation, 'NONCE_PREEXISTED');
    }

    let historySnapshotBefore;
    try {
      historySnapshotBefore = buildMindsHistorySnapshot({
        capturedAt: this.#clock(),
        rows: snapshotRows,
      });
    } catch {
      return this.#wait(preparation, 'HISTORY_SNAPSHOT_UNUSABLE');
    }

    const startedAt = this.#clock();
    if (startedAt >= preparation.sendBy) {
      this.#authority.commitMindsTaskDispatchExpired({
        workspaceId: preparation.workspaceId,
        actionId: preparation.actionId,
        actorId: CONTINUUM_API_CONTROLLER_SERVICE_ID,
        occurredAt: startedAt,
      });
      return { disposition: 'dispatch_expired' };
    }
    const event = mindsTaskStartedEvent({
      preparation,
      proposalId: task.authorizationProposalId,
      interactionId,
      occurredAt: startedAt,
    });
    const startedAudit = mindsTaskStartedAudit({
      preparation,
      interactionId,
      occurredAt: startedAt,
      historySnapshotBefore,
      cognitionBalanceBefore,
    });
    let begin: { readonly disposition: 'committed' | 'already_committed' };
    try {
      begin = this.#authority.beginConfirmedMindsTaskAttempt({
        event,
        startedAudit,
      });
    } catch {
      const current = this.#authority.getMindsTaskProjection(
        preparation.workspaceId,
        preparation.actionId,
      );
      if (
        current !== null &&
        ['started', 'completion_unknown', 'reconciling'].includes(
          current.actionState,
        )
      ) {
        this.#activeActionId = preparation.actionId;
        const recovery = await this.#recovery.recover(
          {
            projection: current,
            authorizationProposalId: task.authorizationProposalId,
            startedEventId: event.actionEventId,
            startedAt,
            interactionId,
            startedAudit: MindsAuditRecordV2Schema.parse(startedAudit.record),
            recoveryCycleOrdinal: 0,
          },
          signal,
        );
        return { disposition: 'recover_only', recovery };
      }
      return { disposition: 'claim_lost' };
    }
    const recoverable: RecoverableMindsTask = {
      projection: startedProjection(task.projection, startedAudit),
      authorizationProposalId: task.authorizationProposalId,
      startedEventId: event.actionEventId,
      startedAt,
      interactionId,
      startedAudit: MindsAuditRecordV2Schema.parse(startedAudit.record),
      recoveryCycleOrdinal: 0,
    };
    if (begin.disposition !== 'committed') {
      this.#activeActionId = preparation.actionId;
      const recovery = await this.#recovery.recover(recoverable, signal);
      this.#activeActionId = null;
      this.#scheduleAfterRecovery(recoverable, recovery);
      return { disposition: 'recover_only', recovery };
    }

    this.#activeActionId = preparation.actionId;
    // The one paid POST. A pause must not cut this: aborting cannot un-spend
    // the money, and the abort would land exactly where the now-durable pause
    // makes the unknown-settlement path return early — leaving a charged send
    // with nothing but STARTED on disk. The pause is already written, so the
    // next cycle honours it without interrupting the send in flight.
    this.#sendingActionId = preparation.actionId;
    let sendFailed = false;
    try {
      await client.sendMessage({
        alias: preparation.alias,
        messageText: canonicalJson(preparation.canonicalProviderRequest),
        signal,
      });
    } catch {
      sendFailed = true;
    } finally {
      this.#sendingActionId = null;
    }
    if (sendFailed) {
      const recovery = await this.#recovery.recordDispatchUnknown(recoverable);
      this.#activeActionId = null;
      this.#scheduleAfterRecovery(recoverable, recovery);
      return { disposition: 'dispatch_unknown', recovery };
    }
    const recovery = await this.#recovery.recover(recoverable, signal);
    this.#activeActionId = null;
    this.#scheduleAfterRecovery(recoverable, recovery);
    return { disposition: 'dispatched', recovery };
  }

  /**
   * A paid task whose result is still unknown has to say so on its own.
   *
   * The policy declares `attentionAfterMs`, and nothing on a schedule ever
   * read it: an unknown task stayed silent until the 24-hour recovery horizon
   * ran out, so the owner's only signal that their money was in limbo arrived
   * a day late. The threshold instant is derived from the durable STARTED
   * time, not from when the Runner happened to look, so every replay commits
   * byte-identically and the second observation is `already_committed`.
   *
   * Recording attention must never be able to stop recovery, so a refusal
   * here is swallowed: the check that follows is what actually settles money.
   */
  #noteAttentionThreshold(task: RecoverableMindsTask): void {
    const dueMs = attentionDueMs(task);
    if (Date.parse(this.#clock()) < dueMs) return;
    try {
      const dueAt = new Date(dueMs).toISOString();
      this.#authority.commitMindsTaskAttention({
        workspaceId: task.projection.preparation.workspaceId,
        actionId: task.projection.preparation.actionId,
        actorId: CONTINUUM_API_CONTROLLER_SERVICE_ID,
        occurredAt: dueAt,
        kind: 'attention_due',
        startedEventId: task.startedEventId,
      });
    } catch {
      /* An attention notice never blocks the check that settles money. */
    }
  }

  #scheduleAfterRecovery(
    task: RecoverableMindsTask,
    recovery: MindsTaskRecoveryResult,
  ): void {
    if (
      recovery.disposition === 'settled_succeeded' ||
      recovery.disposition === 'settled_failed' ||
      recovery.disposition === 'paused' ||
      recovery.disposition === 'recovery_window_exhausted'
    ) {
      return;
    }
    const backoffMs = mindsTaskRecoveryDelayMs(
      task.projection.preparation.actionId,
      task.recoveryCycleOrdinal,
    );
    // If the attention threshold lands before the next backoff wake, wake at
    // the threshold instead — otherwise the notice is declared at five
    // minutes and delivered whenever the ladder next happens to fire.
    const untilAttentionMs = attentionDueMs(task) - Date.parse(this.#clock());
    this.#schedule(
      untilAttentionMs > 0 && untilAttentionMs < backoffMs
        ? Math.max(250, untilAttentionMs)
        : backoffMs,
    );
  }

  #controlInput(preparation: ConfirmedMindsTaskPreparation): {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
  } {
    return {
      workspaceId: preparation.workspaceId,
      actionId: preparation.actionId,
      actorId: CONTINUUM_API_CONTROLLER_SERVICE_ID,
      occurredAt: this.#clock(),
    };
  }

  #wait(
    preparation: ConfirmedMindsTaskPreparation,
    reasonCode:
      | 'PREFLIGHT_UNAVAILABLE'
      | 'BALANCE_BELOW_FLOOR'
      | 'HISTORY_SNAPSHOT_UNUSABLE',
  ): MindsTaskRunnerResult {
    // Recording that we are waiting is bookkeeping; continuing to wait is the
    // behaviour. A refused note must never end the retry cadence, and must
    // never be reported as an unexplained Runner failure.
    let noted = true;
    try {
      this.#authority.commitMindsTaskPreflightWaiting({
        ...this.#controlInput(preparation),
        reasonCode,
      });
    } catch {
      noted = false;
    }
    this.#schedule(
      mindsTaskPreflightRetryDelayMs(
        preparation.safetyPolicy.preflightRetryMs,
        this.#clock(),
        preparation.sendBy,
      ),
    );
    return noted
      ? { disposition: 'preflight_waiting', reasonCode }
      : {
          disposition: 'transient_failure',
          reasonCode: 'PREFLIGHT_WAITING_COMMIT_FAILED',
        };
  }

  #block(
    preparation: ConfirmedMindsTaskPreparation,
    reasonCode: 'MIND_BINDING_MISMATCH' | 'NONCE_PREEXISTED',
  ): MindsTaskRunnerResult {
    this.#authority.commitMindsTaskDispatchBlocked({
      ...this.#controlInput(preparation),
      reasonCode,
    });
    return { disposition: 'dispatch_blocked', reasonCode };
  }
}
