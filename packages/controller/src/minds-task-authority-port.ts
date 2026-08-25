import { MindsAuditRecordV2Schema } from '@continuum/minds-adapter';
import type { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import type { MindsTaskClaim, MindsTaskRunnerAuthority } from './minds-task-runner.js';

/**
 * Production Runner authority over the real Store.
 *
 * Every method is a passthrough to a transaction-owning Store bundle; the
 * one adaptation is the claim, whose durable raw v2 STARTED audit is parsed
 * with the adapter schema before the Runner may trust it. A claim row that
 * fails that parse is corrupt authority — the adapter throws, the Runner
 * surfaces CLAIM_UNAVAILABLE, and nothing is dispatched or recovered from
 * an unverified record.
 */
export const mindsTaskRunnerAuthorityFromStore = (
  store: ContinuumSQLiteStore,
): MindsTaskRunnerAuthority => ({
  claimNextMindsTask(): MindsTaskClaim {
    const claim = store.claimNextMindsTask();
    if (claim.disposition !== 'recover_only') return claim;
    return {
      disposition: 'recover_only',
      task: {
        ...claim.task,
        startedAudit: MindsAuditRecordV2Schema.parse(claim.task.startedAudit),
      },
    };
  },
  getActiveMindsPrincipalBinding: (workspaceId, mindId) =>
    store.getActiveMindsPrincipalBinding(workspaceId, mindId),
  beginConfirmedMindsTaskAttempt: (input) =>
    store.beginConfirmedMindsTaskAttempt(input),
  commitMindsTaskDispatchExpired: (input) =>
    store.commitMindsTaskDispatchExpired(input),
  commitMindsTaskDispatchBlocked: (input) =>
    store.commitMindsTaskDispatchBlocked(input),
  commitMindsTaskPreflightWaiting: (input) =>
    store.commitMindsTaskPreflightWaiting(input),
  commitMindsTaskAttention: (input) => store.commitMindsTaskAttention(input),
  getMindsTaskProjection: (workspaceId, actionId) =>
    store.getMindsTaskProjection(workspaceId, actionId),
  commitInitialMindsTaskUnknown: (input) =>
    store.commitInitialMindsTaskUnknown(input),
  beginMindsTaskReconciliation: (input) =>
    store.beginMindsTaskReconciliation(input),
  finishMindsTaskReconciliationUnknown: (input) =>
    store.finishMindsTaskReconciliationUnknown(input),
  commitMindsRecoveryWindowExhausted: (input) =>
    store.commitMindsRecoveryWindowExhausted(input),
  commitMindsTaskRecoveryCandidate: (input) =>
    store.commitMindsTaskRecoveryCandidate(input),
  commitMindsTaskRecoveryInvalid: (input) =>
    store.commitMindsTaskRecoveryInvalid(input),
});
