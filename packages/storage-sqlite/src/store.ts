import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { DatabaseSync, constants } from 'node:sqlite';

import {
  AttentionCardSchema,
  AttentionLifecycleEventSchema,
  CanonicalTimestampSchema,
  ConflictKeySchema,
  EventIdSchema,
  EvidenceBindingSchema,
  ExecutionReceiptSchema,
  GroundedAnswerSchema,
  GroundedContextReceiptSchema,
  InteractionIdSchema,
  MemoryConflictSchema,
  MemoryDomainEventTypeSchema,
  MemoryIdSchema,
  MemoryRecordSchema,
  MindsPrincipalBindingSchema,
  OperationIdSchema,
  PolicyDecisionSchema,
  PrincipalIdSchema,
  ProposalEnvelopeSchema,
  RequestIdSchema,
  ServiceIdSchema,
  Sha256DigestSchema,
  SimulationRecordSchema,
  SourceEventIdSchema,
  SourceEventSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  type AttentionCard,
  type AttentionLifecycleEvent,
  type EvidenceBinding,
  type ExecutionReceipt,
  type GroundedAnswer,
  type GroundedContextReceipt,
  type MemoryConflict,
  type MemoryRecord,
  type MindsPrincipalBinding,
  type PolicyDecision,
  type ProposalEnvelope,
  type SimulationRecord,
  type SourceEvent,
} from '@continuum/contracts';
import {
  AppendOnlyEventJournal,
  GENESIS_DIGEST,
  SNAPSHOT_SCHEMA_VERSION,
  canonicalJson,
  cloneAndFreezeJson,
  createJournalEvent,
  sha256CanonicalJson,
  type AppendResult,
  type JournalEvent,
  type JsonValue,
  type Sha256Digest,
} from '@continuum/memory-kernel';
import {
  allowedMemoryTransitions,
  buildLocalAbstentionAnswer,
  scopesOverlap,
  verifyEvidenceBinding,
  verifySourceEventIntegrity,
} from '@continuum/memory-domain';

import {
  parseDomainEventPayload,
  payloadWorkspaceId,
  type MemoryDomainEventType,
} from './domain-event.js';
import {
  CONTINUUM_SQLITE_APPLICATION_ID,
  CONTINUUM_SQLITE_SCHEMA,
  CONTINUUM_SQLITE_SCHEMA_VERSION,
  CONTINUUM_SQLITE_V3_TO_V4,
} from './schema.js';

const fail = (message: string): never => {
  throw new Error(message);
};

const dayBefore = (nowIso: string): string =>
  new Date(Date.parse(nowIso) - 24 * 60 * 60 * 1_000).toISOString();

type SQLiteRow = Record<
  string,
  null | number | bigint | string | Uint8Array
>;

const rowString = (row: SQLiteRow, key: string): string => {
  const value = row[key];
  if (typeof value !== 'string') return fail(`SQLite column ${key} must be text`);
  return value;
};

const rowNumber = (row: SQLiteRow, key: string): number => {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return fail(`SQLite column ${key} must be a safe integer`);
  }
  return value;
};

const jsonObject = (value: string, context: string): JsonValue => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    return fail(`${context} contains invalid JSON`);
  }
  return cloneAndFreezeJson(parsed) as JsonValue;
};

export interface GateReceiptBundle {
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: JsonValue;
}

interface ParsedGateReceiptBundle {
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: JsonValue;
}

const parseGateReceiptCore = (
  raw: Omit<GateReceiptBundle, 'executionInput'>,
): Omit<ParsedGateReceiptBundle, 'executionInput'> => {
  const proposal = ProposalEnvelopeSchema.parse(raw.proposal);
  const decision = PolicyDecisionSchema.parse(raw.decision);
  const receipt = ExecutionReceiptSchema.parse(raw.receipt);
  if (
    decision.proposalId !== proposal.proposalId ||
    receipt.proposalId !== proposal.proposalId ||
    receipt.decisionId !== decision.decisionId
  ) {
    fail('gate receipt bundle is not internally bound');
  }
  if (
    decision.evidenceTaint !== proposal.evidenceTaint ||
    receipt.cursorAtExecution.workspaceId !== proposal.workspaceId
  ) {
    fail('gate receipt bundle crosses its proposal evidence or workspace');
  }
  if (
    proposal.createdAt > decision.decidedAt ||
    decision.decidedAt > receipt.completedAt
  ) {
    fail('gate receipt bundle has a non-causal timestamp order');
  }
  const permittedOutcomes: Readonly<Record<PolicyDecision['verdict'], ReadonlySet<ExecutionReceipt['outcome']>>> = {
    ALLOW: new Set(['executed', 'void_stale', 'void_expired', 'failed']),
    CONFIRM_REQUIRED: new Set([
      'confirmed_executed',
      'void_stale',
      'void_expired',
      'failed',
    ]),
    SIMULATION_ONLY: new Set([
      'simulated',
      'void_stale',
      'void_expired',
      'failed',
    ]),
    FORBIDDEN: new Set(['rejected_forbidden']),
  };
  if (!permittedOutcomes[decision.verdict].has(receipt.outcome)) {
    fail(
      `gate receipt outcome ${receipt.outcome} is impossible for verdict ${decision.verdict}`,
    );
  }
  if (
    receipt.outcome === 'confirmed_executed' &&
    decision.obligations.requireRenderedContextHash &&
    receipt.renderedContextSha256 === null
  ) {
    fail('confirmed gate receipt omits the required rendered-context hash');
  }
  if (
    !['executed', 'confirmed_executed'].includes(receipt.outcome) &&
    receipt.eventIds.length > 0
  ) {
    fail('non-executed gate receipt cannot claim authority event IDs');
  }
  return { proposal, decision, receipt };
};

const parseGateReceiptBundle = (
  raw: GateReceiptBundle,
): ParsedGateReceiptBundle => {
  const core = parseGateReceiptCore(raw);
  const executionInput = cloneAndFreezeJson(raw.executionInput) as JsonValue;
  const proposalSha256 = sha256CanonicalJson(core.proposal);
  const executionInputSha256 = sha256CanonicalJson(executionInput);
  if (core.decision.proposalSha256 !== proposalSha256) {
    fail('gate decision is not bound to the exact proposal envelope');
  }
  if (
    core.proposal.inputSha256 !== executionInputSha256 ||
    core.receipt.executionInputSha256 !== executionInputSha256
  ) {
    fail('gate receipt is not bound to the exact execution input');
  }
  return { ...core, executionInput };
};

const SIMULATION_DISPATCH_OUTCOMES: ReadonlySet<string> = new Set([
  'simulated',
  'executed',
  'confirmed_executed',
]);

/** Which current states each lifecycle transition may legally leave. */
const ATTENTION_TRANSITIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  surfaced: new Set(['active', 'snoozed']),
  viewed: new Set(['active']),
  snoozed: new Set(['active']),
  dismissed: new Set(['active', 'snoozed']),
  acted: new Set(['active', 'snoozed']),
  expired: new Set(['active', 'snoozed']),
};

const attentionEventFromRow = (row: SQLiteRow): AttentionLifecycleEvent =>
  AttentionLifecycleEventSchema.parse(
    jsonObject(rowString(row, 'payload_json'), 'attention event'),
  );

export interface StoredSimulation {
  readonly record: SimulationRecord;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
}

export interface StoredGateReceipt {
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  /** Null only for immutable legacy format-1 rows migrated from schema v3. */
  readonly executionInput: JsonValue | null;
  readonly receiptFormatVersion: 1 | 2;
}

export interface StoredAttentionItem {
  readonly card: AttentionCard;
  readonly state: string;
  readonly snoozedUntil: string | null;
  readonly lastAttentionEventId: string;
  readonly updatedAt: string;
}

const HUMAN_EVENT_TYPES = new Set<MemoryDomainEventType>([
  'MEMORY_APPROVED',
  'MEMORY_REJECTED',
  'MEMORY_RETRACTED',
  'CONFLICT_RESOLVED',
  'HUMAN_SELECTION',
  'COMMITMENT_COMPLETED',
]);

export type StoreMode =
  | 'READ_WRITE'
  | 'READ_ONLY_INTEGRITY_FAILURE'
  | 'CLOSED';

export interface SQLiteStoreOptions {
  readonly databasePath: string;
  readonly allowInMemory?: boolean;
  readonly timeoutMs?: number;
  /** Trusted host clock; injectable only for deterministic offline tests. */
  readonly clock?: () => string;
  /**
   * Separate SQLite file holding the last committed journal-head vector.
   * When configured, Continuum uses rollback-journal mode so authority writes
   * and anchor advancement share one multi-database transaction.
   */
  readonly journalAnchorPath?: string;
  /** One-time, explicit trust decision for creating an anchor baseline. */
  readonly allowJournalAnchorBootstrap?: boolean;
}

export interface AppendDomainEventInput {
  readonly workspaceId: string;
  readonly eventId: string;
  readonly operationId: string;
  readonly actorId: string;
  readonly eventType: MemoryDomainEventType;
  readonly createdAt: string;
  readonly payload: unknown;
}

interface ParsedAppendDomainEventInput {
  readonly workspaceId: string;
  readonly eventId: string;
  readonly operationId: string;
  readonly actorId: string;
  readonly eventType: MemoryDomainEventType;
  readonly createdAt: string;
  readonly payload: JsonValue;
}

interface ParsedMindsAuditInput {
  readonly interactionId: string;
  readonly phase: 'STARTED' | 'COMPLETED' | 'FAILED' | 'REJECTED';
  readonly task:
    | 'capture'
    | 'conversation'
    | 'creation'
    | 'explanation'
    | 'followup'
    | 'probe';
  readonly workspaceId: string;
  readonly replyFingerprint: string | null;
  readonly createdAt: string;
  readonly record: JsonValue;
  readonly recordDigest: string;
}

interface ParsedValidatedExtractionInput {
  readonly sourceEventId: string;
  readonly workspaceId: string;
  readonly replyFingerprint: string;
  readonly proposal: JsonValue;
  readonly receipt: JsonValue;
  readonly createdAt: string;
  readonly proposalDigest: string;
  readonly receiptDigest: string;
}

export interface AppendMindsAuditInput {
  readonly interactionId: string;
  readonly phase: 'STARTED' | 'COMPLETED' | 'FAILED' | 'REJECTED';
  readonly task:
    | 'capture'
    | 'conversation'
    | 'creation'
    | 'explanation'
    | 'followup'
    | 'probe';
  readonly workspaceId: string;
  readonly replyFingerprint: string | null;
  readonly createdAt: string;
  readonly record: JsonValue;
}

export interface AppendAuxiliaryResult {
  readonly disposition: 'appended' | 'no_effect_prior_result' | 'duplicate';
}

export interface ValidatedExtractionInput {
  readonly sourceEventId: string;
  readonly workspaceId: string;
  readonly replyFingerprint: string;
  readonly proposal: unknown;
  readonly receipt: unknown;
  readonly createdAt: string;
}

export interface CommitCaptureCompletionInput {
  readonly audit: AppendMindsAuditInput;
  readonly extraction: ValidatedExtractionInput;
}

export interface CommitCaptureCompletionResult {
  readonly disposition: 'committed' | 'already_committed';
  readonly auditDisposition: AppendAuxiliaryResult['disposition'];
  readonly extractionDisposition: AppendAuxiliaryResult['disposition'];
}

export interface GroundedReceiptArtifactInput {
  readonly receipt: unknown;
  readonly answer: unknown;
}

export interface CommitGroundedCompletionInput {
  readonly audit: AppendMindsAuditInput;
  readonly artifact: GroundedReceiptArtifactInput;
}

export interface StoredGroundedReceipt {
  readonly receiptSequence: number;
  readonly receipt: GroundedContextReceipt;
  readonly answer: GroundedAnswer;
}

export interface GroundedCommitResult {
  readonly disposition:
    | 'committed'
    | 'already_committed'
    | 'superseded_by_prior';
  readonly stored: StoredGroundedReceipt;
}

export interface WorkspaceJournalHead {
  readonly sequence: number;
  readonly digest: string;
}

export interface GroundedSnapshot {
  readonly head: WorkspaceJournalHead;
  readonly memories: readonly MemoryRecord[];
  readonly unresolvedConflicts: readonly MemoryConflict[];
  readonly evidenceByMemoryId: Readonly<
    Record<string, readonly EvidenceBinding[]>
  >;
  readonly sourcesById: Readonly<Record<string, SourceEvent>>;
  readonly integrityVerified: boolean;
}

export interface DanglingMindsInteraction {
  readonly interactionId: string;
  readonly task: string;
  readonly workspaceId: string;
  readonly startedAt: string;
}

interface ParsedGroundedArtifact {
  readonly receipt: GroundedContextReceipt;
  readonly answer: GroundedAnswer;
  readonly receiptDigest: string;
  readonly answerDigest: string;
}

export interface DomainEventPlanningView {
  getMemory(memoryId: string): MemoryRecord | null;
  getSource(sourceEventId: string): SourceEvent | null;
  listActiveMemoriesByConflictKey(
    workspaceId: string,
    conflictKey: string,
  ): readonly MemoryRecord[];
  listUnresolvedConflictsForMemory(
    memoryId: string,
  ): readonly MemoryConflict[];
}

export interface ValidatedExtractionRecord {
  readonly sourceEventId: string;
  readonly workspaceId: string;
  readonly replyFingerprint: string;
  readonly proposal: JsonValue;
  readonly receipt: JsonValue;
  readonly createdAt: string;
  readonly proposalDigest: string;
  readonly receiptDigest: string;
}

export interface StoreStatus {
  readonly mode: StoreMode;
  readonly databasePath: string;
  readonly authorityIntegrity: 'verified' | 'failed' | 'closed';
  readonly issues: readonly string[];
  readonly eventCount: number;
  readonly workspaceCount: number;
  readonly mindsAuditCount: number;
  readonly validatedExtractionCount: number;
  readonly groundedReceiptCount: number;
  readonly gateReceiptCount: number;
  readonly simulationCount: number;
  readonly attentionEventCount: number;
  readonly mindsPrincipalBindingCount: number;
  readonly sqliteVersion: string | null;
  readonly fts5: boolean;
  readonly journalAnchorPath: string | null;
  readonly journalTailAnchor: 'not_configured' | 'verified' | 'failed' | 'closed';
}

export interface MemorySearchHit {
  readonly memory: MemoryRecord;
  readonly rank: number;
}

export interface RawAuthorityRow {
  readonly globalSequence: number;
  readonly workspaceId: string;
  readonly sequence: number;
  readonly eventId: string;
  readonly operationId: string;
  readonly actorId: string;
  readonly eventType: string;
  readonly createdAt: string;
  readonly payloadJson: string;
  readonly payloadDigest: string;
  readonly previousDigest: string;
  readonly digest: string;
}

const canonicalDatabasePath = (
  databasePath: string,
  allowInMemory: boolean,
): string => {
  if (databasePath === ':memory:') {
    if (!allowInMemory) {
      fail('in-memory SQLite requires explicit test-only authorization');
    }
    return databasePath;
  }
  if (!isAbsolute(databasePath)) fail('SQLite database path must be absolute');
  const parent = dirname(databasePath);
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true });
  const canonicalParent = realpathSync(parent);
  if (canonicalParent !== parent) {
    fail('SQLite database parent must be a canonical path');
  }
  return join(canonicalParent, basename(databasePath));
};

const canonicalJournalAnchorPath = (
  rawAnchorPath: string | undefined,
  databasePath: string,
  allowBootstrap: boolean,
): string | null => {
  if (rawAnchorPath === undefined) {
    if (allowBootstrap) {
      fail('journal anchor bootstrap requires journalAnchorPath');
    }
    return null;
  }
  if (databasePath === ':memory:') {
    fail('an in-memory database cannot use an external journal anchor');
  }
  if (!isAbsolute(rawAnchorPath)) {
    fail('journal anchor path must be absolute');
  }
  const parent = dirname(rawAnchorPath);
  if (!existsSync(parent)) {
    if (!allowBootstrap) {
      fail('journal anchor parent does not exist; bootstrap must be explicit');
    }
    mkdirSync(parent, { recursive: true });
  }
  const canonicalParent = realpathSync(parent);
  if (canonicalParent !== parent) {
    fail('journal anchor parent must be a canonical path');
  }
  const anchorPath = join(canonicalParent, basename(rawAnchorPath));
  if (dirname(anchorPath) === dirname(databasePath)) {
    fail('journal anchor must live outside the primary database directory');
  }
  // SQLite's super-journal is the atomicity mechanism for an attached
  // rollback-journal database. It cannot promise one crash-consistent commit
  // across independent filesystems, so an anchor on another volume would turn
  // a protection into a split-brain risk. Operators may mirror this file to a
  // second device after commit, but the transactional anchor stays on the
  // primary filesystem in a separately protected directory.
  if (
    statSync(dirname(databasePath)).dev !== statSync(canonicalParent).dev
  ) {
    fail(
      'journal anchor must share the primary database filesystem for atomic attached commits',
    );
  }
  if (!existsSync(anchorPath)) {
    if (!allowBootstrap) {
      fail('journal anchor does not exist; bootstrap must be explicit');
    }
  } else {
    const resolvedAnchor = realpathSync(anchorPath);
    if (resolvedAnchor !== anchorPath) {
      fail('journal anchor file must not be a symbolic link');
    }
    if (
      existsSync(databasePath) &&
      resolvedAnchor === realpathSync(databasePath)
    ) {
      fail('journal anchor must be a different file from the primary database');
    }
  }
  return anchorPath;
};

const rowToJournalEvent = (row: SQLiteRow): JournalEvent =>
  cloneAndFreezeJson({
    schema_version: rowString(row, 'schema_version'),
    sequence: rowNumber(row, 'sequence'),
    stream_id: rowString(row, 'workspace_id'),
    event_id: rowString(row, 'event_id'),
    operation_id: rowString(row, 'operation_id'),
    actor_id: rowString(row, 'actor_id'),
    event_type: rowString(row, 'event_type'),
    created_at: rowString(row, 'created_at'),
    payload: jsonObject(
      rowString(row, 'payload_json'),
      `event ${rowString(row, 'event_id')}`,
    ),
    payload_digest: rowString(row, 'payload_digest'),
    previous_digest: rowString(row, 'previous_digest'),
    digest: rowString(row, 'digest'),
  }) as JournalEvent;

const immutableMemoryIdentity = (memory: MemoryRecord): JsonValue => ({
  protocol: memory.protocol,
  memoryId: memory.memoryId,
  workspaceId: memory.workspaceId,
  type: memory.type,
  subject: memory.subject,
  canonicalClaim: memory.canonicalClaim,
  conflictKey: memory.conflictKey,
  scopePath: memory.scopePath,
  validFrom: memory.validFrom,
  ...(memory.validUntil === undefined
    ? {}
    : { validUntil: memory.validUntil }),
  supersedes: memory.supersedes,
  createdAt: memory.createdAt,
});

const JOURNAL_ANCHOR_APPLICATION_ID = 0x43544131;
const JOURNAL_ANCHOR_SCHEMA = `
CREATE TABLE IF NOT EXISTS journal_anchor.anchor_meta (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  database_instance_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS journal_anchor.anchor_checkpoints (
  checkpoint_sequence INTEGER PRIMARY KEY,
  database_instance_id TEXT NOT NULL,
  heads_json TEXT NOT NULL CHECK (json_valid(heads_json)),
  heads_digest TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS journal_anchor.anchor_meta_no_update
BEFORE UPDATE ON anchor_meta
BEGIN
  SELECT RAISE(ABORT, 'journal anchor identity is immutable');
END;
CREATE TRIGGER IF NOT EXISTS journal_anchor.anchor_meta_no_delete
BEFORE DELETE ON anchor_meta
BEGIN
  SELECT RAISE(ABORT, 'journal anchor identity is immutable');
END;
CREATE TRIGGER IF NOT EXISTS journal_anchor.anchor_checkpoints_no_update
BEFORE UPDATE ON anchor_checkpoints
BEGIN
  SELECT RAISE(ABORT, 'journal anchor checkpoints are append-only');
END;
CREATE TRIGGER IF NOT EXISTS journal_anchor.anchor_checkpoints_no_delete
BEFORE DELETE ON anchor_checkpoints
BEGIN
  SELECT RAISE(ABORT, 'journal anchor checkpoints are append-only');
END;
`;

interface JournalAnchorHead {
  readonly workspaceId: string;
  readonly sequence: number;
  readonly digest: string;
}

export class ContinuumSQLiteStore {
  readonly #databasePath: string;
  readonly #database: DatabaseSync;
  readonly #clock: () => string;
  readonly #journalAnchorPath: string | null;
  #mode: StoreMode = 'READ_WRITE';
  #issues: string[] = [];
  #fts5 = false;
  #journalAnchorVerified = false;
  #transactionDepth = 0;

  private constructor(
    databasePath: string,
    database: DatabaseSync,
    clock: () => string,
    journalAnchorPath: string | null,
  ) {
    this.#databasePath = databasePath;
    this.#database = database;
    this.#clock = clock;
    this.#journalAnchorPath = journalAnchorPath;
  }

  static open(options: SQLiteStoreOptions): ContinuumSQLiteStore {
    const databasePath = canonicalDatabasePath(
      options.databasePath,
      options.allowInMemory === true,
    );
    const journalAnchorPath = canonicalJournalAnchorPath(
      options.journalAnchorPath,
      databasePath,
      options.allowJournalAnchorBootstrap === true,
    );
    const database = new DatabaseSync(databasePath, {
      enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false,
      allowExtension: false,
      timeout: options.timeoutMs ?? 5_000,
      readBigInts: false,
      returnArrays: false,
      allowBareNamedParameters: true,
      allowUnknownNamedParameters: false,
      defensive: true,
    });
    const store = new ContinuumSQLiteStore(
      databasePath,
      database,
      options.clock ?? (() => new Date().toISOString()),
      journalAnchorPath,
    );
    try {
      store.#initialize(options.allowJournalAnchorBootstrap === true);
      return store;
    } catch (error) {
      database.close();
      throw error;
    }
  }

  #initialize(allowJournalAnchorBootstrap: boolean): void {
    this.#database.exec('PRAGMA foreign_keys = ON');
    this.#database.exec('PRAGMA synchronous = FULL');
    this.#database.exec('PRAGMA recursive_triggers = ON');
    if (this.#databasePath !== ':memory:') {
      if (this.#journalAnchorPath === null) {
        this.#database.exec('PRAGMA journal_mode = WAL');
        this.#database.exec('PRAGMA wal_autocheckpoint = 1000');
      } else {
        // SQLite's atomic multi-database commit protocol is unavailable when
        // the main database is in WAL mode. Rollback-journal mode lets the
        // authority commit and its separately stored anchor advance together.
        this.#database.exec('PRAGMA journal_mode = DELETE');
      }
    }

    const applicationId = this.#pragmaInteger('application_id');
    if (
      applicationId !== 0 &&
      applicationId !== CONTINUUM_SQLITE_APPLICATION_ID
    ) {
      fail('SQLite application_id belongs to a different product');
    }
    const userVersion = this.#pragmaInteger('user_version');
    if (userVersion > CONTINUUM_SQLITE_SCHEMA_VERSION) {
      fail('SQLite schema version is newer than this Continuum build');
    }
    // Released migrations are additive and preserve every authority row:
    // v2 gains the principal-system tables directly in their current shape;
    // v3 first gains the three nullable/legacy-compatible gate input columns;
    // v4 gains only the minds_principal_bindings table (created by the main
    // schema below — no dedicated migration script is needed).
    const migratableFrom = new Set([2, 3, 4]);
    if (
      userVersion !== 0 &&
      userVersion < CONTINUUM_SQLITE_SCHEMA_VERSION &&
      !migratableFrom.has(userVersion)
    ) {
      fail(
        `SQLite schema version ${String(userVersion)} predates this Continuum build; no released migration path exists for pre-release databases`,
      );
    }
    if (applicationId === 0) {
      this.#database.exec(
        `PRAGMA application_id = ${String(CONTINUUM_SQLITE_APPLICATION_ID)}`,
      );
    }
    if (userVersion === 3) {
      this.#database.exec(CONTINUUM_SQLITE_V3_TO_V4);
    }
    this.#database.exec(CONTINUUM_SQLITE_SCHEMA);
    if (userVersion !== CONTINUUM_SQLITE_SCHEMA_VERSION) {
      this.#database.exec(
        `PRAGMA user_version = ${String(CONTINUUM_SQLITE_SCHEMA_VERSION)}`,
      );
    }
    this.#database
      .prepare(
        `INSERT OR IGNORE INTO continuum_instance (
           singleton, instance_id, created_at
         ) VALUES (1, ?, ?)`,
      )
      .run(`cdb_${randomUUID()}`, new Date().toISOString());
    this.#fts5 = this.#detectFts5();

    const authorityIssues = this.#verifyAuthority();
    if (authorityIssues.length === 0) {
      try {
        this.rebuildProjections();
        const foreignKeyIssues = this.#database
          .prepare('PRAGMA foreign_key_check')
          .all();
        if (foreignKeyIssues.length > 0) {
          authorityIssues.push('foreign key verification failed after replay');
        }
      } catch (error) {
        authorityIssues.push(
          `projection replay failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (authorityIssues.length === 0) {
      authorityIssues.push(
        ...this.#initializeJournalAnchor(allowJournalAnchorBootstrap),
      );
    } else if (this.#journalAnchorPath !== null) {
      authorityIssues.push(
        'external journal anchor was not bootstrapped or advanced because complete authority replay verification failed',
      );
    }
    this.#database.exec('PRAGMA trusted_schema = OFF');
    this.#database.enableDefensive(true);
    if (authorityIssues.length > 0) {
      this.#mode = 'READ_ONLY_INTEGRITY_FAILURE';
      this.#issues = authorityIssues;
      this.#database.exec('PRAGMA query_only = ON');
    }

    this.#database.setAuthorizer((actionCode, tableName) => {
      if (
        [
          'memory_events',
          'mind_audit_events',
          'validated_extractions',
          'grounded_receipts',
          'gate_receipts',
          'simulation_records',
          'rate_limit_consumptions',
          'attention_events',
          'continuum_instance',
        ].includes(
          tableName ?? '',
        ) &&
        (actionCode === constants.SQLITE_UPDATE ||
          actionCode === constants.SQLITE_DELETE)
      ) {
        return constants.SQLITE_DENY;
      }
      return constants.SQLITE_OK;
    });
  }

  #initializeJournalAnchor(allowBootstrap: boolean): string[] {
    if (this.#journalAnchorPath === null) return [];
    const issues: string[] = [];
    try {
      this.#database
        .prepare('ATTACH DATABASE ? AS journal_anchor')
        .run(this.#journalAnchorPath);
      this.#database.exec('PRAGMA journal_anchor.synchronous = FULL');
      this.#database.exec('PRAGMA journal_anchor.journal_mode = DELETE');
      const applicationRow = this.#database
        .prepare('PRAGMA journal_anchor.application_id')
        .get() as SQLiteRow | undefined;
      if (applicationRow === undefined) {
        return fail('journal anchor application_id returned no row');
      }
      const applicationId = rowNumber(applicationRow, 'application_id');
      if (applicationId === 0) {
        const schemaRow = this.#database
          .prepare(
            `SELECT COUNT(*) AS object_count
             FROM journal_anchor.sqlite_schema
             WHERE name NOT LIKE 'sqlite_%'`,
          )
          .get() as SQLiteRow;
        if (rowNumber(schemaRow, 'object_count') > 0) {
          return fail(
            'journal anchor path contains an unrecognized SQLite database',
          );
        }
        if (!allowBootstrap) {
          return [
            'journal anchor has no trusted baseline; run the explicit bootstrap after verifying a recovery snapshot',
          ];
        }
        this.#database.exec(
          `PRAGMA journal_anchor.application_id = ${String(JOURNAL_ANCHOR_APPLICATION_ID)}`,
        );
      } else if (applicationId !== JOURNAL_ANCHOR_APPLICATION_ID) {
        return fail('journal anchor belongs to a different product');
      }
      this.#database.exec(JOURNAL_ANCHOR_SCHEMA);
      const integrityRows = this.#database
        .prepare('PRAGMA journal_anchor.integrity_check')
        .all() as SQLiteRow[];
      const integrityMessages = integrityRows.map((row) =>
        rowString(row, 'integrity_check'),
      );
      if (
        integrityMessages.length !== 1 ||
        integrityMessages[0] !== 'ok'
      ) {
        return fail(
          `journal anchor integrity_check failed: ${integrityMessages.join('; ')}`,
        );
      }
      const instanceRow = this.#database
        .prepare(
          'SELECT instance_id FROM continuum_instance WHERE singleton = 1',
        )
        .get() as SQLiteRow | undefined;
      if (instanceRow === undefined) {
        return fail('primary database has no Continuum instance identity');
      }
      const instanceId = rowString(instanceRow, 'instance_id');
      const anchorMeta = this.#database
        .prepare(
          `SELECT database_instance_id, created_at
           FROM journal_anchor.anchor_meta WHERE singleton = 1`,
        )
        .get() as SQLiteRow | undefined;
      if (anchorMeta === undefined) {
        if (!allowBootstrap) {
          return [
            'journal anchor has no trusted baseline; run the explicit bootstrap after verifying a recovery snapshot',
          ];
        }
        this.#database.exec('BEGIN IMMEDIATE');
        try {
          const createdAt = new Date().toISOString();
          this.#database
            .prepare(
              `INSERT INTO journal_anchor.anchor_meta (
                 singleton, database_instance_id, created_at
               ) VALUES (1, ?, ?)`,
            )
            .run(instanceId, createdAt);
          this.#appendJournalAnchorCheckpointInTransaction(
            instanceId,
            createdAt,
            true,
          );
          this.#database.exec('COMMIT');
        } catch (error) {
          if (this.#database.isTransaction) this.#database.exec('ROLLBACK');
          throw error;
        }
      } else {
        CanonicalTimestampSchema.parse(rowString(anchorMeta, 'created_at'));
        if (rowString(anchorMeta, 'database_instance_id') !== instanceId) {
          return fail(
            'journal anchor is bound to a different Continuum database instance',
          );
        }
      }

      const checkpoint = this.#database
        .prepare(
          `SELECT database_instance_id, heads_json, heads_digest, created_at
           FROM journal_anchor.anchor_checkpoints
           ORDER BY checkpoint_sequence DESC LIMIT 1`,
        )
        .get() as SQLiteRow | undefined;
      if (checkpoint === undefined) {
        return fail('journal anchor contains no checkpoint');
      }
      if (rowString(checkpoint, 'database_instance_id') !== instanceId) {
        return fail('journal anchor checkpoint has a foreign instance identity');
      }
      CanonicalTimestampSchema.parse(rowString(checkpoint, 'created_at'));
      const storedHeads = this.#parseJournalAnchorHeads(
        rowString(checkpoint, 'heads_json'),
      );
      const storedDigest = rowString(checkpoint, 'heads_digest');
      Sha256DigestSchema.parse(storedDigest);
      if (
        canonicalJson(storedHeads as unknown as JsonValue) !==
          rowString(checkpoint, 'heads_json') ||
        sha256CanonicalJson(storedHeads as unknown as JsonValue) !==
          storedDigest
      ) {
        return fail('journal anchor checkpoint digest mismatch');
      }
      const currentHeads = this.#currentJournalAnchorHeads();
      if (
        sha256CanonicalJson(currentHeads as unknown as JsonValue) !==
        storedDigest
      ) {
        issues.push(
          'external journal anchor does not match the current authority heads; tail truncation, an unanchored write, or the wrong database copy is present',
        );
      } else {
        this.#journalAnchorVerified = true;
      }
    } catch (error) {
      issues.push(
        `journal anchor verification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return issues;
  }

  #currentJournalAnchorHeads(): readonly JournalAnchorHead[] {
    const rows = this.#database
      .prepare(
        `SELECT event.workspace_id, event.sequence, event.digest
         FROM memory_events AS event
         WHERE event.sequence = (
           SELECT MAX(candidate.sequence)
           FROM memory_events AS candidate
           WHERE candidate.workspace_id = event.workspace_id
         )
         ORDER BY event.workspace_id`,
      )
      .all() as SQLiteRow[];
    return rows.map((row) => ({
      workspaceId: WorkspaceIdSchema.parse(rowString(row, 'workspace_id')),
      sequence: rowNumber(row, 'sequence'),
      digest: Sha256DigestSchema.parse(rowString(row, 'digest')),
    }));
  }

  #parseJournalAnchorHeads(rawJson: string): readonly JournalAnchorHead[] {
    const parsed = jsonObject(rawJson, 'journal anchor heads');
    if (!Array.isArray(parsed)) {
      return fail('journal anchor heads must be an array');
    }
    let previousWorkspace = '';
    return parsed.map((rawHead) => {
      if (
        rawHead === null ||
        typeof rawHead !== 'object' ||
        Array.isArray(rawHead)
      ) {
        return fail('journal anchor head must be an object');
      }
      const record = rawHead as Record<string, unknown>;
      if (
        Object.keys(record).sort().join(',') !==
        'digest,sequence,workspaceId'
      ) {
        return fail('journal anchor head contains unknown or missing fields');
      }
      const workspaceId = WorkspaceIdSchema.parse(record['workspaceId']);
      const sequence = record['sequence'];
      if (!Number.isSafeInteger(sequence) || (sequence as number) < 1) {
        return fail('journal anchor sequence must be a positive safe integer');
      }
      const digest = Sha256DigestSchema.parse(record['digest']);
      if (workspaceId <= previousWorkspace) {
        return fail('journal anchor workspaces must be unique and sorted');
      }
      previousWorkspace = workspaceId;
      return { workspaceId, sequence: sequence as number, digest };
    });
  }

  #appendJournalAnchorCheckpointInTransaction(
    instanceId: string,
    createdAt: string,
    force = false,
  ): void {
    if (this.#journalAnchorPath === null) return;
    const heads = this.#currentJournalAnchorHeads();
    const headsDigest = sha256CanonicalJson(heads as unknown as JsonValue);
    const latest = this.#database
      .prepare(
        `SELECT heads_digest FROM journal_anchor.anchor_checkpoints
         ORDER BY checkpoint_sequence DESC LIMIT 1`,
      )
      .get() as SQLiteRow | undefined;
    if (
      !force &&
      latest !== undefined &&
      rowString(latest, 'heads_digest') === headsDigest
    ) {
      return;
    }
    this.#database
      .prepare(
        `INSERT INTO journal_anchor.anchor_checkpoints (
           database_instance_id, heads_json, heads_digest, created_at
         ) VALUES (?, ?, ?, ?)`,
      )
      .run(
        instanceId,
        canonicalJson(heads as unknown as JsonValue),
        headsDigest,
        CanonicalTimestampSchema.parse(createdAt),
      );
  }

  #syncJournalAnchorInTransaction(): void {
    if (
      this.#journalAnchorPath === null ||
      !this.#journalAnchorVerified
    ) {
      return;
    }
    const instanceRow = this.#database
      .prepare('SELECT instance_id FROM continuum_instance WHERE singleton = 1')
      .get() as SQLiteRow | undefined;
    if (instanceRow === undefined) {
      return fail('primary database lost its Continuum instance identity');
    }
    this.#appendJournalAnchorCheckpointInTransaction(
      rowString(instanceRow, 'instance_id'),
      new Date().toISOString(),
    );
  }

  #pragmaInteger(name: 'application_id' | 'user_version'): number {
    const row = this.#database.prepare(`PRAGMA ${name}`).get() as
      | SQLiteRow
      | undefined;
    if (row === undefined) return fail(`PRAGMA ${name} returned no row`);
    return rowNumber(row, name);
  }

  #detectFts5(): boolean {
    try {
      const row = this.#database
        .prepare(
          "SELECT 1 AS available FROM pragma_module_list WHERE name = 'fts5'",
        )
        .get() as SQLiteRow | undefined;
      return row !== undefined && rowNumber(row, 'available') === 1;
    } catch {
      return false;
    }
  }

  #assertOpen(): void {
    if (this.#mode === 'CLOSED' || !this.#database.isOpen) {
      fail('SQLite store is closed');
    }
  }

  #assertWritable(): void {
    this.#assertOpen();
    if (this.#mode !== 'READ_WRITE') {
      fail('SQLite store is read-only because authority integrity failed');
    }
  }

  #transaction<T>(operation: () => T): T {
    const nested = this.#transactionDepth > 0;
    const savepoint = `continuum_nested_${String(this.#transactionDepth)}`;
    this.#database.exec(
      nested ? `SAVEPOINT ${savepoint}` : 'BEGIN IMMEDIATE',
    );
    this.#transactionDepth += 1;
    try {
      const result = operation();
      if (nested) {
        this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      } else {
        this.#syncJournalAnchorInTransaction();
        this.#database.exec('COMMIT');
      }
      return result;
    } catch (error) {
      if (this.#database.isTransaction) {
        if (nested) {
          this.#database.exec(
            `ROLLBACK TO SAVEPOINT ${savepoint}; RELEASE SAVEPOINT ${savepoint}`,
          );
        } else {
          this.#database.exec('ROLLBACK');
        }
      }
      throw error;
    } finally {
      this.#transactionDepth -= 1;
    }
  }

  #eventRows(
    where = '',
    parameters: readonly (number | string)[] = [],
    order = 'ORDER BY global_sequence',
  ): SQLiteRow[] {
    const statement = this.#database.prepare(`
      SELECT
        global_sequence,
        workspace_id,
        sequence,
        schema_version,
        event_id,
        operation_id,
        actor_id,
        event_type,
        created_at,
        payload_json,
        payload_digest,
        previous_digest,
        digest
      FROM memory_events
      ${where}
      ${order}
    `);
    return statement.all(...parameters) as SQLiteRow[];
  }

  #verifyAuthority(): string[] {
    const issues: string[] = [];
    try {
      const integrityRows = this.#database
        .prepare('PRAGMA integrity_check')
        .all() as SQLiteRow[];
      const messages = integrityRows.map((row) => rowString(row, 'integrity_check'));
      if (messages.length !== 1 || messages[0] !== 'ok') {
        issues.push(`SQLite integrity_check failed: ${messages.join('; ')}`);
      }
    } catch (error) {
      issues.push(
        `SQLite integrity_check could not run: ${error instanceof Error ? error.message : String(error)}`,
      );
      return issues;
    }

    try {
      const workspaceRows = this.#database
        .prepare(
          'SELECT DISTINCT workspace_id FROM memory_events ORDER BY workspace_id',
        )
        .all() as SQLiteRow[];
      for (const workspaceRow of workspaceRows) {
        const workspaceId = rowString(workspaceRow, 'workspace_id');
        const events = this.#eventRows(
          'WHERE workspace_id = ?',
          [workspaceId],
          'ORDER BY sequence',
        ).map(rowToJournalEvent);
        const last = events.at(-1);
        AppendOnlyEventJournal.restore({
          snapshot_kind: 'continuum_event_journal_snapshot',
          schema_version: SNAPSHOT_SCHEMA_VERSION,
          stream_id: workspaceId,
          event_count: events.length,
          journal: events,
          journal_head_digest: last?.digest ?? GENESIS_DIGEST,
        });
      }
      const auditRows = this.#database
        .prepare(
          `SELECT audit_sequence, interaction_id, phase, task, workspace_id,
                  reply_fingerprint, record_json, record_digest, created_at
           FROM mind_audit_events ORDER BY audit_sequence`,
        )
        .all() as SQLiteRow[];
      let expectedAuditSequence = 1;
      for (const row of auditRows) {
        const sequence = rowNumber(row, 'audit_sequence');
        if (sequence !== expectedAuditSequence) {
          fail(`Minds audit sequence gap at ${String(expectedAuditSequence)}`);
        }
        expectedAuditSequence += 1;
        const record = jsonObject(
          rowString(row, 'record_json'),
          `Minds audit ${String(sequence)}`,
        );
        if (sha256CanonicalJson(record) !== rowString(row, 'record_digest')) {
          fail(`Minds audit record tampered at sequence ${String(sequence)}`);
        }
        if (record === null || typeof record !== 'object' || Array.isArray(record)) {
          fail(`Minds audit ${String(sequence)} is not an object`);
        }
        const recordObject = record as Record<string, unknown>;
        const replyFingerprint = row['reply_fingerprint'];
        if (replyFingerprint !== null && typeof replyFingerprint !== 'string') {
          fail(`Minds audit ${String(sequence)} has invalid reply index`);
        }
        if (
          recordObject['interactionId'] !== rowString(row, 'interaction_id') ||
          recordObject['phase'] !== rowString(row, 'phase') ||
          recordObject['task'] !== rowString(row, 'task') ||
          recordObject['workspaceId'] !== rowString(row, 'workspace_id') ||
          recordObject['replyFingerprint'] !== replyFingerprint ||
          recordObject['occurredAt'] !== rowString(row, 'created_at')
        ) {
          fail(`Minds audit index mismatch at sequence ${String(sequence)}`);
        }
        InteractionIdSchema.parse(recordObject['interactionId']);
        WorkspaceIdSchema.parse(recordObject['workspaceId']);
        CanonicalTimestampSchema.parse(recordObject['occurredAt']);
        if (replyFingerprint !== null) {
          Sha256DigestSchema.parse(replyFingerprint);
        }
      }
      const extractionRows = this.#database
        .prepare(
          `SELECT source_event_id, workspace_id, reply_fingerprint,
                  proposal_json, proposal_digest, receipt_json,
                  receipt_digest, created_at
           FROM validated_extractions ORDER BY source_event_id`,
        )
        .all() as SQLiteRow[];
      for (const row of extractionRows) {
        const sourceEventId = rowString(row, 'source_event_id');
        const proposal = jsonObject(
          rowString(row, 'proposal_json'),
          `validated extraction ${sourceEventId} proposal`,
        );
        const receipt = jsonObject(
          rowString(row, 'receipt_json'),
          `validated extraction ${sourceEventId} receipt`,
        );
        if (
          sha256CanonicalJson(proposal) !== rowString(row, 'proposal_digest') ||
          sha256CanonicalJson(receipt) !== rowString(row, 'receipt_digest')
        ) {
          fail(`validated extraction ${sourceEventId} digest mismatch`);
        }
        if (
          proposal === null ||
          typeof proposal !== 'object' ||
          Array.isArray(proposal) ||
          receipt === null ||
          typeof receipt !== 'object' ||
          Array.isArray(receipt)
        ) {
          fail(`validated extraction ${sourceEventId} is not object-shaped`);
        }
        const replyFingerprint = rowString(row, 'reply_fingerprint');
        const createdAt = rowString(row, 'created_at');
        if (
          (proposal as Record<string, unknown>)['sourceEventId'] !== sourceEventId ||
          (receipt as Record<string, unknown>)['replyFingerprint'] !==
            replyFingerprint ||
          (receipt as Record<string, unknown>)['completedAt'] !== createdAt
        ) {
          fail(`validated extraction ${sourceEventId} index mismatch`);
        }
        SourceEventIdSchema.parse(sourceEventId);
        WorkspaceIdSchema.parse(rowString(row, 'workspace_id'));
        Sha256DigestSchema.parse(replyFingerprint);
        CanonicalTimestampSchema.parse(createdAt);
        const pairedAudit = this.#database
          .prepare(
            `SELECT 1 AS found FROM mind_audit_events
             WHERE phase = 'COMPLETED' AND task = 'capture'
               AND reply_fingerprint = ?`,
          )
          .get(replyFingerprint);
        if (pairedAudit === undefined) {
          fail(
            `validated extraction ${sourceEventId} lacks its capture completion audit`,
          );
        }
      }
      const completedCaptureRows = this.#database
        .prepare(
          `SELECT interaction_id, reply_fingerprint FROM mind_audit_events
           WHERE phase = 'COMPLETED' AND task = 'capture'
           ORDER BY audit_sequence`,
        )
        .all() as SQLiteRow[];
      for (const row of completedCaptureRows) {
        const fingerprint = rowString(row, 'reply_fingerprint');
        const pairedExtraction = this.#database
          .prepare(
            'SELECT 1 AS found FROM validated_extractions WHERE reply_fingerprint = ?',
          )
          .get(fingerprint);
        if (pairedExtraction === undefined) {
          fail(
            `capture completion ${rowString(row, 'interaction_id')} lacks its validated extraction`,
          );
        }
      }
      const receiptRows = this.#database
        .prepare(
          `SELECT receipt_sequence, receipt_id, request_id, workspace_id,
                  scope_path, question_sha256, context_sha256, interaction_id,
                  reply_fingerprint, answer_origin, receipt_json,
                  receipt_digest, answer_json, answer_digest, created_at
           FROM grounded_receipts ORDER BY receipt_sequence`,
        )
        .all() as SQLiteRow[];
      let expectedReceiptSequence = 1;
      for (const row of receiptRows) {
        const sequence = rowNumber(row, 'receipt_sequence');
        if (sequence !== expectedReceiptSequence) {
          fail(
            `grounded receipt sequence gap at ${String(expectedReceiptSequence)}`,
          );
        }
        expectedReceiptSequence += 1;
        const receiptJson = jsonObject(
          rowString(row, 'receipt_json'),
          `grounded receipt ${String(sequence)}`,
        );
        const answerJson = jsonObject(
          rowString(row, 'answer_json'),
          `grounded answer ${String(sequence)}`,
        );
        if (
          sha256CanonicalJson(receiptJson) !== rowString(row, 'receipt_digest') ||
          sha256CanonicalJson(answerJson) !== rowString(row, 'answer_digest')
        ) {
          fail(`grounded receipt ${String(sequence)} digest mismatch`);
        }
        const receipt = GroundedContextReceiptSchema.parse(receiptJson);
        const answer = GroundedAnswerSchema.parse(answerJson);
        const interactionColumn = row['interaction_id'];
        const fingerprintColumn = row['reply_fingerprint'];
        if (
          rowString(row, 'receipt_id') !== receipt.receiptId ||
          rowString(row, 'request_id') !== receipt.requestId ||
          rowString(row, 'workspace_id') !== receipt.workspaceId ||
          rowString(row, 'scope_path') !== receipt.scopePath ||
          rowString(row, 'question_sha256') !== receipt.questionSha256 ||
          rowString(row, 'context_sha256') !== receipt.contextSha256 ||
          (interactionColumn ?? null) !== receipt.interactionId ||
          (fingerprintColumn ?? null) !== receipt.replyFingerprint ||
          rowString(row, 'answer_origin') !== receipt.answerOrigin ||
          rowString(row, 'created_at') !== receipt.createdAt
        ) {
          fail(`grounded receipt ${String(sequence)} index mismatch`);
        }
        if (
          receipt.answerSha256 !== rowString(row, 'answer_digest') ||
          answer.contextNonce !== receipt.contextNonce ||
          (receipt.answerOrigin === 'mind') !==
            (answer.usedMemoryIds.length > 0)
        ) {
          fail(`grounded receipt ${String(sequence)} answer binding mismatch`);
        }
        if (receipt.answerOrigin === 'local_abstention') {
          const canonical = buildLocalAbstentionAnswer(receipt.requestId);
          if (
            sha256CanonicalJson(cloneAndFreezeJson(canonical) as JsonValue) !==
            rowString(row, 'answer_digest')
          ) {
            fail(
              `grounded receipt ${String(sequence)} is not the canonical abstention`,
            );
          }
        } else {
          const pairedAudit = this.#database
            .prepare(
              `SELECT task, reply_fingerprint FROM mind_audit_events
               WHERE interaction_id = ? AND phase = 'COMPLETED'`,
            )
            .get(receipt.interactionId) as SQLiteRow | undefined;
          if (
            pairedAudit === undefined ||
            rowString(pairedAudit, 'task') !== 'conversation' ||
            (pairedAudit['reply_fingerprint'] ?? null) !==
              receipt.replyFingerprint
          ) {
            fail(
              `grounded receipt ${String(sequence)} lacks its conversation completion audit`,
            );
          }
        }
      }
      const conversationCompletions = this.#database
        .prepare(
          `SELECT interaction_id FROM mind_audit_events
           WHERE phase = 'COMPLETED' AND task = 'conversation'
           ORDER BY audit_sequence`,
        )
        .all() as SQLiteRow[];
      for (const row of conversationCompletions) {
        const pairedReceipt = this.#database
          .prepare(
            'SELECT 1 AS found FROM grounded_receipts WHERE interaction_id = ?',
          )
          .get(rowString(row, 'interaction_id'));
        if (pairedReceipt === undefined) {
          fail(
            `conversation completion ${rowString(row, 'interaction_id')} lacks its grounded receipt`,
          );
        }
      }

      // Principal-system trail (v3): digests, schema validity, index-column
      // truth, and the bidirectional simulation ↔ gate-receipt pairing.
      const gateRows = this.#database
        .prepare(
          `SELECT receipt_sequence, proposal_id, request_id, workspace_id,
                  capability_id, principal_kind, principal_id, verdict,
                  outcome, receipt_format_version, execution_input_json,
                  execution_input_digest, proposal_json, proposal_digest,
                  decision_json, decision_digest, receipt_json,
                  receipt_digest, created_at
           FROM gate_receipts ORDER BY receipt_sequence`,
        )
        .all() as SQLiteRow[];
      let expectedGateSequence = 1;
      for (const row of gateRows) {
        const sequence = rowNumber(row, 'receipt_sequence');
        if (sequence !== expectedGateSequence) {
          fail(`gate receipt sequence gap at ${String(expectedGateSequence)}`);
        }
        expectedGateSequence += 1;
        const proposalJson = jsonObject(
          rowString(row, 'proposal_json'),
          `gate proposal ${String(sequence)}`,
        );
        const decisionJson = jsonObject(
          rowString(row, 'decision_json'),
          `gate decision ${String(sequence)}`,
        );
        const receiptJson = jsonObject(
          rowString(row, 'receipt_json'),
          `gate receipt ${String(sequence)}`,
        );
        if (
          sha256CanonicalJson(proposalJson) !==
            rowString(row, 'proposal_digest') ||
          sha256CanonicalJson(decisionJson) !==
            rowString(row, 'decision_digest') ||
          sha256CanonicalJson(receiptJson) !== rowString(row, 'receipt_digest')
        ) {
          fail(`gate receipt ${String(sequence)} digest mismatch`);
        }
        const core = parseGateReceiptCore({
          proposal: proposalJson as unknown as ProposalEnvelope,
          decision: decisionJson as unknown as PolicyDecision,
          receipt: receiptJson as unknown as ExecutionReceipt,
        });
        const receiptFormatVersion = rowNumber(
          row,
          'receipt_format_version',
        );
        if (receiptFormatVersion === 1) {
          if (
            row['execution_input_json'] !== null ||
            row['execution_input_digest'] !== null ||
            core.decision.proposalSha256 !== null ||
            core.receipt.executionInputSha256 !== null
          ) {
            fail(`legacy gate receipt ${String(sequence)} is not format 1`);
          }
        } else if (receiptFormatVersion === 2) {
          const executionInput = jsonObject(
            rowString(row, 'execution_input_json'),
            `gate execution input ${String(sequence)}`,
          );
          if (
            sha256CanonicalJson(executionInput) !==
            rowString(row, 'execution_input_digest')
          ) {
            fail(`gate execution input ${String(sequence)} digest mismatch`);
          }
          parseGateReceiptBundle({
            ...core,
            executionInput,
          });
        } else {
          fail(
            `gate receipt ${String(sequence)} has unsupported format ${String(receiptFormatVersion)}`,
          );
        }
        if (
          rowString(row, 'proposal_id') !== core.proposal.proposalId ||
          rowString(row, 'request_id') !== core.proposal.requestId ||
          rowString(row, 'workspace_id') !== core.proposal.workspaceId ||
          rowString(row, 'capability_id') !== core.proposal.capabilityId ||
          rowString(row, 'principal_kind') !==
            core.proposal.principal.kind ||
          rowString(row, 'principal_id') !==
            core.proposal.principal.principalId ||
          rowString(row, 'verdict') !== core.decision.verdict ||
          rowString(row, 'outcome') !== core.receipt.outcome ||
          rowString(row, 'created_at') !== core.receipt.completedAt
        ) {
          fail(`gate receipt ${String(sequence)} index mismatch`);
        }
        this.#verifyPromotionReceiptEvents(core, sequence);
      }
      const consumptionRows = this.#database
        .prepare(
          `SELECT consumption_sequence, proposal_id, workspace_id,
                  capability_id, consumed_at, consumption_digest
           FROM rate_limit_consumptions ORDER BY consumption_sequence`,
        )
        .all() as SQLiteRow[];
      let expectedConsumptionSequence = 1;
      for (const row of consumptionRows) {
        const sequence = rowNumber(row, 'consumption_sequence');
        if (sequence !== expectedConsumptionSequence) {
          fail(
            `rate-limit consumption sequence gap at ${String(expectedConsumptionSequence)}`,
          );
        }
        expectedConsumptionSequence += 1;
        const canonical = {
          proposalId: rowString(row, 'proposal_id'),
          workspaceId: rowString(row, 'workspace_id'),
          capabilityId: rowString(row, 'capability_id'),
          consumedAt: rowString(row, 'consumed_at'),
        };
        CanonicalTimestampSchema.parse(canonical.consumedAt);
        WorkspaceIdSchema.parse(canonical.workspaceId);
        if (
          sha256CanonicalJson(canonical) !==
          rowString(row, 'consumption_digest')
        ) {
          fail(`rate-limit consumption ${String(sequence)} digest mismatch`);
        }
        const pairedGate = this.#database
          .prepare(
            `SELECT workspace_id, capability_id, outcome
             FROM gate_receipts WHERE proposal_id = ?
               AND outcome IN ('simulated', 'executed', 'confirmed_executed')`,
          )
          .get(canonical.proposalId) as SQLiteRow | undefined;
        if (
          pairedGate === undefined ||
          rowString(pairedGate, 'workspace_id') !== canonical.workspaceId ||
          rowString(pairedGate, 'capability_id') !== canonical.capabilityId
        ) {
          fail(
            `rate-limit consumption ${String(sequence)} lacks its successful gate receipt`,
          );
        }
      }
      const simulationRows = this.#database
        .prepare(
          `SELECT simulation_sequence, simulation_id, request_id, proposal_id,
                  workspace_id, provider, principal_kind, principal_id,
                  brief_sha256, interaction_id, record_json, record_digest,
                  created_at
           FROM simulation_records ORDER BY simulation_sequence`,
        )
        .all() as SQLiteRow[];
      let expectedSimulationSequence = 1;
      for (const row of simulationRows) {
        const sequence = rowNumber(row, 'simulation_sequence');
        if (sequence !== expectedSimulationSequence) {
          fail(
            `simulation record sequence gap at ${String(expectedSimulationSequence)}`,
          );
        }
        expectedSimulationSequence += 1;
        const recordJson = jsonObject(
          rowString(row, 'record_json'),
          `simulation record ${String(sequence)}`,
        );
        if (
          sha256CanonicalJson(recordJson) !== rowString(row, 'record_digest')
        ) {
          fail(`simulation record ${String(sequence)} digest mismatch`);
        }
        const record = SimulationRecordSchema.parse(recordJson);
        if (
          rowString(row, 'simulation_id') !== record.simulationId ||
          rowString(row, 'request_id') !== record.requestId ||
          rowString(row, 'proposal_id') !== record.proposalId ||
          rowString(row, 'workspace_id') !== record.workspaceId ||
          rowString(row, 'provider') !== record.provider ||
          rowString(row, 'principal_kind') !== record.principal.kind ||
          rowString(row, 'principal_id') !== record.principal.principalId ||
          rowString(row, 'brief_sha256') !== sha256CanonicalJson(record.brief) ||
          rowString(row, 'created_at') !== record.createdAt
        ) {
          fail(`simulation record ${String(sequence)} index mismatch`);
        }
        const pairedGate = this.#database
          .prepare(
            `SELECT 1 AS found FROM gate_receipts
             WHERE proposal_id = ?
               AND outcome IN ('simulated', 'executed', 'confirmed_executed')`,
          )
          .get(record.proposalId);
        if (pairedGate === undefined) {
          fail(
            `simulation record ${record.simulationId} lacks its dispatching gate receipt`,
          );
        }
        const interactionColumn = row['interaction_id'];
        if ((interactionColumn ?? null) !== record.interactionId) {
          fail(`simulation record ${record.simulationId} interaction index mismatch`);
        }
        if (record.interactionId !== null) {
          const pairedAudit = this.#database
            .prepare(
              `SELECT 1 AS found FROM mind_audit_events
               WHERE interaction_id = ? AND phase = 'COMPLETED'
                 AND task = 'creation'`,
            )
            .get(record.interactionId);
          if (pairedAudit === undefined) {
            fail(
              `live simulation ${record.simulationId} lacks its creation completion audit`,
            );
          }
        }
      }
      const bindingRows = this.#database
        .prepare(
          `SELECT binding_sequence, binding_id, workspace_id, mind_id,
                  operator_user_id, binding_version, record_json,
                  record_digest, created_at
           FROM minds_principal_bindings ORDER BY binding_sequence`,
        )
        .all() as SQLiteRow[];
      let expectedBindingSequence = 1;
      const latestBindingBySeat = new Map<
        string,
        { readonly version: number; readonly bindingId: string }
      >();
      for (const row of bindingRows) {
        const sequence = rowNumber(row, 'binding_sequence');
        if (sequence !== expectedBindingSequence) {
          fail(
            `minds principal binding sequence gap at ${String(expectedBindingSequence)}`,
          );
        }
        expectedBindingSequence += 1;
        const recordJson = jsonObject(
          rowString(row, 'record_json'),
          `minds principal binding ${String(sequence)}`,
        );
        if (
          sha256CanonicalJson(recordJson) !== rowString(row, 'record_digest')
        ) {
          fail(`minds principal binding ${String(sequence)} digest mismatch`);
        }
        const record = MindsPrincipalBindingSchema.parse(recordJson);
        if (
          rowString(row, 'binding_id') !== record.bindingId ||
          rowString(row, 'workspace_id') !== record.workspaceId ||
          rowString(row, 'mind_id') !== record.mindId ||
          rowString(row, 'operator_user_id') !== record.operatorUserId ||
          rowNumber(row, 'binding_version') !== record.bindingVersion ||
          rowString(row, 'created_at') !== record.boundAt
        ) {
          fail(`minds principal binding ${String(sequence)} index mismatch`);
        }
        const seat = `${record.workspaceId}|${record.mindId}`;
        const previous = latestBindingBySeat.get(seat) ?? null;
        const expectedVersion = previous === null ? 1 : previous.version + 1;
        const expectedSupersedes =
          previous === null ? null : previous.bindingId;
        if (
          record.bindingVersion !== expectedVersion ||
          record.supersedesBindingId !== expectedSupersedes
        ) {
          fail(
            `minds principal binding ${String(sequence)} breaks its seat's supersession chain`,
          );
        }
        latestBindingBySeat.set(seat, {
          version: record.bindingVersion,
          bindingId: record.bindingId,
        });
      }
      const creationCompletions = this.#database
        .prepare(
          `SELECT interaction_id FROM mind_audit_events
           WHERE phase = 'COMPLETED' AND task = 'creation'
           ORDER BY audit_sequence`,
        )
        .all() as SQLiteRow[];
      for (const row of creationCompletions) {
        const pairedRecord = this.#database
          .prepare(
            'SELECT 1 AS found FROM simulation_records WHERE interaction_id = ?',
          )
          .get(rowString(row, 'interaction_id'));
        if (pairedRecord === undefined) {
          fail(
            `creation completion ${rowString(row, 'interaction_id')} lacks its simulation record`,
          );
        }
      }
      const dispatchedSimulationReceipts = this.#database
        .prepare(
          `SELECT proposal_id FROM gate_receipts
           WHERE capability_id = 'simulation.continue'
             AND outcome IN ('simulated', 'executed', 'confirmed_executed')`,
        )
        .all() as SQLiteRow[];
      for (const row of dispatchedSimulationReceipts) {
        const pairedRecord = this.#database
          .prepare(
            'SELECT 1 AS found FROM simulation_records WHERE proposal_id = ?',
          )
          .get(rowString(row, 'proposal_id'));
        if (pairedRecord === undefined) {
          fail(
            `dispatched simulation receipt ${rowString(row, 'proposal_id')} lacks its simulation record`,
          );
        }
      }
      let expectedAttentionSequence = 1;
      for (const row of this.#database
        .prepare(
          `SELECT attention_sequence, attention_event_id, workspace_id,
                  card_id, event_kind, rule_id, rule_version, proposal_id,
                  payload_json, payload_digest, created_at
           FROM attention_events ORDER BY attention_sequence`,
        )
        .all() as SQLiteRow[]) {
        const sequence = rowNumber(row, 'attention_sequence');
        if (sequence !== expectedAttentionSequence) {
          fail(`attention event sequence gap at ${String(expectedAttentionSequence)}`);
        }
        expectedAttentionSequence += 1;
        const payload = jsonObject(
          rowString(row, 'payload_json'),
          `attention event ${String(sequence)}`,
        );
        if (
          sha256CanonicalJson(payload) !== rowString(row, 'payload_digest')
        ) {
          fail(`attention event ${String(sequence)} digest mismatch`);
        }
        const event = AttentionLifecycleEventSchema.parse(payload);
        if (
          rowString(row, 'attention_event_id') !== event.attentionEventId ||
          rowString(row, 'workspace_id') !== event.workspaceId ||
          rowString(row, 'card_id') !== event.cardId ||
          rowString(row, 'event_kind') !== event.kind ||
          (row['rule_id'] ?? null) !== (event.card?.ruleId ?? null) ||
          (row['rule_version'] ?? null) !== (event.card?.ruleVersion ?? null) ||
          (row['proposal_id'] ?? null) !== event.proposalId ||
          rowString(row, 'created_at') !== event.occurredAt
        ) {
          fail(`attention event ${String(sequence)} index mismatch`);
        }
        // An emission claims it travelled the gate; the receipt must exist.
        if (event.kind === 'emitted') {
          if (event.proposalId === null) {
            fail(
              `attention emission ${event.attentionEventId} carries no proposal id`,
            );
          }
          const pairedReceipt = this.#database
            .prepare(
              `SELECT 1 AS found FROM gate_receipts
               WHERE proposal_id = ? AND capability_id = 'attention.emit'
                 AND outcome IN ('executed', 'confirmed_executed')`,
            )
            .get(event.proposalId);
          if (pairedReceipt === undefined) {
            fail(
              `attention emission ${event.attentionEventId} lacks its gate receipt`,
            );
          }
        }
      }
    } catch (error) {
      issues.push(
        `event authority verification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return issues;
  }

  #verifyPromotionReceiptEvents(
    core: Omit<ParsedGateReceiptBundle, 'executionInput'>,
    receiptSequence: number,
  ): void {
    if (core.proposal.capabilityId !== 'simulation.promote') return;
    if (core.receipt.outcome !== 'confirmed_executed') return;

    const detailMatch = /^(replayed promotion|promoted) (mem_[0-9a-f-]+)$/u.exec(
      core.receipt.detail ?? '',
    );
    if (detailMatch === null) {
      return fail(
        `simulation promotion receipt ${String(receiptSequence)} does not identify its result`,
      );
    }
    const memoryId = MemoryIdSchema.parse(detailMatch[2]);
    const eventIds = core.receipt.eventIds;
    if (eventIds.length === 0) {
      if (detailMatch[1] !== 'replayed promotion') {
        fail(
          `simulation promotion receipt ${String(receiptSequence)} claims no authority events without being a replay`,
        );
      }
      const proposedRows = this.#database
        .prepare(
          `SELECT payload_json FROM memory_events
           WHERE workspace_id = ? AND event_type = 'MEMORY_PROPOSED'
           ORDER BY sequence`,
        )
        .all(core.proposal.workspaceId) as SQLiteRow[];
      const found = proposedRows.some((row) => {
        const payload = parseDomainEventPayload(
          'MEMORY_PROPOSED',
          jsonObject(
            rowString(row, 'payload_json'),
            `promotion replay receipt ${String(receiptSequence)}`,
          ),
        ) as unknown as { memory: { memoryId: string } };
        return payload.memory.memoryId === memoryId;
      });
      if (!found) {
        fail(
          `simulation promotion replay ${String(receiptSequence)} names an absent memory`,
        );
      }
      return;
    }

    if (detailMatch[1] !== 'promoted' || eventIds.length !== 4) {
      fail(
        `simulation promotion receipt ${String(receiptSequence)} does not name the exact four-event authority transition`,
      );
    }
    const expectedTypes: readonly MemoryDomainEventType[] = [
      'SOURCE_CAPTURED',
      'MEMORY_PROPOSED',
      'EVIDENCE_BOUND',
      'MEMORY_SUBMITTED_FOR_REVIEW',
    ];
    let previousSequence: number | null = null;
    for (const [index, eventId] of eventIds.entries()) {
      const row = this.#database
        .prepare(
          `SELECT workspace_id, sequence, event_type, payload_json
           FROM memory_events WHERE event_id = ?`,
        )
        .get(eventId) as SQLiteRow | undefined;
      if (
        row === undefined ||
        rowString(row, 'workspace_id') !== core.proposal.workspaceId ||
        rowString(row, 'event_type') !== expectedTypes[index]
      ) {
        return fail(
          `simulation promotion receipt ${String(receiptSequence)} event batch mismatch`,
        );
      }
      const sequence = rowNumber(row, 'sequence');
      if (previousSequence !== null && sequence !== previousSequence + 1) {
        fail(
          `simulation promotion receipt ${String(receiptSequence)} event batch is not contiguous`,
        );
      }
      previousSequence = sequence;
      if (expectedTypes[index] === 'MEMORY_PROPOSED') {
        const payload = parseDomainEventPayload(
          'MEMORY_PROPOSED',
          jsonObject(
            rowString(row, 'payload_json'),
            `promotion receipt ${String(receiptSequence)}`,
          ),
        ) as unknown as { memory: { memoryId: string } };
        if (payload.memory.memoryId !== memoryId) {
          fail(
            `simulation promotion receipt ${String(receiptSequence)} names the wrong memory`,
          );
        }
      }
    }
  }

  #validateActor(
    eventType: MemoryDomainEventType,
    actorId: string,
    payload: JsonValue,
  ): void {
    PrincipalIdSchema.parse(actorId);
    const payloadRecord = payload as Record<string, unknown>;
    if (eventType === 'SOURCE_CAPTURED') {
      const expectedActor = (
        payloadRecord['source'] as { authorId: string }
      ).authorId;
      if (expectedActor !== actorId) {
        fail('SOURCE_CAPTURED actor does not match source author');
      }
      return;
    }
    if (HUMAN_EVENT_TYPES.has(eventType)) {
      UserIdSchema.parse(actorId);
      let expectedActor: string;
      if (
        eventType === 'MEMORY_APPROVED' ||
        eventType === 'MEMORY_REJECTED' ||
        eventType === 'MEMORY_RETRACTED'
      ) {
        expectedActor = (
          payloadRecord['decision'] as { decidedBy: string }
        ).decidedBy;
      } else if (eventType === 'CONFLICT_RESOLVED') {
        const conflicts = payloadRecord['conflicts'] as {
          resolvedBy: string | null;
        }[];
        if (conflicts.some((conflict) => conflict.resolvedBy !== actorId)) {
          fail('CONFLICT_RESOLVED actor does not match every resolved conflict');
        }
        expectedActor = actorId;
      } else if (eventType === 'HUMAN_SELECTION') {
        expectedActor = payloadRecord['selectedBy'] as string;
      } else {
        expectedActor = payloadRecord['completedBy'] as string;
      }
      if (expectedActor !== actorId) {
        fail(`${eventType} actor does not match its human decision`);
      }
      return;
    }
    ServiceIdSchema.parse(actorId);
  }

  #parseAppendDomainEventInput(
    rawInput: AppendDomainEventInput,
  ): ParsedAppendDomainEventInput {
    const workspaceId = WorkspaceIdSchema.parse(rawInput.workspaceId);
    const eventId = EventIdSchema.parse(rawInput.eventId);
    const operationId = OperationIdSchema.parse(rawInput.operationId);
    const actorId = PrincipalIdSchema.parse(rawInput.actorId);
    const eventType = MemoryDomainEventTypeSchema.parse(rawInput.eventType);
    const createdAt = CanonicalTimestampSchema.parse(rawInput.createdAt);
    const payload = parseDomainEventPayload(eventType, rawInput.payload);
    if (payloadWorkspaceId(eventType, payload) !== workspaceId) {
      fail('domain event payload crosses workspace boundary');
    }
    this.#validateActor(eventType, actorId, payload);
    return {
      workspaceId,
      eventId,
      operationId,
      actorId,
      eventType,
      createdAt,
      payload,
    };
  }

  appendDomainEvent(rawInput: AppendDomainEventInput): AppendResult {
    this.#assertWritable();
    const input = this.#parseAppendDomainEventInput(rawInput);
    return this.#transaction(() => {
      const result = this.#appendDomainEventInTransaction(input);
      this.#assertConflictAdmissionInvariant([input.workspaceId]);
      return result;
    });
  }

  appendDomainEvents(
    rawInputs: readonly AppendDomainEventInput[],
  ): readonly AppendResult[] {
    this.#assertWritable();
    if (rawInputs.length < 1 || rawInputs.length > 256) {
      fail('domain event batch must contain 1 to 256 events');
    }
    const inputs = rawInputs.map((input) =>
      this.#parseAppendDomainEventInput(input),
    );
    return cloneAndFreezeJson(
      this.#transaction(() => {
        const results = inputs.map((input) =>
          this.#appendDomainEventInTransaction(input),
        );
        this.#assertConflictAdmissionInvariant(
          inputs.map((input) => input.workspaceId),
        );
        return results;
      }),
    );
  }

  /**
   * Atomically lands an authority mutation and the gate trail that authorised
   * it. This is used by simulation promotion so neither a crash nor a racing
   * writer can leave promoted memory events without their execution receipt.
   */
  commitDomainEventsWithGateReceipt(input: {
    readonly events: readonly AppendDomainEventInput[];
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly receipt: ExecutionReceipt;
    readonly executionInput: JsonValue;
  }): readonly AppendResult[] {
    this.#assertWritable();
    if (input.events.length < 1 || input.events.length > 256) {
      fail('gated domain event batch must contain 1 to 256 events');
    }
    const events = input.events.map((event) =>
      this.#parseAppendDomainEventInput(event),
    );
    const bundle = parseGateReceiptBundle(input);
    if (
      !events.every(
        (event) => event.workspaceId === bundle.proposal.workspaceId,
      )
    ) {
      fail('gated domain event batch crosses the proposal workspace');
    }
    if (
      bundle.receipt.eventIds.length !== events.length ||
      bundle.receipt.eventIds.some(
        (eventId, index) => eventId !== events[index]?.eventId,
      )
    ) {
      fail('gate receipt does not name the exact ordered domain event batch');
    }
    if (
      bundle.receipt.outcome !== 'executed' &&
      bundle.receipt.outcome !== 'confirmed_executed'
    ) {
      fail('authority events require a successful gate receipt outcome');
    }
    return cloneAndFreezeJson(
      this.#transaction(() => {
        const results = events.map((event) =>
          this.#appendDomainEventInTransaction(event),
        );
        this.#assertConflictAdmissionInvariant(
          events.map((event) => event.workspaceId),
        );
        this.#insertGateReceiptInTransaction(bundle);
        return results;
      }),
    );
  }

  /**
   * Atomically runs an already-admitted local authority mutation and appends
   * the receipt built from the exact event batch it produced. The callback is
   * intentionally synchronous and may only use this store; nested store
   * transactions become savepoints, while the outer transaction owns the
   * durable commit and journal-anchor advance.
   */
  commitAuthorityMutationWithGateReceipt<T>(input: {
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly executionInput: JsonValue;
    readonly execute: () => T;
    readonly buildReceipt: (
      eventIds: readonly string[],
    ) => ExecutionReceipt;
  }): {
    readonly result: T;
    readonly receipt: ExecutionReceipt;
    readonly eventIds: readonly string[];
  } {
    this.#assertWritable();
    const proposal = ProposalEnvelopeSchema.parse(input.proposal);
    const decision = PolicyDecisionSchema.parse(input.decision);
    const executionInput = cloneAndFreezeJson(input.executionInput) as JsonValue;
    return this.#transaction(() => {
      const beforeRow = this.#database
        .prepare(
          'SELECT COALESCE(MAX(global_sequence), 0) AS global_sequence FROM memory_events',
        )
        .get() as SQLiteRow;
      const beforeGlobalSequence = rowNumber(beforeRow, 'global_sequence');
      const result = input.execute();
      const eventRows = this.#database
        .prepare(
          `SELECT workspace_id, event_id FROM memory_events
           WHERE global_sequence > ? ORDER BY global_sequence`,
        )
        .all(beforeGlobalSequence) as SQLiteRow[];
      if (eventRows.length === 0) {
        fail('successful authority gate dispatch produced no domain event');
      }
      if (
        eventRows.some(
          (row) => rowString(row, 'workspace_id') !== proposal.workspaceId,
        )
      ) {
        fail('authority gate dispatch mutated outside its proposal workspace');
      }
      const eventIds = eventRows.map((row) => rowString(row, 'event_id'));
      const receipt = ExecutionReceiptSchema.parse(
        input.buildReceipt(Object.freeze([...eventIds])),
      );
      const bundle = parseGateReceiptBundle({
        proposal,
        decision,
        receipt,
        executionInput,
      });
      if (
        bundle.receipt.eventIds.length !== eventIds.length ||
        bundle.receipt.eventIds.some(
          (eventId, index) => eventId !== eventIds[index],
        )
      ) {
        fail('gate receipt does not name the exact authority event batch');
      }
      if (
        bundle.receipt.outcome !== 'executed' &&
        bundle.receipt.outcome !== 'confirmed_executed'
      ) {
        fail('authority mutation requires a successful gate receipt outcome');
      }
      this.#insertGateReceiptInTransaction(bundle);
      return Object.freeze({
        result,
        receipt: bundle.receipt,
        eventIds: Object.freeze([...eventIds]),
      });
    });
  }

  /**
   * Runs a synchronous planner inside one BEGIN IMMEDIATE transaction so the
   * planner can read committed authority state (memories, conflicts, sources)
   * and append the events it derives without any admission race in between.
   * Used for approval conflict admission and conflict resolution, where the
   * decision must be taken against the same snapshot it is committed into.
   */
  planDomainEvents(
    planner: (view: DomainEventPlanningView) => readonly AppendDomainEventInput[],
  ): readonly AppendResult[] {
    this.#assertWritable();
    return cloneAndFreezeJson(
      this.#transaction(() => {
        const view: DomainEventPlanningView = {
          getMemory: (memoryId) =>
            cloneAndFreezeJson(
              this.#memoryById(MemoryIdSchema.parse(memoryId)),
            ),
          getSource: (sourceEventId) =>
            cloneAndFreezeJson(
              this.#sourceById(SourceEventIdSchema.parse(sourceEventId)),
            ),
          listActiveMemoriesByConflictKey: (workspaceId, conflictKey) =>
            this.#activeMemoriesByConflictKey(
              WorkspaceIdSchema.parse(workspaceId),
              ConflictKeySchema.parse(conflictKey),
            ),
          listUnresolvedConflictsForMemory: (memoryId) =>
            this.#conflictsForProposedMemory(
              MemoryIdSchema.parse(memoryId),
              'unresolved',
            ),
        };
        const rawEvents = planner(view);
        if (
          !Array.isArray(rawEvents) ||
          rawEvents.length < 1 ||
          rawEvents.length > 256
        ) {
          fail('planned domain event batch must contain 1 to 256 events');
        }
        const inputs = rawEvents.map((input) =>
          this.#parseAppendDomainEventInput(input),
        );
        const results = inputs.map((input) =>
          this.#appendDomainEventInTransaction(input),
        );
        this.#assertConflictAdmissionInvariant(
          inputs.map((input) => input.workspaceId),
        );
        return results;
      }),
    );
  }

  #activeMemoriesByConflictKey(
    workspaceId: string,
    conflictKey: string,
  ): readonly MemoryRecord[] {
    const rows = this.#database
      .prepare(
        `SELECT record_json FROM memory_current
         WHERE workspace_id = ? AND conflict_key = ? AND status = 'active'
         ORDER BY memory_id`,
      )
      .all(workspaceId, conflictKey) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        MemoryRecordSchema.parse(
          jsonObject(rowString(row, 'record_json'), 'memory projection'),
        ),
      ),
    );
  }

  #conflictsForProposedMemory(
    memoryId: string,
    status: 'unresolved' | 'resolved' | null,
  ): readonly MemoryConflict[] {
    const rows = (
      status === null
        ? this.#database
            .prepare(
              `SELECT conflict_json FROM memory_conflicts
               WHERE proposed_memory_id = ? ORDER BY conflict_id`,
            )
            .all(memoryId)
        : this.#database
            .prepare(
              `SELECT conflict_json FROM memory_conflicts
               WHERE proposed_memory_id = ? AND status = ?
               ORDER BY conflict_id`,
            )
            .all(memoryId, status)
    ) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        MemoryConflictSchema.parse(
          jsonObject(rowString(row, 'conflict_json'), 'conflict projection'),
        ),
      ),
    );
  }

  /**
   * Invariant 9: no workspace may hold two active memories whose conflict
   * keys match, whose scopes overlap, and whose canonical claims differ.
   * Runs inside every append transaction so a planner or controller defect
   * rolls back instead of committing a contradictory authority state.
   */
  #assertConflictAdmissionInvariant(
    workspaceIds: readonly string[],
  ): void {
    for (const workspaceId of new Set(workspaceIds)) {
      const keyRows = this.#database
        .prepare(
          `SELECT conflict_key FROM memory_current
           WHERE workspace_id = ? AND status = 'active'
           GROUP BY conflict_key HAVING COUNT(*) > 1`,
        )
        .all(workspaceId) as SQLiteRow[];
      for (const keyRow of keyRows) {
        const actives = this.#activeMemoriesByConflictKey(
          workspaceId,
          rowString(keyRow, 'conflict_key'),
        );
        for (let left = 0; left < actives.length; left += 1) {
          for (let right = left + 1; right < actives.length; right += 1) {
            const a = actives[left]!;
            const b = actives[right]!;
            if (
              scopesOverlap(a.scopePath, b.scopePath) &&
              a.canonicalClaim !== b.canonicalClaim
            ) {
              fail(
                `conflict admission invariant violated: active memories ${a.memoryId} and ${b.memoryId} contradict on ${a.conflictKey}`,
              );
            }
          }
        }
      }
    }
  }

  #appendDomainEventInTransaction(
    input: ParsedAppendDomainEventInput,
  ): AppendResult {
    const {
      workspaceId,
      eventId,
      operationId,
      actorId,
      eventType,
      createdAt,
      payload,
    } = input;
    const priorOperationRow = this.#database
      .prepare(
        `SELECT
           global_sequence, workspace_id, sequence, schema_version, event_id,
           operation_id, actor_id, event_type, created_at, payload_json,
           payload_digest, previous_digest, digest
         FROM memory_events WHERE operation_id = ?`,
      )
      .get(operationId) as SQLiteRow | undefined;
    if (priorOperationRow !== undefined) {
      const prior = rowToJournalEvent(priorOperationRow);
      if (
        prior.stream_id !== workspaceId ||
        prior.event_id !== eventId ||
        prior.actor_id !== actorId ||
        prior.event_type !== eventType ||
        prior.created_at !== createdAt ||
        prior.payload_digest !== sha256CanonicalJson(payload)
      ) {
        fail(`operation_id ${operationId} conflicts with an existing event`);
      }
      return cloneAndFreezeJson({
        disposition: 'no_effect_prior_result' as const,
        event: prior,
      });
    }
    const priorEventId = this.#database
      .prepare('SELECT 1 AS found FROM memory_events WHERE event_id = ?')
      .get(eventId);
    if (priorEventId !== undefined) {
      fail(`event_id ${eventId} conflicts with an existing event`);
    }
    const previousRow = this.#database
      .prepare(
        `SELECT sequence, digest FROM memory_events
         WHERE workspace_id = ? ORDER BY sequence DESC LIMIT 1`,
      )
      .get(workspaceId) as SQLiteRow | undefined;
    const sequence =
      previousRow === undefined ? 1 : rowNumber(previousRow, 'sequence') + 1;
    const previousDigest =
      previousRow === undefined
        ? GENESIS_DIGEST
        : (rowString(previousRow, 'digest') as Sha256Digest);
    const event = createJournalEvent(
      workspaceId,
      sequence,
      previousDigest,
      {
        event_id: eventId,
        operation_id: operationId,
        actor_id: actorId,
        event_type: eventType,
        created_at: createdAt,
        payload,
      },
    );

    this.#database
      .prepare(
        `INSERT INTO memory_events (
           workspace_id, sequence, schema_version, event_id, operation_id,
           actor_id, event_type, created_at, payload_json, payload_digest,
           previous_digest, digest
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.stream_id,
        event.sequence,
        event.schema_version,
        event.event_id,
        event.operation_id,
        event.actor_id,
        event.event_type,
        event.created_at,
        canonicalJson(event.payload),
        event.payload_digest,
        event.previous_digest,
        event.digest,
      );
    this.#applyProjection(event);
    return cloneAndFreezeJson({
      disposition: 'appended' as const,
      event,
    });
  }

  #sourceById(sourceEventId: string): SourceEvent | null {
    const sourceRow = this.#database
      .prepare(
        `SELECT
           source_event_id, workspace_id, source_type, author_id, raw_text,
           raw_text_sha256, occurred_at, created_at
         FROM source_events WHERE source_event_id = ?`,
      )
      .get(sourceEventId) as SQLiteRow | undefined;
    if (sourceRow === undefined) return null;
    return SourceEventSchema.parse({
      protocol: 'continuum.source-event.v1',
      sourceEventId: rowString(sourceRow, 'source_event_id'),
      workspaceId: rowString(sourceRow, 'workspace_id'),
      sourceType: rowString(sourceRow, 'source_type'),
      authorId: rowString(sourceRow, 'author_id'),
      rawText: rowString(sourceRow, 'raw_text'),
      rawTextSha256: rowString(sourceRow, 'raw_text_sha256'),
      occurredAt: rowString(sourceRow, 'occurred_at'),
      createdAt: rowString(sourceRow, 'created_at'),
    });
  }

  #memoryById(memoryId: string): MemoryRecord | null {
    const row = this.#database
      .prepare('SELECT record_json FROM memory_current WHERE memory_id = ?')
      .get(memoryId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return MemoryRecordSchema.parse(
      jsonObject(rowString(row, 'record_json'), `memory ${memoryId}`),
    );
  }

  #parseMindsAuditInput(rawInput: AppendMindsAuditInput): ParsedMindsAuditInput {
    const interactionId = InteractionIdSchema.parse(rawInput.interactionId);
    const phase = rawInput.phase;
    if (!['STARTED', 'COMPLETED', 'FAILED', 'REJECTED'].includes(phase)) {
      fail('Minds audit phase is unsupported');
    }
    const task = rawInput.task;
    if (
      ![
        'capture',
        'conversation',
        'creation',
        'explanation',
        'followup',
        'probe',
      ].includes(task)
    ) {
      fail('Minds audit task is unsupported');
    }
    const workspaceId = WorkspaceIdSchema.parse(rawInput.workspaceId);
    const replyFingerprint =
      rawInput.replyFingerprint === null
        ? null
        : Sha256DigestSchema.parse(rawInput.replyFingerprint);
    if ((phase === 'COMPLETED') !== (replyFingerprint !== null)) {
      fail('completed Minds audit must exclusively carry a reply fingerprint');
    }
    const createdAt = CanonicalTimestampSchema.parse(rawInput.createdAt);
    const record = cloneAndFreezeJson(rawInput.record) as JsonValue;
    if (record === null || typeof record !== 'object' || Array.isArray(record)) {
      fail('Minds audit record must be a JSON object');
    }
    const recordObject = record as Record<string, unknown>;
    if (
      recordObject['interactionId'] !== interactionId ||
      recordObject['phase'] !== phase ||
      recordObject['task'] !== task ||
      recordObject['workspaceId'] !== workspaceId ||
      recordObject['replyFingerprint'] !== replyFingerprint ||
      recordObject['occurredAt'] !== createdAt
    ) {
      fail('Minds audit index fields do not match its canonical record');
    }
    return {
      interactionId,
      phase,
      task,
      workspaceId,
      replyFingerprint,
      createdAt,
      record,
      recordDigest: sha256CanonicalJson(record),
    };
  }

  #appendMindsAuditInTransaction(
    parsed: ParsedMindsAuditInput,
  ): AppendAuxiliaryResult {
    const prior = this.#database
      .prepare(
        `SELECT record_digest FROM mind_audit_events
         WHERE interaction_id = ? AND phase = ?`,
      )
      .get(parsed.interactionId, parsed.phase) as SQLiteRow | undefined;
    if (prior !== undefined) {
      if (rowString(prior, 'record_digest') !== parsed.recordDigest) {
        fail('Minds audit identity conflicts with a prior record');
      }
      return { disposition: 'no_effect_prior_result' as const };
    }
    if (parsed.replyFingerprint !== null && parsed.task !== 'conversation') {
      const duplicate = this.#database
        .prepare(
          `SELECT 1 AS found FROM mind_audit_events
           WHERE phase = 'COMPLETED' AND task = ? AND reply_fingerprint = ?`,
        )
        .get(parsed.task, parsed.replyFingerprint);
      if (duplicate !== undefined) return { disposition: 'duplicate' as const };
    }
    this.#database
      .prepare(
        `INSERT INTO mind_audit_events (
           interaction_id, phase, task, workspace_id, reply_fingerprint,
           record_json, record_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        parsed.interactionId,
        parsed.phase,
        parsed.task,
        parsed.workspaceId,
        parsed.replyFingerprint,
        canonicalJson(parsed.record),
        parsed.recordDigest,
        parsed.createdAt,
      );
    return { disposition: 'appended' as const };
  }

  appendMindsAuditRecord(
    rawInput: AppendMindsAuditInput,
  ): AppendAuxiliaryResult {
    this.#assertWritable();
    const parsed = this.#parseMindsAuditInput(rawInput);
    if (parsed.phase === 'COMPLETED' && parsed.task === 'capture') {
      fail(
        'capture completion audit must be committed atomically with its validated extraction via commitCaptureCompletion',
      );
    }
    if (parsed.phase === 'COMPLETED' && parsed.task === 'creation') {
      fail(
        'creation completion audit must be committed atomically with its simulation record via commitSimulationRecord',
      );
    }
    if (parsed.phase === 'COMPLETED' && parsed.task === 'conversation') {
      fail(
        'conversation completion audit must be committed atomically with its grounded receipt via commitGroundedCompletion',
      );
    }
    return this.#transaction(() => this.#appendMindsAuditInTransaction(parsed));
  }

  listMindsAuditRecords(workspaceId: string): readonly JsonValue[] {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    const rows = this.#database
      .prepare(
        `SELECT record_json FROM mind_audit_events
         WHERE workspace_id = ? ORDER BY audit_sequence`,
      )
      .all(parsedWorkspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        jsonObject(rowString(row, 'record_json'), 'Minds audit record'),
      ),
    );
  }

  #parseValidatedExtractionInput(
    rawInput: ValidatedExtractionInput,
  ): ParsedValidatedExtractionInput {
    const sourceEventId = SourceEventIdSchema.parse(rawInput.sourceEventId);
    const workspaceId = WorkspaceIdSchema.parse(rawInput.workspaceId);
    const replyFingerprint = Sha256DigestSchema.parse(
      rawInput.replyFingerprint,
    );
    const proposal = cloneAndFreezeJson(rawInput.proposal) as JsonValue;
    const receipt = cloneAndFreezeJson(rawInput.receipt) as JsonValue;
    const createdAt = CanonicalTimestampSchema.parse(rawInput.createdAt);
    if (
      proposal === null ||
      typeof proposal !== 'object' ||
      Array.isArray(proposal) ||
      receipt === null ||
      typeof receipt !== 'object' ||
      Array.isArray(receipt) ||
      (proposal as Record<string, unknown>)['sourceEventId'] !== sourceEventId ||
      (receipt as Record<string, unknown>)['replyFingerprint'] !==
        replyFingerprint ||
      (receipt as Record<string, unknown>)['completedAt'] !== createdAt
    ) {
      fail('validated extraction index fields do not match its JSON records');
    }
    return {
      sourceEventId,
      workspaceId,
      replyFingerprint,
      proposal,
      receipt,
      createdAt,
      proposalDigest: sha256CanonicalJson(proposal),
      receiptDigest: sha256CanonicalJson(receipt),
    };
  }

  #saveValidatedExtractionInTransaction(
    parsed: ParsedValidatedExtractionInput,
  ): AppendAuxiliaryResult {
    const source = this.#sourceById(parsed.sourceEventId);
    if (source === null || source.workspaceId !== parsed.workspaceId) {
      fail('validated extraction source is absent or crosses workspace');
    }
    const prior = this.#database
      .prepare(
        `SELECT workspace_id, reply_fingerprint, proposal_digest,
                receipt_digest, created_at
         FROM validated_extractions WHERE source_event_id = ?`,
      )
      .get(parsed.sourceEventId) as SQLiteRow | undefined;
    if (prior !== undefined) {
      if (
        rowString(prior, 'workspace_id') !== parsed.workspaceId ||
        rowString(prior, 'reply_fingerprint') !== parsed.replyFingerprint ||
        rowString(prior, 'proposal_digest') !== parsed.proposalDigest ||
        rowString(prior, 'receipt_digest') !== parsed.receiptDigest ||
        rowString(prior, 'created_at') !== parsed.createdAt
      ) {
        fail('validated extraction conflicts with a prior source result');
      }
      return { disposition: 'no_effect_prior_result' as const };
    }
    const duplicate = this.#database
      .prepare(
        'SELECT 1 AS found FROM validated_extractions WHERE reply_fingerprint = ?',
      )
      .get(parsed.replyFingerprint);
    if (duplicate !== undefined) return { disposition: 'duplicate' as const };
    this.#database
      .prepare(
        `INSERT INTO validated_extractions (
           source_event_id, workspace_id, reply_fingerprint, proposal_json,
           proposal_digest, receipt_json, receipt_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        parsed.sourceEventId,
        parsed.workspaceId,
        parsed.replyFingerprint,
        canonicalJson(parsed.proposal),
        parsed.proposalDigest,
        canonicalJson(parsed.receipt),
        parsed.receiptDigest,
        parsed.createdAt,
      );
    return { disposition: 'appended' as const };
  }

  /**
   * The Step 7.5 atomic handoff: a capture COMPLETED audit record and its
   * validated extraction commit in one transaction, so the authority can
   * never hold a recorded capture completion whose validated result is
   * missing. Enforced bidirectionally at every open by #verifyAuthority.
   */
  commitCaptureCompletion(
    rawInput: CommitCaptureCompletionInput,
  ): CommitCaptureCompletionResult {
    this.#assertWritable();
    const audit = this.#parseMindsAuditInput(rawInput.audit);
    const extraction = this.#parseValidatedExtractionInput(rawInput.extraction);
    if (audit.phase !== 'COMPLETED' || audit.task !== 'capture') {
      fail('capture completion commit requires a COMPLETED capture audit');
    }
    if (
      audit.replyFingerprint !== extraction.replyFingerprint ||
      audit.workspaceId !== extraction.workspaceId ||
      audit.createdAt !== extraction.createdAt
    ) {
      fail('capture completion audit and extraction are not the same result');
    }
    return this.#transaction(() => {
      const auditResult = this.#appendMindsAuditInTransaction(audit);
      if (auditResult.disposition === 'duplicate') {
        fail('Minds reply fingerprint was already recorded by another interaction');
      }
      const extractionResult = this.#saveValidatedExtractionInTransaction(
        extraction,
      );
      if (extractionResult.disposition === 'duplicate') {
        fail('Minds reply fingerprint was already used by another source');
      }
      return {
        disposition:
          extractionResult.disposition === 'appended'
            ? ('committed' as const)
            : ('already_committed' as const),
        auditDisposition: auditResult.disposition,
        extractionDisposition: extractionResult.disposition,
      };
    });
  }

  #parseGroundedArtifact(
    rawInput: GroundedReceiptArtifactInput,
  ): ParsedGroundedArtifact {
    const receipt = GroundedContextReceiptSchema.parse(rawInput.receipt);
    const answer = GroundedAnswerSchema.parse(rawInput.answer);
    const answerDigest = sha256CanonicalJson(
      cloneAndFreezeJson(answer) as JsonValue,
    );
    if (receipt.answerSha256 !== answerDigest) {
      fail('grounded receipt does not bind this answer');
    }
    if (receipt.contextNonce !== answer.contextNonce) {
      fail('grounded answer nonce does not match its receipt');
    }
    if (
      (receipt.answerOrigin === 'mind') !==
      (answer.usedMemoryIds.length > 0)
    ) {
      fail('grounded answer citations do not match the receipt origin');
    }
    return {
      receipt,
      answer,
      receiptDigest: sha256CanonicalJson(
        cloneAndFreezeJson(receipt) as JsonValue,
      ),
      answerDigest,
    };
  }

  #storedGroundedFromRow(row: SQLiteRow): StoredGroundedReceipt {
    return cloneAndFreezeJson({
      receiptSequence: rowNumber(row, 'receipt_sequence'),
      receipt: GroundedContextReceiptSchema.parse(
        jsonObject(rowString(row, 'receipt_json'), 'grounded receipt'),
      ),
      answer: GroundedAnswerSchema.parse(
        jsonObject(rowString(row, 'answer_json'), 'grounded answer'),
      ),
    }) as StoredGroundedReceipt;
  }

  #groundedRowByRequestId(requestId: string): SQLiteRow | undefined {
    return this.#database
      .prepare(
        `SELECT receipt_sequence, receipt_id, request_id, workspace_id,
                scope_path, question_sha256, context_sha256, interaction_id,
                reply_fingerprint, answer_origin, receipt_json, receipt_digest,
                answer_json, answer_digest, created_at
         FROM grounded_receipts WHERE request_id = ?`,
      )
      .get(requestId) as SQLiteRow | undefined;
  }

  #insertGroundedReceiptInTransaction(
    parsed: ParsedGroundedArtifact,
  ): GroundedCommitResult {
    const receipt = parsed.receipt;
    const prior = this.#groundedRowByRequestId(receipt.requestId);
    if (prior !== undefined) {
      if (
        rowString(prior, 'workspace_id') !== receipt.workspaceId ||
        rowString(prior, 'question_sha256') !== receipt.questionSha256 ||
        rowString(prior, 'scope_path') !== receipt.scopePath
      ) {
        fail(
          'grounded request identity drift: the request ID was already used with a different workspace, question, or scope',
        );
      }
      if (rowString(prior, 'receipt_digest') === parsed.receiptDigest) {
        return {
          disposition: 'already_committed' as const,
          stored: this.#storedGroundedFromRow(prior),
        };
      }
      return {
        disposition: 'superseded_by_prior' as const,
        stored: this.#storedGroundedFromRow(prior),
      };
    }
    const result = this.#database
      .prepare(
        `INSERT INTO grounded_receipts (
           receipt_id, request_id, workspace_id, scope_path, question_sha256,
           context_sha256, interaction_id, reply_fingerprint, answer_origin,
           receipt_json, receipt_digest, answer_json, answer_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        receipt.receiptId,
        receipt.requestId,
        receipt.workspaceId,
        receipt.scopePath,
        receipt.questionSha256,
        receipt.contextSha256,
        receipt.interactionId,
        receipt.replyFingerprint,
        receipt.answerOrigin,
        canonicalJson(parsed.receipt),
        parsed.receiptDigest,
        canonicalJson(parsed.answer),
        parsed.answerDigest,
        receipt.createdAt,
      );
    return {
      disposition: 'committed' as const,
      stored: cloneAndFreezeJson({
        receiptSequence: Number(result.lastInsertRowid),
        receipt: parsed.receipt,
        answer: parsed.answer,
      }) as StoredGroundedReceipt,
    };
  }

  /**
   * The grounded-recall sibling of commitCaptureCompletion: the conversation
   * COMPLETED audit and the grounded receipt commit in one transaction and are
   * verified as a pair (by interaction ID) at every open. A prior receipt for
   * the same request identity wins races: the fresh result is discarded and
   * the caller replays the stored answer.
   */
  commitGroundedCompletion(
    rawInput: CommitGroundedCompletionInput,
  ): GroundedCommitResult {
    this.#assertWritable();
    const audit = this.#parseMindsAuditInput(rawInput.audit);
    const parsed = this.#parseGroundedArtifact(rawInput.artifact);
    if (audit.phase !== 'COMPLETED' || audit.task !== 'conversation') {
      fail('grounded completion commit requires a COMPLETED conversation audit');
    }
    if (parsed.receipt.answerOrigin === 'local_abstention') {
      fail('a local abstention has no Minds completion to commit');
    }
    if (
      parsed.receipt.interactionId !== audit.interactionId ||
      parsed.receipt.replyFingerprint !== audit.replyFingerprint ||
      parsed.receipt.workspaceId !== audit.workspaceId ||
      parsed.receipt.createdAt !== audit.createdAt
    ) {
      fail('grounded completion audit and receipt are not the same result');
    }
    return this.#transaction(() => {
      const insert = this.#insertGroundedReceiptInTransaction(parsed);
      if (insert.disposition !== 'superseded_by_prior') {
        this.#appendMindsAuditInTransaction(audit);
      }
      return insert;
    });
  }

  /**
   * Persists the deterministic no-call abstention. The canonical answer is
   * recomputable from the request ID, which is what open-time verification
   * checks, so an abstention row cannot be used to hide a real egress.
   */
  saveLocalAbstentionReceipt(
    rawInput: GroundedReceiptArtifactInput,
  ): GroundedCommitResult {
    this.#assertWritable();
    const parsed = this.#parseGroundedArtifact(rawInput);
    if (parsed.receipt.answerOrigin !== 'local_abstention') {
      fail('only a local abstention may be saved without a Minds completion');
    }
    const canonical = buildLocalAbstentionAnswer(parsed.receipt.requestId);
    if (
      sha256CanonicalJson(cloneAndFreezeJson(canonical) as JsonValue) !==
      parsed.answerDigest
    ) {
      fail('local abstention answer is not the canonical abstention');
    }
    return this.#transaction(() =>
      this.#insertGroundedReceiptInTransaction(parsed),
    );
  }

  getGroundedReceiptByRequestId(
    requestId: string,
  ): StoredGroundedReceipt | null {
    this.#assertOpen();
    const row = this.#groundedRowByRequestId(RequestIdSchema.parse(requestId));
    return row === undefined ? null : this.#storedGroundedFromRow(row);
  }

  getWorkspaceJournalHead(workspaceId: string): WorkspaceJournalHead {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    const row = this.#database
      .prepare(
        `SELECT sequence, digest FROM memory_events
         WHERE workspace_id = ? ORDER BY sequence DESC LIMIT 1`,
      )
      .get(parsedWorkspaceId) as SQLiteRow | undefined;
    return cloneAndFreezeJson(
      row === undefined
        ? { sequence: 0, digest: GENESIS_DIGEST }
        : {
            sequence: rowNumber(row, 'sequence'),
            digest: rowString(row, 'digest'),
          },
    );
  }

  /**
   * One-transaction snapshot of everything grounded-context assembly needs,
   * so eligibility is computed against a single consistent state even when
   * other processes write concurrently.
   */
  readGroundedSnapshot(workspaceId: string): GroundedSnapshot {
    this.#assertOpen();
    if (this.#mode !== 'READ_WRITE') {
      fail('grounded snapshot requires a store with verified integrity');
    }
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    return cloneAndFreezeJson(
      this.#transaction(() => {
        const memories = this.#database
          .prepare(
            `SELECT record_json FROM memory_current
             WHERE workspace_id = ? ORDER BY memory_id`,
          )
          .all(parsedWorkspaceId)
          .map((row) =>
            MemoryRecordSchema.parse(
              jsonObject(
                rowString(row as SQLiteRow, 'record_json'),
                'memory projection',
              ),
            ),
          );
        const unresolvedConflicts = this.#database
          .prepare(
            `SELECT conflict_json FROM memory_conflicts
             WHERE workspace_id = ? AND status = 'unresolved'
             ORDER BY conflict_id`,
          )
          .all(parsedWorkspaceId)
          .map((row) =>
            MemoryConflictSchema.parse(
              jsonObject(
                rowString(row as SQLiteRow, 'conflict_json'),
                'conflict projection',
              ),
            ),
          );
        const evidenceByMemoryId: Record<string, readonly EvidenceBinding[]> =
          {};
        const sourcesById: Record<string, SourceEvent> = {};
        for (const memory of memories) {
          if (memory.status !== 'active') continue;
          const bindings = this.#database
            .prepare(
              `SELECT binding_json FROM memory_evidence
               WHERE memory_id = ?
               ORDER BY source_event_id, start_offset, end_offset`,
            )
            .all(memory.memoryId)
            .map((row) =>
              EvidenceBindingSchema.parse(
                jsonObject(
                  rowString(row as SQLiteRow, 'binding_json'),
                  'evidence projection',
                ),
              ),
            );
          evidenceByMemoryId[memory.memoryId] = bindings;
          for (const binding of bindings) {
            if (sourcesById[binding.sourceEventId] === undefined) {
              const source = this.#sourceById(binding.sourceEventId);
              if (source === null) {
                throw new Error(
                  `evidence source ${binding.sourceEventId} is absent`,
                );
              }
              sourcesById[binding.sourceEventId] = source;
            }
          }
        }
        const headRow = this.#database
          .prepare(
            `SELECT sequence, digest FROM memory_events
             WHERE workspace_id = ? ORDER BY sequence DESC LIMIT 1`,
          )
          .get(parsedWorkspaceId) as SQLiteRow | undefined;
        return {
          head:
            headRow === undefined
              ? { sequence: 0, digest: GENESIS_DIGEST }
              : {
                  sequence: rowNumber(headRow, 'sequence'),
                  digest: rowString(headRow, 'digest'),
                },
          memories,
          unresolvedConflicts,
          evidenceByMemoryId,
          sourcesById,
          integrityVerified: true,
        };
      }),
    ) as GroundedSnapshot;
  }

  listDanglingMindsInteractions(): readonly DanglingMindsInteraction[] {
    this.#assertOpen();
    const rows = this.#database
      .prepare(
        `SELECT interaction_id, task, workspace_id, created_at
         FROM mind_audit_events AS a
         WHERE phase = 'STARTED'
           AND NOT EXISTS (
             SELECT 1 FROM mind_audit_events AS b
             WHERE b.interaction_id = a.interaction_id
               AND b.phase != 'STARTED'
           )
         ORDER BY audit_sequence`,
      )
      .all() as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) => ({
        interactionId: rowString(row, 'interaction_id'),
        task: rowString(row, 'task'),
        workspaceId: rowString(row, 'workspace_id'),
        startedAt: rowString(row, 'created_at'),
      })),
    );
  }

  countCompletedAuditsSince(sinceIso: string): number {
    this.#assertOpen();
    const since = CanonicalTimestampSchema.parse(sinceIso);
    const row = this.#database
      .prepare(
        `SELECT COUNT(*) AS completed_count FROM mind_audit_events
         WHERE phase = 'COMPLETED' AND created_at >= ?`,
      )
      .get(since) as SQLiteRow;
    return rowNumber(row, 'completed_count');
  }

  getValidatedExtraction(
    sourceEventId: string,
  ): ValidatedExtractionRecord | null {
    this.#assertOpen();
    const parsedSourceEventId = SourceEventIdSchema.parse(sourceEventId);
    const row = this.#database
      .prepare(
        `SELECT workspace_id, reply_fingerprint, proposal_json,
                proposal_digest, receipt_json, receipt_digest, created_at
         FROM validated_extractions WHERE source_event_id = ?`,
      )
      .get(parsedSourceEventId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return cloneAndFreezeJson({
      sourceEventId: parsedSourceEventId,
      workspaceId: rowString(row, 'workspace_id'),
      replyFingerprint: rowString(row, 'reply_fingerprint'),
      proposal: jsonObject(
        rowString(row, 'proposal_json'),
        `validated extraction ${parsedSourceEventId} proposal`,
      ),
      proposalDigest: rowString(row, 'proposal_digest'),
      receipt: jsonObject(
        rowString(row, 'receipt_json'),
        `validated extraction ${parsedSourceEventId} receipt`,
      ),
      receiptDigest: rowString(row, 'receipt_digest'),
      createdAt: rowString(row, 'created_at'),
    });
  }

  #insertSource(source: SourceEvent, event: JournalEvent): void {
    verifySourceEventIntegrity(source);
    this.#database
      .prepare(
        `INSERT INTO source_events (
           source_event_id, workspace_id, source_type, author_id, raw_text,
           raw_text_sha256, occurred_at, created_at, last_event_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        source.sourceEventId,
        source.workspaceId,
        source.sourceType,
        source.authorId,
        source.rawText,
        source.rawTextSha256,
        source.occurredAt,
        source.createdAt,
        event.event_id,
      );
  }

  #insertMemory(
    memory: MemoryRecord,
    sourceEventId: string,
    event: JournalEvent,
  ): void {
    if (memory.status !== 'proposed' || memory.version !== 1) {
      fail('new memory projection must begin at proposed version 1');
    }
    const source = this.#sourceById(sourceEventId);
    if (source === null || source.workspaceId !== memory.workspaceId) {
      fail('memory proposal source is absent or crosses workspace boundary');
    }
    this.#database
      .prepare(
        `INSERT INTO memory_current (
           memory_id, workspace_id, proposal_source_event_id, type, status,
           conflict_key, scope_path, version, updated_at, record_json,
           last_event_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        memory.memoryId,
        memory.workspaceId,
        sourceEventId,
        memory.type,
        memory.status,
        memory.conflictKey,
        memory.scopePath,
        memory.version,
        memory.updatedAt,
        canonicalJson(memory),
        event.event_id,
      );
    this.#syncSearch(memory);
  }

  #updateMemory(memory: MemoryRecord, event: JournalEvent): void {
    const current = this.#memoryById(memory.memoryId);
    if (current === null) return fail('memory transition names an absent memory');
    if (current.workspaceId !== memory.workspaceId) {
      fail('memory transition crosses workspace boundary');
    }
    if (
      canonicalJson(immutableMemoryIdentity(current)) !==
      canonicalJson(immutableMemoryIdentity(memory))
    ) {
      fail('memory transition attempts to rewrite immutable content');
    }
    if (memory.version !== current.version + 1) {
      fail('memory transition version is not the next CAS value');
    }
    if (!allowedMemoryTransitions(current.status).includes(memory.status)) {
      fail(`illegal replay transition ${current.status} -> ${memory.status}`);
    }
    if (memory.updatedAt < current.updatedAt) {
      fail('memory transition time moved backwards');
    }
    const result = this.#database
      .prepare(
        `UPDATE memory_current
         SET status = ?, version = ?, updated_at = ?, record_json = ?,
             last_event_id = ?
         WHERE memory_id = ? AND workspace_id = ? AND version = ?`,
      )
      .run(
        memory.status,
        memory.version,
        memory.updatedAt,
        canonicalJson(memory),
        event.event_id,
        memory.memoryId,
        memory.workspaceId,
        current.version,
      );
    if (Number(result.changes) !== 1) fail('memory projection CAS failed');
    this.#syncSearch(memory);
  }

  #syncSearch(memory: MemoryRecord): void {
    this.#database
      .prepare('DELETE FROM memory_search WHERE memory_id = ?')
      .run(memory.memoryId);
    if (memory.status === 'active' && memory.epistemicMode === 'human_approved') {
      this.#database
        .prepare(
          `INSERT INTO memory_search (
             memory_id, workspace_id, subject, canonical_claim
           ) VALUES (?, ?, ?, ?)`,
        )
        .run(
          memory.memoryId,
          memory.workspaceId,
          memory.subject,
          memory.canonicalClaim,
        );
    }
  }

  #insertEvidence(
    binding: EvidenceBinding,
    memory: MemoryRecord,
    event: JournalEvent,
  ): void {
    const source = this.#sourceById(binding.sourceEventId);
    if (source === null) fail('evidence source is absent');
    verifyEvidenceBinding(source, memory, binding);
    this.#database
      .prepare(
        `INSERT INTO memory_evidence (
           memory_id, source_event_id, start_offset, end_offset, binding_json,
           last_event_id
         ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        binding.memoryId,
        binding.sourceEventId,
        binding.startOffset,
        binding.endOffset,
        canonicalJson(binding),
        event.event_id,
      );
  }

  #insertConflict(
    conflict: MemoryConflict,
    event: JournalEvent,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO memory_conflicts (
           conflict_id, workspace_id, existing_memory_id, proposed_memory_id,
           status, conflict_json, last_event_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        conflict.conflictId,
        conflict.workspaceId,
        conflict.existingMemoryId,
        conflict.proposedMemoryId,
        conflict.status,
        canonicalJson(conflict),
        event.event_id,
      );
  }

  #resolveConflict(conflict: MemoryConflict, event: JournalEvent): void {
    const result = this.#database
      .prepare(
        `UPDATE memory_conflicts
         SET status = ?, conflict_json = ?, last_event_id = ?
         WHERE conflict_id = ? AND workspace_id = ? AND status = 'unresolved'`,
      )
      .run(
        conflict.status,
        canonicalJson(conflict),
        event.event_id,
        conflict.conflictId,
        conflict.workspaceId,
      );
    if (Number(result.changes) !== 1) {
      fail('conflict resolution does not match one unresolved conflict');
    }
  }

  #applyProjection(event: JournalEvent): void {
    const eventType = MemoryDomainEventTypeSchema.parse(event.event_type);
    const payload = parseDomainEventPayload(eventType, event.payload) as Record<
      string,
      unknown
    >;
    if (payloadWorkspaceId(eventType, event.payload) !== event.stream_id) {
      fail('replayed event payload crosses workspace boundary');
    }
    this.#validateActor(eventType, event.actor_id, event.payload);
    const eventTime = event.created_at;
    if (eventType === 'SOURCE_CAPTURED') {
      if ((payload['source'] as { createdAt: string }).createdAt !== eventTime) {
        fail('source creation time does not match its event');
      }
    } else if (
      eventType === 'MEMORY_PROPOSED' ||
      eventType === 'EVIDENCE_BOUND' ||
      eventType === 'MEMORY_SUBMITTED_FOR_REVIEW' ||
      eventType === 'MEMORY_APPROVED' ||
      eventType === 'MEMORY_REJECTED' ||
      eventType === 'CONFLICT_DETECTED' ||
      eventType === 'MEMORY_SUPERSEDED' ||
      eventType === 'MEMORY_RETRACTED' ||
      eventType === 'MEMORY_EXPIRED'
    ) {
      if ((payload['memory'] as { updatedAt: string }).updatedAt !== eventTime) {
        fail('memory state time does not match its event');
      }
      if (
        eventType === 'MEMORY_PROPOSED' &&
        (payload['memory'] as { createdAt: string }).createdAt !== eventTime
      ) {
        fail('memory proposal creation time does not match its event');
      }
      if (
        (eventType === 'MEMORY_APPROVED' ||
          eventType === 'MEMORY_REJECTED' ||
          eventType === 'MEMORY_RETRACTED') &&
        (payload['decision'] as { decidedAt: string }).decidedAt !== eventTime
      ) {
        fail('human decision time does not match its event');
      }
      if (
        eventType === 'CONFLICT_DETECTED' &&
        (payload['conflicts'] as { detectedAt: string }[]).some(
          (conflict) => conflict.detectedAt !== eventTime,
        )
      ) {
        fail('conflict detection time does not match its event');
      }
    } else if (eventType === 'CONFLICT_RESOLVED') {
      if (
        (payload['conflicts'] as { resolvedAt: string | null }[]).some(
          (conflict) => conflict.resolvedAt !== eventTime,
        )
      ) {
        fail('conflict resolution time does not match its event');
      }
    } else if (eventType === 'HUMAN_SELECTION') {
      if (payload['selectedAt'] !== eventTime) {
        fail('human selection time does not match its event');
      }
    } else if (payload['completedAt'] !== eventTime) {
      fail('commitment completion time does not match its event');
    }

    switch (eventType) {
      case 'SOURCE_CAPTURED':
        this.#insertSource(
          SourceEventSchema.parse(payload['source']),
          event,
        );
        break;
      case 'MEMORY_PROPOSED':
        this.#insertMemory(
          MemoryRecordSchema.parse(payload['memory']),
          SourceEventIdSchema.parse(payload['sourceEventId']),
          event,
        );
        break;
      case 'EVIDENCE_BOUND': {
        const memory = MemoryRecordSchema.parse(payload['memory']);
        this.#updateMemory(memory, event);
        this.#insertEvidence(
          payload['binding'] as EvidenceBinding,
          memory,
          event,
        );
        break;
      }
      case 'CONFLICT_DETECTED': {
        const memory = MemoryRecordSchema.parse(payload['memory']);
        this.#updateMemory(memory, event);
        for (const conflict of payload['conflicts'] as unknown[]) {
          this.#insertConflict(MemoryConflictSchema.parse(conflict), event);
        }
        break;
      }
      case 'CONFLICT_RESOLVED':
        for (const conflict of payload['conflicts'] as unknown[]) {
          this.#resolveConflict(MemoryConflictSchema.parse(conflict), event);
        }
        break;
      case 'MEMORY_SUBMITTED_FOR_REVIEW':
      case 'MEMORY_APPROVED':
      case 'MEMORY_REJECTED':
      case 'MEMORY_SUPERSEDED':
      case 'MEMORY_RETRACTED':
      case 'MEMORY_EXPIRED':
        this.#updateMemory(
          MemoryRecordSchema.parse(payload['memory']),
          event,
        );
        break;
      case 'HUMAN_SELECTION':
      case 'COMMITMENT_COMPLETED':
        break;
    }
    this.#database
      .prepare(
        `INSERT INTO projection_heads (
           workspace_id, sequence, digest, rebuilt_at
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET
           sequence = excluded.sequence,
           digest = excluded.digest,
           rebuilt_at = excluded.rebuilt_at`,
      )
      .run(event.stream_id, event.sequence, event.digest, event.created_at);
  }

  rebuildProjections(): void {
    this.#assertWritable();
    this.#transaction(() => {
      this.#database.exec('DELETE FROM memory_evidence');
      this.#database.exec('DELETE FROM memory_conflicts');
      this.#database.exec('DELETE FROM memory_search');
      this.#database.exec('DELETE FROM memory_current');
      this.#database.exec('DELETE FROM source_events');
      this.#database.exec('DELETE FROM projection_heads');
      for (const row of this.#eventRows()) {
        this.#applyProjection(rowToJournalEvent(row));
      }
      this.#database.exec('DELETE FROM attention_items');
      for (const row of this.#attentionEventRows()) {
        this.#applyAttentionProjection(attentionEventFromRow(row));
      }
    });
  }

  readEvents(workspaceId: string): readonly JournalEvent[] {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    return cloneAndFreezeJson(
      this.#eventRows(
        'WHERE workspace_id = ?',
        [parsedWorkspaceId],
        'ORDER BY sequence',
      ).map(rowToJournalEvent),
    );
  }

  listMemories(workspaceId: string): readonly MemoryRecord[] {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    const rows = this.#database
      .prepare(
        `SELECT record_json FROM memory_current
         WHERE workspace_id = ? ORDER BY memory_id`,
      )
      .all(parsedWorkspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        MemoryRecordSchema.parse(
          jsonObject(rowString(row, 'record_json'), 'memory projection'),
        ),
      ),
    );
  }

  getSource(sourceEventId: string): SourceEvent | null {
    this.#assertOpen();
    return cloneAndFreezeJson(
      this.#sourceById(SourceEventIdSchema.parse(sourceEventId)),
    );
  }

  getMemory(memoryId: string): MemoryRecord | null {
    this.#assertOpen();
    return cloneAndFreezeJson(
      this.#memoryById(MemoryIdSchema.parse(memoryId)),
    );
  }

  getProposalSourceEvent(memoryId: string): SourceEvent | null {
    this.#assertOpen();
    const parsedMemoryId = MemoryIdSchema.parse(memoryId);
    const row = this.#database
      .prepare(
        `SELECT se.source_event_id, se.workspace_id, se.source_type,
                se.author_id, se.raw_text, se.raw_text_sha256,
                se.occurred_at, se.created_at
         FROM memory_current AS mc
         JOIN source_events AS se
           ON se.source_event_id = mc.proposal_source_event_id
         WHERE mc.memory_id = ?`,
      )
      .get(parsedMemoryId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return cloneAndFreezeJson(
      SourceEventSchema.parse({
        protocol: 'continuum.source-event.v1',
        sourceEventId: rowString(row, 'source_event_id'),
        workspaceId: rowString(row, 'workspace_id'),
        sourceType: rowString(row, 'source_type'),
        authorId: rowString(row, 'author_id'),
        rawText: rowString(row, 'raw_text'),
        rawTextSha256: rowString(row, 'raw_text_sha256'),
        occurredAt: rowString(row, 'occurred_at'),
        createdAt: rowString(row, 'created_at'),
      }),
    );
  }

  listMemoriesBySourceEvent(
    sourceEventId: string,
  ): readonly MemoryRecord[] {
    this.#assertOpen();
    const parsedSourceEventId = SourceEventIdSchema.parse(sourceEventId);
    const rows = this.#database
      .prepare(
        `SELECT record_json FROM memory_current
         WHERE proposal_source_event_id = ? ORDER BY memory_id`,
      )
      .all(parsedSourceEventId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        MemoryRecordSchema.parse(
          jsonObject(rowString(row, 'record_json'), 'memory projection'),
        ),
      ),
    );
  }

  listConflictsForProposedMemory(
    memoryId: string,
    status: 'unresolved' | 'resolved' | null = null,
  ): readonly MemoryConflict[] {
    this.#assertOpen();
    return this.#conflictsForProposedMemory(
      MemoryIdSchema.parse(memoryId),
      status,
    );
  }

  listConflicts(workspaceId: string): readonly MemoryConflict[] {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    const rows = this.#database
      .prepare(
        `SELECT conflict_json FROM memory_conflicts
         WHERE workspace_id = ? ORDER BY conflict_id`,
      )
      .all(parsedWorkspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        MemoryConflictSchema.parse(
          jsonObject(rowString(row, 'conflict_json'), 'conflict projection'),
        ),
      ),
    );
  }

  getEvidenceBindings(memoryId: string): readonly EvidenceBinding[] {
    this.#assertOpen();
    const parsedMemoryId = MemoryIdSchema.parse(memoryId);
    const rows = this.#database
      .prepare(
        `SELECT binding_json FROM memory_evidence
         WHERE memory_id = ?
         ORDER BY source_event_id, start_offset, end_offset`,
      )
      .all(parsedMemoryId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        EvidenceBindingSchema.parse(
          jsonObject(rowString(row, 'binding_json'), 'evidence projection'),
        ),
      ),
    );
  }

  searchMemories(
    workspaceId: string,
    query: string,
    limit = 20,
  ): readonly MemorySearchHit[] {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    const normalized = query.trim();
    if (normalized.length === 0 || normalized.length > 512) {
      fail('search query must contain 1 to 512 characters');
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      fail('search limit must be between 1 and 100');
    }
    const ftsQuery = `"${normalized.replaceAll('"', '""')}"`;
    const rows = this.#database
      .prepare(
        `SELECT mc.record_json, bm25(memory_search) AS rank
         FROM memory_search
         JOIN memory_current AS mc ON mc.memory_id = memory_search.memory_id
         WHERE memory_search MATCH ? AND memory_search.workspace_id = ?
         ORDER BY rank, mc.memory_id
         LIMIT ?`,
      )
      .all(ftsQuery, parsedWorkspaceId, limit) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) => {
        const rank = row['rank'];
        if (typeof rank !== 'number') return fail('FTS rank must be numeric');
        return {
          memory: MemoryRecordSchema.parse(
            jsonObject(rowString(row, 'record_json'), 'search projection'),
          ),
          rank,
        };
      }),
    );
  }

  exportRawAuthority(): readonly RawAuthorityRow[] {
    this.#assertOpen();
    return cloneAndFreezeJson(
      this.#eventRows().map((row) => ({
        globalSequence: rowNumber(row, 'global_sequence'),
        workspaceId: rowString(row, 'workspace_id'),
        sequence: rowNumber(row, 'sequence'),
        eventId: rowString(row, 'event_id'),
        operationId: rowString(row, 'operation_id'),
        actorId: rowString(row, 'actor_id'),
        eventType: rowString(row, 'event_type'),
        createdAt: rowString(row, 'created_at'),
        payloadJson: rowString(row, 'payload_json'),
        payloadDigest: rowString(row, 'payload_digest'),
        previousDigest: rowString(row, 'previous_digest'),
        digest: rowString(row, 'digest'),
      })),
    );
  }

  // ----- principal-system persistence (schema v3, Steps 10–11) -----

  /**
   * Durable gate trail: every ProposalGate execution persists the exact
   * proposal, the deterministic decision, and the receipt in one append-only
   * row. For simulation dispatch use commitSimulationRecord instead — it
   * writes the effect and this trail in the same transaction.
   */
  appendGateReceipt(rawBundle: GateReceiptBundle): void {
    this.#assertWritable();
    const bundle = parseGateReceiptBundle(rawBundle);
    this.#transaction(() => {
      this.#insertGateReceiptInTransaction(bundle);
    });
  }

  #insertGateReceiptInTransaction(bundle: ParsedGateReceiptBundle): void {
    this.#database
      .prepare(
        `INSERT INTO gate_receipts (
           proposal_id, request_id, workspace_id, capability_id,
           principal_kind, principal_id, verdict, outcome,
           receipt_format_version, execution_input_json,
           execution_input_digest,
           proposal_json, proposal_digest,
           decision_json, decision_digest,
           receipt_json, receipt_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        bundle.proposal.proposalId,
        bundle.proposal.requestId,
        bundle.proposal.workspaceId,
        bundle.proposal.capabilityId,
        bundle.proposal.principal.kind,
        bundle.proposal.principal.principalId,
        bundle.decision.verdict,
        bundle.receipt.outcome,
        2,
        canonicalJson(bundle.executionInput),
        sha256CanonicalJson(bundle.executionInput),
        canonicalJson(bundle.proposal as unknown as JsonValue),
        sha256CanonicalJson(bundle.proposal),
        canonicalJson(bundle.decision as unknown as JsonValue),
        sha256CanonicalJson(bundle.decision),
        canonicalJson(bundle.receipt as unknown as JsonValue),
        sha256CanonicalJson(bundle.receipt),
        bundle.receipt.completedAt,
      );
  }

  #consumeRateLimitInTransaction(parts: {
    readonly workspaceId: string;
    readonly capabilityId: string;
    readonly proposalId: string;
    readonly cap: number;
  }): void {
    if (!Number.isSafeInteger(parts.cap) || parts.cap < 1) {
      fail('rate-limit cap must be a positive safe integer');
    }
    const consumedAt = CanonicalTimestampSchema.parse(this.#clock());
    const since = dayBefore(consumedAt);
    const row = this.#database
      .prepare(
        `SELECT COUNT(*) AS consumption_count
         FROM rate_limit_consumptions
         WHERE workspace_id = ? AND capability_id = ? AND consumed_at >= ?`,
      )
      .get(parts.workspaceId, parts.capabilityId, since) as SQLiteRow;
    if (rowNumber(row, 'consumption_count') >= parts.cap) {
      fail(
        `${parts.capabilityId} daily rate limit (${String(parts.cap)}) reached`,
      );
    }
    const canonical = {
      proposalId: parts.proposalId,
      workspaceId: parts.workspaceId,
      capabilityId: parts.capabilityId,
      consumedAt,
    };
    this.#database
      .prepare(
        `INSERT INTO rate_limit_consumptions (
           proposal_id, workspace_id, capability_id, consumed_at,
           consumption_digest
         ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        parts.proposalId,
        parts.workspaceId,
        parts.capabilityId,
        consumedAt,
        sha256CanonicalJson(canonical),
      );
  }

  /**
   * Step 10 atomic commit: the simulation-space effect and its gate trail
   * land in one transaction, so "a receipt without its record" (or the
   * reverse) is structurally impossible — the same pairing discipline the
   * capture completion handover established.
   */
  commitSimulationRecord(input: {
    readonly record: SimulationRecord;
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly receipt: ExecutionReceipt;
    readonly executionInput: JsonValue;
    /** COMPLETED creation audit for a live Mind generation; null for local providers. */
    readonly completedAudit: AppendMindsAuditInput | null;
  }): void {
    this.#assertWritable();
    const record = SimulationRecordSchema.parse(input.record);
    const bundle = parseGateReceiptBundle(input);
    if (
      record.proposalId !== bundle.proposal.proposalId ||
      record.requestId !== bundle.proposal.requestId ||
      record.workspaceId !== bundle.proposal.workspaceId
    ) {
      fail('simulation record is not bound to its proposal');
    }
    if (!SIMULATION_DISPATCH_OUTCOMES.has(bundle.receipt.outcome)) {
      fail(
        `simulation record cannot commit under outcome ${bundle.receipt.outcome}`,
      );
    }
    const audit =
      input.completedAudit === null
        ? null
        : this.#parseMindsAuditInput(input.completedAudit);
    if (audit !== null) {
      if (
        audit.phase !== 'COMPLETED' ||
        audit.task !== 'creation' ||
        audit.interactionId !== record.interactionId ||
        audit.workspaceId !== record.workspaceId
      ) {
        fail('simulation completion audit is not the same result');
      }
    } else if (record.interactionId !== null) {
      fail(
        'a live simulation record must commit atomically with its COMPLETED creation audit',
      );
    }
    this.#transaction(() => {
      const dailyCap = bundle.decision.obligations.rateLimitPerDay;
      if (dailyCap !== null) {
        this.#consumeRateLimitInTransaction({
          workspaceId: record.workspaceId,
          capabilityId: 'simulation.continue',
          proposalId: bundle.proposal.proposalId,
          cap: dailyCap,
        });
      }
      this.#database
        .prepare(
          `INSERT INTO simulation_records (
             simulation_id, request_id, proposal_id, workspace_id, provider,
             principal_kind, principal_id, brief_sha256, interaction_id,
             record_json, record_digest, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          record.simulationId,
          record.requestId,
          record.proposalId,
          record.workspaceId,
          record.provider,
          record.principal.kind,
          record.principal.principalId,
          sha256CanonicalJson(record.brief),
          record.interactionId,
          canonicalJson(record as unknown as JsonValue),
          sha256CanonicalJson(record),
          record.createdAt,
        );
      if (audit !== null) {
        const auditResult = this.#appendMindsAuditInTransaction(audit);
        // Swallowing 'duplicate' here would commit the record and its receipt
        // while the COMPLETED audit was skipped, and the next open would fail
        // the live-simulation↔creation-audit pairing on data we ourselves
        // wrote. Same rule as commitCaptureCompletion: refuse the whole pair.
        if (auditResult.disposition === 'duplicate') {
          fail(
            'Minds reply fingerprint was already recorded by another interaction',
          );
        }
      }
      this.#insertGateReceiptInTransaction(bundle);
    });
  }

  getSimulationByRequestId(
    rawWorkspaceId: string,
    rawRequestId: string,
  ): StoredSimulation | null {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const requestId = RequestIdSchema.parse(rawRequestId);
    const row = this.#database
      .prepare(
        `SELECT record_json FROM simulation_records
         WHERE workspace_id = ? AND request_id = ?`,
      )
      .get(workspaceId, requestId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    const record = SimulationRecordSchema.parse(
      jsonObject(rowString(row, 'record_json'), 'simulation record'),
    );
    // Only the dispatching receipt counts: a later duplicate attempt appends
    // a 'failed' receipt under the same proposal, and replay must never
    // return that instead of the committed outcome.
    const receiptRow = this.#database
      .prepare(
        `SELECT decision_json, receipt_json FROM gate_receipts
         WHERE proposal_id = ?
           AND outcome IN ('simulated', 'executed', 'confirmed_executed')
         ORDER BY receipt_sequence DESC`,
      )
      .get(record.proposalId) as SQLiteRow | undefined;
    if (receiptRow === undefined) {
      return fail(`simulation ${record.simulationId} lacks its gate receipt`);
    }
    return cloneAndFreezeJson({
      record,
      decision: PolicyDecisionSchema.parse(
        jsonObject(rowString(receiptRow, 'decision_json'), 'gate decision'),
      ),
      receipt: ExecutionReceiptSchema.parse(
        jsonObject(rowString(receiptRow, 'receipt_json'), 'gate receipt'),
      ),
    }) as StoredSimulation;
  }

  /**
   * Append a standing Mind-seat binding (schema v5). Versions per
   * (workspace, mind) seat are contiguous and each correction names the
   * binding it supersedes; the same chain is re-verified on every open.
   */
  recordMindsPrincipalBinding(rawRecord: unknown): MindsPrincipalBinding {
    this.#assertWritable();
    const record = MindsPrincipalBindingSchema.parse(rawRecord);
    return this.#transaction(() => {
      const latest = this.#database
        .prepare(
          `SELECT binding_id, binding_version FROM minds_principal_bindings
           WHERE workspace_id = ? AND mind_id = ?
           ORDER BY binding_version DESC LIMIT 1`,
        )
        .get(record.workspaceId, record.mindId) as SQLiteRow | undefined;
      const expectedVersion =
        latest === undefined ? 1 : rowNumber(latest, 'binding_version') + 1;
      const expectedSupersedes =
        latest === undefined ? null : rowString(latest, 'binding_id');
      if (record.bindingVersion !== expectedVersion) {
        fail(
          `binding version ${String(record.bindingVersion)} does not continue the seat's chain (expected ${String(expectedVersion)})`,
        );
      }
      if (record.supersedesBindingId !== expectedSupersedes) {
        fail('binding does not supersede the seat’s current binding');
      }
      const stored = cloneAndFreezeJson(record) as JsonValue;
      this.#database
        .prepare(
          `INSERT INTO minds_principal_bindings (
             binding_id, workspace_id, mind_id, operator_user_id,
             binding_version, record_json, record_digest, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          record.bindingId,
          record.workspaceId,
          record.mindId,
          record.operatorUserId,
          record.bindingVersion,
          canonicalJson(stored),
          sha256CanonicalJson(stored),
          record.boundAt,
        );
      return record;
    });
  }

  getActiveMindsPrincipalBinding(
    rawWorkspaceId: string,
    mindId: string,
  ): MindsPrincipalBinding | null {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const row = this.#database
      .prepare(
        `SELECT record_json FROM minds_principal_bindings
         WHERE workspace_id = ? AND mind_id = ?
         ORDER BY binding_version DESC LIMIT 1`,
      )
      .get(workspaceId, mindId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return cloneAndFreezeJson(
      MindsPrincipalBindingSchema.parse(
        jsonObject(rowString(row, 'record_json'), 'minds principal binding'),
      ),
    ) as MindsPrincipalBinding;
  }

  listMindsPrincipalBindings(
    rawWorkspaceId: string,
  ): readonly MindsPrincipalBinding[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT record_json FROM minds_principal_bindings
         WHERE workspace_id = ? ORDER BY binding_sequence`,
      )
      .all(workspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        MindsPrincipalBindingSchema.parse(
          jsonObject(rowString(row, 'record_json'), 'minds principal binding'),
        ),
      ),
    ) as readonly MindsPrincipalBinding[];
  }

  listSimulationRecords(rawWorkspaceId: string): readonly SimulationRecord[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT record_json FROM simulation_records
         WHERE workspace_id = ? ORDER BY simulation_sequence`,
      )
      .all(workspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        SimulationRecordSchema.parse(
          jsonObject(rowString(row, 'record_json'), 'simulation record'),
        ),
      ),
    ) as readonly SimulationRecord[];
  }

  countSimulationsSince(rawWorkspaceId: string, sinceIso: string): number {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const since = CanonicalTimestampSchema.parse(sinceIso);
    const row = this.#database
      .prepare(
        `SELECT COUNT(*) AS simulation_count FROM simulation_records
         WHERE workspace_id = ? AND created_at >= ?`,
      )
      .get(workspaceId, since) as SQLiteRow;
    return rowNumber(row, 'simulation_count');
  }

  listGateReceipts(rawWorkspaceId: string): readonly StoredGateReceipt[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT receipt_format_version, execution_input_json,
                proposal_json, decision_json, receipt_json FROM gate_receipts
         WHERE workspace_id = ? ORDER BY receipt_sequence`,
      )
      .all(workspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) => {
        const receiptFormatVersion = rowNumber(
          row,
          'receipt_format_version',
        );
        if (receiptFormatVersion !== 1 && receiptFormatVersion !== 2) {
          return fail('stored gate receipt has an unsupported format');
        }
        return {
          proposal: ProposalEnvelopeSchema.parse(
            jsonObject(rowString(row, 'proposal_json'), 'gate proposal'),
          ),
          decision: PolicyDecisionSchema.parse(
            jsonObject(rowString(row, 'decision_json'), 'gate decision'),
          ),
          receipt: ExecutionReceiptSchema.parse(
            jsonObject(rowString(row, 'receipt_json'), 'gate receipt'),
          ),
          executionInput:
            receiptFormatVersion === 1
              ? null
              : jsonObject(
                  rowString(row, 'execution_input_json'),
                  'gate execution input',
                ),
          receiptFormatVersion,
        };
      }),
    ) as readonly StoredGateReceipt[];
  }

  /**
   * Step 11: card lifecycle is an append-only event stream; attention_items
   * is its rebuildable projection. Transition legality is enforced here so
   * an illegal lifecycle jump can never enter the log.
   */
  appendAttentionEvents(
    rawEvents: readonly AttentionLifecycleEvent[],
  ): void {
    this.#assertWritable();
    if (rawEvents.length === 0) return;
    const events = rawEvents.map((event) =>
      AttentionLifecycleEventSchema.parse(event),
    );
    // This is the ungated maintenance path for clock-truth transitions only.
    // Emissions must arrive through commitAttentionTransition, which pairs
    // them with a gate receipt and honours the daily cap — otherwise the
    // "every emission travels the gate" invariant would rest on caller
    // discipline instead of the store.
    for (const event of events) {
      if (event.kind === 'emitted') {
        fail(
          'attention emissions must be committed with their gate receipt, not appended directly',
        );
      }
    }
    this.#transaction(() => {
      for (const event of events) {
        this.#insertAttentionEventInTransaction(event);
        this.#applyAttentionProjection(event);
      }
    });
  }

  #insertAttentionEventInTransaction(event: AttentionLifecycleEvent): void {
    this.#database
      .prepare(
        `INSERT INTO attention_events (
           attention_event_id, workspace_id, card_id, event_kind,
           rule_id, rule_version, proposal_id,
           payload_json, payload_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.attentionEventId,
        event.workspaceId,
        event.cardId,
        event.kind,
        event.card?.ruleId ?? null,
        event.card?.ruleVersion ?? null,
        event.proposalId,
        canonicalJson(event as unknown as JsonValue),
        sha256CanonicalJson(event),
        event.occurredAt,
      );
  }

  #attentionItemRow(cardId: string): SQLiteRow | undefined {
    return this.#database
      .prepare(
        `SELECT card_id, workspace_id, state, rule_id, rule_version, kind,
                dedupe_key, push_priority, expires_at, snoozed_until,
                card_json, last_attention_event_id, updated_at
         FROM attention_items WHERE card_id = ?`,
      )
      .get(cardId) as SQLiteRow | undefined;
  }

  #applyAttentionProjection(event: AttentionLifecycleEvent): void {
    const existing = this.#attentionItemRow(event.cardId);
    if (event.kind === 'emitted') {
      if (existing !== undefined) {
        fail(`attention card ${event.cardId} was already emitted`);
      }
      const card = event.card;
      if (card === null) return fail('emitted event lost its card payload');
      this.#database
        .prepare(
          `INSERT INTO attention_items (
             card_id, workspace_id, state, rule_id, rule_version, kind,
             dedupe_key, push_priority, expires_at, snoozed_until,
             card_json, last_attention_event_id, updated_at
           ) VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        )
        .run(
          card.cardId,
          card.workspaceId,
          card.ruleId,
          card.ruleVersion,
          card.kind,
          card.dedupeKey,
          card.pushPriority,
          card.expiresAt,
          canonicalJson(card as unknown as JsonValue),
          event.attentionEventId,
          event.occurredAt,
        );
      return;
    }
    if (existing === undefined) {
      return fail(
        `attention ${event.kind} names a card that was never emitted: ${event.cardId}`,
      );
    }
    const currentState = rowString(existing, 'state');
    // Unknown kinds resolve to the empty set: illegal, hence fail-closed.
    const legalFrom = ATTENTION_TRANSITIONS[event.kind] ?? new Set<string>();
    if (!legalFrom.has(currentState)) {
      return fail(
        `attention card ${event.cardId} cannot ${event.kind} from ${currentState}`,
      );
    }
    const nextState =
      event.kind === 'surfaced' || event.kind === 'viewed'
        ? 'active'
        : event.kind === 'snoozed'
          ? 'snoozed'
          : event.kind;
    this.#database
      .prepare(
        `UPDATE attention_items
         SET state = ?, snoozed_until = ?, last_attention_event_id = ?,
             updated_at = ?
         WHERE card_id = ?`,
      )
      .run(
        nextState,
        event.kind === 'snoozed' ? event.snoozedUntil : null,
        event.attentionEventId,
        event.occurredAt,
        event.cardId,
      );
  }

  #attentionEventRows(): SQLiteRow[] {
    return this.#database
      .prepare(
        `SELECT payload_json FROM attention_events ORDER BY attention_sequence`,
      )
      .all() as SQLiteRow[];
  }

  listAttentionItems(
    rawWorkspaceId: string,
    options: { readonly states?: readonly string[] } = {},
  ): readonly StoredAttentionItem[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const states =
      options.states === undefined || options.states.length === 0
        ? null
        : options.states;
    const rows = this.#database
      .prepare(
        `SELECT card_json, state, snoozed_until, last_attention_event_id,
                updated_at
         FROM attention_items
         WHERE workspace_id = ?${
           states === null
             ? ''
             : ` AND state IN (${states.map(() => '?').join(', ')})`
         }
         ORDER BY push_priority DESC, card_id`,
      )
      .all(workspaceId, ...(states ?? [])) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) => ({
        card: AttentionCardSchema.parse(
          jsonObject(rowString(row, 'card_json'), 'attention card'),
        ),
        state: rowString(row, 'state'),
        snoozedUntil:
          typeof row['snoozed_until'] === 'string' ? row['snoozed_until'] : null,
        lastAttentionEventId: rowString(row, 'last_attention_event_id'),
        updatedAt: rowString(row, 'updated_at'),
      })),
    ) as readonly StoredAttentionItem[];
  }

  getAttentionItem(rawCardId: string): StoredAttentionItem | null {
    this.#assertOpen();
    const row = this.#attentionItemRow(rawCardId);
    if (row === undefined) return null;
    return cloneAndFreezeJson({
      card: AttentionCardSchema.parse(
        jsonObject(rowString(row, 'card_json'), 'attention card'),
      ),
      state: rowString(row, 'state'),
      snoozedUntil:
        typeof row['snoozed_until'] === 'string' ? row['snoozed_until'] : null,
      lastAttentionEventId: rowString(row, 'last_attention_event_id'),
      updatedAt: rowString(row, 'updated_at'),
    }) as StoredAttentionItem;
  }

  /** Lifetime card count for a dedupe key — the re-emission discriminator. */
  countAttentionCardsByDedupe(
    rawWorkspaceId: string,
    dedupeKey: string,
  ): number {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const row = this.#database
      .prepare(
        `SELECT COUNT(*) AS card_count FROM attention_items
         WHERE workspace_id = ? AND dedupe_key = ?`,
      )
      .get(workspaceId, dedupeKey) as SQLiteRow;
    return rowNumber(row, 'card_count');
  }

  countAttentionEmissionsSince(
    rawWorkspaceId: string,
    sinceIso: string,
  ): number {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const since = CanonicalTimestampSchema.parse(sinceIso);
    const row = this.#database
      .prepare(
        `SELECT COUNT(*) AS emission_count FROM attention_events
         WHERE workspace_id = ? AND event_kind = 'emitted' AND created_at >= ?`,
      )
      .get(workspaceId, since) as SQLiteRow;
    return rowNumber(row, 'emission_count');
  }

  /** Dismissal feedback for the versioned ranking rules (ADR-002). */
  countAttentionDismissalsByKind(
    rawWorkspaceId: string,
    sinceIso: string,
  ): Readonly<Record<string, number>> {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const since = CanonicalTimestampSchema.parse(sinceIso);
    const rows = this.#database
      .prepare(
        `SELECT items.kind AS kind, COUNT(*) AS dismissal_count
         FROM attention_events AS events
         JOIN attention_items AS items ON items.card_id = events.card_id
         WHERE events.workspace_id = ? AND events.event_kind = 'dismissed'
           AND events.created_at >= ?
         GROUP BY items.kind`,
      )
      .all(workspaceId, since) as SQLiteRow[];
    const counts: Record<string, number> = {};
    for (const row of rows) {
      counts[rowString(row, 'kind')] = rowNumber(row, 'dismissal_count');
    }
    return Object.freeze(counts);
  }

  /**
   * Gate-dispatched attention transition: lifecycle events and the gate
   * receipt land in one transaction, mirroring the simulation commit.
   */
  commitAttentionTransition(input: {
    readonly events: readonly AttentionLifecycleEvent[];
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly receipt: ExecutionReceipt;
    readonly executionInput: JsonValue;
  }): void {
    this.#assertWritable();
    if (input.events.length === 0) {
      fail('an attention transition must carry at least one lifecycle event');
    }
    const events = input.events.map((event) =>
      AttentionLifecycleEventSchema.parse(event),
    );
    const bundle = parseGateReceiptBundle(input);
    for (const event of events) {
      if (event.proposalId !== bundle.proposal.proposalId) {
        fail('attention lifecycle event is not bound to its proposal');
      }
      if (event.workspaceId !== bundle.proposal.workspaceId) {
        fail('attention lifecycle event crosses the workspace boundary');
      }
    }
    const emissions = events.filter((event) => event.kind === 'emitted');
    const emissionCap = bundle.decision.obligations.rateLimitPerDay;
    if (emissions.length > 0 && emissions.length !== 1) {
      fail('a rate-limited attention transition must carry exactly one emission');
    }
    if (emissions.length === 1 && emissionCap === null) {
      fail('an attention emission decision must declare its daily cap');
    }
    this.#transaction(() => {
      if (emissions.length === 1 && emissionCap !== null) {
        this.#consumeRateLimitInTransaction({
          workspaceId: bundle.proposal.workspaceId,
          capabilityId: 'attention.emit',
          proposalId: bundle.proposal.proposalId,
          cap: emissionCap,
        });
      }
      for (const event of events) {
        this.#insertAttentionEventInTransaction(event);
        this.#applyAttentionProjection(event);
      }
      this.#insertGateReceiptInTransaction(bundle);
    });
  }

  listAttentionEvents(
    rawWorkspaceId: string,
  ): readonly AttentionLifecycleEvent[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT payload_json FROM attention_events
         WHERE workspace_id = ? ORDER BY attention_sequence`,
      )
      .all(workspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) => attentionEventFromRow(row)),
    ) as readonly AttentionLifecycleEvent[];
  }

  status(): StoreStatus {
    const open = this.#mode !== 'CLOSED' && this.#database.isOpen;
    let eventCount = 0;
    let workspaceCount = 0;
    let mindsAuditCount = 0;
    let validatedExtractionCount = 0;
    let groundedReceiptCount = 0;
    let gateReceiptCount = 0;
    let simulationCount = 0;
    let attentionEventCount = 0;
    let mindsPrincipalBindingCount = 0;
    let sqliteVersion: string | null = null;
    if (open) {
      const countRow = this.#database
        .prepare(
          `SELECT COUNT(*) AS event_count,
                  COUNT(DISTINCT workspace_id) AS workspace_count
           FROM memory_events`,
        )
        .get() as SQLiteRow;
      eventCount = rowNumber(countRow, 'event_count');
      workspaceCount = rowNumber(countRow, 'workspace_count');
      const auxiliaryRow = this.#database
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM mind_audit_events) AS minds_audit_count,
             (SELECT COUNT(*) FROM validated_extractions)
               AS validated_extraction_count,
             (SELECT COUNT(*) FROM grounded_receipts)
               AS grounded_receipt_count,
             (SELECT COUNT(*) FROM gate_receipts) AS gate_receipt_count,
             (SELECT COUNT(*) FROM simulation_records) AS simulation_count,
             (SELECT COUNT(*) FROM attention_events) AS attention_event_count,
             (SELECT COUNT(*) FROM minds_principal_bindings)
               AS minds_principal_binding_count`,
        )
        .get() as SQLiteRow;
      mindsAuditCount = rowNumber(auxiliaryRow, 'minds_audit_count');
      validatedExtractionCount = rowNumber(
        auxiliaryRow,
        'validated_extraction_count',
      );
      groundedReceiptCount = rowNumber(auxiliaryRow, 'grounded_receipt_count');
      gateReceiptCount = rowNumber(auxiliaryRow, 'gate_receipt_count');
      simulationCount = rowNumber(auxiliaryRow, 'simulation_count');
      attentionEventCount = rowNumber(auxiliaryRow, 'attention_event_count');
      mindsPrincipalBindingCount = rowNumber(
        auxiliaryRow,
        'minds_principal_binding_count',
      );
      const versionRow = this.#database
        .prepare('SELECT sqlite_version() AS sqlite_version')
        .get() as SQLiteRow;
      sqliteVersion = rowString(versionRow, 'sqlite_version');
    }
    return cloneAndFreezeJson({
      mode: this.#mode,
      databasePath: this.#databasePath,
      authorityIntegrity:
        this.#mode === 'CLOSED'
          ? 'closed'
          : this.#mode === 'READ_WRITE'
            ? 'verified'
            : 'failed',
      issues: this.#issues,
      eventCount,
      workspaceCount,
      mindsAuditCount,
      validatedExtractionCount,
      groundedReceiptCount,
      gateReceiptCount,
      simulationCount,
      attentionEventCount,
      mindsPrincipalBindingCount,
      sqliteVersion,
      fts5: this.#fts5,
      journalAnchorPath: this.#journalAnchorPath,
      journalTailAnchor:
        this.#mode === 'CLOSED'
          ? 'closed'
          : this.#journalAnchorPath === null
            ? 'not_configured'
            : this.#journalAnchorVerified && this.#mode === 'READ_WRITE'
              ? 'verified'
              : 'failed',
    });
  }

  close(): void {
    if (this.#mode === 'CLOSED') return;
    if (
      this.#mode === 'READ_WRITE' &&
      this.#databasePath !== ':memory:' &&
      this.#journalAnchorPath === null
    ) {
      this.#database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    }
    this.#database.close();
    this.#mode = 'CLOSED';
  }
}
