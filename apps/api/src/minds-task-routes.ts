import { randomBytes, randomUUID } from 'node:crypto';

import {
  CanonicalTimestampSchema,
  ConfirmedMindsTaskPreparationSchema,
  MemoryScopePathSchema,
  MindsTaskSafetyPolicySchema,
  RequestIdSchema,
  Sha256DigestSchema,
  WorkspaceAuthorityHeadSchema,
  WorkspaceIdSchema,
  type ConfirmedMindsTaskPreparation,
  type MindsTaskSafetyPolicy,
} from '@continuum/contracts';
import {
  MindsTaskPrepareRequestSchema,
  buildMindsTaskConfirmationPresentation,
  type MindsTaskConfirmationPresentation,
  type MindsTaskPreparationPreview,
} from '@continuum/controller';
import {
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import { z } from 'zod';

import { type ConfirmationChallengeJournal } from './challenge-journal.js';

const DEFAULT_CHALLENGE_TTL_MS = 600_000;
const DEFAULT_MAX_CHALLENGES = 16;
const DEFAULT_MAX_CHALLENGES_PER_WORKSPACE = 4;
const DEFAULT_MAX_CHALLENGE_BYTES = 33_554_432;
const IDENTITY_ATTEMPTS = 3;

const ResponseNonceSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{32,128}$/u);

export const MindsTaskConfirmRequestSchema = z
  .object({
    confirmationToken: z.string().uuid(),
    requestId: RequestIdSchema,
    prepareRequestSha256: Sha256DigestSchema,
    requestSha256: Sha256DigestSchema,
    payloadSha256: Sha256DigestSchema,
    renderedManifestSha256: Sha256DigestSchema,
    authorityHead: WorkspaceAuthorityHeadSchema,
  })
  .strict();

export type MindsTaskConfirmRequest = z.infer<
  typeof MindsTaskConfirmRequestSchema
>;

export interface MindsTaskSummary {
  readonly actionId: string;
  readonly taskId: string;
  readonly state: 'authorized';
  readonly disposition: 'committed' | 'already_committed';
}

export const MindsTaskRecoveryControlRequestSchema = z
  .object({ requestId: RequestIdSchema })
  .strict();

export interface MindsTaskRouteStore {
  listMindsTaskProjections(
    workspaceId: string,
    options: {
      readonly view: 'open_or_unread' | 'all';
      readonly limit: number;
      readonly before: { readonly createdAt: string; readonly actionId: string } | null;
    },
  ): {
    readonly revisionVector: readonly number[];
    readonly tasks: readonly unknown[];
    readonly nextBefore: { readonly createdAt: string; readonly actionId: string } | null;
  };
  getMindsTaskProjection(workspaceId: string, actionId: string): unknown | null;
  getMindsOperationalResultByActionId(
    workspaceId: string,
    actionId: string,
  ): { readonly resultSequence: number; readonly record: unknown } | null;
  /**
   * The read-back for `conversation.grounded_recall`, which settles into
   * `grounded_receipts` instead of `minds_operational_results`. Both are the
   * same promise to the owner — hand over the reply that was paid for — so
   * they answer on one route rather than two.
   */
  getMindsTaskGroundedResultByActionId(
    workspaceId: string,
    actionId: string,
  ): { readonly resultSequence: number; readonly record: unknown } | null;
  /**
   * The read-back for `creation.continue_work`, which settles into
   * `simulation_records` — the W3 read-only actionId resolver. Same promise,
   * same route.
   */
  getMindsTaskSimulationResultByActionId(
    workspaceId: string,
    actionId: string,
  ): { readonly resultSequence: number; readonly record: unknown } | null;
  commitMindsTaskPause(input: {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
    readonly requestId: string;
  }): { readonly disposition: 'committed' | 'already_committed' };
  commitMindsTaskResume(input: {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
    readonly requestId: string;
  }): { readonly disposition: 'committed' | 'already_committed' };
  commitMindsTaskCheckOnce(input: {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
    readonly requestId: string;
  }): { readonly disposition: 'committed' | 'already_committed' };
  listOpenMindsTaskNotificationEnqueues(
    workspaceId: string,
    actionId: string,
  ): readonly {
    readonly notificationEventId: string;
    readonly kind: 'attention_enqueued' | 'terminal_enqueued';
    readonly occurredAt: string;
  }[];
  commitMindsTaskNotificationRead(input: {
    readonly workspaceId: string;
    readonly actionId: string;
    readonly actorId: string;
    readonly occurredAt: string;
    readonly enqueuedNotificationEventIds: readonly string[];
  }): { readonly disposition: 'committed' | 'already_committed' };
  listLegacyMindsInteractions(
    workspaceId: string,
    options?: { readonly limit?: number },
  ): readonly unknown[];
}

export interface MindsTaskRouteResult {
  readonly status: number;
  readonly payload: unknown;
  /** True only after a new durable authorization/control commit. */
  readonly wakeRunnerAfterResponse: boolean;
  /**
   * Set only by a committed pause. "Stop checking on this machine" has to
   * mean the check in flight right now, not merely the next one. The Runner
   * refuses the abort while that action is inside its one paid POST, so what
   * this can cut is a GET-only recovery cycle; the durable pause is already
   * written either way and the next cycle honours it.
   */
  readonly abortRecoveryForActionId?: string | null;
}

export interface MindsTaskRouteHandlerOptions {
  readonly service: MindsTaskApiService;
  readonly store: MindsTaskRouteStore;
  readonly operatorUserId: string;
  /**
   * Read-only listing of the memories eligible for paid egress at a scope,
   * as full SelectedMemoryBinding objects plus display fields. This is what
   * lets a web picker offer an explicit personal-memory selection whose
   * bindings the server later revalidates byte-for-byte at prepare time.
   */
  readonly listEgressCandidates: (
    workspaceId: string,
    scopePath: string,
  ) => unknown;
  readonly nowIso?: () => string;
}

/**
 * Fixed loopback route contract. Server-level Host/Origin/media checks stay in
 * server.ts; this handler owns only strict Minds task semantics.
 */
export class MindsTaskRouteHandler {
  readonly #service: MindsTaskApiService;
  readonly #store: MindsTaskRouteStore;
  readonly #operatorUserId: string;
  readonly #listEgressCandidates: (
    workspaceId: string,
    scopePath: string,
  ) => unknown;
  readonly #nowIso: () => string;

  constructor(options: MindsTaskRouteHandlerOptions) {
    this.#service = options.service;
    this.#store = options.store;
    this.#operatorUserId = options.operatorUserId;
    this.#listEgressCandidates = options.listEgressCandidates;
    this.#nowIso = options.nowIso ?? (() => new Date().toISOString());
  }

  async handle(
    method: string,
    workspaceId: string,
    rest: string,
    searchParams: URLSearchParams,
    readBody: () => Promise<unknown>,
  ): Promise<MindsTaskRouteResult | null> {
    try {
      return await this.#handle(method, workspaceId, rest, searchParams, readBody);
    } catch (error) {
      // Store-side refusals must reach clients as stable codes, never as an
      // internal_error 500. Only the schema-availability refusal carries its
      // own SCREAMING_SNAKE prefix; every other store rejection of a task
      // read/control collapses to one sanitized 409 code (its prose can
      // reference authority internals and stays out of HTTP).
      if (error instanceof MindsTaskApiError || error instanceof z.ZodError) {
        throw error;
      }
      if (
        error instanceof Error &&
        error.message.startsWith('MINDS_TASK_MIGRATION_REQUIRED')
      ) {
        throw new MindsTaskApiError(503, 'MINDS_TASK_MIGRATION_REQUIRED');
      }
      if (
        error instanceof Error &&
        /^\/minds-tasks\//u.test(rest) &&
        method === 'POST'
      ) {
        // A stable refusal code (e.g. PREPARATION_PUBLIC_EVIDENCE_MISSING) is
        // an identifier, not prose — it must survive to the client instead of
        // collapsing into the generic control-rejection code. But a public
        // error code is an API contract, so only codes admitted to the
        // allowlist below may cross the boundary. Detecting them by naming
        // convention leaked driver internals: node:sqlite throws with
        // `code: 'ERR_SQLITE_ERROR'`, which matched the old SCREAMING_SNAKE
        // regex and reached clients as if it were a product refusal.
        const candidates = [
          (error as { code?: unknown }).code,
          error.message,
        ];
        const stableCode = candidates.find(
          (value): value is string =>
            typeof value === 'string' &&
            PUBLIC_MINDS_TASK_REFUSAL_CODES.has(value),
        );
        throw new MindsTaskApiError(
          409,
          stableCode ?? 'MINDS_TASK_CONTROL_REJECTED',
        );
      }
      throw error;
    }
  }

  async #handle(
    method: string,
    workspaceId: string,
    rest: string,
    searchParams: URLSearchParams,
    readBody: () => Promise<unknown>,
  ): Promise<MindsTaskRouteResult | null> {
    if (method === 'POST' && rest === '/minds-tasks/prepare') {
      return {
        status: 200,
        payload: await this.#service.prepare(workspaceId, await readBody()),
        wakeRunnerAfterResponse: false,
      };
    }
    if (method === 'POST' && rest === '/minds-tasks/confirm') {
      const summary = await this.#service.confirm(
        workspaceId,
        await readBody(),
      );
      return {
        status: 202,
        payload: summary,
        wakeRunnerAfterResponse: summary.disposition === 'committed',
      };
    }
    if (method === 'POST' && rest === '/minds-tasks/discard') {
      // Phase E (2026-08-27): a cancelled airlock releases its live challenge
      // instead of holding a capacity slot until the TTL. Zero authority
      // writes; a challenge that was already confirmed, expired or unknown
      // reports `not_live` and nothing else happens. Never a re-prepare.
      const body = z
        .object({ requestId: RequestIdSchema })
        .strict()
        .parse(await readBody());
      const live = this.#service.findLive(workspaceId, body.requestId);
      if (live !== null) this.#service.discard(workspaceId, body.requestId);
      return {
        status: 200,
        payload: {
          requestId: body.requestId,
          disposition: live === null ? 'not_live' : 'discarded',
          storageWrites: 0,
        },
        wakeRunnerAfterResponse: false,
      };
    }
    if (method === 'GET' && rest === '/minds-tasks/prepared') {
      // The confirm beat of an autonomous prepare: the same-origin UI fetches
      // the challenge the follow-up preparer created and confirms it through
      // the ordinary human path. Absent or expired → 404, never a re-prepare.
      const requestId = RequestIdSchema.parse(searchParams.get('requestId'));
      const live = this.#service.findLive(workspaceId, requestId);
      if (live === null) return apiFail(404, 'PREPARATION_NOT_LIVE');
      return { status: 200, payload: live, wakeRunnerAfterResponse: false };
    }
    if (method === 'GET' && rest === '/minds-tasks/egress-candidates') {
      const scopePath = MemoryScopePathSchema.parse(
        searchParams.get('scopePath') ?? '/',
      );
      return {
        status: 200,
        payload: this.#listEgressCandidates(workspaceId, scopePath),
        wakeRunnerAfterResponse: false,
      };
    }
    if (method === 'GET' && rest === '/minds-tasks') {
      const view = searchParams.get('view') ?? 'open_or_unread';
      if (view !== 'open_or_unread' && view !== 'all') {
        return apiFail(400, 'MINDS_TASK_VIEW_INVALID');
      }
      const rawLimit = searchParams.get('limit');
      const limit = rawLimit === null ? 50 : Number(rawLimit);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return apiFail(400, 'MINDS_TASK_LIMIT_INVALID');
      }
      // The cursor is an explicit (createdAt, actionId) pair, exactly the
      // shape the listing returns as `nextBefore`. Opaque encodings stay
      // rejected: an owner should be able to read their own paging cursor.
      if (searchParams.has('before')) {
        return apiFail(400, 'MINDS_TASK_CURSOR_INVALID');
      }
      const beforeCreatedAt = searchParams.get('beforeCreatedAt');
      const beforeActionId = searchParams.get('beforeActionId');
      if ((beforeCreatedAt === null) !== (beforeActionId === null)) {
        return apiFail(400, 'MINDS_TASK_CURSOR_INVALID');
      }
      const before =
        beforeCreatedAt === null || beforeActionId === null
          ? null
          : (() => {
              const parsed = z
                .object({
                  createdAt: CanonicalTimestampSchema,
                  actionId: z.string().regex(/^acn_[0-9a-f-]{36}$/u),
                })
                .strict()
                .safeParse({
                  createdAt: beforeCreatedAt,
                  actionId: beforeActionId,
                });
              return parsed.success
                ? {
                    createdAt: parsed.data.createdAt,
                    actionId: parsed.data.actionId,
                  }
                : null;
            })();
      if (beforeCreatedAt !== null && before === null) {
        return apiFail(400, 'MINDS_TASK_CURSOR_INVALID');
      }
      const listing = this.#store.listMindsTaskProjections(workspaceId, {
        view,
        limit,
        before,
      });
      return {
        status: 200,
        payload: {
          ...listing,
          // Pre-task-protocol interactions surface read-only; their only
          // recovery path stays the operator CLI (settle-unknown).
          legacy: this.#store.listLegacyMindsInteractions(workspaceId, {
            limit,
          }),
        },
        wakeRunnerAfterResponse: false,
      };
    }
    const match =
      /^\/minds-tasks\/([^/]+)(?:\/(pause|resume|check-once|read-notifications|result))?$/u.exec(
        rest,
      );
    if (match === null) return null;
    const actionId = z.string().regex(/^acn_[0-9a-f-]{36}$/u).parse(
      decodeURIComponent(match[1] ?? ''),
    );
    const projection = this.#store.getMindsTaskProjection(
      workspaceId,
      actionId,
    );
    if (projection === null) return apiFail(404, 'MINDS_TASK_NOT_FOUND');
    const operation = match[2];
    if (method === 'GET' && operation === undefined) {
      return {
        status: 200,
        payload: {
          task: projection,
          openNotifications: this.#store.listOpenMindsTaskNotificationEnqueues(
            workspaceId,
            actionId,
          ),
        },
        wakeRunnerAfterResponse: false,
      };
    }
    if (method === 'GET' && operation === 'result') {
      // The owner paid for this reply. The projection only proves a result
      // exists; this is the route that actually hands it over. It stays a
      // read: `authorityEffect` is 'none' on every record here, so nothing
      // read through this route has approved a memory.
      const stored =
        this.#store.getMindsOperationalResultByActionId(
          workspaceId,
          actionId,
        ) ??
        this.#store.getMindsTaskGroundedResultByActionId(
          workspaceId,
          actionId,
        ) ??
        this.#store.getMindsTaskSimulationResultByActionId(
          workspaceId,
          actionId,
        );
      if (stored === null) return apiFail(404, 'MINDS_TASK_RESULT_NOT_FOUND');
      return {
        status: 200,
        payload: {
          result: stored.record,
          resultSequence: stored.resultSequence,
        },
        wakeRunnerAfterResponse: false,
      };
    }
    // Exhaustive, never defaulting: the control ternary below ends in
    // check-once, so any operation that reaches it without its own branch
    // would silently commit a durable control event, wake the Runner and
    // cause provider traffic. `result` is a read and has no POST at all.
    if (
      method !== 'POST' ||
      operation === undefined ||
      operation === 'result'
    ) {
      return null;
    }
    if (operation === 'read-notifications') {
      const readRequest = z
        .object({
          notificationEventIds: z
            .array(z.string().regex(/^mtn_[0-9a-f-]{36}$/u))
            .min(1)
            .max(100),
        })
        .strict()
        .parse(await readBody());
      const readResult = this.#store.commitMindsTaskNotificationRead({
        workspaceId,
        actionId,
        actorId: this.#operatorUserId,
        occurredAt: this.#nowIso(),
        enqueuedNotificationEventIds: readRequest.notificationEventIds,
      });
      return {
        status: 200,
        payload: {
          disposition: readResult.disposition,
          task: this.#store.getMindsTaskProjection(workspaceId, actionId),
        },
        wakeRunnerAfterResponse: false,
      };
    }
    const parsed = MindsTaskRecoveryControlRequestSchema.parse(
      await readBody(),
    );
    const input = {
      workspaceId,
      actionId,
      actorId: this.#operatorUserId,
      occurredAt: this.#nowIso(),
      requestId: parsed.requestId,
    };
    const result =
      operation === 'pause'
        ? this.#store.commitMindsTaskPause(input)
        : operation === 'resume'
          ? this.#store.commitMindsTaskResume(input)
          : this.#store.commitMindsTaskCheckOnce(input);
    return {
      status: 200,
      payload: {
        disposition: result.disposition,
        task: this.#store.getMindsTaskProjection(workspaceId, actionId),
      },
      wakeRunnerAfterResponse:
        operation !== 'pause' && result.disposition === 'committed',
      abortRecoveryForActionId:
        operation === 'pause' && result.disposition === 'committed'
          ? actionId
          : null,
    };
  }
}

export interface MindsTaskPreparationHttpPreview {
  readonly protocol: 'continuum.minds-task-api-preview.v1';
  readonly requestId: string;
  readonly workspaceId: string;
  readonly mindId: string;
  readonly alias: string;
  readonly transportTask: string;
  readonly taskVariant: string;
  readonly prepareRequestSha256: string;
  readonly requestSha256: string;
  readonly payloadSha256: string;
  readonly responseNonceSha256: string;
  /** Hash of the inner deterministic preparation manifest. */
  readonly previewManifestSha256: string;
  /** Hash echoed at Confirm: the complete authorization presentation below. */
  readonly renderedManifestSha256: string;
  readonly authorityHead: { readonly sequence: number; readonly digest: string };
  readonly presentation: MindsTaskConfirmationPresentation;
  readonly externalReads: MindsTaskPreparationPreview['externalReads'];
  readonly externalWritesPerformed: 0;
  readonly providerMessagePostsPerformed: 0;
  readonly authorityWritesPerformed: 0;
  readonly confirmationToken: string;
  readonly confirmationExpiresAt: string;
}

export class MindsTaskApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.name = 'MindsTaskApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * The complete set of thrown refusal codes allowed to cross the HTTP boundary
 * from the prepare/control catch-all. Every entry is a deliberate product
 * refusal emitted by the controller (preparation and egress selection).
 * Anything not listed — however code-shaped it looks — collapses to
 * MINDS_TASK_CONTROL_REJECTED, because unknown codes are driver or runtime
 * internals (ERR_SQLITE_ERROR, ENOENT, …), not API contract.
 */
export const PUBLIC_MINDS_TASK_REFUSAL_CODES: ReadonlySet<string> =
  Object.freeze(
    new Set([
      'PREPARATION_AUTHORITY_HEAD_DRIFT',
      'PREPARATION_COMMITMENT_SELECTION_INVALID',
      'PREPARATION_COMMITMENT_TYPE_INVALID',
      'PREPARATION_CONFLICT_BINDING_INVALID',
      'PREPARATION_GROUNDED_EVIDENCE_INVALID',
      'PREPARATION_PRESENTATION_TOO_LARGE',
      'PREPARATION_PUBLIC_EVIDENCE_MISSING',
      'PREPARATION_SELECTED_MEMORY_MISSING',
      'PREPARATION_VARIANT_CANNOT_SETTLE',
      'PROVIDER_REQUEST_TOO_LARGE',
      'EGRESS_BINDING_DUPLICATE',
    ]),
  );

const apiFail = (status: number, code: string): never => {
  throw new MindsTaskApiError(status, code);
};

interface ConfirmationChallenge {
  readonly confirmationToken: string;
  readonly workspaceId: string;
  readonly request: ReturnType<typeof MindsTaskPrepareRequestSchema.parse>;
  readonly strictRequestSha256: string;
  readonly responseNonce: string;
  readonly preview: MindsTaskPreparationPreview;
  readonly presentation: MindsTaskConfirmationPresentation;
  readonly renderedManifestSha256: string;
  readonly response: MindsTaskPreparationHttpPreview;
  readonly expiresAtMs: number;
  readonly byteWeight: number;
}

export interface MindsTaskApiServiceOptions {
  readonly safetyPolicy: MindsTaskSafetyPolicy;
  /** Must check trusted rollout/schema/Runner readiness before randomness. */
  readonly assertAvailable: () => void;
  readonly getAuthorityHead: (workspaceId: string) => {
    readonly sequence: number;
    readonly digest: string;
  };
  readonly prepare: (input: {
    readonly workspaceId: string;
    readonly request: unknown;
    readonly responseNonce: string;
    readonly evaluatedAt: string;
  }) => Promise<MindsTaskPreparationPreview>;
  readonly confirm: (input: {
    readonly current: MindsTaskPreparationPreview;
    readonly confirmationToken: string;
    readonly renderedContextSha256: string;
    readonly overrideForActionId: null;
  }) => MindsTaskSummary;
  readonly findCommitted: (
    workspaceId: string,
    requestId: string,
  ) => {
    readonly preparation: ConfirmedMindsTaskPreparation;
    readonly summary: MindsTaskSummary;
  } | null;
  readonly nowMs?: () => number;
  readonly randomConfirmationToken?: () => string;
  readonly randomResponseNonce?: () => string;
  readonly challengeTtlMs?: number;
  readonly maxChallenges?: number;
  readonly maxChallengesPerWorkspace?: number;
  readonly maxChallengeBytes?: number;
  /** E2.3: durable, append-only journal; null keeps challenges in-process only. */
  readonly challengeJournal?: ConfirmationChallengeJournal | null;
}

const sameHead = (
  left: { readonly sequence: number; readonly digest: string },
  right: { readonly sequence: number; readonly digest: string },
): boolean => left.sequence === right.sequence && left.digest === right.digest;

const defaultNonce = (): string => randomBytes(32).toString('base64url');

const utf8Bytes = (value: JsonValue): number =>
  new TextEncoder().encode(canonicalJson(value)).byteLength;

const responseFor = (
  challenge: Omit<ConfirmationChallenge, 'response' | 'byteWeight'>,
): MindsTaskPreparationHttpPreview => {
  const { preview } = challenge;
  return cloneAndFreezeJson({
    protocol: 'continuum.minds-task-api-preview.v1',
    requestId: preview.requestId,
    workspaceId: preview.workspaceId,
    mindId: preview.mindId,
    alias: preview.alias,
    transportTask: preview.transportTask,
    taskVariant: preview.taskVariant,
    prepareRequestSha256: preview.prepareRequestSha256,
    requestSha256: preview.requestSha256,
    payloadSha256: preview.payloadSha256,
    responseNonceSha256: preview.responseNonceSha256,
    previewManifestSha256: preview.renderedManifestSha256,
    renderedManifestSha256: challenge.renderedManifestSha256,
    authorityHead: preview.authorityHead,
    presentation: challenge.presentation,
    externalReads: preview.externalReads,
    externalWritesPerformed: 0,
    providerMessagePostsPerformed: 0,
    authorityWritesPerformed: 0,
    confirmationToken: challenge.confirmationToken,
    confirmationExpiresAt: new Date(challenge.expiresAtMs).toISOString(),
  } as unknown as JsonValue) as unknown as MindsTaskPreparationHttpPreview;
};

/**
 * Process-local bearer challenges. They deliberately are not task authority:
 * restart discards them and Confirm must rebuild all server-owned evidence.
 */
export class MindsTaskApiService {
  readonly #options: MindsTaskApiServiceOptions;
  readonly #policy: MindsTaskSafetyPolicy;
  readonly #nowMs: () => number;
  readonly #randomConfirmationToken: () => string;
  readonly #randomResponseNonce: () => string;
  readonly #challengeTtlMs: number;
  readonly #maxChallenges: number;
  readonly #maxChallengesPerWorkspace: number;
  readonly #maxChallengeBytes: number;
  readonly #byToken = new Map<string, ConfirmationChallenge>();
  readonly #byRequest = new Map<string, ConfirmationChallenge>();
  readonly #journal: ConfirmationChallengeJournal | null;
  #restored = false;

  constructor(options: MindsTaskApiServiceOptions) {
    this.#options = options;
    this.#journal = options.challengeJournal ?? null;
    this.#policy = MindsTaskSafetyPolicySchema.parse(options.safetyPolicy);
    this.#nowMs = options.nowMs ?? Date.now;
    this.#randomConfirmationToken =
      options.randomConfirmationToken ?? randomUUID;
    this.#randomResponseNonce = options.randomResponseNonce ?? defaultNonce;
    this.#challengeTtlMs =
      options.challengeTtlMs ?? DEFAULT_CHALLENGE_TTL_MS;
    this.#maxChallenges = options.maxChallenges ?? DEFAULT_MAX_CHALLENGES;
    this.#maxChallengesPerWorkspace =
      options.maxChallengesPerWorkspace ??
      DEFAULT_MAX_CHALLENGES_PER_WORKSPACE;
    this.#maxChallengeBytes =
      options.maxChallengeBytes ?? DEFAULT_MAX_CHALLENGE_BYTES;
    for (const [name, value] of [
      ['challengeTtlMs', this.#challengeTtlMs],
      ['maxChallenges', this.#maxChallenges],
      ['maxChallengesPerWorkspace', this.#maxChallengesPerWorkspace],
      ['maxChallengeBytes', this.#maxChallengeBytes],
    ] as const) {
      if (!Number.isSafeInteger(value) || value < 1) {
        throw new Error(`${name} must be a positive safe integer`);
      }
    }
  }

  activeChallengeCount(): number {
    this.#pruneExpired(this.#nowMs());
    return this.#byToken.size;
  }

  clear(): void {
    this.#byToken.clear();
    this.#byRequest.clear();
  }

  /**
   * The live challenge for a request, if any. This is the INDEPENDENT
   * read-back path the follow-up adapter verifies against: it consults the
   * service's own table, never a value `prepare` returned.
   */
  findLive(
    rawWorkspaceId: string,
    rawRequestId: string,
  ): MindsTaskPreparationHttpPreview | null {
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const requestId = RequestIdSchema.parse(rawRequestId);
    this.#pruneExpired(this.#nowMs());
    const existing = this.#byRequest.get(this.#requestKey(workspaceId, requestId));
    return existing === undefined ? null : existing.response;
  }

  /** Drop a live challenge (compensation of an autonomous prepare). */
  discard(rawWorkspaceId: string, rawRequestId: string): void {
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const requestId = RequestIdSchema.parse(rawRequestId);
    this.#ensureRestored();
    const existing = this.#byRequest.get(this.#requestKey(workspaceId, requestId));
    if (existing !== undefined) this.#retire(existing, 'discarded');
  }

  async prepare(
    rawWorkspaceId: string,
    rawRequest: unknown,
  ): Promise<MindsTaskPreparationHttpPreview> {
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const request = MindsTaskPrepareRequestSchema.parse(rawRequest);
    this.#options.assertAvailable();
    const nowMs = this.#nowMs();
    this.#pruneExpired(nowMs);
    const requestKey = this.#requestKey(workspaceId, request.requestId);
    const strictRequestSha256 = sha256CanonicalJson({
      workspaceId,
      request,
    } as unknown as JsonValue);
    const authorityHead = WorkspaceAuthorityHeadSchema.parse(
      this.#options.getAuthorityHead(workspaceId),
    );
    const existing = this.#byRequest.get(requestKey);
    if (existing !== undefined) {
      if (
        existing.strictRequestSha256 !== strictRequestSha256 ||
        !sameHead(existing.preview.authorityHead, authorityHead)
      ) {
        return apiFail(409, 'PREPARE_REQUEST_CONFLICT');
      }
      return existing.response;
    }
    if (
      this.#options.findCommitted(workspaceId, request.requestId) !== null
    ) {
      return apiFail(409, 'MINDS_TASK_ALREADY_CONFIRMED');
    }
    this.#assertCountCapacity(workspaceId);
    const confirmationToken = this.#uniqueToken();
    const responseNonce = this.#uniqueNonce();
    const evaluatedAt = new Date(nowMs).toISOString();
    const preview = await this.#options.prepare({
      workspaceId,
      request,
      responseNonce,
      evaluatedAt,
    });
    if (
      preview.workspaceId !== workspaceId ||
      preview.requestId !== request.requestId ||
      preview.prepareRequestSha256 !== strictRequestSha256 ||
      !sameHead(preview.authorityHead, authorityHead)
    ) {
      return apiFail(409, 'PREPARATION_BINDING_INVALID');
    }
    const presentation = buildMindsTaskConfirmationPresentation({
      current: preview,
      safetyPolicy: this.#policy,
    });
    const renderedManifestSha256 = sha256CanonicalJson(
      presentation as unknown as JsonValue,
    );
    const expiresAtMs = nowMs + this.#challengeTtlMs;
    const partial = {
      confirmationToken,
      workspaceId,
      request,
      strictRequestSha256,
      responseNonce,
      preview,
      presentation,
      renderedManifestSha256,
      expiresAtMs,
    } as const;
    const response = responseFor(partial);
    const byteWeight = utf8Bytes({
      request,
      canonicalProviderRequest: preview.canonicalProviderRequest,
      presentation,
      metadata: {
        confirmationToken,
        workspaceId,
        requestId: request.requestId,
        strictRequestSha256,
        responseNonce,
        responseNonceSha256: preview.responseNonceSha256,
        renderedManifestSha256,
        expiresAtMs,
      },
    } as unknown as JsonValue);
    const currentBytes = [...this.#byToken.values()].reduce(
      (total, challenge) => total + challenge.byteWeight,
      0,
    );
    if (
      byteWeight > this.#maxChallengeBytes ||
      currentBytes > this.#maxChallengeBytes - byteWeight
    ) {
      return apiFail(503, 'CONFIRMATION_CAPACITY_REACHED');
    }
    const challenge: ConfirmationChallenge = {
      ...partial,
      response,
      byteWeight,
    };
    this.#byToken.set(confirmationToken, challenge);
    this.#byRequest.set(requestKey, challenge);
    this.#journal?.appendIssued(this.#journaled(challenge));
    return response;
  }

  async confirm(
    rawWorkspaceId: string,
    rawRequest: unknown,
  ): Promise<MindsTaskSummary> {
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const request = MindsTaskConfirmRequestSchema.parse(rawRequest);
    const committed = this.#options.findCommitted(
      workspaceId,
      request.requestId,
    );
    if (committed !== null) {
      const preparation = ConfirmedMindsTaskPreparationSchema.parse(
        committed.preparation,
      );
      if (
        preparation.confirmationTokenSha256 !==
        `sha256:${sha256Utf8(request.confirmationToken)}`
      ) {
        return apiFail(410, 'CONFIRMATION_CHALLENGE_GONE');
      }
      this.#assertCommittedReplay(preparation, request);
      return cloneAndFreezeJson({
        ...committed.summary,
        disposition: 'already_committed',
      } as unknown as JsonValue) as unknown as MindsTaskSummary;
    }

    this.#ensureRestored();
    const challenge = this.#byToken.get(request.confirmationToken);
    if (challenge === undefined || challenge.workspaceId !== workspaceId) {
      return apiFail(410, 'CONFIRMATION_CHALLENGE_GONE');
    }
    const nowMs = this.#nowMs();
    if (challenge.expiresAtMs < nowMs) {
      this.#delete(challenge);
      return apiFail(410, 'CONFIRMATION_CHALLENGE_EXPIRED');
    }
    // A bearer is single-use even if later hash/head revalidation fails.
    this.#retire(challenge, 'consumed');
    this.#assertChallengeEcho(challenge, request);
    const currentHead = WorkspaceAuthorityHeadSchema.parse(
      this.#options.getAuthorityHead(workspaceId),
    );
    if (!sameHead(currentHead, challenge.preview.authorityHead)) {
      return apiFail(409, 'AUTHORITY_HEAD_CHANGED');
    }
    const current = await this.#options.prepare({
      workspaceId,
      request: challenge.request,
      responseNonce: challenge.responseNonce,
      evaluatedAt: new Date(nowMs).toISOString(),
    });
    this.#assertReprepared(challenge, current);
    const presentation = buildMindsTaskConfirmationPresentation({
      current,
      safetyPolicy: this.#policy,
    });
    if (
      sha256CanonicalJson(presentation as unknown as JsonValue) !==
      challenge.renderedManifestSha256
    ) {
      return apiFail(409, 'CONFIRMATION_PRESENTATION_CHANGED');
    }
    return this.#options.confirm({
      current,
      confirmationToken: request.confirmationToken,
      renderedContextSha256: challenge.renderedManifestSha256,
      overrideForActionId: null,
    });
  }

  #requestKey(workspaceId: string, requestId: string): string {
    return `${workspaceId}\u0000${requestId}`;
  }

  #delete(challenge: ConfirmationChallenge): void {
    this.#byToken.delete(challenge.confirmationToken);
    this.#byRequest.delete(
      this.#requestKey(challenge.workspaceId, challenge.request.requestId),
    );
  }

  #pruneExpired(nowMs: number): void {
    this.#ensureRestored();
    for (const challenge of this.#byToken.values()) {
      if (challenge.expiresAtMs < nowMs) this.#retire(challenge, 'expired');
    }
  }

  /** Drop from the live maps and record why (E2.3: every outcome is a row). */
  #retire(
    challenge: ConfirmationChallenge,
    kind: 'consumed' | 'discarded' | 'expired',
  ): void {
    this.#delete(challenge);
    this.#journal?.appendTerminal(this.#journaled(challenge), kind);
  }

  #journaled(challenge: ConfirmationChallenge): {
    readonly workspaceId: string;
    readonly requestId: string;
    readonly confirmationToken: string;
    readonly expiresAtMs: number;
    readonly record: Record<string, unknown>;
  } {
    // `response` and `byteWeight` are derived on restore; everything the
    // confirm path re-validates against is kept verbatim.
    const { response: _response, byteWeight: _weight, ...record } = challenge;
    return {
      workspaceId: challenge.workspaceId,
      requestId: challenge.request.requestId,
      confirmationToken: challenge.confirmationToken,
      expiresAtMs: challenge.expiresAtMs,
      record: record as unknown as Record<string, unknown>,
    };
  }

  /**
   * Rebuild the live maps from the journal once per process life. Runs
   * lazily on the first challenge operation so construction stays pure;
   * a challenge issued before a restart is confirmable after it exactly
   * like one issued in this process (same echo, head and re-prepare checks).
   */
  #ensureRestored(): void {
    if (this.#restored) return;
    this.#restored = true;
    if (this.#journal === null) return;
    for (const entry of this.#journal.loadLive(this.#nowMs())) {
      const stored = entry.record as unknown as Omit<ConfirmationChallenge, 'response' | 'byteWeight'>;
      if (
        this.#byToken.has(stored.confirmationToken) ||
        this.#byRequest.has(this.#requestKey(stored.workspaceId, stored.request.requestId))
      ) {
        continue;
      }
      const response = responseFor(stored);
      const challenge: ConfirmationChallenge = {
        ...stored,
        response,
        byteWeight: utf8Bytes(response as unknown as JsonValue),
      };
      this.#byToken.set(challenge.confirmationToken, challenge);
      this.#byRequest.set(
        this.#requestKey(challenge.workspaceId, challenge.request.requestId),
        challenge,
      );
    }
  }

  #assertCountCapacity(workspaceId: string): void {
    const workspaceCount = [...this.#byToken.values()].filter(
      (challenge) => challenge.workspaceId === workspaceId,
    ).length;
    if (
      this.#byToken.size >= this.#maxChallenges ||
      workspaceCount >= this.#maxChallengesPerWorkspace
    ) {
      return apiFail(503, 'CONFIRMATION_CAPACITY_REACHED');
    }
  }

  #uniqueToken(): string {
    for (let attempt = 0; attempt < IDENTITY_ATTEMPTS; attempt += 1) {
      const candidate = z.string().uuid().parse(
        this.#randomConfirmationToken(),
      );
      if (!this.#byToken.has(candidate)) return candidate;
    }
    return apiFail(503, 'CONFIRMATION_IDENTITY_UNAVAILABLE');
  }

  #uniqueNonce(): string {
    const used = new Set(
      [...this.#byToken.values()].map(({ responseNonce }) => responseNonce),
    );
    for (let attempt = 0; attempt < IDENTITY_ATTEMPTS; attempt += 1) {
      const candidate = ResponseNonceSchema.parse(this.#randomResponseNonce());
      if (!used.has(candidate)) return candidate;
    }
    return apiFail(503, 'CONFIRMATION_IDENTITY_UNAVAILABLE');
  }

  #assertChallengeEcho(
    challenge: ConfirmationChallenge,
    request: MindsTaskConfirmRequest,
  ): void {
    if (challenge.request.requestId !== request.requestId) {
      return apiFail(409, 'CONFIRMATION_REQUEST_CHANGED');
    }
    if (
      challenge.preview.prepareRequestSha256 !== request.prepareRequestSha256 ||
      challenge.preview.requestSha256 !== request.requestSha256 ||
      challenge.preview.payloadSha256 !== request.payloadSha256 ||
      challenge.renderedManifestSha256 !== request.renderedManifestSha256 ||
      !sameHead(challenge.preview.authorityHead, request.authorityHead)
    ) {
      return apiFail(409, 'CONFIRMATION_EVIDENCE_CHANGED');
    }
  }

  #assertReprepared(
    challenge: ConfirmationChallenge,
    current: MindsTaskPreparationPreview,
  ): void {
    const before = challenge.preview;
    if (
      current.workspaceId !== before.workspaceId ||
      current.requestId !== before.requestId ||
      current.prepareRequestSha256 !== before.prepareRequestSha256 ||
      current.requestSha256 !== before.requestSha256 ||
      current.payloadSha256 !== before.payloadSha256 ||
      current.responseNonceSha256 !== before.responseNonceSha256 ||
      current.renderedManifestSha256 !== before.renderedManifestSha256 ||
      !sameHead(current.authorityHead, before.authorityHead)
    ) {
      return apiFail(409, 'PREPARATION_CHANGED');
    }
  }

  #assertCommittedReplay(
    preparation: ConfirmedMindsTaskPreparation,
    request: MindsTaskConfirmRequest,
  ): void {
    if (
      preparation.prepareRequestSha256 !== request.prepareRequestSha256 ||
      preparation.requestSha256 !== request.requestSha256 ||
      preparation.payloadSha256 !== request.payloadSha256 ||
      preparation.renderedManifestSha256 !== request.renderedManifestSha256 ||
      !sameHead(preparation.authorityHead, request.authorityHead)
    ) {
      return apiFail(409, 'CONFIRMATION_REPLAY_CONFLICT');
    }
  }
}
