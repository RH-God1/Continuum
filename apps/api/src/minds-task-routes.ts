import { randomBytes, randomUUID } from 'node:crypto';

import {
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
        // A stable SCREAMING_SNAKE code (e.g. a preparation refusal such as
        // PREPARATION_PUBLIC_EVIDENCE_MISSING) is an identifier, not prose —
        // it carries no authority content and must survive to the client
        // instead of collapsing into the generic control-rejection code,
        // which hid every prepare/confirm diagnosis behind one message.
        const candidates = [
          (error as { code?: unknown }).code,
          error.message,
        ];
        const stableCode = candidates.find(
          (value): value is string =>
            typeof value === 'string' &&
            /^[A-Z][A-Z0-9_]{2,63}$/u.test(value),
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
      // Cursor support is deliberately strict and added with the Inbox UI;
      // unknown ad-hoc encodings are not accepted in the meantime.
      if (searchParams.has('before')) {
        return apiFail(400, 'MINDS_TASK_CURSOR_INVALID');
      }
      const listing = this.#store.listMindsTaskProjections(workspaceId, {
        view,
        limit,
        before: null,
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
      /^\/minds-tasks\/([^/]+)(?:\/(pause|resume|check-once|read-notifications))?$/u.exec(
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
    if (method !== 'POST' || operation === undefined) return null;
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

  constructor(options: MindsTaskApiServiceOptions) {
    this.#options = options;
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
    this.#delete(challenge);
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
    for (const challenge of this.#byToken.values()) {
      if (challenge.expiresAtMs < nowMs) this.#delete(challenge);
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
