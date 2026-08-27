import { randomUUID } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  statSync,
  type Stats,
} from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { DatabaseSync, constants } from 'node:sqlite';

import {
  ActionEventSchema,
  ActionIdSchema,
  ActionStateSchema,
  AgencyEventSchema,
  AgencyRecordSchema,
  MANUAL_CANDIDATE_RECEIPT_VERBS,
  AttentionCardSchema,
  AttentionLifecycleEventSchema,
  CanonicalTimestampSchema,
  ColophonLineageEventDraftSchema,
  ColophonLineageEventSchema,
  ColophonProjectIdSchema,
  ColophonProjectProjectionSchema,
  ConflictKeySchema,
  ConfirmedMindsTaskPreparationSchema,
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
  ImpactEdgeSchema,
  MindsPrincipalBindingSchema,
  MindsOperationalResultSchema,
  MindsTaskControlKindSchema,
  MindsTaskControlEventSchema,
  MindsTaskGateExecutionReferenceSchema,
  MindsTaskNotificationEventSchema,
  OperationIdSchema,
  OutcomeObservationSchema,
  PolicyDecisionSchema,
  AnyPersonalTrustLensRecordSchema,
  PersonalTrustLensExplanationRecordSchema,
  type AnyPersonalTrustLensRecord,
  PrincipalIdSchema,
  ProposalIdSchema,
  ProposalEnvelopeSchema,
  RequestIdSchema,
  ServiceIdSchema,
  Sha256DigestSchema,
  SimulationIdSchema,
  SimulationRecordSchema,
  SourceEventIdSchema,
  SourceEventSchema,
  UserIdSchema,
  WorkspaceOperatorBindingSchema,
  WorkspaceIdSchema,
  agencyInitialStatus,
  agencyRecordKind,
  agencyRecordStatus,
  agencyStatusTransitionAllowed,
  mindsCapabilityIdForVariant,
  type ActionEvent,
  type ActionState,
  type AgencyEvent,
  type AgencyRecord,
  type AgencyRecordKind,
  type AttentionCard,
  type AttentionLifecycleEvent,
  type ColophonLineageEvent,
  type ColophonLineageEventDraft,
  type ColophonProjectProjection,
  type EvidenceBinding,
  type ExecutionReceipt,
  type GroundedAnswer,
  type GroundedContextReceipt,
  type ImpactEdge,
  type MemoryConflict,
  type MemoryRecord,
  type MindsPrincipalBinding,
  type CanonicalJsonObject,
  type ConfirmedMindsTaskPreparation,
  type MindsOperationalResult,
  type MindsTaskControlEvent,
  type MindsTaskControlKind,
  type MindsTaskGateExecutionReference,
  type MindsTaskNotificationEvent,
  type OutcomeObservation,
  type PolicyDecision,
  type ProposalEnvelope,
  type SimulationRecord,
  type SourceEvent,
  type WorkspaceOperatorBinding,
  GROUNDED_TASK_SELECTION_POLICY,
  GroundedMemoryContextSchema,
  MemoryProposalSchema,
  PersonalTrustLensExplanationSchema,
  PersonalTrustLensTaskDisclosureSchema,
  PersonalTrustLensTaskRecordSchema,
  SimulationProposalSchema,
} from '@continuum/contracts';
import { z } from 'zod';
import {
  assertColophonLineageEventIntegrity,
  reduceColophonLineageEvent,
  sealColophonLineageEvent,
} from '@continuum/colophon';
import {
  StoredSealVerificationSchema,
  assertStoredSealVerificationIntegrity,
  compareCanonicalStrings,
  storedSealVerificationDigest,
  type StoredSealVerification,
} from '@continuum/colophon-seal';
import {
  AppendOnlyEventJournal,
  GENESIS_DIGEST,
  SNAPSHOT_SCHEMA_VERSION,
  canonicalJson,
  cloneAndFreezeJson,
  createJournalEvent,
  sha256CanonicalJson,
  sha256Utf8,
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
  verifyLegacyImpactLineageRepairAnchorAuthority,
  verifyLegacyImpactLineageRepairPrimaryAuthority,
} from './legacy-impact-lineage-repair.js';
import {
  CONTINUUM_SQLITE_APPLICATION_ID,
  CONTINUUM_SQLITE_SCHEMA,
  CONTINUUM_SQLITE_SCHEMA_V14_TASK_AUTHORITY,
  CONTINUUM_SQLITE_SCHEMA_VERSION,
  CONTINUUM_SQLITE_V13_TO_V14,
  CONTINUUM_SQLITE_V13_TO_V14_BODY,
  CONTINUUM_SQLITE_V12_TO_V13_AGENCY_STATUS_CHECK,
  CONTINUUM_SQLITE_V3_TO_V4,
  CONTINUUM_SQLITE_V6_TO_V9_AGENCY_PROJECTION,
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

const canonicalEquals = (left: unknown, right: unknown): boolean =>
  canonicalJson(left as JsonValue) === canonicalJson(right as JsonValue);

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

interface ExpectedImpactRelationship {
  readonly fromKind: ImpactEdge['from']['kind'];
  readonly fromId: string;
  readonly toKind: ImpactEdge['to']['kind'];
  readonly toId: string;
  readonly edgeKind: ImpactEdge['edgeKind'];
}

interface VerifiedManualCandidateReceipt {
  readonly disposition: 'fresh' | 'replayed';
  readonly memoryId: string;
  readonly sourceEventId: string;
}

interface ExpectedManagedLineage extends ExpectedImpactRelationship {
  readonly workspaceId: string;
  readonly proposalId: string;
  readonly capabilityId: string;
  readonly createdAt: string;
}

const impactRelationshipKey = (
  relationship: ExpectedImpactRelationship,
): string =>
  [
    relationship.fromKind,
    relationship.fromId,
    relationship.toKind,
    relationship.toId,
    relationship.edgeKind,
  ].join('\0');

const isManagedLineageRelationship = (
  relationship: ExpectedImpactRelationship,
): boolean =>
  (relationship.fromKind === 'simulation' &&
    relationship.toKind === 'memory' &&
    relationship.edgeKind === 'depends_on') ||
  (relationship.fromKind === 'memory' &&
    relationship.toKind === 'source' &&
    relationship.edgeKind === 'derived_from') ||
  (relationship.fromKind === 'source' &&
    relationship.toKind === 'simulation' &&
    relationship.edgeKind === 'derived_from');

const assertExactImpactRelationships = (
  edges: readonly ImpactEdge[],
  expected: readonly ExpectedImpactRelationship[],
  proposal: ProposalEnvelope,
  context: string,
): void => {
  if (edges.length !== expected.length) {
    fail(
      `${context} requires exactly ${String(expected.length)} impact edge(s), received ${String(edges.length)}`,
    );
  }
  const expectedKeys = new Set(expected.map(impactRelationshipKey));
  if (expectedKeys.size !== expected.length) {
    fail(`${context} expected relationship set contains duplicates`);
  }
  const actualKeys = new Set<string>();
  for (const edge of edges) {
    if (
      edge.workspaceId !== proposal.workspaceId ||
      edge.proposalId !== proposal.proposalId
    ) {
      fail(`${context} impact edge crosses its proposal or Workspace`);
    }
    const key = impactRelationshipKey({
      fromKind: edge.from.kind,
      fromId: edge.from.id,
      toKind: edge.to.kind,
      toId: edge.to.id,
      edgeKind: edge.edgeKind,
    });
    if (!expectedKeys.has(key) || actualKeys.has(key)) {
      fail(`${context} impact edge set is not the exact causal relationship set`);
    }
    actualKeys.add(key);
  }
};

/** Which current states each lifecycle transition may legally leave. */
const ATTENTION_TRANSITIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  surfaced: new Set(['active', 'snoozed']),
  viewed: new Set(['active']),
  snoozed: new Set(['active']),
  dismissed: new Set(['active', 'snoozed']),
  acted: new Set(['active', 'snoozed']),
  expired: new Set(['active', 'snoozed']),
};

const authorizingCapabilityForAttention = (
  event: AttentionLifecycleEvent,
): string | null => {
  if (event.kind === 'emitted') {
    return event.card?.kind === 'effect_notice'
      ? 'attention.effectnotice.emit'
      : 'attention.emit';
  }
  if (event.kind === 'viewed') return 'attention.view';
  if (
    event.kind === 'dismissed' ||
    event.kind === 'snoozed' ||
    event.kind === 'acted'
  ) {
    return 'attention.dismiss';
  }
  return null;
};

const attentionEventFromRow = (row: SQLiteRow): AttentionLifecycleEvent =>
  AttentionLifecycleEventSchema.parse(
    jsonObject(rowString(row, 'payload_json'), 'attention event'),
  );

/**
 * Which current action states each lifecycle event may legally leave.
 * 'ABSENT' means the action must not exist yet. An unregistered kind
 * resolves to the empty set and fails closed, like attention transitions.
 */
const ACTION_ABSENT_STATE = 'ABSENT';
/**
 * Events written BEFORE their effect runs. Their gate receipt cannot exist
 * yet — it is only knowable once the effect settles — so the open-time
 * verifier exempts exactly these from the receipt requirement, and an
 * interrupted attempt legitimately leaves one behind.
 */
const PRE_EFFECT_ACTION_KINDS: ReadonlySet<string> = new Set([
  'started',
  'compensation_started',
]);

/**
 * Which capability authorizes each stage of an action's life. The stages
 * are deliberately governed by DIFFERENT capabilities: reserving an effect
 * key, running the effect, and reversing a completed effect are three
 * distinct acts a person may want to permit separately. An event carries
 * the action's own capability, so the receipt check maps the stage to the
 * capability that legitimately produces it.
 */
/**
 * States in which an action still holds its effect key. Concluded states
 * release it; completion_unknown does NOT, because its real-world outcome
 * is unknown and a retry behind it would be a second effect.
 */
/**
 * Append-only journals the anchor must cover, as [table, sequence, digest].
 * Every one of these can be tail-truncated or rolled back independently,
 * and none of them advances memory_events.
 */
const V2_AUXILIARY_JOURNALS: readonly (readonly [string, string, string])[] =
  Object.freeze([
    ['colophon_lineage_events', 'lineage_sequence', 'digest'],
    ['colophon_seal_verifications', 'verification_sequence', 'record_digest'],
    ['agency_events', 'agency_sequence', 'event_digest'],
    ['action_events', 'action_sequence', 'event_digest'],
    ['outcome_observations', 'observation_sequence', 'observation_digest'],
    ['impact_edges', 'impact_sequence', 'edge_digest'],
    ['gate_receipts', 'receipt_sequence', 'receipt_digest'],
    ['minds_principal_bindings', 'binding_sequence', 'record_digest'],
    ['trust_lens_explanations', 'explanation_sequence', 'record_digest'],
  ] as const);

/**
 * Anchor payload v3 covers every append-only primary authority table through
 * schema v12 that can advance independently of memory_events. The exact last row is hashed
 * rather than naming one hand-selected digest column; this binds journals
 * such as delegation_uses that predate per-row digest storage, and prevents
 * a newly added indexed field from silently falling outside the Anchor.
 */
const V3_AUTHORITY_JOURNALS: readonly (readonly [string, string])[] =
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
  ] as const);

/** Schema-v13 anchor payload: v3 plus independent Workspace ownership. */
const V4_AUTHORITY_JOURNALS: readonly (readonly [string, string])[] =
  Object.freeze([
    ...V3_AUTHORITY_JOURNALS,
    ['workspace_operator_bindings', 'binding_sequence'] as const,
  ]);

/** Schema-v14 anchor payload: v4 plus all durable Minds task journals. */
const V5_AUTHORITY_JOURNALS: readonly (readonly [string, string])[] =
  Object.freeze([
    ...V4_AUTHORITY_JOURNALS,
    ['minds_task_preparations', 'preparation_sequence'] as const,
    ['minds_task_control_events', 'control_sequence'] as const,
    ['minds_task_notification_events', 'notification_sequence'] as const,
    ['minds_operational_results', 'result_sequence'] as const,
  ]);

/**
 * Tables whose rows are authoritative or append-only security evidence.
 * Their writes must originate from a narrow store-controlled section and
 * never from persistent database triggers or views.
 */
const AUTHORITY_WRITE_TABLES = new Set([
  'memory_events',
  'mind_audit_events',
  'validated_extractions',
  'grounded_receipts',
  'trust_lens_explanations',
  'gate_receipts',
  'simulation_records',
  'rate_limit_consumptions',
  'delegation_uses',
  'attention_events',
  'minds_principal_bindings',
  'workspace_operator_bindings',
  'minds_task_preparations',
  'minds_task_control_events',
  'minds_task_notification_events',
  'minds_operational_results',
  'continuum_instance',
  'journal_anchor_bindings',
  'agency_events',
  'action_events',
  'outcome_observations',
  'impact_edges',
  'colophon_lineage_events',
  'colophon_seal_verifications',
  'anchor_meta',
  'anchor_checkpoints',
]);

/** One human-gated capability authorises each Colophon lineage transition. */
const authorizingCapabilityForColophon = (
  body: ColophonLineageEvent['body'],
): string => {
  switch (body.kind) {
    case 'created':
      return 'colophon.project.create';
    case 'capsule_approved':
      return 'colophon.capsule.disclose';
    case 'contributed':
    case 'derived':
      return 'colophon.contribution.record';
    case 'approved':
      return 'colophon.project.approve';
    case 'disputed':
      return body.dispute.status === 'resolved'
        ? 'colophon.project.dispute.resolve'
        : 'colophon.project.dispute';
    case 'published':
      return 'colophon.project.publish';
    case 'boundary_changed':
    case 'future_handoffs_paused':
    case 'review_required':
      return 'colophon.boundary.change';
    case 'review_resolved':
      return 'colophon.boundary.resolve';
    case 'recall_reconciled':
      return 'colophon.recall.reconcile';
  }
};

/** SQLite reports contention as BUSY/LOCKED; neither means damage. */
const isDatabaseBusy = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  return /SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked/iu.test(
    message,
  );
};

const IN_FLIGHT_ACTION_STATES: readonly string[] = Object.freeze([
  'requested',
  'authorized',
  'started',
  'completion_unknown',
  'reconciling',
  'compensation_started',
]);

const AUTHORIZING_CAPABILITY_BY_STAGE: Readonly<
  Record<string, string | null>
> = {
  requested: 'action.request',
  authorized: 'action.request',
  cancelled: 'action.cancel',
  compensation_settled: 'action.compensate',
  reconciling: 'action.reconcile',
  // null = the action's own capability authorizes this stage.
  settled: null,
};

/**
 * A settlement reached by reconciliation is authorized by the reconcile
 * capability, not by the capability that ran the original effect — the two
 * paths produce the same event kind and must not be allowed to vouch for
 * each other.
 */
const authorizingCapabilityFor = (event: ActionEvent): string =>
  (event.kind === 'settled' || event.kind === 'compensation_settled') &&
  event.settlement?.reconciled === true
    ? 'action.reconcile'
    : (AUTHORIZING_CAPABILITY_BY_STAGE[event.kind] ?? event.capabilityId);

/** Agency record kinds have exactly one gate capability that may author them. */
const authorizingCapabilityForAgency = (recordKind: AgencyRecordKind): string =>
  recordKind === 'repair' ? 'agency.repair.propose' : 'agency.declare';

/** Composite identities use a delimiter forbidden by every parsed id schema. */
const scopedIdentity = (workspaceId: string, id: string): string =>
  `${workspaceId}\u0000${id}`;
const ACTION_TRANSITIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  requested: new Set([ACTION_ABSENT_STATE]),
  authorized: new Set(['requested']),
  started: new Set(['authorized', 'settled_failed']),
  settled: new Set(['started', 'reconciling']),
  reconciling: new Set(['completion_unknown']),
  compensation_started: new Set(['settled_succeeded']),
  compensation_settled: new Set(['compensation_started']),
  cancelled: new Set(['requested', 'authorized']),
};

/** Deterministic next-state derivation; settlement outcome selects the branch. */
const actionStateAfter = (event: ActionEvent): string => {
  switch (event.kind) {
    case 'requested':
    case 'authorized':
    case 'started':
    case 'reconciling':
    case 'compensation_started':
    case 'cancelled':
      return event.kind;
    case 'settled': {
      const outcome = event.settlement?.outcome;
      return outcome === 'succeeded'
        ? 'settled_succeeded'
        : outcome === 'failed'
          ? 'settled_failed'
          : 'completion_unknown';
    }
    case 'compensation_settled': {
      const outcome = event.settlement?.outcome;
      // A failed or unknown compensation leaves the original effect
      // standing: the state returns to settled_succeeded (with the
      // settlement detail preserved in the journal) rather than
      // pretending the reversal happened.
      return outcome === 'succeeded' ? 'compensated' : 'settled_succeeded';
    }
  }
};

const agencyEventFromRow = (row: SQLiteRow): AgencyEvent =>
  AgencyEventSchema.parse(
    jsonObject(rowString(row, 'event_json'), 'agency event'),
  );

const parseAgencyRecord = (raw: JsonValue): AgencyRecord =>
  AgencyRecordSchema.parse(raw);

/** The record this declaration supersedes, for the kinds that support it. */
const supersededRecordId = (record: AgencyRecord): string | null => {
  switch (record.protocol) {
    case 'continuum.intent-record.v1':
      return record.supersedesIntentId;
    case 'continuum.constraint-record.v1':
      return record.supersedesConstraintId;
    case 'continuum.decision-record.v1':
      return record.supersedesDecisionRecordId;
    default:
      return null;
  }
};

const actionEventFromRow = (row: SQLiteRow): ActionEvent =>
  ActionEventSchema.parse(
    jsonObject(rowString(row, 'event_json'), 'action event'),
  );

const colophonEventFromRow = (row: SQLiteRow): ColophonLineageEvent =>
  ColophonLineageEventSchema.parse(
    jsonObject(rowString(row, 'event_json'), 'Colophon lineage event'),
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

export interface StoredAgencyRecord {
  readonly record: AgencyRecord;
  readonly recordKind: AgencyRecordKind;
  readonly status: string;
  readonly lastAgencyEventId: string;
  readonly updatedAt: string;
}

export interface StoredActionState {
  readonly actionId: string;
  readonly workspaceId: string;
  readonly capabilityId: string;
  readonly effectKey: string;
  readonly state: string;
  readonly verified: boolean;
  readonly attemptNumber: number;
  readonly goalId: string | null;
  readonly taskId: string | null;
  readonly request: JsonValue;
  readonly lastActionEventId: string;
  readonly updatedAt: string;
}

export interface ConfirmedMindsTaskAuthorizationInput {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly actionEvents: readonly [ActionEvent, ActionEvent];
  readonly overrideEvent: MindsTaskControlEvent | null;
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: MindsTaskGateExecutionReference;
}

export interface MindsTaskControlCommandBase {
  readonly workspaceId: string;
  readonly actionId: string;
  readonly actorId: string;
  readonly occurredAt: string;
}

export interface MindsTaskUserControlCommandBase
  extends MindsTaskControlCommandBase {
  readonly requestId: string;
}

export type MindsTaskPauseCommand = MindsTaskUserControlCommandBase;
export type MindsTaskResumeCommand = MindsTaskUserControlCommandBase;
export type MindsTaskCheckOnceCommand = MindsTaskUserControlCommandBase;
export type MindsTaskDispatchExpiredCommand = MindsTaskControlCommandBase;
export interface MindsTaskDispatchBlockedCommand
  extends MindsTaskControlCommandBase {
  readonly reasonCode: 'MIND_BINDING_MISMATCH' | 'NONCE_PREEXISTED';
}
export interface MindsTaskPreflightWaitingCommand
  extends MindsTaskControlCommandBase {
  readonly reasonCode:
    | 'PREFLIGHT_UNAVAILABLE'
    | 'BALANCE_BELOW_FLOOR'
    | 'HISTORY_SNAPSHOT_UNUSABLE';
}
export interface MindsTaskRecoveryWindowExhaustedCommand
  extends MindsTaskControlCommandBase {
  readonly startedEventId: string;
}
export interface MindsTaskAttentionCommand extends MindsTaskControlCommandBase {
  readonly kind: 'attention_due' | 'circuit_opened';
  readonly startedEventId: string;
}
export interface MindsTaskNotificationReadCommand
  extends MindsTaskControlCommandBase {
  readonly enqueuedNotificationEventIds: readonly string[];
}
export interface MindsTaskNotificationClaimCommand
  extends MindsTaskControlCommandBase {
  readonly enqueuedNotificationEventId: string;
}
export interface MindsTaskNotificationDeliveryCommand
  extends MindsTaskControlCommandBase {
  readonly claimedNotificationEventId: string;
}
export interface MindsTaskControlCommitResult {
  readonly disposition: 'committed' | 'already_committed';
}

export interface MindsTaskProjection {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly actionState: ActionState;
  readonly latestAudit: CanonicalJsonObject | null;
  readonly latestControlKind: MindsTaskControlKind | null;
  readonly paused: boolean;
  readonly dispatchEligibility:
    | 'eligible'
    | 'waiting'
    | 'expired'
    | 'blocked'
    | 'not_applicable';
  readonly recoveryAutomation:
    | 'not_started'
    | 'running'
    | 'paused'
    | 'exhausted'
    | 'terminal';
  readonly resultRef: { readonly kind: string; readonly id: string } | null;
  readonly unread: boolean;
  readonly revisionVector: readonly number[];
}

export interface MindsTaskProjectionCursor {
  readonly createdAt: string;
  readonly actionId: string;
}

export interface BeginConfirmedMindsTaskAttemptInput {
  readonly event: ActionEvent;
  readonly startedAudit: AppendMindsAuditInput;
}

/**
 * Storage-shaped Runner claim, structurally identical to the controller's
 * MindsTaskClaim so the API can hand the Store to the Runner directly. The
 * recovered task's `startedAudit` is the raw durable v2 record; the
 * controller re-parses it with the adapter schema before trusting it.
 */
export interface StoredRecoverableMindsTask {
  readonly projection: MindsTaskProjection;
  readonly authorizationProposalId: string;
  readonly startedEventId: string;
  readonly startedAt: string;
  readonly interactionId: string;
  readonly startedAudit: CanonicalJsonObject;
  /** Count of durable reconciling events so far — the next cycle ordinal. */
  readonly recoveryCycleOrdinal: number;
  readonly recoveryMode?: 'automatic' | 'check_once';
  readonly checkOnceRequestId?: string;
}

export type StoredMindsTaskClaim =
  | {
      readonly disposition: 'dispatch_allowed';
      readonly task: {
        readonly projection: MindsTaskProjection;
        readonly authorizationProposalId: string;
      };
    }
  | {
      readonly disposition: 'recover_only';
      readonly task: StoredRecoverableMindsTask;
    }
  | { readonly disposition: 'none' };

export interface CommitInitialMindsTaskUnknownStoreInput {
  readonly actionId: string;
  readonly interactionId: string;
  readonly unknownSettlementEvent: ActionEvent;
  readonly unknownAudit: AppendMindsAuditInput;
}

export interface BeginMindsTaskReconciliationStoreInput {
  readonly actionId: string;
  readonly reconcilingEvent: ActionEvent;
}

export interface FinishMindsTaskReconciliationUnknownStoreInput {
  readonly actionId: string;
  readonly unknownSettlementEvent: ActionEvent;
}

export interface CommitMindsTaskRecoveryCandidateStoreInput {
  readonly task: {
    readonly projection: MindsTaskProjection;
    readonly authorizationProposalId: string;
    readonly interactionId: string;
    readonly startedAudit: unknown;
  };
  readonly result: JsonValue;
  readonly replySha256: string;
  readonly replyFingerprint: string;
  readonly completedAudit: AppendMindsAuditInput;
  readonly settledEvent: ActionEvent;
  readonly observation: unknown;
  readonly recoveredAt: string;
}

export interface CommitMindsTaskRecoveryInvalidStoreInput {
  readonly task: {
    readonly projection: MindsTaskProjection;
    readonly authorizationProposalId: string;
    readonly interactionId: string;
    readonly startedAudit: unknown;
  };
  readonly replySha256: string;
  readonly replyFingerprint: string;
  readonly failedAudit: AppendMindsAuditInput;
  readonly settledEvent: ActionEvent;
  readonly recoveredAt: string;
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
  /** Data is fine; another process holds the write lock. */
  | 'LOCKED_BY_ANOTHER_PROCESS'
  /**
   * Read-only inspection of an artifact that verified clean. Distinct from
   * READ_ONLY_INTEGRITY_FAILURE because inspection previously reported a
   * perfectly healthy backup as `authorityIntegrity: "failed"` with an
   * empty issue list — and the tools that consume this (`GET /api/status`
   * replaces `issues` with a count) had no way to tell a good backup from a
   * corrupt one. Deciding whether a backup is restorable is the entire
   * point of the mode.
   */
  | 'INSPECTION'
  | 'CLOSED';

export interface SQLiteStoreOptions {
  readonly databasePath: string;
  readonly allowInMemory?: boolean;
  /**
   * Explicit authorization to migrate a recognized, released Continuum
   * schema. Ordinary opens fail before any writable connection is created.
   */
  readonly allowSchemaMigration?: boolean;
  /**
   * Fail before a writable SQLite handle is created unless Schema 14 task
   * authority is already available. This is stronger than merely opening a
   * compatible v13 store and discovering a missing table later.
   */
  readonly requireMindsTaskAuthority?: boolean;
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
  /**
   * Separate acknowledgement for replacing a missing external Anchor after
   * the primary database has already recorded an Anchor binding. Bootstrap
   * alone may never silently re-bless an already anchored database.
   */
  readonly allowJournalAnchorReplacement?: boolean;
  /**
   * Open WITHOUT changing the file: no migration, no instance mint, no
   * projection rebuild, no anchor sync, no journal-mode change, and
   * `query_only` set.
   *
   * This exists because inspecting a registered backup used to destroy the
   * artifact being inspected — opening it converted the journal to WAL,
   * stamped a new user_version, created the newest tables and rewrote every
   * projection row, so the file no longer matched the hash the backup
   * manifest recorded for it.
   */
  readonly inspectOnly?: boolean;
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
  readonly phase:
    | 'STARTED'
    | 'COMPLETED'
    | 'COMPLETION_UNKNOWN'
    | 'FAILED'
    | 'REJECTED';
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
  readonly actionId: string | null;
  readonly preparationId: string | null;
  readonly taskVariant: string | null;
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
  readonly phase:
    | 'STARTED'
    | 'COMPLETED'
    | 'COMPLETION_UNKNOWN'
    | 'FAILED'
    | 'REJECTED';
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
  /** Schema-14 v2 indexes. They must be supplied together or all omitted. */
  readonly actionId?: string;
  readonly preparationId?: string;
  readonly taskVariant?: string;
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

export interface CommitPersonalTrustLensExplanationInput {
  readonly audit: AppendMindsAuditInput;
  readonly record: unknown;
}

export interface StoredPersonalTrustLensExplanation {
  readonly explanationSequence: number;
  readonly record: AnyPersonalTrustLensRecord;
}

/**
 * A settled paid task's operational result, as the owner reads it back.
 *
 * The record is what the Mind actually returned, kept whole. It carries
 * `authorityEffect: 'none'` by contract: a reader may show it, quote it and
 * copy it, but nothing in here has approved a memory.
 */
export interface StoredMindsOperationalResult {
  readonly resultSequence: number;
  readonly record: MindsOperationalResult;
}

/**
 * The read-back view of a settled `conversation.grounded_recall` task.
 *
 * That variant settles into `grounded_receipts`, not
 * `minds_operational_results`, so the operational read path above returns
 * null for it. Without this the owner pays for an answer that is stored in
 * `answer_json` and never handed back by anything: no route, no page, no
 * command read that column. The envelope deliberately mirrors the operational
 * record's field names so one reader renders both, and it carries the receipt
 * identity so the answer can be traced to the grounding it was bought with.
 *
 * `authorityEffect` is `none` here in the same sense as the operational
 * record: the receipt itself is authority (it records that the exchange
 * happened and what it cited), but the answer approves no memory.
 */
export interface StoredMindsGroundedResult {
  readonly resultSequence: number;
  readonly record: {
    readonly protocol: 'continuum.minds-task-grounded-result-view.v1';
    readonly resultId: string;
    readonly actionId: string;
    readonly workspaceId: string;
    readonly taskVariant: 'conversation.grounded_recall';
    readonly resultKind: 'grounded_answer';
    readonly authorityEffect: 'none';
    readonly interactionId: string | null;
    readonly replyFingerprint: string | null;
    readonly answerOrigin: string;
    readonly scopePath: string;
    readonly result: GroundedAnswer;
    readonly createdAt: string;
  };
}

export interface StoredMindsSimulationResult {
  readonly resultSequence: number;
  readonly record: {
    readonly protocol: 'continuum.minds-task-simulation-result-view.v1';
    readonly resultId: string;
    readonly actionId: string;
    readonly workspaceId: string;
    readonly taskVariant: 'creation.continue_work';
    readonly resultKind: 'simulation';
    readonly authorityEffect: 'none';
    readonly interactionId: string | null;
    readonly scopePath: string;
    readonly result: SimulationRecord;
    readonly createdAt: string;
  };
}

export interface PersonalTrustLensCommitResult {
  readonly disposition:
    | 'committed'
    | 'already_committed'
    | 'superseded_by_prior';
  readonly stored: StoredPersonalTrustLensExplanation;
}

export interface CommitColophonLineageInput {
  readonly events: readonly ColophonLineageEventDraft[];
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: JsonValue;
}

export interface CommitColophonLineageResult {
  readonly events: readonly ColophonLineageEvent[];
  readonly projection: ColophonProjectProjection;
}

export interface CommitColophonSealVerificationInput {
  readonly verification: StoredSealVerification;
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: JsonValue;
}

export interface CommitColophonSealVerificationResult {
  readonly verificationSequence: number;
  readonly verification: StoredSealVerification;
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
  readonly schemaCapabilities: {
    readonly mindsTaskAuthority:
      | 'available_schema_14'
      | 'unavailable_schema_13';
  };
  readonly issues: readonly string[];
  readonly eventCount: number;
  readonly workspaceCount: number;
  readonly mindsAuditCount: number;
  readonly validatedExtractionCount: number;
  readonly groundedReceiptCount: number;
  readonly trustLensExplanationCount: number;
  readonly gateReceiptCount: number;
  readonly simulationCount: number;
  readonly attentionEventCount: number;
  readonly mindsPrincipalBindingCount: number;
  readonly workspaceOperatorBindingCount: number;
  readonly agencyEventCount: number;
  readonly actionEventCount: number;
  readonly outcomeObservationCount: number;
  readonly impactEdgeCount: number;
  readonly colophonLineageEventCount: number;
  readonly colophonSealVerificationCount: number;
  readonly sqliteVersion: string | null;
  readonly fts5: boolean;
  readonly journalAnchorPath: string | null;
  readonly journalTailAnchor:
    | 'not_configured'
    | 'verified'
    | 'failed'
    /** Configured, but inspection deliberately does not advance or check it. */
    | 'not_checked'
    | 'closed';
  /**
   * What the anchor actually protects. A v1 anchor covers the memory
   * journal only; re-bootstrap to extend coverage to the agency, action,
   * observation, impact and receipt journals.
   */
  readonly journalAnchorCoverage:
    | 'not_configured'
    | 'memory_journal_only'
    | 'registered_authority_journals_v2'
    | 'registered_authority_journals_v3'
    | 'all_authority_journals';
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

const MIGRATABLE_SCHEMA_VERSIONS = new Set([
  2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
]);

type SQLiteSchemaProfile =
  | 'existing_v13_compat'
  | 'current_v14'
  | 'migrate_v13_to_v14';

type V3MigrationShape =
  | 'released_v3'
  | 'committed_v4_with_stale_v3_stamp'
  | 'inconsistent';

type V14MigrationShape =
  | 'released_pre_v14'
  | 'committed_v14_with_stale_stamp'
  | 'inconsistent';

interface V14TaskSchemaObject {
  readonly type: string;
  readonly name: string;
  readonly tableName: string;
  readonly sql: string | null;
}

const V14_TASK_AUTHORITY_TABLES = Object.freeze([
  'minds_task_preparations',
  'minds_task_control_events',
  'minds_task_notification_events',
  'minds_operational_results',
] as const);

let expectedV14TaskSchemaObjects: readonly V14TaskSchemaObject[] | null = null;

const readV14TaskSchemaObjects = (
  database: DatabaseSync,
): readonly V14TaskSchemaObject[] =>
  (
    database
      .prepare(
        `SELECT type, name, tbl_name, sql
         FROM sqlite_schema
         WHERE tbl_name IN (
           'minds_task_preparations', 'minds_task_control_events',
           'minds_task_notification_events', 'minds_operational_results'
         ) OR name = 'mind_audit_v2_action_phase'
         ORDER BY type, name`,
      )
      .all() as SQLiteRow[]
  ).map((row) => ({
    type: rowString(row, 'type'),
    name: rowString(row, 'name'),
    tableName: rowString(row, 'tbl_name'),
    // SQLite preserves harmless authoring indentation in sqlite_schema. The
    // security-relevant shape is the token stream, so compare a stable
    // whitespace-normalized form while retaining every keyword, predicate,
    // CHECK expression, column and RAISE body.
    sql:
      row['sql'] === null
        ? null
        : rowString(row, 'sql').replace(/\s+/gu, ' ').trim(),
  }));

const referenceV14TaskSchemaObjects = (): readonly V14TaskSchemaObject[] => {
  if (expectedV14TaskSchemaObjects !== null) {
    return expectedV14TaskSchemaObjects;
  }
  const reference = new DatabaseSync(':memory:');
  try {
    reference.exec(`
      CREATE TABLE mind_audit_events (
        audit_sequence INTEGER PRIMARY KEY,
        interaction_id TEXT NOT NULL,
        phase TEXT NOT NULL,
        task TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        reply_fingerprint TEXT,
        action_id TEXT,
        preparation_id TEXT,
        task_variant TEXT,
        record_json TEXT NOT NULL CHECK (json_valid(record_json)),
        record_digest TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (interaction_id, phase)
      ) STRICT;
      CREATE UNIQUE INDEX mind_audit_v2_action_phase
        ON mind_audit_events (workspace_id, action_id, phase)
        WHERE action_id IS NOT NULL;
      ${CONTINUUM_SQLITE_SCHEMA_V14_TASK_AUTHORITY}
    `);
    expectedV14TaskSchemaObjects = readV14TaskSchemaObjects(reference);
    return expectedV14TaskSchemaObjects;
  } finally {
    reference.close();
  }
};

const v14TaskAuthoritySchemaIssues = (
  database: DatabaseSync,
): readonly string[] => {
  const issues: string[] = [];
  const auditColumns = new Map(
    (
      database
        .prepare("PRAGMA table_xinfo('mind_audit_events')")
        .all() as SQLiteRow[]
    ).map((row) => [rowString(row, 'name'), row] as const),
  );
  for (const columnName of ['action_id', 'preparation_id', 'task_variant']) {
    const column = auditColumns.get(columnName);
    if (
      column === undefined ||
      rowString(column, 'type').toUpperCase() !== 'TEXT' ||
      rowNumber(column, 'notnull') !== 0 ||
      rowNumber(column, 'pk') !== 0 ||
      rowNumber(column, 'hidden') !== 0
    ) {
      issues.push(`mind_audit_events.${columnName} shape mismatch`);
    }
  }
  const auditTable = database
    .prepare(
      `SELECT sql FROM sqlite_schema
       WHERE type = 'table' AND name = 'mind_audit_events'`,
    )
    .get() as SQLiteRow | undefined;
  const auditTableSql =
    auditTable === undefined || auditTable['sql'] === null
      ? ''
      : rowString(auditTable, 'sql').replace(/\s+/gu, ' ').trim();
  const v2IndexCoherenceConstraint =
    'CHECK ( (action_id IS NULL AND preparation_id IS NULL AND task_variant IS NULL) OR (action_id IS NOT NULL AND preparation_id IS NOT NULL AND task_variant IS NOT NULL) )';
  if (!auditTableSql.includes(v2IndexCoherenceConstraint)) {
    issues.push('mind_audit_events v2 all-or-none index constraint is missing');
  }
  const expectedObjects = referenceV14TaskSchemaObjects();
  const actualObjects = readV14TaskSchemaObjects(database);
  if (canonicalJson(actualObjects) !== canonicalJson(expectedObjects)) {
    issues.push('task journal table/index/trigger manifest mismatch');
  }
  return issues;
};

const v14MigrationShape = (database: DatabaseSync): V14MigrationShape => {
  const auditColumns = new Set(
    (
      database
        .prepare("PRAGMA table_info('mind_audit_events')")
        .all() as SQLiteRow[]
    ).map((row) => rowString(row, 'name')),
  );
  const v14AuditColumns = ['action_id', 'preparation_id', 'task_variant'];
  const auditColumnCount = v14AuditColumns.filter((column) =>
    auditColumns.has(column),
  ).length;
  const taskTables = new Set(
    (
      database
        .prepare(
          `SELECT name FROM sqlite_schema
           WHERE type = 'table' AND name IN (
             'minds_task_preparations', 'minds_task_control_events',
             'minds_task_notification_events', 'minds_operational_results'
           )`,
        )
        .all() as SQLiteRow[]
    ).map((row) => rowString(row, 'name')),
  );
  if (auditColumnCount === 0 && taskTables.size === 0) {
    return 'released_pre_v14';
  }
  if (
    auditColumnCount === v14AuditColumns.length &&
    taskTables.size === V14_TASK_AUTHORITY_TABLES.length &&
    v14TaskAuthoritySchemaIssues(database).length === 0
  ) {
    return 'committed_v14_with_stale_stamp';
  }
  return 'inconsistent';
};

const v3MigrationShape = (database: DatabaseSync): V3MigrationShape => {
  const gateColumns = new Set(
    (
      database
        .prepare("PRAGMA table_info('gate_receipts')")
        .all() as SQLiteRow[]
    ).map((row) => rowString(row, 'name')),
  );
  const v4GateColumns = [
    'receipt_format_version',
    'execution_input_json',
    'execution_input_digest',
  ];
  const addedGateColumnCount = v4GateColumns.filter((column) =>
    gateColumns.has(column),
  ).length;

  const uniqueSimulationKeys = (
    database
      .prepare(
        "SELECT name FROM pragma_index_list('simulation_records') WHERE [unique] = 1",
      )
      .all() as SQLiteRow[]
  ).map((row) =>
    (
      database
        .prepare('SELECT name FROM pragma_index_info(?) ORDER BY seqno')
        .all(rowString(row, 'name')) as SQLiteRow[]
    ).map((column) => rowString(column, 'name')),
  );
  const hasGlobalRequestKey = uniqueSimulationKeys.some(
    (columns) => columns.length === 1 && columns[0] === 'request_id',
  );
  const hasScopedRequestKey = uniqueSimulationKeys.some(
    (columns) =>
      columns.length === 2 &&
      columns[0] === 'workspace_id' &&
      columns[1] === 'request_id',
  );

  if (
    addedGateColumnCount === 0 &&
    hasGlobalRequestKey &&
    !hasScopedRequestKey
  ) {
    return 'released_v3';
  }
  if (
    addedGateColumnCount === v4GateColumns.length &&
    !hasGlobalRequestKey &&
    hasScopedRequestKey
  ) {
    return 'committed_v4_with_stale_v3_stamp';
  }
  return 'inconsistent';
};
const JOURNAL_ANCHOR_APPLICATION_ID = 0x43544131;
const SQLITE_HEADER_BYTES = 100;
const SQLITE_HEADER_MAGIC = Buffer.from('SQLite format 3\0', 'binary');

interface PreparedSQLitePath {
  readonly path: string;
  readonly createdByThisOpen: boolean;
  readonly device: number | null;
  readonly inode: number | null;
}

const assertSafeExistingSQLiteFile = (
  filePath: string,
  label: string,
): Stats => {
  const pathStatus = lstatSync(filePath) as Stats;
  if (pathStatus.isSymbolicLink()) fail(`${label} must not be a symbolic link`);
  if (!pathStatus.isFile()) fail(`${label} must be a regular file`);
  if (pathStatus.nlink !== 1) {
    fail(`${label} must not have hard-link aliases`);
  }
  if (realpathSync(filePath) !== filePath) {
    fail(`${label} path must not redirect to an alias`);
  }
  return pathStatus;
};

const createExclusiveSQLiteFile = (filePath: string, label: string): void => {
  let descriptor: number;
  try {
    descriptor = openSync(
      filePath,
      fsConstants.O_WRONLY |
        fsConstants.O_CREAT |
        fsConstants.O_EXCL |
        fsConstants.O_NOFOLLOW,
      0o600,
    );
  } catch (error) {
    fail(
      `${label} could not be created exclusively: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  closeSync(descriptor!);
  assertSafeExistingSQLiteFile(filePath, label);
};

const readSQLiteHeader = (
  filePath: string,
  label: string,
): { readonly applicationId: number; readonly userVersion: number } => {
  let descriptor: number;
  try {
    descriptor = openSync(
      filePath,
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW,
    );
  } catch (error) {
    return fail(
      `${label} could not be opened without following links: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    const status = fstatSync(descriptor);
    if (!status.isFile() || status.nlink !== 1) {
      return fail(`${label} must be a single-link regular file`);
    }
    if (status.size < SQLITE_HEADER_BYTES) {
      return fail(`${label} is not a complete SQLite database`);
    }
    const header = Buffer.alloc(SQLITE_HEADER_BYTES);
    let offset = 0;
    while (offset < header.length) {
      const bytesRead = readSync(
        descriptor,
        header,
        offset,
        header.length - offset,
        offset,
      );
      if (bytesRead === 0) {
        return fail(`${label} ended before its SQLite header was complete`);
      }
      offset += bytesRead;
    }
    if (!header.subarray(0, SQLITE_HEADER_MAGIC.length).equals(SQLITE_HEADER_MAGIC)) {
      return fail(`${label} does not have a valid SQLite header`);
    }
    return {
      userVersion: header.readUInt32BE(60),
      applicationId: header.readUInt32BE(68),
    };
  } finally {
    closeSync(descriptor);
  }
};

const canonicalDatabasePath = (
  databasePath: string,
  allowInMemory: boolean,
  inspectOnly: boolean,
): PreparedSQLitePath => {
  if (databasePath === ':memory:') {
    if (!allowInMemory) {
      fail('in-memory SQLite requires explicit test-only authorization');
    }
    return {
      path: databasePath,
      createdByThisOpen: true,
      device: null,
      inode: null,
    };
  }
  if (!isAbsolute(databasePath)) fail('SQLite database path must be absolute');
  const parent = dirname(databasePath);
  if (!existsSync(parent)) {
    if (inspectOnly) fail('inspection database parent does not exist');
    mkdirSync(parent, { recursive: true, mode: 0o700 });
  }
  const canonicalParent = realpathSync(parent);
  if (canonicalParent !== parent) {
    fail('SQLite database parent must be a canonical path');
  }
  const filePath = join(canonicalParent, basename(databasePath));
  if (existsSync(filePath)) {
    const status = assertSafeExistingSQLiteFile(
      filePath,
      'SQLite database file',
    );
    return {
      path: filePath,
      createdByThisOpen: false,
      device: status.dev,
      inode: status.ino,
    };
  }
  if (inspectOnly) fail('inspection database does not exist');
  createExclusiveSQLiteFile(filePath, 'SQLite database file');
  const status = assertSafeExistingSQLiteFile(filePath, 'SQLite database file');
  return {
    path: filePath,
    createdByThisOpen: true,
    device: status.dev,
    inode: status.ino,
  };
};

const preflightExistingDatabase = (
  databasePath: string,
  allowSchemaMigration: boolean,
  inspectOnly: boolean,
): { readonly applicationId: number; readonly userVersion: number } => {
  // Parse the fixed SQLite header through an O_NOFOLLOW read-only descriptor.
  // Opening SQLite itself can create WAL shared-memory sidecars even when the
  // connection is read-only, so rejected artifacts must never reach SQLite.
  const header = readSQLiteHeader(
    databasePath,
    'SQLite database file',
  );
  const { applicationId, userVersion } = header;
  if (applicationId === 0) {
    if (inspectOnly) return header;
    fail(
      'an existing unclaimed SQLite database cannot be adopted by an ordinary Continuum open',
    );
  }
  if (applicationId !== CONTINUUM_SQLITE_APPLICATION_ID) {
    fail('SQLite application_id belongs to a different product');
  }
  if (userVersion > CONTINUUM_SQLITE_SCHEMA_VERSION) {
    fail('SQLite schema version is newer than this Continuum build');
  }
  if (userVersion < CONTINUUM_SQLITE_SCHEMA_VERSION) {
    if (inspectOnly) return header;
    // Schema 13 remains an intentionally supported compatibility profile.
    // Ordinary local development and existing product capabilities may keep
    // using it; only Schema-14 task authority is unavailable.
    if (userVersion === 13 && !allowSchemaMigration) return header;
    if (!allowSchemaMigration) {
      fail(
        `SQLite schema migration from version ${String(userVersion)} requires explicit allowSchemaMigration authorization`,
      );
    }
    if (!MIGRATABLE_SCHEMA_VERSIONS.has(userVersion)) {
      fail(
        `SQLite schema version ${String(userVersion)} predates this Continuum build; no released migration path exists for pre-release databases`,
      );
    }
  }
  return header;
};

const canonicalJournalAnchorPath = (
  rawAnchorPath: string | undefined,
  databasePath: string,
  allowBootstrap: boolean,
  inspectOnly: boolean,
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
    if (inspectOnly) fail('an inspection open cannot create a journal anchor');
    createExclusiveSQLiteFile(anchorPath, 'journal anchor file');
  } else {
    assertSafeExistingSQLiteFile(anchorPath, 'journal anchor file');
    const { applicationId } = readSQLiteHeader(
      anchorPath,
      'journal anchor file',
    );
    if (applicationId === 0) {
      fail(
        'an existing unclaimed journal anchor cannot be adopted; bootstrap must create the file exclusively',
      );
    }
    if (applicationId !== JOURNAL_ANCHOR_APPLICATION_ID) {
      fail('journal anchor belongs to a different product');
    }
  }
  if (existsSync(databasePath)) {
    const databaseStatus = assertSafeExistingSQLiteFile(
      databasePath,
      'SQLite database file',
    );
    const anchorStatus = assertSafeExistingSQLiteFile(
      anchorPath,
      'journal anchor file',
    );
    if (
      databaseStatus.dev === anchorStatus.dev &&
      databaseStatus.ino === anchorStatus.ino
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

/**
 * Read-only v13 pair verification used before an explicitly authorized
 * migration opens the source writable. The normal Store verifier rehearses
 * all primary authority in an in-memory clone; this companion check binds
 * that exact primary instance/head vector to its existing external v4
 * Anchor. It deliberately does not upgrade, checkpoint, rebuild, or change
 * journal mode.
 */
const verifyV13JournalAnchorPairBeforeMigration = (
  databasePath: string,
  anchorPath: string,
): void => {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  const anchor = new DatabaseSync(anchorPath, { readOnly: true });
  try {
    const anchorApplication = anchor.prepare('PRAGMA application_id').get() as
      | SQLiteRow
      | undefined;
    if (
      anchorApplication === undefined ||
      rowNumber(anchorApplication, 'application_id') !==
        JOURNAL_ANCHOR_APPLICATION_ID
    ) {
      fail('journal anchor belongs to a different product');
    }
    const instance = database
      .prepare('SELECT instance_id FROM continuum_instance WHERE singleton = 1')
      .get() as SQLiteRow | undefined;
    const requiredInstance =
      instance ?? fail('primary database has no instance identity');
    const instanceId = rowString(requiredInstance, 'instance_id');
    const bindingCount = rowNumber(
      database
        .prepare(
          `SELECT COUNT(*) AS binding_count FROM journal_anchor_bindings
           WHERE database_instance_id = ?`,
        )
        .get(instanceId) as SQLiteRow,
      'binding_count',
    );
    if (bindingCount < 1) fail('primary database has no Anchor binding');
    const meta = anchor
      .prepare(
        `SELECT database_instance_id FROM anchor_meta WHERE singleton = 1`,
      )
      .get() as SQLiteRow | undefined;
    if (
      meta === undefined ||
      rowString(meta, 'database_instance_id') !== instanceId
    ) {
      fail('journal anchor is bound to a different database instance');
    }
    const checkpoint = anchor
      .prepare(
        `SELECT database_instance_id, heads_json, heads_digest
         FROM anchor_checkpoints
         ORDER BY checkpoint_sequence DESC LIMIT 1`,
      )
      .get() as SQLiteRow | undefined;
    if (
      checkpoint === undefined ||
      rowString(checkpoint, 'database_instance_id') !== instanceId
    ) {
      fail('journal anchor checkpoint has a foreign instance identity');
    }
    const requiredCheckpoint =
      checkpoint ?? fail('journal anchor contains no checkpoint');
    const storedJson = rowString(requiredCheckpoint, 'heads_json');
    const storedDigest = rowString(requiredCheckpoint, 'heads_digest');
    const payload = jsonObject(storedJson, 'pre-migration journal anchor');
    if (
      canonicalJson(payload) !== storedJson ||
      sha256CanonicalJson(payload) !== storedDigest
    ) {
      fail('journal anchor checkpoint digest mismatch');
    }
    const migrationAnchorVersion = Array.isArray(payload)
      ? 1
      : (payload as Record<string, JsonValue>)['version'];
    if (migrationAnchorVersion !== 4) {
      fail(
        'Schema 13 migration requires an existing Anchor v4 checkpoint covering every v13 authority journal',
      );
    }

    const workspaceHeads = (
      database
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
        .all() as SQLiteRow[]
    ).map((row) => ({
      workspaceId: rowString(row, 'workspace_id'),
      sequence: rowNumber(row, 'sequence'),
      digest: rowString(row, 'digest'),
    }));
    const authorityHeads = (
      journals: readonly (readonly [string, string])[],
    ): readonly JsonValue[] =>
      journals
        .map(([table, sequenceColumn]) => {
          const count = rowNumber(
            database
              .prepare(`SELECT COUNT(*) AS row_count FROM ${table}`)
              .get() as SQLiteRow,
            'row_count',
          );
          if (count === 0) {
            return {
              journal: table,
              rows: 0,
              tailDigest: GENESIS_DIGEST,
            } as JsonValue;
          }
          const tail = database
            .prepare(
              sequenceColumn === 'rowid'
                ? `SELECT rowid AS anchor_order, * FROM ${table} ORDER BY rowid DESC LIMIT 1`
                : `SELECT * FROM ${table} ORDER BY ${sequenceColumn} DESC LIMIT 1`,
            )
            .get() as SQLiteRow | undefined;
          if (tail === undefined) fail(`authority journal ${table} lost its tail`);
          return {
            journal: table,
            rows: count,
            tailDigest: sha256CanonicalJson(tail as unknown as JsonValue),
          } as JsonValue;
        })
        .sort((left, right) =>
          compareCanonicalStrings(
            (left as Record<string, JsonValue>)['journal'] as string,
            (right as Record<string, JsonValue>)['journal'] as string,
          ),
        );
    const v2Heads = (): readonly JsonValue[] => {
      const heads: JsonValue[] = [];
      for (const [table, sequenceColumn, digestColumn] of V2_AUXILIARY_JOURNALS) {
        const row = database
          .prepare(
            `SELECT COUNT(*) AS row_count,
                    (SELECT ${digestColumn} FROM ${table}
                      ORDER BY ${sequenceColumn} DESC LIMIT 1) AS tail_digest
             FROM ${table}`,
          )
          .get() as SQLiteRow;
        const count = rowNumber(row, 'row_count');
        if (count === 0) continue;
        heads.push({
          journal: table,
          rows: count,
          tailDigest: rowString(row, 'tail_digest'),
        });
      }
      return heads.sort((left, right) =>
        compareCanonicalStrings(
          (left as Record<string, JsonValue>)['journal'] as string,
          (right as Record<string, JsonValue>)['journal'] as string,
        ),
      );
    };

    const currentPayload: JsonValue = Array.isArray(payload)
      ? (workspaceHeads as unknown as JsonValue)
      : ((): JsonValue => {
          const object = payload as Record<string, JsonValue>;
          const version = object['version'];
          if (version === 2) {
            return {
              version: 2,
              heads: workspaceHeads,
              journals: v2Heads(),
            } as unknown as JsonValue;
          }
          if (version === 3) {
            return {
              version: 3,
              heads: workspaceHeads,
              journals: authorityHeads(V3_AUTHORITY_JOURNALS),
            } as unknown as JsonValue;
          }
          if (version === 4) {
            return {
              version: 4,
              heads: workspaceHeads,
              journals: authorityHeads(V4_AUTHORITY_JOURNALS),
            } as unknown as JsonValue;
          }
          return fail(
            'v13 migration requires an Anchor payload in the v1-v4 range',
          );
        })();
    if (sha256CanonicalJson(currentPayload) !== storedDigest) {
      fail('journal anchor does not match the current v13 authority heads');
    }
  } catch (error) {
    fail(
      `pre-migration v13 database/Anchor verification failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    database.close();
    anchor.close();
  }
};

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
  readonly #schemaProfile: SQLiteSchemaProfile;
  #mode: StoreMode = 'READ_WRITE';
  #issues: string[] = [];
  #fts5 = false;
  #journalAnchorVerified = false;
  #journalAnchorAdmissionComplete = false;
  #lockedByAnotherProcess = false;
  #journalAnchorCoverage:
    | 'not_configured'
    | 'memory_journal_only'
    | 'registered_authority_journals_v2'
    | 'registered_authority_journals_v3'
    | 'all_authority_journals' = 'not_configured';
  #journalAnchorPayloadVersion: 1 | 2 | 3 | 4 | 5 = 5;
  #transactionDepth = 0;
  #authorityWritePermitDepth = 0;
  readonly #inspectOnly: boolean;
  readonly #migrationRehearsal: boolean;
  #inspectedSchemaVersion: number | null = null;

  private constructor(
    databasePath: string,
    database: DatabaseSync,
    clock: () => string,
    journalAnchorPath: string | null,
    schemaProfile: SQLiteSchemaProfile,
    inspectOnly = false,
    migrationRehearsal = false,
  ) {
    this.#databasePath = databasePath;
    this.#database = database;
    this.#clock = clock;
    this.#journalAnchorPath = journalAnchorPath;
    this.#schemaProfile = schemaProfile;
    this.#inspectOnly = inspectOnly;
    this.#migrationRehearsal = migrationRehearsal;
  }

  static open(options: SQLiteStoreOptions): ContinuumSQLiteStore {
    const inspectOnly = options.inspectOnly === true;
    if (inspectOnly && options.allowJournalAnchorBootstrap === true) {
      throw new Error('an inspection open cannot bootstrap an anchor');
    }
    if (inspectOnly && options.allowSchemaMigration === true) {
      throw new Error('an inspection open cannot authorize schema migration');
    }
    if (
      options.allowJournalAnchorReplacement === true &&
      options.allowJournalAnchorBootstrap !== true
    ) {
      throw new Error(
        'journal anchor replacement requires explicit bootstrap authorization too',
      );
    }
    if (
      options.journalAnchorPath !== undefined &&
      !existsSync(options.journalAnchorPath) &&
      options.allowJournalAnchorBootstrap !== true
    ) {
      throw new Error(
        'journal anchor does not exist; bootstrap must be explicit',
      );
    }
    const preparedDatabase = canonicalDatabasePath(
      options.databasePath,
      options.allowInMemory === true,
      inspectOnly,
    );
    const databasePath = preparedDatabase.path;
    let existingHeader:
      | { readonly applicationId: number; readonly userVersion: number }
      | null = null;
    if (
      databasePath !== ':memory:' &&
      !preparedDatabase.createdByThisOpen
    ) {
      existingHeader = preflightExistingDatabase(
        databasePath,
        options.allowSchemaMigration === true,
        inspectOnly,
      );
    }
    if (
      options.requireMindsTaskAuthority === true &&
      existingHeader !== null &&
      existingHeader.userVersion < 14
    ) {
      throw new Error(
        'MINDS_TASK_MIGRATION_REQUIRED: Schema 14 Minds task authority is unavailable',
      );
    }
    const schemaProfile: SQLiteSchemaProfile =
      existingHeader !== null &&
      existingHeader.userVersion === 13 &&
      options.allowSchemaMigration !== true
        ? 'existing_v13_compat'
        : existingHeader !== null && existingHeader.userVersion < 14
          ? 'migrate_v13_to_v14'
          : 'current_v14';
    if (
      !inspectOnly &&
      options.allowSchemaMigration === true &&
      existingHeader !== null &&
      existingHeader.userVersion < CONTINUUM_SQLITE_SCHEMA_VERSION
    ) {
      // Explicit migration authority is not authority to rewrite a damaged
      // artifact. Serialize a transactionally consistent read-only view into
      // memory, rehearse the exact released migration there, and run the full
      // current verifier before opening the source writable. This avoids
      // duplicating one verifier per historical schema and also proves the
      // migration itself can produce a coherent current database.
      const source = new DatabaseSync(databasePath, {
        enableForeignKeyConstraints: true,
        enableDoubleQuotedStringLiterals: false,
        allowExtension: false,
        timeout: options.timeoutMs ?? 5_000,
        readBigInts: false,
        returnArrays: false,
        allowBareNamedParameters: true,
        allowUnknownNamedParameters: false,
        defensive: true,
        readOnly: true,
      });
      let serialized: Uint8Array;
      try {
        if (
          existingHeader.userVersion === 13 &&
          options.journalAnchorPath === undefined
        ) {
          const bindingCount = rowNumber(
            source
              .prepare(
                'SELECT COUNT(*) AS binding_count FROM journal_anchor_bindings',
              )
              .get() as SQLiteRow,
            'binding_count',
          );
          if (bindingCount > 0) {
            fail(
              'Anchor-bound Schema 13 migration requires its existing Anchor path',
            );
          }
        }
        serialized = Uint8Array.from(
          (
            source as DatabaseSync & { serialize(): Uint8Array }
          ).serialize(),
        );
      } finally {
        source.close();
      }
      // A serialized WAL-mode header asks the deserialized in-memory image
      // to open sidecar files beside `:memory:`, which SQLite correctly
      // refuses. The rehearsal image has no sidecars: switch only the copy's
      // header read/write versions to rollback format before deserializing.
      if (serialized.byteLength >= SQLITE_HEADER_BYTES) {
        serialized[18] = 1;
        serialized[19] = 1;
      }
      const rehearsalDatabase = new DatabaseSync(':memory:', {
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
      (
        rehearsalDatabase as DatabaseSync & {
          deserialize(data: Uint8Array): void;
        }
      ).deserialize(serialized);
      const rehearsal = new ContinuumSQLiteStore(
        ':memory:',
        rehearsalDatabase,
        options.clock ?? (() => new Date().toISOString()),
        null,
        'migrate_v13_to_v14',
        false,
        true,
      );
      try {
        rehearsal.#installAuthorizer();
        rehearsal.#initialize(false, false, true, false);
        const status = rehearsal.status();
        if (status.mode !== 'READ_WRITE') {
          fail(
            `refusing schema migration because pre-migration authority verification failed: ${status.issues.join('; ')}`,
          );
        }
      } finally {
        rehearsal.close();
      }
    }
    if (
      options.allowSchemaMigration === true &&
      existingHeader?.userVersion === 13 &&
      options.journalAnchorPath !== undefined &&
      existsSync(options.journalAnchorPath)
    ) {
      const preflightAnchorPath = canonicalJournalAnchorPath(
        options.journalAnchorPath,
        databasePath,
        false,
        true,
      );
      if (preflightAnchorPath === null) {
        fail('pre-migration v13 Anchor path unexpectedly resolved to null');
      }
      verifyV13JournalAnchorPairBeforeMigration(
        databasePath,
        preflightAnchorPath ??
          fail('pre-migration v13 Anchor path unexpectedly resolved to null'),
      );
    }
    const journalAnchorPath = canonicalJournalAnchorPath(
      options.journalAnchorPath,
      databasePath,
      options.allowJournalAnchorBootstrap === true,
      inspectOnly,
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
      ...(inspectOnly ? { readOnly: true } : {}),
    });
    if (databasePath !== ':memory:') {
      try {
        const openedStatus = assertSafeExistingSQLiteFile(
          databasePath,
          'SQLite database file',
        );
        if (
          openedStatus.dev !== preparedDatabase.device ||
          openedStatus.ino !== preparedDatabase.inode
        ) {
          fail('SQLite database path changed identity while it was opening');
        }
      } catch (error) {
        database.close();
        throw error;
      }
    }
    const store = new ContinuumSQLiteStore(
      databasePath,
      database,
      options.clock ?? (() => new Date().toISOString()),
      journalAnchorPath,
      schemaProfile,
      inspectOnly,
    );
    try {
      store.#installAuthorizer();
      store.#initialize(
        options.allowJournalAnchorBootstrap === true,
        options.allowJournalAnchorReplacement === true,
        options.allowSchemaMigration === true,
        preparedDatabase.createdByThisOpen,
      );
      return store;
    } catch (error) {
      /**
       * Contention can surface anywhere in the open sequence — the
       * journal-mode pragma, the schema exec, the projection rebuild. A
       * busy database is not a damaged one, and reporting it as an
       * authority integrity failure told the owner their journal may have
       * been tampered with when they had simply left the app running.
       */
      if (isDatabaseBusy(error)) {
        store.#markLockedByAnotherProcess();
        return store;
      }
      database.close();
      throw error;
    }
  }

  /** Contention, not damage: the data is fine and another process has it. */
  #markLockedByAnotherProcess(): void {
    this.#mode = 'LOCKED_BY_ANOTHER_PROCESS';
    this.#issues = [
      'another process holds the write lock on this database; Continuum is not reporting damage — close the other Continuum (API, desktop app, worker, or CLI) and reopen',
    ];
    try {
      this.#database.exec('PRAGMA query_only = ON');
    } catch {
      // Even the pragma can be refused while locked; the mode is what
      // callers act on.
    }
  }

  /** Schema version observed by an inspection open; null otherwise. */
  get inspectedSchemaVersion(): number | null {
    return this.#inspectedSchemaVersion;
  }

  #installAuthorizer(): void {
    this.#database.setAuthorizer(
      (actionCode, tableName, _columnName, _databaseName, triggerOrView) => {
        if (!AUTHORITY_WRITE_TABLES.has(tableName ?? '')) {
          return constants.SQLITE_OK;
        }
        const writesAuthority =
          actionCode === constants.SQLITE_INSERT ||
          actionCode === constants.SQLITE_UPDATE ||
          actionCode === constants.SQLITE_DELETE;
        if (!writesAuthority) return constants.SQLITE_OK;

        // Persistent schema code is untrusted input. Even while a narrow
        // application append is permitted, a trigger/view may never turn it
        // into a second authority mutation.
        if (triggerOrView !== null) return constants.SQLITE_DENY;

        // Authority is append-only. No internal permit can authorize a
        // destructive rewrite; released migrations rename/copy instead.
        if (actionCode !== constants.SQLITE_INSERT) {
          return constants.SQLITE_DENY;
        }
        return this.#authorityWritePermitDepth > 0
          ? constants.SQLITE_OK
          : constants.SQLITE_DENY;
      },
    );
  }

  #initialize(
    allowJournalAnchorBootstrap: boolean,
    allowJournalAnchorReplacement: boolean,
    allowSchemaMigration: boolean,
    databaseCreatedByThisOpen: boolean,
  ): void {
    this.#database.exec('PRAGMA foreign_keys = ON');
    this.#database.exec('PRAGMA recursive_triggers = ON');
    this.#database.exec('PRAGMA trusted_schema = OFF');
    this.#database.enableDefensive(true);

    const applicationId = this.#pragmaInteger('application_id');
    const userVersion = this.#pragmaInteger('user_version');
    if (
      applicationId !== 0 &&
      applicationId !== CONTINUUM_SQLITE_APPLICATION_ID
    ) {
      fail('SQLite application_id belongs to a different product');
    }
    if (userVersion > CONTINUUM_SQLITE_SCHEMA_VERSION) {
      fail('SQLite schema version is newer than this Continuum build');
    }
    if (this.#inspectOnly) {
      // Verify what is actually on disk and change nothing about it.
      this.#database.exec('PRAGMA query_only = ON');
      this.#mode = 'READ_ONLY_INTEGRITY_FAILURE';
      this.#fts5 = this.#detectFts5();
      const v14SchemaIssues =
        userVersion === 14
          ? v14TaskAuthoritySchemaIssues(this.#database).map(
              (issue) =>
                `Schema 14 Minds task authority schema shape is incomplete: ${issue}`,
            )
          : [];
      const inspectIssues = [
        ...v14SchemaIssues,
        ...this.#verifyAuthority(),
      ];
      if (userVersion === 3) {
        const migrationShape = v3MigrationShape(this.#database);
        if (migrationShape === 'committed_v4_with_stale_v3_stamp') {
          inspectIssues.push(
            'SQLite schema stamp is v3 but the v4 migration transaction is already committed',
          );
        } else if (migrationShape === 'inconsistent') {
          inspectIssues.push(
            'SQLite schema stamp is v3 but its gate/simulation migration shape is inconsistent',
          );
        }
      }
      this.#issues = inspectIssues;
      this.#inspectedSchemaVersion = userVersion;
      // A clean artifact reports as clean. Only real issues downgrade it.
      if (inspectIssues.length === 0) this.#mode = 'INSPECTION';
      return;
    }
    if (
      userVersion === 14 &&
      v14TaskAuthoritySchemaIssues(this.#database).length > 0
    ) {
      fail(
        `Schema 14 Minds task authority schema shape is incomplete: ${v14TaskAuthoritySchemaIssues(this.#database).join('; ')}`,
      );
    }
    if (applicationId === 0 && !databaseCreatedByThisOpen) {
      fail(
        'an existing unclaimed SQLite database cannot be adopted by an ordinary Continuum open',
      );
    }
    if (userVersion < CONTINUUM_SQLITE_SCHEMA_VERSION) {
      if (
        userVersion !== 0 &&
        !allowSchemaMigration &&
        this.#schemaProfile !== 'existing_v13_compat'
      ) {
        fail(
          `SQLite schema migration from version ${String(userVersion)} requires explicit allowSchemaMigration authorization`,
        );
      }
      if (
        userVersion !== 0 &&
        !MIGRATABLE_SCHEMA_VERSIONS.has(userVersion)
      ) {
        fail(
          `SQLite schema version ${String(userVersion)} predates this Continuum build; no released migration path exists for pre-release databases`,
        );
      }
    }

    // Schema identity is established below before WAL is enabled. Otherwise
    // a second opener can observe application_id/user_version as zero in the
    // main header while the first connection still holds those pages in WAL.
    this.#database.exec('PRAGMA synchronous = FULL');
    // Released migrations are additive and preserve every authority row:
    // v2 gains the principal-system tables directly in their current shape;
    // v3 first gains the three nullable/legacy-compatible gate input columns;
    // v4 gains only the minds_principal_bindings table (created by the main
    // schema below — no dedicated migration script is needed);
    // v5 gains only the six verifiable-agency tables, again by table
    // creation alone. v8 adds only trust_lens_explanations; v9 replaces only
    // the rebuildable agency_records projection with a Workspace-scoped key;
    // v10 adds the Colophon lineage authority and rebuildable projection;
    // v11 adds only the gated append-only Seal verification archive.
    let v13PairMigratedAtomically = false;
    if (this.#schemaProfile === 'existing_v13_compat') {
      if (
        applicationId !== CONTINUUM_SQLITE_APPLICATION_ID ||
        userVersion !== 13
      ) {
        fail('the Schema 13 compatibility profile received a non-v13 database');
      }
      // Deliberately execute no schema/bootstrap/migration SQL here. The
      // frozen v13 verifier below proves the released shape while preserving
      // user_version 13 and Anchor payload v4.
    } else {
      if (applicationId === 0) {
        this.#database.exec(
          `PRAGMA application_id = ${String(CONTINUUM_SQLITE_APPLICATION_ID)}`,
        );
      }
      if (userVersion === 3) {
        const migrationShape = v3MigrationShape(this.#database);
        if (migrationShape === 'released_v3') {
          this.#withAuthorityWritePermit(() =>
            this.#database.exec(CONTINUUM_SQLITE_V3_TO_V4),
          );
        } else if (migrationShape === 'committed_v4_with_stale_v3_stamp') {
          // Historical builds committed the v4 shape and stamped user_version
          // afterwards. Recover only that exact, fully committed shape; a mixed
          // shape is not safe to guess about.
          this.#database.exec('BEGIN IMMEDIATE; PRAGMA user_version = 4; COMMIT;');
        } else {
          fail(
            'SQLite schema v3 has an inconsistent gate/simulation migration shape',
          );
        }
      }
      if (userVersion >= 6 && userVersion <= 8) {
        this.#withAuthorityWritePermit(() =>
          this.#database.exec(CONTINUUM_SQLITE_V6_TO_V9_AGENCY_PROJECTION),
        );
        this.#database.exec(CONTINUUM_SQLITE_V12_TO_V13_AGENCY_STATUS_CHECK);
      } else if (userVersion >= 9 && userVersion <= 12) {
        this.#database.exec(CONTINUUM_SQLITE_V12_TO_V13_AGENCY_STATUS_CHECK);
      }
      if (userVersion !== 0 && userVersion < 14) {
        const migrationShape = v14MigrationShape(this.#database);
        if (migrationShape === 'released_pre_v14') {
          if (
            userVersion === 13 &&
            this.#schemaProfile === 'migrate_v13_to_v14' &&
            this.#journalAnchorPath !== null &&
            !this.#migrationRehearsal
          ) {
            this.#migrateV13PairToV14Atomically();
            v13PairMigratedAtomically = true;
          } else {
            this.#database.exec(CONTINUUM_SQLITE_V13_TO_V14);
          }
        } else if (migrationShape !== 'committed_v14_with_stale_stamp') {
          fail(
            'SQLite schema has an inconsistent partial v14 Minds task migration shape',
          );
        }
      }
      if (!v13PairMigratedAtomically) {
        this.#database.exec(CONTINUUM_SQLITE_SCHEMA);
      }
      if (this.#pragmaInteger('user_version') !== CONTINUUM_SQLITE_SCHEMA_VERSION) {
        this.#database.exec(
          `PRAGMA user_version = ${String(CONTINUUM_SQLITE_SCHEMA_VERSION)}`,
        );
      }
      this.#withAuthorityWritePermit(() =>
        this.#database
          .prepare(
            `INSERT OR IGNORE INTO continuum_instance (
               singleton, instance_id, created_at
             ) VALUES (1, ?, ?)`,
          )
          .run(`cdb_${randomUUID()}`, new Date().toISOString()),
      );
    }
    const anchorBindingCount = rowNumber(
      this.#database
        .prepare(
          'SELECT COUNT(*) AS binding_count FROM journal_anchor_bindings',
        )
        .get() as SQLiteRow,
      'binding_count',
    );
    if (
      !this.#migrationRehearsal &&
      this.#journalAnchorPath === null &&
      anchorBindingCount > 0
    ) {
      this.#fts5 = this.#detectFts5();
      this.#mode = 'READ_ONLY_INTEGRITY_FAILURE';
      this.#issues = [
        'this Continuum database is bound to an external journal anchor; CONTINUUM_JOURNAL_ANCHOR_PATH is required and authority writes are disabled',
        ...this.#verifyAuthority(),
      ];
      this.#database.exec('PRAGMA query_only = ON');
      return;
    }
    // Changing the journal mode rewrites the file. It occurs only after all
    // preflight identity/version gates have accepted the artifact. A new
    // database remains in rollback-journal mode until its identity, schema,
    // version and instance row are durably in the main file.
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
        /**
         * A database another process is writing is BUSY, not corrupt.
         * Reporting it as an authority failure told the owner their
         * append-only journal may have been tampered with when the real
         * cause was launching the app twice — and it gets more likely as
         * the database grows.
         */
        if (isDatabaseBusy(error)) {
          this.#lockedByAnotherProcess = true;
        } else {
          authorityIssues.push(
            `projection replay failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
    if (authorityIssues.length === 0) {
      const anchorIssues = this.#initializeJournalAnchor(
        allowJournalAnchorBootstrap,
        allowJournalAnchorReplacement,
      );
      this.#journalAnchorAdmissionComplete = true;
      authorityIssues.push(...anchorIssues);
    } else if (this.#journalAnchorPath !== null) {
      authorityIssues.push(
        'external journal anchor was not bootstrapped or advanced because complete authority replay verification failed',
      );
    }
    if (this.#lockedByAnotherProcess && authorityIssues.length === 0) {
      this.#markLockedByAnotherProcess();
    } else if (authorityIssues.length > 0) {
      this.#mode = 'READ_ONLY_INTEGRITY_FAILURE';
      this.#issues = authorityIssues;
      this.#database.exec('PRAGMA query_only = ON');
    }

  }

  /**
   * Upgrade an Anchor-bound v13 pair without ever committing a v14 primary
   * beside a v4 Anchor. Both files are forced into rollback-journal mode and
   * written by one ATTACHed SQLite transaction; that is the configuration in
   * which SQLite's super-journal makes a multi-database commit atomic across
   * a process or host interruption. Any DDL, checkpoint, trigger, or COMMIT
   * failure rolls both artifacts back to their complete v13/v4 pair.
   */
  #migrateV13PairToV14Atomically(): void {
    const anchorPath =
      this.#journalAnchorPath ??
      fail('an Anchor-bound Schema 13 migration requires its Anchor path');
    assertSafeExistingSQLiteFile(anchorPath, 'journal anchor file');

    const previousPayloadVersion = this.#journalAnchorPayloadVersion;
    const previousCoverage = this.#journalAnchorCoverage;
    let attached = false;
    try {
      this.#database
        .prepare('ATTACH DATABASE ? AS journal_anchor')
        .run(anchorPath);
      attached = true;

      const anchorApplication = this.#database
        .prepare('PRAGMA journal_anchor.application_id')
        .get() as SQLiteRow | undefined;
      if (
        anchorApplication === undefined ||
        rowNumber(anchorApplication, 'application_id') !==
          JOURNAL_ANCHOR_APPLICATION_ID
      ) {
        fail('journal anchor belongs to a different product');
      }

      // An ATTACHed commit is crash-atomic only when main is a real file and
      // neither participating database uses WAL. Journal-mode conversion is
      // deliberately completed before BEGIN; failure here leaves a valid
      // v13/v4 pair and never enters the schema transaction.
      const mainJournal = this.#database
        .prepare('PRAGMA main.journal_mode = DELETE')
        .get() as SQLiteRow | undefined;
      const anchorJournal = this.#database
        .prepare('PRAGMA journal_anchor.journal_mode = DELETE')
        .get() as SQLiteRow | undefined;
      if (
        mainJournal === undefined ||
        anchorJournal === undefined ||
        rowString(mainJournal, 'journal_mode').toLowerCase() !== 'delete' ||
        rowString(anchorJournal, 'journal_mode').toLowerCase() !== 'delete'
      ) {
        fail(
          'atomic Schema 13 migration requires DELETE journal mode for primary and Anchor',
        );
      }
      this.#database.exec('PRAGMA main.synchronous = FULL');
      this.#database.exec('PRAGMA journal_anchor.synchronous = FULL');
      // Acquire both write reservations before the final pair verification.
      // A concurrent v13 writer therefore cannot advance either artifact in
      // the verification-to-migration interval.
      this.#database.exec('BEGIN IMMEDIATE');

      const integrityMessages = (
        this.#database
          .prepare('PRAGMA journal_anchor.integrity_check')
          .all() as SQLiteRow[]
      ).map((row) => rowString(row, 'integrity_check'));
      if (
        integrityMessages.length !== 1 ||
        integrityMessages[0] !== 'ok'
      ) {
        fail(
          `journal anchor integrity_check failed: ${integrityMessages.join('; ')}`,
        );
      }

      const instance = this.#database
        .prepare(
          'SELECT instance_id FROM continuum_instance WHERE singleton = 1',
        )
        .get() as SQLiteRow | undefined;
      if (instance === undefined) {
        fail('primary database has no Continuum instance identity');
      }
      const requiredInstance =
        instance ?? fail('primary database has no Continuum instance identity');
      const instanceId = rowString(requiredInstance, 'instance_id');
      const bindingCount = rowNumber(
        this.#database
          .prepare(
            `SELECT COUNT(*) AS binding_count FROM journal_anchor_bindings
             WHERE database_instance_id = ?`,
          )
          .get(instanceId) as SQLiteRow,
        'binding_count',
      );
      if (bindingCount < 1) {
        fail('primary database has no binding to its journal anchor');
      }
      const meta = this.#database
        .prepare(
          `SELECT database_instance_id FROM journal_anchor.anchor_meta
           WHERE singleton = 1`,
        )
        .get() as SQLiteRow | undefined;
      if (
        meta === undefined ||
        rowString(meta, 'database_instance_id') !== instanceId
      ) {
        fail('journal anchor is bound to a different database instance');
      }
      const checkpoint = this.#database
        .prepare(
          `SELECT database_instance_id, heads_json, heads_digest
           FROM journal_anchor.anchor_checkpoints
           ORDER BY checkpoint_sequence DESC LIMIT 1`,
        )
        .get() as SQLiteRow | undefined;
      if (
        checkpoint === undefined ||
        rowString(checkpoint, 'database_instance_id') !== instanceId
      ) {
        fail('journal anchor checkpoint has a foreign database instance');
      }
      const requiredCheckpoint =
        checkpoint ?? fail('journal anchor contains no checkpoint');
      const storedJson = rowString(requiredCheckpoint, 'heads_json');
      const storedDigest = rowString(requiredCheckpoint, 'heads_digest');
      const storedPayload = jsonObject(
        storedJson,
        'atomic v13 migration Anchor payload',
      );
      const isV1 = Array.isArray(storedPayload);
      const payloadVersion = isV1
        ? 1
        : (storedPayload as Record<string, unknown>)['version'];
      if (
        isV1 ||
        Object.keys(storedPayload as Record<string, unknown>)
          .sort()
          .join(',') !== 'heads,journals,version' ||
        payloadVersion !== 4
      ) {
        fail(
          'Schema 13 migration requires an existing Anchor v4 checkpoint covering every v13 authority journal',
        );
      }
      this.#parseJournalAnchorHeads(
        isV1
          ? storedJson
          : canonicalJson(
              (storedPayload as Record<string, unknown>)['heads'] as JsonValue,
            ),
      );
      if (
        canonicalJson(storedPayload) !== storedJson ||
        sha256CanonicalJson(storedPayload) !== storedDigest
      ) {
        fail('journal anchor checkpoint digest mismatch');
      }
      const heads = this.#currentJournalAnchorHeads();
      const currentPayload: JsonValue =
        payloadVersion === 1
          ? (heads as unknown as JsonValue)
          : payloadVersion === 2
            ? this.#journalAnchorPayloadV2(heads)
            : payloadVersion === 3
              ? this.#journalAnchorPayloadV3(heads)
              : this.#journalAnchorPayloadV4(heads);
      if (sha256CanonicalJson(currentPayload) !== storedDigest) {
        fail('journal anchor does not match the current Schema 13 authority heads');
      }

      try {
        this.#database.exec(CONTINUUM_SQLITE_V13_TO_V14_BODY);
        if (v14MigrationShape(this.#database) !== 'committed_v14_with_stale_stamp') {
          fail('Schema 14 migration did not produce the complete released shape');
        }

        this.#journalAnchorCoverage = 'all_authority_journals';
        this.#journalAnchorPayloadVersion = 5;
        const createdAt = CanonicalTimestampSchema.parse(this.#clock());
        const v5Heads = this.#currentJournalAnchorHeads();
        const expectedPayload = this.#journalAnchorPayloadV5(v5Heads);
        const expectedJson = canonicalJson(expectedPayload);
        const expectedDigest = sha256CanonicalJson(expectedPayload);
        this.#withAuthorityWritePermit(() =>
          this.#appendJournalAnchorCheckpointInTransaction(
            instanceId,
            createdAt,
            true,
          ),
        );
        const appended = this.#database
          .prepare(
            `SELECT database_instance_id, heads_json, heads_digest
             FROM journal_anchor.anchor_checkpoints
             ORDER BY checkpoint_sequence DESC LIMIT 1`,
          )
          .get() as SQLiteRow | undefined;
        if (
          appended === undefined ||
          rowString(appended, 'database_instance_id') !== instanceId ||
          rowString(appended, 'heads_json') !== expectedJson ||
          rowString(appended, 'heads_digest') !== expectedDigest
        ) {
          fail('Anchor v5 checkpoint was not durably staged with Schema 14');
        }
        this.#database.exec('COMMIT');
      } catch (error) {
        if (this.#database.isTransaction) this.#database.exec('ROLLBACK');
        this.#journalAnchorPayloadVersion = previousPayloadVersion;
        this.#journalAnchorCoverage = previousCoverage;
        throw error;
      }
    } catch (error) {
      throw new Error(
        `atomic Schema 13 database/Anchor migration failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      if (this.#database.isTransaction) {
        this.#database.exec('ROLLBACK');
      }
      if (attached) {
        this.#database.exec('DETACH DATABASE journal_anchor');
      }
    }
  }

  #appendJournalAnchorBindingInTransaction(
    databaseInstanceId: string,
    bindingKind: 'initial' | 'replacement',
    blessedAt: string,
  ): void {
    const canonical = {
      databaseInstanceId,
      bindingKind,
      blessedAt: CanonicalTimestampSchema.parse(blessedAt),
    };
    this.#database
      .prepare(
        `INSERT INTO journal_anchor_bindings (
           database_instance_id, binding_kind, blessed_at, record_digest
         ) VALUES (?, ?, ?, ?)`,
      )
      .run(
        canonical.databaseInstanceId,
        canonical.bindingKind,
        canonical.blessedAt,
        sha256CanonicalJson(canonical),
      );
  }

  #initializeJournalAnchor(
    allowBootstrap: boolean,
    allowReplacement: boolean,
  ): string[] {
    if (this.#journalAnchorPath === null) return [];
    const issues: string[] = [];
    try {
      // Revalidate immediately before ATTACH so a path swap cannot silently
      // redirect the separately trusted anchor after the open preflight.
      assertSafeExistingSQLiteFile(
        this.#journalAnchorPath,
        'journal anchor file',
      );
      this.#database
        .prepare('ATTACH DATABASE ? AS journal_anchor')
        .run(this.#journalAnchorPath);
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
      // Identity and bootstrap eligibility are now proven. Only now may
      // journal-mode setup or schema creation mutate the anchor artifact.
      this.#database.exec('PRAGMA journal_anchor.synchronous = FULL');
      this.#database.exec('PRAGMA journal_anchor.journal_mode = DELETE');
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
      let bindingCount = rowNumber(
        this.#database
          .prepare(
            'SELECT COUNT(*) AS binding_count FROM journal_anchor_bindings',
          )
          .get() as SQLiteRow,
        'binding_count',
      );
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
        if (bindingCount > 0 && !allowReplacement) {
          return [
            'the primary database was already bound to an external journal anchor; replacing a missing anchor requires separate explicit replacement authorization and a verified recovery baseline',
          ];
        }
        this.#database.exec('BEGIN IMMEDIATE');
        try {
          const createdAt = CanonicalTimestampSchema.parse(this.#clock());
          this.#journalAnchorCoverage = 'all_authority_journals';
          this.#journalAnchorPayloadVersion =
            this.#schemaProfile === 'existing_v13_compat' ? 4 : 5;
          this.#withAuthorityWritePermit(() => {
            this.#database
              .prepare(
                `INSERT INTO journal_anchor.anchor_meta (
                   singleton, database_instance_id, created_at
                 ) VALUES (1, ?, ?)`,
              )
              .run(instanceId, createdAt);
            this.#appendJournalAnchorBindingInTransaction(
              instanceId,
              bindingCount === 0 ? 'initial' : 'replacement',
              createdAt,
            );
            this.#appendJournalAnchorCheckpointInTransaction(
              instanceId,
              createdAt,
              true,
            );
          });
          this.#database.exec('COMMIT');
          bindingCount += 1;
        } catch (error) {
          if (this.#database.isTransaction) this.#database.exec('ROLLBACK');
          this.#journalAnchorCoverage = 'not_configured';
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
      const storedJson = rowString(checkpoint, 'heads_json');
      const storedDigest = rowString(checkpoint, 'heads_digest');
      Sha256DigestSchema.parse(storedDigest);
      /**
       * Anchor payload versions. v1 stored the workspace head vector alone
       * and therefore covers only memory_events; v2 also covers every
       * auxiliary authority journal, so an agency declaration or an
       * executed action can no longer be rolled back undetected.
       *
       * A v1 anchor is NOT treated as corrupt — it verifies exactly what it
       * claims to. Its reduced coverage is reported instead, so an owner
       * upgrading Continuum is told to re-bootstrap rather than finding
       * their product read-only.
       */
      const rawPayload = jsonObject(storedJson, 'journal anchor payload');
      const isV1 = Array.isArray(rawPayload);
      const payloadVersion = isV1
        ? 1
        : (rawPayload as Record<string, unknown>)['version'];
      if (
        !isV1 &&
        ((payloadVersion === 5
          ? Object.keys(rawPayload as Record<string, unknown>)
              .sort()
              .join(',') !== 'heads,journals,protocol,version' ||
            (rawPayload as Record<string, unknown>)['protocol'] !==
              'continuum.journal-anchor.v5'
          : Object.keys(rawPayload as Record<string, unknown>)
              .sort()
              .join(',') !== 'heads,journals,version') ||
          (payloadVersion !== 2 &&
            payloadVersion !== 3 &&
            payloadVersion !== 4 &&
            payloadVersion !== 5))
      ) {
        return fail('journal anchor payload version or shape is unsupported');
      }
      // Parse for shape/canonical validation even though the digest comparison
      // below uses the complete versioned payload.
      this.#parseJournalAnchorHeads(
        isV1
          ? storedJson
          : canonicalJson(
              (rawPayload as Record<string, unknown>)['heads'] as JsonValue,
            ),
      );
      if (
        canonicalJson(rawPayload) !== storedJson ||
        sha256CanonicalJson(rawPayload) !== storedDigest
      ) {
        return fail('journal anchor checkpoint digest mismatch');
      }
      this.#journalAnchorCoverage =
        payloadVersion === 1
          ? 'memory_journal_only'
          : payloadVersion === 2
            ? 'registered_authority_journals_v2'
            : payloadVersion === 3
            ? 'registered_authority_journals_v3'
            : 'all_authority_journals';
      this.#journalAnchorPayloadVersion = payloadVersion as 1 | 2 | 3 | 4 | 5;
      const currentHeads = this.#currentJournalAnchorHeads();
      const currentPayload: JsonValue =
        payloadVersion === 1
          ? (currentHeads as unknown as JsonValue)
          : payloadVersion === 2
            ? this.#journalAnchorPayloadV2(currentHeads)
            : payloadVersion === 3
              ? this.#journalAnchorPayloadV3(currentHeads)
              : payloadVersion === 4
                ? this.#journalAnchorPayloadV4(currentHeads)
                : this.#journalAnchorPayloadV5(currentHeads);
      const currentDigest = sha256CanonicalJson(currentPayload);
      const incompleteSchema14Pair =
        this.#pragmaInteger('user_version') === 14 && payloadVersion !== 5;
      if (currentDigest !== storedDigest) {
        issues.push(
          'external journal anchor does not match the current authority heads; tail truncation, an unanchored write, or the wrong database copy is present',
        );
      } else if (incompleteSchema14Pair && !allowBootstrap) {
        issues.push(
          `Schema 14 primary with Anchor v${String(payloadVersion)} is an incomplete migration pair; task authority remains disabled until the complete pre-migration pair is restored and migrated atomically`,
        );
      } else if (bindingCount === 0 && !allowBootstrap) {
        issues.push(
          'the external journal anchor verifies, but the primary database has no append-only anchor binding; run the explicit bootstrap to bind it before enabling writes',
        );
      } else {
        verifyLegacyImpactLineageRepairAnchorAuthority(this.#database);
        this.#journalAnchorVerified = true;
        /**
         * Upgrade a v1 anchor in place, under the same explicit
         * confirmation bootstrap requires.
         *
         * A v1 anchor covers memory_events alone. On a schema-v6+ database
         * that leaves the agency, action, observation, impact and receipt
         * journals entirely unanchored — they can be rolled back and the
         * anchor still reports `verified`. Worse, on an instance with no
         * memory events the v1 payload is the constant `[]`, which matches
         * every possible database state.
         *
         * Bootstrap could not fix it either: it runs only when anchor_meta
         * is absent, so re-running it reported success and changed nothing,
         * and the only other escape was deleting the anchor file — which
         * the backup rules forbid. So the upgrade happens here, appending a
         * v3 checkpoint to the existing instance-bound anchor. Appending
         * after an older checkpoint is still append-only; nothing is
         * rewritten. The same transaction writes the primary binding when
         * upgrading a pre-v12 database for the first time.
         */
        const targetAnchorPayloadVersion =
          this.#schemaProfile === 'existing_v13_compat' ? 4 : 5;
        const migrationRequiresV5 =
          this.#schemaProfile === 'migrate_v13_to_v14' &&
          this.#journalAnchorPayloadVersion < 5;
        if (
          !this.#inspectOnly &&
          (migrationRequiresV5 ||
            (allowBootstrap &&
              (bindingCount === 0 ||
                this.#journalAnchorPayloadVersion !==
                  targetAnchorPayloadVersion)))
        ) {
          const previousCoverage = this.#journalAnchorCoverage;
          const previousPayloadVersion = this.#journalAnchorPayloadVersion;
          this.#database.exec('BEGIN IMMEDIATE');
          try {
            this.#journalAnchorCoverage = 'all_authority_journals';
            this.#journalAnchorPayloadVersion = targetAnchorPayloadVersion;
            this.#withAuthorityWritePermit(() => {
              if (bindingCount === 0) {
                this.#appendJournalAnchorBindingInTransaction(
                  instanceId,
                  'initial',
                  CanonicalTimestampSchema.parse(this.#clock()),
                );
              }
              this.#appendJournalAnchorCheckpointInTransaction(
                instanceId,
                CanonicalTimestampSchema.parse(this.#clock()),
                true,
              );
            });
            this.#database.exec('COMMIT');
          } catch (error) {
            if (this.#database.isTransaction) this.#database.exec('ROLLBACK');
            this.#journalAnchorCoverage = previousCoverage;
            this.#journalAnchorPayloadVersion = previousPayloadVersion;
            this.#journalAnchorVerified = false;
            issues.push(
              `journal anchor coverage upgrade failed: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      }
    } catch (error) {
      issues.push(
        `journal anchor verification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return issues;
  }

  /**
   * Heads of every append-only authority journal, not just memory_events.
   *
   * The v6 layer originally advanced none of these: an agency declaration,
   * an executed action, an outcome observation and its gate receipt all
   * committed without moving the anchor by a byte. Restoring a month-old
   * snapshot therefore matched the stored digest and opened verified —
   * silently reverting revoked authority, erasing executed actions, and
   * releasing every effect-key reservation so the same real-world effects
   * could run again.
   *
   * Each auxiliary journal contributes one synthetic head keyed by table
   * name, using the same shape as a workspace head so the anchor format
   * does not change: sequence is the row count and digest is the last
   * row's digest.
   */
  #v2AuxiliaryJournalHeads(): readonly {
    readonly journal: string;
    readonly rows: number;
    readonly tailDigest: string;
  }[] {
    const heads: {
      journal: string;
      rows: number;
      tailDigest: string;
    }[] = [];
    for (const [table, sequenceColumn, digestColumn] of V2_AUXILIARY_JOURNALS) {
      const row = this.#database
        .prepare(
          `SELECT COUNT(*) AS row_count,
                  (SELECT ${digestColumn} FROM ${table}
                    ORDER BY ${sequenceColumn} DESC LIMIT 1) AS tail_digest
           FROM ${table}`,
        )
        .get() as SQLiteRow;
      const count = rowNumber(row, 'row_count');
      if (count === 0) continue;
      heads.push({
        journal: table,
        rows: count,
        tailDigest: rowString(row, 'tail_digest'),
      });
    }
    return heads.sort((left, right) =>
      compareCanonicalStrings(left.journal, right.journal),
    );
  }

  #authorityJournalHeads(
    journals: readonly (readonly [string, string])[],
  ): readonly {
    readonly journal: string;
    readonly rows: number;
    readonly tailDigest: string;
  }[] {
    const heads: {
      journal: string;
      rows: number;
      tailDigest: string;
    }[] = [];
    for (const [table, sequenceColumn] of journals) {
      const count = rowNumber(
        this.#database
          .prepare(`SELECT COUNT(*) AS row_count FROM ${table}`)
          .get() as SQLiteRow,
        'row_count',
      );
      if (count === 0) {
        heads.push({
          journal: table,
          rows: 0,
          tailDigest: GENESIS_DIGEST,
        });
        continue;
      }
      const tail = this.#database
        .prepare(
          sequenceColumn === 'rowid'
            ? `SELECT rowid AS anchor_order, * FROM ${table} ORDER BY rowid DESC LIMIT 1`
            : `SELECT * FROM ${table} ORDER BY ${sequenceColumn} DESC LIMIT 1`,
        )
        .get() as SQLiteRow | undefined;
      if (tail === undefined) {
        return fail(`authority journal ${table} lost its counted tail row`);
      }
      heads.push({
        journal: table,
        rows: count,
        tailDigest: sha256CanonicalJson(tail as unknown as JsonValue),
      });
    }
    return heads.sort((left, right) =>
      compareCanonicalStrings(left.journal, right.journal),
    );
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

  /**
   * The digest the anchor stores. It covers the workspace head vector AND
   * every auxiliary authority journal, so rolling back an agency
   * declaration, an executed action, an observation, an impact edge or a
   * gate receipt is detectable even though none of them advances
   * memory_events. The head VECTOR keeps its original workspace-only shape,
   * so the anchor format and its parser are unchanged.
   */
  #journalAnchorPayloadV2(heads: readonly JournalAnchorHead[]): JsonValue {
    return {
      version: 2,
      heads,
      journals: this.#v2AuxiliaryJournalHeads(),
    } as unknown as JsonValue;
  }

  #journalAnchorPayloadV3(heads: readonly JournalAnchorHead[]): JsonValue {
    return {
      version: 3,
      heads,
      journals: this.#authorityJournalHeads(V3_AUTHORITY_JOURNALS),
    } as unknown as JsonValue;
  }

  #journalAnchorPayloadV4(heads: readonly JournalAnchorHead[]): JsonValue {
    return {
      version: 4,
      heads,
      journals: this.#authorityJournalHeads(V4_AUTHORITY_JOURNALS),
    } as unknown as JsonValue;
  }

  #journalAnchorPayloadV5(heads: readonly JournalAnchorHead[]): JsonValue {
    return {
      protocol: 'continuum.journal-anchor.v5',
      version: 5,
      heads,
      journals: this.#authorityJournalHeads(V5_AUTHORITY_JOURNALS),
    } as unknown as JsonValue;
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
    // Keep writing whichever payload version this anchor was created with;
    // silently switching formats would break its own next verification.
    const payload: JsonValue =
      this.#journalAnchorPayloadVersion === 1
        ? (heads as unknown as JsonValue)
        : this.#journalAnchorPayloadVersion === 2
          ? this.#journalAnchorPayloadV2(heads)
          : this.#journalAnchorPayloadVersion === 3
            ? this.#journalAnchorPayloadV3(heads)
            : this.#journalAnchorPayloadVersion === 4
              ? this.#journalAnchorPayloadV4(heads)
              : this.#journalAnchorPayloadV5(heads);
    const headsDigest = sha256CanonicalJson(payload);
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
        canonicalJson(payload),
        headsDigest,
        CanonicalTimestampSchema.parse(createdAt),
      );
  }

  #syncJournalAnchorInTransaction(): void {
    // Migration rehearsal runs against an isolated serialized in-memory copy.
    // It verifies authority and projection behaviour but cannot attach the
    // real external Anchor; refusing every projection transaction here made
    // the documented migration path unreachable for any anchor-bound DB.
    if (this.#migrationRehearsal) return;
    if (this.#journalAnchorPath === null) {
      const bindingCount = rowNumber(
        this.#database
          .prepare(
            'SELECT COUNT(*) AS binding_count FROM journal_anchor_bindings',
          )
          .get() as SQLiteRow,
        'binding_count',
      );
      if (bindingCount > 0) {
        return fail('an anchor-bound database cannot commit without its external anchor');
      }
      return;
    }
    if (!this.#journalAnchorVerified) {
      if (!this.#journalAnchorAdmissionComplete) return;
      return fail('configured journal anchor was not verified before authority commit');
    }
    const instanceRow = this.#database
      .prepare('SELECT instance_id FROM continuum_instance WHERE singleton = 1')
      .get() as SQLiteRow | undefined;
    if (instanceRow === undefined) {
      return fail('primary database lost its Continuum instance identity');
    }
    this.#appendJournalAnchorCheckpointInTransaction(
      rowString(instanceRow, 'instance_id'),
      CanonicalTimestampSchema.parse(this.#clock()),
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

  #withAuthorityWritePermit<T>(operation: () => T): T {
    this.#authorityWritePermitDepth += 1;
    try {
      return operation();
    } finally {
      this.#authorityWritePermitDepth -= 1;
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
      const result = this.#withAuthorityWritePermit(operation);
      if (nested) {
        this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      } else {
        this.#withAuthorityWritePermit(() =>
          this.#syncJournalAnchorInTransaction(),
        );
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

  /**
   * Reconstruct one memory's status at the immutable authority cursor/time a
   * Gate proposal actually used. Current memory_current is intentionally not
   * consulted: a later retract, supersession, or expiry cannot make an
   * earlier simulation citation historically false.
   */
  #memoryStatusAtAuthorityCursor(
    rawWorkspaceId: string,
    rawMemoryId: string,
    rawSequence: number,
    rawAt: string,
  ): MemoryRecord['status'] | null {
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const memoryId = MemoryIdSchema.parse(rawMemoryId);
    const at = CanonicalTimestampSchema.parse(rawAt);
    if (!Number.isSafeInteger(rawSequence) || rawSequence < 0) {
      fail('historical authority cursor sequence must be a non-negative integer');
    }
    const rows = this.#database
      .prepare(
        `SELECT event_type, created_at, payload_json
         FROM memory_events
         WHERE workspace_id = ? AND sequence <= ?
         ORDER BY sequence`,
      )
      .all(workspaceId, rawSequence) as SQLiteRow[];
    let status: MemoryRecord['status'] | null = null;
    for (const row of rows) {
      const eventType = MemoryDomainEventTypeSchema.parse(
        rowString(row, 'event_type'),
      );
      const createdAt = CanonicalTimestampSchema.parse(
        rowString(row, 'created_at'),
      );
      if (createdAt > at) continue;
      const payload = parseDomainEventPayload(
        eventType,
        jsonObject(
          rowString(row, 'payload_json'),
          `historical ${eventType} payload`,
        ),
      );
      if (payloadWorkspaceId(eventType, payload) !== workspaceId) {
        fail(`historical ${eventType} payload crosses its Workspace`);
      }
      const candidate = (payload as Record<string, unknown>)['memory'];
      if (candidate === undefined) continue;
      const memory = MemoryRecordSchema.parse(candidate);
      if (memory.memoryId === memoryId) status = memory.status;
    }
    return status;
  }

  #verifyMindsTaskAuthorityRows(): void {
    const parseRecord = (
      row: SQLiteRow,
      context: string,
      protocol: string,
    ): Record<string, unknown> => {
      const record = jsonObject(rowString(row, 'record_json'), context);
      if (record === null || typeof record !== 'object' || Array.isArray(record)) {
        fail(`${context} must be an object`);
      }
      if (sha256CanonicalJson(record) !== rowString(row, 'record_digest')) {
        fail(`${context} digest mismatch`);
      }
      const object = record as Record<string, unknown>;
      if (object['protocol'] !== protocol) {
        fail(`${context} protocol mismatch`);
      }
      return object;
    };
    const matches = (
      row: SQLiteRow,
      record: Record<string, unknown>,
      bindings: readonly (readonly [string, string])[],
      context: string,
    ): void => {
      for (const [column, field] of bindings) {
        if (row[column] !== record[field]) {
          fail(`${context} index ${column} does not match record field ${field}`);
        }
      }
    };
    const verifySequence = (
      rows: readonly SQLiteRow[],
      sequenceColumn: string,
      context: string,
    ): void => {
      rows.forEach((row, index) => {
        if (rowNumber(row, sequenceColumn) !== index + 1) {
          fail(`${context} sequence gap at ${String(index + 1)}`);
        }
      });
    };

    const preparationRows = this.#database
      .prepare(
        `SELECT preparation_sequence, preparation_id, action_id, request_id,
                workspace_id, task_variant, alias, payload_sha256,
                rendered_manifest_sha256, send_by, record_json,
                record_digest, created_at
         FROM minds_task_preparations ORDER BY preparation_sequence`,
      )
      .all() as SQLiteRow[];
    verifySequence(
      preparationRows,
      'preparation_sequence',
      'Minds task preparation',
    );
    for (const row of preparationRows) {
      const sequence = rowNumber(row, 'preparation_sequence');
      const context = `Minds task preparation ${String(sequence)}`;
      const record = ConfirmedMindsTaskPreparationSchema.parse(
        parseRecord(
          row,
          context,
          'continuum.confirmed-minds-task-preparation.v1',
        ),
      );
      matches(
        row,
        record as unknown as Record<string, unknown>,
        [
          ['preparation_id', 'preparationId'],
          ['action_id', 'actionId'],
          ['request_id', 'requestId'],
          ['workspace_id', 'workspaceId'],
          ['task_variant', 'taskVariant'],
          ['alias', 'alias'],
          ['payload_sha256', 'payloadSha256'],
          ['rendered_manifest_sha256', 'renderedManifestSha256'],
          ['send_by', 'sendBy'],
          ['created_at', 'confirmedAt'],
        ],
        context,
      );
      CanonicalTimestampSchema.parse(record['confirmedAt']);
      CanonicalTimestampSchema.parse(record['sendBy']);
    }

    const controlRows = this.#database
      .prepare(
        `SELECT control_sequence, control_event_id, action_id, workspace_id,
                event_kind, reason_code, request_id, preparation_id,
                related_action_id, source_action_event_id, record_json,
                record_digest, created_at
         FROM minds_task_control_events ORDER BY control_sequence`,
      )
      .all() as SQLiteRow[];
    verifySequence(controlRows, 'control_sequence', 'Minds task control');
    for (const row of controlRows) {
      const sequence = rowNumber(row, 'control_sequence');
      const context = `Minds task control ${String(sequence)}`;
      const record = MindsTaskControlEventSchema.parse(
        parseRecord(
          row,
          context,
          'continuum.minds-task-control-event.v1',
        ),
      );
      matches(
        row,
        record as unknown as Record<string, unknown>,
        [
          ['control_event_id', 'controlEventId'],
          ['action_id', 'actionId'],
          ['workspace_id', 'workspaceId'],
          ['event_kind', 'kind'],
          ['reason_code', 'reasonCode'],
          ['request_id', 'requestId'],
          ['preparation_id', 'preparationId'],
          ['related_action_id', 'relatedActionId'],
          ['source_action_event_id', 'sourceActionEventId'],
          ['created_at', 'occurredAt'],
        ],
        context,
      );
      CanonicalTimestampSchema.parse(record['occurredAt']);
    }

    const notificationRows = this.#database
      .prepare(
        `SELECT notification_sequence, notification_event_id, action_id,
                workspace_id, event_kind, source_event_id,
                related_notification_event_id, channel, record_json,
                record_digest, created_at
         FROM minds_task_notification_events ORDER BY notification_sequence`,
      )
      .all() as SQLiteRow[];
    verifySequence(
      notificationRows,
      'notification_sequence',
      'Minds task notification',
    );
    for (const row of notificationRows) {
      const sequence = rowNumber(row, 'notification_sequence');
      const context = `Minds task notification ${String(sequence)}`;
      const record = MindsTaskNotificationEventSchema.parse(
        parseRecord(
          row,
          context,
          'continuum.minds-task-notification-event.v1',
        ),
      );
      matches(
        row,
        record as unknown as Record<string, unknown>,
        [
          ['notification_event_id', 'notificationEventId'],
          ['action_id', 'actionId'],
          ['workspace_id', 'workspaceId'],
          ['event_kind', 'kind'],
          ['source_event_id', 'sourceEventId'],
          ['related_notification_event_id', 'relatedNotificationEventId'],
          ['channel', 'channel'],
          ['created_at', 'occurredAt'],
        ],
        context,
      );
      CanonicalTimestampSchema.parse(record['occurredAt']);
    }

    const resultRows = this.#database
      .prepare(
        `SELECT result_sequence, result_id, action_id, workspace_id,
                task_variant, result_kind, authority_effect, interaction_id,
                reply_fingerprint, record_json, record_digest, created_at
         FROM minds_operational_results ORDER BY result_sequence`,
      )
      .all() as SQLiteRow[];
    verifySequence(resultRows, 'result_sequence', 'Minds operational result');
    for (const row of resultRows) {
      const sequence = rowNumber(row, 'result_sequence');
      const context = `Minds operational result ${String(sequence)}`;
      const record = MindsOperationalResultSchema.parse(
        parseRecord(
          row,
          context,
          'continuum.minds-operational-result.v1',
        ),
      );
      matches(
        row,
        record as unknown as Record<string, unknown>,
        [
          ['result_id', 'resultId'],
          ['action_id', 'actionId'],
          ['workspace_id', 'workspaceId'],
          ['task_variant', 'taskVariant'],
          ['result_kind', 'resultKind'],
          ['authority_effect', 'authorityEffect'],
          ['interaction_id', 'interactionId'],
          ['reply_fingerprint', 'replyFingerprint'],
          ['created_at', 'createdAt'],
        ],
        context,
      );
      CanonicalTimestampSchema.parse(record['createdAt']);
    }
  }

  /**
   * Schema 14 stores one private Preparation beside generic Action/Gate
   * journals. Integrity of each row in isolation is insufficient: a copied
   * Preparation, an ordinary authorized Action, or an orphan STARTED marker
   * must never be mistaken for the exact owner-confirmed paid task. Rebuild
   * that cross-journal proof on every open without changing any bytes.
   */
  #verifyPreparedMindsTaskCrossAuthority(): void {
    const assertExactKeys = (
      value: Record<string, unknown>,
      expected: readonly string[],
      context: string,
    ): void => {
      const actual = Object.keys(value).sort();
      const canonicalExpected = [...expected].sort();
      if (
        actual.length !== canonicalExpected.length ||
        actual.some((key, index) => key !== canonicalExpected[index])
      ) {
        fail(`${context} is not strict-object shaped`);
      }
    };
    const assertHistorySnapshot: (
      value: unknown,
      context: string,
    ) => asserts value is Record<string, unknown> = (value, context) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        fail(`${context} must be an object`);
      }
      const snapshot = value as Record<string, unknown>;
      assertExactKeys(
        snapshot,
        [
          'protocol',
          'capturedAt',
          'rowCount',
          'fingerprintDigests',
          'firstCursor',
          'lastCursor',
          'windowMayBeTruncated',
        ],
        context,
      );
      if (snapshot['protocol'] !== 'continuum.minds-history-snapshot.v1') {
        fail(`${context} protocol mismatch`);
      }
      CanonicalTimestampSchema.parse(snapshot['capturedAt']);
      const rawRowCount = snapshot['rowCount'];
      if (
        typeof rawRowCount !== 'number' ||
        !Number.isSafeInteger(rawRowCount) ||
        rawRowCount < 0 ||
        rawRowCount > 200
      ) {
        fail(`${context} rowCount is outside 0..200`);
      }
      const rowCount = rawRowCount as number;
      const rawFingerprints = snapshot['fingerprintDigests'];
      if (
        !Array.isArray(rawFingerprints) ||
        rawFingerprints.length !== rowCount
      ) {
        fail(`${context} requires exactly one fingerprint per row`);
      }
      const fingerprints = rawFingerprints as unknown[];
      const parsedFingerprints = fingerprints.map((digest: unknown) =>
        Sha256DigestSchema.parse(digest),
      );
      if (
        new Set(parsedFingerprints).size !== parsedFingerprints.length ||
        [...parsedFingerprints]
          .sort()
          .some((digest, index) => digest !== parsedFingerprints[index])
      ) {
        fail(`${context} fingerprints must be unique and sorted`);
      }
      const cursors = [snapshot['firstCursor'], snapshot['lastCursor']];
      for (const cursor of cursors) {
        if (
          cursor !== null &&
          (typeof cursor !== 'string' ||
            cursor.length < 1 ||
            new TextEncoder().encode(cursor).byteLength > 256)
        ) {
          fail(`${context} cursor is invalid`);
        }
      }
      if (
        (rowCount === 0 && cursors.some((cursor) => cursor !== null)) ||
        (rowCount > 0 && cursors.some((cursor) => cursor === null))
      ) {
        fail(`${context} cursor cardinality does not match its rows`);
      }
      if (rowCount > 0) {
        const digestSet = new Set(parsedFingerprints);
        for (const cursor of cursors) {
          if (
            typeof cursor !== 'string' ||
            !digestSet.has(`sha256:${sha256Utf8(cursor)}`)
          ) {
            fail(`${context} boundary cursor is absent from fingerprints`);
          }
        }
      }
      if (snapshot['windowMayBeTruncated'] !== (rowCount === 200)) {
        fail(`${context} truncation flag does not match the bounded page`);
      }
    };
    const preparationRows = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_preparations
         ORDER BY preparation_sequence`,
      )
      .all() as SQLiteRow[];
    const preparedActions = new Set<string>();
    for (const preparationRow of preparationRows) {
      const preparation = ConfirmedMindsTaskPreparationSchema.parse(
        jsonObject(
          rowString(preparationRow, 'record_json'),
          'Prepared Minds task',
        ),
      );
      preparedActions.add(preparation.actionId);
      const context = `Prepared Minds task ${preparation.actionId}`;
      const actionRows = this.#database
        .prepare(
          `SELECT action_sequence, event_json FROM action_events
           WHERE workspace_id = ? AND action_id = ?
           ORDER BY action_sequence`,
        )
        .all(preparation.workspaceId, preparation.actionId) as SQLiteRow[];
      if (actionRows.length < 2) {
        fail(`${context} requires exact requested then authorized Actions`);
      }
      const actions = actionRows.map((row) => ({
        sequence: rowNumber(row, 'action_sequence'),
        event: ActionEventSchema.parse(
          jsonObject(rowString(row, 'event_json'), `${context} Action`),
        ),
      }));
      const requested = actions[0]!.event;
      const authorized = actions[1]!.event;
      if (
        requested.kind !== 'requested' ||
        authorized.kind !== 'authorized' ||
        requested.proposalId !== authorized.proposalId ||
        requested.actionId !== preparation.actionId ||
        authorized.actionId !== preparation.actionId ||
        requested.workspaceId !== preparation.workspaceId ||
        authorized.workspaceId !== preparation.workspaceId ||
        requested.attemptNumber !== 1 ||
        authorized.attemptNumber !== 1 ||
        requested.actorPrincipalId !== preparation.confirmedBy ||
        authorized.actorPrincipalId !== preparation.confirmedBy ||
        requested.occurredAt !== preparation.confirmedAt ||
        authorized.occurredAt !== preparation.confirmedAt ||
        requested.adapterId !== null ||
        authorized.adapterId !== null ||
        requested.settlement !== null ||
        authorized.settlement !== null ||
        authorized.request !== null
      ) {
        fail(`${context} requested/authorized Action sequence drifts authority`);
      }

      const gateRows = this.#database
        .prepare(
          `SELECT receipt_format_version, proposal_json, decision_json,
                  receipt_json, execution_input_json
           FROM gate_receipts
           WHERE proposal_id = ? AND workspace_id = ?
             AND capability_id = 'action.request'
             AND outcome = 'confirmed_executed'`,
        )
        .all(
          requested.proposalId,
          preparation.workspaceId,
        ) as SQLiteRow[];
      if (gateRows.length !== 1) {
        fail(`${context} requires exactly one original action.request receipt`);
      }
      const gateRow = gateRows[0]!;
      if (rowNumber(gateRow, 'receipt_format_version') !== 2) {
        fail(`${context} original action.request receipt is not format 2`);
      }
      const executionInput = MindsTaskGateExecutionReferenceSchema.parse(
        jsonObject(
          rowString(gateRow, 'execution_input_json'),
          `${context} Gate reference`,
        ),
      );
      const bundle = parseGateReceiptBundle({
        proposal: jsonObject(
          rowString(gateRow, 'proposal_json'),
          `${context} proposal`,
        ) as unknown as ProposalEnvelope,
        decision: jsonObject(
          rowString(gateRow, 'decision_json'),
          `${context} decision`,
        ) as unknown as PolicyDecision,
        receipt: jsonObject(
          rowString(gateRow, 'receipt_json'),
          `${context} receipt`,
        ) as unknown as ExecutionReceipt,
        executionInput: executionInput as unknown as JsonValue,
      });
      this.#validateMindsTaskGateReference(preparation, executionInput);
      this.#validateConfirmedMindsTaskAuthorization({
        preparation,
        actionEvents: [requested, authorized],
        overrideEvent: null,
        bundle,
        executionInput,
      });

      const started = actions.filter(({ event }) => event.kind === 'started');
      if (started.length > 1) {
        fail(`${context} has more than one STARTED Action`);
      }
      const startedAudits = this.#database
        .prepare(
          `SELECT interaction_id, task, task_variant, preparation_id,
                  record_json, created_at
           FROM mind_audit_events
           WHERE workspace_id = ? AND action_id = ? AND phase = 'STARTED'`,
        )
        .all(preparation.workspaceId, preparation.actionId) as SQLiteRow[];
      if (started.length === 0) {
        if (startedAudits.length !== 0) {
          fail(`${context} has a v2 STARTED audit without its Action`);
        }
        if (actions.length !== 2) {
          fail(`${context} has an illegal pre-STARTED Action transition`);
        }
        continue;
      }
      if (startedAudits.length !== 1) {
        fail(`${context} STARTED requires exactly one paired v2 audit`);
      }
      const startedAction = started[0]!.event;
      if (
        actions[2]?.event.actionEventId !== startedAction.actionEventId ||
        startedAction.attemptNumber !== 1 ||
        startedAction.proposalId !== requested.proposalId ||
        startedAction.workspaceId !== preparation.workspaceId ||
        startedAction.actionId !== preparation.actionId ||
        startedAction.capabilityId !==
          mindsCapabilityIdForVariant(preparation.taskVariant) ||
        startedAction.effectKey !== `minds-task:${preparation.actionId}` ||
        startedAction.actorPrincipalId !==
          preparation.runtimeAuthorization.servicePrincipalId ||
        startedAction.request !== null ||
        startedAction.settlement !== null ||
        startedAction.adapterId === null ||
        startedAction.occurredAt < preparation.confirmedAt ||
        startedAction.occurredAt >= preparation.sendBy
      ) {
        fail(`${context} STARTED Action drifts its fixed authority`);
      }
      for (const { event } of actions) {
        if (event.attemptNumber !== 1) {
          fail(`${context} Action history may only carry attempt 1`);
        }
        if (
          event.kind === 'cancelled' ||
          event.kind === 'compensation_started' ||
          event.kind === 'compensation_settled'
        ) {
          fail(`${context} contains an illegal prepared-task transition`);
        }
      }
      const auditRow = startedAudits[0]!;
      const audit = jsonObject(
        rowString(auditRow, 'record_json'),
        `${context} v2 STARTED audit`,
      );
      if (audit === null || typeof audit !== 'object' || Array.isArray(audit)) {
        fail(`${context} v2 STARTED audit must be an object`);
      }
      const record = audit as Record<string, unknown>;
      const historySnapshot = record['historySnapshotBefore'];
      assertExactKeys(
        record,
        [
          'protocol',
          'interactionId',
          'actionId',
          'preparationId',
          'phase',
          'task',
          'taskVariant',
          'workspaceId',
          'alias',
          'requestSha256',
          'responseNonceSha256',
          'historySnapshotBefore',
          'historySnapshotBeforeSha256',
          'replySha256',
          'replyFingerprint',
          'deliveryPath',
          'cognitionBalanceBefore',
          'errorCode',
          'occurredAt',
        ],
        `${context} STARTED v2 audit`,
      );
      assertHistorySnapshot(
        historySnapshot,
        `${context} STARTED history snapshot`,
      );
      const cognitionBalance = record['cognitionBalanceBefore'];
      if (
        record['protocol'] !== 'continuum.minds-audit.v2' ||
        record['phase'] !== 'STARTED' ||
        record['interactionId'] !== rowString(auditRow, 'interaction_id') ||
        record['actionId'] !== preparation.actionId ||
        record['preparationId'] !== preparation.preparationId ||
        record['taskVariant'] !== preparation.taskVariant ||
        record['task'] !== preparation.transportTask ||
        record['workspaceId'] !== preparation.workspaceId ||
        record['alias'] !== preparation.alias ||
        record['requestSha256'] !== preparation.requestSha256 ||
        record['responseNonceSha256'] !== preparation.responseNonceSha256 ||
        record['replySha256'] !== null ||
        record['replyFingerprint'] !== null ||
        record['deliveryPath'] !== 'none' ||
        record['errorCode'] !== null ||
        record['occurredAt'] !== startedAction.occurredAt ||
        rowString(auditRow, 'created_at') !== startedAction.occurredAt ||
        rowString(auditRow, 'preparation_id') !== preparation.preparationId ||
        rowString(auditRow, 'task_variant') !== preparation.taskVariant ||
        rowString(auditRow, 'task') !== preparation.transportTask ||
        (cognitionBalance !== null &&
          (typeof cognitionBalance !== 'number' ||
            !Number.isFinite(cognitionBalance) ||
            cognitionBalance < 0)) ||
        sha256CanonicalJson(historySnapshot as JsonValue) !==
          record['historySnapshotBeforeSha256']
      ) {
        fail(`${context} STARTED v2 audit drifts Preparation or Action`);
      }
    }

    // A v2 audit is not allowed to invent Prepared-task identity when no
    // matching private Preparation exists.
    for (const row of this.#database
      .prepare(
        `SELECT action_id FROM mind_audit_events
         WHERE action_id IS NOT NULL GROUP BY action_id`,
      )
      .all() as SQLiteRow[]) {
      const actionId = rowString(row, 'action_id');
      if (!preparedActions.has(actionId)) {
        fail(`Minds audit v2 action ${actionId} has no confirmed Preparation`);
      }
    }
    for (const row of this.#database
      .prepare(
        `SELECT action_id FROM action_events
         WHERE effect_key GLOB 'minds-task:*'
         GROUP BY action_id`,
      )
      .all() as SQLiteRow[]) {
      const actionId = rowString(row, 'action_id');
      if (!preparedActions.has(actionId)) {
        fail(`Minds task Action ${actionId} has no confirmed Preparation`);
      }
    }
    for (const row of this.#database
      .prepare(
        `SELECT execution_input_json FROM gate_receipts
         WHERE receipt_format_version = 2
           AND json_extract(
                 execution_input_json,
                 '$.params.protocol'
               ) = 'continuum.minds-task-action-params.v1'`,
      )
      .all() as SQLiteRow[]) {
      const reference = MindsTaskGateExecutionReferenceSchema.parse(
        jsonObject(
          rowString(row, 'execution_input_json'),
          'Minds task Gate reference',
        ),
      );
      if (!preparedActions.has(reference.actionId)) {
        fail(
          `Minds task Gate reference ${reference.actionId} has no confirmed Preparation`,
        );
      }
    }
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
      const bindingTable = this.#database
        .prepare(
          `SELECT 1 AS present FROM sqlite_schema
           WHERE type = 'table' AND name = 'journal_anchor_bindings'`,
        )
        .get() as SQLiteRow | undefined;
      if (bindingTable !== undefined) {
        const instance =
          (this.#database
            .prepare(
              'SELECT instance_id FROM continuum_instance WHERE singleton = 1',
            )
            .get() as SQLiteRow | undefined) ??
          fail('primary database has no Continuum instance identity');
        const instanceId = rowString(instance, 'instance_id');
        const bindings = this.#database
          .prepare(
            `SELECT binding_sequence, database_instance_id, binding_kind,
                    blessed_at, record_digest
             FROM journal_anchor_bindings ORDER BY binding_sequence`,
          )
          .all() as SQLiteRow[];
        for (const [index, row] of bindings.entries()) {
          const sequence = rowNumber(row, 'binding_sequence');
          if (sequence !== index + 1) {
            fail(`journal anchor binding sequence gap at ${String(index + 1)}`);
          }
          const databaseInstanceId = rowString(row, 'database_instance_id');
          const bindingKind = rowString(row, 'binding_kind');
          const blessedAt = CanonicalTimestampSchema.parse(
            rowString(row, 'blessed_at'),
          );
          if (databaseInstanceId !== instanceId) {
            fail(`journal anchor binding ${String(sequence)} has a foreign instance`);
          }
          if (
            (sequence === 1 && bindingKind !== 'initial') ||
            (sequence > 1 && bindingKind !== 'replacement')
          ) {
            fail(`journal anchor binding ${String(sequence)} has an invalid kind`);
          }
          if (
            sha256CanonicalJson({
              databaseInstanceId,
              bindingKind,
              blessedAt,
            }) !== rowString(row, 'record_digest')
          ) {
            fail(`journal anchor binding ${String(sequence)} digest mismatch`);
          }
        }
      }
      const hasMindsTaskAuditIndexes =
        this.#pragmaInteger('user_version') >= 14;
      if (hasMindsTaskAuditIndexes) {
        this.#verifyMindsTaskAuthorityRows();
        this.#verifyPreparedMindsTaskCrossAuthority();
      }
      const auditRows = this.#database
        .prepare(
          `SELECT audit_sequence, interaction_id, phase, task, workspace_id,
                  reply_fingerprint,
                  ${hasMindsTaskAuditIndexes ? 'action_id, preparation_id, task_variant' : 'NULL AS action_id, NULL AS preparation_id, NULL AS task_variant'},
                  record_json, record_digest, created_at
           FROM mind_audit_events ORDER BY audit_sequence`,
        )
        .all() as SQLiteRow[];
      let expectedAuditSequence = 1;
      const startedAudits = new Map<
        string,
        { readonly task: string; readonly workspaceId: string }
      >();
      const completionUnknownInteractions = new Set<string>();
      const terminalAuditInteractions = new Set<string>();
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
        const interactionId = rowString(row, 'interaction_id');
        const phase = rowString(row, 'phase');
        const task = rowString(row, 'task');
        const workspaceId = rowString(row, 'workspace_id');
        if (
          ![
            'STARTED',
            'COMPLETED',
            'COMPLETION_UNKNOWN',
            'FAILED',
            'REJECTED',
          ].includes(phase)
        ) {
          fail(`Minds audit ${String(sequence)} has unsupported phase`);
        }
        const replyFingerprint = row['reply_fingerprint'];
        if (replyFingerprint !== null && typeof replyFingerprint !== 'string') {
          fail(`Minds audit ${String(sequence)} has invalid reply index`);
        }
        if (
          recordObject['interactionId'] !== interactionId ||
          recordObject['phase'] !== phase ||
          recordObject['task'] !== task ||
          recordObject['workspaceId'] !== workspaceId ||
          recordObject['replyFingerprint'] !== replyFingerprint ||
          recordObject['occurredAt'] !== rowString(row, 'created_at')
        ) {
          fail(`Minds audit index mismatch at sequence ${String(sequence)}`);
        }
        const actionId = row['action_id'];
        const preparationId = row['preparation_id'];
        const taskVariant = row['task_variant'];
        if (recordObject['protocol'] === 'continuum.minds-audit.v1') {
          if (
            actionId !== null ||
            preparationId !== null ||
            taskVariant !== null ||
            recordObject['actionId'] !== undefined ||
            recordObject['preparationId'] !== undefined ||
            recordObject['taskVariant'] !== undefined
          ) {
            fail(`Minds audit v1 index mismatch at sequence ${String(sequence)}`);
          }
        } else if (recordObject['protocol'] === 'continuum.minds-audit.v2') {
          if (
            typeof actionId !== 'string' ||
            typeof preparationId !== 'string' ||
            typeof taskVariant !== 'string' ||
            recordObject['actionId'] !== actionId ||
            recordObject['preparationId'] !== preparationId ||
            recordObject['taskVariant'] !== taskVariant
          ) {
            fail(`Minds audit v2 index mismatch at sequence ${String(sequence)}`);
          }
        } else {
          fail(`Minds audit ${String(sequence)} has unsupported protocol`);
        }
        InteractionIdSchema.parse(recordObject['interactionId']);
        WorkspaceIdSchema.parse(recordObject['workspaceId']);
        CanonicalTimestampSchema.parse(recordObject['occurredAt']);
        if (replyFingerprint !== null) {
          Sha256DigestSchema.parse(replyFingerprint);
        }
        if ((phase === 'COMPLETED') !== (replyFingerprint !== null)) {
          fail(
            `Minds audit ${String(sequence)} violates reply fingerprint phase binding`,
          );
        }
        if (phase === 'STARTED') {
          startedAudits.set(interactionId, { task, workspaceId });
        } else if (phase === 'COMPLETION_UNKNOWN') {
          const started =
            startedAudits.get(interactionId) ??
            fail(
              `Minds audit ${String(sequence)} completion-unknown lacks an earlier STARTED record`,
            );
          if (started.task !== task || started.workspaceId !== workspaceId) {
            fail(
              `Minds audit ${String(sequence)} completion-unknown crosses its STARTED task or Workspace`,
            );
          }
          if (terminalAuditInteractions.has(interactionId)) {
            fail(
              `Minds audit ${String(sequence)} completion-unknown follows a terminal record`,
            );
          }
          completionUnknownInteractions.add(interactionId);
        } else {
          if (
            (phase === 'FAILED' || phase === 'REJECTED') &&
            completionUnknownInteractions.has(interactionId)
          ) {
            fail(
              `Minds audit ${String(sequence)} falsely closes completion-unknown as ${phase}`,
            );
          }
          terminalAuditInteractions.add(interactionId);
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

      // Schema v8 Personal Trust Lens: every stored explanation is a strict,
      // digest-bound record paired to the exact COMPLETED explanation audit.
      // Inspection of an older registered backup remains read-only and valid:
      // a pre-v8 artifact simply has no such table to inspect.
      const trustLensTable = this.#database
        .prepare(
          `SELECT 1 AS found FROM sqlite_schema
           WHERE type = 'table' AND name = 'trust_lens_explanations'`,
        )
        .get();
      if (trustLensTable !== undefined) {
        const trustLensRows = this.#database
          .prepare(
            `SELECT explanation_sequence, explanation_id, request_id,
                    workspace_id, candidate_kind, candidate_id,
                    candidate_fingerprint, report_digest, context_digest,
                    interaction_id, reply_fingerprint, record_json,
                    record_digest, created_at
             FROM trust_lens_explanations ORDER BY explanation_sequence`,
          )
          .all() as SQLiteRow[];
        let expectedExplanationSequence = 1;
        for (const row of trustLensRows) {
          const sequence = rowNumber(row, 'explanation_sequence');
          if (sequence !== expectedExplanationSequence) {
            fail(
              `Trust Lens explanation sequence gap at ${String(expectedExplanationSequence)}`,
            );
          }
          expectedExplanationSequence += 1;
          const recordJson = jsonObject(
            rowString(row, 'record_json'),
            `Trust Lens explanation ${String(sequence)}`,
          );
          if (
            sha256CanonicalJson(recordJson) !== rowString(row, 'record_digest')
          ) {
            fail(`Trust Lens explanation ${String(sequence)} digest mismatch`);
          }
          const record = AnyPersonalTrustLensRecordSchema.parse(recordJson);
          const explanationDigest = sha256CanonicalJson(
            cloneAndFreezeJson(record.explanation) as JsonValue,
          );
          if (record.protocol === 'continuum.personal-trust-lens-record.v1') {
            const contextDigest = sha256CanonicalJson(
              cloneAndFreezeJson(record.context) as JsonValue,
            );
            if (
              record.receipt.contextSha256 !== contextDigest ||
              record.receipt.explanationSha256 !== explanationDigest
            ) {
              fail(
                `Trust Lens explanation ${String(sequence)} content binding mismatch`,
              );
            }
          } else {
            // v2: the durable-task settlement. Its contextSha256 is the
            // confirmed Preparation's payloadSha256 — re-prove that binding
            // against the preparation journal instead of a duplicated
            // context object, and require the settlement lineage to exist.
            const preparationRow =
              this.#pragmaInteger('user_version') >= 14
                ? (this.#database
                    .prepare(
                      `SELECT payload_sha256 FROM minds_task_preparations
                       WHERE workspace_id = ? AND request_id = ?`,
                    )
                    .get(
                      record.receipt.workspaceId,
                      record.receipt.requestId,
                    ) as SQLiteRow | undefined)
                : undefined;
            if (
              preparationRow === undefined ||
              rowString(preparationRow, 'payload_sha256') !==
                record.receipt.contextSha256 ||
              record.receipt.explanationSha256 !== explanationDigest
            ) {
              fail(
                `Trust Lens explanation ${String(sequence)} task binding mismatch`,
              );
            }
          }
          if (
            rowString(row, 'explanation_id') !== record.receipt.explanationId ||
            rowString(row, 'request_id') !== record.receipt.requestId ||
            rowString(row, 'workspace_id') !== record.receipt.workspaceId ||
            rowString(row, 'candidate_kind') !== record.receipt.candidateKind ||
            rowString(row, 'candidate_id') !== record.receipt.candidateId ||
            rowString(row, 'candidate_fingerprint') !==
              record.receipt.candidateFingerprint ||
            rowString(row, 'report_digest') !== record.receipt.reportSha256 ||
            rowString(row, 'context_digest') !== record.receipt.contextSha256 ||
            rowString(row, 'interaction_id') !== record.receipt.interactionId ||
            rowString(row, 'reply_fingerprint') !==
              record.receipt.replyFingerprint ||
            rowString(row, 'created_at') !== record.receipt.createdAt
          ) {
            fail(`Trust Lens explanation ${String(sequence)} index mismatch`);
          }
          const pairedAudit = this.#database
            .prepare(
              `SELECT task, workspace_id, reply_fingerprint, record_json,
                      created_at
               FROM mind_audit_events
               WHERE interaction_id = ? AND phase = 'COMPLETED'`,
            )
            .get(record.receipt.interactionId) as SQLiteRow | undefined;
          const requiredAudit =
            pairedAudit ??
            fail(
              `Trust Lens explanation ${String(sequence)} lacks its completion audit`,
            );
          const auditRecord = jsonObject(
            rowString(requiredAudit, 'record_json'),
            `Trust Lens explanation ${String(sequence)} audit`,
          ) as Record<string, unknown>;
          const invocation = record.invocationReceipt;
          if (
            rowString(requiredAudit, 'task') !== 'explanation' ||
            rowString(requiredAudit, 'workspace_id') !==
              record.receipt.workspaceId ||
            rowString(requiredAudit, 'reply_fingerprint') !==
              record.receipt.replyFingerprint ||
            rowString(requiredAudit, 'created_at') !== record.receipt.createdAt ||
            auditRecord['interactionId'] !== invocation.interactionId ||
            auditRecord['alias'] !== invocation.alias ||
            auditRecord['requestSha256'] !== invocation.requestSha256 ||
            auditRecord['replySha256'] !== invocation.replySha256 ||
            auditRecord['replyFingerprint'] !== invocation.replyFingerprint ||
            auditRecord['deliveryPath'] !== invocation.deliveryPath ||
            auditRecord['occurredAt'] !== invocation.completedAt
          ) {
            fail(
              `Trust Lens explanation ${String(sequence)} audit pairing mismatch`,
            );
          }
        }
      }

      /**
       * Impact edges contain a proposal id but no capability field. Collect
       * the exact successful capability that justified each proposal before
       * replaying any edge-producing journal. Agency/action events refine the
       * same map below; simulation/manual-candidate lineage is Gate-born
       * directly beside its record/domain batch.
       */
      const expectedCapabilitiesByProposal = new Map<string, Set<string>>();
      const expectedManagedLineage = new Map<string, ExpectedManagedLineage>();
      const replayRequiredLineage = new Set<string>();
      const simulationAuthorityByProposal = new Map<
        string,
        {
          readonly proposal: ProposalEnvelope;
          readonly receipt: ExecutionReceipt;
        }
      >();
      const addExpectedManagedLineage = (
        expected: ExpectedManagedLineage,
      ): void => {
        const key = impactRelationshipKey(expected);
        const prior = expectedManagedLineage.get(key);
        if (
          prior !== undefined &&
          (prior.proposalId !== expected.proposalId ||
            prior.capabilityId !== expected.capabilityId ||
            prior.createdAt !== expected.createdAt)
        ) {
          fail(`managed impact relationship ${key} has conflicting authority`);
        }
        expectedManagedLineage.set(key, expected);
      };
      const rememberAuthorizingCapability = (
        workspaceId: string,
        proposalId: string,
        capabilityId: string,
      ): void => {
        const key = scopedIdentity(workspaceId, proposalId);
        const capabilities = expectedCapabilitiesByProposal.get(key) ?? new Set();
        capabilities.add(capabilityId);
        expectedCapabilitiesByProposal.set(key, capabilities);
      };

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
        let parsedBundle: ParsedGateReceiptBundle | null = null;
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
          parsedBundle = parseGateReceiptBundle({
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
        const manualCandidate = this.#verifyPromotionReceiptEvents(
          core,
          sequence,
        );
        if (
          SIMULATION_DISPATCH_OUTCOMES.has(core.receipt.outcome) &&
          (core.proposal.capabilityId === 'simulation.continue' ||
            MANUAL_CANDIDATE_RECEIPT_VERBS[core.proposal.capabilityId] !==
              undefined)
        ) {
          rememberAuthorizingCapability(
            core.proposal.workspaceId,
            core.proposal.proposalId,
            core.proposal.capabilityId,
          );
        }
        if (
          core.proposal.capabilityId === 'simulation.continue' &&
          SIMULATION_DISPATCH_OUTCOMES.has(core.receipt.outcome)
        ) {
          if (simulationAuthorityByProposal.has(core.proposal.proposalId)) {
            fail(
              `simulation proposal ${core.proposal.proposalId} has more than one successful Gate receipt`,
            );
          }
          simulationAuthorityByProposal.set(core.proposal.proposalId, {
            proposal: core.proposal,
            receipt: core.receipt,
          });
        }
        if (manualCandidate !== null) {
          const boundBundle =
            parsedBundle ??
            fail(
              `manual candidate receipt ${String(sequence)} lacks its bound execution input`,
            );
          const relationships: ExpectedImpactRelationship[] = [
            {
              fromKind: 'memory',
              fromId: manualCandidate.memoryId,
              toKind: 'source',
              toId: manualCandidate.sourceEventId,
              edgeKind: 'derived_from',
            },
          ];
          if (core.proposal.capabilityId === 'simulation.promote') {
            const execution = boundBundle.executionInput as Record<
              string,
              unknown
            >;
            relationships.push({
              fromKind: 'source',
              fromId: manualCandidate.sourceEventId,
              toKind: 'simulation',
              toId: SimulationIdSchema.parse(execution['simulationId']),
              edgeKind: 'derived_from',
            });
          }
          for (const relationship of relationships) {
            const key = impactRelationshipKey(relationship);
            if (manualCandidate.disposition === 'replayed') {
              replayRequiredLineage.add(key);
            } else {
              addExpectedManagedLineage({
                ...relationship,
                workspaceId: core.proposal.workspaceId,
                proposalId: core.proposal.proposalId,
                capabilityId: core.proposal.capabilityId,
                createdAt: core.receipt.completedAt,
              });
            }
          }
        }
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
        if (pairedGate === undefined) {
          /**
           * A consumption reserved BEFORE its effect ran has no receipt yet
           * — the receipt is only knowable once the effect settles. Demanding
           * one here meant that any interruption between the reservation and
           * the settlement (a SIGKILL, a lost power cord, a transient
           * SQLITE_BUSY) permanently sealed the database READ_ONLY, and the
           * append-only triggers made the row impossible to remove. That is
           * unrecoverable loss on the only real effects the product has, and
           * it locked out `action.reconcile` — the capability built to
           * resolve exactly this situation.
           *
           * A pre-effect marker for the same proposal is what distinguishes
           * "interrupted mid-attempt" from "consumption fabricated with no
           * decision behind it". The latter still fails closed.
           */
          if (
            !this.#hasPreEffectMarkerForProposal(
              canonical.proposalId,
              canonical.workspaceId,
              canonical.capabilityId,
            )
          ) {
            fail(
              `rate-limit consumption ${String(sequence)} lacks its successful gate receipt`,
            );
          }
        } else if (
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
        // A durable Minds task's creation settlement reuses the ORIGINAL
        // action.request authority (ADR-012); only legacy simulations pair
        // with a simulation.continue dispatch receipt.
        const taskPreparationRow =
          record.interactionId !== null &&
          this.#pragmaInteger('user_version') >= 14
            ? (this.#database
                .prepare(
                  `SELECT preparations.action_id AS action_id
                   FROM minds_task_preparations AS preparations
                   JOIN mind_audit_events AS audits
                     ON audits.action_id = preparations.action_id
                   WHERE preparations.workspace_id = ?
                     AND preparations.request_id = ?
                     AND audits.interaction_id = ?
                   LIMIT 1`,
                )
                .get(
                  record.workspaceId,
                  record.requestId,
                  record.interactionId,
                ) as SQLiteRow | undefined)
            : undefined;
        let pairedGate: {
          readonly proposal: ProposalEnvelope;
          readonly receipt: ExecutionReceipt;
        } | null = null;
        if (taskPreparationRow !== undefined) {
          const originalReceipt = this.#database
            .prepare(
              `SELECT 1 AS found FROM gate_receipts
               WHERE proposal_id = ? AND workspace_id = ?
                 AND capability_id = 'action.request'
                 AND outcome = 'confirmed_executed'`,
            )
            .get(record.proposalId, record.workspaceId);
          if (originalReceipt === undefined) {
            fail(
              `simulation record ${record.simulationId} lacks its original action.request authority`,
            );
          }
        } else {
          pairedGate =
            simulationAuthorityByProposal.get(record.proposalId) ??
            fail(
              `simulation record ${record.simulationId} lacks its exact dispatching Gate authority`,
            );
          if (
            pairedGate.proposal.requestId !== record.requestId ||
            pairedGate.proposal.workspaceId !== record.workspaceId ||
            pairedGate.receipt.completedAt !== record.createdAt
          ) {
            fail(
              `simulation record ${record.simulationId} lacks its exact dispatching Gate authority`,
            );
          }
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
        const citedMemoryIds = [
          ...new Set(
            record.concepts.flatMap((concept) => [
              ...concept.respectsMemoryIds,
              ...concept.challengesMemoryIds,
            ]),
          ),
        ];
        if (citedMemoryIds.length > 64) {
          fail(
            `simulation record ${record.simulationId} exceeds the 64-edge lineage limit`,
          );
        }
        for (const memoryId of citedMemoryIds) {
          if (pairedGate !== null) {
            const historicalStatus = this.#memoryStatusAtAuthorityCursor(
              record.workspaceId,
              memoryId,
              pairedGate.proposal.basedOnProjectionCursor.sequence,
              pairedGate.receipt.completedAt,
            );
            if (historicalStatus !== 'active') {
              fail(
                `simulation record ${record.simulationId} cites memory ${memoryId} that was absent, cross-Workspace, or inactive at its Gate receipt`,
              );
            }
          }
          addExpectedManagedLineage({
            workspaceId: record.workspaceId,
            proposalId: record.proposalId,
            capabilityId:
              pairedGate !== null
                ? 'simulation.continue'
                : mindsCapabilityIdForVariant('creation.continue_work'),
            createdAt: record.createdAt,
            fromKind: 'simulation',
            fromId: record.simulationId,
            toKind: 'memory',
            toId: memoryId,
            edgeKind: 'depends_on',
          });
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
      const operatorBindingTablePresent =
        this.#database
          .prepare(
            `SELECT 1 AS present FROM sqlite_schema
             WHERE type = 'table' AND name = 'workspace_operator_bindings'`,
          )
          .get() !== undefined;
      if (operatorBindingTablePresent) {
      const operatorBindingRows = this.#database
        .prepare(
          `SELECT binding_sequence, binding_id, workspace_id,
                  operator_user_id, binding_version, record_json,
                  record_digest, created_at
           FROM workspace_operator_bindings ORDER BY binding_sequence`,
        )
        .all() as SQLiteRow[];
      let expectedOperatorBindingSequence = 1;
      const latestOperatorBindingByWorkspace = new Map<
        string,
        { readonly version: number; readonly bindingId: string }
      >();
      for (const row of operatorBindingRows) {
        const sequence = rowNumber(row, 'binding_sequence');
        if (sequence !== expectedOperatorBindingSequence) {
          fail(
            `workspace operator binding sequence gap at ${String(expectedOperatorBindingSequence)}`,
          );
        }
        expectedOperatorBindingSequence += 1;
        const recordJson = jsonObject(
          rowString(row, 'record_json'),
          `workspace operator binding ${String(sequence)}`,
        );
        if (
          sha256CanonicalJson(recordJson) !== rowString(row, 'record_digest')
        ) {
          fail(`workspace operator binding ${String(sequence)} digest mismatch`);
        }
        const record = WorkspaceOperatorBindingSchema.parse(recordJson);
        if (
          rowString(row, 'binding_id') !== record.bindingId ||
          rowString(row, 'workspace_id') !== record.workspaceId ||
          rowString(row, 'operator_user_id') !== record.operatorUserId ||
          rowNumber(row, 'binding_version') !== record.bindingVersion ||
          rowString(row, 'created_at') !== record.boundAt
        ) {
          fail(`workspace operator binding ${String(sequence)} index mismatch`);
        }
        const previous =
          latestOperatorBindingByWorkspace.get(record.workspaceId) ?? null;
        const expectedVersion = previous === null ? 1 : previous.version + 1;
        const expectedSupersedes =
          previous === null ? null : previous.bindingId;
        if (
          record.bindingVersion !== expectedVersion ||
          record.supersedesBindingId !== expectedSupersedes
        ) {
          fail(
            `workspace operator binding ${String(sequence)} breaks its Workspace supersession chain`,
          );
        }
        latestOperatorBindingByWorkspace.set(record.workspaceId, {
          version: record.bindingVersion,
          bindingId: record.bindingId,
        });
      }
      }
      const creationCompletions = this.#database
        .prepare(
          `SELECT interaction_id FROM mind_audit_events
           WHERE phase = 'COMPLETED' AND task = 'creation'
           ORDER BY audit_sequence`,
        )
        .all() as SQLiteRow[];
      for (const row of creationCompletions) {
        const interactionId = rowString(row, 'interaction_id');
        const pairedRecord = this.#database
          .prepare(
            'SELECT 1 AS found FROM simulation_records WHERE interaction_id = ?',
          )
          .get(interactionId);
        if (pairedRecord !== undefined) continue;
        // Durable-task creation whose authority binding drifted before
        // settlement keeps its paid reply as a non-authoritative recovered
        // draft instead of a simulation record — exactly one of the two.
        const driftedDraft =
          this.#pragmaInteger('user_version') >= 14
            ? this.#database
                .prepare(
                  `SELECT 1 AS found FROM minds_operational_results
                   WHERE interaction_id = ?
                     AND task_variant = 'creation.continue_work'
                     AND result_kind = 'authority_drifted_draft'`,
                )
                .get(interactionId)
            : undefined;
        if (driftedDraft === undefined) {
          fail(
            `creation completion ${interactionId} lacks its simulation record`,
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
        const attentionCapability = authorizingCapabilityForAttention(event);
        if (attentionCapability !== null) {
          const pairedReceipt = this.#database
            .prepare(
              `SELECT 1 AS found FROM gate_receipts
               WHERE proposal_id = ? AND capability_id = ?
                 AND outcome IN ('executed', 'confirmed_executed')`,
            )
            .get(event.proposalId, attentionCapability);
          if (pairedReceipt === undefined) {
            fail(
              `attention event ${event.attentionEventId} lacks its ${attentionCapability} gate receipt`,
            );
          }
        }
      }

      const requireSuccessfulReceipt = (
        proposalId: string,
        workspaceId: string,
        what: string,
        expectedCapabilities: readonly string[],
      ): void => {
        if (expectedCapabilities.length === 0) {
          fail(`${what} has no authorizing capability`);
        }
        const rows = this.#database
          .prepare(
            `SELECT capability_id, outcome FROM gate_receipts
             WHERE proposal_id = ? AND workspace_id = ?
               AND outcome IN ('simulated', 'executed', 'confirmed_executed')`,
          )
          .all(proposalId, workspaceId) as SQLiteRow[];
        const allowed = new Set(expectedCapabilities);
        const paired = rows.some((row) => {
          const capabilityId = rowString(row, 'capability_id');
          const outcome = rowString(row, 'outcome');
          return (
            allowed.has(capabilityId) &&
            (outcome === 'executed' ||
              outcome === 'confirmed_executed' ||
              (capabilityId === 'simulation.continue' && outcome === 'simulated'))
          );
        });
        if (!paired) {
          fail(
            `${what} lacks a successful gate receipt for ${expectedCapabilities.join(' or ')}`,
          );
        }
      };

      // v6 agency journal: contiguous, digest-bound, gate-born, declared
      // before updated, immutable identity preserved, projection-consistent.
      const agencySnapshots = new Map<
        string,
        { record: AgencyRecord; eventId: string; at: string }
      >();
      let expectedAgencySequence = 1;
      for (const row of this.#database
        .prepare(
          `SELECT agency_sequence, agency_event_id, workspace_id, record_kind,
                  record_id, event_kind, proposal_id, event_json, event_digest,
                  created_at
           FROM agency_events ORDER BY agency_sequence`,
        )
        .all() as SQLiteRow[]) {
        const sequence = rowNumber(row, 'agency_sequence');
        if (sequence !== expectedAgencySequence) {
          fail(`agency event sequence gap at ${String(expectedAgencySequence)}`);
        }
        expectedAgencySequence += 1;
        const payload = jsonObject(
          rowString(row, 'event_json'),
          `agency event ${String(sequence)}`,
        );
        if (sha256CanonicalJson(payload) !== rowString(row, 'event_digest')) {
          fail(`agency event ${String(sequence)} digest mismatch`);
        }
        const event = AgencyEventSchema.parse(payload);
        if (
          rowString(row, 'agency_event_id') !== event.agencyEventId ||
          rowString(row, 'workspace_id') !== event.workspaceId ||
          rowString(row, 'record_kind') !== event.recordKind ||
          rowString(row, 'record_id') !== event.recordId ||
          rowString(row, 'event_kind') !== event.kind ||
          rowString(row, 'proposal_id') !== event.proposalId ||
          rowString(row, 'created_at') !== event.occurredAt
        ) {
          fail(`agency event ${String(sequence)} index mismatch`);
        }
        const recordKey = scopedIdentity(event.workspaceId, event.recordId);
        if (event.kind === 'declared') {
          if (agencySnapshots.has(recordKey)) {
            fail(`agency record ${event.recordId} declared twice`);
          }
          const initialStatus = agencyInitialStatus(event.record);
          if (agencyRecordStatus(event.record) !== initialStatus) {
            fail(
              `agency record ${event.recordId} was declared in ${agencyRecordStatus(event.record)} instead of ${initialStatus}`,
            );
          }
        } else {
          const previous =
            agencySnapshots.get(recordKey) ??
            fail(`agency record ${event.recordId} updated before declaration`);
          if (
            previous.record.protocol !== event.record.protocol ||
            previous.record.createdAt !== event.record.createdAt
          ) {
            fail(
              `agency record ${event.recordId} update rewrites immutable identity`,
            );
          }
          if (!agencyStatusTransitionAllowed(previous.record, event.record)) {
            fail(
              `agency record ${event.recordId} illegally transitions from ${agencyRecordStatus(previous.record)} to ${agencyRecordStatus(event.record)}`,
            );
          }
        }
        if (
          event.record.protocol === 'continuum.plan-task.v1' &&
          event.record.status === 'done_verified'
        ) {
          const evidence =
            event.record.completionEvidence ??
            fail(`done_verified task ${event.recordId} has no evidence`);
          for (const observationId of evidence.observationIds) {
            const observation =
              (this.#database
              .prepare(
                `SELECT action_id, workspace_id, matches_expected
                 FROM outcome_observations WHERE observation_id = ?`,
              )
              .get(observationId) as SQLiteRow | undefined) ??
              fail(
                `done_verified task ${event.recordId} names an absent observation ${observationId}`,
              );
            if (
              rowString(observation, 'workspace_id') !== event.workspaceId ||
              rowNumber(observation, 'matches_expected') !== 1 ||
              (evidence.actionIds.length > 0 &&
                !evidence.actionIds.includes(rowString(observation, 'action_id')))
            ) {
              fail(
                `done_verified task ${event.recordId} has invalid completion observation ${observationId}`,
              );
            }
          }
        }
        agencySnapshots.set(recordKey, {
          record: event.record,
          eventId: event.agencyEventId,
          at: event.occurredAt,
        });
        const authorizingCapability = authorizingCapabilityForAgency(
          event.recordKind,
        );
        rememberAuthorizingCapability(
          event.workspaceId,
          event.proposalId,
          authorizingCapability,
        );
        requireSuccessfulReceipt(
          event.proposalId,
          event.workspaceId,
          `agency event ${event.agencyEventId}`,
          [authorizingCapability],
        );
      }
      const agencyProjectionRows = this.#database
        .prepare(
          `SELECT workspace_id, record_id, record_kind, status, record_json,
                  last_agency_event_id, updated_at
           FROM agency_records`,
        )
        .all() as SQLiteRow[];
      if (agencyProjectionRows.length !== agencySnapshots.size) {
        fail('agency projection row count diverges from the journal');
      }
      for (const row of agencyProjectionRows) {
        const workspaceId = rowString(row, 'workspace_id');
        const recordId = rowString(row, 'record_id');
        const snapshot =
          agencySnapshots.get(scopedIdentity(workspaceId, recordId)) ??
          fail(`agency projection row ${recordId} has no journal support`);
        if (
          canonicalJson(
            jsonObject(
              rowString(row, 'record_json'),
              `agency projection ${recordId}`,
            ),
          ) !== canonicalJson(snapshot.record as unknown as JsonValue) ||
          rowString(row, 'record_kind') !== agencyRecordKind(snapshot.record) ||
          rowString(row, 'status') !== agencyRecordStatus(snapshot.record) ||
          rowString(row, 'last_agency_event_id') !== snapshot.eventId ||
          rowString(row, 'updated_at') !== snapshot.at
        ) {
          fail(`agency projection row ${recordId} diverges from the journal`);
        }
      }

      // Observation pairing map, loaded before the action replay so the
      // succeeded-settlement direction can be checked in stream order.
      const observationsBySettlementEvent = new Map<
        string,
        { observationId: string; matches: boolean }
      >();
      for (const row of this.#database
        .prepare(
          `SELECT observation_id, matches_expected, settlement_action_event_id
           FROM outcome_observations`,
        )
        .all() as SQLiteRow[]) {
        observationsBySettlementEvent.set(
          rowString(row, 'settlement_action_event_id'),
          {
            observationId: rowString(row, 'observation_id'),
            matches: rowNumber(row, 'matches_expected') === 1,
          },
        );
      }

      // v6 action journal: full state-machine replay with settlement
      // honesty (succeeded ⇔ matching observation) and projection equality.
      const actionReplays = new Map<
        string,
        {
          state: string;
          effectKey: string;
          capabilityId: string;
          workspaceId: string;
          attempt: number;
          verified: boolean;
          eventId: string;
          at: string;
        }
      >();
      let expectedActionSequence = 1;
      for (const row of this.#database
        .prepare(
          `SELECT action_sequence, action_event_id, action_id, workspace_id,
                  event_kind, capability_id, effect_key, attempt_number,
                  proposal_id, event_json, event_digest, created_at
           FROM action_events ORDER BY action_sequence`,
        )
        .all() as SQLiteRow[]) {
        const sequence = rowNumber(row, 'action_sequence');
        if (sequence !== expectedActionSequence) {
          fail(`action event sequence gap at ${String(expectedActionSequence)}`);
        }
        expectedActionSequence += 1;
        const payload = jsonObject(
          rowString(row, 'event_json'),
          `action event ${String(sequence)}`,
        );
        if (sha256CanonicalJson(payload) !== rowString(row, 'event_digest')) {
          fail(`action event ${String(sequence)} digest mismatch`);
        }
        const event = ActionEventSchema.parse(payload);
        if (
          rowString(row, 'action_event_id') !== event.actionEventId ||
          rowString(row, 'action_id') !== event.actionId ||
          rowString(row, 'workspace_id') !== event.workspaceId ||
          rowString(row, 'event_kind') !== event.kind ||
          rowString(row, 'capability_id') !== event.capabilityId ||
          rowString(row, 'effect_key') !== event.effectKey ||
          rowNumber(row, 'attempt_number') !== event.attemptNumber ||
          rowString(row, 'proposal_id') !== event.proposalId ||
          rowString(row, 'created_at') !== event.occurredAt
        ) {
          fail(`action event ${String(sequence)} index mismatch`);
        }
        const replay = actionReplays.get(event.actionId) ?? null;
        const priorState = replay?.state ?? ACTION_ABSENT_STATE;
        const legalFrom = ACTION_TRANSITIONS[event.kind] ?? new Set<string>();
        if (!legalFrom.has(priorState)) {
          fail(
            `action event ${String(sequence)} (${event.kind}) illegally leaves state ${priorState}`,
          );
        }
        if (replay !== null) {
          if (
            event.effectKey !== replay.effectKey ||
            event.capabilityId !== replay.capabilityId ||
            event.workspaceId !== replay.workspaceId
          ) {
            fail(`action event ${String(sequence)} drifts its action identity`);
          }
        }
        const expectedAttempt =
          event.kind === 'started'
            ? (replay?.attempt ?? 0) + 1
            : event.kind === 'requested' || event.kind === 'authorized'
              ? 1
              : Math.max(replay?.attempt ?? 1, 1);
        if (event.attemptNumber !== expectedAttempt) {
          fail(
            `action event ${String(sequence)} attempt ${String(event.attemptNumber)} diverges from replay ${String(expectedAttempt)}`,
          );
        }
        const paired = observationsBySettlementEvent.get(event.actionEventId);
        if (
          event.kind === 'settled' ||
          event.kind === 'compensation_settled'
        ) {
          const claimed = event.settlement?.observationId ?? null;
          if ((claimed !== null) !== (paired !== undefined)) {
            fail(
              `action settlement ${event.actionEventId} and its observation disagree about pairing`,
            );
          }
          if (claimed !== null && paired !== undefined) {
            if (paired.observationId !== claimed) {
              fail(
                `action settlement ${event.actionEventId} binds a different observation`,
              );
            }
          }
          if (event.settlement?.outcome === 'succeeded') {
            if (paired === undefined || !paired.matches) {
              fail(
                `succeeded settlement ${event.actionEventId} lacks a matching outcome observation`,
              );
            }
          }
        } else if (paired !== undefined) {
          fail(
            `outcome observation pairs a non-settlement event ${event.actionEventId}`,
          );
        }
        if (!PRE_EFFECT_ACTION_KINDS.has(event.kind)) {
          /**
           * Pre-effect markers are written BEFORE their effect runs, so
           * their receipt cannot exist yet. Every other action event is
           * gate-born and must pair with a receipt for the capability that
           * is actually authorized to produce it — a receipt for some
           * unrelated capability is not authorization for this event.
           *
           * The action's own capability authorizes its forward lifecycle;
           * reversing a completed effect is a different act with its own
           * capability, so compensation events pair with that one instead.
           *
           * Narrow ADR-012 branch: a prepared Minds task's derived
           * settled/reconciling events run under the ORIGINAL confirmed
           * action.request receipt and the fixed service principal — the
           * durable Runner must not forge a fresh human receipt per cycle.
           * The branch exists only for events whose Action carries a
           * confirmed Preparation; an identically shaped ordinary Action
           * still requires its own capability receipt, and the prepared
           * cross-authority verifier separately re-proves the receipt ↔
           * Preparation byte binding.
           */
          const mindsDerivedShape =
            (event.kind === 'settled' || event.kind === 'reconciling') &&
            event.effectKey === `minds-task:${event.actionId}` &&
            event.request === null &&
            event.attemptNumber === 1;
          const mindsPreparationRow =
            mindsDerivedShape && hasMindsTaskAuditIndexes
              ? (this.#database
                  .prepare(
                    `SELECT record_json FROM minds_task_preparations
                     WHERE workspace_id = ? AND action_id = ?`,
                  )
                  .get(event.workspaceId, event.actionId) as
                  | SQLiteRow
                  | undefined)
              : undefined;
          if (mindsPreparationRow !== undefined) {
            const mindsPreparation =
              ConfirmedMindsTaskPreparationSchema.parse(
                jsonObject(
                  rowString(mindsPreparationRow, 'record_json'),
                  `prepared Minds task ${event.actionId}`,
                ),
              );
            if (
              event.actorPrincipalId !==
              mindsPreparation.runtimeAuthorization.servicePrincipalId
            ) {
              fail(
                `Minds task event ${event.actionEventId} was not written by the fixed service principal`,
              );
            }
            requireSuccessfulReceipt(
              event.proposalId,
              event.workspaceId,
              `Minds task event ${event.actionEventId}`,
              ['action.request'],
            );
          } else {
            const authorizingCapability = authorizingCapabilityFor(event);
            rememberAuthorizingCapability(
              event.workspaceId,
              event.proposalId,
              authorizingCapability,
            );
            requireSuccessfulReceipt(
              event.proposalId,
              event.workspaceId,
              `action event ${event.actionEventId}`,
              [authorizingCapability],
            );
          }
        }
        const nextVerified =
          event.kind === 'settled' &&
          event.settlement?.outcome === 'succeeded' &&
          paired?.matches === true
            ? true
            : (replay?.verified ?? false);
        actionReplays.set(event.actionId, {
          state: actionStateAfter(event),
          effectKey: event.effectKey,
          capabilityId: event.capabilityId,
          workspaceId: event.workspaceId,
          attempt:
            event.kind === 'requested' || event.kind === 'authorized'
              ? (replay?.attempt ?? 0)
              : event.attemptNumber,
          verified: nextVerified,
          eventId: event.actionEventId,
          at: event.occurredAt,
        });
      }
      const actionProjectionRows = this.#database
        .prepare(
          `SELECT action_id, workspace_id, capability_id, effect_key, state,
                  verified, attempt_number, last_action_event_id, updated_at
           FROM action_state`,
        )
        .all() as SQLiteRow[];
      if (actionProjectionRows.length !== actionReplays.size) {
        fail('action projection row count diverges from the journal');
      }
      const openEffects = new Set<string>();
      for (const row of actionProjectionRows) {
        const actionId = rowString(row, 'action_id');
        const replay =
          actionReplays.get(actionId) ??
          fail(`action projection row ${actionId} has no journal support`);
        if (
          rowString(row, 'workspace_id') !== replay.workspaceId ||
          rowString(row, 'capability_id') !== replay.capabilityId ||
          rowString(row, 'effect_key') !== replay.effectKey ||
          rowString(row, 'state') !== replay.state ||
          (rowNumber(row, 'verified') === 1) !== replay.verified ||
          rowNumber(row, 'attempt_number') !== replay.attempt ||
          rowString(row, 'last_action_event_id') !== replay.eventId ||
          rowString(row, 'updated_at') !== replay.at
        ) {
          fail(`action projection row ${actionId} diverges from the journal`);
        }
        if (IN_FLIGHT_ACTION_STATES.includes(replay.state)) {
          const effectIdentity = `${replay.workspaceId} ${replay.effectKey}`;
          if (openEffects.has(effectIdentity)) {
            fail(`effect key ${replay.effectKey} is held by two open actions`);
          }
          openEffects.add(effectIdentity);
        }
      }

      // v6 outcome observations: contiguous, digest-bound, and each one
      // pairing exactly one settlement of the same action.
      let expectedObservationSequence = 1;
      for (const row of this.#database
        .prepare(
          `SELECT observation_sequence, observation_id, action_id,
                  workspace_id, method, matches_expected,
                  settlement_action_event_id, observation_json,
                  observation_digest, created_at
           FROM outcome_observations ORDER BY observation_sequence`,
        )
        .all() as SQLiteRow[]) {
        const sequence = rowNumber(row, 'observation_sequence');
        if (sequence !== expectedObservationSequence) {
          fail(
            `outcome observation sequence gap at ${String(expectedObservationSequence)}`,
          );
        }
        expectedObservationSequence += 1;
        const payload = jsonObject(
          rowString(row, 'observation_json'),
          `outcome observation ${String(sequence)}`,
        );
        if (
          sha256CanonicalJson(payload) !== rowString(row, 'observation_digest')
        ) {
          fail(`outcome observation ${String(sequence)} digest mismatch`);
        }
        const observation = OutcomeObservationSchema.parse(payload);
        if (
          rowString(row, 'observation_id') !== observation.observationId ||
          rowString(row, 'action_id') !== observation.actionId ||
          rowString(row, 'workspace_id') !== observation.workspaceId ||
          rowString(row, 'method') !== observation.method ||
          (rowNumber(row, 'matches_expected') === 1) !==
            observation.matchesExpected ||
          rowString(row, 'created_at') !== observation.observedAt
        ) {
          fail(`outcome observation ${String(sequence)} index mismatch`);
        }
        const settlementRow = this.#database
          .prepare(
            `SELECT action_id, event_kind FROM action_events
             WHERE action_event_id = ?`,
          )
          .get(rowString(row, 'settlement_action_event_id')) as
          | SQLiteRow
          | undefined;
        if (
          settlementRow === undefined ||
          rowString(settlementRow, 'action_id') !== observation.actionId ||
          (rowString(settlementRow, 'event_kind') !== 'settled' &&
            rowString(settlementRow, 'event_kind') !== 'compensation_settled')
        ) {
          fail(
            `outcome observation ${observation.observationId} does not pair a settlement of its action`,
          );
        }
      }

      // v6 impact edges: contiguous, digest-bound, gate-born.
      let expectedImpactSequence = 1;
      const observedManagedLineage = new Set<string>();
      for (const row of this.#database
        .prepare(
          `SELECT impact_sequence, impact_edge_id, workspace_id, from_kind,
                  from_id, to_kind, to_id, edge_kind, proposal_id, edge_json,
                  edge_digest, created_at
           FROM impact_edges ORDER BY impact_sequence`,
        )
        .all() as SQLiteRow[]) {
        const sequence = rowNumber(row, 'impact_sequence');
        if (sequence !== expectedImpactSequence) {
          fail(`impact edge sequence gap at ${String(expectedImpactSequence)}`);
        }
        expectedImpactSequence += 1;
        const payload = jsonObject(
          rowString(row, 'edge_json'),
          `impact edge ${String(sequence)}`,
        );
        if (sha256CanonicalJson(payload) !== rowString(row, 'edge_digest')) {
          fail(`impact edge ${String(sequence)} digest mismatch`);
        }
        const edge = ImpactEdgeSchema.parse(payload);
        if (
          rowString(row, 'impact_edge_id') !== edge.impactEdgeId ||
          rowString(row, 'workspace_id') !== edge.workspaceId ||
          rowString(row, 'from_kind') !== edge.from.kind ||
          rowString(row, 'from_id') !== edge.from.id ||
          rowString(row, 'to_kind') !== edge.to.kind ||
          rowString(row, 'to_id') !== edge.to.id ||
          rowString(row, 'edge_kind') !== edge.edgeKind ||
          rowString(row, 'proposal_id') !== edge.proposalId ||
          rowString(row, 'created_at') !== edge.createdAt
        ) {
          fail(`impact edge ${String(sequence)} index mismatch`);
        }
        const relationship: ExpectedImpactRelationship = {
          fromKind: edge.from.kind,
          fromId: edge.from.id,
          toKind: edge.to.kind,
          toId: edge.to.id,
          edgeKind: edge.edgeKind,
        };
        if (isManagedLineageRelationship(relationship)) {
          const key = impactRelationshipKey(relationship);
          const expected =
            expectedManagedLineage.get(key) ??
            fail(
              `managed impact edge ${edge.impactEdgeId} has no exact simulation/manual-candidate authority`,
            );
          if (
            edge.workspaceId !== expected.workspaceId ||
            edge.proposalId !== expected.proposalId ||
            edge.createdAt !== expected.createdAt ||
            !(
              expected.capabilityId === 'simulation.continue' ||
              expected.capabilityId === 'simulation.promote' ||
              expected.capabilityId === 'memory.note.capture' ||
              // Durable-task creation settles simulations under the original
              // action.request authority; its lineage edges carry the task
              // capability rather than a simulation.continue dispatch.
              expected.capabilityId ===
                mindsCapabilityIdForVariant('creation.continue_work')
            )
          ) {
            fail(
              `managed impact edge ${edge.impactEdgeId} drifts its Workspace, proposal, or creation time`,
            );
          }
          if (observedManagedLineage.has(key)) {
            fail(`managed impact relationship ${key} is recorded more than once`);
          }
          observedManagedLineage.add(key);
        }
        const expectedCapabilities =
          expectedCapabilitiesByProposal.get(
            scopedIdentity(edge.workspaceId, edge.proposalId),
          ) ??
          fail(
            `impact edge ${edge.impactEdgeId} lacks a causally related agency or action event`,
          );
        requireSuccessfulReceipt(
          edge.proposalId,
          edge.workspaceId,
          `impact edge ${edge.impactEdgeId}`,
          [...expectedCapabilities],
        );
      }
      for (const key of expectedManagedLineage.keys()) {
        if (!observedManagedLineage.has(key)) {
          fail(`required managed impact relationship ${key} is missing`);
        }
      }
      for (const key of replayRequiredLineage) {
        if (!observedManagedLineage.has(key)) {
          fail(
            `manual candidate replay requires missing impact relationship ${key}`,
          );
        }
      }

      // Schema v10 Colophon: the journal is globally contiguous, each
      // project is an independently chained state machine, the rebuildable
      // projection must be byte-semantically identical to replay, and every
      // proposal batch is paired to one exact successful Gate receipt.
      const colophonTable = this.#database
        .prepare(
          `SELECT 1 AS found FROM sqlite_schema
           WHERE type = 'table' AND name = 'colophon_lineage_events'`,
        )
        .get();
      if (colophonTable !== undefined) {
        const replayByProject = new Map<string, ColophonProjectProjection>();
        const batchByProposal = new Map<
          string,
          {
            workspaceId: string;
            proposalId: string;
            capabilityId: string;
            eventIds: string[];
            sealRecordDigest?: string;
          }
        >();
        let expectedLineageSequence = 1;
        for (const row of this.#database
          .prepare(
            `SELECT lineage_sequence, event_id, workspace_id, project_id,
                    project_sequence, proposal_id, event_kind, actor_kind,
                    actor_id, event_json, event_digest, previous_digest,
                    digest, occurred_at
             FROM colophon_lineage_events ORDER BY lineage_sequence`,
          )
          .all() as SQLiteRow[]) {
          const lineageSequence = rowNumber(row, 'lineage_sequence');
          if (lineageSequence !== expectedLineageSequence) {
            fail(
              `Colophon lineage sequence gap at ${String(expectedLineageSequence)}`,
            );
          }
          expectedLineageSequence += 1;
          const event = assertColophonLineageEventIntegrity(
            colophonEventFromRow(row),
          );
          if (
            rowString(row, 'event_id') !== event.eventId ||
            rowString(row, 'workspace_id') !== event.workspaceId ||
            rowString(row, 'project_id') !== event.projectId ||
            rowNumber(row, 'project_sequence') !== event.projectSequence ||
            rowString(row, 'proposal_id') !== event.proposalId ||
            rowString(row, 'event_kind') !== event.body.kind ||
            rowString(row, 'actor_kind') !== event.actor.kind ||
            rowString(row, 'actor_id') !== event.actor.principalId ||
            rowString(row, 'event_digest') !== event.eventDigest ||
            rowString(row, 'previous_digest') !== event.previousDigest ||
            rowString(row, 'digest') !== event.digest ||
            rowString(row, 'occurred_at') !== event.occurredAt
          ) {
            fail(
              `Colophon lineage event ${String(lineageSequence)} index mismatch`,
            );
          }
          const projectKey = scopedIdentity(event.workspaceId, event.projectId);
          const projection = reduceColophonLineageEvent(
            replayByProject.get(projectKey) ?? null,
            event,
          );
          replayByProject.set(projectKey, projection);

          const proposalKey = scopedIdentity(
            event.workspaceId,
            event.proposalId,
          );
          const capabilityId = authorizingCapabilityForColophon(
            event.body,
          );
          const priorBatch = batchByProposal.get(proposalKey);
          if (
            priorBatch !== undefined &&
            priorBatch.capabilityId !== capabilityId
          ) {
            fail(
              `Colophon proposal ${event.proposalId} crosses capability boundaries`,
            );
          }
          const batch = priorBatch ?? {
            workspaceId: event.workspaceId,
            proposalId: event.proposalId,
            capabilityId,
            eventIds: [],
          };
          batch.eventIds.push(event.eventId);
          batchByProposal.set(proposalKey, batch);
        }

        const projectionRows = this.#database
          .prepare(
            `SELECT workspace_id, project_id, state, handoffs_paused,
                    review_required, projection_json, last_event_id,
                    last_project_sequence, head_digest, updated_at
             FROM colophon_projects`,
          )
          .all() as SQLiteRow[];
        if (projectionRows.length !== replayByProject.size) {
          fail('Colophon project projection count diverges from the journal');
        }
        for (const row of projectionRows) {
          const workspaceId = rowString(row, 'workspace_id');
          const projectId = rowString(row, 'project_id');
          const replay =
            replayByProject.get(scopedIdentity(workspaceId, projectId)) ??
            fail(
              `Colophon project projection ${projectId} has no journal support`,
            );
          const stored = ColophonProjectProjectionSchema.parse(
            jsonObject(
              rowString(row, 'projection_json'),
              `Colophon project projection ${projectId}`,
            ),
          );
          if (
            sha256CanonicalJson(stored as unknown as JsonValue) !==
              sha256CanonicalJson(replay as unknown as JsonValue) ||
            rowString(row, 'state') !== replay.state ||
            (rowNumber(row, 'handoffs_paused') === 1) !==
              replay.handoffsPaused ||
            (rowNumber(row, 'review_required') === 1) !==
              replay.reviewRequired ||
            rowString(row, 'last_event_id') !== replay.lastEventId ||
            rowNumber(row, 'last_project_sequence') !== replay.lastSequence ||
            rowString(row, 'head_digest') !== replay.lineageHeadDigest ||
            rowString(row, 'updated_at') !== replay.updatedAt
          ) {
            fail(
              `Colophon project projection ${projectId} diverges from replay`,
            );
          }
        }

        // Schema v11 Seal imports are separate from the project state
        // machine: they preserve a verified pure-data bundle without
        // upgrading it into project truth. They still form one contiguous,
        // anchored authority journal and require one exact human Gate receipt.
        const sealTable = this.#database
          .prepare(
            `SELECT 1 AS found FROM sqlite_schema
             WHERE type = 'table' AND name = 'colophon_seal_verifications'`,
          )
          .get();
        if (sealTable !== undefined) {
          let expectedVerificationSequence = 1;
          for (const row of this.#database
            .prepare(
              `SELECT verification_sequence, authority_event_id,
                      verification_id, proposal_id, workspace_id, project_id,
                      bundle_id, selected_claim_digest, overall_result,
                      record_json, record_digest, bundle_digest,
                      trust_store_digest, prepared_at
               FROM colophon_seal_verifications
               ORDER BY verification_sequence`,
            )
            .all() as SQLiteRow[]) {
            const sequence = rowNumber(row, 'verification_sequence');
            if (sequence !== expectedVerificationSequence) {
              fail(
                `Colophon Seal verification sequence gap at ${String(expectedVerificationSequence)}`,
              );
            }
            expectedVerificationSequence += 1;
            const verification = assertStoredSealVerificationIntegrity(
              jsonObject(
                rowString(row, 'record_json'),
                `Colophon Seal verification ${String(sequence)}`,
              ),
            );
            EventIdSchema.parse(verification.authority_event_id);
            ProposalEnvelopeSchema.shape.proposalId.parse(
              verification.proposal_id,
            );
            if (
              rowString(row, 'authority_event_id') !==
                verification.authority_event_id ||
              rowString(row, 'verification_id') !==
                verification.verification_id ||
              rowString(row, 'proposal_id') !== verification.proposal_id ||
              rowString(row, 'workspace_id') !== verification.workspace_id ||
              rowString(row, 'project_id') !== verification.project_id ||
              rowString(row, 'bundle_id') !==
                verification.bundle.payload.bundle_id ||
              rowString(row, 'selected_claim_digest') !==
                verification.bundle.payload.selected_claim_digest ||
              rowString(row, 'overall_result') !==
                verification.report.overall_result ||
              rowString(row, 'record_digest') !==
                storedSealVerificationDigest(verification) ||
              rowString(row, 'bundle_digest') !== verification.bundle_digest ||
              rowString(row, 'trust_store_digest') !==
                verification.trust_store_digest ||
              rowString(row, 'prepared_at') !== verification.prepared_at
            ) {
              fail(
                `Colophon Seal verification ${String(sequence)} index or digest mismatch`,
              );
            }
            if (
              !replayByProject.has(
                scopedIdentity(
                  verification.workspace_id,
                  verification.project_id,
                ),
              )
            ) {
              fail(
                `Colophon Seal verification ${verification.verification_id} has no project authority`,
              );
            }
            const proposalKey = scopedIdentity(
              verification.workspace_id,
              verification.proposal_id,
            );
            if (batchByProposal.has(proposalKey)) {
              fail(
                `Colophon Seal proposal ${verification.proposal_id} is reused by another authority batch`,
              );
            }
            batchByProposal.set(proposalKey, {
              workspaceId: verification.workspace_id,
              proposalId: verification.proposal_id,
              capabilityId: 'colophon.seal.import',
              eventIds: [verification.authority_event_id],
              sealRecordDigest: storedSealVerificationDigest(verification),
            });
          }
        }

        for (const batch of batchByProposal.values()) {
          const receiptRows = this.#database
            .prepare(
              `SELECT receipt_json, execution_input_json FROM gate_receipts
               WHERE proposal_id = ? AND workspace_id = ?
                 AND capability_id = ?
                 AND outcome IN ('executed', 'confirmed_executed')`,
            )
            .all(
              batch.proposalId,
              batch.workspaceId,
              batch.capabilityId,
            ) as SQLiteRow[];
          if (receiptRows.length !== 1) {
            fail(
              `Colophon proposal ${batch.proposalId} does not have exactly one successful ${batch.capabilityId} receipt`,
            );
          }
          const receipt = ExecutionReceiptSchema.parse(
            jsonObject(
              rowString(receiptRows[0]!, 'receipt_json'),
              `Colophon proposal ${batch.proposalId} receipt`,
            ),
          );
          if (
            receipt.eventIds.length !== batch.eventIds.length ||
            receipt.eventIds.some(
              (eventId, index) => eventId !== batch.eventIds[index],
            )
          ) {
            fail(
              `Colophon proposal ${batch.proposalId} receipt does not name its exact ordered lineage batch`,
            );
          }
          if (batch.sealRecordDigest !== undefined) {
            const executionInput = jsonObject(
              rowString(receiptRows[0]!, 'execution_input_json'),
              `Colophon Seal proposal ${batch.proposalId} execution input`,
            );
            if (
              executionInput === null ||
              Array.isArray(executionInput) ||
              typeof executionInput !== 'object'
            ) {
              fail(
                `Colophon Seal proposal ${batch.proposalId} execution input must be an object`,
              );
            }
            const executionRecord = executionInput as Readonly<
              Record<string, JsonValue>
            >;
            const plannedVerification = assertStoredSealVerificationIntegrity(
              executionRecord['verification'],
            );
            if (
              storedSealVerificationDigest(plannedVerification) !==
              batch.sealRecordDigest
            ) {
              fail(
                `Colophon Seal proposal ${batch.proposalId} receipt does not bind the stored verification record`,
              );
            }
          }
        }

        for (const row of this.#database
          .prepare(
            `SELECT workspace_id, proposal_id, capability_id
             FROM gate_receipts
             WHERE capability_id GLOB 'colophon.*'
               AND outcome IN ('executed', 'confirmed_executed')`,
          )
          .all() as SQLiteRow[]) {
          const workspaceId = rowString(row, 'workspace_id');
          const proposalId = rowString(row, 'proposal_id');
          const batch = batchByProposal.get(
            scopedIdentity(workspaceId, proposalId),
          );
          if (
            batch === undefined ||
            batch.capabilityId !== rowString(row, 'capability_id')
          ) {
            fail(
              `successful Colophon receipt ${proposalId} lacks its exact lineage batch`,
            );
          }
        }
      }
      verifyLegacyImpactLineageRepairPrimaryAuthority(this.#database);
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
  ): VerifiedManualCandidateReceipt | null {
    const verbs = MANUAL_CANDIDATE_RECEIPT_VERBS[core.proposal.capabilityId];
    if (verbs === undefined) return null;
    if (core.receipt.outcome !== 'confirmed_executed') return null;

    /**
     * The receipt detail is a wire format the gate and this verifier share;
     * see MANUAL_CANDIDATE_RECEIPT_VERBS. Both local pipelines that turn the
     * owner's own text into a candidate — adopting a simulation concept and
     * capturing a note — get the identical structural check.
     */
    const detailMatch = new RegExp(
      `^(${verbs.replayed}|${verbs.fresh}) (mem_[0-9a-f-]+)$`,
      'u',
    ).exec(core.receipt.detail ?? '');
    if (detailMatch === null) {
      return fail(
        `manual candidate receipt ${String(receiptSequence)} does not identify its result`,
      );
    }
    const memoryId = MemoryIdSchema.parse(detailMatch[2]);
    const eventIds = core.receipt.eventIds;
    if (eventIds.length === 0) {
      if (detailMatch[1] !== verbs.replayed) {
        fail(
          `manual candidate receipt ${String(receiptSequence)} claims no authority events without being a replay`,
        );
      }
      const proposedRows = this.#database
        .prepare(
          `SELECT payload_json FROM memory_events
           WHERE workspace_id = ? AND event_type = 'MEMORY_PROPOSED'
           ORDER BY sequence`,
        )
        .all(core.proposal.workspaceId) as SQLiteRow[];
      let sourceEventId: string | null = null;
      const found = proposedRows.some((row) => {
        const payload = parseDomainEventPayload(
          'MEMORY_PROPOSED',
          jsonObject(
            rowString(row, 'payload_json'),
            `promotion replay receipt ${String(receiptSequence)}`,
          ),
        ) as unknown as {
          sourceEventId: string;
          memory: { memoryId: string };
        };
        if (payload.memory.memoryId !== memoryId) return false;
        sourceEventId = SourceEventIdSchema.parse(payload.sourceEventId);
        return true;
      });
      if (!found) {
        fail(
          `manual candidate replay ${String(receiptSequence)} names an absent memory`,
        );
      }
      return {
        disposition: 'replayed',
        memoryId,
        sourceEventId:
          sourceEventId ??
          fail(
            `manual candidate replay ${String(receiptSequence)} lacks its source`,
          ),
      };
    }

    if (detailMatch[1] !== verbs.fresh || eventIds.length !== 4) {
      fail(
        `manual candidate receipt ${String(receiptSequence)} does not name the exact four-event authority transition`,
      );
    }
    const expectedTypes: readonly MemoryDomainEventType[] = [
      'SOURCE_CAPTURED',
      'MEMORY_PROPOSED',
      'EVIDENCE_BOUND',
      'MEMORY_SUBMITTED_FOR_REVIEW',
    ];
    let previousSequence: number | null = null;
    let sourceEventId: string | null = null;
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
      if (expectedTypes[index] === 'SOURCE_CAPTURED') {
        const payload = parseDomainEventPayload(
          'SOURCE_CAPTURED',
          jsonObject(
            rowString(row, 'payload_json'),
            `manual candidate receipt ${String(receiptSequence)}`,
          ),
        ) as unknown as { source: SourceEvent };
        sourceEventId = SourceEventIdSchema.parse(payload.source.sourceEventId);
      }
      if (expectedTypes[index] === 'MEMORY_PROPOSED') {
        const payload = parseDomainEventPayload(
          'MEMORY_PROPOSED',
          jsonObject(
            rowString(row, 'payload_json'),
            `promotion receipt ${String(receiptSequence)}`,
          ),
        ) as unknown as {
          sourceEventId: string;
          memory: { memoryId: string };
        };
        if (payload.memory.memoryId !== memoryId) {
          fail(
            `simulation promotion receipt ${String(receiptSequence)} names the wrong memory`,
          );
        }
        if (
          sourceEventId === null ||
          SourceEventIdSchema.parse(payload.sourceEventId) !== sourceEventId
        ) {
          fail(
            `manual candidate receipt ${String(receiptSequence)} memory does not bind its source`,
          );
        }
      }
    }
    return {
      disposition: 'fresh',
      memoryId,
      sourceEventId:
        sourceEventId ??
        fail(
          `manual candidate receipt ${String(receiptSequence)} lacks its source`,
        ),
    };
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
    readonly impactEdges?: readonly ImpactEdge[];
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
    const edges = (input.impactEdges ?? []).map((edge) =>
      ImpactEdgeSchema.parse(edge),
    );
    if (edges.length > 64) {
      fail('gated domain event batch carries at most 64 impact edges');
    }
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
    const verbs = MANUAL_CANDIDATE_RECEIPT_VERBS[bundle.proposal.capabilityId];
    if (verbs === undefined) {
      if (edges.length !== 0) {
        fail('this gated domain event capability cannot append impact lineage');
      }
    } else {
      const sourceEvent = events[0];
      const proposedEvent = events[1];
      if (
        events.length !== 4 ||
        sourceEvent?.eventType !== 'SOURCE_CAPTURED' ||
        proposedEvent?.eventType !== 'MEMORY_PROPOSED' ||
        events[2]?.eventType !== 'EVIDENCE_BOUND' ||
        events[3]?.eventType !== 'MEMORY_SUBMITTED_FOR_REVIEW'
      ) {
        fail('manual candidate lineage requires the exact four-event transition');
      }
      const source = (sourceEvent!.payload as unknown as { source: SourceEvent })
        .source;
      const memory = (
        proposedEvent!.payload as unknown as { memory: MemoryRecord }
      ).memory;
      const expected: ExpectedImpactRelationship[] = [
        {
          fromKind: 'memory',
          fromId: memory.memoryId,
          toKind: 'source',
          toId: source.sourceEventId,
          edgeKind: 'derived_from',
        },
      ];
      if (bundle.proposal.capabilityId === 'simulation.promote') {
        const execution = bundle.executionInput as Record<string, unknown>;
        const simulationId = SimulationIdSchema.parse(execution['simulationId']);
        const simulation = this.#database
          .prepare(
            `SELECT workspace_id FROM simulation_records
             WHERE simulation_id = ?`,
          )
          .get(simulationId) as SQLiteRow | undefined;
        if (
          simulation === undefined ||
          rowString(simulation, 'workspace_id') !== bundle.proposal.workspaceId
        ) {
          fail('simulation promotion lineage names an absent or cross-Workspace simulation');
        }
        expected.push({
          fromKind: 'source',
          fromId: source.sourceEventId,
          toKind: 'simulation',
          toId: simulationId,
          edgeKind: 'derived_from',
        });
      } else if (bundle.proposal.capabilityId !== 'memory.note.capture') {
        fail('manual candidate lineage has an unsupported capability');
      }
      assertExactImpactRelationships(
        edges,
        expected,
        bundle.proposal,
        'manual candidate transition',
      );
    }
    return cloneAndFreezeJson(
      this.#transaction(() => {
        const results = events.map((event) =>
          this.#appendDomainEventInTransaction(event),
        );
        this.#assertConflictAdmissionInvariant(
          events.map((event) => event.workspaceId),
        );
        this.#assertImpactRelationshipsAbsent(edges);
        this.#insertImpactEdgesInTransaction(edges);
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

  #assertMindsTaskAuthorityAvailable(): void {
    if (this.#schemaProfile === 'existing_v13_compat') {
      fail(
        'MINDS_TASK_MIGRATION_REQUIRED: Schema 14 Minds task authority is unavailable',
      );
    }
  }

  commitConfirmedMindsTaskAuthorization(
    rawInput: ConfirmedMindsTaskAuthorizationInput,
  ): {
    readonly disposition: 'committed' | 'already_committed';
    readonly actionId: string;
  } {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const preparation = ConfirmedMindsTaskPreparationSchema.parse(
      rawInput.preparation,
    );
    const executionInput = MindsTaskGateExecutionReferenceSchema.parse(
      rawInput.executionInput,
    );
    const actionEvents = rawInput.actionEvents.map((event) =>
      ActionEventSchema.parse(event),
    ) as [ActionEvent, ActionEvent];
    const overrideEvent =
      rawInput.overrideEvent === null
        ? null
        : MindsTaskControlEventSchema.parse(rawInput.overrideEvent);
    const existing = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_preparations
         WHERE preparation_id = ? OR action_id = ? OR
               (workspace_id = ? AND request_id = ?)
         LIMIT 1`,
      )
      .get(
        preparation.preparationId,
        preparation.actionId,
        preparation.workspaceId,
        preparation.requestId,
      ) as SQLiteRow | undefined;
    if (existing !== undefined) {
      const stored = ConfirmedMindsTaskPreparationSchema.parse(
        jsonObject(
          rowString(existing, 'record_json'),
          'confirmed Minds task preparation',
        ),
      );
      if (!canonicalEquals(stored, preparation)) {
        fail('confirmed Minds task request identity drift');
      }
    }
    this.#validateMindsTaskGateReference(preparation, executionInput);
    const bundle = parseGateReceiptBundle({
      proposal: rawInput.proposal,
      decision: rawInput.decision,
      receipt: rawInput.receipt,
      executionInput: executionInput as unknown as JsonValue,
    });
    this.#validateConfirmedMindsTaskAuthorization({
      preparation,
      actionEvents,
      overrideEvent,
      bundle,
      executionInput,
    });

    if (existing !== undefined) {
      if (
        !this.#confirmedMindsAuthorizationReplayMatches(
          preparation,
          actionEvents,
          overrideEvent,
          bundle,
          executionInput,
        )
      ) {
        fail('confirmed Minds task request identity drift');
      }
      return cloneAndFreezeJson({
        disposition: 'already_committed' as const,
        actionId: preparation.actionId,
      });
    }

    this.#transaction(() => {
      if (
        this.#actionStateRow(preparation.actionId) !== null ||
        this.#database
          .prepare('SELECT 1 FROM gate_receipts WHERE proposal_id = ?')
          .get(bundle.proposal.proposalId) !== undefined
      ) {
        fail('confirmed Minds task request identity drift');
      }
      this.#appendConfirmedMindsTaskPreparationInTransaction(preparation);
      if (overrideEvent !== null) {
        this.#insertMindsTaskControlEventInTransaction(overrideEvent);
      }
      let state: StoredActionState | null = null;
      for (const event of actionEvents) {
        this.#insertActionEventInTransaction(event);
        state = this.#applyActionProjection(event, null, state);
      }
      this.#insertGateReceiptInTransaction(bundle);
    });
    return cloneAndFreezeJson({
      disposition: 'committed' as const,
      actionId: preparation.actionId,
    });
  }

  getMindsTaskProjection(
    rawWorkspaceId: string,
    rawActionId: string,
  ): MindsTaskProjection | null {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const actionId = ActionIdSchema.parse(rawActionId);
    const row = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_preparations
         WHERE workspace_id = ? AND action_id = ?`,
      )
      .get(workspaceId, actionId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    const preparation = ConfirmedMindsTaskPreparationSchema.parse(
      jsonObject(rowString(row, 'record_json'), 'Minds task preparation'),
    );
    return this.#projectMindsTask(preparation);
  }

  /**
   * Reads back the whole result a settled paid task actually produced.
   *
   * The task projection only carries a `resultRef`, which is enough to prove
   * a result exists and nothing at all to read it. Paying for a reply and
   * being shown only a status badge is a non-delivery, so this is the owner's
   * read path for the bytes their money bought.
   */
  getMindsOperationalResultByActionId(
    rawWorkspaceId: string,
    rawActionId: string,
  ): StoredMindsOperationalResult | null {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const actionId = ActionIdSchema.parse(rawActionId);
    const row = this.#database
      .prepare(
        `SELECT result_sequence, record_json FROM minds_operational_results
         WHERE workspace_id = ? AND action_id = ?`,
      )
      .get(workspaceId, actionId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return cloneAndFreezeJson({
      resultSequence: rowNumber(row, 'result_sequence'),
      record: MindsOperationalResultSchema.parse(
        jsonObject(rowString(row, 'record_json'), 'Minds operational result'),
      ),
    }) as StoredMindsOperationalResult;
  }

  /**
   * The same read for the one settled variant that does not produce an
   * operational result: `conversation.grounded_recall` settles into
   * `grounded_receipts`, keyed by the preparation's `requestId` (unique in
   * that table). The answer bytes live in `answer_json` and had no reader at
   * all until this one, so a paid grounded recall was a charge with nothing
   * to show for it.
   */
  getMindsTaskGroundedResultByActionId(
    rawWorkspaceId: string,
    rawActionId: string,
  ): StoredMindsGroundedResult | null {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const actionId = ActionIdSchema.parse(rawActionId);
    const preparationRow = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_preparations
         WHERE workspace_id = ? AND action_id = ?`,
      )
      .get(workspaceId, actionId) as SQLiteRow | undefined;
    if (preparationRow === undefined) return null;
    const preparation = ConfirmedMindsTaskPreparationSchema.parse(
      jsonObject(rowString(preparationRow, 'record_json'), 'Minds task preparation'),
    );
    if (preparation.taskVariant !== 'conversation.grounded_recall') return null;
    const row = this.#database
      .prepare(
        `SELECT receipt_sequence, receipt_json, answer_json
         FROM grounded_receipts WHERE workspace_id = ? AND request_id = ?`,
      )
      .get(workspaceId, preparation.requestId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    const receipt = GroundedContextReceiptSchema.parse(
      jsonObject(rowString(row, 'receipt_json'), 'grounded context receipt'),
    );
    const answer = GroundedAnswerSchema.parse(
      jsonObject(rowString(row, 'answer_json'), 'grounded answer'),
    );
    return cloneAndFreezeJson({
      resultSequence: rowNumber(row, 'receipt_sequence'),
      record: {
        protocol: 'continuum.minds-task-grounded-result-view.v1',
        resultId: receipt.receiptId,
        actionId,
        workspaceId,
        taskVariant: 'conversation.grounded_recall',
        resultKind: 'grounded_answer',
        authorityEffect: 'none',
        interactionId: receipt.interactionId,
        replyFingerprint: receipt.replyFingerprint,
        answerOrigin: receipt.answerOrigin,
        scopePath: receipt.scopePath,
        result: answer,
        createdAt: receipt.createdAt,
      },
    }) as StoredMindsGroundedResult;
  }

  /**
   * The same read for `creation.continue_work`, which settles into
   * `simulation_records` (keyed by the preparation's `requestId`). A settled
   * paid draft with no reader is the LIMITATIONS #165 defect class; this is
   * the W3 read-only actionId resolver — no new table, no authority effect.
   */
  getMindsTaskSimulationResultByActionId(
    rawWorkspaceId: string,
    rawActionId: string,
  ): StoredMindsSimulationResult | null {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const actionId = ActionIdSchema.parse(rawActionId);
    const preparationRow = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_preparations
         WHERE workspace_id = ? AND action_id = ?`,
      )
      .get(workspaceId, actionId) as SQLiteRow | undefined;
    if (preparationRow === undefined) return null;
    const preparation = ConfirmedMindsTaskPreparationSchema.parse(
      jsonObject(rowString(preparationRow, 'record_json'), 'Minds task preparation'),
    );
    if (preparation.taskVariant !== 'creation.continue_work') return null;
    const row = this.#database
      .prepare(
        `SELECT simulation_sequence, record_json FROM simulation_records
         WHERE workspace_id = ? AND request_id = ?`,
      )
      .get(workspaceId, preparation.requestId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    const record = SimulationRecordSchema.parse(
      jsonObject(rowString(row, 'record_json'), 'simulation record'),
    );
    return cloneAndFreezeJson({
      resultSequence: rowNumber(row, 'simulation_sequence'),
      record: {
        protocol: 'continuum.minds-task-simulation-result-view.v1',
        resultId: record.simulationId,
        actionId,
        workspaceId,
        taskVariant: 'creation.continue_work',
        resultKind: 'simulation',
        authorityEffect: 'none',
        interactionId: record.interactionId,
        scopePath: record.scopePath,
        result: record,
        createdAt: record.createdAt,
      },
    }) as StoredMindsSimulationResult;
  }

  listMindsTaskProjections(
    rawWorkspaceId: string,
    options: {
      readonly view: 'open_or_unread' | 'all';
      readonly limit: number;
      readonly before: MindsTaskProjectionCursor | null;
    },
  ): {
    readonly revisionVector: readonly number[];
    readonly tasks: readonly MindsTaskProjection[];
    readonly nextBefore: MindsTaskProjectionCursor | null;
  } {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    if (options.view !== 'all' && options.view !== 'open_or_unread') {
      fail('Minds task projection view is invalid');
    }
    if (
      !Number.isSafeInteger(options.limit) ||
      options.limit < 1 ||
      options.limit > 100
    ) {
      fail('Minds task projection limit must be between 1 and 100');
    }
    const before =
      options.before === null
        ? null
        : {
            createdAt: CanonicalTimestampSchema.parse(options.before.createdAt),
            actionId: ActionIdSchema.parse(options.before.actionId),
          };
    const terminalStates = [
      'settled_succeeded',
      'settled_failed',
      'compensated',
      'cancelled',
    ] as const;
    const openFilter =
      options.view === 'all'
        ? ''
        : `AND (
             state.state NOT IN (${terminalStates.map(() => '?').join(', ')})
             OR EXISTS (
               SELECT 1 FROM minds_task_notification_events AS enqueued
               WHERE enqueued.workspace_id = preparation.workspace_id
                 AND enqueued.action_id = preparation.action_id
                 AND enqueued.event_kind IN ('attention_enqueued','terminal_enqueued')
                 AND NOT EXISTS (
                   SELECT 1 FROM minds_task_notification_events AS observed
                   WHERE observed.workspace_id = enqueued.workspace_id
                     AND observed.action_id = enqueued.action_id
                     AND observed.event_kind = 'read'
                     AND observed.related_notification_event_id =
                         enqueued.notification_event_id
                 )
             )
           )`;
    const cursorFilter =
      before === null
        ? ''
        : `AND (
             preparation.created_at < ? OR
             (preparation.created_at = ? AND preparation.action_id < ?)
           )`;
    const parameters: (number | string)[] = [workspaceId];
    if (options.view === 'open_or_unread') parameters.push(...terminalStates);
    if (before !== null) {
      parameters.push(before.createdAt, before.createdAt, before.actionId);
    }
    parameters.push(options.limit + 1);
    const rows = this.#database
      .prepare(
        `SELECT preparation.record_json, preparation.created_at,
                preparation.action_id
         FROM minds_task_preparations AS preparation
         JOIN action_state AS state
           ON state.action_id = preparation.action_id
          AND state.workspace_id = preparation.workspace_id
         WHERE preparation.workspace_id = ?
           ${openFilter}
           ${cursorFilter}
         ORDER BY preparation.created_at DESC, preparation.action_id DESC
         LIMIT ?`,
      )
      .all(...parameters) as SQLiteRow[];
    const hasMore = rows.length > options.limit;
    const selected = hasMore ? rows.slice(0, options.limit) : rows;
    const tasks = selected.map((row) =>
      this.#projectMindsTask(
        ConfirmedMindsTaskPreparationSchema.parse(
          jsonObject(rowString(row, 'record_json'), 'Minds task preparation'),
        ),
      ),
    );
    const last = selected.at(-1);
    return cloneAndFreezeJson({
      revisionVector: this.#mindsTaskRevisionVector(workspaceId),
      tasks,
      nextBefore:
        hasMore && last !== undefined
          ? {
              createdAt: rowString(last, 'created_at'),
              actionId: rowString(last, 'action_id'),
            }
          : null,
    });
  }

  countCredentialWideAttemptedMindsSendsSince(sinceIso: string): number {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const since = CanonicalTimestampSchema.parse(sinceIso);
    const row = this.#database
      .prepare(
        `SELECT COUNT(*) AS attempted_count FROM mind_audit_events
         WHERE action_id IS NOT NULL AND phase = 'STARTED' AND created_at >= ?`,
      )
      .get(since) as SQLiteRow;
    return rowNumber(row, 'attempted_count');
  }

  listUnresolvedMindsTaskProjectionsForMind(
    rawWorkspaceId: string,
    rawMindId: string,
  ): readonly MindsTaskProjection[] {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const mindId = ConfirmedMindsTaskPreparationSchema.shape.mindId.parse(
      rawMindId,
    );
    const rows = this.#database
      .prepare(
        `SELECT preparation.record_json
         FROM minds_task_preparations AS preparation
         JOIN action_state AS state
           ON state.action_id = preparation.action_id
          AND state.workspace_id = preparation.workspace_id
         WHERE preparation.workspace_id = ?
           AND json_extract(preparation.record_json, '$.mindId') = ?
           AND state.state NOT IN
               ('settled_succeeded','settled_failed','compensated','cancelled')
           AND NOT EXISTS (
             SELECT 1 FROM minds_task_control_events AS control
             WHERE control.workspace_id = preparation.workspace_id
               AND control.action_id = preparation.action_id
               AND control.event_kind IN ('dispatch_expired','dispatch_blocked')
           )
         ORDER BY preparation.created_at, preparation.action_id`,
      )
      .all(workspaceId, mindId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        this.#projectMindsTask(
          ConfirmedMindsTaskPreparationSchema.parse(
            jsonObject(rowString(row, 'record_json'), 'Minds task preparation'),
          ),
        ),
      ),
    );
  }

  commitMindsTaskPause(
    input: MindsTaskPauseCommand,
  ): MindsTaskControlCommitResult {
    return this.#commitMindsTaskControl({
      ...input,
      kind: 'paused',
      reasonCode: 'USER_PAUSED',
      requestId: input.requestId,
      sourceActionEventId: null,
      actorKind: 'user',
      allowedStates: ['started', 'completion_unknown', 'reconciling'],
      requiresPaused: false,
      enqueueAttention: false,
    });
  }

  commitMindsTaskResume(
    input: MindsTaskResumeCommand,
  ): MindsTaskControlCommitResult {
    return this.#commitMindsTaskControl({
      ...input,
      kind: 'resumed',
      reasonCode: 'USER_RESUMED',
      requestId: input.requestId,
      sourceActionEventId: null,
      actorKind: 'user',
      allowedStates: ['started', 'completion_unknown', 'reconciling'],
      requiresPaused: true,
      enqueueAttention: false,
    });
  }

  commitMindsTaskCheckOnce(
    input: MindsTaskCheckOnceCommand,
  ): MindsTaskControlCommitResult {
    return this.#commitMindsTaskControl({
      ...input,
      kind: 'check_once_requested',
      reasonCode: 'USER_CHECK_ONCE',
      requestId: input.requestId,
      sourceActionEventId: null,
      actorKind: 'user',
      allowedStates: ['started', 'completion_unknown', 'reconciling'],
      requiresExhausted: true,
      enqueueAttention: false,
    });
  }

  commitMindsTaskDispatchExpired(
    input: MindsTaskDispatchExpiredCommand,
  ): MindsTaskControlCommitResult {
    return this.#commitMindsTaskControl({
      ...input,
      kind: 'dispatch_expired',
      reasonCode: 'SEND_WINDOW_EXPIRED',
      requestId: null,
      sourceActionEventId: null,
      actorKind: 'service',
      allowedStates: ['authorized'],
      requiresSendWindowExpiry: true,
      enqueueAttention: true,
    });
  }

  commitMindsTaskDispatchBlocked(
    input: MindsTaskDispatchBlockedCommand,
  ): MindsTaskControlCommitResult {
    return this.#commitMindsTaskControl({
      ...input,
      kind: 'dispatch_blocked',
      reasonCode: input.reasonCode,
      requestId: null,
      sourceActionEventId: null,
      actorKind: 'service',
      allowedStates: ['authorized'],
      enqueueAttention: true,
    });
  }

  commitMindsTaskPreflightWaiting(
    input: MindsTaskPreflightWaitingCommand,
  ): MindsTaskControlCommitResult {
    return this.#commitMindsTaskControl({
      ...input,
      kind: 'preflight_waiting',
      reasonCode: input.reasonCode,
      requestId: null,
      sourceActionEventId: null,
      actorKind: 'service',
      allowedStates: ['authorized'],
      enqueueAttention: false,
    });
  }

  commitMindsRecoveryWindowExhausted(
    input: MindsTaskRecoveryWindowExhaustedCommand,
  ): MindsTaskControlCommitResult {
    return this.#commitMindsTaskControl({
      ...input,
      kind: 'recovery_window_exhausted',
      reasonCode: 'RECOVERY_WINDOW_EXHAUSTED',
      requestId: null,
      sourceActionEventId: input.startedEventId,
      actorKind: 'service',
      allowedStates: ['started', 'completion_unknown', 'reconciling'],
      enqueueAttention: true,
    });
  }

  commitMindsTaskAttention(
    input: MindsTaskAttentionCommand,
  ): MindsTaskControlCommitResult {
    return this.#commitMindsTaskControl({
      ...input,
      kind: input.kind,
      reasonCode:
        input.kind === 'attention_due' ? 'ATTENTION_DUE' : 'CIRCUIT_OPEN',
      requestId: null,
      sourceActionEventId: input.startedEventId,
      actorKind: 'service',
      allowedStates: ['started', 'completion_unknown', 'reconciling'],
      enqueueAttention: true,
    });
  }

  commitMindsTaskNotificationRead(
    input: MindsTaskNotificationReadCommand,
  ): MindsTaskControlCommitResult {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(input.workspaceId);
    const actionId = ActionIdSchema.parse(input.actionId);
    const actorId = UserIdSchema.parse(input.actorId);
    const occurredAt = CanonicalTimestampSchema.parse(input.occurredAt);
    if (
      input.enqueuedNotificationEventIds.length < 1 ||
      input.enqueuedNotificationEventIds.length > 100 ||
      new Set(input.enqueuedNotificationEventIds).size !==
        input.enqueuedNotificationEventIds.length
    ) {
      fail('notification read requires 1..100 unique enqueue IDs');
    }
    const { preparation } = this.#mindsTaskContext(workspaceId, actionId);
    if (actorId !== preparation.confirmedBy) {
      fail('notification read actor is not the confirmed Workspace owner');
    }
    const enqueues = input.enqueuedNotificationEventIds.map((rawId) =>
      this.#mindsTaskEnqueue(workspaceId, actionId, rawId),
    );
    const existing = enqueues.map((enqueue) =>
      this.#mindsNotificationByRelation(
        workspaceId,
        actionId,
        enqueue.notificationEventId,
        'read',
      ),
    );
    existing.forEach((event) => {
      if (
        event !== null &&
        (event.actorId !== actorId || event.occurredAt !== occurredAt)
      ) {
        fail('notification read identity drift');
      }
    });
    if (existing.every((event) => event !== null)) {
      return cloneAndFreezeJson({ disposition: 'already_committed' as const });
    }
    this.#transaction(() => {
      enqueues.forEach((enqueue, index) => {
        if (existing[index] !== null) return;
        this.#insertMindsTaskNotificationEventInTransaction(
          MindsTaskNotificationEventSchema.parse({
            protocol: 'continuum.minds-task-notification-event.v1',
            notificationEventId: `mtn_${randomUUID()}`,
            actionId,
            workspaceId,
            kind: 'read',
            sourceEventId: enqueue.sourceEventId,
            relatedNotificationEventId: enqueue.notificationEventId,
            channel: 'inbox',
            actorId,
            occurredAt,
          }),
        );
      });
    });
    return cloneAndFreezeJson({ disposition: 'committed' as const });
  }

  /**
   * Legacy (pre-task-protocol) Minds interactions: v1 audit chains with no
   * bound Action. They surface read-only in the Task Inbox's
   * legacy_minds_interaction partition; recovery for a dangling one stays
   * with the operator CLI (settle-unknown), which is also the only writer.
   */
  listLegacyMindsInteractions(
    rawWorkspaceId: string,
    options: { readonly limit?: number } = {},
  ): readonly {
    readonly interactionId: string;
    readonly task: string;
    readonly phases: readonly string[];
    readonly latestPhase: string;
    readonly firstAt: string;
    readonly lastAt: string;
    readonly replyFingerprint: string | null;
  }[] {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const limit = options.limit ?? 50;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      fail('legacy Minds interaction limit must be an integer from 1 to 100');
    }
    const rows = this.#database
      .prepare(
        `SELECT interaction_id, phase, task, reply_fingerprint, created_at
         FROM mind_audit_events
         WHERE workspace_id = ? AND action_id IS NULL
         ORDER BY audit_sequence`,
      )
      .all(workspaceId) as SQLiteRow[];
    const byInteraction = new Map<
      string,
      {
        task: string;
        phases: string[];
        firstAt: string;
        lastAt: string;
        replyFingerprint: string | null;
      }
    >();
    for (const row of rows) {
      const interactionId = rowString(row, 'interaction_id');
      const phase = rowString(row, 'phase');
      const createdAt = rowString(row, 'created_at');
      const replyFingerprint =
        row['reply_fingerprint'] === null
          ? null
          : rowString(row, 'reply_fingerprint');
      const existing = byInteraction.get(interactionId);
      if (existing === undefined) {
        byInteraction.set(interactionId, {
          task: rowString(row, 'task'),
          phases: [phase],
          firstAt: createdAt,
          lastAt: createdAt,
          replyFingerprint,
        });
        continue;
      }
      existing.phases.push(phase);
      existing.lastAt = createdAt;
      if (replyFingerprint !== null) existing.replyFingerprint = replyFingerprint;
    }
    return cloneAndFreezeJson(
      [...byInteraction.entries()]
        .sort(([, left], [, right]) =>
          left.lastAt < right.lastAt ? 1 : left.lastAt > right.lastAt ? -1 : 0,
        )
        .slice(0, limit)
        .map(([interactionId, entry]) => ({
          interactionId,
          task: entry.task,
          phases: entry.phases,
          latestPhase: entry.phases[entry.phases.length - 1] ?? 'STARTED',
          firstAt: entry.firstAt,
          lastAt: entry.lastAt,
          replyFingerprint: entry.replyFingerprint,
        })),
    );
  }

  /** Unread terminal/attention enqueues for one task, oldest first. */
  listOpenMindsTaskNotificationEnqueues(
    rawWorkspaceId: string,
    rawActionId: string,
  ): readonly {
    readonly notificationEventId: string;
    readonly kind: 'attention_enqueued' | 'terminal_enqueued';
    readonly occurredAt: string;
  }[] {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const actionId = ActionIdSchema.parse(rawActionId);
    const rows = this.#database
      .prepare(
        `SELECT enqueued.notification_event_id AS notification_event_id,
                enqueued.event_kind AS event_kind,
                enqueued.created_at AS created_at
         FROM minds_task_notification_events AS enqueued
         WHERE enqueued.workspace_id = ? AND enqueued.action_id = ?
           AND enqueued.event_kind IN ('attention_enqueued','terminal_enqueued')
           AND NOT EXISTS (
             SELECT 1 FROM minds_task_notification_events AS observed
             WHERE observed.workspace_id = enqueued.workspace_id
               AND observed.action_id = enqueued.action_id
               AND observed.event_kind = 'read'
               AND observed.related_notification_event_id =
                   enqueued.notification_event_id
           )
         ORDER BY enqueued.notification_sequence`,
      )
      .all(workspaceId, actionId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) => ({
        notificationEventId: rowString(row, 'notification_event_id'),
        kind: rowString(row, 'event_kind') as
          | 'attention_enqueued'
          | 'terminal_enqueued',
        occurredAt: rowString(row, 'created_at'),
      })),
    );
  }

  claimMindsTaskNotificationDelivery(
    input: MindsTaskNotificationClaimCommand,
  ): MindsTaskControlCommitResult & {
    readonly claimEventId: string | null;
  } {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(input.workspaceId);
    const actionId = ActionIdSchema.parse(input.actionId);
    const occurredAt = CanonicalTimestampSchema.parse(input.occurredAt);
    const { preparation } = this.#mindsTaskContext(workspaceId, actionId);
    const actorId = ServiceIdSchema.parse(input.actorId);
    if (actorId !== preparation.runtimeAuthorization.servicePrincipalId) {
      fail('notification delivery actor is not the authorized Minds service');
    }
    const enqueue = this.#mindsTaskEnqueue(
      workspaceId,
      actionId,
      input.enqueuedNotificationEventId,
    );
    if (
      this.#mindsNotificationByRelation(
        workspaceId,
        actionId,
        enqueue.notificationEventId,
        'read',
      ) !== null
    ) {
      fail('a read notification cannot be claimed for delivery');
    }
    const prior = this.#mindsNotificationByRelation(
      workspaceId,
      actionId,
      enqueue.notificationEventId,
      'delivery_claimed',
    );
    if (prior !== null) {
      if (prior.actorId !== actorId || prior.occurredAt !== occurredAt) {
        fail('notification delivery claim identity drift');
      }
      return cloneAndFreezeJson({
        disposition: 'already_committed' as const,
        claimEventId: prior.notificationEventId,
      });
    }
    const claim = MindsTaskNotificationEventSchema.parse({
      protocol: 'continuum.minds-task-notification-event.v1',
      notificationEventId: `mtn_${randomUUID()}`,
      actionId,
      workspaceId,
      kind: 'delivery_claimed',
      sourceEventId: enqueue.sourceEventId,
      relatedNotificationEventId: enqueue.notificationEventId,
      channel: 'browser_local',
      actorId,
      occurredAt,
    });
    this.#transaction(() =>
      this.#insertMindsTaskNotificationEventInTransaction(claim),
    );
    return cloneAndFreezeJson({
      disposition: 'committed' as const,
      claimEventId: claim.notificationEventId,
    });
  }

  commitMindsTaskNotificationDelivery(
    input: MindsTaskNotificationDeliveryCommand,
  ): MindsTaskControlCommitResult {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(input.workspaceId);
    const actionId = ActionIdSchema.parse(input.actionId);
    const occurredAt = CanonicalTimestampSchema.parse(input.occurredAt);
    const { preparation } = this.#mindsTaskContext(workspaceId, actionId);
    const actorId = ServiceIdSchema.parse(input.actorId);
    if (actorId !== preparation.runtimeAuthorization.servicePrincipalId) {
      fail('notification delivery actor is not the authorized Minds service');
    }
    const claim =
      this.#mindsNotificationById(
        workspaceId,
        actionId,
        input.claimedNotificationEventId,
      ) ?? fail('notification delivery requires its same-task claim');
    if (claim.kind !== 'delivery_claimed') {
      fail('notification delivery requires its same-task claim');
    }
    const relatedNotificationEventId =
      claim.relatedNotificationEventId ??
      fail('notification delivery claim omits its enqueue relation');
    const prior = this.#mindsNotificationByRelation(
      workspaceId,
      actionId,
      relatedNotificationEventId,
      'delivered',
    );
    if (prior !== null) {
      if (prior.actorId !== actorId || prior.occurredAt !== occurredAt) {
        fail('notification delivery identity drift');
      }
      return cloneAndFreezeJson({ disposition: 'already_committed' as const });
    }
    const delivered = MindsTaskNotificationEventSchema.parse({
      protocol: 'continuum.minds-task-notification-event.v1',
      notificationEventId: `mtn_${randomUUID()}`,
      actionId,
      workspaceId,
      kind: 'delivered',
      sourceEventId: claim.sourceEventId,
      relatedNotificationEventId,
      channel: 'browser_local',
      actorId,
      occurredAt,
    });
    this.#transaction(() =>
      this.#insertMindsTaskNotificationEventInTransaction(delivered),
    );
    return cloneAndFreezeJson({ disposition: 'committed' as const });
  }

  #parseMindsAuditInput(rawInput: AppendMindsAuditInput): ParsedMindsAuditInput {
    const interactionId = InteractionIdSchema.parse(rawInput.interactionId);
    const phase = rawInput.phase;
    if (
      ![
        'STARTED',
        'COMPLETED',
        'COMPLETION_UNKNOWN',
        'FAILED',
        'REJECTED',
      ].includes(phase)
    ) {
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
    const hasAllV2Indexes =
      rawInput.actionId !== undefined &&
      rawInput.preparationId !== undefined &&
      rawInput.taskVariant !== undefined;
    const hasAnyV2Index =
      rawInput.actionId !== undefined ||
      rawInput.preparationId !== undefined ||
      rawInput.taskVariant !== undefined;
    if (hasAnyV2Index && !hasAllV2Indexes) {
      fail('Minds audit v2 index fields must be supplied together');
    }
    let actionId: string | null = null;
    let preparationId: string | null = null;
    let taskVariant: string | null = null;
    if (recordObject['protocol'] === 'continuum.minds-audit.v1') {
      if (
        hasAnyV2Index ||
        recordObject['actionId'] !== undefined ||
        recordObject['preparationId'] !== undefined ||
        recordObject['taskVariant'] !== undefined
      ) {
        fail('Minds audit v1 cannot carry Schema 14 task indexes');
      }
    } else if (recordObject['protocol'] === 'continuum.minds-audit.v2') {
      if (!hasAllV2Indexes) {
        fail('Minds audit v2 requires Action, Preparation, and variant indexes');
      }
      actionId = rawInput.actionId ?? fail('Minds audit v2 action is missing');
      preparationId =
        rawInput.preparationId ?? fail('Minds audit v2 preparation is missing');
      taskVariant =
        rawInput.taskVariant ?? fail('Minds audit v2 variant is missing');
      if (
        !/^acn_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
          actionId,
        ) ||
        !/^mtp_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
          preparationId,
        ) ||
        ![
          'capture.memory_extraction',
          'conversation.grounded_recall',
          'creation.continue_work',
          'explanation.personal_trust_lens',
          'explanation.memory_conflict',
          'followup.operator_message',
          'followup.commitment_draft',
          'probe.native_recall',
        ].includes(taskVariant)
      ) {
        fail('Minds audit v2 contains an invalid task identity index');
      }
      if (
        recordObject['actionId'] !== actionId ||
        recordObject['preparationId'] !== preparationId ||
        recordObject['taskVariant'] !== taskVariant
      ) {
        fail('Minds audit v2 indexes do not match its canonical record');
      }
    } else {
      fail('Minds audit record protocol is unsupported');
    }
    return {
      interactionId,
      phase,
      task,
      workspaceId,
      replyFingerprint,
      createdAt,
      actionId,
      preparationId,
      taskVariant,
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
    if (parsed.phase === 'COMPLETION_UNKNOWN') {
      const started =
        (this.#database
          .prepare(
            `SELECT task, workspace_id FROM mind_audit_events
             WHERE interaction_id = ? AND phase = 'STARTED'`,
          )
          .get(parsed.interactionId) as SQLiteRow | undefined) ??
        fail('completion-unknown Minds audit requires an existing STARTED record');
      if (
        rowString(started, 'task') !== parsed.task ||
        rowString(started, 'workspace_id') !== parsed.workspaceId
      ) {
        fail('completion-unknown Minds audit crosses its STARTED task or Workspace');
      }
      const terminal = this.#database
        .prepare(
          `SELECT phase FROM mind_audit_events
           WHERE interaction_id = ?
             AND phase IN ('COMPLETED', 'FAILED', 'REJECTED')
           LIMIT 1`,
        )
        .get(parsed.interactionId);
      if (terminal !== undefined) {
        fail('completion-unknown Minds audit cannot follow a terminal record');
      }
    }
    if (parsed.phase === 'FAILED' || parsed.phase === 'REJECTED') {
      const unknown = this.#database
        .prepare(
          `SELECT 1 AS found FROM mind_audit_events
           WHERE interaction_id = ? AND phase = 'COMPLETION_UNKNOWN'`,
        )
        .get(parsed.interactionId);
      if (unknown !== undefined) {
        fail('completion-unknown Minds audit cannot be closed as failure or rejection');
      }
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
    if (this.#schemaProfile === 'existing_v13_compat') {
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
    } else {
      this.#database
        .prepare(
          `INSERT INTO mind_audit_events (
             interaction_id, phase, task, workspace_id, reply_fingerprint,
             action_id, preparation_id, task_variant,
             record_json, record_digest, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          parsed.interactionId,
          parsed.phase,
          parsed.task,
          parsed.workspaceId,
          parsed.replyFingerprint,
          parsed.actionId,
          parsed.preparationId,
          parsed.taskVariant,
          canonicalJson(parsed.record),
          parsed.recordDigest,
          parsed.createdAt,
        );
    }
    return { disposition: 'appended' as const };
  }

  appendMindsAuditRecord(
    rawInput: AppendMindsAuditInput,
  ): AppendAuxiliaryResult {
    this.#assertWritable();
    const parsed = this.#parseMindsAuditInput(rawInput);
    if (parsed.actionId !== null) this.#assertMindsTaskAuthorityAvailable();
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
    if (parsed.phase === 'COMPLETED' && parsed.task === 'explanation') {
      fail(
        'explanation completion audit must be committed atomically with its Trust Lens record via commitPersonalTrustLensExplanation',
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

  listMindsAuditRecordsForAction(
    workspaceId: string,
    actionId: string,
  ): readonly JsonValue[] {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    if (
      !/^acn_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
        actionId,
      )
    ) {
      fail('Minds audit Action ID is invalid');
    }
    const rows = this.#database
      .prepare(
        `SELECT record_json FROM mind_audit_events
         WHERE workspace_id = ? AND action_id = ?
         ORDER BY audit_sequence`,
      )
      .all(parsedWorkspaceId, actionId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        jsonObject(rowString(row, 'record_json'), 'Minds audit v2 record'),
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

  #trustLensRowByRequestId(
    workspaceId: string,
    requestId: string,
  ): SQLiteRow | undefined {
    return this.#database
      .prepare(
        `SELECT explanation_sequence, explanation_id, request_id,
                workspace_id, candidate_kind, candidate_id,
                candidate_fingerprint, report_digest, context_digest,
                interaction_id, reply_fingerprint, record_json,
                record_digest, created_at
         FROM trust_lens_explanations
         WHERE workspace_id = ? AND request_id = ?`,
      )
      .get(workspaceId, requestId) as SQLiteRow | undefined;
  }

  #storedTrustLensExplanationFromRow(
    row: SQLiteRow,
  ): StoredPersonalTrustLensExplanation {
    return cloneAndFreezeJson({
      explanationSequence: rowNumber(row, 'explanation_sequence'),
      // v1 = legacy synchronous records; v2 = durable-task settlements. Both
      // live in one table and every reader must accept both generations.
      record: AnyPersonalTrustLensRecordSchema.parse(
        jsonObject(rowString(row, 'record_json'), 'Trust Lens explanation'),
      ),
    }) as StoredPersonalTrustLensExplanation;
  }

  getPersonalTrustLensExplanationByRequestId(
    rawWorkspaceId: string,
    rawRequestId: string,
  ): StoredPersonalTrustLensExplanation | null {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const requestId = RequestIdSchema.parse(rawRequestId);
    const row = this.#trustLensRowByRequestId(workspaceId, requestId);
    return row === undefined
      ? null
      : this.#storedTrustLensExplanationFromRow(row);
  }

  listPersonalTrustLensExplanations(
    rawWorkspaceId: string,
  ): readonly StoredPersonalTrustLensExplanation[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT explanation_sequence, explanation_id, request_id,
                workspace_id, candidate_kind, candidate_id,
                candidate_fingerprint, report_digest, context_digest,
                interaction_id, reply_fingerprint, record_json,
                record_digest, created_at
         FROM trust_lens_explanations
         WHERE workspace_id = ? ORDER BY explanation_sequence`,
      )
      .all(workspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) => this.#storedTrustLensExplanationFromRow(row)),
    ) as readonly StoredPersonalTrustLensExplanation[];
  }

  /**
   * Persists a structured Personal Trust Lens explanation and the matching
   * COMPLETED Minds audit in one authority transaction. The candidate report
   * remains deterministic and separate; only its digest and the exact context
   * projection sent to Minds are recorded here.
   */
  commitPersonalTrustLensExplanation(
    rawInput: CommitPersonalTrustLensExplanationInput,
  ): PersonalTrustLensCommitResult {
    this.#assertWritable();
    const audit = this.#parseMindsAuditInput(rawInput.audit);
    const record = PersonalTrustLensExplanationRecordSchema.parse(
      rawInput.record,
    );
    const recordJson = cloneAndFreezeJson(record) as JsonValue;
    const recordDigest = sha256CanonicalJson(recordJson);
    const contextDigest = sha256CanonicalJson(
      cloneAndFreezeJson(record.context) as JsonValue,
    );
    const explanationDigest = sha256CanonicalJson(
      cloneAndFreezeJson(record.explanation) as JsonValue,
    );
    if (
      record.receipt.contextSha256 !== contextDigest ||
      record.receipt.explanationSha256 !== explanationDigest
    ) {
      fail('Personal Trust Lens receipt does not bind its context and explanation');
    }
    if (audit.phase !== 'COMPLETED' || audit.task !== 'explanation') {
      fail(
        'Personal Trust Lens completion requires a COMPLETED explanation audit',
      );
    }
    const auditObject = audit.record as Record<string, unknown>;
    const invocation = record.invocationReceipt;
    if (
      audit.interactionId !== invocation.interactionId ||
      audit.workspaceId !== record.receipt.workspaceId ||
      audit.replyFingerprint !== invocation.replyFingerprint ||
      audit.createdAt !== invocation.completedAt ||
      auditObject['alias'] !== invocation.alias ||
      auditObject['requestSha256'] !== invocation.requestSha256 ||
      auditObject['replySha256'] !== invocation.replySha256 ||
      auditObject['deliveryPath'] !== invocation.deliveryPath
    ) {
      fail('Personal Trust Lens completion audit and invocation do not match');
    }

    return this.#transaction(() => {
      const prior = this.#trustLensRowByRequestId(
        record.receipt.workspaceId,
        record.receipt.requestId,
      );
      if (prior !== undefined) {
        if (
          rowString(prior, 'candidate_kind') !== record.receipt.candidateKind ||
          rowString(prior, 'candidate_id') !== record.receipt.candidateId ||
          rowString(prior, 'candidate_fingerprint') !==
            record.receipt.candidateFingerprint
        ) {
          fail(
            'Personal Trust Lens request identity drift: request ID was already used for a different candidate surface',
          );
        }
        return {
          disposition:
            rowString(prior, 'record_digest') === recordDigest
              ? ('already_committed' as const)
              : ('superseded_by_prior' as const),
          stored: this.#storedTrustLensExplanationFromRow(prior),
        };
      }

      const auditResult = this.#appendMindsAuditInTransaction(audit);
      if (auditResult.disposition === 'duplicate') {
        fail(
          'Minds explanation reply fingerprint was already recorded by another interaction',
        );
      }
      const result = this.#database
        .prepare(
          `INSERT INTO trust_lens_explanations (
             explanation_id, request_id, workspace_id, candidate_kind,
             candidate_id, candidate_fingerprint, report_digest,
             context_digest, interaction_id, reply_fingerprint, record_json,
             record_digest, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          record.receipt.explanationId,
          record.receipt.requestId,
          record.receipt.workspaceId,
          record.receipt.candidateKind,
          record.receipt.candidateId,
          record.receipt.candidateFingerprint,
          record.receipt.reportSha256,
          record.receipt.contextSha256,
          record.receipt.interactionId,
          record.receipt.replyFingerprint,
          canonicalJson(recordJson),
          recordDigest,
          record.receipt.createdAt,
        );
      return {
        disposition: 'committed' as const,
        stored: cloneAndFreezeJson({
          explanationSequence: Number(result.lastInsertRowid),
          record,
        }) as StoredPersonalTrustLensExplanation,
      };
    });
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
               AND b.phase IN ('COMPLETED', 'FAILED', 'REJECTED')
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

  #colophonProjectionById(
    workspaceId: string,
    projectId: string,
  ): ColophonProjectProjection | null {
    const row = this.#database
      .prepare(
        `SELECT projection_json FROM colophon_projects
         WHERE workspace_id = ? AND project_id = ?`,
      )
      .get(workspaceId, projectId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return ColophonProjectProjectionSchema.parse(
      jsonObject(
        rowString(row, 'projection_json'),
        `Colophon project projection ${projectId}`,
      ),
    );
  }

  #writeColophonProjectionInTransaction(
    projection: ColophonProjectProjection,
  ): void {
    const parsed = ColophonProjectProjectionSchema.parse(projection);
    this.#database
      .prepare(
        `INSERT INTO colophon_projects (
           workspace_id, project_id, state, handoffs_paused,
           review_required, projection_json, last_event_id,
           last_project_sequence, head_digest, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (workspace_id, project_id) DO UPDATE SET
           state = excluded.state,
           handoffs_paused = excluded.handoffs_paused,
           review_required = excluded.review_required,
           projection_json = excluded.projection_json,
           last_event_id = excluded.last_event_id,
           last_project_sequence = excluded.last_project_sequence,
           head_digest = excluded.head_digest,
           updated_at = excluded.updated_at`,
      )
      .run(
        parsed.project.workspaceId,
        parsed.project.projectId,
        parsed.state,
        parsed.handoffsPaused ? 1 : 0,
        parsed.reviewRequired ? 1 : 0,
        canonicalJson(parsed as unknown as JsonValue),
        parsed.lastEventId,
        parsed.lastSequence,
        parsed.lineageHeadDigest,
        parsed.updatedAt,
      );
  }

  #appendColophonEventInTransaction(
    rawDraft: ColophonLineageEventDraft,
  ): {
    readonly event: ColophonLineageEvent;
    readonly projection: ColophonProjectProjection;
  } {
    const draft = ColophonLineageEventDraftSchema.parse(rawDraft);
    const prior = this.#colophonProjectionById(
      draft.workspaceId,
      draft.projectId,
    );
    const event = sealColophonLineageEvent(
      draft,
      (prior?.lastSequence ?? 0) + 1,
      prior?.lineageHeadDigest ?? GENESIS_DIGEST,
    );
    const projection = reduceColophonLineageEvent(prior, event);
    this.#database
      .prepare(
        `INSERT INTO colophon_lineage_events (
           event_id, workspace_id, project_id, project_sequence,
           proposal_id, event_kind, actor_kind, actor_id, event_json,
           event_digest, previous_digest, digest, occurred_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.eventId,
        event.workspaceId,
        event.projectId,
        event.projectSequence,
        event.proposalId,
        event.body.kind,
        event.actor.kind,
        event.actor.principalId,
        canonicalJson(event as unknown as JsonValue),
        event.eventDigest,
        event.previousDigest,
        event.digest,
        event.occurredAt,
      );
    this.#writeColophonProjectionInTransaction(projection);
    return { event, projection };
  }

  /**
   * Atomically appends one human-confirmed Colophon transition and its exact
   * Gate trail. Controller-authored companion events may share the batch,
   * but they remain bound to the same human proposal, project, capability,
   * rendered context and ordered event-id list.
   */
  commitColophonLineageWithGateReceipt(
    input: CommitColophonLineageInput,
  ): CommitColophonLineageResult {
    this.#assertWritable();
    if (input.events.length < 1 || input.events.length > 8) {
      fail('a Colophon lineage batch must contain 1 to 8 events');
    }
    const events = input.events.map((event) =>
      ColophonLineageEventDraftSchema.parse(event),
    );
    const bundle = parseGateReceiptBundle(input);
    const first = events[0]!;
    if (
      bundle.proposal.principal.kind !== 'human' ||
      bundle.decision.verdict !== 'CONFIRM_REQUIRED' ||
      bundle.receipt.outcome !== 'confirmed_executed' ||
      bundle.receipt.renderedContextSha256 === null
    ) {
      fail('Colophon authority transitions require exact human confirmation');
    }
    if (
      events.some(
        (event) =>
          event.workspaceId !== bundle.proposal.workspaceId ||
          event.projectId !== first.projectId ||
          event.proposalId !== bundle.proposal.proposalId ||
          authorizingCapabilityForColophon(event.body) !==
            bundle.proposal.capabilityId,
      )
    ) {
      fail(
        'Colophon lineage batch crosses its workspace, project, proposal, or capability boundary',
      );
    }
    if (
      bundle.receipt.eventIds.length !== events.length ||
      bundle.receipt.eventIds.some(
        (eventId, index) => eventId !== events[index]?.eventId,
      )
    ) {
      fail('Colophon Gate receipt does not name the exact ordered event batch');
    }

    return cloneAndFreezeJson(
      this.#transaction(() => {
        const committed: ColophonLineageEvent[] = [];
        let projection: ColophonProjectProjection | null = null;
        for (const event of events) {
          const result = this.#appendColophonEventInTransaction(event);
          committed.push(result.event);
          projection = result.projection;
        }
        this.#insertGateReceiptInTransaction(bundle);
        return {
          events: committed,
          projection:
            projection ?? fail('Colophon lineage batch produced no projection'),
        };
      }) as unknown as JsonValue,
    ) as unknown as CommitColophonLineageResult;
  }

  /**
   * Persists one already-verified experimental Seal as an append-only
   * evidence record. The external trust store itself is deliberately not
   * stored; the record keeps only its independently supplied identity and
   * digest. A human-confirmed Gate receipt and the record land atomically.
   */
  commitColophonSealVerificationWithGateReceipt(
    input: CommitColophonSealVerificationInput,
  ): CommitColophonSealVerificationResult {
    this.#assertWritable();
    const verification = assertStoredSealVerificationIntegrity(
      input.verification,
    );
    const bundle = parseGateReceiptBundle(input);
    if (
      bundle.proposal.principal.kind !== 'human' ||
      bundle.proposal.capabilityId !== 'colophon.seal.import' ||
      bundle.decision.verdict !== 'CONFIRM_REQUIRED' ||
      bundle.receipt.outcome !== 'confirmed_executed' ||
      bundle.receipt.renderedContextSha256 === null
    ) {
      fail('Colophon Seal import requires exact human Gate confirmation');
    }
    if (
      verification.proposal_id !== bundle.proposal.proposalId ||
      verification.workspace_id !== bundle.proposal.workspaceId ||
      verification.imported_by !== bundle.proposal.principal.principalId ||
      verification.prepared_at !== bundle.proposal.createdAt
    ) {
      fail('Colophon Seal verification crosses its proposal or principal binding');
    }
    EventIdSchema.parse(verification.authority_event_id);
    if (
      bundle.receipt.eventIds.length !== 1 ||
      bundle.receipt.eventIds[0] !== verification.authority_event_id
    ) {
      fail('Colophon Seal Gate receipt does not name the exact authority event');
    }
    if (
      this.#colophonProjectionById(
        verification.workspace_id,
        verification.project_id,
      ) === null
    ) {
      fail('Colophon Seal verification cannot attach to an absent project');
    }

    return cloneAndFreezeJson(
      this.#transaction(() => {
        if (
          this.#database
            .prepare(
              `SELECT 1 AS found FROM colophon_seal_verifications
               WHERE verification_id = ? OR authority_event_id = ?
                  OR proposal_id = ?`,
            )
            .get(
              verification.verification_id,
              verification.authority_event_id,
              verification.proposal_id,
            ) !== undefined
        ) {
          fail('Colophon Seal verification identity was already imported');
        }
        const result = this.#database
          .prepare(
            `INSERT INTO colophon_seal_verifications (
               authority_event_id, verification_id, proposal_id,
               workspace_id, project_id, bundle_id,
               selected_claim_digest, overall_result, record_json,
               record_digest, bundle_digest, trust_store_digest, prepared_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            verification.authority_event_id,
            verification.verification_id,
            verification.proposal_id,
            verification.workspace_id,
            verification.project_id,
            verification.bundle.payload.bundle_id,
            verification.bundle.payload.selected_claim_digest,
            verification.report.overall_result,
            canonicalJson(verification as unknown as JsonValue),
            storedSealVerificationDigest(verification),
            verification.bundle_digest,
            verification.trust_store_digest,
            verification.prepared_at,
          );
        this.#insertGateReceiptInTransaction(bundle);
        return {
          verificationSequence: Number(result.lastInsertRowid),
          verification,
        };
      }) as unknown as JsonValue,
    ) as unknown as CommitColophonSealVerificationResult;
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
      this.#database.exec('DELETE FROM agency_records');
      for (const row of this.#database
        .prepare('SELECT event_json FROM agency_events ORDER BY agency_sequence')
        .all() as SQLiteRow[]) {
        this.#applyAgencyProjection(agencyEventFromRow(row));
      }
      this.#database.exec('DELETE FROM action_state');
      const rebuiltActions = new Map<string, StoredActionState>();
      for (const row of this.#database
        .prepare('SELECT event_json FROM action_events ORDER BY action_sequence')
        .all() as SQLiteRow[]) {
        const event = actionEventFromRow(row);
        const observationRow = this.#database
          .prepare(
            `SELECT observation_json FROM outcome_observations
             WHERE settlement_action_event_id = ?`,
          )
          .get(event.actionEventId) as SQLiteRow | undefined;
        const observation =
          observationRow === undefined
            ? null
            : OutcomeObservationSchema.parse(
                jsonObject(
                  rowString(observationRow, 'observation_json'),
                  'outcome observation',
                ),
              );
        rebuiltActions.set(
          event.actionId,
          this.#applyActionProjection(
            event,
            observation,
            rebuiltActions.get(event.actionId) ?? null,
          ),
        );
      }
      this.#database.exec('DELETE FROM colophon_projects');
      const colophonReplays = new Map<string, ColophonProjectProjection>();
      for (const row of this.#database
        .prepare(
          `SELECT event_json FROM colophon_lineage_events
           ORDER BY lineage_sequence`,
        )
        .all() as SQLiteRow[]) {
        const event = colophonEventFromRow(row);
        const key = scopedIdentity(event.workspaceId, event.projectId);
        colophonReplays.set(
          key,
          reduceColophonLineageEvent(
            colophonReplays.get(key) ?? null,
            event,
          ),
        );
      }
      for (const projection of colophonReplays.values()) {
        this.#writeColophonProjectionInTransaction(projection);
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

  listColophonProjects(
    workspaceId: string,
  ): readonly ColophonProjectProjection[] {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    const rows = this.#database
      .prepare(
        `SELECT projection_json FROM colophon_projects
         WHERE workspace_id = ? ORDER BY updated_at DESC, project_id`,
      )
      .all(parsedWorkspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        ColophonProjectProjectionSchema.parse(
          jsonObject(
            rowString(row, 'projection_json'),
            'Colophon project projection',
          ),
        ),
      ) as unknown as JsonValue,
    ) as unknown as readonly ColophonProjectProjection[];
  }

  getColophonProject(
    workspaceId: string,
    projectId: string,
  ): ColophonProjectProjection | null {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    const parsedProjectId = ColophonProjectIdSchema.parse(projectId);
    return cloneAndFreezeJson(
      this.#colophonProjectionById(parsedWorkspaceId, parsedProjectId) as
        | JsonValue
        | null,
    ) as unknown as ColophonProjectProjection | null;
  }

  readColophonLineageEvents(
    workspaceId: string,
    projectId: string,
  ): readonly ColophonLineageEvent[] {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    const parsedProjectId = ColophonProjectIdSchema.parse(projectId);
    const rows = this.#database
      .prepare(
        `SELECT event_json FROM colophon_lineage_events
         WHERE workspace_id = ? AND project_id = ?
         ORDER BY project_sequence`,
      )
      .all(parsedWorkspaceId, parsedProjectId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map(colophonEventFromRow) as unknown as JsonValue,
    ) as unknown as readonly ColophonLineageEvent[];
  }

  listColophonSealVerifications(
    workspaceId: string,
    projectId: string,
  ): readonly StoredSealVerification[] {
    this.#assertOpen();
    const parsedWorkspaceId = WorkspaceIdSchema.parse(workspaceId);
    const parsedProjectId = ColophonProjectIdSchema.parse(projectId);
    const rows = this.#database
      .prepare(
        `SELECT record_json FROM colophon_seal_verifications
         WHERE workspace_id = ? AND project_id = ?
         ORDER BY verification_sequence`,
      )
      .all(parsedWorkspaceId, parsedProjectId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        assertStoredSealVerificationIntegrity(
          StoredSealVerificationSchema.parse(
            jsonObject(
              rowString(row, 'record_json'),
              'Colophon Seal verification',
            ),
          ),
        ),
      ) as unknown as JsonValue,
    ) as unknown as readonly StoredSealVerification[];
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
         WHERE workspace_id = ? AND capability_id = ? AND consumed_at > ?`,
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
    readonly impactEdges?: readonly ImpactEdge[];
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly receipt: ExecutionReceipt;
    readonly executionInput: JsonValue;
    /** COMPLETED creation audit for a live Mind generation; null for local providers. */
    readonly completedAudit: AppendMindsAuditInput | null;
  }): void {
    this.#assertWritable();
    const record = SimulationRecordSchema.parse(input.record);
    const edges = (input.impactEdges ?? []).map((edge) =>
      ImpactEdgeSchema.parse(edge),
    );
    if (edges.length > 64) {
      fail('a simulation record carries at most 64 impact edges');
    }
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
    if (bundle.proposal.capabilityId !== 'simulation.continue') {
      fail('simulation record requires the simulation.continue capability');
    }
    const citedMemoryIds = [
      ...new Set(
        record.concepts.flatMap((concept) => [
          ...concept.respectsMemoryIds,
          ...concept.challengesMemoryIds,
        ]),
      ),
    ].sort();
    if (citedMemoryIds.length > 64) {
      fail('simulation citations exceed the exact 64-edge lineage limit');
    }
    assertExactImpactRelationships(
      edges,
      citedMemoryIds.map((memoryId) => ({
        fromKind: 'simulation' as const,
        fromId: record.simulationId,
        toKind: 'memory' as const,
        toId: memoryId,
        edgeKind: 'depends_on' as const,
      })),
      bundle.proposal,
      'simulation record',
    );
    for (const memoryId of citedMemoryIds) {
      const memory = this.getMemory(memoryId);
      if (
        memory === null ||
        memory.workspaceId !== record.workspaceId ||
        memory.status !== 'active'
      ) {
        fail(
          `simulation citation ${memoryId} is absent, cross-Workspace, or not active`,
        );
      }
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
      this.#assertImpactRelationshipsAbsent(edges);
      this.#insertImpactEdgesInTransaction(edges);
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

  /**
   * Append the independently governed human operator for one Workspace.
   * This chain intentionally has no mindId: replacing a remote seat cannot
   * transfer local confirmation authority.
   */
  recordWorkspaceOperatorBinding(
    rawRecord: unknown,
  ): WorkspaceOperatorBinding {
    this.#assertWritable();
    const record = WorkspaceOperatorBindingSchema.parse(rawRecord);
    return this.#transaction(() => {
      const latest = this.#database
        .prepare(
          `SELECT binding_id, binding_version
           FROM workspace_operator_bindings
           WHERE workspace_id = ?
           ORDER BY binding_version DESC LIMIT 1`,
        )
        .get(record.workspaceId) as SQLiteRow | undefined;
      const expectedVersion =
        latest === undefined ? 1 : rowNumber(latest, 'binding_version') + 1;
      const expectedSupersedes =
        latest === undefined ? null : rowString(latest, 'binding_id');
      if (record.bindingVersion !== expectedVersion) {
        fail(
          `operator binding version ${String(record.bindingVersion)} does not continue the Workspace chain (expected ${String(expectedVersion)})`,
        );
      }
      if (record.supersedesBindingId !== expectedSupersedes) {
        fail('operator binding does not supersede the current Workspace binding');
      }
      const stored = cloneAndFreezeJson(record) as JsonValue;
      this.#database
        .prepare(
          `INSERT INTO workspace_operator_bindings (
             binding_id, workspace_id, operator_user_id, binding_version,
             record_json, record_digest, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          record.bindingId,
          record.workspaceId,
          record.operatorUserId,
          record.bindingVersion,
          canonicalJson(stored),
          sha256CanonicalJson(stored),
          record.boundAt,
        );
      return record;
    });
  }

  getActiveWorkspaceOperatorBinding(
    rawWorkspaceId: string,
  ): WorkspaceOperatorBinding | null {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const row = this.#database
      .prepare(
        `SELECT record_json FROM workspace_operator_bindings
         WHERE workspace_id = ? ORDER BY binding_version DESC LIMIT 1`,
      )
      .get(workspaceId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return cloneAndFreezeJson(
      WorkspaceOperatorBindingSchema.parse(
        jsonObject(rowString(row, 'record_json'), 'workspace operator binding'),
      ),
    ) as WorkspaceOperatorBinding;
  }

  listWorkspaceOperatorBindings(
    rawWorkspaceId: string,
  ): readonly WorkspaceOperatorBinding[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT record_json FROM workspace_operator_bindings
         WHERE workspace_id = ? ORDER BY binding_sequence`,
      )
      .all(workspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        WorkspaceOperatorBindingSchema.parse(
          jsonObject(rowString(row, 'record_json'), 'workspace operator binding'),
        ),
      ),
    ) as readonly WorkspaceOperatorBinding[];
  }

  /**
   * Every workspace that holds at least one operator binding, in first-bound
   * order (E1.3.2). Read-only; used by the follow-up pass when its scan scope
   * is widened beyond the default workspace by feature flag.
   */
  listBoundWorkspaceIds(): readonly string[] {
    this.#assertOpen();
    const rows = this.#database
      .prepare(
        `SELECT workspace_id, MIN(binding_sequence) AS first_sequence
         FROM workspace_operator_bindings
         GROUP BY workspace_id
         ORDER BY first_sequence`,
      )
      .all() as SQLiteRow[];
    return Object.freeze(
      rows.map((row) => WorkspaceIdSchema.parse(rowString(row, 'workspace_id'))),
    );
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

  listGateReceipts(
    rawWorkspaceId: string,
    options: { readonly since?: string } = {},
  ): readonly StoredGateReceipt[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const since =
      options.since === undefined
        ? null
        : CanonicalTimestampSchema.parse(options.since);
    const rows = this.#database
      .prepare(
        `SELECT receipt_format_version, execution_input_json,
                proposal_json, decision_json, receipt_json FROM gate_receipts
         WHERE workspace_id = ?${since === null ? '' : ' AND created_at >= ?'}
         ORDER BY receipt_sequence`,
      )
      .all(...(since === null ? [workspaceId] : [workspaceId, since])) as SQLiteRow[];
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
    // Every human interaction and every emission must arrive through
    // commitAttentionTransition beside its exact Gate receipt.
    for (const event of events) {
      if (event.kind !== 'surfaced' && event.kind !== 'expired') {
        fail(
          'only surfaced/expired maintenance may bypass the attention Gate',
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
    if (
      bundle.receipt.outcome !== 'executed' &&
      bundle.receipt.outcome !== 'confirmed_executed'
    ) {
      fail('an attention transition requires a successful Gate receipt');
    }
    for (const event of events) {
      if (event.proposalId !== bundle.proposal.proposalId) {
        fail('attention lifecycle event is not bound to its proposal');
      }
      if (event.workspaceId !== bundle.proposal.workspaceId) {
        fail('attention lifecycle event crosses the workspace boundary');
      }
      const requiredCapability = authorizingCapabilityForAttention(event);
      if (requiredCapability === null) {
        fail('maintenance attention events cannot be committed through the Gate');
      }
      if (bundle.proposal.capabilityId !== requiredCapability) {
        fail(
          `attention ${event.kind} requires capability ${requiredCapability}`,
        );
      }
    }
    const emissions = events.filter((event) => event.kind === 'emitted');
    const emissionCap = bundle.decision.obligations.rateLimitPerDay;
    const isAccountabilityNotice =
      bundle.proposal.capabilityId === 'attention.effectnotice.emit';
    if (emissions.length > 0 && emissions.length !== 1) {
      fail('a rate-limited attention transition must carry exactly one emission');
    }
    if (
      emissions.length === 1 &&
      emissionCap === null &&
      !isAccountabilityNotice
    ) {
      fail('an attention emission decision must declare its daily cap');
    }
    this.#transaction(() => {
      if (emissions.length === 1 && emissionCap !== null) {
        this.#consumeRateLimitInTransaction({
          workspaceId: bundle.proposal.workspaceId,
          capabilityId: bundle.proposal.capabilityId,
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

  /**
   * Agency declarations and lifecycle updates land atomically with their
   * gate receipt: an agency record with no authorising receipt cannot exist
   * (the open-time verifier enforces the pairing). A supersession is a
   * two-event batch — the new record declared and the old record updated to
   * superseded — committed as one unit or not at all.
   */
  commitAgencyTransition(input: {
    readonly events: readonly AgencyEvent[];
    readonly impactEdges: readonly ImpactEdge[];
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly receipt: ExecutionReceipt;
    readonly executionInput: JsonValue;
  }): void {
    this.#assertWritable();
    if (input.events.length === 0 || input.events.length > 8) {
      fail('an agency transition carries between 1 and 8 events');
    }
    if (input.impactEdges.length > 64) {
      fail('an agency transition carries at most 64 impact edges');
    }
    const events = input.events.map((event) => AgencyEventSchema.parse(event));
    const edges = input.impactEdges.map((edge) => ImpactEdgeSchema.parse(edge));
    const bundle = parseGateReceiptBundle(input);
    if (
      bundle.receipt.outcome !== 'executed' &&
      bundle.receipt.outcome !== 'confirmed_executed'
    ) {
      fail('an agency transition requires an executed receipt outcome');
    }
    for (const event of events) {
      if (event.proposalId !== bundle.proposal.proposalId) {
        fail('agency event is not bound to its proposal');
      }
      if (event.workspaceId !== bundle.proposal.workspaceId) {
        fail('agency event crosses the workspace boundary');
      }
      const authorizingCapability = authorizingCapabilityForAgency(
        event.recordKind,
      );
      if (bundle.proposal.capabilityId !== authorizingCapability) {
        fail(
          `agency event ${event.agencyEventId} requires capability ${authorizingCapability}`,
        );
      }
    }
    for (const edge of edges) {
      if (edge.proposalId !== bundle.proposal.proposalId) {
        fail('impact edge is not bound to its proposal');
      }
      if (edge.workspaceId !== bundle.proposal.workspaceId) {
        fail('impact edge crosses the workspace boundary');
      }
    }
    const batchIds = new Set(events.map((event) => event.recordId));
    if (batchIds.size !== events.length) {
      fail('an agency batch touches each record at most once');
    }
    this.#transaction(() => {
      for (const event of events) {
        if (event.kind === 'declared') {
          if (
            this.#agencyProjectionRow(event.workspaceId, event.recordId) !== null
          ) {
            fail(
              `agency record ${event.recordId} is already declared; corrections are updates or supersessions`,
            );
          }
          const initialStatus = agencyInitialStatus(event.record);
          if (agencyRecordStatus(event.record) !== initialStatus) {
            fail(
              `agency record ${event.recordId} must be declared in ${initialStatus}, not ${agencyRecordStatus(event.record)}`,
            );
          }
        } else {
          const existing =
            this.#agencyProjectionRow(event.workspaceId, event.recordId) ??
            fail(
              `agency record ${event.recordId} cannot be updated before it is declared`,
            );
          const previous = existing.record;
          if (previous.protocol !== event.record.protocol) {
            fail('an agency update cannot change the record protocol');
          }
          if (previous.workspaceId !== event.record.workspaceId) {
            fail('an agency update cannot move a record across workspaces');
          }
          if (previous.createdAt !== event.record.createdAt) {
            fail('an agency update cannot rewrite the record creation time');
          }
          const previousStatus = agencyRecordStatus(previous);
          const nextStatus = agencyRecordStatus(event.record);
          if (!agencyStatusTransitionAllowed(previous, event.record)) {
            fail(
              `agency record ${event.recordId} cannot transition from ${previousStatus} to ${nextStatus}`,
            );
          }
        }
        if (
          event.record.protocol === 'continuum.plan-task.v1' &&
          event.record.status === 'done_verified'
        ) {
          const evidence =
            event.record.completionEvidence ??
            fail('done_verified task has no completion evidence');
          for (const observationId of evidence.observationIds) {
            const observation =
              (this.#database
                .prepare(
                  `SELECT action_id, workspace_id, matches_expected
                   FROM outcome_observations WHERE observation_id = ?`,
                )
                .get(observationId) as SQLiteRow | undefined) ??
              fail(
                `done_verified task ${event.recordId} names an absent observation ${observationId}`,
              );
            if (
              rowString(observation, 'workspace_id') !== event.workspaceId ||
              rowNumber(observation, 'matches_expected') !== 1
            ) {
              fail(
                `done_verified task ${event.recordId} names an absent, cross-workspace, or non-matching observation ${observationId}`,
              );
            }
            if (
              evidence.actionIds.length > 0 &&
              !evidence.actionIds.includes(rowString(observation, 'action_id'))
            ) {
              fail(
                `done_verified task ${event.recordId} does not bind observation ${observationId} to a declared completion action`,
              );
            }
          }
        }
        const supersededId = supersededRecordId(event.record);
        if (event.kind === 'declared' && supersededId !== null) {
          const oldRow =
            this.#agencyProjectionRow(event.workspaceId, supersededId) ??
            fail(`supersession names an undeclared record ${supersededId}`);
          if (agencyRecordKind(oldRow.record) !== event.recordKind) {
            fail('supersession must stay within one record kind');
          }
          const oldUpdated = events.find(
            (candidate) =>
              candidate.recordId === supersededId &&
              candidate.kind === 'updated' &&
              agencyRecordStatus(candidate.record) === 'superseded',
          );
          if (oldRow.status !== 'superseded' && oldUpdated === undefined) {
            fail(
              'a supersession batch must also flip the superseded record in the same transaction',
            );
          }
        }
        this.#insertAgencyEventInTransaction(event);
        this.#applyAgencyProjection(event);
      }
      /**
       * Agency capabilities declare daily caps too. Nothing consumed them,
       * so a declared rateLimitPerDay on agency.* bounded nothing — and a
       * grant's maxUses on agency_authority was bounded only by the
       * pre-decision receipt scan, i.e. exactly the stale-count race the
       * in-transaction consumption was introduced to close.
       */
      if (bundle.decision.obligations.rateLimitPerDay !== null) {
        this.#consumeRateLimitInTransaction({
          workspaceId: bundle.proposal.workspaceId,
          capabilityId: bundle.proposal.capabilityId,
          proposalId: bundle.proposal.proposalId,
          cap: bundle.decision.obligations.rateLimitPerDay,
        });
      }
      const agencyGrantId =
        bundle.decision.policyContext?.delegationGrantId ?? null;
      if (agencyGrantId !== null) {
        this.#consumeDelegationUseInTransaction(
          agencyGrantId,
          bundle.proposal.workspaceId,
          bundle.proposal.proposalId,
        );
      }
      this.#insertImpactEdgesInTransaction(edges);
      this.#insertGateReceiptInTransaction(bundle);
    });
  }

  /**
   * Action lifecycle events land atomically with their gate receipt. The
   * transactional-executor honesty rules live here: effect keys admit one
   * open action; a succeeded settlement is inseparable from the outcome
   * observation that verified it (same transaction, both directions checked
   * at open); a timeout settles as completion_unknown, never failed.
   */
  commitActionTransition(input: {
    readonly events: readonly ActionEvent[];
    readonly observation: OutcomeObservation | null;
    readonly impactEdges: readonly ImpactEdge[];
    readonly proposal: ProposalEnvelope;
    readonly decision: PolicyDecision;
    readonly receipt: ExecutionReceipt;
    readonly executionInput: JsonValue;
  }): void {
    this.#assertWritable();
    if (input.events.length === 0 || input.events.length > 4) {
      fail('an action transition carries between 1 and 4 events');
    }
    if (input.impactEdges.length > 64) {
      fail('an action transition carries at most 64 impact edges');
    }
    const events = input.events.map((event) => ActionEventSchema.parse(event));
    const observation =
      input.observation === null
        ? null
        : OutcomeObservationSchema.parse(input.observation);
    const edges = input.impactEdges.map((edge) => ImpactEdgeSchema.parse(edge));
    const bundle = parseGateReceiptBundle(input);
    if (
      bundle.receipt.outcome !== 'executed' &&
      bundle.receipt.outcome !== 'confirmed_executed'
    ) {
      fail('an action transition requires an executed receipt outcome');
    }
    const actionId = events[0]!.actionId;
    for (const event of events) {
      if (PRE_EFFECT_ACTION_KINDS.has(event.kind)) {
        fail(
          'a pre-effect marker must be committed through beginActionAttempt before its effect runs',
        );
      }
      if (event.proposalId !== bundle.proposal.proposalId) {
        fail('action event is not bound to its proposal');
      }
      if (event.workspaceId !== bundle.proposal.workspaceId) {
        fail('action event crosses the workspace boundary');
      }
      if (event.actionId !== actionId) {
        fail('an action transition batch stays within one action');
      }
      const authorizingCapability = authorizingCapabilityFor(event);
      if (bundle.proposal.capabilityId !== authorizingCapability) {
        fail(
          `action event ${event.actionEventId} requires capability ${authorizingCapability}`,
        );
      }
    }
    for (const edge of edges) {
      if (edge.proposalId !== bundle.proposal.proposalId) {
        fail('impact edge is not bound to its proposal');
      }
      if (edge.workspaceId !== bundle.proposal.workspaceId) {
        fail('impact edge crosses the workspace boundary');
      }
    }
    const settlements = events.filter(
      (event) =>
        event.kind === 'settled' || event.kind === 'compensation_settled',
    );
    if (settlements.length > 1) {
      fail('an action transition carries at most one settlement');
    }
    const settlement = settlements[0] ?? null;
    if (observation !== null) {
      const pairedSettlement =
        settlement ??
        fail('an outcome observation lands only beside its settlement');
      if (observation.actionId !== actionId) {
        fail('outcome observation names a different action');
      }
      if (observation.workspaceId !== bundle.proposal.workspaceId) {
        fail('outcome observation crosses the workspace boundary');
      }
      if (
        pairedSettlement.settlement?.observationId !==
        observation.observationId
      ) {
        fail('settlement does not bind the provided outcome observation');
      }
    }
    if (settlement?.settlement?.outcome === 'succeeded') {
      const verifying =
        observation ??
        fail(
          'a succeeded settlement must commit with its outcome observation in one transaction',
        );
      if (!verifying.matchesExpected) {
        fail(
          'a succeeded settlement requires a read-back that matches the expected outcome',
        );
      }
    }
    if (
      settlement !== null &&
      settlement.settlement !== null &&
      settlement.settlement.observationId !== null &&
      observation === null
    ) {
      fail('settlement names an observation that was not provided');
    }
    this.#transaction(() => {
      let currentState = this.#actionStateRow(actionId);
      for (const event of events) {
        const priorState = currentState?.state ?? ACTION_ABSENT_STATE;
        const legalFrom = ACTION_TRANSITIONS[event.kind] ?? new Set<string>();
        if (!legalFrom.has(priorState)) {
          fail(
            `action event ${event.kind} cannot leave state ${priorState}`,
          );
        }
        if (event.kind === 'requested') {
          const open = this.#openActionByEffectKey(
            event.workspaceId,
            event.effectKey,
          );
          if (open !== null) {
            fail(
              `effect key ${event.effectKey} is already held by open action ${open.actionId}`,
            );
          }
        } else if (currentState !== null) {
          if (event.effectKey !== currentState.effectKey) {
            fail('an action cannot change its effect key');
          }
          if (event.capabilityId !== currentState.capabilityId) {
            fail('an action cannot change its capability');
          }
        }
        const expectedAttempt =
          event.kind === 'started'
            ? (currentState?.attemptNumber ?? 0) + 1
            : event.kind === 'requested' || event.kind === 'authorized'
              ? Math.max(currentState?.attemptNumber ?? 0, 1)
              : Math.max(currentState?.attemptNumber ?? 1, 1);
        if (event.attemptNumber !== expectedAttempt) {
          fail(
            `action event ${event.kind} expected attempt ${String(expectedAttempt)}, carried ${String(event.attemptNumber)}`,
          );
        }
        this.#insertActionEventInTransaction(event);
        if (
          observation !== null &&
          (event.kind === 'settled' || event.kind === 'compensation_settled')
        ) {
          this.#insertOutcomeObservationInTransaction(
            observation,
            event.actionEventId,
          );
        }
        currentState = this.#applyActionProjection(
          event,
          observation,
          currentState,
        );
      }
      /**
       * Budget and grant use are reserved pre-effect by beginActionAttempt
       * for adapter-backed capabilities. Anything that settles WITHOUT a
       * pre-effect marker (a batch with no prior attempt) still consumes
       * here, so a capability cannot escape its cap by skipping the marker.
       */
      const reservedPreEffect = this.#hasPreEffectMarker(
        actionId,
        bundle.proposal.proposalId,
      );
      if (
        settlement !== null &&
        !reservedPreEffect &&
        bundle.decision.obligations.rateLimitPerDay !== null
      ) {
        this.#consumeRateLimitInTransaction({
          workspaceId: bundle.proposal.workspaceId,
          capabilityId: bundle.proposal.capabilityId,
          proposalId: bundle.proposal.proposalId,
          cap: bundle.decision.obligations.rateLimitPerDay,
        });
      }
      const grantId = bundle.decision.policyContext?.delegationGrantId ?? null;
      if (grantId !== null && settlement !== null && !reservedPreEffect) {
        this.#consumeDelegationUseInTransaction(
          grantId,
          bundle.proposal.workspaceId,
          bundle.proposal.proposalId,
        );
      }
      this.#insertImpactEdgesInTransaction(edges);
      this.#insertGateReceiptInTransaction(bundle);
    });
  }

  /**
   * Record an attempt BEFORE its effect leaves the process. This is the one
   * action event that cannot pair with a gate receipt, for the same reason
   * a Minds STARTED audit cannot: the receipt is only knowable after the
   * effect settles, and an effect that runs with no durable record of the
   * attempt is exactly the failure mode this journal exists to prevent. A
   * crash here leaves a visible 'started' action for reconciliation rather
   * than a silent real-world change.
   */
  beginActionAttempt(
    rawEvent: ActionEvent,
    reservation: {
      readonly proposalId: string;
      readonly capabilityId: string;
      readonly rateLimitPerDay: number | null;
      readonly delegationGrantId: string | null;
    },
  ): void {
    this.#assertWritable();
    const event = ActionEventSchema.parse(rawEvent);
    if (
      this.#schemaProfile !== 'existing_v13_compat' &&
      this.#database
        .prepare(
          `SELECT 1 FROM minds_task_preparations
           WHERE workspace_id = ? AND action_id = ?`,
        )
        .get(event.workspaceId, event.actionId) !== undefined
    ) {
      fail(
        'Prepared Minds task attempts require beginConfirmedMindsTaskAttempt',
      );
    }
    if (!PRE_EFFECT_ACTION_KINDS.has(event.kind)) {
      fail(
        'only a pre-effect marker (started, compensation_started) may be appended ahead of its gate receipt',
      );
    }
    if (reservation.proposalId !== event.proposalId) {
      fail('an action attempt reservation is not bound to its proposal');
    }
    const authorizingCapability =
      event.kind === 'compensation_started'
        ? 'action.compensate'
        : event.capabilityId;
    if (reservation.capabilityId !== authorizingCapability) {
      fail(
        `an action attempt requires capability ${authorizingCapability}`,
      );
    }
    this.#transaction(() => {
      const prior = this.#actionStateRow(event.actionId);
      const priorState = prior?.state ?? ACTION_ABSENT_STATE;
      const legalFrom = ACTION_TRANSITIONS[event.kind] ?? new Set<string>();
      if (!legalFrom.has(priorState)) {
        fail(`action attempt cannot leave state ${priorState}`);
      }
      const authorized =
        prior ?? fail('an action attempt requires an authorized action');
      if (
        event.effectKey !== authorized.effectKey ||
        event.capabilityId !== authorized.capabilityId ||
        event.workspaceId !== authorized.workspaceId
      ) {
        fail('an action attempt cannot drift its action identity');
      }
      const expectedAttempt =
        event.kind === 'started'
          ? authorized.attemptNumber + 1
          : authorized.attemptNumber;
      if (event.attemptNumber !== expectedAttempt) {
        fail(
          `action attempt expected attempt ${String(expectedAttempt)}, carried ${String(event.attemptNumber)}`,
        );
      }
      /**
       * The attempt marker is receipt-exempt, so its proposal is the one
       * thing nothing else can vouch for. Requiring the action's own
       * authorizing receipt to exist means a fabricated attempt cannot be
       * injected against an action that was never authorized.
       */
      const authorizing = this.#database
        .prepare(
          `SELECT 1 AS found
           FROM action_events AS event
           JOIN gate_receipts AS receipt
             ON receipt.proposal_id = event.proposal_id
            AND receipt.workspace_id = event.workspace_id
            AND receipt.capability_id = 'action.request'
            AND receipt.outcome IN ('executed', 'confirmed_executed')
           WHERE event.action_id = ? AND event.workspace_id = ?
             AND event.event_kind = 'authorized'`,
        )
        .get(event.actionId, event.workspaceId);
      if (authorizing === undefined) {
        fail('an action attempt requires a recorded authorization');
      }
      /**
       * Reserve the budget and the grant use HERE, before the effect runs.
       * Consuming them at settlement meant an exhausted budget let the real
       * effect happen and then rolled back the transaction that would have
       * recorded it — leaving a filesystem change with no settlement and no
       * observation, which is precisely what the journal exists to prevent.
       */
      if (reservation.rateLimitPerDay !== null) {
        this.#consumeRateLimitInTransaction({
          workspaceId: event.workspaceId,
          capabilityId: reservation.capabilityId,
          proposalId: reservation.proposalId,
          cap: reservation.rateLimitPerDay,
        });
      }
      if (reservation.delegationGrantId !== null) {
        this.#consumeDelegationUseInTransaction(
          reservation.delegationGrantId,
          event.workspaceId,
          reservation.proposalId,
        );
      }
      this.#insertActionEventInTransaction(event);
      this.#applyActionProjection(event, null, authorized);
    });
  }

  beginConfirmedMindsTaskAttempt(
    input: BeginConfirmedMindsTaskAttemptInput,
  ): { readonly disposition: 'committed' | 'already_committed' } {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const event = ActionEventSchema.parse(input.event);
    const audit = this.#parseMindsAuditInput(input.startedAudit);
    if (event.kind !== 'started') {
      fail('confirmed Minds task attempt requires a STARTED Action event');
    }
    return this.#transaction(() => {
      // Every decision that depends on mutable authority is deliberately read
      // after BEGIN IMMEDIATE. A second Store cannot cancel/block the Action,
      // open the spend circuit, or consume the credential-wide reservation
      // between validation and the durable STARTED + audit pair.
      const { preparation, action } = this.#mindsTaskContext(
        event.workspaceId,
        event.actionId,
      );
      if (
        action.state === 'started' &&
        action.lastActionEventId === event.actionEventId
      ) {
        const priorAudit = this.#database
          .prepare(
            `SELECT record_digest FROM mind_audit_events
             WHERE workspace_id = ? AND action_id = ? AND phase = 'STARTED'`,
          )
          .get(event.workspaceId, event.actionId) as SQLiteRow | undefined;
        if (
          priorAudit !== undefined &&
          rowString(priorAudit, 'record_digest') === audit.recordDigest
        ) {
          return cloneAndFreezeJson({
            disposition: 'already_committed' as const,
          });
        }
        fail('confirmed Minds task STARTED identity drift');
      }
      if (action.state !== 'authorized') {
        fail(`confirmed Minds task STARTED cannot leave state ${action.state}`);
      }
      if (
        event.workspaceId !== preparation.workspaceId ||
        event.capabilityId !==
          mindsCapabilityIdForVariant(preparation.taskVariant) ||
        event.effectKey !== `minds-task:${preparation.actionId}` ||
        event.attemptNumber !== 1 ||
        event.proposalId !== this.#mindsAuthorizationProposalId(preparation) ||
        event.actorPrincipalId !==
          preparation.runtimeAuthorization.servicePrincipalId ||
        event.request !== null ||
        event.settlement !== null ||
        event.adapterId === null ||
        event.occurredAt < preparation.confirmedAt ||
        event.occurredAt >= preparation.sendBy
      ) {
        fail('confirmed Minds task STARTED drifts its fixed authority');
      }
      const record = audit.record as Record<string, unknown>;
      if (
        audit.phase !== 'STARTED' ||
        audit.actionId !== preparation.actionId ||
        audit.preparationId !== preparation.preparationId ||
        audit.taskVariant !== preparation.taskVariant ||
        audit.task !== preparation.transportTask ||
        audit.workspaceId !== preparation.workspaceId ||
        audit.createdAt !== event.occurredAt ||
        record['alias'] !== preparation.alias ||
        record['requestSha256'] !== preparation.requestSha256 ||
        record['responseNonceSha256'] !== preparation.responseNonceSha256 ||
        record['deliveryPath'] !== 'none' ||
        record['replySha256'] !== null ||
        record['errorCode'] !== null ||
        record['historySnapshotBefore'] === null ||
        sha256CanonicalJson(record['historySnapshotBefore'] as JsonValue) !==
          record['historySnapshotBeforeSha256']
      ) {
        fail('confirmed Minds task STARTED audit does not match Preparation');
      }
      const permanentBlock = this.#database
        .prepare(
          `SELECT event_kind FROM minds_task_control_events
           WHERE workspace_id = ? AND action_id = ?
             AND event_kind IN ('dispatch_expired','dispatch_blocked')
           ORDER BY control_sequence DESC LIMIT 1`,
        )
        .get(preparation.workspaceId, preparation.actionId) as
        | SQLiteRow
        | undefined;
      if (permanentBlock !== undefined) {
        fail(
          `confirmed Minds task is permanently blocked by ${rowString(permanentBlock, 'event_kind')}`,
        );
      }
      // Scoped to the same (Workspace, Mind) the admission-time evaluator
      // uses. Unparameterized, this refused every task on the whole install
      // for as long as ONE action anywhere carried an open circuit — and a
      // silently unanswered paid task stays `completion_unknown` forever by
      // design, so that refusal had no reachable exit. The circuit is a
      // per-seat spend brake, not a kill switch for the machine.
      const circuit = this.#database
        .prepare(
          `SELECT 1 AS found
           FROM minds_task_control_events AS control
           JOIN action_state AS state
             ON state.workspace_id = control.workspace_id
            AND state.action_id = control.action_id
           JOIN minds_task_preparations AS circuited
             ON circuited.workspace_id = control.workspace_id
            AND circuited.action_id = control.action_id
           WHERE control.event_kind = 'circuit_opened'
             AND control.workspace_id = ?
             AND json_extract(circuited.record_json, '$.mindId') = ?
             AND state.state NOT IN
                 ('settled_succeeded','settled_failed','compensated','cancelled')
           LIMIT 1`,
        )
        .get(preparation.workspaceId, preparation.mindId);
      if (circuit !== undefined) {
        fail('confirmed Minds task spend circuit is open');
      }
      const attemptWindowStart = new Date(
        Date.parse(event.occurredAt) - preparation.safetyPolicy.attemptWindowMs,
      ).toISOString();
      const attempted = rowNumber(
        this.#database
          .prepare(
            `SELECT COUNT(*) AS attempted_count FROM mind_audit_events
             WHERE action_id IS NOT NULL AND phase = 'STARTED'
               AND created_at >= ?`,
          )
          .get(attemptWindowStart) as SQLiteRow,
        'attempted_count',
      );
      if (
        attempted >= preparation.safetyPolicy.maxAttemptedSendsPerWindow
      ) {
        fail('confirmed Minds task attempted-send budget is exhausted');
      }
      this.#insertActionEventInTransaction(event);
      this.#appendMindsAuditInTransaction(audit);
      this.#applyActionProjection(event, null, action);
      return cloneAndFreezeJson({ disposition: 'committed' as const });
    });
  }

  /**
   * Confirmed-task idempotent replay lookup: the exact durable answer for a
   * Confirm whose HTTP response was lost. Absence is only meaningful on a
   * Schema-14 store; v13 callers must gate on schema capabilities first.
   */
  findConfirmedMindsTaskByRequest(
    rawWorkspaceId: string,
    rawRequestId: string,
  ): ConfirmedMindsTaskPreparation | null {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const requestId = RequestIdSchema.parse(rawRequestId);
    const row = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_preparations
         WHERE workspace_id = ? AND request_id = ?`,
      )
      .get(workspaceId, requestId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return ConfirmedMindsTaskPreparationSchema.parse(
      jsonObject(rowString(row, 'record_json'), 'Minds task preparation'),
    );
  }

  /**
   * One durable claim per Runner tick. Recoverable tasks come first —
   * money is possibly already spent there, and no new dispatch should run
   * while a paid outcome is unresolved — then dispatchable authorized
   * tasks, oldest first. Within the recovery tier the claim rotates by
   * ascending reconciling count (ties broken by preparation order): a task
   * that has already had N recovery rounds yields to one that has had
   * fewer, so a second paid-unknown task gets its GET-only recovery
   * interleaved instead of starving behind the first task's entire
   * recovery horizon (previously up to 24 hours). Exhausted tasks are
   * claimable only while an unconsumed check_once_requested control is the
   * latest control; a reconciling event written strictly after that
   * control consumes it. Concurrency safety does not live here:
   * beginConfirmedMindsTaskAttempt and the settlement bundles are the
   * compare-and-set authorities.
   */
  claimNextMindsTask(): StoredMindsTaskClaim {
    this.#assertOpen();
    this.#assertMindsTaskAuthorityAvailable();
    const candidateRows = this.#database
      .prepare(
        `SELECT preparations.workspace_id AS workspace_id,
                preparations.action_id AS action_id,
                state.state AS action_state
         FROM minds_task_preparations AS preparations
         JOIN action_state AS state
           ON state.action_id = preparations.action_id
          AND state.workspace_id = preparations.workspace_id
         WHERE state.state IN
               ('authorized','started','completion_unknown','reconciling')
         ORDER BY CASE WHEN state.state = 'authorized' THEN 1 ELSE 0 END,
                  (SELECT COUNT(*) FROM action_events AS attempts
                    WHERE attempts.workspace_id = preparations.workspace_id
                      AND attempts.action_id = preparations.action_id
                      AND attempts.event_kind = 'reconciling'),
                  preparations.preparation_sequence`,
      )
      .all() as SQLiteRow[];
    for (const row of candidateRows) {
      const workspaceId = rowString(row, 'workspace_id');
      const actionId = rowString(row, 'action_id');
      const projection = this.getMindsTaskProjection(workspaceId, actionId);
      if (projection === null || projection.paused) continue;
      const { preparation } = this.#mindsTaskContext(workspaceId, actionId);
      if (projection.actionState === 'authorized') {
        if (
          projection.dispatchEligibility !== 'eligible' &&
          projection.dispatchEligibility !== 'waiting'
        ) {
          continue;
        }
        return cloneAndFreezeJson({
          disposition: 'dispatch_allowed' as const,
          task: {
            projection,
            authorizationProposalId:
              this.#mindsAuthorizationProposalId(preparation),
          },
        }) as StoredMindsTaskClaim;
      }
      let recoveryMode: 'automatic' | 'check_once' = 'automatic';
      let checkOnceRequestId: string | null = null;
      if (projection.recoveryAutomation === 'exhausted') {
        if (projection.latestControlKind !== 'check_once_requested') continue;
        const control = this.#database
          .prepare(
            `SELECT request_id, created_at FROM minds_task_control_events
             WHERE workspace_id = ? AND action_id = ?
               AND event_kind = 'check_once_requested'
             ORDER BY control_sequence DESC LIMIT 1`,
          )
          .get(workspaceId, actionId) as SQLiteRow | undefined;
        if (control === undefined) continue;
        const consumed = this.#database
          .prepare(
            `SELECT 1 FROM action_events
             WHERE workspace_id = ? AND action_id = ?
               AND event_kind = 'reconciling' AND created_at > ?
             LIMIT 1`,
          )
          .get(workspaceId, actionId, rowString(control, 'created_at'));
        if (consumed !== undefined) continue;
        recoveryMode = 'check_once';
        checkOnceRequestId = rowString(control, 'request_id');
      }
      const binding = this.#mindsTaskStartedBinding(workspaceId, actionId);
      const cycleRow = this.#database
        .prepare(
          `SELECT COUNT(*) AS reconciling_count FROM action_events
           WHERE workspace_id = ? AND action_id = ?
             AND event_kind = 'reconciling'`,
        )
        .get(workspaceId, actionId) as SQLiteRow;
      return cloneAndFreezeJson({
        disposition: 'recover_only' as const,
        task: {
          projection,
          authorizationProposalId:
            this.#mindsAuthorizationProposalId(preparation),
          startedEventId: binding.startedEventId,
          startedAt: binding.startedAt,
          interactionId: binding.interactionId,
          startedAudit: binding.auditRecord,
          recoveryCycleOrdinal: rowNumber(cycleRow, 'reconciling_count'),
          ...(recoveryMode === 'check_once'
            ? { recoveryMode, checkOnceRequestId }
            : {}),
        },
      }) as StoredMindsTaskClaim;
    }
    return cloneAndFreezeJson({
      disposition: 'none' as const,
    }) as StoredMindsTaskClaim;
  }

  /** Latest durable pause intent; a late result must not settle past it. */
  #mindsTaskIsPaused(workspaceId: string, actionId: string): boolean {
    const rows = this.#database
      .prepare(
        `SELECT event_kind FROM minds_task_control_events
         WHERE workspace_id = ? AND action_id = ?
           AND event_kind IN ('paused','resumed')
         ORDER BY control_sequence`,
      )
      .all(workspaceId, actionId) as SQLiteRow[];
    let paused = false;
    for (const row of rows) {
      paused = rowString(row, 'event_kind') === 'paused';
    }
    return paused;
  }

  /** Durable STARTED facts for one prepared task, or fail closed. */
  #mindsTaskStartedBinding(
    workspaceId: string,
    actionId: string,
  ): {
    readonly startedEventId: string;
    readonly startedAt: string;
    readonly interactionId: string;
    readonly auditRecord: CanonicalJsonObject;
    readonly auditDigest: string;
  } {
    const startedEventRow =
      (this.#database
        .prepare(
          `SELECT action_event_id, created_at FROM action_events
           WHERE workspace_id = ? AND action_id = ? AND event_kind = 'started'`,
        )
        .get(workspaceId, actionId) as SQLiteRow | undefined) ??
      fail('Minds task has no durable STARTED event');
    const auditRow =
      (this.#database
        .prepare(
          `SELECT interaction_id, record_json, record_digest
           FROM mind_audit_events
           WHERE workspace_id = ? AND action_id = ? AND phase = 'STARTED'`,
        )
        .get(workspaceId, actionId) as SQLiteRow | undefined) ??
      fail('Minds task STARTED event has no paired v2 audit');
    return {
      startedEventId: rowString(startedEventRow, 'action_event_id'),
      startedAt: rowString(startedEventRow, 'created_at'),
      interactionId: rowString(auditRow, 'interaction_id'),
      auditRecord: jsonObject(
        rowString(auditRow, 'record_json'),
        'Minds task STARTED audit',
      ) as CanonicalJsonObject,
      auditDigest: rowString(auditRow, 'record_digest'),
    };
  }

  /** Shared fixed-authority binding for every service-derived task event. */
  #validateMindsTaskServiceEvent(
    preparation: ConfirmedMindsTaskPreparation,
    proposalId: string,
    event: ActionEvent,
    expectation: {
      readonly kind: 'settled' | 'reconciling';
      readonly settlementOutcome:
        | 'completion_unknown'
        | 'succeeded'
        | 'failed'
        | null;
      readonly reconciled: boolean | null;
    },
  ): void {
    if (
      event.kind !== expectation.kind ||
      event.actionId !== preparation.actionId ||
      event.workspaceId !== preparation.workspaceId ||
      event.capabilityId !==
        mindsCapabilityIdForVariant(preparation.taskVariant) ||
      event.effectKey !== `minds-task:${preparation.actionId}` ||
      event.attemptNumber !== 1 ||
      event.proposalId !== proposalId ||
      event.actorPrincipalId !==
        preparation.runtimeAuthorization.servicePrincipalId ||
      event.request !== null ||
      event.adapterId === null ||
      event.occurredAt < preparation.confirmedAt
    ) {
      fail('Minds task derived event drifts its fixed authority');
    }
    if (expectation.settlementOutcome === null) {
      if (event.settlement !== null) {
        fail('Minds task reconciling event must not carry a settlement');
      }
      return;
    }
    if (
      event.settlement === null ||
      event.settlement.outcome !== expectation.settlementOutcome ||
      (expectation.reconciled !== null &&
        event.settlement.reconciled !== expectation.reconciled)
    ) {
      fail('Minds task settlement event drifts its expected outcome');
    }
  }

  /**
   * COMPLETION_UNKNOWN after a dispatch whose effect cannot be proven. The
   * unknown settlement and its one v2 audit commit together; replays of the
   * same deterministic event return already_committed and write nothing.
   */
  commitInitialMindsTaskUnknown(
    input: CommitInitialMindsTaskUnknownStoreInput,
  ): MindsTaskControlCommitResult {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const event = ActionEventSchema.parse(input.unknownSettlementEvent);
    const audit = this.#parseMindsAuditInput(input.unknownAudit);
    if (event.actionId !== input.actionId) {
      fail('Minds task unknown settlement names a different Action');
    }
    return this.#transaction(() => {
      const { preparation, action } = this.#mindsTaskContext(
        event.workspaceId,
        event.actionId,
      );
      const proposalId = this.#mindsAuthorizationProposalId(preparation);
      this.#validateMindsTaskServiceEvent(preparation, proposalId, event, {
        kind: 'settled',
        settlementOutcome: 'completion_unknown',
        reconciled: false,
      });
      const binding = this.#mindsTaskStartedBinding(
        preparation.workspaceId,
        preparation.actionId,
      );
      if (
        binding.interactionId !== input.interactionId ||
        audit.interactionId !== input.interactionId
      ) {
        fail('Minds task unknown audit names a different interaction');
      }
      if (
        action.state === 'completion_unknown' &&
        action.lastActionEventId === event.actionEventId
      ) {
        const prior = this.#database
          .prepare(
            `SELECT record_digest FROM mind_audit_events
             WHERE workspace_id = ? AND action_id = ?
               AND phase = 'COMPLETION_UNKNOWN'`,
          )
          .get(preparation.workspaceId, preparation.actionId) as
          | SQLiteRow
          | undefined;
        if (
          prior !== undefined &&
          rowString(prior, 'record_digest') === audit.recordDigest
        ) {
          return cloneAndFreezeJson({
            disposition: 'already_committed' as const,
          });
        }
        fail('Minds task unknown settlement identity drift');
      }
      if (action.state !== 'started') {
        fail(
          `Minds task initial unknown cannot leave state ${action.state}`,
        );
      }
      const record = audit.record as Record<string, unknown>;
      if (
        audit.phase !== 'COMPLETION_UNKNOWN' ||
        audit.actionId !== preparation.actionId ||
        audit.preparationId !== preparation.preparationId ||
        audit.taskVariant !== preparation.taskVariant ||
        audit.task !== preparation.transportTask ||
        audit.workspaceId !== preparation.workspaceId ||
        audit.createdAt !== event.occurredAt ||
        record['alias'] !== preparation.alias ||
        record['requestSha256'] !== preparation.requestSha256 ||
        record['responseNonceSha256'] !== preparation.responseNonceSha256 ||
        record['replySha256'] !== null ||
        record['errorCode'] === null
      ) {
        fail('Minds task unknown audit does not match its Preparation');
      }
      this.#insertActionEventInTransaction(event);
      const auditResult = this.#appendMindsAuditInTransaction(audit);
      if (auditResult.disposition === 'duplicate') {
        fail('Minds task unknown audit collides with another interaction');
      }
      this.#applyActionProjection(event, null, action);
      return cloneAndFreezeJson({ disposition: 'committed' as const });
    });
  }

  /** completion_unknown → reconciling under the original authorization. */
  beginMindsTaskReconciliation(
    input: BeginMindsTaskReconciliationStoreInput,
  ): MindsTaskControlCommitResult {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const event = ActionEventSchema.parse(input.reconcilingEvent);
    if (event.actionId !== input.actionId) {
      fail('Minds task reconciling event names a different Action');
    }
    return this.#transaction(() => {
      const { preparation, action } = this.#mindsTaskContext(
        event.workspaceId,
        event.actionId,
      );
      const proposalId = this.#mindsAuthorizationProposalId(preparation);
      this.#validateMindsTaskServiceEvent(preparation, proposalId, event, {
        kind: 'reconciling',
        settlementOutcome: null,
        reconciled: null,
      });
      if (
        action.state === 'reconciling' &&
        action.lastActionEventId === event.actionEventId
      ) {
        return cloneAndFreezeJson({
          disposition: 'already_committed' as const,
        });
      }
      if (action.state !== 'completion_unknown') {
        fail(
          `Minds task reconciliation cannot leave state ${action.state}`,
        );
      }
      this.#insertActionEventInTransaction(event);
      this.#applyActionProjection(event, null, action);
      return cloneAndFreezeJson({ disposition: 'committed' as const });
    });
  }

  /** reconciling → completion_unknown when a cycle ends without a verdict. */
  finishMindsTaskReconciliationUnknown(
    input: FinishMindsTaskReconciliationUnknownStoreInput,
  ): MindsTaskControlCommitResult {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const event = ActionEventSchema.parse(input.unknownSettlementEvent);
    if (event.actionId !== input.actionId) {
      fail('Minds task unknown settlement names a different Action');
    }
    return this.#transaction(() => {
      const { preparation, action } = this.#mindsTaskContext(
        event.workspaceId,
        event.actionId,
      );
      const proposalId = this.#mindsAuthorizationProposalId(preparation);
      this.#validateMindsTaskServiceEvent(preparation, proposalId, event, {
        kind: 'settled',
        settlementOutcome: 'completion_unknown',
        reconciled: true,
      });
      if (
        action.state === 'completion_unknown' &&
        action.lastActionEventId === event.actionEventId
      ) {
        return cloneAndFreezeJson({
          disposition: 'already_committed' as const,
        });
      }
      if (action.state !== 'reconciling') {
        fail(
          `Minds task reconciliation finish cannot leave state ${action.state}`,
        );
      }
      this.#insertActionEventInTransaction(event);
      this.#applyActionProjection(event, null, action);
      return cloneAndFreezeJson({ disposition: 'committed' as const });
    });
  }

  /**
   * The strict success finalizer: one transaction commits the task-specific
   * domain result, the COMPLETED v2 audit, the settled_succeeded Action
   * event with its paired outcome observation, the original-authorization
   * revalidation, and the terminal notification outbox row. Any missing leg
   * aborts the whole bundle — a domain result without its settlement (or
   * the reverse) must be unrepresentable.
   */
  commitMindsTaskRecoveryCandidate(
    input: CommitMindsTaskRecoveryCandidateStoreInput,
  ): MindsTaskControlCommitResult {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const settledEvent = ActionEventSchema.parse(input.settledEvent);
    const observation = OutcomeObservationSchema.parse(input.observation);
    const completedAudit = this.#parseMindsAuditInput(input.completedAudit);
    const replySha256 = Sha256DigestSchema.parse(input.replySha256);
    const replyFingerprint = Sha256DigestSchema.parse(input.replyFingerprint);
    const recoveredAt = CanonicalTimestampSchema.parse(input.recoveredAt);
    return this.#transaction(() => {
      const { preparation, action } = this.#mindsTaskContext(
        settledEvent.workspaceId,
        settledEvent.actionId,
      );
      const proposalId = this.#mindsAuthorizationProposalId(preparation);
      if (proposalId !== input.task.authorizationProposalId) {
        fail('Minds task finalizer cites a different authorization proposal');
      }
      this.#revalidateMindsTaskOriginalAuthorization(preparation);
      this.#validateMindsTaskServiceEvent(
        preparation,
        proposalId,
        settledEvent,
        { kind: 'settled', settlementOutcome: 'succeeded', reconciled: null },
      );
      if (
        settledEvent.settlement?.observationId !== observation.observationId ||
        observation.actionId !== preparation.actionId ||
        observation.workspaceId !== preparation.workspaceId ||
        observation.method !== 'reconciliation_read' ||
        observation.matchesExpected !== true ||
        observation.observedSha256 !== replySha256 ||
        observation.observedAt !== settledEvent.occurredAt
      ) {
        fail('Minds task settlement does not bind its outcome observation');
      }
      const binding = this.#mindsTaskStartedBinding(
        preparation.workspaceId,
        preparation.actionId,
      );
      if (binding.interactionId !== input.task.interactionId) {
        fail('Minds task finalizer names a different interaction');
      }
      if (
        action.state === 'settled_succeeded' &&
        action.lastActionEventId === settledEvent.actionEventId
      ) {
        const prior = this.#database
          .prepare(
            `SELECT record_digest FROM mind_audit_events
             WHERE workspace_id = ? AND action_id = ? AND phase = 'COMPLETED'`,
          )
          .get(preparation.workspaceId, preparation.actionId) as
          | SQLiteRow
          | undefined;
        if (
          prior !== undefined &&
          rowString(prior, 'record_digest') === completedAudit.recordDigest
        ) {
          return cloneAndFreezeJson({
            disposition: 'already_committed' as const,
          });
        }
        fail('Minds task success finalizer identity drift');
      }
      if (action.state !== 'started' && action.state !== 'reconciling') {
        fail(
          `Minds task success finalizer cannot leave state ${action.state}`,
        );
      }
      if (
        this.#mindsTaskIsPaused(preparation.workspaceId, preparation.actionId)
      ) {
        // A durable pause wins the race against an in-flight GET's late
        // result: zero terminal writes until the user resumes checking.
        fail('Minds task settlement is blocked by an active pause');
      }
      if (
        settledEvent.settlement?.reconciled !==
        (action.state === 'reconciling')
      ) {
        fail('Minds task settlement misstates its reconciliation lineage');
      }
      const auditRecord = completedAudit.record as Record<string, unknown>;
      if (
        completedAudit.phase !== 'COMPLETED' ||
        completedAudit.actionId !== preparation.actionId ||
        completedAudit.preparationId !== preparation.preparationId ||
        completedAudit.taskVariant !== preparation.taskVariant ||
        completedAudit.task !== preparation.transportTask ||
        completedAudit.workspaceId !== preparation.workspaceId ||
        completedAudit.interactionId !== binding.interactionId ||
        completedAudit.createdAt !== settledEvent.occurredAt ||
        completedAudit.replyFingerprint !== replyFingerprint ||
        auditRecord['alias'] !== preparation.alias ||
        auditRecord['requestSha256'] !== preparation.requestSha256 ||
        auditRecord['responseNonceSha256'] !==
          preparation.responseNonceSha256 ||
        auditRecord['replySha256'] !== replySha256 ||
        auditRecord['errorCode'] !== null
      ) {
        fail('Minds task COMPLETED audit does not match its Preparation');
      }
      const result = cloneAndFreezeJson(input.result) as JsonValue;
      this.#insertActionEventInTransaction(settledEvent);
      const auditResult = this.#appendMindsAuditInTransaction(completedAudit);
      if (auditResult.disposition === 'duplicate') {
        fail('Minds reply fingerprint was already recorded by another interaction');
      }
      this.#insertOutcomeObservationInTransaction(
        observation,
        settledEvent.actionEventId,
      );
      this.#commitMindsTaskDomainResultInTransaction({
        preparation,
        binding,
        result,
        replySha256,
        replyFingerprint,
        recoveredAt: settledEvent.occurredAt,
        cognitionBalanceBefore:
          typeof (binding.auditRecord as Record<string, unknown>)[
            'cognitionBalanceBefore'
          ] === 'number'
            ? ((binding.auditRecord as Record<string, unknown>)[
                'cognitionBalanceBefore'
              ] as number)
            : fail('Minds task STARTED audit lost its balance observation'),
      });
      this.#insertMindsTaskNotificationEventInTransaction(
        MindsTaskNotificationEventSchema.parse({
          protocol: 'continuum.minds-task-notification-event.v1',
          notificationEventId: `mtn_${randomUUID()}`,
          actionId: preparation.actionId,
          workspaceId: preparation.workspaceId,
          kind: 'terminal_enqueued',
          sourceEventId: settledEvent.actionEventId,
          relatedNotificationEventId: null,
          channel: 'inbox',
          actorId: preparation.runtimeAuthorization.servicePrincipalId,
          occurredAt: settledEvent.occurredAt,
        }),
      );
      this.#applyActionProjection(settledEvent, observation, action);
      void recoveredAt;
      return cloneAndFreezeJson({ disposition: 'committed' as const });
    });
  }

  /**
   * The strict deterministic-failure finalizer: settled_failed, FAILED v2
   * audit, and the failure notification commit together. Transient recovery
   * problems must never reach this path — they stay completion_unknown.
   */
  commitMindsTaskRecoveryInvalid(
    input: CommitMindsTaskRecoveryInvalidStoreInput,
  ): MindsTaskControlCommitResult {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const settledEvent = ActionEventSchema.parse(input.settledEvent);
    const failedAudit = this.#parseMindsAuditInput(input.failedAudit);
    Sha256DigestSchema.parse(input.replySha256);
    Sha256DigestSchema.parse(input.replyFingerprint);
    return this.#transaction(() => {
      const { preparation, action } = this.#mindsTaskContext(
        settledEvent.workspaceId,
        settledEvent.actionId,
      );
      const proposalId = this.#mindsAuthorizationProposalId(preparation);
      if (proposalId !== input.task.authorizationProposalId) {
        fail('Minds task finalizer cites a different authorization proposal');
      }
      this.#revalidateMindsTaskOriginalAuthorization(preparation);
      this.#validateMindsTaskServiceEvent(
        preparation,
        proposalId,
        settledEvent,
        { kind: 'settled', settlementOutcome: 'failed', reconciled: null },
      );
      if (settledEvent.settlement?.observationId !== null) {
        fail('Minds task failed settlement must not claim an observation');
      }
      const binding = this.#mindsTaskStartedBinding(
        preparation.workspaceId,
        preparation.actionId,
      );
      if (binding.interactionId !== input.task.interactionId) {
        fail('Minds task finalizer names a different interaction');
      }
      // Audit-phase truth depends on lineage. From `started`, a violating
      // reply closes the interaction FAILED. From `reconciling`, the
      // interaction already recorded COMPLETION_UNKNOWN, whose only legal
      // later phase is COMPLETED: the Provider *did* reply — with bytes
      // that break the contract — so the interaction closes COMPLETED with
      // the reply digest while the Action still settles failed, carrying
      // the violation in its settlement detail. Anything else would either
      // fabricate a FAILED-after-UNKNOWN chain or leave the task wedged in
      // reconciling with no writer for any exit edge.
      const reconciledLineage = settledEvent.settlement?.reconciled === true;
      const expectedAuditPhase = reconciledLineage ? 'COMPLETED' : 'FAILED';
      if (
        action.state === 'settled_failed' &&
        action.lastActionEventId === settledEvent.actionEventId
      ) {
        const prior = this.#database
          .prepare(
            `SELECT record_digest FROM mind_audit_events
             WHERE workspace_id = ? AND action_id = ? AND phase = ?`,
          )
          .get(
            preparation.workspaceId,
            preparation.actionId,
            expectedAuditPhase,
          ) as SQLiteRow | undefined;
        if (
          prior !== undefined &&
          rowString(prior, 'record_digest') === failedAudit.recordDigest
        ) {
          return cloneAndFreezeJson({
            disposition: 'already_committed' as const,
          });
        }
        fail('Minds task failure finalizer identity drift');
      }
      if (action.state !== 'started' && action.state !== 'reconciling') {
        fail(
          `Minds task failure finalizer cannot leave state ${action.state}`,
        );
      }
      if (
        this.#mindsTaskIsPaused(preparation.workspaceId, preparation.actionId)
      ) {
        fail('Minds task settlement is blocked by an active pause');
      }
      if (
        settledEvent.settlement?.reconciled !==
        (action.state === 'reconciling')
      ) {
        fail('Minds task settlement misstates its reconciliation lineage');
      }
      const auditRecord = failedAudit.record as Record<string, unknown>;
      if (
        failedAudit.phase !== expectedAuditPhase ||
        failedAudit.actionId !== preparation.actionId ||
        failedAudit.preparationId !== preparation.preparationId ||
        failedAudit.taskVariant !== preparation.taskVariant ||
        failedAudit.task !== preparation.transportTask ||
        failedAudit.workspaceId !== preparation.workspaceId ||
        failedAudit.interactionId !== binding.interactionId ||
        failedAudit.createdAt !== settledEvent.occurredAt ||
        auditRecord['alias'] !== preparation.alias ||
        auditRecord['requestSha256'] !== preparation.requestSha256 ||
        (reconciledLineage
          ? auditRecord['errorCode'] !== null ||
            auditRecord['replySha256'] !== input.replySha256 ||
            failedAudit.replyFingerprint !== input.replyFingerprint
          : auditRecord['errorCode'] === null)
      ) {
        fail('Minds task terminal audit does not match its Preparation');
      }
      this.#insertActionEventInTransaction(settledEvent);
      const auditResult = this.#appendMindsAuditInTransaction(failedAudit);
      if (auditResult.disposition === 'duplicate') {
        fail('Minds task FAILED audit collides with another interaction');
      }
      this.#insertMindsTaskNotificationEventInTransaction(
        MindsTaskNotificationEventSchema.parse({
          protocol: 'continuum.minds-task-notification-event.v1',
          notificationEventId: `mtn_${randomUUID()}`,
          actionId: preparation.actionId,
          workspaceId: preparation.workspaceId,
          kind: 'terminal_enqueued',
          sourceEventId: settledEvent.actionEventId,
          relatedNotificationEventId: null,
          channel: 'inbox',
          actorId: preparation.runtimeAuthorization.servicePrincipalId,
          occurredAt: settledEvent.occurredAt,
        }),
      );
      this.#applyActionProjection(settledEvent, null, action);
      return cloneAndFreezeJson({ disposition: 'committed' as const });
    });
  }

  /**
   * Re-prove the original human authorization inside the settlement
   * transaction: the exact action.request Gate receipt must still exist,
   * still be format 2, and still bind this exact Preparation. Settlement
   * never mints a new receipt (ADR-012); it must also never proceed if the
   * one it relies on stopped verifying.
   */
  #revalidateMindsTaskOriginalAuthorization(
    preparation: ConfirmedMindsTaskPreparation,
  ): void {
    const proposalId = this.#mindsAuthorizationProposalId(preparation);
    const gateRow =
      (this.#database
        .prepare(
          `SELECT receipt_format_version, execution_input_json
           FROM gate_receipts
           WHERE proposal_id = ? AND workspace_id = ?
             AND capability_id = 'action.request'
             AND outcome = 'confirmed_executed'`,
        )
        .get(proposalId, preparation.workspaceId) as SQLiteRow | undefined) ??
      fail('Minds task original action.request receipt is missing');
    if (rowNumber(gateRow, 'receipt_format_version') !== 2) {
      fail('Minds task original receipt is not format 2');
    }
    const executionInput = MindsTaskGateExecutionReferenceSchema.parse(
      jsonObject(
        rowString(gateRow, 'execution_input_json'),
        'Minds task Gate reference',
      ),
    );
    this.#validateMindsTaskGateReference(preparation, executionInput);
  }

  /**
   * Task-variant dispatch of the domain-authority write. Every branch runs
   * inside the caller's settlement transaction; the variant table mapping is
   * fixed by the recovery design (§6.2) and one Action never writes two
   * result tables.
   */
  #commitMindsTaskDomainResultInTransaction(input: {
    readonly preparation: ConfirmedMindsTaskPreparation;
    readonly binding: {
      readonly interactionId: string;
      readonly auditRecord: CanonicalJsonObject;
    };
    readonly result: JsonValue;
    readonly replySha256: string;
    readonly replyFingerprint: string;
    readonly recoveredAt: string;
    readonly cognitionBalanceBefore: number;
  }): void {
    const { preparation, result } = input;
    const privateInput = preparation.canonicalProviderRequest
      .privateInput as Record<string, unknown>;
    const invocationReceipt = {
      protocol: 'continuum.minds-invocation-receipt.v1' as const,
      interactionId: input.binding.interactionId,
      task: preparation.transportTask,
      alias: preparation.alias,
      requestSha256: preparation.requestSha256,
      replySha256: input.replySha256,
      replyFingerprint: input.replyFingerprint,
      deliveryPath: 'history_recovery' as const,
      historyFingerprintBefore: null,
      cognitionBalanceBefore: input.cognitionBalanceBefore,
      completedAt: input.recoveredAt,
    };
    switch (preparation.taskVariant) {
      case 'capture.memory_extraction': {
        const proposal = MemoryProposalSchema.parse(result);
        const taskInput = privateInput['taskInput'] as
          | Record<string, unknown>
          | undefined;
        const rawSourceEventId = taskInput?.['sourceEventId'];
        const sourceEventId =
          typeof rawSourceEventId === 'string' &&
          proposal.sourceEventId === rawSourceEventId
            ? rawSourceEventId
            : fail('capture result does not bind the confirmed source event');
        const extraction = this.#parseValidatedExtractionInput({
          sourceEventId,
          workspaceId: preparation.workspaceId,
          replyFingerprint: input.replyFingerprint,
          proposal,
          receipt: invocationReceipt,
          createdAt: input.recoveredAt,
        });
        const saved = this.#saveValidatedExtractionInTransaction(extraction);
        if (saved.disposition === 'duplicate') {
          fail('Minds reply fingerprint was already used by another source');
        }
        return;
      }
      case 'conversation.grounded_recall': {
        const answer = GroundedAnswerSchema.parse(result);
        const context = GroundedMemoryContextSchema.parse(privateInput);
        const receipt = GroundedContextReceiptSchema.parse({
          protocol: 'continuum.grounded-context-receipt.v1',
          receiptId: `gcr_${randomUUID()}`,
          requestId: preparation.requestId,
          workspaceId: preparation.workspaceId,
          scopePath: context.scopePath,
          askedAt: preparation.confirmedAt,
          contextNonce: context.contextNonce,
          questionSha256: sha256CanonicalJson(context.question),
          contextSha256: preparation.payloadSha256,
          answerSha256: sha256CanonicalJson(
            cloneAndFreezeJson(answer) as JsonValue,
          ),
          answerOrigin:
            answer.usedMemoryIds.length > 0 ? 'mind' : 'mind_abstention',
          interactionId: input.binding.interactionId,
          replyFingerprint: input.replyFingerprint,
          aliasHistoryFingerprintBefore: null,
          journalSequence: preparation.authorityHead.sequence,
          journalHeadDigest: preparation.authorityHead.digest,
          eligibleMemoryCount: context.activeMemories.length,
          selectionPolicy: GROUNDED_TASK_SELECTION_POLICY,
          exclusionSummary: [],
          activeMemoryVersions: context.activeMemories.map((memory) => ({
            memoryId: memory.memoryId,
            version: memory.version,
            memoryDigest: memory.memoryDigest,
          })),
          prohibitedMemoryIds: context.prohibitedMemoryIds,
          unresolvedConflictIds: [],
          createdAt: input.recoveredAt,
        });
        const parsed = this.#parseGroundedArtifact({ receipt, answer });
        const saved = this.#insertGroundedReceiptInTransaction(parsed);
        if (saved.disposition === 'superseded_by_prior') {
          fail('grounded request identity was already settled differently');
        }
        return;
      }
      case 'explanation.personal_trust_lens': {
        const explanation = PersonalTrustLensExplanationSchema.parse(result);
        const disclosure = PersonalTrustLensTaskDisclosureSchema.parse({
          candidateKind: privateInput['candidateKind'],
          candidateId: privateInput['candidateId'],
          candidateFingerprint: privateInput['candidateFingerprint'],
          publicEvidenceSha256: sha256CanonicalJson(
            cloneAndFreezeJson(
              privateInput['publicEvidence'] as JsonValue,
            ) as JsonValue,
          ),
        });
        const record = PersonalTrustLensTaskRecordSchema.parse({
          protocol: 'continuum.personal-trust-lens-record.v2',
          disclosure,
          explanation,
          invocationReceipt: {
            ...invocationReceipt,
            task: 'explanation',
          },
          receipt: {
            protocol: 'continuum.personal-trust-lens-receipt.v1',
            explanationId: `tle_${randomUUID()}`,
            requestId: preparation.requestId,
            workspaceId: preparation.workspaceId,
            candidateKind: disclosure.candidateKind,
            candidateId: disclosure.candidateId,
            candidateFingerprint: disclosure.candidateFingerprint,
            reportSha256: disclosure.publicEvidenceSha256,
            contextSha256: preparation.payloadSha256,
            explanationSha256: sha256CanonicalJson(
              cloneAndFreezeJson(explanation) as JsonValue,
            ),
            interactionId: input.binding.interactionId,
            replyFingerprint: input.replyFingerprint,
            createdAt: input.recoveredAt,
          },
        });
        const prior = this.#trustLensRowByRequestId(
          preparation.workspaceId,
          preparation.requestId,
        );
        if (prior !== undefined) {
          fail('Personal Trust Lens request was already settled');
        }
        this.#database
          .prepare(
            `INSERT INTO trust_lens_explanations (
               explanation_id, request_id, workspace_id, candidate_kind,
               candidate_id, candidate_fingerprint, report_digest,
               context_digest, interaction_id, reply_fingerprint, record_json,
               record_digest, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            record.receipt.explanationId,
            record.receipt.requestId,
            record.receipt.workspaceId,
            record.receipt.candidateKind,
            record.receipt.candidateId,
            record.receipt.candidateFingerprint,
            record.receipt.reportSha256,
            record.receipt.contextSha256,
            record.receipt.interactionId,
            record.receipt.replyFingerprint,
            canonicalJson(record as unknown as JsonValue),
            sha256CanonicalJson(record as unknown as JsonValue),
            record.receipt.createdAt,
          );
        return;
      }
      case 'creation.continue_work': {
        const list = z
          .object({
            protocol: z.literal('continuum.simulation-list.v1'),
            concepts: z.array(SimulationProposalSchema).length(3),
          })
          .strict()
          .parse(result);
        const bindingByMemoryId = new Map(
          preparation.selectedMemoryBindings.map((memoryBinding) => [
            memoryBinding.memoryId,
            memoryBinding,
          ]),
        );
        const citedMemoryIds = [
          ...new Set(
            list.concepts.flatMap((concept) => [
              ...concept.respectsMemoryIds,
              ...concept.challengesMemoryIds,
            ]),
          ),
        ].sort();
        let drifted = false;
        for (const memoryId of citedMemoryIds) {
          const memoryBinding = bindingByMemoryId.get(memoryId);
          const memory = this.getMemory(memoryId);
          if (
            memoryBinding === undefined ||
            memory === null ||
            memory.workspaceId !== preparation.workspaceId ||
            memory.status !== 'active' ||
            memory.version !== memoryBinding.version
          ) {
            drifted = true;
            break;
          }
        }
        if (drifted) {
          this.#insertMindsOperationalResultInTransaction({
            preparation,
            interactionId: input.binding.interactionId,
            replyFingerprint: input.replyFingerprint,
            resultKind: 'authority_drifted_draft',
            result: result as CanonicalJsonObject,
            createdAt: input.recoveredAt,
          });
          return;
        }
        // Template v1 (continuum.creation-context.v1) carries brief and
        // scopePath at the top level; the pre-template envelope nested them
        // under taskInput. Both settle — a confirmed preparation's shape is
        // frozen at confirm time and must remain finalizable forever.
        const taskInput = privateInput['taskInput'] as
          | Record<string, unknown>
          | undefined;
        const brief =
          typeof privateInput['brief'] === 'string'
            ? privateInput['brief']
            : taskInput?.['brief'];
        const scopePath =
          typeof privateInput['scopePath'] === 'string'
            ? privateInput['scopePath']
            : taskInput?.['scopePath'];
        if (typeof brief !== 'string' || typeof scopePath !== 'string') {
          fail('creation task input lost its brief or scope');
        }
        const record = SimulationRecordSchema.parse({
          protocol: 'continuum.simulation-record.v1',
          simulationId: `sim_${randomUUID()}`,
          requestId: preparation.requestId,
          proposalId: this.#mindsAuthorizationProposalId(preparation),
          workspaceId: preparation.workspaceId,
          provider: 'mind',
          principal: {
            protocol: 'continuum.principal-binding.v1',
            principalId: preparation.runtimeAuthorization.servicePrincipalId,
            kind: 'mind',
            displayName: 'Minds task runner (durable creation)',
            workspaceId: preparation.workspaceId,
            mindId: preparation.mindId,
            ruleId: null,
            ruleVersion: null,
          },
          brief,
          scopePath,
          concepts: list.concepts,
          interactionId: input.binding.interactionId,
          createdAt: input.recoveredAt,
        });
        const priorSimulation = this.#database
          .prepare(
            `SELECT record_digest FROM simulation_records
             WHERE workspace_id = ? AND request_id = ?`,
          )
          .get(preparation.workspaceId, preparation.requestId) as
          | SQLiteRow
          | undefined;
        if (priorSimulation !== undefined) {
          fail('creation request was already settled');
        }
        const lineageEdges = citedMemoryIds.map((memoryId) =>
          ImpactEdgeSchema.parse({
            protocol: 'continuum.impact-edge.v1',
            impactEdgeId: `ime_${randomUUID()}`,
            workspaceId: preparation.workspaceId,
            from: { kind: 'simulation', id: record.simulationId },
            to: { kind: 'memory', id: memoryId },
            edgeKind: 'depends_on',
            detail: null,
            proposalId: record.proposalId,
            createdAt: input.recoveredAt,
          }),
        );
        this.#assertImpactRelationshipsAbsent(lineageEdges);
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
        this.#insertImpactEdgesInTransaction(lineageEdges);
        return;
      }
      case 'explanation.memory_conflict':
      case 'followup.operator_message':
      case 'followup.commitment_draft':
      case 'probe.native_recall': {
        this.#insertMindsOperationalResultInTransaction({
          preparation,
          interactionId: input.binding.interactionId,
          replyFingerprint: input.replyFingerprint,
          resultKind: 'non_authoritative_output',
          result: result as CanonicalJsonObject,
          createdAt: input.recoveredAt,
        });
        return;
      }
      default: {
        fail(
          `Minds task variant ${preparation.taskVariant} has no domain finalizer`,
        );
      }
    }
  }

  #insertMindsOperationalResultInTransaction(input: {
    readonly preparation: ConfirmedMindsTaskPreparation;
    readonly interactionId: string;
    readonly replyFingerprint: string;
    readonly resultKind: 'authority_drifted_draft' | 'non_authoritative_output';
    readonly result: CanonicalJsonObject;
    readonly createdAt: string;
  }): void {
    const record = MindsOperationalResultSchema.parse({
      protocol: 'continuum.minds-operational-result.v1',
      resultId: `mor_${randomUUID()}`,
      actionId: input.preparation.actionId,
      workspaceId: input.preparation.workspaceId,
      taskVariant: input.preparation.taskVariant,
      interactionId: input.interactionId,
      replyFingerprint: input.replyFingerprint,
      resultKind: input.resultKind,
      authorityEffect: 'none',
      result: input.result,
      createdAt: input.createdAt,
    });
    this.#database
      .prepare(
        `INSERT INTO minds_operational_results (
           result_id, action_id, workspace_id, task_variant, result_kind,
           authority_effect, interaction_id, reply_fingerprint, record_json,
           record_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.resultId,
        record.actionId,
        record.workspaceId,
        record.taskVariant,
        record.resultKind,
        record.authorityEffect,
        record.interactionId,
        record.replyFingerprint,
        canonicalJson(record as unknown as JsonValue),
        sha256CanonicalJson(record as unknown as JsonValue),
        record.createdAt,
      );
  }

  /**
   * Count this grant's prior consuming receipts and refuse once the
   * declared bound is reached. Runs inside the caller's transaction so a
   * concurrent execution cannot read a stale count.
   */
  #consumeDelegationUseInTransaction(
    grantId: string,
    workspaceId: string,
    proposalId: string,
  ): void {
    const row =
      (this.#database
        .prepare(
          `SELECT record_json FROM agency_records
           WHERE record_id = ? AND workspace_id = ? AND record_kind = 'delegation'`,
        )
        .get(grantId, workspaceId) as SQLiteRow | undefined) ??
      fail(`delegation grant ${grantId} is not declared in this workspace`);
    const parsed = parseAgencyRecord(
      jsonObject(rowString(row, 'record_json'), 'delegation grant'),
    );
    if (parsed.protocol !== 'continuum.delegation-grant.v1') {
      return fail(`record ${grantId} is not a delegation grant`);
    }
    const grant = parsed;
    if (grant.status !== 'active') {
      fail(`delegation grant ${grantId} is ${grant.status}`);
    }
    if (grant.maxUses === null) return;
    /**
     * Count RESERVATIONS, not receipts.
     *
     * Receipts only exist after settlement, so two actions under a
     * maxUses:1 grant running concurrently both read "0 used" and both ran
     * their effects — the bound held only for sequential callers. A
     * reservation row written in this same transaction is what makes it
     * real. The row for this very proposal is excluded so a retry of the
     * same decision is not charged twice.
     */
    const used = this.#database
      .prepare(
        `SELECT COUNT(*) AS used FROM delegation_uses
         WHERE workspace_id = ? AND grant_id = ? AND proposal_id <> ?`,
      )
      .get(workspaceId, grantId, proposalId) as SQLiteRow;
    if (rowNumber(used, 'used') >= grant.maxUses) {
      fail(
        `delegation grant ${grantId} has consumed its ${String(grant.maxUses)} permitted uses`,
      );
    }
    this.#database
      .prepare(
        `INSERT OR IGNORE INTO delegation_uses
           (grant_id, proposal_id, workspace_id, reserved_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(
        grantId,
        proposalId,
        workspaceId,
        CanonicalTimestampSchema.parse(this.#clock()),
      );
  }

  /**
   * Reservations consumed per delegation grant — the same rows
   * `#consumeDelegationUseInTransaction` enforces against.
   *
   * Callers that need to predict whether a grant still admits a proposal
   * (the gate's policy context, the desk's capability list) must ask here
   * rather than recount. Both used to count settled gate receipts, which
   * undercounts by every use that is reserved but not yet settled: they
   * would admit and advertise a capability the commit then refuses.
   */
  delegationUsesByGrantId(
    rawWorkspaceId: string,
  ): Readonly<Record<string, number>> {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    return this.#delegationUsesByGrantId(workspaceId, null);
  }

  /**
   * Predict the budget for a specific deterministic proposal. Its existing
   * reservation is excluded for the same reason the transactional enforcer
   * excludes it: replaying one decision is not a second delegated use.
   */
  delegationUsesByGrantIdExcludingProposal(
    rawWorkspaceId: string,
    rawProposalId: string,
  ): Readonly<Record<string, number>> {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const proposalId = ProposalIdSchema.parse(rawProposalId);
    return this.#delegationUsesByGrantId(workspaceId, proposalId);
  }

  #delegationUsesByGrantId(
    workspaceId: string,
    excludingProposalId: string | null,
  ): Readonly<Record<string, number>> {
    const rows = this.#database
      .prepare(
        `SELECT grant_id, COUNT(*) AS used FROM delegation_uses
         WHERE workspace_id = ?
           AND (? IS NULL OR proposal_id <> ?)
         GROUP BY grant_id`,
      )
      .all(workspaceId, excludingProposalId, excludingProposalId) as SQLiteRow[];
    const uses: Record<string, number> = {};
    for (const row of rows) {
      uses[rowString(row, 'grant_id')] = rowNumber(row, 'used');
    }
    return Object.freeze(uses);
  }

  listAgencyRecords(
    rawWorkspaceId: string,
    options: {
      readonly kinds?: readonly AgencyRecordKind[];
      readonly statuses?: readonly string[];
    } = {},
  ): readonly StoredAgencyRecord[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT record_id, record_kind, status, record_json,
                last_agency_event_id, updated_at
         FROM agency_records WHERE workspace_id = ?
         ORDER BY record_kind, record_id`,
      )
      .all(workspaceId) as SQLiteRow[];
    const kinds = options.kinds === undefined ? null : new Set(options.kinds);
    const statuses =
      options.statuses === undefined ? null : new Set(options.statuses);
    const results: StoredAgencyRecord[] = [];
    for (const row of rows) {
      const kind = rowString(row, 'record_kind') as AgencyRecordKind;
      const status = rowString(row, 'status');
      if (kinds !== null && !kinds.has(kind)) continue;
      if (statuses !== null && !statuses.has(status)) continue;
      results.push({
        record: parseAgencyRecord(
          jsonObject(rowString(row, 'record_json'), 'agency record'),
        ),
        recordKind: kind,
        status,
        lastAgencyEventId: rowString(row, 'last_agency_event_id'),
        updatedAt: rowString(row, 'updated_at'),
      });
    }
    return cloneAndFreezeJson(results) as readonly StoredAgencyRecord[];
  }

  getAgencyRecord(
    rawWorkspaceId: string,
    recordId: string,
  ): StoredAgencyRecord | null {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const row = this.#agencyProjectionRow(workspaceId, recordId);
    if (row === null) return null;
    return cloneAndFreezeJson(row) as StoredAgencyRecord;
  }

  listAgencyEvents(rawWorkspaceId: string): readonly AgencyEvent[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT event_json FROM agency_events
         WHERE workspace_id = ? ORDER BY agency_sequence`,
      )
      .all(workspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) => agencyEventFromRow(row)),
    ) as readonly AgencyEvent[];
  }

  listActionStates(
    rawWorkspaceId: string,
    options: { readonly states?: readonly string[] } = {},
  ): readonly StoredActionState[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT action_id FROM action_state
         WHERE workspace_id = ? ORDER BY action_id`,
      )
      .all(workspaceId) as SQLiteRow[];
    const states =
      options.states === undefined ? null : new Set(options.states);
    const results: StoredActionState[] = [];
    for (const row of rows) {
      const state = this.#actionStateRow(rowString(row, 'action_id'));
      if (state === null) continue;
      if (states !== null && !states.has(state.state)) continue;
      results.push(state);
    }
    return cloneAndFreezeJson(results) as readonly StoredActionState[];
  }

  getActionState(actionId: string): StoredActionState | null {
    this.#assertOpen();
    const row = this.#actionStateRow(actionId);
    return row === null
      ? null
      : (cloneAndFreezeJson(row) as StoredActionState);
  }

  /** Whether any append-only authority journal has ever named this Workspace. */
  workspaceHasAuthority(rawWorkspaceId: string): boolean {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const row = this.#database
      .prepare(
        `SELECT EXISTS(
           SELECT 1 FROM memory_events WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM mind_audit_events WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM validated_extractions WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM grounded_receipts WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM trust_lens_explanations WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM gate_receipts WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM simulation_records WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM rate_limit_consumptions WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM attention_events WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM minds_principal_bindings WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM workspace_operator_bindings WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM agency_events WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM action_events WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM outcome_observations WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM impact_edges WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM colophon_lineage_events WHERE workspace_id = ?1
           UNION ALL SELECT 1 FROM colophon_seal_verifications WHERE workspace_id = ?1
         ) AS present`,
      )
      .get(workspaceId) as SQLiteRow;
    return rowNumber(row, 'present') === 1;
  }

  listActionEvents(rawWorkspaceId: string): readonly ActionEvent[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows = this.#database
      .prepare(
        `SELECT event_json FROM action_events
         WHERE workspace_id = ? ORDER BY action_sequence`,
      )
      .all(workspaceId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) => actionEventFromRow(row)),
    ) as readonly ActionEvent[];
  }

  listOutcomeObservations(actionId: string): readonly OutcomeObservation[] {
    this.#assertOpen();
    const rows = this.#database
      .prepare(
        `SELECT observation_json FROM outcome_observations
         WHERE action_id = ? ORDER BY observation_sequence`,
      )
      .all(actionId) as SQLiteRow[];
    return cloneAndFreezeJson(
      rows.map((row) =>
        OutcomeObservationSchema.parse(
          jsonObject(rowString(row, 'observation_json'), 'outcome observation'),
        ),
      ),
    ) as readonly OutcomeObservation[];
  }

  listImpactEdges(
    rawWorkspaceId: string,
    options: {
      readonly touching?: { readonly kind: string; readonly id: string };
    } = {},
  ): readonly ImpactEdge[] {
    this.#assertOpen();
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const rows =
      options.touching === undefined
        ? (this.#database
            .prepare(
              `SELECT edge_json FROM impact_edges
               WHERE workspace_id = ? ORDER BY impact_sequence`,
            )
            .all(workspaceId) as SQLiteRow[])
        : (this.#database
            .prepare(
              `SELECT edge_json FROM impact_edges
               WHERE workspace_id = ?
                 AND ((from_kind = ? AND from_id = ?)
                   OR (to_kind = ? AND to_id = ?))
               ORDER BY impact_sequence`,
            )
            .all(
              workspaceId,
              options.touching.kind,
              options.touching.id,
              options.touching.kind,
              options.touching.id,
            ) as SQLiteRow[]);
    return cloneAndFreezeJson(
      rows.map((row) =>
        ImpactEdgeSchema.parse(
          jsonObject(rowString(row, 'edge_json'), 'impact edge'),
        ),
      ),
    ) as readonly ImpactEdge[];
  }

  /** Actions still holding their effect key. */
  /**
   * How many of a capability's daily allowance are already spent.
   *
   * Exists so a scheduler can stop BEFORE compiling work it cannot emit.
   * The attention sweep used to compile, decide, and execute every seed
   * every pass; the over-cap rejection rolled its transaction back but
   * still appended a durable `failed` gate receipt outside it. An idle
   * workspace with a backlog therefore wrote thousands of fabricated
   * "failed authority decisions" per day into an append-only table with no
   * prune path, and every sweep re-scanned all of them — quadratic in wall
   * clock, on a machine where nothing was happening.
   *
   * A rate limit is a scheduling outcome, not a verdict about a proposal.
   */
  countRecentCapabilityConsumptions(
    rawWorkspaceId: string,
    capabilityId: string,
  ): number {
    const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
    const since = dayBefore(CanonicalTimestampSchema.parse(this.#clock()));
    const row = this.#database
      .prepare(
        `SELECT COUNT(*) AS consumption_count
         FROM rate_limit_consumptions
         WHERE workspace_id = ? AND capability_id = ? AND consumed_at > ?`,
      )
      .get(workspaceId, capabilityId, since) as SQLiteRow;
    return rowNumber(row, 'consumption_count');
  }

  /** Every table this database really has; used to check declared journals. */
  tableNames(): readonly string[] {
    this.#assertOpen();
    return (
      this.#database
        .prepare(
          `SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name`,
        )
        .all() as SQLiteRow[]
    ).map((row) => rowString(row, 'name'));
  }

  listUnsettledActions(rawWorkspaceId: string): readonly StoredActionState[] {
    // `compensation_started` belongs here: it holds its effect key, its
    // reversal may already have reached the real world, and it needs a
    // reconciliation exactly like an unresolved forward attempt. Leaving it
    // out made a wedged compensation invisible to the scanner and to every
    // surface that asks what is unresolved.
    return this.listActionStates(rawWorkspaceId, {
      states: [
        'started',
        'completion_unknown',
        'reconciling',
        'compensation_started',
      ],
    });
  }

  getGateReceiptByProposalId(proposalId: string): StoredGateReceipt | null {
    this.#assertOpen();
    const row = this.#database
      .prepare(
        `SELECT proposal_json, decision_json, receipt_json,
                execution_input_json, receipt_format_version
         FROM gate_receipts WHERE proposal_id = ?
         ORDER BY receipt_sequence DESC LIMIT 1`,
      )
      .get(proposalId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    const formatVersion = rowNumber(row, 'receipt_format_version') as 1 | 2;
    return cloneAndFreezeJson({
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
        row['execution_input_json'] === null
          ? null
          : jsonObject(
              rowString(row, 'execution_input_json'),
              'gate execution input',
            ),
      receiptFormatVersion: formatVersion,
    }) as StoredGateReceipt;
  }

  #agencyProjectionRow(
    workspaceId: string,
    recordId: string,
  ): StoredAgencyRecord | null {
    const row = this.#database
      .prepare(
        `SELECT record_id, record_kind, status, record_json,
                last_agency_event_id, updated_at
         FROM agency_records WHERE workspace_id = ? AND record_id = ?`,
      )
      .get(workspaceId, recordId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return {
      record: parseAgencyRecord(
        jsonObject(rowString(row, 'record_json'), 'agency record'),
      ),
      recordKind: rowString(row, 'record_kind') as AgencyRecordKind,
      status: rowString(row, 'status'),
      lastAgencyEventId: rowString(row, 'last_agency_event_id'),
      updatedAt: rowString(row, 'updated_at'),
    };
  }

  #actionStateRow(actionId: string): StoredActionState | null {
    const row = this.#database
      .prepare(
        `SELECT action_id, workspace_id, capability_id, effect_key, state,
                verified, attempt_number, goal_id, task_id, request_json,
                last_action_event_id, updated_at
         FROM action_state WHERE action_id = ?`,
      )
      .get(actionId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return {
      actionId: rowString(row, 'action_id'),
      workspaceId: rowString(row, 'workspace_id'),
      capabilityId: rowString(row, 'capability_id'),
      effectKey: rowString(row, 'effect_key'),
      state: rowString(row, 'state'),
      verified: rowNumber(row, 'verified') === 1,
      attemptNumber: rowNumber(row, 'attempt_number'),
      goalId: row['goal_id'] === null ? null : rowString(row, 'goal_id'),
      taskId: row['task_id'] === null ? null : rowString(row, 'task_id'),
      request: jsonObject(rowString(row, 'request_json'), 'action request'),
      lastActionEventId: rowString(row, 'last_action_event_id'),
      updatedAt: rowString(row, 'updated_at'),
    };
  }

  #validateConfirmedMindsTaskAuthorization(parts: {
    readonly preparation: ConfirmedMindsTaskPreparation;
    readonly actionEvents: readonly [ActionEvent, ActionEvent];
    readonly overrideEvent: MindsTaskControlEvent | null;
    readonly bundle: ParsedGateReceiptBundle;
    readonly executionInput: MindsTaskGateExecutionReference;
  }): void {
    const { preparation, actionEvents, overrideEvent, bundle, executionInput } =
      parts;
    this.#validateMindsTaskGateReference(preparation, executionInput);
    if (
      bundle.proposal.capabilityId !== 'action.request' ||
      bundle.proposal.requestId !== preparation.requestId ||
      bundle.proposal.workspaceId !== preparation.workspaceId ||
      bundle.proposal.principal.kind !== 'human' ||
      bundle.proposal.principal.principalId !== preparation.confirmedBy ||
      bundle.decision.verdict !== 'CONFIRM_REQUIRED' ||
      bundle.decision.axes.effectDomain !== 'external_egress' ||
      bundle.decision.axes.requiredApprover !== 'owner_human' ||
      bundle.receipt.outcome !== 'confirmed_executed' ||
      bundle.receipt.completedAt !== preparation.confirmedAt ||
      bundle.receipt.renderedContextSha256 !==
        preparation.renderedManifestSha256 ||
      !canonicalEquals(
        [...bundle.proposal.evidenceMemoryIds].sort(),
        preparation.selectedMemoryBindings.map(({ memoryId }) => memoryId),
      )
    ) {
      fail('confirmed Minds task Gate authority does not match Preparation');
    }
    const [requested, authorized] = actionEvents;
    if (requested.kind !== 'requested' || authorized.kind !== 'authorized') {
      fail('confirmed Minds task authorization requires requested then authorized');
    }
    for (const event of actionEvents) {
      if (
        event.actionId !== preparation.actionId ||
        event.workspaceId !== preparation.workspaceId ||
        event.capabilityId !== executionInput.capabilityId ||
        event.effectKey !== executionInput.effectKey ||
        event.attemptNumber !== 1 ||
        event.proposalId !== bundle.proposal.proposalId ||
        event.actorPrincipalId !== preparation.confirmedBy ||
        event.occurredAt !== preparation.confirmedAt ||
        event.adapterId !== null ||
        event.settlement !== null
      ) {
        fail('confirmed Minds task Action event drifts its exact authority');
      }
    }
    if (
      requested.request === null ||
      requested.request.actionId !== preparation.actionId ||
      requested.request.workspaceId !== preparation.workspaceId ||
      requested.request.capabilityId !== executionInput.capabilityId ||
      requested.request.effectKey !== executionInput.effectKey ||
      requested.request.scopePath !== executionInput.scopePath ||
      requested.request.goalId !== null ||
      requested.request.taskId !== null ||
      requested.request.expectedOutcomeSha256 !== null ||
      requested.request.requestedByPrincipalId !== preparation.confirmedBy ||
      requested.request.createdAt !== preparation.confirmedAt ||
      !canonicalEquals(requested.request.params, executionInput.params) ||
      authorized.request !== null
    ) {
      fail('confirmed Minds task Action request does not match Gate reference');
    }
    if (overrideEvent !== null) {
      if (
        overrideEvent.kind !== 'override_granted' ||
        overrideEvent.workspaceId !== preparation.workspaceId ||
        overrideEvent.actionId !== preparation.actionId ||
        overrideEvent.preparationId !== preparation.preparationId ||
        overrideEvent.relatedActionId === preparation.actionId ||
        overrideEvent.actorId !== preparation.confirmedBy ||
        overrideEvent.occurredAt !== preparation.confirmedAt
      ) {
        fail('Minds task override does not bind this authorization');
      }
      const related = this.#database
        .prepare(
          `SELECT 1 FROM minds_task_preparations
           WHERE workspace_id = ? AND action_id = ?`,
        )
        .get(preparation.workspaceId, overrideEvent.relatedActionId);
      if (related === undefined) {
        fail('Minds task override names no related task in this Workspace');
      }
    }
  }

  #validateMindsTaskGateReference(
    preparation: ConfirmedMindsTaskPreparation,
    executionInput: MindsTaskGateExecutionReference,
  ): void {
    const recomputedPayloadSha256 = sha256CanonicalJson(
      preparation.canonicalProviderRequest.privateInput,
    );
    if (preparation.payloadSha256 !== recomputedPayloadSha256) {
      fail('Minds task payload digest does not match privateInput');
    }
    const recomputedRequestSha256 = sha256CanonicalJson(
      preparation.canonicalProviderRequest,
    );
    if (preparation.requestSha256 !== recomputedRequestSha256) {
      fail('Minds task request digest does not match canonicalProviderRequest');
    }
    const recomputedNonceSha256 =
      `sha256:${sha256Utf8(preparation.canonicalProviderRequest.responseNonce)}`;
    if (preparation.responseNonceSha256 !== recomputedNonceSha256) {
      fail('Minds task response nonce digest does not match responseNonce');
    }
    if (executionInput.effectKey !== `minds-task:${preparation.actionId}`) {
      fail('Minds task canonical effect key does not match its Action');
    }
    if (executionInput.scopePath !== '/') {
      fail('Minds task canonical scope path must be root');
    }
    const expectedParams = {
      protocol: 'continuum.minds-task-action-params.v1' as const,
      preparationId: preparation.preparationId,
      preparationSha256: sha256CanonicalJson(preparation),
      transportTask: preparation.transportTask,
      taskVariant: preparation.taskVariant,
      payloadSha256: preparation.payloadSha256,
      prepareRequestSha256: preparation.prepareRequestSha256,
      requestSha256: preparation.requestSha256,
      renderedManifestSha256: preparation.renderedManifestSha256,
      sendBy: preparation.sendBy,
    };
    if (executionInput.params.preparationSha256 !== expectedParams.preparationSha256) {
      fail('Minds task preparation digest does not bind the exact Preparation');
    }
    if (
      !canonicalEquals(executionInput.params, expectedParams) ||
      executionInput.requestId !== preparation.requestId ||
      executionInput.actionId !== preparation.actionId ||
      executionInput.capabilityId !==
        mindsCapabilityIdForVariant(preparation.taskVariant) ||
      executionInput.goalId !== null ||
      executionInput.taskId !== null
    ) {
      fail('Minds task Gate reference does not bind the exact Preparation');
    }
  }

  #confirmedMindsAuthorizationReplayMatches(
    preparation: ConfirmedMindsTaskPreparation,
    actionEvents: readonly [ActionEvent, ActionEvent],
    overrideEvent: MindsTaskControlEvent | null,
    bundle: ParsedGateReceiptBundle,
    executionInput: MindsTaskGateExecutionReference,
  ): boolean {
    const storedActionRows = this.#database
      .prepare(
        `SELECT event_json FROM action_events
         WHERE workspace_id = ? AND action_id = ? ORDER BY action_sequence`,
      )
      .all(preparation.workspaceId, preparation.actionId) as SQLiteRow[];
    if (
      storedActionRows.length !== 2 ||
      storedActionRows.some((row, index) =>
        !canonicalEquals(
          ActionEventSchema.parse(
            jsonObject(rowString(row, 'event_json'), 'Minds task Action event'),
          ),
          actionEvents[index],
        ),
      )
    ) {
      return false;
    }
    const gateRow = this.#database
      .prepare(
        `SELECT proposal_json, decision_json, receipt_json, execution_input_json
         FROM gate_receipts WHERE proposal_id = ?`,
      )
      .get(bundle.proposal.proposalId) as SQLiteRow | undefined;
    if (
      gateRow === undefined ||
      !canonicalEquals(
        jsonObject(rowString(gateRow, 'proposal_json'), 'Minds Gate proposal'),
        bundle.proposal,
      ) ||
      !canonicalEquals(
        jsonObject(rowString(gateRow, 'decision_json'), 'Minds Gate decision'),
        bundle.decision,
      ) ||
      !canonicalEquals(
        jsonObject(rowString(gateRow, 'receipt_json'), 'Minds Gate receipt'),
        bundle.receipt,
      ) ||
      !canonicalEquals(
        jsonObject(
          rowString(gateRow, 'execution_input_json'),
          'Minds Gate execution input',
        ),
        executionInput,
      )
    ) {
      return false;
    }
    const overrideRow = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_control_events
         WHERE preparation_id = ? AND event_kind = 'override_granted'`,
      )
      .get(preparation.preparationId) as SQLiteRow | undefined;
    return overrideEvent === null
      ? overrideRow === undefined
      : overrideRow !== undefined &&
          canonicalEquals(
            MindsTaskControlEventSchema.parse(
              jsonObject(rowString(overrideRow, 'record_json'), 'Minds override'),
            ),
            overrideEvent,
          );
  }

  #appendConfirmedMindsTaskPreparationInTransaction(
    preparation: ConfirmedMindsTaskPreparation,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO minds_task_preparations (
           preparation_id, action_id, request_id, workspace_id,
           task_variant, alias, payload_sha256, rendered_manifest_sha256,
           send_by, record_json, record_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        preparation.preparationId,
        preparation.actionId,
        preparation.requestId,
        preparation.workspaceId,
        preparation.taskVariant,
        preparation.alias,
        preparation.payloadSha256,
        preparation.renderedManifestSha256,
        preparation.sendBy,
        canonicalJson(preparation as unknown as JsonValue),
        sha256CanonicalJson(preparation),
        preparation.confirmedAt,
      );
  }

  #insertMindsTaskControlEventInTransaction(
    event: MindsTaskControlEvent,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO minds_task_control_events (
           control_event_id, action_id, workspace_id, event_kind,
           reason_code, request_id, preparation_id, related_action_id,
           source_action_event_id, record_json, record_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.controlEventId,
        event.actionId,
        event.workspaceId,
        event.kind,
        event.reasonCode,
        event.requestId,
        event.preparationId,
        event.relatedActionId,
        event.sourceActionEventId,
        canonicalJson(event as unknown as JsonValue),
        sha256CanonicalJson(event),
        event.occurredAt,
      );
  }

  #mindsTaskRevisionVector(workspaceId: string): readonly number[] {
    const head = (query: string): number => {
      const row = this.#database.prepare(query).get(workspaceId) as SQLiteRow;
      return rowNumber(row, 'head');
    };
    return [
      head(
        `SELECT COALESCE(MAX(preparation_sequence), 0) AS head
         FROM minds_task_preparations WHERE workspace_id = ?`,
      ),
      head(
        `SELECT COALESCE(MAX(action_sequence), 0) AS head
         FROM action_events WHERE workspace_id = ?`,
      ),
      head(
        `SELECT COALESCE(MAX(audit_sequence), 0) AS head
         FROM mind_audit_events WHERE workspace_id = ? AND action_id IS NOT NULL`,
      ),
      head(
        `SELECT COALESCE(MAX(control_sequence), 0) AS head
         FROM minds_task_control_events WHERE workspace_id = ?`,
      ),
      head(
        `SELECT COALESCE(MAX(notification_sequence), 0) AS head
         FROM minds_task_notification_events WHERE workspace_id = ?`,
      ),
      head(
        `SELECT COALESCE(MAX(result_sequence), 0) AS head
         FROM minds_operational_results WHERE workspace_id = ?`,
      ),
      // Legacy (action-less v1) audit head: the listing response carries the
      // legacy partition, so its revision must move when settle-unknown or
      // any other legacy writer appends — otherwise pollers skip the change.
      head(
        `SELECT COALESCE(MAX(audit_sequence), 0) AS head
         FROM mind_audit_events WHERE workspace_id = ? AND action_id IS NULL`,
      ),
    ];
  }

  #projectMindsTask(
    preparation: ConfirmedMindsTaskPreparation,
  ): MindsTaskProjection {
    const action =
      this.#actionStateRow(preparation.actionId) ??
      fail(`Minds task ${preparation.actionId} has no Action projection`);
    if (action.workspaceId !== preparation.workspaceId) {
      fail(`Minds task ${preparation.actionId} crosses its Action Workspace`);
    }
    const latestAuditRow = this.#database
      .prepare(
        `SELECT record_json FROM mind_audit_events
         WHERE workspace_id = ? AND action_id = ?
         ORDER BY audit_sequence DESC LIMIT 1`,
      )
      .get(preparation.workspaceId, preparation.actionId) as
      | SQLiteRow
      | undefined;
    const latestControlRow = this.#database
      .prepare(
        `SELECT event_kind FROM minds_task_control_events
         WHERE workspace_id = ? AND action_id = ?
         ORDER BY control_sequence DESC LIMIT 1`,
      )
      .get(preparation.workspaceId, preparation.actionId) as
      | SQLiteRow
      | undefined;
    const controls = this.#database
      .prepare(
        `SELECT event_kind FROM minds_task_control_events
         WHERE workspace_id = ? AND action_id = ? ORDER BY control_sequence`,
      )
      .all(preparation.workspaceId, preparation.actionId) as SQLiteRow[];
    let paused = false;
    let dispatchEligibility: MindsTaskProjection['dispatchEligibility'] =
      action.state === 'authorized' ? 'eligible' : 'not_applicable';
    let exhausted = false;
    for (const row of controls) {
      const kind = MindsTaskControlKindSchema.parse(
        rowString(row, 'event_kind'),
      );
      if (kind === 'paused') paused = true;
      if (kind === 'resumed') paused = false;
      if (kind === 'preflight_waiting') dispatchEligibility = 'waiting';
      if (kind === 'dispatch_expired') dispatchEligibility = 'expired';
      if (kind === 'dispatch_blocked') dispatchEligibility = 'blocked';
      if (kind === 'recovery_window_exhausted') exhausted = true;
    }
    const terminal = [
      'settled_succeeded',
      'settled_failed',
      'compensated',
      'cancelled',
    ].includes(action.state);
    const resultRow = this.#database
      .prepare(
        `SELECT result_id, result_kind FROM minds_operational_results
         WHERE workspace_id = ? AND action_id = ?`,
      )
      .get(preparation.workspaceId, preparation.actionId) as
      | SQLiteRow
      | undefined;
    // `conversation.grounded_recall` settles into `grounded_receipts`, so the
    // operational lookup above misses it. Leaving resultRef null there is not
    // cosmetic: the reader decides whether a read-back exists from this field,
    // so a paid answer that is sitting in the database reads as "no result".
    const groundedResultRow =
      resultRow !== undefined ||
      preparation.taskVariant !== 'conversation.grounded_recall'
        ? undefined
        : (this.#database
            .prepare(
              `SELECT receipt_id FROM grounded_receipts
               WHERE workspace_id = ? AND request_id = ?`,
            )
            .get(preparation.workspaceId, preparation.requestId) as
            | SQLiteRow
            | undefined);
    // `creation.continue_work` settles into `simulation_records` the same way
    // grounded recall settles into `grounded_receipts`: without this fallback
    // a paid, settled draft reads as "no result" on every surface (the exact
    // defect class of docs/LIMITATIONS.md #165, W3 read-only resolver).
    const simulationResultRow =
      resultRow !== undefined ||
      preparation.taskVariant !== 'creation.continue_work'
        ? undefined
        : (this.#database
            .prepare(
              `SELECT simulation_id FROM simulation_records
               WHERE workspace_id = ? AND request_id = ?`,
            )
            .get(preparation.workspaceId, preparation.requestId) as
            | SQLiteRow
            | undefined);
    const unreadRow = this.#database
      .prepare(
        `SELECT 1 FROM minds_task_notification_events AS enqueued
         WHERE enqueued.workspace_id = ? AND enqueued.action_id = ?
           AND enqueued.event_kind IN ('attention_enqueued','terminal_enqueued')
           AND NOT EXISTS (
             SELECT 1 FROM minds_task_notification_events AS observed
             WHERE observed.workspace_id = enqueued.workspace_id
               AND observed.action_id = enqueued.action_id
               AND observed.event_kind = 'read'
               AND observed.related_notification_event_id =
                   enqueued.notification_event_id
           ) LIMIT 1`,
      )
      .get(preparation.workspaceId, preparation.actionId);
    return cloneAndFreezeJson({
      preparation,
      actionState: ActionStateSchema.parse(action.state),
      latestAudit:
        latestAuditRow === undefined
          ? null
          : (jsonObject(
              rowString(latestAuditRow, 'record_json'),
              'Minds task audit',
            ) as CanonicalJsonObject),
      latestControlKind:
        latestControlRow === undefined
          ? null
          : MindsTaskControlKindSchema.parse(
              rowString(latestControlRow, 'event_kind'),
            ),
      paused,
      dispatchEligibility,
      recoveryAutomation: terminal
        ? 'terminal'
        : exhausted
          ? 'exhausted'
          : paused
            ? 'paused'
            : action.state === 'authorized'
              ? 'not_started'
              : 'running',
      resultRef:
        resultRow !== undefined
          ? {
              kind: rowString(resultRow, 'result_kind'),
              id: rowString(resultRow, 'result_id'),
            }
          : groundedResultRow !== undefined
            ? {
                kind: 'grounded_answer',
                id: rowString(groundedResultRow, 'receipt_id'),
              }
            : simulationResultRow !== undefined
              ? {
                  kind: 'simulation',
                  id: rowString(simulationResultRow, 'simulation_id'),
                }
              : null,
      unread: unreadRow !== undefined,
      revisionVector: this.#mindsTaskRevisionVector(preparation.workspaceId),
    });
  }

  #commitMindsTaskControl(input: MindsTaskControlCommandBase & {
    readonly kind: Exclude<MindsTaskControlKind, 'override_granted'>;
    readonly reasonCode: MindsTaskControlEvent['reasonCode'];
    readonly requestId: string | null;
    readonly sourceActionEventId: string | null;
    readonly actorKind: 'user' | 'service';
    readonly allowedStates: readonly ActionState[];
    readonly requiresPaused?: boolean;
    readonly requiresExhausted?: boolean;
    readonly requiresSendWindowExpiry?: boolean;
    readonly enqueueAttention: boolean;
  }): MindsTaskControlCommitResult {
    this.#assertWritable();
    this.#assertMindsTaskAuthorityAvailable();
    const workspaceId = WorkspaceIdSchema.parse(input.workspaceId);
    const actionId = ActionIdSchema.parse(input.actionId);
    const occurredAt = CanonicalTimestampSchema.parse(input.occurredAt);
    const { preparation, action } = this.#mindsTaskContext(
      workspaceId,
      actionId,
    );
    const actorId =
      input.actorKind === 'user'
        ? UserIdSchema.parse(input.actorId)
        : ServiceIdSchema.parse(input.actorId);
    if (
      (input.actorKind === 'user' && actorId !== preparation.confirmedBy) ||
      (input.actorKind === 'service' &&
        actorId !== preparation.runtimeAuthorization.servicePrincipalId)
    ) {
      fail(`Minds task ${input.kind} actor is not authorized`);
    }
    if (occurredAt < preparation.confirmedAt) {
      fail(`Minds task ${input.kind} predates confirmation`);
    }
    if (!input.allowedStates.includes(ActionStateSchema.parse(action.state))) {
      fail(`Minds task ${input.kind} cannot leave state ${action.state}`);
    }
    if (
      input.requiresSendWindowExpiry === true &&
      occurredAt < preparation.sendBy
    ) {
      fail('Minds task send window has not expired');
    }
    if (input.sourceActionEventId !== null) {
      const started = this.#database
        .prepare(
          `SELECT 1 FROM action_events
           WHERE action_event_id = ? AND workspace_id = ? AND action_id = ?
             AND event_kind = 'started'`,
        )
        .get(input.sourceActionEventId, workspaceId, actionId);
      if (started === undefined) {
        fail('Minds task control does not cite its same-task STARTED event');
      }
    }
    const controls = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_control_events
         WHERE workspace_id = ? AND action_id = ? ORDER BY control_sequence`,
      )
      .all(workspaceId, actionId)
      .map((row) =>
        MindsTaskControlEventSchema.parse(
          jsonObject(
            rowString(row as SQLiteRow, 'record_json'),
            'Minds task control',
          ),
        ),
      );
    let paused = false;
    for (const control of controls) {
      if (control.kind === 'paused') paused = true;
      if (control.kind === 'resumed') paused = false;
    }
    if (input.requiresPaused === true && !paused) {
      fail('Minds task resume requires a paused task');
    }
    if (input.kind === 'paused' && paused) {
      fail('Minds task is already paused');
    }
    if (
      input.requiresExhausted === true &&
      !controls.some((control) => control.kind === 'recovery_window_exhausted')
    ) {
      fail('Minds task check-once requires exhausted recovery');
    }
    const requestId =
      input.requestId === null ? null : RequestIdSchema.parse(input.requestId);
    const prior = controls.find((control) =>
      requestId !== null
        ? control.requestId === requestId
        : control.kind === input.kind &&
          (input.kind !== 'preflight_waiting' ||
            control.reasonCode === input.reasonCode),
    );
    if (prior !== undefined) {
      if (
        prior.kind !== input.kind ||
        prior.reasonCode !== input.reasonCode ||
        prior.actorId !== actorId ||
        // A user-issued command carries a requestId and its timestamp is part
        // of that command's identity. A service-derived singleton control has
        // no requestId: its occurredAt is when the service observed the fact,
        // so observing the same fact again is a replay, not drift. Comparing
        // it turned every repeated preflight wait into a thrown error that
        // surfaced as RUNNER_UNEXPECTED_FAILURE and dropped the retry timer.
        (requestId !== null && prior.occurredAt !== occurredAt) ||
        prior.sourceActionEventId !== input.sourceActionEventId
      ) {
        fail(`Minds task ${input.kind} identity drift`);
      }
      return cloneAndFreezeJson({ disposition: 'already_committed' as const });
    }
    const control = MindsTaskControlEventSchema.parse({
      protocol: 'continuum.minds-task-control-event.v1',
      controlEventId: `mtc_${randomUUID()}`,
      actionId,
      workspaceId,
      kind: input.kind,
      requestId,
      preparationId: null,
      relatedActionId: null,
      sourceActionEventId: input.sourceActionEventId,
      reasonCode: input.reasonCode,
      actorId,
      occurredAt,
    });
    this.#transaction(() => {
      this.#insertMindsTaskControlEventInTransaction(control);
      if (input.enqueueAttention) {
        this.#insertMindsTaskNotificationEventInTransaction(
          MindsTaskNotificationEventSchema.parse({
            protocol: 'continuum.minds-task-notification-event.v1',
            notificationEventId: `mtn_${randomUUID()}`,
            actionId,
            workspaceId,
            kind: 'attention_enqueued',
            sourceEventId: control.controlEventId,
            relatedNotificationEventId: null,
            channel: 'inbox',
            actorId,
            occurredAt,
          }),
        );
      }
    });
    return cloneAndFreezeJson({ disposition: 'committed' as const });
  }

  #mindsTaskContext(
    workspaceId: string,
    actionId: string,
  ): {
    readonly preparation: ConfirmedMindsTaskPreparation;
    readonly action: StoredActionState;
  } {
    const row = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_preparations
         WHERE workspace_id = ? AND action_id = ?`,
      )
      .get(workspaceId, actionId) as SQLiteRow | undefined;
    const preparationRow =
      row ?? fail('Minds task is not available in this Workspace');
    const action =
      this.#actionStateRow(actionId) ??
      fail('Minds task is not available in this Workspace');
    if (action.workspaceId !== workspaceId) {
      fail('Minds task is not available in this Workspace');
    }
    return {
      preparation: ConfirmedMindsTaskPreparationSchema.parse(
        jsonObject(
          rowString(preparationRow, 'record_json'),
          'Minds task preparation',
        ),
      ),
      action,
    };
  }

  #mindsAuthorizationProposalId(
    preparation: ConfirmedMindsTaskPreparation,
  ): string {
    const row = this.#database
      .prepare(
        `SELECT events.proposal_id
         FROM action_events AS events
         JOIN gate_receipts AS receipts
           ON receipts.proposal_id = events.proposal_id
          AND receipts.workspace_id = events.workspace_id
          AND receipts.capability_id = 'action.request'
          AND receipts.outcome = 'confirmed_executed'
         WHERE events.workspace_id = ? AND events.action_id = ?
           AND events.event_kind = 'authorized'
         ORDER BY events.action_sequence LIMIT 1`,
      )
      .get(preparation.workspaceId, preparation.actionId) as
      | SQLiteRow
      | undefined;
    return row === undefined
      ? fail('Minds task has no confirmed action.request authority')
      : rowString(row, 'proposal_id');
  }

  #mindsNotificationById(
    workspaceId: string,
    actionId: string,
    rawNotificationId: string,
  ): MindsTaskNotificationEvent | null {
    if (!/^mtn_[0-9a-f-]{36}$/u.test(rawNotificationId)) {
      fail('Minds task notification ID is invalid');
    }
    const row = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_notification_events
         WHERE workspace_id = ? AND action_id = ? AND notification_event_id = ?`,
      )
      .get(workspaceId, actionId, rawNotificationId) as SQLiteRow | undefined;
    if (row === undefined) return null;
    return MindsTaskNotificationEventSchema.parse(
      jsonObject(rowString(row, 'record_json'), 'Minds task notification'),
    );
  }

  #mindsTaskEnqueue(
    workspaceId: string,
    actionId: string,
    notificationId: string,
  ): MindsTaskNotificationEvent {
    const event =
      this.#mindsNotificationById(workspaceId, actionId, notificationId) ??
      fail('notification relation requires its same-task enqueue');
    if (event.kind !== 'attention_enqueued' && event.kind !== 'terminal_enqueued') {
      fail('notification relation requires its same-task enqueue');
    }
    return event;
  }

  #mindsNotificationByRelation(
    workspaceId: string,
    actionId: string,
    relatedNotificationId: string,
    kind: 'delivery_claimed' | 'delivered' | 'read',
  ): MindsTaskNotificationEvent | null {
    const row = this.#database
      .prepare(
        `SELECT record_json FROM minds_task_notification_events
         WHERE workspace_id = ? AND action_id = ?
           AND related_notification_event_id = ? AND event_kind = ?`,
      )
      .get(workspaceId, actionId, relatedNotificationId, kind) as
      | SQLiteRow
      | undefined;
    if (row === undefined) return null;
    return MindsTaskNotificationEventSchema.parse(
      jsonObject(rowString(row, 'record_json'), 'Minds task notification'),
    );
  }

  #insertMindsTaskNotificationEventInTransaction(
    event: MindsTaskNotificationEvent,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO minds_task_notification_events (
           notification_event_id, action_id, workspace_id, event_kind,
           source_event_id, related_notification_event_id, channel,
           record_json, record_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.notificationEventId,
        event.actionId,
        event.workspaceId,
        event.kind,
        event.sourceEventId,
        event.relatedNotificationEventId,
        event.channel,
        canonicalJson(event as unknown as JsonValue),
        sha256CanonicalJson(event),
        event.occurredAt,
      );
  }

  /** Whether this proposal already wrote a pre-effect marker for the action. */
  #hasPreEffectMarker(actionId: string, proposalId: string): boolean {
    const row = this.#database
      .prepare(
        `SELECT 1 AS found FROM action_events
         WHERE action_id = ? AND proposal_id = ?
           AND event_kind IN ('started', 'compensation_started')`,
      )
      .get(actionId, proposalId);
    return row !== undefined;
  }

  /**
   * Whether ANY action recorded a pre-effect marker under this proposal.
   *
   * The open-time verifier walks consumptions, which carry a proposal but
   * no action, so it cannot use the actionId-scoped check above. Used only
   * to tell an interrupted attempt apart from a fabricated consumption.
   */
  #hasPreEffectMarkerForProposal(
    proposalId: string,
    workspaceId: string,
    capabilityId: string,
  ): boolean {
    const row = this.#database
      .prepare(
        `SELECT 1 AS found FROM action_events
         WHERE proposal_id = ? AND workspace_id = ? AND capability_id = ?
           AND event_kind IN (${[...PRE_EFFECT_ACTION_KINDS]
             .map(() => '?')
             .join(', ')})`,
      )
      .get(
        proposalId,
        workspaceId,
        capabilityId,
        ...PRE_EFFECT_ACTION_KINDS,
      );
    return row !== undefined;
  }

  #openActionByEffectKey(
    workspaceId: string,
    effectKey: string,
  ): StoredActionState | null {
    const row = this.#database
      .prepare(
        `SELECT action_id FROM action_state
         WHERE workspace_id = ? AND effect_key = ?
           AND state IN (${IN_FLIGHT_ACTION_STATES.map(() => '?').join(', ')})`,
      )
      .get(workspaceId, effectKey, ...IN_FLIGHT_ACTION_STATES) as
      | SQLiteRow
      | undefined;
    if (row === undefined) return null;
    return this.#actionStateRow(rowString(row, 'action_id'));
  }

  #insertAgencyEventInTransaction(event: AgencyEvent): void {
    this.#database
      .prepare(
        `INSERT INTO agency_events (
           agency_event_id, workspace_id, record_kind, record_id,
           event_kind, proposal_id, event_json, event_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.agencyEventId,
        event.workspaceId,
        event.recordKind,
        event.recordId,
        event.kind,
        event.proposalId,
        canonicalJson(event as unknown as JsonValue),
        sha256CanonicalJson(event as unknown as JsonValue),
        event.occurredAt,
      );
  }

  #applyAgencyProjection(event: AgencyEvent): void {
    this.#database
      .prepare(
        `INSERT INTO agency_records (
           record_id, workspace_id, record_kind, status, record_json,
           last_agency_event_id, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (workspace_id, record_id) DO UPDATE SET
           status = excluded.status,
           record_json = excluded.record_json,
           last_agency_event_id = excluded.last_agency_event_id,
           updated_at = excluded.updated_at`,
      )
      .run(
        event.recordId,
        event.workspaceId,
        event.recordKind,
        agencyRecordStatus(event.record),
        canonicalJson(event.record as unknown as JsonValue),
        event.agencyEventId,
        event.occurredAt,
      );
  }

  #insertActionEventInTransaction(event: ActionEvent): void {
    this.#database
      .prepare(
        `INSERT INTO action_events (
           action_event_id, action_id, workspace_id, event_kind,
           capability_id, effect_key, attempt_number, proposal_id,
           event_json, event_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.actionEventId,
        event.actionId,
        event.workspaceId,
        event.kind,
        event.capabilityId,
        event.effectKey,
        event.attemptNumber,
        event.proposalId,
        canonicalJson(event as unknown as JsonValue),
        sha256CanonicalJson(event as unknown as JsonValue),
        event.occurredAt,
      );
  }

  #insertOutcomeObservationInTransaction(
    observation: OutcomeObservation,
    settlementActionEventId: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO outcome_observations (
           observation_id, action_id, workspace_id, method,
           matches_expected, settlement_action_event_id,
           observation_json, observation_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        observation.observationId,
        observation.actionId,
        observation.workspaceId,
        observation.method,
        observation.matchesExpected ? 1 : 0,
        settlementActionEventId,
        canonicalJson(observation as unknown as JsonValue),
        sha256CanonicalJson(observation as unknown as JsonValue),
        observation.observedAt,
      );
  }

  #applyActionProjection(
    event: ActionEvent,
    observation: OutcomeObservation | null,
    prior: StoredActionState | null,
  ): StoredActionState {
    const state = actionStateAfter(event);
    const verified =
      event.kind === 'settled' &&
      event.settlement?.outcome === 'succeeded' &&
      observation?.matchesExpected === true
        ? true
        : (prior?.verified ?? false);
    const request =
      event.request !== null
        ? (event.request as unknown as JsonValue)
        : (prior?.request ?? fail('action projection lost its request'));
    const goalId =
      event.request !== null ? event.request.goalId : (prior?.goalId ?? null);
    const taskId =
      event.request !== null ? event.request.taskId : (prior?.taskId ?? null);
    const attemptNumber =
      event.kind === 'requested' || event.kind === 'authorized'
        ? (prior?.attemptNumber ?? 0)
        : event.attemptNumber;
    this.#database
      .prepare(
        `INSERT INTO action_state (
           action_id, workspace_id, capability_id, effect_key, state,
           verified, attempt_number, goal_id, task_id, request_json,
           last_action_event_id, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (action_id) DO UPDATE SET
           state = excluded.state,
           verified = excluded.verified,
           attempt_number = excluded.attempt_number,
           last_action_event_id = excluded.last_action_event_id,
           updated_at = excluded.updated_at`,
      )
      .run(
        event.actionId,
        event.workspaceId,
        event.capabilityId,
        event.effectKey,
        state,
        verified ? 1 : 0,
        attemptNumber,
        goalId,
        taskId,
        canonicalJson(request),
        event.actionEventId,
        event.occurredAt,
      );
    return {
      actionId: event.actionId,
      workspaceId: event.workspaceId,
      capabilityId: event.capabilityId,
      effectKey: event.effectKey,
      state,
      verified,
      attemptNumber,
      goalId,
      taskId,
      request,
      lastActionEventId: event.actionEventId,
      updatedAt: event.occurredAt,
    };
  }

  #insertImpactEdgesInTransaction(edges: readonly ImpactEdge[]): void {
    if (edges.length === 0) return;
    const statement = this.#database.prepare(
      `INSERT INTO impact_edges (
         impact_edge_id, workspace_id, from_kind, from_id, to_kind, to_id,
         edge_kind, proposal_id, edge_json, edge_digest, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (workspace_id, from_kind, from_id, to_kind, to_id, edge_kind)
       DO NOTHING`,
    );
    for (const edge of edges) {
      statement.run(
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
    }
  }

  /**
   * Exact lineage commits must never rely on the graph table's historical
   * relationship-level `ON CONFLICT DO NOTHING`: swallowing a different edge
   * identity/proposal would let a fresh authority transition claim lineage it
   * did not actually append. Idempotent replays are handled before this path.
   */
  #assertImpactRelationshipsAbsent(edges: readonly ImpactEdge[]): void {
    for (const edge of edges) {
      const existing = this.#database
        .prepare(
          `SELECT impact_edge_id FROM impact_edges
           WHERE workspace_id = ? AND from_kind = ? AND from_id = ?
             AND to_kind = ? AND to_id = ? AND edge_kind = ?`,
        )
        .get(
          edge.workspaceId,
          edge.from.kind,
          edge.from.id,
          edge.to.kind,
          edge.to.id,
          edge.edgeKind,
        ) as SQLiteRow | undefined;
      if (existing !== undefined) {
        fail(
          `impact relationship already exists as ${rowString(existing, 'impact_edge_id')}; a fresh transition cannot reuse it`,
        );
      }
    }
  }

  status(): StoreStatus {
    const open = this.#mode !== 'CLOSED' && this.#database.isOpen;
    let eventCount = 0;
    let workspaceCount = 0;
    let mindsAuditCount = 0;
    let validatedExtractionCount = 0;
    let groundedReceiptCount = 0;
    let trustLensExplanationCount = 0;
    let gateReceiptCount = 0;
    let simulationCount = 0;
    let attentionEventCount = 0;
    let mindsPrincipalBindingCount = 0;
    let workspaceOperatorBindingCount = 0;
    let agencyEventCount = 0;
    let actionEventCount = 0;
    let outcomeObservationCount = 0;
    let impactEdgeCount = 0;
    let colophonLineageEventCount = 0;
    let colophonSealVerificationCount = 0;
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
      /**
       * Count each journal only if its table exists.
       *
       * A single combined SELECT threw `no such table: action_events` on
       * every pre-v6 database opened with `inspectOnly`, and `status()` is
       * the ONLY accessor for `#issues` — so inspecting an older registered
       * backup reported nothing at all, and the only remaining way to look
       * at it was a normal open, which migrates the artifact and changes
       * the bytes `inspectOnly` exists to preserve. The recovery path is
       * the last place a silent throw is acceptable, and old backups are
       * exactly the ones that hit it.
       */
      const existingTables = new Set(
        (
          this.#database
            .prepare(`SELECT name FROM sqlite_schema WHERE type = 'table'`)
            .all() as SQLiteRow[]
        ).map((row) => rowString(row, 'name')),
      );
      type StatusCountTable =
        | 'mind_audit_events'
        | 'validated_extractions'
        | 'grounded_receipts'
        | 'trust_lens_explanations'
        | 'gate_receipts'
        | 'simulation_records'
        | 'attention_events'
        | 'minds_principal_bindings'
        | 'workspace_operator_bindings'
        | 'agency_events'
        | 'action_events'
        | 'outcome_observations'
        | 'impact_edges'
        | 'colophon_lineage_events'
        | 'colophon_seal_verifications';
      const countTable = (table: StatusCountTable): number => {
        if (!existingTables.has(table)) return 0;
        const row = this.#database
          .prepare(`SELECT COUNT(*) AS count FROM ${table}`)
          .get() as SQLiteRow;
        return rowNumber(row, 'count');
      };
      mindsAuditCount = countTable('mind_audit_events');
      validatedExtractionCount = countTable('validated_extractions');
      groundedReceiptCount = countTable('grounded_receipts');
      trustLensExplanationCount = countTable('trust_lens_explanations');
      gateReceiptCount = countTable('gate_receipts');
      simulationCount = countTable('simulation_records');
      attentionEventCount = countTable('attention_events');
      mindsPrincipalBindingCount = countTable('minds_principal_bindings');
      workspaceOperatorBindingCount = countTable(
        'workspace_operator_bindings',
      );
      agencyEventCount = countTable('agency_events');
      actionEventCount = countTable('action_events');
      outcomeObservationCount = countTable('outcome_observations');
      impactEdgeCount = countTable('impact_edges');
      colophonLineageEventCount = countTable('colophon_lineage_events');
      colophonSealVerificationCount = countTable(
        'colophon_seal_verifications',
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
          : this.#mode === 'READ_WRITE' || this.#mode === 'INSPECTION'
            ? 'verified'
            : 'failed',
      schemaCapabilities: {
        mindsTaskAuthority:
          (this.#inspectedSchemaVersion ??
            (this.#schemaProfile === 'existing_v13_compat' ? 13 : 14)) >= 14
            ? 'available_schema_14'
            : 'unavailable_schema_13',
      },
      issues: this.#issues,
      eventCount,
      workspaceCount,
      mindsAuditCount,
      validatedExtractionCount,
      groundedReceiptCount,
      trustLensExplanationCount,
      gateReceiptCount,
      simulationCount,
      attentionEventCount,
      mindsPrincipalBindingCount,
      workspaceOperatorBindingCount,
      agencyEventCount,
      actionEventCount,
      outcomeObservationCount,
      impactEdgeCount,
      colophonLineageEventCount,
      colophonSealVerificationCount,
      sqliteVersion,
      fts5: this.#fts5,
      journalAnchorPath: this.#journalAnchorPath,
      journalAnchorCoverage: this.#journalAnchorCoverage,
      journalTailAnchor:
        this.#mode === 'CLOSED'
          ? 'closed'
          : this.#mode === 'INSPECTION'
            ? // Inspection never attaches or advances the anchor, so saying
              // "failed" asserted a check that never ran.
              (this.#journalAnchorPath === null ? 'not_configured' : 'not_checked')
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
