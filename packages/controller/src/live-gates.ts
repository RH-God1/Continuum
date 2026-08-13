import {
  UserIdSchema,
  type GroundedMemoryContext,
} from '@continuum/contracts';
import {
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';
import {
  MindsAdapterError,
  conversationAlias,
  type MindsInvocationAdmission,
  type MindsInvocationAdmissionInput,
} from '@continuum/minds-adapter';
import type {
  ContinuumSQLiteStore,
  DanglingMindsInteraction,
} from '@continuum/storage-sqlite';
import { z } from 'zod';

import { DEFAULT_DECISION_TTL_MS } from './capabilities.js';

/**
 * All gating logic for the live Minds entry points lives here so it is
 * unit-tested inside `pnpm check` while the network-touching script stays
 * outside the offline gate. Credential presence is deliberately absent from
 * this configuration contract: only the installed native Broker may inspect
 * Keychain, and live transport availability is proven by an actual Broker
 * call rather than by inheriting a secret into this process.
 */

const MIND_ID_SCHEMA = z.string().uuid();

export interface LiveEnvironmentConfig {
  readonly mindId: string;
  readonly databasePath: string;
  readonly journalAnchorPath: string;
  readonly operatorUserId: string;
  readonly minimumCognitionBalance: number;
  readonly maxCompletedCallsPerDay: number;
}

export type LiveEnvironmentResolution =
  | { readonly ok: true; readonly config: LiveEnvironmentConfig }
  | { readonly ok: false; readonly problems: readonly string[] };

export const resolveLiveEnvironment = (
  environment: Readonly<Record<string, string | undefined>>,
): LiveEnvironmentResolution => {
  const problems: string[] = [];
  const mindId = environment['CONTINUUM_MIND_ID'];
  if (mindId === undefined || !MIND_ID_SCHEMA.safeParse(mindId).success) {
    problems.push(
      'CONTINUUM_MIND_ID must be the UUID of your Mind (find it with the official CLI: `minds list`)',
    );
  }
  const databasePath = environment['CONTINUUM_DB_PATH'];
  if (databasePath === undefined || !databasePath.startsWith('/')) {
    problems.push(
      'CONTINUUM_DB_PATH must be an absolute path to the Continuum SQLite database (it must not live in a temporary filesystem)',
    );
  }
  const journalAnchorPath = environment['CONTINUUM_JOURNAL_ANCHOR_PATH'];
  if (
    journalAnchorPath === undefined ||
    !journalAnchorPath.startsWith('/')
  ) {
    problems.push(
      'CONTINUUM_JOURNAL_ANCHOR_PATH must be an absolute path to the separately stored, already-bootstrapped journal anchor database',
    );
  }
  const operatorUserId = environment['CONTINUUM_OPERATOR_USER_ID'];
  if (
    operatorUserId === undefined ||
    !UserIdSchema.safeParse(operatorUserId).success
  ) {
    problems.push(
      'CONTINUUM_OPERATOR_USER_ID must be a usr_-prefixed UUID identifying the human operator who approves egress',
    );
  }
  const floorRaw = environment['CONTINUUM_MIN_COGNITION_FLOOR'] ?? '1';
  const floor = Number(floorRaw);
  if (!Number.isFinite(floor) || floor <= 0) {
    problems.push(
      'CONTINUUM_MIN_COGNITION_FLOOR must be a positive number: a zero floor cannot distinguish a spent balance from the SDK coercing a drifted /credits payload to 0',
    );
  }
  const capRaw = environment['CONTINUUM_MAX_LIVE_CALLS_PER_DAY'] ?? '8';
  const cap = Number(capRaw);
  if (!Number.isSafeInteger(cap) || cap < 1 || cap > 500) {
    problems.push(
      'CONTINUUM_MAX_LIVE_CALLS_PER_DAY must be an integer between 1 and 500',
    );
  }
  if (problems.length > 0) {
    return Object.freeze({ ok: false as const, problems });
  }
  return Object.freeze({
    ok: true as const,
    config: Object.freeze({
      mindId: mindId as string,
      databasePath: databasePath as string,
      journalAnchorPath: journalAnchorPath as string,
      operatorUserId: operatorUserId as string,
      minimumCognitionBalance: floor,
      maxCompletedCallsPerDay: cap,
    }),
  });
};

export interface LivePreflightReport {
  readonly blocked: boolean;
  readonly reasons: readonly string[];
  readonly danglingInteractions: readonly DanglingMindsInteraction[];
  readonly completedInWindow: number;
  readonly remainingInWindow: number;
}

/**
 * A spend command may only proceed when every dangling STARTED interaction is
 * explicitly acknowledged (each retry after a crash re-spends Cognition) and
 * the durable daily completion cap has headroom. The cap is read from the
 * audit table, not from in-memory state, so restarting the process does not
 * reset it.
 */
export const runLivePreflight = (
  store: ContinuumSQLiteStore,
  config: LiveEnvironmentConfig,
  windowStartIso: string,
  acknowledgedInteractionIds: readonly string[],
): LivePreflightReport => {
  const reasons: string[] = [];
  const dangling = store.listDanglingMindsInteractions();
  const acknowledged = new Set(acknowledgedInteractionIds);
  const unacknowledged = dangling.filter(
    (entry) => !acknowledged.has(entry.interactionId),
  );
  if (unacknowledged.length > 0) {
    reasons.push(
      `unresolved STARTED interactions exist (a retry re-spends Cognition): ${unacknowledged
        .map((entry) => entry.interactionId)
        .join(', ')}; re-run with --acknowledge-dangling ${unacknowledged
        .map((entry) => entry.interactionId)
        .join(',')} after reviewing them`,
    );
  }
  const completedInWindow = store.countCompletedAuditsSince(windowStartIso);
  const remainingInWindow = Math.max(
    0,
    config.maxCompletedCallsPerDay - completedInWindow,
  );
  if (remainingInWindow === 0) {
    reasons.push(
      `daily live-call cap reached (${String(completedInWindow)}/${String(
        config.maxCompletedCallsPerDay,
      )} completed since ${windowStartIso}); raise CONTINUUM_MAX_LIVE_CALLS_PER_DAY deliberately if this is intended`,
    );
  }
  return Object.freeze({
    blocked: reasons.length > 0,
    reasons,
    danglingInteractions: dangling,
    completedInWindow,
    remainingInWindow,
  });
};

export interface EgressManifest {
  readonly protocol: 'continuum.egress-manifest.v1';
  readonly task: string;
  readonly workspaceId: string;
  readonly topLevelFields: readonly string[];
  readonly memoryCount: number;
  readonly memoryIds: readonly string[];
  readonly conflictCount: number;
  readonly utf8Bytes: number;
  readonly payloadSha256: string;
  /** Exact bytes-as-data covered by the hash and presented for consent. */
  readonly payload: JsonValue;
}

export const buildExactEgressManifest = (
  task: string,
  workspaceId: string,
  rawPayload: unknown,
): EgressManifest => {
  const payload = cloneAndFreezeJson(rawPayload) as JsonValue;
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('egress payload must be a JSON object');
  }
  const record = payload as Record<string, JsonValue>;
  if (record['workspaceId'] !== workspaceId) {
    throw new Error('egress payload crosses the declared workspace boundary');
  }
  const activeMemories = Array.isArray(record['activeMemories'])
    ? record['activeMemories']
    : [];
  const unresolvedConflicts = Array.isArray(record['unresolvedConflicts'])
    ? record['unresolvedConflicts']
    : [];
  const memoryIds = activeMemories
    .map((entry) =>
      entry !== null && typeof entry === 'object' && !Array.isArray(entry)
        ? (entry as Record<string, JsonValue>)['memoryId']
        : null,
    )
    .filter((entry): entry is string => typeof entry === 'string');
  return Object.freeze({
    protocol: 'continuum.egress-manifest.v1' as const,
    task,
    workspaceId,
    topLevelFields: Object.freeze(Object.keys(record).sort()),
    memoryCount: activeMemories.length,
    memoryIds: Object.freeze(memoryIds),
    conflictCount: unresolvedConflicts.length,
    utf8Bytes: new TextEncoder().encode(canonicalJson(payload)).byteLength,
    payloadSha256: sha256CanonicalJson(payload),
    payload,
  });
};

/**
 * What `--consent-memory-egress` acknowledges: the exact payload hash the
 * egress approval will be bound to, plus a human-readable inventory of the
 * verified memory content that leaves the machine.
 */
export const buildEgressManifest = (
  context: GroundedMemoryContext,
): EgressManifest =>
  buildExactEgressManifest('conversation', context.workspaceId, context);

export interface StoreBackedMindsAdmissionOptions {
  readonly store: ContinuumSQLiteStore;
  readonly config: LiveEnvironmentConfig;
  readonly windowStartIso: () => string;
  readonly acknowledgedInteractionIds: () => readonly string[];
  readonly cognitionSpendApproved: () => boolean;
  readonly personalMemoryEgressApproved: () => boolean;
  readonly observeManifest?: (manifest: EgressManifest) => void;
}

/**
 * Durable preflight attached to the adapter itself. No live call can bypass
 * dangling-interaction review or the daily cap by invoking a controller (or
 * a new CLI entry) that forgot the historical caller-side spendGate().
 */
export class StoreBackedMindsAdmission implements MindsInvocationAdmission {
  readonly #options: StoreBackedMindsAdmissionOptions;

  constructor(options: StoreBackedMindsAdmissionOptions) {
    this.#options = options;
  }

  assertCanInvoke(input: MindsInvocationAdmissionInput): void {
    const preflight = runLivePreflight(
      this.#options.store,
      this.#options.config,
      this.#options.windowStartIso(),
      this.#options.acknowledgedInteractionIds(),
    );
    if (preflight.blocked) {
      throw new MindsAdapterError(
        preflight.remainingInWindow === 0
          ? 'LOCAL_RATE_LIMIT'
          : 'AUDIT_FAILURE',
        `live Minds admission refused: ${preflight.reasons.join('; ')}`,
      );
    }
    if (!this.#options.cognitionSpendApproved()) {
      throw new MindsAdapterError(
        'EGRESS_DENIED',
        'live Minds admission requires explicit Cognition-spend consent',
      );
    }
    if (
      input.egressApproval.approvedBy !==
      this.#options.config.operatorUserId
    ) {
      throw new MindsAdapterError(
        'EGRESS_DENIED',
        'live Minds egress approval is not owned by the configured Workspace operator',
      );
    }
    const approvedAt = Date.parse(input.egressApproval.approvedAt);
    const expiresAt = Date.parse(input.egressApproval.expiresAt);
    if (
      !Number.isSafeInteger(approvedAt) ||
      !Number.isSafeInteger(expiresAt) ||
      expiresAt - approvedAt > DEFAULT_DECISION_TTL_MS
    ) {
      throw new MindsAdapterError(
        'EGRESS_DENIED',
        'live Minds egress approval exceeds the capability-registry decision window',
      );
    }
    const binding = this.#options.store.getActiveWorkspaceOperatorBinding(
      input.workspaceId,
    );
    if (
      binding === null ||
      binding.operatorUserId !== this.#options.config.operatorUserId
    ) {
      throw new MindsAdapterError(
        'EGRESS_DENIED',
        'live Minds admission requires the configured user to be the active independent Workspace operator',
      );
    }
    const seat = this.#options.store.getActiveMindsPrincipalBinding(
      input.workspaceId,
      this.#options.config.mindId,
    );
    if (
      seat === null ||
      seat.operatorUserId !== this.#options.config.operatorUserId ||
      !seat.permittedOutboundTasks.includes(input.task) ||
      seat.taskAliases[input.task] !==
        conversationAlias(input.workspaceId, input.task)
    ) {
      throw new MindsAdapterError(
        'EGRESS_DENIED',
        'live Minds admission requires an active seat binding for the exact Workspace, operator, task, and deterministic alias',
      );
    }
    const manifest = buildExactEgressManifest(
      input.task,
      input.workspaceId,
      input.privateInput,
    );
    this.#options.observeManifest?.(manifest);
    if (
      manifest.memoryCount > 0 &&
      !this.#options.personalMemoryEgressApproved()
    ) {
      throw new MindsAdapterError(
        'EGRESS_DENIED',
        `live Minds admission requires explicit approval of personal-memory egress payload ${manifest.payloadSha256}`,
      );
    }
  }
}
