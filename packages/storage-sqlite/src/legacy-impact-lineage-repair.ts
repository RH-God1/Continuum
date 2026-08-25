import { createHash } from 'node:crypto';
import {
  lstatSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  CanonicalTimestampSchema,
  ExecutionReceiptSchema,
  ImpactEdgeSchema,
  PolicyDecisionSchema,
  ProposalEnvelopeSchema,
  Sha256DigestSchema,
  SimulationRecordSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  WorkspaceOperatorBindingSchema,
  type ExecutionReceipt,
  type ImpactEdge,
  type PolicyDecision,
  type ProposalEnvelope,
  type WorkspaceOperatorBinding,
} from '@continuum/contracts';
import {
  AppendOnlyEventJournal,
  GENESIS_DIGEST,
  SNAPSHOT_SCHEMA_VERSION,
  canonicalJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';
import { z } from 'zod';

import { parseDomainEventPayload } from './domain-event.js';
import {
  CONTINUUM_SQLITE_APPLICATION_ID,
  CONTINUUM_SQLITE_SCHEMA_V13_COMPAT,
} from './schema.js';

export const LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY =
  'authority.legacy-impact-lineage.repair' as const;
export const LEGACY_IMPACT_LINEAGE_REPAIR_PROTOCOL =
  'continuum.legacy-impact-lineage-repair.v1' as const;

const PLAN_PROTOCOL =
  'continuum.legacy-impact-lineage-repair-plan.v1' as const;
const PRESENTATION_PROTOCOL =
  'continuum.legacy-impact-lineage-repair-confirmation.v1' as const;
const JOURNAL_ANCHOR_APPLICATION_ID = 0x43544131;
const DEFAULT_PLAN_TTL_MS = 15 * 60 * 1_000;

type SQLiteScalar = null | number | bigint | string | Uint8Array;
type SQLiteRow = Record<string, SQLiteScalar>;

const V4_AUTHORITY_JOURNALS: readonly (readonly [string, string])[] =
  Object.freeze([
    ['journal_anchor_bindings', 'binding_sequence'],
    ['mind_audit_events', 'audit_sequence'],
    ['validated_extractions', 'rowid'],
    ['grounded_receipts', 'receipt_sequence'],
    ['trust_lens_explanations', 'explanation_sequence'],
    ['gate_receipts', 'receipt_sequence'],
    ['simulation_records', 'simulation_sequence'],
    ['rate_limit_consumptions', 'consumption_sequence'],
    ['delegation_uses', 'delegation_use_sequence'],
    ['attention_events', 'attention_sequence'],
    ['minds_principal_bindings', 'binding_sequence'],
    ['agency_events', 'agency_sequence'],
    ['action_events', 'action_sequence'],
    ['outcome_observations', 'observation_sequence'],
    ['impact_edges', 'impact_sequence'],
    ['colophon_lineage_events', 'lineage_sequence'],
    ['colophon_seal_verifications', 'verification_sequence'],
    ['workspace_operator_bindings', 'binding_sequence'],
  ] as const);

const fail = (message: string): never => {
  throw new Error(`LEGACY_IMPACT_LINEAGE_REPAIR_REJECTED: ${message}`);
};

const rowString = (row: SQLiteRow, key: string): string => {
  const value = row[key];
  if (typeof value !== 'string') return fail(`SQLite column ${key} is not text`);
  return value;
};

const rowNumber = (row: SQLiteRow, key: string): number => {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return fail(`SQLite column ${key} is not a safe integer`);
  }
  return value;
};

const parseJson = (raw: string, label: string): JsonValue => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return fail(`${label} contains invalid JSON`);
  }
  return parsed as JsonValue;
};

const fileSha256 = (path: string): `sha256:${string}` =>
  `sha256:${createHash('sha256').update(readFileSync(path)).digest('hex')}`;

const assertCanonicalRegularFile = (rawPath: string, label: string): string => {
  if (!isAbsolute(rawPath)) return fail(`${label} path must be absolute`);
  const parent = dirname(rawPath);
  if (realpathSync(parent) !== parent) {
    return fail(`${label} parent is not canonical`);
  }
  const status = lstatSync(rawPath);
  if (!status.isFile() || status.isSymbolicLink() || status.nlink !== 1) {
    return fail(`${label} must be a single-link regular file`);
  }
  if (realpathSync(rawPath) !== rawPath) {
    return fail(`${label} path redirects through an alias`);
  }
  return rawPath;
};

interface FileIdentity {
  readonly device: number;
  readonly inode: number;
}

const fileIdentity = (path: string): FileIdentity => {
  const status = statSync(path);
  return { device: status.dev, inode: status.ino };
};

const assertFileIdentity = (
  path: string,
  expected: FileIdentity,
  label: string,
): void => {
  const actual = fileIdentity(path);
  if (
    actual.device !== expected.device ||
    actual.inode !== expected.inode
  ) {
    fail(`${label} path changed identity while the repair opened it`);
  }
};

const deterministicId = (
  prefix: string,
  namespace: string,
  parts: readonly JsonValue[],
): string => {
  const hex = sha256CanonicalJson([namespace, ...parts]).slice('sha256:'.length);
  const body = [...hex.slice(0, 32)];
  body[12] = '4';
  body[16] = '8';
  const compact = body.join('');
  return `${prefix}_${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
};

interface GateAuthorityIdentity {
  readonly receiptSequence: number;
  readonly proposalId: string;
  readonly proposalSha256: string;
  readonly decisionId: string;
  readonly decisionSha256: string;
  readonly receiptSha256: string;
  readonly executionInputSha256: string;
}

interface ParsedGateRow extends GateAuthorityIdentity {
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: JsonValue;
}

export interface LegacyImpactLineageRelationshipSource
  extends GateAuthorityIdentity {
  readonly authorityKind: 'manual_candidate_receipt' | 'simulation_record';
  readonly causalRecordId: string;
  readonly causalRecordSha256: string;
}

export interface LegacyImpactLineageRelationship {
  readonly edge: ImpactEdge;
  readonly source: LegacyImpactLineageRelationshipSource;
}

interface LegacyImpactLineagePlanCore {
  readonly protocol: typeof PLAN_PROTOCOL;
  readonly schemaVersion: 13;
  readonly anchorVersion: 4;
  readonly databaseInstanceId: string;
  readonly workspaceId: string;
  readonly operatorUserId: string;
  readonly preparedAt: string;
  readonly expiresAt: string;
  readonly preRepairPrimarySha256: string;
  readonly preRepairAnchorSha256: string;
  readonly preRepairAnchorCheckpointSequence: number;
  readonly preRepairAnchorCheckpointDigest: string;
  readonly relationships: readonly LegacyImpactLineageRelationship[];
}

export interface LegacyImpactLineageRepairPlan
  extends LegacyImpactLineagePlanCore {
  readonly planSha256: string;
  readonly presentationSha256: string;
}

const LegacyImpactLineageRelationshipSourceSchema = z
  .object({
    receiptSequence: z.number().int().positive(),
    proposalId: z.string().regex(/^prp_[0-9a-f-]{36}$/u),
    proposalSha256: Sha256DigestSchema,
    decisionId: z.string().regex(/^pdc_[0-9a-f-]{36}$/u),
    decisionSha256: Sha256DigestSchema,
    receiptSha256: Sha256DigestSchema,
    executionInputSha256: Sha256DigestSchema,
    authorityKind: z.enum(['manual_candidate_receipt', 'simulation_record']),
    causalRecordId: z.string().min(1).max(256),
    causalRecordSha256: Sha256DigestSchema,
  })
  .strict();

const LegacyImpactLineageRelationshipSchema = z
  .object({
    edge: ImpactEdgeSchema,
    source: LegacyImpactLineageRelationshipSourceSchema,
  })
  .strict();

export const LegacyImpactLineageRepairPlanSchema = z
  .object({
    protocol: z.literal(PLAN_PROTOCOL),
    schemaVersion: z.literal(13),
    anchorVersion: z.literal(4),
    databaseInstanceId: z.string().regex(/^cdb_[0-9a-f-]{36}$/u),
    workspaceId: WorkspaceIdSchema,
    operatorUserId: UserIdSchema,
    preparedAt: CanonicalTimestampSchema,
    expiresAt: CanonicalTimestampSchema,
    preRepairPrimarySha256: Sha256DigestSchema,
    preRepairAnchorSha256: Sha256DigestSchema,
    preRepairAnchorCheckpointSequence: z.number().int().positive(),
    preRepairAnchorCheckpointDigest: Sha256DigestSchema,
    relationships: z.array(LegacyImpactLineageRelationshipSchema).length(3),
    planSha256: Sha256DigestSchema,
    presentationSha256: Sha256DigestSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.expiresAt <= value.preparedAt) {
      context.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'repair plan must expire strictly after preparation',
      });
    }
    if (
      value.relationships.some(
        ({ edge }) => edge.workspaceId !== value.workspaceId,
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['relationships'],
        message: 'repair plan relationships cross the plan Workspace',
      });
    }
  });

export const LegacyImpactLineageRepairExecutionInputSchema = z
  .object({
    protocol: z.literal(LEGACY_IMPACT_LINEAGE_REPAIR_PROTOCOL),
    version: z.literal(1),
    planSha256: Sha256DigestSchema,
    presentationSha256: Sha256DigestSchema,
    schemaVersion: z.literal(13),
    anchorVersion: z.literal(4),
    databaseInstanceId: z.string().regex(/^cdb_[0-9a-f-]{36}$/u),
    workspaceId: WorkspaceIdSchema,
    operatorUserId: UserIdSchema,
    preparedAt: CanonicalTimestampSchema,
    expiresAt: CanonicalTimestampSchema,
    preRepairPrimarySha256: Sha256DigestSchema,
    preRepairAnchorSha256: Sha256DigestSchema,
    preRepairAnchorCheckpointSequence: z.number().int().positive(),
    preRepairAnchorCheckpointDigest: Sha256DigestSchema,
    relationships: z.array(LegacyImpactLineageRelationshipSchema).length(3),
    confirmedBy: UserIdSchema,
    confirmedAt: CanonicalTimestampSchema,
    renderedContextSha256: Sha256DigestSchema,
  })
  .strict();

export type LegacyImpactLineageRepairExecutionInput = z.infer<
  typeof LegacyImpactLineageRepairExecutionInputSchema
>;

export interface LegacyImpactLineageRepairConfirmation {
  readonly confirmedBy: string;
  readonly confirmedAt: string;
  readonly planSha256: string;
  readonly presentationSha256: string;
  readonly preRepairPrimarySha256: string;
  readonly preRepairAnchorSha256: string;
  readonly preRepairAnchorCheckpointDigest: string;
}

export interface ApplyLegacyImpactLineageRepairInput {
  readonly databasePath: string;
  readonly journalAnchorPath: string;
  readonly plan: LegacyImpactLineageRepairPlan;
  readonly confirmation: LegacyImpactLineageRepairConfirmation;
  readonly clock?: () => string;
  /** Deterministic rollback probes; production callers must omit this. */
  readonly testOnlyFaultInjection?:
    | 'after_receipt'
    | 'after_first_edge'
    | 'after_edges'
    | 'after_anchor';
}

export interface LegacyImpactLineageRepairResult {
  readonly disposition: 'applied' | 'already_applied';
  readonly planSha256: string;
  readonly confirmedBy: string;
  readonly repairProposalId: string;
  readonly repairReceiptSequence: number;
  readonly appendedImpactEdgeIds: readonly string[];
  readonly preRepairPrimarySha256: string;
  readonly preRepairAnchorSha256: string;
  readonly preRepairAnchorCheckpointDigest: string;
  readonly postRepairPrimarySha256: string;
  readonly postRepairAnchorSha256: string;
  readonly postRepairAnchorCheckpointSequence: number;
  readonly postRepairAnchorCheckpointDigest: string;
}

export interface LegacyImpactLineageInspection {
  readonly classification:
    | 'LEGACY_IMPACT_LINEAGE_UPGRADE_REQUIRED'
    | 'LEGACY_IMPACT_LINEAGE_REPAIR_ALREADY_APPLIED';
  readonly databasePath: string;
  readonly journalAnchorPath: string;
  readonly plan: LegacyImpactLineageRepairPlan;
}

export interface InspectLegacyImpactLineageRepairInput {
  readonly databasePath: string;
  readonly journalAnchorPath: string;
  readonly now?: string;
  readonly planTtlMs?: number;
}

const parseGateRows = (database: DatabaseSync): readonly ParsedGateRow[] => {
  const rows = database
    .prepare(
      `SELECT receipt_sequence, proposal_id, request_id, workspace_id,
              capability_id, principal_kind, principal_id, verdict, outcome,
              receipt_format_version, execution_input_json,
              execution_input_digest, proposal_json, proposal_digest,
              decision_json, decision_digest, receipt_json, receipt_digest,
              created_at
       FROM gate_receipts ORDER BY receipt_sequence`,
    )
    .all() as SQLiteRow[];
  return rows.map((row, index) => {
    const sequence = rowNumber(row, 'receipt_sequence');
    if (sequence !== index + 1) {
      return fail(`gate receipt sequence is not contiguous at ${String(index + 1)}`);
    }
    if (rowNumber(row, 'receipt_format_version') !== 2) {
      return fail(`gate receipt ${String(sequence)} is not format 2`);
    }
    const executionInputRaw = rowString(row, 'execution_input_json');
    const proposalRaw = rowString(row, 'proposal_json');
    const decisionRaw = rowString(row, 'decision_json');
    const receiptRaw = rowString(row, 'receipt_json');
    const executionInput = parseJson(
      executionInputRaw,
      `gate receipt ${String(sequence)} execution input`,
    );
    const proposal = ProposalEnvelopeSchema.parse(
      parseJson(proposalRaw, `gate receipt ${String(sequence)} proposal`),
    );
    const decision = PolicyDecisionSchema.parse(
      parseJson(decisionRaw, `gate receipt ${String(sequence)} decision`),
    );
    const receipt = ExecutionReceiptSchema.parse(
      parseJson(receiptRaw, `gate receipt ${String(sequence)} receipt`),
    );
    const executionInputSha256 = sha256CanonicalJson(executionInput);
    const proposalSha256 = sha256CanonicalJson(proposal);
    const decisionSha256 = sha256CanonicalJson(decision);
    const receiptSha256 = sha256CanonicalJson(receipt);
    if (
      canonicalJson(executionInput) !== executionInputRaw ||
      canonicalJson(proposal as unknown as JsonValue) !== proposalRaw ||
      canonicalJson(decision as unknown as JsonValue) !== decisionRaw ||
      canonicalJson(receipt as unknown as JsonValue) !== receiptRaw ||
      executionInputSha256 !== rowString(row, 'execution_input_digest') ||
      proposalSha256 !== rowString(row, 'proposal_digest') ||
      decisionSha256 !== rowString(row, 'decision_digest') ||
      receiptSha256 !== rowString(row, 'receipt_digest')
    ) {
      return fail(`gate receipt ${String(sequence)} canonical digest mismatch`);
    }
    if (
      proposal.proposalId !== rowString(row, 'proposal_id') ||
      proposal.requestId !== rowString(row, 'request_id') ||
      proposal.workspaceId !== rowString(row, 'workspace_id') ||
      proposal.capabilityId !== rowString(row, 'capability_id') ||
      proposal.principal.kind !== rowString(row, 'principal_kind') ||
      proposal.principal.principalId !== rowString(row, 'principal_id') ||
      decision.verdict !== rowString(row, 'verdict') ||
      receipt.outcome !== rowString(row, 'outcome') ||
      receipt.completedAt !== rowString(row, 'created_at') ||
      decision.proposalId !== proposal.proposalId ||
      receipt.proposalId !== proposal.proposalId ||
      receipt.decisionId !== decision.decisionId ||
      decision.proposalSha256 !== proposalSha256 ||
      proposal.inputSha256 !== executionInputSha256 ||
      receipt.executionInputSha256 !== executionInputSha256
    ) {
      return fail(`gate receipt ${String(sequence)} is not exactly bound`);
    }
    return {
      receiptSequence: sequence,
      proposalId: proposal.proposalId,
      proposalSha256,
      decisionId: decision.decisionId,
      decisionSha256,
      receiptSha256,
      executionInputSha256,
      proposal,
      decision,
      receipt,
      executionInput,
    };
  });
};

const workspaceHeads = (database: DatabaseSync): readonly JsonValue[] =>
  (
    database
      .prepare(
        `SELECT event.workspace_id, event.sequence, event.digest
         FROM memory_events AS event
         WHERE event.sequence = (
           SELECT MAX(candidate.sequence) FROM memory_events AS candidate
           WHERE candidate.workspace_id = event.workspace_id
         ) ORDER BY event.workspace_id`,
      )
      .all() as SQLiteRow[]
  ).map((row) => ({
    workspaceId: rowString(row, 'workspace_id'),
    sequence: rowNumber(row, 'sequence'),
    digest: rowString(row, 'digest'),
  }));

const authorityJournalHeads = (database: DatabaseSync): readonly JsonValue[] =>
  V4_AUTHORITY_JOURNALS.map(([table, sequenceColumn]) => {
    const count = rowNumber(
      database.prepare(`SELECT COUNT(*) AS row_count FROM ${table}`).get() as SQLiteRow,
      'row_count',
    );
    if (count === 0) {
      return { journal: table, rows: 0, tailDigest: GENESIS_DIGEST };
    }
    const tail = database
      .prepare(
        sequenceColumn === 'rowid'
          ? `SELECT rowid AS anchor_order, * FROM ${table} ORDER BY rowid DESC LIMIT 1`
          : `SELECT * FROM ${table} ORDER BY ${sequenceColumn} DESC LIMIT 1`,
      )
      .get() as SQLiteRow | undefined;
    if (tail === undefined) return fail(`authority journal ${table} lost its tail`);
    return {
      journal: table,
      rows: count,
      tailDigest: sha256CanonicalJson(tail as unknown as JsonValue),
    };
  }).sort((left, right) => {
    const a = (left as { journal: string }).journal;
    const b = (right as { journal: string }).journal;
    return a < b ? -1 : a > b ? 1 : 0;
  });

interface PairVerification {
  readonly databaseInstanceId: string;
  readonly checkpointSequence: number;
  readonly checkpointDigest: string;
}

const normalizeSchemaSql = (sql: string): string => {
  let normalized = '';
  let quoted = false;
  let pendingSpace = false;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index]!;
    if (character === "'") {
      if (pendingSpace && normalized.length > 0) normalized += ' ';
      pendingSpace = false;
      normalized += character;
      if (quoted && sql[index + 1] === "'") {
        normalized += "'";
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && /\s/u.test(character)) {
      pendingSpace = true;
    } else {
      if (pendingSpace && normalized.length > 0) normalized += ' ';
      pendingSpace = false;
      normalized += character;
    }
  }
  return normalized.trim();
};

const schemaObjects = (
  database: DatabaseSync,
  schema: 'main' | 'journal_anchor' = 'main',
): readonly JsonValue[] =>
  (
    database
      .prepare(
        `SELECT type, name, tbl_name, sql FROM ${schema}.sqlite_schema
         WHERE name NOT LIKE 'sqlite_%'
         ORDER BY type, name`,
      )
      .all() as SQLiteRow[]
  ).map((row) => ({
    type: rowString(row, 'type'),
    name: rowString(row, 'name'),
    tableName: rowString(row, 'tbl_name'),
    sql:
      row['sql'] === null
        ? null
        : normalizeSchemaSql(rowString(row, 'sql')),
  }));

let releasedV13SchemaObjects: readonly JsonValue[] | null = null;
let releasedAnchorSchemaObjects: readonly JsonValue[] | null = null;

const RELEASED_ANCHOR_SCHEMA_V4 = `
CREATE TABLE anchor_meta (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  database_instance_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE anchor_checkpoints (
  checkpoint_sequence INTEGER PRIMARY KEY,
  database_instance_id TEXT NOT NULL,
  heads_json TEXT NOT NULL CHECK (json_valid(heads_json)),
  heads_digest TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
) STRICT;
CREATE TRIGGER anchor_meta_no_update
BEFORE UPDATE ON anchor_meta
BEGIN
  SELECT RAISE(ABORT, 'journal anchor identity is immutable');
END;
CREATE TRIGGER anchor_meta_no_delete
BEFORE DELETE ON anchor_meta
BEGIN
  SELECT RAISE(ABORT, 'journal anchor identity is immutable');
END;
CREATE TRIGGER anchor_checkpoints_no_update
BEFORE UPDATE ON anchor_checkpoints
BEGIN
  SELECT RAISE(ABORT, 'journal anchor checkpoints are append-only');
END;
CREATE TRIGGER anchor_checkpoints_no_delete
BEFORE DELETE ON anchor_checkpoints
BEGIN
  SELECT RAISE(ABORT, 'journal anchor checkpoints are append-only');
END;
`;

const assertReleasedV13Schema = (database: DatabaseSync): void => {
  if (releasedV13SchemaObjects === null) {
    const template = new DatabaseSync(':memory:');
    try {
      template.exec(CONTINUUM_SQLITE_SCHEMA_V13_COMPAT);
      releasedV13SchemaObjects = schemaObjects(template);
    } finally {
      template.close();
    }
  }
  if (
    canonicalJson(schemaObjects(database) as unknown as JsonValue) !==
    canonicalJson(releasedV13SchemaObjects as unknown as JsonValue)
  ) {
    fail('primary schema objects do not match the exact released Schema-13 profile');
  }
};

const assertAnchorSchema = (
  anchor: DatabaseSync,
  schema: 'main' | 'journal_anchor' = 'main',
): void => {
  if (releasedAnchorSchemaObjects === null) {
    const template = new DatabaseSync(':memory:');
    try {
      template.exec(RELEASED_ANCHOR_SCHEMA_V4);
      releasedAnchorSchemaObjects = schemaObjects(template);
    } finally {
      template.close();
    }
  }
  if (
    canonicalJson(schemaObjects(anchor, schema) as unknown as JsonValue) !==
    canonicalJson(releasedAnchorSchemaObjects as unknown as JsonValue)
  ) {
    fail('Anchor schema objects do not match the released append-only profile');
  }
};

const verifyMatchedV13V4Pair = (
  database: DatabaseSync,
  anchor: DatabaseSync,
): PairVerification => {
  const mainApplication = database.prepare('PRAGMA application_id').get() as SQLiteRow;
  const mainVersion = database.prepare('PRAGMA user_version').get() as SQLiteRow;
  const anchorApplication = anchor.prepare('PRAGMA application_id').get() as SQLiteRow;
  if (
    rowNumber(mainApplication, 'application_id') !== CONTINUUM_SQLITE_APPLICATION_ID ||
    rowNumber(mainVersion, 'user_version') !== 13
  ) {
    return fail('repair requires an exact released Schema-13 primary');
  }
  assertReleasedV13Schema(database);
  if (rowNumber(anchorApplication, 'application_id') !== JOURNAL_ANCHOR_APPLICATION_ID) {
    return fail('repair requires the Continuum external Anchor database');
  }
  assertAnchorSchema(anchor);
  for (const [label, handle] of [
    ['primary', database],
    ['Anchor', anchor],
  ] as const) {
    const messages = (handle.prepare('PRAGMA integrity_check').all() as SQLiteRow[]).map(
      (row) => rowString(row, 'integrity_check'),
    );
    if (messages.length !== 1 || messages[0] !== 'ok') {
      return fail(`${label} integrity_check failed: ${messages.join('; ')}`);
    }
  }
  const instance = database
    .prepare('SELECT instance_id FROM continuum_instance WHERE singleton = 1')
    .get() as SQLiteRow | undefined;
  if (instance === undefined) return fail('primary has no instance identity');
  const databaseInstanceId = rowString(instance, 'instance_id');
  const binding = database
    .prepare(
      `SELECT COUNT(*) AS binding_count FROM journal_anchor_bindings
       WHERE database_instance_id = ?`,
    )
    .get(databaseInstanceId) as SQLiteRow;
  if (rowNumber(binding, 'binding_count') < 1) {
    return fail('primary has no append-only Anchor binding');
  }
  const meta = anchor
    .prepare('SELECT database_instance_id FROM anchor_meta WHERE singleton = 1')
    .get() as SQLiteRow | undefined;
  if (meta === undefined || rowString(meta, 'database_instance_id') !== databaseInstanceId) {
    return fail('Anchor is bound to a different database instance');
  }
  const checkpoint = anchor
    .prepare(
      `SELECT checkpoint_sequence, database_instance_id, heads_json,
              heads_digest, created_at
       FROM anchor_checkpoints ORDER BY checkpoint_sequence DESC LIMIT 1`,
    )
    .get() as SQLiteRow | undefined;
  if (
    checkpoint === undefined ||
    rowString(checkpoint, 'database_instance_id') !== databaseInstanceId
  ) {
    return fail('Anchor has no checkpoint for the primary instance');
  }
  CanonicalTimestampSchema.parse(rowString(checkpoint, 'created_at'));
  const storedJson = rowString(checkpoint, 'heads_json');
  const storedDigest = rowString(checkpoint, 'heads_digest');
  const stored = parseJson(storedJson, 'Anchor v4 checkpoint');
  if (
    stored === null ||
    typeof stored !== 'object' ||
    Array.isArray(stored) ||
    Object.keys(stored).sort().join(',') !== 'heads,journals,version' ||
    (stored as Record<string, unknown>)['version'] !== 4 ||
    canonicalJson(stored) !== storedJson ||
    sha256CanonicalJson(stored) !== storedDigest
  ) {
    return fail('Anchor checkpoint is not a canonical payload v4');
  }
  const current = {
    version: 4,
    heads: workspaceHeads(database),
    journals: authorityJournalHeads(database),
  } as unknown as JsonValue;
  if (sha256CanonicalJson(current) !== storedDigest) {
    return fail('Anchor checkpoint does not match current v13 authority heads');
  }
  return {
    databaseInstanceId,
    checkpointSequence: rowNumber(checkpoint, 'checkpoint_sequence'),
    checkpointDigest: storedDigest,
  };
};

const operatorBindings = (
  database: DatabaseSync,
  workspaceId: string,
): readonly WorkspaceOperatorBinding[] => {
  const rows = database
    .prepare(
      `SELECT binding_sequence, binding_id, workspace_id, operator_user_id,
              binding_version, record_json, record_digest, created_at
       FROM workspace_operator_bindings ORDER BY binding_sequence`,
    )
    .all() as SQLiteRow[];
  if (rows.length === 0) return fail('legacy Workspace has no operator binding');
  const priorByWorkspace = new Map<
    string,
    {
      readonly bindingId: string;
      readonly bindingVersion: number;
      readonly boundAt: string;
    }
  >();
  const bindings: WorkspaceOperatorBinding[] = [];
  for (const [index, row] of rows.entries()) {
    const raw = rowString(row, 'record_json');
    const record = WorkspaceOperatorBindingSchema.parse(
      parseJson(raw, `operator binding ${String(index + 1)}`),
    );
    const prior = priorByWorkspace.get(record.workspaceId);
    const expectedVersion = (prior?.bindingVersion ?? 0) + 1;
    const expectedSupersedes = prior?.bindingId ?? null;
    if (
      rowNumber(row, 'binding_sequence') !== index + 1 ||
      record.bindingVersion !== expectedVersion ||
      record.supersedesBindingId !== expectedSupersedes ||
      record.bindingId !== rowString(row, 'binding_id') ||
      record.workspaceId !== rowString(row, 'workspace_id') ||
      record.operatorUserId !== rowString(row, 'operator_user_id') ||
      record.bindingVersion !== rowNumber(row, 'binding_version') ||
      record.boundAt !== rowString(row, 'created_at') ||
      (prior !== undefined && record.boundAt <= prior.boundAt) ||
      canonicalJson(record as unknown as JsonValue) !== raw ||
      sha256CanonicalJson(record as unknown as JsonValue) !==
        rowString(row, 'record_digest')
    ) {
      return fail(`operator binding ${String(index + 1)} is inconsistent`);
    }
    priorByWorkspace.set(record.workspaceId, {
      bindingId: record.bindingId,
      bindingVersion: record.bindingVersion,
      boundAt: record.boundAt,
    });
    if (record.workspaceId === workspaceId) bindings.push(record);
  }
  if (bindings.length === 0) return fail('legacy Workspace has no operator binding');
  return bindings;
};

const latestOperator = (
  database: DatabaseSync,
  workspaceId: string,
): WorkspaceOperatorBinding =>
  operatorBindings(database, workspaceId).at(-1) ??
  fail('legacy Workspace has no active operator binding');

const operatorAt = (
  database: DatabaseSync,
  workspaceId: string,
  at: string,
): WorkspaceOperatorBinding => {
  const timestamp = CanonicalTimestampSchema.parse(at);
  return (
    operatorBindings(database, workspaceId)
      .filter((binding) => binding.boundAt <= timestamp)
      .at(-1) ??
    fail(`Workspace has no operator binding active at ${timestamp}`)
  );
};

interface MemoryEventSnapshot {
  readonly sequence: number;
  readonly eventId: string;
  readonly eventType: string;
  readonly createdAt: string;
  readonly payload: JsonValue;
  readonly payloadDigest: string;
  readonly digest: string;
}

const memoryEvents = (
  database: DatabaseSync,
  workspaceId: string,
): readonly MemoryEventSnapshot[] => {
  const rows = database
    .prepare(
      `SELECT workspace_id, sequence, schema_version, event_id, operation_id,
              actor_id, event_type, created_at, payload_json, payload_digest,
              previous_digest, digest
       FROM memory_events WHERE workspace_id = ? ORDER BY sequence`,
    )
    .all(workspaceId) as SQLiteRow[];
  const journal = rows.map((row, index) => {
    const sequence = rowNumber(row, 'sequence');
    if (sequence !== index + 1) {
      return fail(`memory event sequence is not contiguous at ${String(index + 1)}`);
    }
    const eventType = rowString(row, 'event_type');
    const raw = rowString(row, 'payload_json');
    const parsed = parseDomainEventPayload(
      eventType as Parameters<typeof parseDomainEventPayload>[0],
      parseJson(raw, `memory event ${String(sequence)}`),
    );
    if (
      canonicalJson(parsed) !== raw ||
      sha256CanonicalJson(parsed) !== rowString(row, 'payload_digest')
    ) {
      return fail(`memory event ${String(sequence)} payload digest mismatch`);
    }
    return {
      schema_version: rowString(row, 'schema_version'),
      sequence,
      stream_id: rowString(row, 'workspace_id'),
      event_id: rowString(row, 'event_id'),
      operation_id: rowString(row, 'operation_id'),
      actor_id: rowString(row, 'actor_id'),
      event_type: eventType,
      created_at: rowString(row, 'created_at'),
      payload: parsed,
      payload_digest: rowString(row, 'payload_digest'),
      previous_digest: rowString(row, 'previous_digest'),
      digest: rowString(row, 'digest'),
    };
  });
  AppendOnlyEventJournal.restore({
    snapshot_kind: 'continuum_event_journal_snapshot',
    schema_version: SNAPSHOT_SCHEMA_VERSION,
    stream_id: workspaceId,
    event_count: journal.length,
    journal,
    journal_head_digest: journal.at(-1)?.digest ?? GENESIS_DIGEST,
  });
  return journal.map((event) => ({
    sequence: event.sequence,
    eventId: event.event_id,
    eventType: event.event_type,
    createdAt: event.created_at,
    payload: event.payload,
    payloadDigest: event.payload_digest,
    digest: event.digest,
  }));
};

const memoryStatusAt = (
  events: readonly MemoryEventSnapshot[],
  memoryId: string,
  at: string,
): string | null => {
  let status: string | null = null;
  for (const event of events) {
    if (event.createdAt > at) continue;
    const payload = event.payload as Record<string, unknown>;
    const candidate = payload['memory'];
    if (
      candidate !== null &&
      typeof candidate === 'object' &&
      !Array.isArray(candidate) &&
      (candidate as Record<string, unknown>)['memoryId'] === memoryId
    ) {
      const next = (candidate as Record<string, unknown>)['status'];
      if (typeof next !== 'string') return fail('memory event status is not text');
      status = next;
    }
  }
  return status;
};

const gateIdentity = (gate: ParsedGateRow): GateAuthorityIdentity => ({
  receiptSequence: gate.receiptSequence,
  proposalId: gate.proposalId,
  proposalSha256: gate.proposalSha256,
  decisionId: gate.decisionId,
  decisionSha256: gate.decisionSha256,
  receiptSha256: gate.receiptSha256,
  executionInputSha256: gate.executionInputSha256,
});

const SIMULATION_RECORD_COLUMNS = `simulation_sequence, simulation_id, request_id, proposal_id,
              workspace_id, provider, principal_kind, principal_id,
              brief_sha256, interaction_id, record_json, record_digest,
              created_at`;

const recordedIdentity = (
  source: LegacyImpactLineageRelationshipSource,
): GateAuthorityIdentity => ({
  receiptSequence: source.receiptSequence,
  proposalId: source.proposalId,
  proposalSha256: source.proposalSha256,
  decisionId: source.decisionId,
  decisionSha256: source.decisionSha256,
  receiptSha256: source.receiptSha256,
  executionInputSha256: source.executionInputSha256,
});

const assertRecordedGateIdentity = (
  gate: ParsedGateRow,
  identity: GateAuthorityIdentity,
  label: string,
): void => {
  if (
    canonicalJson(gateIdentity(gate) as unknown as JsonValue) !==
    canonicalJson(identity as unknown as JsonValue)
  ) {
    fail(`recorded ${label} authority receipt drifted from its recorded identity`);
  }
};

const recordedGate = (
  gates: readonly ParsedGateRow[],
  source: LegacyImpactLineageRelationshipSource,
  label: string,
): ParsedGateRow => {
  const gate = gates.find(
    (candidate) => candidate.receiptSequence === source.receiptSequence,
  );
  if (gate === undefined) {
    return fail(
      `recorded ${label} authority receipt ${String(source.receiptSequence)} is absent`,
    );
  }
  assertRecordedGateIdentity(gate, recordedIdentity(source), label);
  return gate;
};

interface LegacyNoteSubject {
  readonly relationship: LegacyImpactLineageRelationship;
  readonly memoryId: string;
  readonly workspaceId: string;
}

/**
 * Recomputes the manual-candidate relationship carried by one note receipt.
 * The caller chooses the gate; every value returned here is read back from
 * live rows, so a receipt that recorded this relationship can be compared
 * against it rather than trusted.
 */
const noteRelationship = (
  database: DatabaseSync,
  note: ParsedGateRow,
): LegacyNoteSubject => {
  const detail = /^captured note (mem_[0-9a-f-]+)$/u.exec(note.receipt.detail ?? '');
  if (detail === null || note.receipt.eventIds.length !== 4) {
    return fail('legacy note receipt does not name its exact four-event transition');
  }
  const memoryId = detail[1]!;
  const eventRows = note.receipt.eventIds.map((eventId) => {
    const row = database
      .prepare(
        `SELECT workspace_id, sequence, event_type, payload_json,
                payload_digest, digest
         FROM memory_events WHERE event_id = ?`,
      )
      .get(eventId) as SQLiteRow | undefined;
    if (row === undefined) return fail(`note authority event ${eventId} is absent`);
    return row;
  });
  const expectedTypes = [
    'SOURCE_CAPTURED',
    'MEMORY_PROPOSED',
    'EVIDENCE_BOUND',
    'MEMORY_SUBMITTED_FOR_REVIEW',
  ] as const;
  let priorSequence: number | null = null;
  let sourceEventId: string | null = null;
  let noteCausalDigest: string | null = null;
  for (const [index, row] of eventRows.entries()) {
    const sequence = rowNumber(row, 'sequence');
    if (
      rowString(row, 'workspace_id') !== note.proposal.workspaceId ||
      rowString(row, 'event_type') !== expectedTypes[index] ||
      (priorSequence !== null && sequence !== priorSequence + 1)
    ) {
      return fail('legacy note authority batch is cross-Workspace, reordered, or non-contiguous');
    }
    priorSequence = sequence;
    const raw = rowString(row, 'payload_json');
    const payload = parseDomainEventPayload(
      expectedTypes[index]!,
      parseJson(raw, `legacy note event ${String(index + 1)}`),
    );
    if (
      canonicalJson(payload) !== raw ||
      sha256CanonicalJson(payload) !== rowString(row, 'payload_digest')
    ) {
      return fail(`legacy note event ${String(index + 1)} payload digest mismatch`);
    }
    if (index === 0) {
      sourceEventId = (payload as unknown as { source: { sourceEventId: string } })
        .source.sourceEventId;
    }
    if (index === 1) {
      const proposed = payload as unknown as {
        sourceEventId: string;
        memory: { memoryId: string };
      };
      if (
        proposed.memory.memoryId !== memoryId ||
        proposed.sourceEventId !== sourceEventId
      ) {
        return fail('legacy note memory does not bind its source');
      }
      noteCausalDigest = rowString(row, 'digest');
    }
  }
  if (sourceEventId === null || noteCausalDigest === null) {
    return fail('legacy note lacks its source or memory proposal');
  }
  const noteEdge = ImpactEdgeSchema.parse({
    protocol: 'continuum.impact-edge.v1',
    impactEdgeId: deterministicId('ime', 'continuum.impact-edge.v1', [
      note.proposal.proposalId,
      'manual-memory-source',
      memoryId,
      sourceEventId,
    ]),
    workspaceId: note.proposal.workspaceId,
    from: { kind: 'memory', id: memoryId },
    to: { kind: 'source', id: sourceEventId },
    edgeKind: 'derived_from',
    detail: 'the memory candidate is derived from this owner-authored source',
    proposalId: note.proposal.proposalId,
    createdAt: note.receipt.completedAt,
  });
  return {
    relationship: {
      edge: noteEdge,
      source: {
        ...gateIdentity(note),
        authorityKind: 'manual_candidate_receipt',
        causalRecordId: note.receipt.eventIds[1]!,
        causalRecordSha256: noteCausalDigest,
      },
    },
    memoryId,
    workspaceId: note.proposal.workspaceId,
  };
};

/**
 * Recomputes one simulation relationship from its stored record row.
 *
 * `expectedSequence` is asserted only while planning the legacy repair, where
 * the two historical records are the entire subject of the plan. A verifier
 * resolving already-recorded subjects must tolerate later simulations sitting
 * after them in the same table, and pins its record by identity instead.
 */
const simulationRelationship = (parts: {
  readonly gates: readonly ParsedGateRow[];
  readonly row: SQLiteRow;
  readonly memoryId: string;
  readonly workspaceId: string;
  readonly events: readonly MemoryEventSnapshot[];
  readonly label: string;
  readonly expectedSequence: number | null;
  readonly pinnedIdentity: GateAuthorityIdentity | null;
}): LegacyImpactLineageRelationship => {
  const { row, label } = parts;
  if (
    parts.expectedSequence !== null &&
    rowNumber(row, 'simulation_sequence') !== parts.expectedSequence
  ) {
    return fail(`simulation sequence is not contiguous at ${label}`);
  }
  const raw = rowString(row, 'record_json');
  const record = SimulationRecordSchema.parse(
    parseJson(raw, `simulation record ${label}`),
  );
  const recordDigest = sha256CanonicalJson(record);
  if (
    canonicalJson(record as unknown as JsonValue) !== raw ||
    recordDigest !== rowString(row, 'record_digest') ||
    record.simulationId !== rowString(row, 'simulation_id') ||
    record.requestId !== rowString(row, 'request_id') ||
    record.proposalId !== rowString(row, 'proposal_id') ||
    record.workspaceId !== rowString(row, 'workspace_id') ||
    record.provider !== rowString(row, 'provider') ||
    record.principal.kind !== rowString(row, 'principal_kind') ||
    record.principal.principalId !== rowString(row, 'principal_id') ||
    sha256CanonicalJson(record.brief) !== rowString(row, 'brief_sha256') ||
    (row['interaction_id'] ?? null) !== record.interactionId ||
    record.createdAt !== rowString(row, 'created_at') ||
    record.workspaceId !== parts.workspaceId
  ) {
    return fail(`simulation record ${label} is inconsistent`);
  }
  const gate = parts.gates.find(
    (candidate) =>
      candidate.proposal.proposalId === record.proposalId &&
      candidate.proposal.capabilityId === 'simulation.continue' &&
      ['simulated', 'executed', 'confirmed_executed'].includes(
        candidate.receipt.outcome,
      ),
  );
  if (
    gate === undefined ||
    gate.proposal.requestId !== record.requestId ||
    gate.proposal.workspaceId !== record.workspaceId
  ) {
    return fail(`simulation ${record.simulationId} lacks its exact dispatch receipt`);
  }
  if (parts.pinnedIdentity !== null) {
    assertRecordedGateIdentity(
      gate,
      parts.pinnedIdentity,
      `simulation ${record.simulationId}`,
    );
  }
  const cited = [
    ...new Set(
      record.concepts.flatMap((concept) => [
        ...concept.respectsMemoryIds,
        ...concept.challengesMemoryIds,
      ]),
    ),
  ].sort();
  if (cited.length !== 1 || cited[0] !== parts.memoryId) {
    return fail(`simulation ${record.simulationId} does not cite the exact legacy memory`);
  }
  // This is intentionally historical-time validation. The current
  // projection may be retracted later without invalidating what the
  // simulation actually cited when it was created.
  if (memoryStatusAt(parts.events, parts.memoryId, record.createdAt) !== 'active') {
    return fail(
      `simulation ${record.simulationId} did not cite an active memory at its historical creation time`,
    );
  }
  return {
    edge: ImpactEdgeSchema.parse({
      protocol: 'continuum.impact-edge.v1',
      impactEdgeId: deterministicId('ime', 'continuum.impact-edge.v1', [
        record.proposalId,
        'simulation-memory',
        record.simulationId,
        parts.memoryId,
      ]),
      workspaceId: record.workspaceId,
      from: { kind: 'simulation', id: record.simulationId },
      to: { kind: 'memory', id: parts.memoryId },
      edgeKind: 'depends_on',
      detail: 'the simulation explicitly cited this active memory',
      proposalId: record.proposalId,
      createdAt: record.createdAt,
    }),
    source: {
      ...gateIdentity(gate),
      authorityKind: 'simulation_record',
      causalRecordId: record.simulationId,
      causalRecordSha256: recordDigest,
    },
  };
};

const assertSimulationSequenceContiguous = (database: DatabaseSync): void => {
  const row = database
    .prepare(
      `SELECT COUNT(*) AS row_count,
              COALESCE(MAX(simulation_sequence), 0) AS highest
       FROM simulation_records`,
    )
    .get() as SQLiteRow;
  if (rowNumber(row, 'row_count') !== rowNumber(row, 'highest')) {
    fail('simulation record sequence is not contiguous');
  }
};

const assertOneWorkspaceTriple = (
  relationships: readonly LegacyImpactLineageRelationship[],
): readonly LegacyImpactLineageRelationship[] => {
  const workspaceIds = new Set(relationships.map(({ edge }) => edge.workspaceId));
  if (workspaceIds.size !== 1 || relationships.length !== 3) {
    return fail('legacy plan is not one Workspace with exactly three relationships');
  }
  // Three entries is not three edges. A recorded plan naming the same
  // simulation twice would resolve to two identical relationships, and the
  // edge presence check — which matches each expected edge against the same
  // row — would then report a two-edge database as fully repaired.
  const edgeIds = new Set(relationships.map(({ edge }) => edge.impactEdgeId));
  const causalIds = new Set(
    relationships.map(({ source }) => source.causalRecordId),
  );
  if (edgeIds.size !== 3 || causalIds.size !== 3) {
    return fail('legacy plan names the same relationship more than once');
  }
  return relationships;
};

/**
 * Planner derivation, for a database that has not been repaired yet. Here the
 * exact legacy shape — one confirmed note capture, two simulation records —
 * is the subject being planned, so anything else is genuinely ambiguous.
 */
const deriveRelationships = (
  database: DatabaseSync,
  gates: readonly ParsedGateRow[],
): readonly LegacyImpactLineageRelationship[] => {
  const noteGates = gates.filter(
    (gate) =>
      gate.proposal.capabilityId === 'memory.note.capture' &&
      gate.receipt.outcome === 'confirmed_executed',
  );
  if (noteGates.length !== 1) {
    return fail(
      `exact legacy plan requires one successful note receipt, found ${String(noteGates.length)}`,
    );
  }
  const subject = noteRelationship(database, noteGates[0]!);
  const simulations = database
    .prepare(
      `SELECT ${SIMULATION_RECORD_COLUMNS}
       FROM simulation_records ORDER BY simulation_sequence`,
    )
    .all() as SQLiteRow[];
  if (simulations.length !== 2) {
    return fail(
      `exact legacy plan requires two simulation records, found ${String(simulations.length)}`,
    );
  }
  const events = memoryEvents(database, subject.workspaceId);
  return assertOneWorkspaceTriple([
    subject.relationship,
    ...simulations.map((row, index) =>
      simulationRelationship({
        gates,
        row,
        memoryId: subject.memoryId,
        workspaceId: subject.workspaceId,
        events,
        label: String(index + 1),
        expectedSequence: index + 1,
        pinnedIdentity: null,
      }),
    ),
  ]);
};

/**
 * Verifier resolution, for a database whose reserved repair receipt already
 * exists. The receipt names its three subjects by receipt sequence and causal
 * record id, so the answer must not depend on how much the owner has used the
 * product since: capturing a second note or running a third simulation is
 * normal use, not lineage drift. The recorded ids only select rows; every
 * value is recomputed from live rows and compared against the receipt by
 * `validateAppliedRepairReceiptPrimary`.
 */
const resolveRecordedRelationships = (
  database: DatabaseSync,
  gates: readonly ParsedGateRow[],
  recorded: readonly LegacyImpactLineageRelationship[],
): readonly LegacyImpactLineageRelationship[] => {
  const noteEntries = recorded.filter(
    ({ source }) => source.authorityKind === 'manual_candidate_receipt',
  );
  const simulationEntries = recorded.filter(
    ({ source }) => source.authorityKind === 'simulation_record',
  );
  if (
    recorded.length !== 3 ||
    noteEntries.length !== 1 ||
    simulationEntries.length !== 2
  ) {
    return fail(
      'recorded legacy plan is not one note receipt and two simulation records',
    );
  }
  const noteGate = recordedGate(gates, noteEntries[0]!.source, 'note');
  if (
    noteGate.proposal.capabilityId !== 'memory.note.capture' ||
    noteGate.receipt.outcome !== 'confirmed_executed'
  ) {
    return fail('recorded legacy note receipt is not a successful note capture');
  }
  const subject = noteRelationship(database, noteGate);
  const events = memoryEvents(database, subject.workspaceId);
  // The planner asserted simulation_sequence contiguity while walking the
  // whole table; resolving by id would otherwise stop looking at the table at
  // all, and the read-only inspect path has no other contiguity check.
  assertSimulationSequenceContiguous(database);
  return assertOneWorkspaceTriple(
    recorded.map((entry) => {
      if (entry.source.authorityKind === 'manual_candidate_receipt') {
        return subject.relationship;
      }
      const row = database
        .prepare(
          `SELECT ${SIMULATION_RECORD_COLUMNS}
           FROM simulation_records WHERE simulation_id = ?`,
        )
        .get(entry.source.causalRecordId) as SQLiteRow | undefined;
      if (row === undefined) {
        return fail(
          `recorded simulation ${entry.source.causalRecordId} is absent`,
        );
      }
      return simulationRelationship({
        gates,
        row,
        memoryId: subject.memoryId,
        workspaceId: subject.workspaceId,
        events,
        label: entry.source.causalRecordId,
        expectedSequence: null,
        pinnedIdentity: recordedIdentity(entry.source),
      });
    }),
  );
};

/**
 * The relationships a verifier must compare against: recorded subjects once
 * the reserved receipt exists, freshly derived ones before that.
 */
const relationshipsUnderVerification = (
  database: DatabaseSync,
  gates: readonly ParsedGateRow[],
  reserved: ParsedGateRow | undefined,
): readonly LegacyImpactLineageRelationship[] =>
  reserved === undefined
    ? deriveRelationships(database, gates)
    : resolveRecordedRelationships(
        database,
        gates,
        LegacyImpactLineageRepairExecutionInputSchema.parse(
          reserved.executionInput,
        ).relationships,
      );

const sameEdge = (left: ImpactEdge, right: ImpactEdge): boolean =>
  canonicalJson(left as unknown as JsonValue) ===
  canonicalJson(right as unknown as JsonValue);

const inspectTargetEdges = (
  database: DatabaseSync,
  expected: readonly LegacyImpactLineageRelationship[],
): 'missing' | 'present' => {
  let present = 0;
  for (const relationship of expected) {
    const edge = relationship.edge;
    const rows = database
      .prepare(
        `SELECT edge_json, edge_digest FROM impact_edges
         WHERE impact_edge_id = ? OR (
           workspace_id = ? AND from_kind = ? AND from_id = ?
           AND to_kind = ? AND to_id = ? AND edge_kind = ?
         )`,
      )
      .all(
        edge.impactEdgeId,
        edge.workspaceId,
        edge.from.kind,
        edge.from.id,
        edge.to.kind,
        edge.to.id,
        edge.edgeKind,
      ) as SQLiteRow[];
    if (rows.length === 0) continue;
    if (rows.length !== 1) {
      return fail(`legacy relationship ${edge.impactEdgeId} has conflicting identities`);
    }
    present += 1;
    const row = rows[0]!;
    const raw = rowString(row, 'edge_json');
    const parsed = ImpactEdgeSchema.parse(parseJson(raw, `impact edge ${edge.impactEdgeId}`));
    if (
      canonicalJson(parsed as unknown as JsonValue) !== raw ||
      sha256CanonicalJson(parsed as unknown as JsonValue) !== rowString(row, 'edge_digest') ||
      !sameEdge(parsed, edge)
    ) {
      return fail(`legacy relationship ${edge.impactEdgeId} conflicts with a drifting edge`);
    }
  }
  if (present === 0) return 'missing';
  if (present === expected.length) return 'present';
  return fail(`legacy relationship set is partial (${String(present)}/${String(expected.length)})`);
};

const planCore = (
  plan: LegacyImpactLineageRepairPlan,
): LegacyImpactLineagePlanCore => ({
  protocol: plan.protocol,
  schemaVersion: plan.schemaVersion,
  anchorVersion: plan.anchorVersion,
  databaseInstanceId: plan.databaseInstanceId,
  workspaceId: plan.workspaceId,
  operatorUserId: plan.operatorUserId,
  preparedAt: plan.preparedAt,
  expiresAt: plan.expiresAt,
  preRepairPrimarySha256: plan.preRepairPrimarySha256,
  preRepairAnchorSha256: plan.preRepairAnchorSha256,
  preRepairAnchorCheckpointSequence: plan.preRepairAnchorCheckpointSequence,
  preRepairAnchorCheckpointDigest: plan.preRepairAnchorCheckpointDigest,
  relationships: plan.relationships,
});

const presentationDigest = (
  core: LegacyImpactLineagePlanCore,
  planSha256: string,
): string =>
  sha256CanonicalJson({
    protocol: PRESENTATION_PROTOCOL,
    capabilityId: LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY,
    planSha256,
    databaseInstanceId: core.databaseInstanceId,
    workspaceId: core.workspaceId,
    operatorUserId: core.operatorUserId,
    preRepairPrimarySha256: core.preRepairPrimarySha256,
    preRepairAnchorSha256: core.preRepairAnchorSha256,
    preRepairAnchorCheckpointDigest: core.preRepairAnchorCheckpointDigest,
    relationships: core.relationships.map(({ edge, source }) => ({ edge, source })),
    warning:
      'Append exactly three historical impact relationships and one owner-confirmed repair receipt; no existing authority row is rewritten.',
  } as unknown as JsonValue);

const assertPlanDigest = (plan: LegacyImpactLineageRepairPlan): void => {
  const parsed = LegacyImpactLineageRepairPlanSchema.parse(plan);
  const core = planCore(parsed);
  const expectedPlan = sha256CanonicalJson(core as unknown as JsonValue);
  if (parsed.planSha256 !== expectedPlan) {
    fail('repair plan digest does not bind its exact plan body');
  }
  if (parsed.presentationSha256 !== presentationDigest(core, expectedPlan)) {
    fail('repair presentation digest does not bind its exact owner context');
  }
};

const makePlan = (parts: {
  readonly pair: PairVerification;
  readonly operator: WorkspaceOperatorBinding;
  readonly relationships: readonly LegacyImpactLineageRelationship[];
  readonly now: string;
  readonly planTtlMs: number;
  readonly primarySha256: string;
  readonly anchorSha256: string;
}): LegacyImpactLineageRepairPlan => {
  const preparedAt = CanonicalTimestampSchema.parse(parts.now);
  if (
    !Number.isSafeInteger(parts.planTtlMs) ||
    parts.planTtlMs < 1 ||
    parts.planTtlMs > 86_400_000
  ) {
    return fail('planTtlMs must be 1..86400000 milliseconds');
  }
  const core: LegacyImpactLineagePlanCore = {
    protocol: PLAN_PROTOCOL,
    schemaVersion: 13,
    anchorVersion: 4,
    databaseInstanceId: parts.pair.databaseInstanceId,
    workspaceId: parts.operator.workspaceId,
    operatorUserId: parts.operator.operatorUserId,
    preparedAt,
    expiresAt: new Date(Date.parse(preparedAt) + parts.planTtlMs).toISOString(),
    preRepairPrimarySha256: parts.primarySha256,
    preRepairAnchorSha256: parts.anchorSha256,
    preRepairAnchorCheckpointSequence: parts.pair.checkpointSequence,
    preRepairAnchorCheckpointDigest: parts.pair.checkpointDigest,
    relationships: parts.relationships,
  };
  const planSha256 = sha256CanonicalJson(core as unknown as JsonValue);
  return {
    ...core,
    planSha256,
    presentationSha256: presentationDigest(core, planSha256),
  };
};

const planFromExecutionInput = (
  input: LegacyImpactLineageRepairExecutionInput,
): LegacyImpactLineageRepairPlan => {
  const plan: LegacyImpactLineageRepairPlan = {
    protocol: PLAN_PROTOCOL,
    schemaVersion: input.schemaVersion,
    anchorVersion: input.anchorVersion,
    databaseInstanceId: input.databaseInstanceId,
    workspaceId: input.workspaceId,
    operatorUserId: input.operatorUserId,
    preparedAt: input.preparedAt,
    expiresAt: input.expiresAt,
    preRepairPrimarySha256: input.preRepairPrimarySha256,
    preRepairAnchorSha256: input.preRepairAnchorSha256,
    preRepairAnchorCheckpointSequence: input.preRepairAnchorCheckpointSequence,
    preRepairAnchorCheckpointDigest: input.preRepairAnchorCheckpointDigest,
    relationships: input.relationships,
    planSha256: input.planSha256,
    presentationSha256: input.presentationSha256,
  };
  assertPlanDigest(plan);
  return plan;
};

interface ProjectionCursor {
  readonly workspaceId: string;
  readonly sequence: number;
  readonly digest: string;
}

/**
 * The journal cursor the repair actually ran at.
 *
 * The repair appends no memory events, so its recorded cursor is the head at
 * the moment it ran — not the head for all time. Ordinary use extends the
 * journal past it. So this asserts the recorded cursor really was a head of
 * this Workspace's chain (its sequence carries exactly that digest, or the
 * journal was empty), instead of asserting that the owner never wrote again.
 */
const historicalCursorAtRepair = (
  database: DatabaseSync,
  workspaceId: string,
  recorded: ProjectionCursor,
): ProjectionCursor => {
  if (recorded.workspaceId !== workspaceId) {
    return fail('reserved repair receipt cursor crosses its Workspace');
  }
  if (recorded.sequence === 0) {
    if (recorded.digest !== GENESIS_DIGEST) {
      return fail('reserved repair receipt cursor is not a historical journal head');
    }
    return { workspaceId, sequence: 0, digest: GENESIS_DIGEST };
  }
  const row = database
    .prepare(
      `SELECT digest FROM memory_events
       WHERE workspace_id = ? AND sequence = ?`,
    )
    .get(workspaceId, recorded.sequence) as SQLiteRow | undefined;
  if (row === undefined || rowString(row, 'digest') !== recorded.digest) {
    return fail('reserved repair receipt cursor is not a historical journal head');
  }
  return {
    workspaceId,
    sequence: recorded.sequence,
    digest: recorded.digest,
  };
};

const validateAppliedRepairReceiptPrimary = (parts: {
  readonly gate: ParsedGateRow;
  readonly database: DatabaseSync;
  readonly relationships: readonly LegacyImpactLineageRelationship[];
  readonly databaseInstanceId: string;
}): LegacyImpactLineageRepairPlan => {
  const execution = LegacyImpactLineageRepairExecutionInputSchema.parse(
    parts.gate.executionInput,
  );
  const plan = planFromExecutionInput(execution);
  const operator = operatorAt(
    parts.database,
    execution.workspaceId,
    execution.confirmedAt,
  );
  if (
    parts.gate.proposal.capabilityId !==
      LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY ||
    parts.gate.proposal.principal.kind !== 'human' ||
    parts.gate.proposal.principal.principalId !== execution.confirmedBy ||
    parts.gate.proposal.principal.principalId !==
      operator.operatorUserId ||
    parts.gate.proposal.workspaceId !== execution.workspaceId ||
    parts.gate.decision.verdict !== 'CONFIRM_REQUIRED' ||
    parts.gate.decision.axes.effectDomain !== 'lineage_authority' ||
    parts.gate.decision.axes.reversibility !== 'compensable' ||
    parts.gate.decision.axes.requiredApprover !== 'owner_human' ||
    parts.gate.decision.obligations.requireRenderedContextHash !== true ||
    parts.gate.receipt.outcome !== 'confirmed_executed' ||
    parts.gate.receipt.renderedContextSha256 !==
      execution.renderedContextSha256 ||
    parts.gate.receipt.eventIds.length !== 0 ||
    parts.gate.receipt.completedAt < execution.confirmedAt ||
    execution.confirmedBy !== execution.operatorUserId ||
    execution.databaseInstanceId !== parts.databaseInstanceId ||
    execution.workspaceId !== operator.workspaceId ||
    execution.renderedContextSha256 !== execution.presentationSha256 ||
    parts.gate.proposal.inputSha256 !== parts.gate.executionInputSha256 ||
    parts.gate.proposal.evidenceTaint !== 'user_authored' ||
    parts.gate.decision.evidenceTaint !== 'user_authored' ||
    parts.gate.decision.proposalId !== parts.gate.proposal.proposalId ||
    parts.gate.decision.proposalSha256 !== parts.gate.proposalSha256 ||
    parts.gate.receipt.proposalId !== parts.gate.proposal.proposalId ||
    parts.gate.receipt.decisionId !== parts.gate.decision.decisionId ||
    parts.gate.receipt.executionInputSha256 !==
      parts.gate.executionInputSha256 ||
    parts.gate.proposal.createdAt !== execution.confirmedAt ||
    parts.gate.decision.decidedAt !== execution.confirmedAt ||
    parts.gate.decision.expiresAt !== execution.expiresAt ||
    parts.gate.decision.obligations.notifyOwner !== true ||
    parts.gate.decision.obligations.rateLimitPerDay !== null ||
    parts.gate.decision.obligations.decisionTtlMs !==
      Date.parse(execution.expiresAt) - Date.parse(execution.confirmedAt) ||
    canonicalJson(execution.relationships as unknown as JsonValue) !==
      canonicalJson(parts.relationships as unknown as JsonValue)
  ) {
    return fail('reserved repair receipt is not the exact owner-bound legacy plan');
  }
  const proposalId = deterministicId(
    'prp',
    'continuum.legacy-impact-lineage-repair.proposal.v1',
    [execution.databaseInstanceId, execution.planSha256],
  );
  const decisionId = deterministicId(
    'pdc',
    'continuum.legacy-impact-lineage-repair.decision.v1',
    [proposalId, execution.planSha256],
  );
  const requestId = deterministicId(
    'req',
    'continuum.legacy-impact-lineage-repair.request.v1',
    [execution.databaseInstanceId, execution.planSha256],
  );
  const expectedCursor = historicalCursorAtRepair(
    parts.database,
    execution.workspaceId,
    parts.gate.proposal.basedOnProjectionCursor,
  );
  const memoryId = execution.relationships.find(
    ({ edge }) => edge.from.kind === 'memory',
  )?.edge.from.id;
  const sourceId = execution.relationships.find(
    ({ edge }) => edge.to.kind === 'source',
  )?.edge.to.id;
  if (
    parts.gate.proposal.proposalId !== proposalId ||
    parts.gate.proposal.requestId !== requestId ||
    parts.gate.decision.decisionId !== decisionId ||
    canonicalJson(
      parts.gate.proposal.basedOnProjectionCursor as unknown as JsonValue,
    ) !== canonicalJson(expectedCursor as unknown as JsonValue) ||
    canonicalJson(
      parts.gate.receipt.cursorAtExecution as unknown as JsonValue,
    ) !== canonicalJson(expectedCursor as unknown as JsonValue) ||
    parts.gate.proposal.sliceSha256 !==
      sha256CanonicalJson({
        protocol: 'continuum.legacy-impact-lineage-repair-slice.v1',
        planSha256: execution.planSha256,
        cursor: expectedCursor,
      } as unknown as JsonValue) ||
    memoryId === undefined ||
    sourceId === undefined ||
    canonicalJson(
      parts.gate.proposal.evidenceMemoryIds as unknown as JsonValue,
    ) !== canonicalJson([memoryId] as unknown as JsonValue) ||
    canonicalJson(
      parts.gate.proposal.evidenceSourceIds as unknown as JsonValue,
    ) !== canonicalJson([sourceId] as unknown as JsonValue) ||
    parts.gate.receipt.detail !==
      `applied 3 legacy impact-lineage edges for ${execution.planSha256}`
  ) {
    return fail('reserved repair receipt identity or detail drifted');
  }
  return plan;
};

/**
 * Binds the reserved receipt's own bytes to the external Anchor.
 *
 * The verifier reads its subjects out of that receipt, so the receipt must not
 * be self-authenticating: every digest column in a gate_receipts row is
 * recomputed from the same row, and once later receipts land, the Anchor's
 * per-journal {rows, tailDigest} pair no longer covers it either. Anyone who
 * could edit the file could then re-point the repair at subjects the owner
 * created later — whose edges already exist — and every other check would
 * still pass.
 *
 * The repair already wrote the proof: its own transaction appended the next
 * Anchor checkpoint, and that immutable checkpoint hashes the whole reserved
 * receipt row as the gate_receipts tail. Reading it back turns those bytes
 * from self-attested into externally anchored.
 */
const verifyAppliedRepairAnchorReference = (parts: {
  readonly anchor: DatabaseSync;
  readonly database: DatabaseSync;
  readonly plan: LegacyImpactLineageRepairPlan;
  readonly attached?: boolean;
}): void => {
  const checkpointTable =
    parts.attached === true
      ? 'journal_anchor.anchor_checkpoints'
      : 'anchor_checkpoints';
  const checkpointAt = (sequence: number): SQLiteRow | undefined =>
    parts.anchor
      .prepare(
        `SELECT heads_json, heads_digest FROM ${checkpointTable}
         WHERE checkpoint_sequence = ?`,
      )
      .get(sequence) as SQLiteRow | undefined;
  const priorCheckpoint = checkpointAt(
    parts.plan.preRepairAnchorCheckpointSequence,
  );
  if (
    priorCheckpoint === undefined ||
    rowString(priorCheckpoint, 'heads_digest') !==
      parts.plan.preRepairAnchorCheckpointDigest
  ) {
    fail('reserved repair receipt does not bind an existing pre-repair checkpoint');
  }
  const postCheckpoint = checkpointAt(
    parts.plan.preRepairAnchorCheckpointSequence + 1,
  );
  if (postCheckpoint === undefined) {
    fail('reserved repair receipt has no post-repair Anchor checkpoint');
    return;
  }
  const heads = parseJson(
    rowString(postCheckpoint, 'heads_json'),
    'post-repair Anchor checkpoint',
  ) as { readonly journals?: readonly unknown[] };
  const journal = (heads.journals ?? []).find(
    (entry) =>
      entry !== null &&
      typeof entry === 'object' &&
      (entry as { journal?: unknown }).journal === 'gate_receipts',
  ) as { readonly rows?: unknown; readonly tailDigest?: unknown } | undefined;
  if (journal === undefined) {
    return fail('post-repair Anchor checkpoint does not cover gate_receipts');
  }
  const reserved = parts.database
    .prepare(
      `SELECT * FROM gate_receipts WHERE capability_id = ?`,
    )
    .get(LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY) as SQLiteRow | undefined;
  if (reserved === undefined) {
    return fail('reserved repair receipt vanished between checks');
  }
  if (
    journal.tailDigest !== sha256CanonicalJson(reserved as unknown as JsonValue) ||
    journal.rows !== rowNumber(reserved, 'receipt_sequence')
  ) {
    fail('reserved repair receipt bytes do not match the Anchor checkpoint that recorded them');
  }
};

const primaryInstanceId = (database: DatabaseSync): string => {
  const instance = database
    .prepare('SELECT instance_id FROM continuum_instance WHERE singleton = 1')
    .get() as SQLiteRow | undefined;
  return instance === undefined
    ? fail('primary database has no instance identity')
    : rowString(instance, 'instance_id');
};

const reservedRepairReceiptCount = (database: DatabaseSync): number =>
  rowNumber(
    database
      .prepare(
        `SELECT COUNT(*) AS receipt_count FROM gate_receipts
         WHERE capability_id = ?`,
      )
      .get(LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY) as SQLiteRow,
    'receipt_count',
  );

/**
 * Open-time primary authority verifier for the reserved offline capability.
 * No reserved receipt means no work; an existing one must be the sole exact
 * receipt for the exact legacy plan it recorded and all three canonical edges.
 * The subjects come from that receipt, so ordinary use after the repair — more
 * notes, more simulations — cannot turn a repaired database into a failed one.
 */
export const verifyLegacyImpactLineageRepairPrimaryAuthority = (
  database: DatabaseSync,
): void => {
  if (reservedRepairReceiptCount(database) === 0) return;
  const gates = parseGateRows(database);
  const reserved = gates.filter(
    (gate) =>
      gate.proposal.capabilityId ===
      LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY,
  );
  if (reserved.length === 0) return;
  if (reserved.length !== 1) {
    fail(`exact repaired state requires one reserved receipt, found ${String(reserved.length)}`);
  }
  const relationships = relationshipsUnderVerification(
    database,
    gates,
    reserved[0]!,
  );
  if (inspectTargetEdges(database, relationships) !== 'present') {
    fail('reserved repair receipt exists without all three canonical edges');
  }
  validateAppliedRepairReceiptPrimary({
    gate: reserved[0]!,
    database,
    relationships,
    databaseInstanceId: primaryInstanceId(database),
  });
};

/** The companion check runs only after Store has attached the real Anchor. */
export const verifyLegacyImpactLineageRepairAnchorAuthority = (
  databaseWithAttachedAnchor: DatabaseSync,
): void => {
  if (reservedRepairReceiptCount(databaseWithAttachedAnchor) === 0) return;
  const gate = parseGateRows(databaseWithAttachedAnchor).find(
    (candidate) =>
      candidate.proposal.capabilityId ===
      LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY,
  );
  if (gate === undefined) return;
  const execution = LegacyImpactLineageRepairExecutionInputSchema.parse(
    gate.executionInput,
  );
  const plan = planFromExecutionInput(execution);
  verifyAppliedRepairAnchorReference({
    anchor: databaseWithAttachedAnchor,
    database: databaseWithAttachedAnchor,
    plan,
    attached: true,
  });
};

/**
 * Read-only classifier/planner. It never opens a writable handle, migrates,
 * bootstraps, checkpoints, rebuilds a projection, or invokes Store.open().
 */
export const inspectLegacyImpactLineageRepair = (
  input: InspectLegacyImpactLineageRepairInput,
): LegacyImpactLineageInspection => {
  const databasePath = assertCanonicalRegularFile(input.databasePath, 'primary');
  const journalAnchorPath = assertCanonicalRegularFile(
    input.journalAnchorPath,
    'Anchor',
  );
  if (dirname(databasePath) === dirname(journalAnchorPath)) {
    return fail('primary and Anchor must live in separate directories');
  }
  if (statSync(databasePath).dev !== statSync(journalAnchorPath).dev) {
    return fail('atomic repair requires primary and Anchor on one filesystem');
  }
  const database = new DatabaseSync(databasePath, { readOnly: true });
  const anchor = new DatabaseSync(journalAnchorPath, { readOnly: true });
  try {
    // Hold the primary read snapshot before reading the Anchor. A normal
    // Continuum writer needs the primary lock for its ATTACHed commit, so it
    // cannot advance the pair between these reads. This is still byte-read-
    // only and apply re-verifies the plan later under BEGIN IMMEDIATE.
    database.exec('BEGIN');
    database.prepare('SELECT 1 AS held FROM sqlite_schema LIMIT 1').get();
    anchor.exec('BEGIN');
    anchor.prepare('SELECT 1 AS held FROM sqlite_schema LIMIT 1').get();
    const primarySha256 = fileSha256(databasePath);
    const anchorSha256 = fileSha256(journalAnchorPath);
    const pair = verifyMatchedV13V4Pair(database, anchor);
    const gates = parseGateRows(database);
    const reservedReceipts = gates.filter(
      (gate) => gate.proposal.capabilityId === LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY,
    );
    if (reservedReceipts.length > 1) {
      return fail(
        `exact repaired state requires one reserved receipt, found ${String(reservedReceipts.length)}`,
      );
    }
    const relationships = relationshipsUnderVerification(
      database,
      gates,
      reservedReceipts[0],
    );
    const workspaceId = relationships[0]?.edge.workspaceId ?? fail('legacy plan is empty');
    const noteSource = relationships.find(
      ({ source }) => source.authorityKind === 'manual_candidate_receipt',
    )?.source;
    const noteGate =
      noteSource === undefined
        ? undefined
        : gates.find(
            (gate) => gate.receiptSequence === noteSource.receiptSequence,
          );
    if (noteGate === undefined) {
      return fail('legacy lineage source has no note capture receipt');
    }
    const noteOperator = operatorAt(
      database,
      workspaceId,
      noteGate.receipt.completedAt,
    );
    if (
      noteOperator.operatorUserId !== noteGate.proposal.principal.principalId
    ) {
      return fail(
        'legacy note confirmation is not bound to its historical Workspace operator',
      );
    }
    const state = inspectTargetEdges(database, relationships);
    if (state === 'missing' && reservedReceipts.length !== 0) {
      return fail('repair receipt exists while one or more required edges are absent');
    }
    if (state === 'present' && reservedReceipts.length !== 1) {
      return fail(
        `exact repaired state requires one reserved receipt, found ${String(reservedReceipts.length)}`,
      );
    }
    const plan =
      state === 'present'
        ? validateAppliedRepairReceiptPrimary({
            gate: reservedReceipts[0]!,
            database,
            relationships,
            databaseInstanceId: pair.databaseInstanceId,
          })
        : makePlan({
            pair,
            operator: latestOperator(database, workspaceId),
            relationships,
            now: input.now ?? new Date().toISOString(),
            planTtlMs: input.planTtlMs ?? DEFAULT_PLAN_TTL_MS,
            primarySha256,
            anchorSha256,
          });
    if (state === 'present') {
      verifyAppliedRepairAnchorReference({ anchor, database, plan });
    }
    return {
      classification:
        state === 'missing'
          ? 'LEGACY_IMPACT_LINEAGE_UPGRADE_REQUIRED'
          : 'LEGACY_IMPACT_LINEAGE_REPAIR_ALREADY_APPLIED',
      databasePath,
      journalAnchorPath,
      plan,
    };
  } finally {
    if (database.isTransaction) database.exec('ROLLBACK');
    if (anchor.isTransaction) anchor.exec('ROLLBACK');
    database.close();
    anchor.close();
  }
};

const assertConfirmation = (
  plan: LegacyImpactLineageRepairPlan,
  raw: LegacyImpactLineageRepairConfirmation,
  repairAt: string,
): LegacyImpactLineageRepairConfirmation => {
  const confirmedBy = UserIdSchema.parse(raw.confirmedBy);
  const confirmedAt = CanonicalTimestampSchema.parse(raw.confirmedAt);
  const parsedRepairAt = CanonicalTimestampSchema.parse(repairAt);
  for (const digest of [
    raw.planSha256,
    raw.presentationSha256,
    raw.preRepairPrimarySha256,
    raw.preRepairAnchorSha256,
    raw.preRepairAnchorCheckpointDigest,
  ]) {
    Sha256DigestSchema.parse(digest);
  }
  if (
    confirmedBy !== plan.operatorUserId ||
    raw.planSha256 !== plan.planSha256 ||
    raw.presentationSha256 !== plan.presentationSha256 ||
    raw.preRepairPrimarySha256 !== plan.preRepairPrimarySha256 ||
    raw.preRepairAnchorSha256 !== plan.preRepairAnchorSha256 ||
    raw.preRepairAnchorCheckpointDigest !==
      plan.preRepairAnchorCheckpointDigest ||
    confirmedAt < plan.preparedAt ||
    confirmedAt >= plan.expiresAt ||
    parsedRepairAt < confirmedAt ||
    parsedRepairAt >= plan.expiresAt
  ) {
    return fail(
      'operator confirmation does not bind the current unexpired plan, presentation, pair hashes, and pre-repair checkpoint',
    );
  }
  return { ...raw };
};

const existingRepairResult = (
  inspection: LegacyImpactLineageInspection,
): LegacyImpactLineageRepairResult => {
  const database = new DatabaseSync(inspection.databasePath, { readOnly: true });
  const anchor = new DatabaseSync(inspection.journalAnchorPath, { readOnly: true });
  try {
    const receipt = database
      .prepare(
        `SELECT receipt_sequence, proposal_id, execution_input_json
         FROM gate_receipts WHERE capability_id = ?`,
      )
      .get(LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY) as SQLiteRow | undefined;
    if (receipt === undefined) return fail('applied state lost its repair receipt');
    const execution = LegacyImpactLineageRepairExecutionInputSchema.parse(
      parseJson(rowString(receipt, 'execution_input_json'), 'repair execution input'),
    );
    const checkpoint = anchor
      .prepare(
        `SELECT checkpoint_sequence, heads_digest FROM anchor_checkpoints
         ORDER BY checkpoint_sequence DESC LIMIT 1`,
      )
      .get() as SQLiteRow | undefined;
    if (checkpoint === undefined) return fail('applied state lost its Anchor checkpoint');
    return {
      disposition: 'already_applied',
      planSha256: inspection.plan.planSha256,
      confirmedBy: execution.confirmedBy,
      repairProposalId: rowString(receipt, 'proposal_id'),
      repairReceiptSequence: rowNumber(receipt, 'receipt_sequence'),
      appendedImpactEdgeIds: inspection.plan.relationships.map(
        ({ edge }) => edge.impactEdgeId,
      ),
      preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
      preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
      preRepairAnchorCheckpointDigest:
        inspection.plan.preRepairAnchorCheckpointDigest,
      postRepairPrimarySha256: fileSha256(inspection.databasePath),
      postRepairAnchorSha256: fileSha256(inspection.journalAnchorPath),
      postRepairAnchorCheckpointSequence: rowNumber(
        checkpoint,
        'checkpoint_sequence',
      ),
      postRepairAnchorCheckpointDigest: rowString(checkpoint, 'heads_digest'),
    };
  } finally {
    database.close();
    anchor.close();
  }
};

const requireDeleteJournalMode = (
  database: DatabaseSync,
  schema: 'main' | 'journal_anchor',
): void => {
  const row = database.prepare(`PRAGMA ${schema}.journal_mode`).get() as
    | SQLiteRow
    | undefined;
  if (
    row === undefined ||
    rowString(row, 'journal_mode').toLowerCase() !== 'delete'
  ) {
    fail(`${schema} must already use DELETE journal mode for atomic repair`);
  }
};

const attachedPreRepairVerification = (
  database: DatabaseSync,
  plan: LegacyImpactLineageRepairPlan,
): void => {
  assertReleasedV13Schema(database);
  assertAnchorSchema(database, 'journal_anchor');
  for (const [schema, label] of [
    ['main', 'primary'],
    ['journal_anchor', 'Anchor'],
  ] as const) {
    const messages = (
      database.prepare(`PRAGMA ${schema}.integrity_check`).all() as SQLiteRow[]
    ).map((row) => rowString(row, 'integrity_check'));
    if (messages.length !== 1 || messages[0] !== 'ok') {
      fail(`${label} integrity_check failed under the repair lock`);
    }
  }
  const mainApplication = database.prepare('PRAGMA main.application_id').get() as SQLiteRow;
  const mainVersion = database.prepare('PRAGMA main.user_version').get() as SQLiteRow;
  const anchorApplication = database
    .prepare('PRAGMA journal_anchor.application_id')
    .get() as SQLiteRow;
  if (
    rowNumber(mainApplication, 'application_id') !==
      CONTINUUM_SQLITE_APPLICATION_ID ||
    rowNumber(mainVersion, 'user_version') !== 13 ||
    rowNumber(anchorApplication, 'application_id') !==
      JOURNAL_ANCHOR_APPLICATION_ID
  ) {
    fail('locked pair changed its Schema-13 / Anchor identity');
  }
  const instance = database
    .prepare('SELECT instance_id FROM continuum_instance WHERE singleton = 1')
    .get() as SQLiteRow | undefined;
  if (
    instance === undefined ||
    rowString(instance, 'instance_id') !== plan.databaseInstanceId
  ) {
    fail('locked primary changed its database instance identity');
  }
  const meta = database
    .prepare(
      `SELECT database_instance_id FROM journal_anchor.anchor_meta
       WHERE singleton = 1`,
    )
    .get() as SQLiteRow | undefined;
  if (
    meta === undefined ||
    rowString(meta, 'database_instance_id') !== plan.databaseInstanceId
  ) {
    fail('locked Anchor is bound to another database instance');
  }
  const checkpoint = database
    .prepare(
      `SELECT checkpoint_sequence, heads_json, heads_digest
       FROM journal_anchor.anchor_checkpoints
       ORDER BY checkpoint_sequence DESC LIMIT 1`,
    )
    .get() as SQLiteRow | undefined;
  if (
    checkpoint === undefined ||
    rowNumber(checkpoint, 'checkpoint_sequence') !==
      plan.preRepairAnchorCheckpointSequence ||
    rowString(checkpoint, 'heads_digest') !==
      plan.preRepairAnchorCheckpointDigest
  ) {
    fail('locked pair advanced beyond the confirmed pre-repair checkpoint');
  }
  const currentPayload = {
    version: 4,
    heads: workspaceHeads(database),
    journals: authorityJournalHeads(database),
  } as unknown as JsonValue;
  if (
    sha256CanonicalJson(currentPayload) !==
    plan.preRepairAnchorCheckpointDigest
  ) {
    fail('locked primary no longer matches the confirmed Anchor-v4 checkpoint');
  }
  const gates = parseGateRows(database);
  if (
    gates.some(
      (gate) =>
        gate.proposal.capabilityId ===
        LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY,
    )
  ) {
    fail('locked primary already contains a reserved repair receipt');
  }
  const relationships = deriveRelationships(database, gates);
  if (
    canonicalJson(relationships as unknown as JsonValue) !==
      canonicalJson(plan.relationships as unknown as JsonValue) ||
    inspectTargetEdges(database, relationships) !== 'missing'
  ) {
    fail('locked primary no longer has the exact confirmed legacy omission');
  }
  const operator = latestOperator(database, plan.workspaceId);
  if (operator.operatorUserId !== plan.operatorUserId) {
    fail('locked Workspace operator changed after confirmation');
  }
};

const buildRepairBundle = (
  database: DatabaseSync,
  plan: LegacyImpactLineageRepairPlan,
  confirmation: LegacyImpactLineageRepairConfirmation,
  repairAt: string,
): {
  readonly executionInput: LegacyImpactLineageRepairExecutionInput;
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
} => {
  const executionInput = LegacyImpactLineageRepairExecutionInputSchema.parse({
    protocol: LEGACY_IMPACT_LINEAGE_REPAIR_PROTOCOL,
    version: 1,
    planSha256: plan.planSha256,
    presentationSha256: plan.presentationSha256,
    schemaVersion: plan.schemaVersion,
    anchorVersion: plan.anchorVersion,
    databaseInstanceId: plan.databaseInstanceId,
    workspaceId: plan.workspaceId,
    operatorUserId: plan.operatorUserId,
    preparedAt: plan.preparedAt,
    expiresAt: plan.expiresAt,
    preRepairPrimarySha256: plan.preRepairPrimarySha256,
    preRepairAnchorSha256: plan.preRepairAnchorSha256,
    preRepairAnchorCheckpointSequence: plan.preRepairAnchorCheckpointSequence,
    preRepairAnchorCheckpointDigest: plan.preRepairAnchorCheckpointDigest,
    relationships: plan.relationships,
    confirmedBy: confirmation.confirmedBy,
    confirmedAt: confirmation.confirmedAt,
    renderedContextSha256: confirmation.presentationSha256,
  });
  const proposalId = deterministicId(
    'prp',
    'continuum.legacy-impact-lineage-repair.proposal.v1',
    [plan.databaseInstanceId, plan.planSha256],
  );
  const requestId = deterministicId(
    'req',
    'continuum.legacy-impact-lineage-repair.request.v1',
    [plan.databaseInstanceId, plan.planSha256],
  );
  const decisionId = deterministicId(
    'pdc',
    'continuum.legacy-impact-lineage-repair.decision.v1',
    [proposalId, plan.planSha256],
  );
  const head = database
    .prepare(
      `SELECT sequence, digest FROM memory_events
       WHERE workspace_id = ? ORDER BY sequence DESC LIMIT 1`,
    )
    .get(plan.workspaceId) as SQLiteRow | undefined;
  const cursor =
    head === undefined
      ? { workspaceId: plan.workspaceId, sequence: 0, digest: GENESIS_DIGEST }
      : {
          workspaceId: plan.workspaceId,
          sequence: rowNumber(head, 'sequence'),
          digest: rowString(head, 'digest'),
        };
  const memoryId = plan.relationships.find(
    ({ edge }) => edge.from.kind === 'memory',
  )?.edge.from.id;
  const sourceId = plan.relationships.find(
    ({ edge }) => edge.to.kind === 'source',
  )?.edge.to.id;
  if (memoryId === undefined || sourceId === undefined) {
    return fail('repair plan lacks its memory or source evidence identity');
  }
  const proposal = ProposalEnvelopeSchema.parse({
    protocol: 'continuum.proposal.v1',
    proposalId,
    requestId,
    workspaceId: plan.workspaceId,
    capabilityId: LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY,
    principal: {
      protocol: 'continuum.principal-binding.v1',
      principalId: confirmation.confirmedBy,
      kind: 'human',
      displayName: 'Continuum Workspace operator',
      workspaceId: plan.workspaceId,
      mindId: null,
      ruleId: null,
      ruleVersion: null,
    },
    inputSha256: sha256CanonicalJson(executionInput),
    evidenceMemoryIds: [memoryId],
    evidenceSourceIds: [sourceId],
    evidenceTaint: 'user_authored',
    basedOnProjectionCursor: cursor,
    sliceSha256: sha256CanonicalJson({
      protocol: 'continuum.legacy-impact-lineage-repair-slice.v1',
      planSha256: plan.planSha256,
      cursor,
    } as unknown as JsonValue),
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    createdAt: confirmation.confirmedAt,
  });
  const decision = PolicyDecisionSchema.parse({
    protocol: 'continuum.policy-decision.v1',
    decisionId,
    proposalId,
    proposalSha256: sha256CanonicalJson(proposal),
    verdict: 'CONFIRM_REQUIRED',
    axes: {
      effectDomain: 'lineage_authority',
      reversibility: 'compensable',
      requiredApprover: 'owner_human',
    },
    evidenceTaint: 'user_authored',
    reasons: [
      'explicit owner-confirmed repair of the exact released legacy impact-lineage omission',
    ],
    obligations: {
      decisionTtlMs: Date.parse(plan.expiresAt) - Date.parse(confirmation.confirmedAt),
      rateLimitPerDay: null,
      notifyOwner: true,
      requireRenderedContextHash: true,
    },
    policyContext: null,
    policyVersion: 'continuum.policy.v1',
    decidedAt: confirmation.confirmedAt,
    expiresAt: plan.expiresAt,
  });
  const receipt = ExecutionReceiptSchema.parse({
    protocol: 'continuum.execution-receipt.v1',
    proposalId,
    decisionId,
    outcome: 'confirmed_executed',
    executionInputSha256: sha256CanonicalJson(executionInput),
    cursorAtExecution: cursor,
    renderedContextSha256: confirmation.presentationSha256,
    eventIds: [],
    detail: `applied 3 legacy impact-lineage edges for ${plan.planSha256}`,
    completedAt: repairAt,
  });
  return { executionInput, proposal, decision, receipt };
};

/**
 * The sole mutation path. It is never called by Store.open(): callers must
 * present the exact read-only plan plus a current owner confirmation.
 */
export const applyLegacyImpactLineageRepair = (
  input: ApplyLegacyImpactLineageRepairInput,
): LegacyImpactLineageRepairResult => {
  assertPlanDigest(input.plan);
  const ttlMs = Date.parse(input.plan.expiresAt) - Date.parse(input.plan.preparedAt);
  const inspection = inspectLegacyImpactLineageRepair({
    databasePath: input.databasePath,
    journalAnchorPath: input.journalAnchorPath,
    now: input.plan.preparedAt,
    planTtlMs: ttlMs,
  });
  if (
    canonicalJson(inspection.plan as unknown as JsonValue) !==
    canonicalJson(input.plan as unknown as JsonValue)
  ) {
    return fail('supplied plan is not the exact plan for the current pair');
  }
  if (
    inspection.classification ===
    'LEGACY_IMPACT_LINEAGE_REPAIR_ALREADY_APPLIED'
  ) {
    return existingRepairResult(inspection);
  }
  const repairAt = CanonicalTimestampSchema.parse(
    input.clock?.() ?? new Date().toISOString(),
  );
  const confirmation = assertConfirmation(
    input.plan,
    input.confirmation,
    repairAt,
  );
  if (
    fileSha256(inspection.databasePath) !==
      input.plan.preRepairPrimarySha256 ||
    fileSha256(inspection.journalAnchorPath) !==
      input.plan.preRepairAnchorSha256
  ) {
    return fail('database or Anchor bytes changed after planning');
  }

  const primaryIdentity = fileIdentity(inspection.databasePath);
  const anchorIdentity = fileIdentity(inspection.journalAnchorPath);

  const database = new DatabaseSync(inspection.databasePath, {
    enableForeignKeyConstraints: true,
    enableDoubleQuotedStringLiterals: false,
    allowExtension: false,
    timeout: 5_000,
    readBigInts: false,
    returnArrays: false,
    allowBareNamedParameters: true,
    allowUnknownNamedParameters: false,
    defensive: true,
  });
  let attached = false;
  try {
    assertFileIdentity(
      inspection.databasePath,
      primaryIdentity,
      'primary database',
    );
    database.prepare('ATTACH DATABASE ? AS journal_anchor').run(
      inspection.journalAnchorPath,
    );
    attached = true;
    assertFileIdentity(
      inspection.journalAnchorPath,
      anchorIdentity,
      'journal Anchor',
    );
    requireDeleteJournalMode(database, 'main');
    requireDeleteJournalMode(database, 'journal_anchor');
    database.exec('PRAGMA main.synchronous = FULL');
    database.exec('PRAGMA journal_anchor.synchronous = FULL');
    database.exec('BEGIN IMMEDIATE');
    assertFileIdentity(
      inspection.databasePath,
      primaryIdentity,
      'primary database',
    );
    assertFileIdentity(
      inspection.journalAnchorPath,
      anchorIdentity,
      'journal Anchor',
    );
    if (
      fileSha256(inspection.databasePath) !==
        input.plan.preRepairPrimarySha256 ||
      fileSha256(inspection.journalAnchorPath) !==
        input.plan.preRepairAnchorSha256
    ) {
      fail('locked database or Anchor bytes differ from the confirmed pair');
    }
    attachedPreRepairVerification(database, input.plan);
    const bundle = buildRepairBundle(
      database,
      input.plan,
      confirmation,
      repairAt,
    );
    const receiptResult = database
      .prepare(
        `INSERT INTO gate_receipts (
           proposal_id, request_id, workspace_id, capability_id,
           principal_kind, principal_id, verdict, outcome,
           receipt_format_version, execution_input_json,
           execution_input_digest, proposal_json, proposal_digest,
           decision_json, decision_digest, receipt_json, receipt_digest,
           created_at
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
        canonicalJson(bundle.executionInput as unknown as JsonValue),
        sha256CanonicalJson(bundle.executionInput as unknown as JsonValue),
        canonicalJson(bundle.proposal as unknown as JsonValue),
        sha256CanonicalJson(bundle.proposal),
        canonicalJson(bundle.decision as unknown as JsonValue),
        sha256CanonicalJson(bundle.decision),
        canonicalJson(bundle.receipt as unknown as JsonValue),
        sha256CanonicalJson(bundle.receipt),
        bundle.receipt.completedAt,
      );
    if (input.testOnlyFaultInjection === 'after_receipt') {
      throw new Error('injected failure after repair receipt');
    }
    const edgeInsert = database.prepare(
      `INSERT INTO impact_edges (
         impact_edge_id, workspace_id, from_kind, from_id, to_kind, to_id,
         edge_kind, proposal_id, edge_json, edge_digest, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const [index, { edge }] of input.plan.relationships.entries()) {
      edgeInsert.run(
        edge.impactEdgeId,
        edge.workspaceId,
        edge.from.kind,
        edge.from.id,
        edge.to.kind,
        edge.to.id,
        edge.edgeKind,
        edge.proposalId,
        canonicalJson(edge as unknown as JsonValue),
        sha256CanonicalJson(edge as unknown as JsonValue),
        edge.createdAt,
      );
      if (
        index === 0 &&
        input.testOnlyFaultInjection === 'after_first_edge'
      ) {
        throw new Error('injected failure after first repair edge');
      }
    }
    if (input.testOnlyFaultInjection === 'after_edges') {
      throw new Error('injected failure after repair edges');
    }
    const postPayload = {
      version: 4,
      heads: workspaceHeads(database),
      journals: authorityJournalHeads(database),
    } as unknown as JsonValue;
    const postDigest = sha256CanonicalJson(postPayload);
    const checkpointResult = database
      .prepare(
        `INSERT INTO journal_anchor.anchor_checkpoints (
           database_instance_id, heads_json, heads_digest, created_at
         ) VALUES (?, ?, ?, ?)`,
      )
      .run(
        input.plan.databaseInstanceId,
        canonicalJson(postPayload),
        postDigest,
        repairAt,
      );
    if (input.testOnlyFaultInjection === 'after_anchor') {
      throw new Error('injected failure after repair Anchor checkpoint');
    }
    database.exec('COMMIT');
    const receiptSequence = Number(receiptResult.lastInsertRowid);
    const checkpointSequence = Number(checkpointResult.lastInsertRowid);
    return {
      disposition: 'applied',
      planSha256: input.plan.planSha256,
      confirmedBy: confirmation.confirmedBy,
      repairProposalId: bundle.proposal.proposalId,
      repairReceiptSequence: receiptSequence,
      appendedImpactEdgeIds: input.plan.relationships.map(
        ({ edge }) => edge.impactEdgeId,
      ),
      preRepairPrimarySha256: input.plan.preRepairPrimarySha256,
      preRepairAnchorSha256: input.plan.preRepairAnchorSha256,
      preRepairAnchorCheckpointDigest:
        input.plan.preRepairAnchorCheckpointDigest,
      postRepairPrimarySha256: fileSha256(inspection.databasePath),
      postRepairAnchorSha256: fileSha256(inspection.journalAnchorPath),
      postRepairAnchorCheckpointSequence: checkpointSequence,
      postRepairAnchorCheckpointDigest: postDigest,
    };
  } catch (error) {
    if (database.isTransaction) database.exec('ROLLBACK');
    throw error;
  } finally {
    if (attached) {
      try {
        database.exec('DETACH DATABASE journal_anchor');
      } catch {
        // The primary error is authoritative; close releases any attachment.
      }
    }
    database.close();
  }
};
