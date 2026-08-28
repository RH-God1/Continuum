/**
 * Autonomous follow-up *prepare* (R3 §7 W4, A11-shaped): the human authorizes
 * the follow-up ONCE and in advance; the agent decides WHEN it is due and
 * prepares WHAT leaves the machine — up to the spend line; the human still
 * confirms the cost-incurring invocation (Invariant 22).
 *
 * Substrate (nothing new in storage, no new principal lane on `action.request`):
 *   - the durable intent is a human-requested, human-confirmed
 *     `action.request` for the zero-spend `preparation`-domain capability
 *     `creation.followup.prepare` (params: the task scope). It sits in
 *     `action_state` as `authorized` and survives restart because it is
 *     authority. `action.request` stays human-only exactly as the action
 *     plane was designed ("the seat's path is execution");
 *   - the due time is DERIVED: `dueAt = dependency.settledAt + graceMs`, so
 *     replay recomputes it and an injected clock controls it (A2);
 *   - the fire is `executeAction` by the follow-up preparer SERVICE principal
 *     under a human-declared delegation grant: STARTED before the effect, the
 *     same confirm-time Prepare a human airlock runs, an independent read-back
 *     of the resulting challenge, settlement + OutcomeObservation in one
 *     transaction. Bindings and brief are resolved from CURRENT authority at
 *     fire time, so a correction recorded after the authorization is in the
 *     manifest;
 *   - refusal is the gate's own: the execution proposal is re-derived against
 *     current grants and constraints at fire time — a revoked/expired grant or
 *     a declared constraint cap yields a failed execution receipt, the action
 *     stays authorized, and nothing retries until the governing authority
 *     changes;
 *   - `effectKey = followup-prepare:<scope segments>` is the stable `effectId`,
 *     derivable at authorization time; each execution is a distinct attempt;
 *     dedupe is by effectKey (Invariants 27/34);
 *   - the human confirmation is unchanged: the prepared challenge is handed to
 *     the same-origin UI and confirmed through `POST /minds-tasks/confirm`.
 *
 * Boundaries, stated: one API process runs one pass at a time; one
 * authorization yields one autonomous prepare; the challenge is process-local
 * and expires (the card says so and offers the ordinary airlock) — the agent
 * never re-prepares silently.
 */
import type { PrincipalBinding } from '@continuum/contracts';
import {
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import type {
  ContinuumSQLiteStore,
  StoredActionState,
  StoredGateReceipt,
} from '@continuum/storage-sqlite';

import type {
  ActionAdapter,
  ActionAdapterInput,
  ActionEffectResult,
  ActionProvenance,
  ActionVerifyResult,
} from './action-adapters.js';
import type { CreatorCard } from './creator-cards.js';
import { deterministicId } from './ids.js';
import type { ProposalGate } from './proposal-gate.js';

export const FOLLOWUP_PREPARE_CAPABILITY_ID = 'creation.followup.prepare';
export const FOLLOWUP_PREPARE_ADAPTER_ID = 'continuum.followup-prepare.v1';
/** Subject of the project-scope memory that carries the source excerpt. */
export const SOURCE_EXCERPT_MEMORY_SUBJECT = 'source.artifact.excerpt';

export interface FollowUpMemoryBinding {
  readonly memoryId: string;
  readonly version: number;
  readonly scopePath: string;
  readonly recordSha256: string;
  readonly utf8Bytes: number;
}

export interface FollowUpPrepareRequest {
  readonly taskVariant: 'creation.continue_work';
  readonly requestId: string;
  readonly brief: string;
  readonly scopePath: string;
  readonly selectedExactBindings: readonly FollowUpMemoryBinding[];
  readonly selectedParentBindings: readonly FollowUpMemoryBinding[];
}

export interface FollowUpPreparedChallenge {
  readonly requestId: string;
  readonly strictRequestSha256: string;
  readonly renderedManifestSha256: string;
  readonly payloadSha256: string;
  readonly confirmationExpiresAt: string;
}

/**
 * The confirmation service seen from the adapter. `findLive` is the
 * INDEPENDENT read-back path: it consults the service's own table of live
 * challenges, never the value `prepare` returned.
 */
export interface FollowUpConfirmationPort {
  prepare(
    workspaceId: string,
    request: FollowUpPrepareRequest,
  ): Promise<FollowUpPreparedChallenge>;
  findLive(workspaceId: string, requestId: string): FollowUpPreparedChallenge | null;
  discard(workspaceId: string, requestId: string): void;
}

/** What the fire needs from CURRENT authority, resolved at execute time. */
export interface FollowUpContext {
  readonly scopePath: string;
  readonly title: string;
  readonly dependencyScopePath: string | null;
  readonly dependencySimulationId: string;
  readonly dependencySettledAt: string;
  readonly excerpt: string | null;
  readonly exact: readonly FollowUpMemoryBinding[];
  readonly parents: readonly FollowUpMemoryBinding[];
}

export interface FollowUpResolverPort {
  /** Null when the task is unknown or its dependency has not settled. */
  resolve(workspaceId: string, scopePath: string, now: string): FollowUpContext | null;
}

/** The only parameter the human authorizes: which task scope to prepare. */
export interface FollowUpPrepareParams {
  readonly scopePath: string;
  readonly selection: 'exact_and_parents';
}

/**
 * The stable effect identity, derivable at authorization time. Effect keys
 * admit `[a-z0-9._:-]` only, so the scope path's segments are joined by `:`
 * (`/creator/x/tasks/y` → `followup-prepare:creator:x:tasks:y`).
 */
export const followUpEffectKey = (scopePath: string): string =>
  `followup-prepare:${scopePath
    .split('/')
    .filter((segment) => segment.length > 0)
    .join(':')}`;

const sortBindings = (
  bindings: readonly FollowUpMemoryBinding[],
): readonly FollowUpMemoryBinding[] =>
  [...bindings]
    .map(({ memoryId, version, scopePath, recordSha256, utf8Bytes }) => ({
      memoryId,
      version,
      scopePath,
      recordSha256,
      utf8Bytes,
    }))
    .sort((left, right) =>
      left.memoryId < right.memoryId ? -1 : left.memoryId > right.memoryId ? 1 : 0,
    );

export const followUpPrepareParams = (
  raw: Readonly<Record<string, unknown>>,
): FollowUpPrepareParams => {
  const scopePath = raw['scopePath'];
  if (typeof scopePath !== 'string' || !scopePath.startsWith('/')) {
    throw new Error('follow-up prepare parameter scopePath must be an absolute scope path');
  }
  if (raw['selection'] !== 'exact_and_parents') {
    throw new Error('follow-up prepare parameter selection must be exact_and_parents');
  }
  return { scopePath, selection: 'exact_and_parents' };
};

export const followUpPrepareRequestId = (
  workspaceId: string,
  context: FollowUpContext,
): string =>
  deterministicId('req', 'continuum.followup-prepare.v1', [
    workspaceId,
    context.scopePath,
    context.dependencySimulationId,
  ]);

export const followUpBrief = (context: FollowUpContext): string =>
  context.excerpt === null
    ? `Task: ${context.title}`
    : `${context.excerpt}\n\nTask: ${context.title}`;

export const followUpPrepareRequest = (
  workspaceId: string,
  context: FollowUpContext,
): FollowUpPrepareRequest => ({
  taskVariant: 'creation.continue_work',
  requestId: followUpPrepareRequestId(workspaceId, context),
  brief: followUpBrief(context),
  scopePath: context.scopePath,
  selectedExactBindings: sortBindings(context.exact),
  selectedParentBindings: sortBindings(context.parents),
});

/** Must equal the confirmation service's own strict request digest. */
export const followUpStrictRequestSha256 = (
  workspaceId: string,
  request: FollowUpPrepareRequest,
): string =>
  sha256CanonicalJson({ workspaceId, request } as unknown as JsonValue);

const outcomeDigest = (requestId: string, strictRequestSha256: string): string =>
  sha256CanonicalJson({ requestId, strictRequestSha256 } as unknown as JsonValue);

const ABSENT_DIGEST = `sha256:${sha256Utf8('follow-up challenge absent')}`;

export const createFollowUpPrepareAdapter = (ports: {
  readonly resolver: FollowUpResolverPort;
  readonly confirmations: FollowUpConfirmationPort;
}): ActionAdapter => {
  const contextOf = (input: ActionAdapterInput): FollowUpContext => {
    const params = followUpPrepareParams(input.params);
    const context = ports.resolver.resolve(input.workspaceId, params.scopePath, input.now);
    if (context === null) {
      throw new Error(
        `follow-up ${params.scopePath} is not due: unknown task or its dependency has not settled`,
      );
    }
    return context;
  };
  return {
    adapterId: FOLLOWUP_PREPARE_ADAPTER_ID,
    capabilityId: FOLLOWUP_PREPARE_CAPABILITY_ID,
    effectKey: (input: ActionAdapterInput): string =>
      followUpEffectKey(followUpPrepareParams(input.params).scopePath),
    scopePath: (input: ActionAdapterInput): string =>
      followUpPrepareParams(input.params).scopePath,
    expectedOutcome: (input: ActionAdapterInput) => {
      const request = followUpPrepareRequest(input.workspaceId, contextOf(input));
      const strict = followUpStrictRequestSha256(input.workspaceId, request);
      return {
        sha256: outcomeDigest(request.requestId, strict),
        summary: `challenge ${request.requestId} live for exact request ${strict}`,
      };
    },
    execute: async (input: ActionAdapterInput): Promise<ActionEffectResult> => {
      const request = followUpPrepareRequest(input.workspaceId, contextOf(input));
      const prepared = await ports.confirmations.prepare(input.workspaceId, request);
      return {
        disposition: 'applied',
        detail: `prepared ${prepared.requestId} from current authority: manifest ${prepared.renderedManifestSha256}, payload ${prepared.payloadSha256}, ${String(request.selectedExactBindings.length + request.selectedParentBindings.length)} memories bound, confirm by ${prepared.confirmationExpiresAt}; zero sends, zero Minds-side cost`,
      };
    },
    verify: async (input: ActionAdapterInput): Promise<ActionVerifyResult> => {
      const requestId = followUpPrepareRequestId(input.workspaceId, contextOf(input));
      const live = ports.confirmations.findLive(input.workspaceId, requestId);
      if (live === null) {
        return {
          observedSha256: ABSENT_DIGEST,
          observedSummary: 'no live challenge',
          detail: `no live challenge for ${requestId}`,
        };
      }
      return {
        observedSha256: outcomeDigest(live.requestId, live.strictRequestSha256),
        observedSummary: `challenge ${live.requestId} live until ${live.confirmationExpiresAt}`,
        detail: `manifest ${live.renderedManifestSha256}`,
      };
    },
    provenance: (input: ActionAdapterInput): ActionProvenance => {
      const context = contextOf(input);
      return {
        consumedMemoryIds: [...context.exact, ...context.parents]
          .map((binding) => binding.memoryId)
          .sort(),
        producedObjectId: `minds-task-challenge:${followUpPrepareRequestId(input.workspaceId, context)}`,
      };
    },
    compensate: async (input: ActionAdapterInput): Promise<ActionEffectResult> => {
      const requestId = followUpPrepareRequestId(input.workspaceId, contextOf(input));
      ports.confirmations.discard(input.workspaceId, requestId);
      return { disposition: 'applied', detail: `discarded challenge ${requestId}` };
    },
  };
};

// ---------------------------------------------------------------------------
// Derived view
// ---------------------------------------------------------------------------

export type FollowUpStatus =
  | 'none'
  | 'unauthorized'
  | 'scheduled'
  | 'due'
  | 'preparing'
  | 'prepared'
  | 'refused'
  | 'failed';

export interface FollowUpView {
  readonly platform: string;
  readonly scopePath: string;
  readonly dependencyPlatform: string | null;
  readonly effectKey: string;
  readonly dueAt: string | null;
  readonly status: FollowUpStatus;
  readonly authorization: {
    readonly actionId: string;
    readonly state: string;
    readonly requestedAt: string;
  } | null;
  readonly prepared: {
    readonly actionId: string;
    readonly settledAt: string;
    readonly prepareRequestId: string;
  } | null;
  readonly refusal: {
    readonly verdict: string;
    readonly reasons: readonly string[];
    readonly at: string;
    readonly proposalId: string;
  } | null;
}

/** Adapter failures tolerated before the follow-up is quarantined as `failed`. */
export const FOLLOWUP_MAX_FAILED_ATTEMPTS = 3;

const OPEN_STATES: ReadonlySet<string> = new Set([
  'started',
  'completion_unknown',
  'reconciling',
  'compensation_started',
]);

const executionReceiptsFor = (
  receipts: readonly StoredGateReceipt[],
  actionId: string,
): readonly StoredGateReceipt[] =>
  receipts
    .filter((entry) => {
      const input = entry.executionInput as Record<string, unknown> | null;
      return (
        entry.proposal.capabilityId === FOLLOWUP_PREPARE_CAPABILITY_ID &&
        input !== null &&
        typeof input === 'object' &&
        input['kind'] === 'action.execute' &&
        input['actionId'] === actionId
      );
    })
    .sort((left, right) =>
      left.receipt.completedAt < right.receipt.completedAt ? -1 : 1,
    );

export const deriveFollowUps = (input: {
  readonly workspaceId: string;
  readonly cards: readonly CreatorCard[];
  readonly actions: readonly StoredActionState[];
  readonly receipts: readonly StoredGateReceipt[];
  readonly now: string;
  readonly graceMs: number;
}): readonly FollowUpView[] => {
  if (!Number.isSafeInteger(input.graceMs) || input.graceMs < 0) {
    throw new Error('follow-up grace must be a non-negative integer');
  }
  return input.cards.map((card): FollowUpView => {
    const effectKey = followUpEffectKey(card.scopePath);
    const base = {
      platform: card.platform,
      scopePath: card.scopePath,
      dependencyPlatform: card.dependsOnPlatform,
      effectKey,
    };
    const actions = input.actions
      .filter(
        (action) =>
          action.capabilityId === FOLLOWUP_PREPARE_CAPABILITY_ID &&
          action.effectKey === effectKey,
      )
      .sort((left, right) => (left.updatedAt < right.updatedAt ? -1 : 1));
    const latest = actions.at(-1) ?? null;
    const dueAt =
      card.advancedBy === null
        ? null
        : new Date(Date.parse(card.advancedBy.settledAt) + input.graceMs).toISOString();
    const authorization =
      latest === null
        ? null
        : {
            actionId: latest.actionId,
            state: latest.state,
            requestedAt:
              (latest.request as { readonly createdAt?: string } | null)?.createdAt ??
              latest.updatedAt,
          };
    const receipts = latest === null ? [] : executionReceiptsFor(input.receipts, latest.actionId);
    const latestReceipt = receipts.at(-1) ?? null;
    const failedAttempts = receipts.filter(
      (entry) => entry.receipt.outcome === 'failed',
    ).length;
    const refusal =
      latestReceipt !== null && latestReceipt.receipt.outcome === 'rejected_forbidden'
        ? {
            verdict: latestReceipt.decision.verdict,
            reasons: latestReceipt.decision.reasons,
            at: latestReceipt.receipt.completedAt,
            proposalId: latestReceipt.proposal.proposalId,
          }
        : null;
    let status: FollowUpStatus;
    if (card.state !== 'ready' || card.latestTask !== null || card.dependsOnPlatform === null) {
      status = 'none';
    } else if (latest === null) {
      status = 'unauthorized';
    } else if (latest.state === 'settled_succeeded') {
      status = 'prepared';
    } else if (OPEN_STATES.has(latest.state)) {
      status = 'preparing';
    } else if (latest.state === 'settled_failed' || failedAttempts >= FOLLOWUP_MAX_FAILED_ATTEMPTS) {
      // Poison quarantine: bounded attempts, visible, never blocking the head.
      status = 'failed';
    } else if (refusal !== null && latest.state === 'authorized') {
      status = 'refused';
    } else if (latest.state === 'authorized') {
      status = dueAt !== null && input.now >= dueAt ? 'due' : 'scheduled';
    } else {
      status = 'none';
    }
    // The challenge id is a pure function of authority (scope + the settling
    // simulation), so the view recomputes it instead of parsing a receipt.
    const preparedRequestId =
      card.advancedBy === null
        ? null
        : deterministicId('req', 'continuum.followup-prepare.v1', [
            input.workspaceId,
            card.scopePath,
            card.advancedBy.simulationId,
          ]);
    return {
      ...base,
      dueAt,
      status,
      authorization,
      prepared:
        latest !== null && latest.state === 'settled_succeeded' && preparedRequestId !== null
          ? { actionId: latest.actionId, settledAt: latest.updatedAt, prepareRequestId: preparedRequestId }
          : null,
      refusal,
    };
  });
};

// ---------------------------------------------------------------------------
// The pass
// ---------------------------------------------------------------------------

export interface FollowUpPassDeps {
  readonly workspaceId: string;
  readonly store: ContinuumSQLiteStore;
  readonly gate: ProposalGate;
  /** The follow-up preparer: kind 'service', bound to this workspace. */
  readonly principal: PrincipalBinding;
  /** Injected so tests and replays are deterministic. */
  readonly clock: () => string;
  readonly graceMs: number;
  readonly cards: () => readonly CreatorCard[];
}

export interface FollowUpPassResult {
  readonly at: string;
  readonly fired: readonly {
    readonly scopePath: string;
    readonly actionId: string;
    readonly outcome: string;
    readonly detail: string | null;
  }[];
  readonly refused: readonly {
    readonly scopePath: string;
    readonly actionId: string;
    readonly verdict: string;
    readonly reasons: readonly string[];
  }[];
  readonly skipped: readonly { readonly scopePath: string; readonly reason: string }[];
  readonly views: readonly FollowUpView[];
}

const latestGovernanceChangeAt = (
  store: ContinuumSQLiteStore,
  workspaceId: string,
): string | null =>
  store
    .listAgencyRecords(workspaceId, { kinds: ['delegation', 'constraint'] })
    .map((entry) => entry.updatedAt)
    .sort()
    .at(-1) ?? null;

export const runFollowUpPass = async (
  deps: FollowUpPassDeps,
): Promise<FollowUpPassResult> => {
  const at = deps.clock();
  const cards = deps.cards();
  const views = deriveFollowUps({
    workspaceId: deps.workspaceId,
    cards,
    actions: deps.store.listActionStates(deps.workspaceId),
    receipts: deps.store.listGateReceipts(deps.workspaceId),
    now: at,
    graceMs: deps.graceMs,
  });
  const fired: FollowUpPassResult['fired'][number][] = [];
  const refused: FollowUpPassResult['refused'][number][] = [];
  const skipped: FollowUpPassResult['skipped'][number][] = [];
  const governanceChangedAt = latestGovernanceChangeAt(deps.store, deps.workspaceId);

  for (const view of views) {
    if (view.status === 'refused') {
      const refusedAt = view.refusal?.at ?? at;
      if (governanceChangedAt === null || governanceChangedAt <= refusedAt) {
        skipped.push({ scopePath: view.scopePath, reason: 'refused_until_governance_changes' });
        continue;
      }
    } else if (view.status !== 'due') {
      continue;
    }
    if (view.authorization === null) continue;
    const actionId = view.authorization.actionId;
    const requestId = deterministicId(
      'req',
      'continuum.followup-prepare.action-execute.v1',
      [deps.workspaceId, actionId, at],
    ) as `req_${string}`;
    const compiled = deps.gate.compileActionExecution({
      requestId,
      workspaceId: deps.workspaceId as never,
      actionId,
      principal: deps.principal,
      at: at as never,
    } as never);
    const decision = deps.gate.decide(compiled, at);
    const execution = await deps.gate.executeAction(compiled, decision, {
      now: at,
      confirmation: null,
      settledAt: deps.clock(),
    });
    if (execution.receipt.outcome === 'executed') {
      fired.push({
        scopePath: view.scopePath,
        actionId,
        outcome: execution.receipt.outcome,
        detail: execution.receipt.detail,
      });
    } else {
      refused.push({
        scopePath: view.scopePath,
        actionId,
        verdict: decision.verdict,
        reasons: decision.reasons,
      });
    }
  }
  return { at, fired, refused, skipped, views };
};

/** The earliest future due time among scheduled follow-ups, for the timer. */
export const nextFollowUpDueAt = (views: readonly FollowUpView[]): string | null =>
  views
    .filter((view) => view.status === 'scheduled' && view.dueAt !== null)
    .map((view) => view.dueAt as string)
    .sort()[0] ?? null;
