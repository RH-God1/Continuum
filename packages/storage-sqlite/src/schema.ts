export const CONTINUUM_SQLITE_APPLICATION_ID = 0x43544d31;
/**
 * v4 (2026-08-06, audit remediation): every new gate receipt persists the
 * exact execution input and binds both decision→proposal and receipt→input.
 * It also scopes continuation request idempotency by workspace, aligns the
 * stored interaction contract with both remote providers, adds durable
 * trusted-clock rate-limit consumption, and gives each database an immutable
 * instance identity for the separately stored journal-head anchor. Legacy v3
 * receipt rows remain readable as format 1; new writes require format 2.
 *
 * v5 (2026-08-07, continuity desk): purely additive. Persists the standing
 * MindsPrincipalBinding (mind ↔ workspace ↔ operator, task aliases, the
 * audited introduce authorization summary, protocol/policy/manifest versions
 * and the permitted outbound scope) as an append-only, digest-verified
 * table. No existing row or table changes shape; v4 databases migrate by
 * table creation alone.
 *
 * v6 (2026-08-08, verifiable agency): purely additive again. Adds the
 * agency journal (intent/constraint/decision/plan/delegation/repair/gap/
 * acquisition declarations as full-snapshot events), the action lifecycle
 * journal with effect-key idempotency and settlement↔observation pairing,
 * outcome observations (independent read-back verification records), the
 * impact-edge graph, and two rebuildable projections (agency_records,
 * action_state). No existing row or table changes shape; v5 databases
 * migrate by table creation alone.
 *
 * v7 (2026-08-08, crash/concurrency remediation): purely additive. Adds
 * delegation_uses so a maxUses grant is reserved before an external effect,
 * and extends the separately stored journal anchor to all authority journals.
 * Existing authority rows remain byte-preserved.
 *
 * v8 (2026-08-08, Personal Trust Lens): purely additive. Adds an append-only
 * record that atomically pairs one structured Bazaar-candidate explanation
 * with its COMPLETED Minds explanation audit. The deterministic report stays
 * separate and digest-bound; the model result cannot become memory or mutate
 * the report.
 *
 * v9 (2026-08-09, Workspace projection isolation): changes only the
 * rebuildable agency_records projection so its identity is
 * (workspace_id, record_id), matching the already-scoped agency journal.
 * Authority events are copied nowhere and remain byte-identical. This closes
 * the cross-Workspace existence oracle created by the former global
 * record_id primary key.
 *
 * v10 (2026-08-10, Continuum Colophon): purely additive. Adds the
 * append-only Colophon lineage journal and its rebuildable per-project
 * projection. Every lineage has its own sequence and digest chain while a
 * global lineage_sequence makes truncation and anchor coverage observable.
 * Existing authority rows and projections remain byte-preserved.
 *
 * v11 (2026-08-10, experimental Colophon Seal): purely additive. Adds an
 * append-only archive of explicitly imported Seal bundles verified locally
 * against a separately supplied trust store. This is not an independent
 * implementation or review. The trust store remains external; only its identifier and digest
 * are retained. Every row is paired with one human-confirmed Gate receipt
 * and participates in the external Journal Anchor head vector.
 *
 * v12 (2026-08-10, complete Journal Anchor admission): purely additive.
 * Adds an append-only primary-database record of every explicit external
 * Anchor baseline/replacement decision. Once the first record exists, an
 * opener that omits the Anchor must fail closed instead of advancing the
 * authority journals unanchored. Anchor payload v3 covers this record and
 * every append-only authority journal introduced through schema v12.
 *
 * v13 (2026-08-11, independent Workspace operator authority): adds an
 * append-only, per-Workspace operator-binding chain. Human confirmations no
 * longer derive their owner from a replaceable Minds seat. The migration
 * also rebuilds only the agency_records projection to add a record-kind to
 * status CHECK; append-only agency_events remain byte-identical.
 *
 * v14 (2026-08-13, durable Minds task authority): adds four append-only
 * task journals and three nullable v2 lookup columns to mind_audit_events.
 * Existing v1 audit JSON and every v13 authority row remain byte-identical.
 * An ordinary v13 open stays on the frozen v13 profile; migration requires
 * explicit authorization and advances the external Anchor from v4 to v5.
 */
export const CONTINUUM_SQLITE_SCHEMA_VERSION = 14;

const CONTINUUM_SQLITE_SCHEMA_PREFIX = `
CREATE TABLE IF NOT EXISTS continuum_instance (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  instance_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS journal_anchor_bindings (
  binding_sequence INTEGER PRIMARY KEY,
  database_instance_id TEXT NOT NULL,
  binding_kind TEXT NOT NULL CHECK (binding_kind IN ('initial', 'replacement')),
  blessed_at TEXT NOT NULL,
  record_digest TEXT NOT NULL
) STRICT;

`;

const CONTINUUM_SQLITE_MIND_AUDIT_V13 = `CREATE TABLE IF NOT EXISTS mind_audit_events (
  audit_sequence INTEGER PRIMARY KEY,
  interaction_id TEXT NOT NULL,
  phase TEXT NOT NULL,
  task TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  reply_fingerprint TEXT,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (interaction_id, phase)
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS mind_audit_completed_capture_reply
  ON mind_audit_events (reply_fingerprint)
  WHERE phase = 'COMPLETED' AND task = 'capture';

CREATE INDEX IF NOT EXISTS mind_audit_workspace_sequence
  ON mind_audit_events (workspace_id, audit_sequence);

`;

const CONTINUUM_SQLITE_MIND_AUDIT_V14 = `CREATE TABLE IF NOT EXISTS mind_audit_events (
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
  UNIQUE (interaction_id, phase),
  CHECK (
    (action_id IS NULL AND preparation_id IS NULL AND task_variant IS NULL) OR
    (action_id IS NOT NULL AND preparation_id IS NOT NULL AND task_variant IS NOT NULL)
  )
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS mind_audit_completed_capture_reply
  ON mind_audit_events (reply_fingerprint)
  WHERE phase = 'COMPLETED' AND task = 'capture';

CREATE INDEX IF NOT EXISTS mind_audit_workspace_sequence
  ON mind_audit_events (workspace_id, audit_sequence);

CREATE UNIQUE INDEX IF NOT EXISTS mind_audit_v2_action_phase
  ON mind_audit_events (workspace_id, action_id, phase)
  WHERE action_id IS NOT NULL;

`;

const CONTINUUM_SQLITE_SCHEMA_MEMORY_PREFIX = `CREATE TABLE IF NOT EXISTS memory_events (
  global_sequence INTEGER PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  sequence INTEGER NOT NULL CHECK (sequence > 0),
  schema_version TEXT NOT NULL,
  event_id TEXT NOT NULL UNIQUE,
  operation_id TEXT NOT NULL UNIQUE,
  actor_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  payload_digest TEXT NOT NULL,
  previous_digest TEXT NOT NULL,
  digest TEXT NOT NULL,
  UNIQUE (workspace_id, sequence)
) STRICT;

CREATE INDEX IF NOT EXISTS memory_events_workspace_sequence
  ON memory_events (workspace_id, sequence);
CREATE INDEX IF NOT EXISTS memory_events_workspace_type
  ON memory_events (workspace_id, event_type, sequence);

`;

const CONTINUUM_SQLITE_SCHEMA_SUFFIX = `CREATE TABLE IF NOT EXISTS source_events (
  source_event_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  source_type TEXT NOT NULL,
  author_id TEXT NOT NULL,
  raw_text TEXT NOT NULL,
  raw_text_sha256 TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_event_id TEXT NOT NULL UNIQUE REFERENCES memory_events(event_id)
) STRICT;

CREATE INDEX IF NOT EXISTS source_events_workspace_created
  ON source_events (workspace_id, created_at, source_event_id);

CREATE TABLE IF NOT EXISTS validated_extractions (
  source_event_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  reply_fingerprint TEXT NOT NULL UNIQUE,
  proposal_json TEXT NOT NULL CHECK (json_valid(proposal_json)),
  proposal_digest TEXT NOT NULL,
  receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
  receipt_digest TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS grounded_receipts (
  receipt_sequence INTEGER PRIMARY KEY,
  receipt_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  scope_path TEXT NOT NULL,
  question_sha256 TEXT NOT NULL,
  context_sha256 TEXT NOT NULL,
  interaction_id TEXT,
  reply_fingerprint TEXT,
  answer_origin TEXT NOT NULL
    CHECK (answer_origin IN ('mind', 'mind_abstention', 'local_abstention')),
  receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
  receipt_digest TEXT NOT NULL,
  answer_json TEXT NOT NULL CHECK (json_valid(answer_json)),
  answer_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK ((answer_origin = 'local_abstention') = (interaction_id IS NULL)),
  CHECK ((answer_origin = 'local_abstention') = (reply_fingerprint IS NULL))
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS grounded_receipts_interaction
  ON grounded_receipts (interaction_id)
  WHERE interaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS grounded_receipts_workspace
  ON grounded_receipts (workspace_id, created_at, receipt_id);

CREATE TABLE IF NOT EXISTS memory_current (
  memory_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  proposal_source_event_id TEXT NOT NULL REFERENCES source_events(source_event_id),
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  conflict_key TEXT NOT NULL,
  scope_path TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  updated_at TEXT NOT NULL,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  last_event_id TEXT NOT NULL UNIQUE REFERENCES memory_events(event_id)
) STRICT;

CREATE INDEX IF NOT EXISTS memory_current_workspace_status
  ON memory_current (workspace_id, status, updated_at, memory_id);
CREATE INDEX IF NOT EXISTS memory_current_conflict
  ON memory_current (workspace_id, conflict_key, scope_path, status);

CREATE TABLE IF NOT EXISTS memory_evidence (
  memory_id TEXT NOT NULL REFERENCES memory_current(memory_id),
  source_event_id TEXT NOT NULL REFERENCES source_events(source_event_id),
  start_offset INTEGER NOT NULL CHECK (start_offset >= 0),
  end_offset INTEGER NOT NULL CHECK (end_offset > start_offset),
  binding_json TEXT NOT NULL CHECK (json_valid(binding_json)),
  last_event_id TEXT NOT NULL REFERENCES memory_events(event_id),
  PRIMARY KEY (memory_id, source_event_id, start_offset, end_offset)
) STRICT;

CREATE TABLE IF NOT EXISTS memory_conflicts (
  conflict_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  existing_memory_id TEXT NOT NULL REFERENCES memory_current(memory_id),
  proposed_memory_id TEXT NOT NULL REFERENCES memory_current(memory_id),
  status TEXT NOT NULL,
  conflict_json TEXT NOT NULL CHECK (json_valid(conflict_json)),
  last_event_id TEXT NOT NULL REFERENCES memory_events(event_id)
) STRICT;

CREATE INDEX IF NOT EXISTS memory_conflicts_workspace_status
  ON memory_conflicts (workspace_id, status, conflict_id);
CREATE INDEX IF NOT EXISTS memory_conflicts_proposed
  ON memory_conflicts (proposed_memory_id, status, conflict_id);

CREATE TABLE IF NOT EXISTS projection_heads (
  workspace_id TEXT PRIMARY KEY,
  sequence INTEGER NOT NULL CHECK (sequence > 0),
  digest TEXT NOT NULL,
  rebuilt_at TEXT NOT NULL
) STRICT;

CREATE VIRTUAL TABLE IF NOT EXISTS memory_search USING fts5(
  memory_id UNINDEXED,
  workspace_id UNINDEXED,
  subject,
  canonical_claim,
  tokenize = 'unicode61'
);

CREATE VIEW IF NOT EXISTS audit_events AS
SELECT
  global_sequence,
  workspace_id,
  sequence,
  event_id,
  operation_id,
  actor_id,
  event_type,
  created_at,
  payload_digest,
  previous_digest,
  digest
FROM memory_events;

CREATE TRIGGER IF NOT EXISTS memory_events_no_update
BEFORE UPDATE ON memory_events
BEGIN
  SELECT RAISE(ABORT, 'memory_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS continuum_instance_no_update
BEFORE UPDATE ON continuum_instance
BEGIN
  SELECT RAISE(ABORT, 'continuum_instance is immutable');
END;

CREATE TRIGGER IF NOT EXISTS continuum_instance_no_delete
BEFORE DELETE ON continuum_instance
BEGIN
  SELECT RAISE(ABORT, 'continuum_instance is immutable');
END;

CREATE TRIGGER IF NOT EXISTS journal_anchor_bindings_no_update
BEFORE UPDATE ON journal_anchor_bindings
BEGIN
  SELECT RAISE(ABORT, 'journal anchor bindings are append-only');
END;

CREATE TRIGGER IF NOT EXISTS journal_anchor_bindings_no_delete
BEFORE DELETE ON journal_anchor_bindings
BEGIN
  SELECT RAISE(ABORT, 'journal anchor bindings are append-only');
END;

CREATE TRIGGER IF NOT EXISTS memory_events_no_delete
BEFORE DELETE ON memory_events
BEGIN
  SELECT RAISE(ABORT, 'memory_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS mind_audit_events_no_update
BEFORE UPDATE ON mind_audit_events
BEGIN
  SELECT RAISE(ABORT, 'mind_audit_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS mind_audit_events_no_delete
BEFORE DELETE ON mind_audit_events
BEGIN
  SELECT RAISE(ABORT, 'mind_audit_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS validated_extractions_no_update
BEFORE UPDATE ON validated_extractions
BEGIN
  SELECT RAISE(ABORT, 'validated_extractions is append-only');
END;

CREATE TRIGGER IF NOT EXISTS validated_extractions_no_delete
BEFORE DELETE ON validated_extractions
BEGIN
  SELECT RAISE(ABORT, 'validated_extractions is append-only');
END;

CREATE TRIGGER IF NOT EXISTS grounded_receipts_no_update
BEFORE UPDATE ON grounded_receipts
BEGIN
  SELECT RAISE(ABORT, 'grounded_receipts is append-only');
END;

CREATE TRIGGER IF NOT EXISTS grounded_receipts_no_delete
BEFORE DELETE ON grounded_receipts
BEGIN
  SELECT RAISE(ABORT, 'grounded_receipts is append-only');
END;

CREATE TABLE IF NOT EXISTS trust_lens_explanations (
  explanation_sequence INTEGER PRIMARY KEY,
  explanation_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  candidate_kind TEXT NOT NULL CHECK (candidate_kind IN ('app', 'skill')),
  candidate_id TEXT NOT NULL,
  candidate_fingerprint TEXT NOT NULL,
  report_digest TEXT NOT NULL,
  context_digest TEXT NOT NULL,
  interaction_id TEXT NOT NULL UNIQUE,
  reply_fingerprint TEXT NOT NULL UNIQUE,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, request_id)
) STRICT;

CREATE INDEX IF NOT EXISTS trust_lens_explanations_workspace
  ON trust_lens_explanations (workspace_id, explanation_sequence);
CREATE INDEX IF NOT EXISTS trust_lens_explanations_candidate
  ON trust_lens_explanations (
    workspace_id, candidate_kind, candidate_id, explanation_sequence
  );

CREATE TRIGGER IF NOT EXISTS trust_lens_explanations_no_update
BEFORE UPDATE ON trust_lens_explanations
BEGIN
  SELECT RAISE(ABORT, 'trust_lens_explanations is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trust_lens_explanations_no_delete
BEFORE DELETE ON trust_lens_explanations
BEGIN
  SELECT RAISE(ABORT, 'trust_lens_explanations is append-only');
END;

CREATE TABLE IF NOT EXISTS gate_receipts (
  receipt_sequence INTEGER PRIMARY KEY,
  proposal_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  capability_id TEXT NOT NULL,
  principal_kind TEXT NOT NULL
    CHECK (principal_kind IN ('human', 'mind', 'worker', 'service')),
  principal_id TEXT NOT NULL,
  verdict TEXT NOT NULL
    CHECK (verdict IN ('ALLOW', 'CONFIRM_REQUIRED', 'SIMULATION_ONLY', 'FORBIDDEN')),
  outcome TEXT NOT NULL
    CHECK (outcome IN ('executed', 'confirmed_executed', 'simulated',
                       'rejected_forbidden', 'void_stale', 'void_expired', 'failed')),
  receipt_format_version INTEGER NOT NULL CHECK (receipt_format_version IN (1, 2)),
  execution_input_json TEXT CHECK (
    execution_input_json IS NULL OR json_valid(execution_input_json)
  ),
  execution_input_digest TEXT,
  proposal_json TEXT NOT NULL CHECK (json_valid(proposal_json)),
  proposal_digest TEXT NOT NULL,
  decision_json TEXT NOT NULL CHECK (json_valid(decision_json)),
  decision_digest TEXT NOT NULL,
  receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
  receipt_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (
    (receipt_format_version = 1 AND execution_input_json IS NULL AND execution_input_digest IS NULL)
    OR
    (receipt_format_version = 2 AND execution_input_json IS NOT NULL AND execution_input_digest IS NOT NULL)
  )
) STRICT;

CREATE INDEX IF NOT EXISTS gate_receipts_workspace
  ON gate_receipts (workspace_id, receipt_sequence);
CREATE INDEX IF NOT EXISTS gate_receipts_proposal
  ON gate_receipts (proposal_id, receipt_sequence);

CREATE TABLE IF NOT EXISTS simulation_records (
  simulation_sequence INTEGER PRIMARY KEY,
  simulation_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('stub', 'mind', 'human', 'stateless')),
  principal_kind TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  brief_sha256 TEXT NOT NULL,
  interaction_id TEXT,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, request_id),
  CHECK ((provider IN ('mind', 'stateless')) = (interaction_id IS NOT NULL))
) STRICT;

CREATE INDEX IF NOT EXISTS simulation_records_workspace
  ON simulation_records (workspace_id, created_at, simulation_id);
CREATE UNIQUE INDEX IF NOT EXISTS simulation_records_interaction
  ON simulation_records (interaction_id)
  WHERE interaction_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS rate_limit_consumptions (
  consumption_sequence INTEGER PRIMARY KEY,
  proposal_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  capability_id TEXT NOT NULL,
  consumed_at TEXT NOT NULL,
  consumption_digest TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS rate_limit_consumptions_window
  ON rate_limit_consumptions (workspace_id, capability_id, consumed_at);

/*
 * Delegation uses, reserved BEFORE the effect runs (schema v7).
 *
 * A grant's maxUses used to be counted from gate_receipts, which do not
 * exist until settlement — so two actions decided under a maxUses:1 grant
 * and executed concurrently both read "0 used" and both ran. The bound
 * existed only for sequential callers. This table is written inside the
 * same transaction as the pre-effect marker, exactly as the rate limit is,
 * which is what makes the reservation real under concurrency.
 */
CREATE TABLE IF NOT EXISTS delegation_uses (
  delegation_use_sequence INTEGER PRIMARY KEY,
  grant_id TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  reserved_at TEXT NOT NULL,
  UNIQUE (grant_id, proposal_id)
) STRICT;

CREATE INDEX IF NOT EXISTS delegation_uses_by_grant
  ON delegation_uses (workspace_id, grant_id);

CREATE TABLE IF NOT EXISTS attention_events (
  attention_sequence INTEGER PRIMARY KEY,
  attention_event_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  event_kind TEXT NOT NULL
    CHECK (event_kind IN ('emitted', 'surfaced', 'viewed', 'dismissed',
                          'snoozed', 'acted', 'expired')),
  rule_id TEXT,
  rule_version TEXT,
  proposal_id TEXT,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  payload_digest TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS attention_events_workspace
  ON attention_events (workspace_id, attention_sequence);
CREATE INDEX IF NOT EXISTS attention_events_card
  ON attention_events (card_id, attention_sequence);

CREATE TABLE IF NOT EXISTS attention_items (
  card_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  state TEXT NOT NULL
    CHECK (state IN ('active', 'snoozed', 'dismissed', 'acted', 'expired')),
  rule_id TEXT NOT NULL,
  rule_version TEXT NOT NULL,
  kind TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  push_priority INTEGER NOT NULL CHECK (push_priority BETWEEN 0 AND 100),
  expires_at TEXT NOT NULL,
  snoozed_until TEXT,
  card_json TEXT NOT NULL CHECK (json_valid(card_json)),
  last_attention_event_id TEXT NOT NULL
    REFERENCES attention_events(attention_event_id),
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS attention_items_workspace_state
  ON attention_items (workspace_id, state, push_priority DESC, card_id);
CREATE UNIQUE INDEX IF NOT EXISTS attention_items_open_dedupe
  ON attention_items (workspace_id, dedupe_key)
  WHERE state IN ('active', 'snoozed');

CREATE TRIGGER IF NOT EXISTS gate_receipts_no_update
BEFORE UPDATE ON gate_receipts
BEGIN
  SELECT RAISE(ABORT, 'gate_receipts is append-only');
END;

CREATE TRIGGER IF NOT EXISTS gate_receipts_no_delete
BEFORE DELETE ON gate_receipts
BEGIN
  SELECT RAISE(ABORT, 'gate_receipts is append-only');
END;

CREATE TRIGGER IF NOT EXISTS gate_receipts_require_current_format
BEFORE INSERT ON gate_receipts
WHEN NEW.receipt_format_version <> 2
  OR NEW.execution_input_json IS NULL
  OR NEW.execution_input_digest IS NULL
BEGIN
  SELECT RAISE(ABORT, 'new gate receipts require format 2 with exact execution input');
END;

CREATE TRIGGER IF NOT EXISTS simulation_records_no_update
BEFORE UPDATE ON simulation_records
BEGIN
  SELECT RAISE(ABORT, 'simulation_records is append-only');
END;

CREATE TRIGGER IF NOT EXISTS simulation_records_no_delete
BEFORE DELETE ON simulation_records
BEGIN
  SELECT RAISE(ABORT, 'simulation_records is append-only');
END;

CREATE TRIGGER IF NOT EXISTS delegation_uses_no_update
BEFORE UPDATE ON delegation_uses
BEGIN
  SELECT RAISE(ABORT, 'delegation_uses is append-only');
END;

CREATE TRIGGER IF NOT EXISTS delegation_uses_no_delete
BEFORE DELETE ON delegation_uses
BEGIN
  SELECT RAISE(ABORT, 'delegation_uses is append-only');
END;

CREATE TRIGGER IF NOT EXISTS rate_limit_consumptions_no_update
BEFORE UPDATE ON rate_limit_consumptions
BEGIN
  SELECT RAISE(ABORT, 'rate_limit_consumptions is append-only');
END;

CREATE TRIGGER IF NOT EXISTS rate_limit_consumptions_no_delete
BEFORE DELETE ON rate_limit_consumptions
BEGIN
  SELECT RAISE(ABORT, 'rate_limit_consumptions is append-only');
END;

CREATE TRIGGER IF NOT EXISTS attention_events_no_update
BEFORE UPDATE ON attention_events
BEGIN
  SELECT RAISE(ABORT, 'attention_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS attention_events_no_delete
BEFORE DELETE ON attention_events
BEGIN
  SELECT RAISE(ABORT, 'attention_events is append-only');
END;

CREATE TABLE IF NOT EXISTS minds_principal_bindings (
  binding_sequence INTEGER PRIMARY KEY,
  binding_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  mind_id TEXT NOT NULL,
  operator_user_id TEXT NOT NULL,
  binding_version INTEGER NOT NULL CHECK (binding_version > 0),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, mind_id, binding_version)
) STRICT;

CREATE INDEX IF NOT EXISTS minds_principal_bindings_seat
  ON minds_principal_bindings (workspace_id, mind_id, binding_version DESC);

CREATE TRIGGER IF NOT EXISTS minds_principal_bindings_no_update
BEFORE UPDATE ON minds_principal_bindings
BEGIN
  SELECT RAISE(ABORT, 'minds_principal_bindings is append-only');
END;

CREATE TRIGGER IF NOT EXISTS minds_principal_bindings_no_delete
BEFORE DELETE ON minds_principal_bindings
BEGIN
  SELECT RAISE(ABORT, 'minds_principal_bindings is append-only');
END;

CREATE TABLE IF NOT EXISTS workspace_operator_bindings (
  binding_sequence INTEGER PRIMARY KEY,
  binding_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  operator_user_id TEXT NOT NULL,
  binding_version INTEGER NOT NULL CHECK (binding_version > 0),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, binding_version)
) STRICT;

CREATE INDEX IF NOT EXISTS workspace_operator_bindings_workspace
  ON workspace_operator_bindings (workspace_id, binding_version DESC);

CREATE TRIGGER IF NOT EXISTS workspace_operator_bindings_no_update
BEFORE UPDATE ON workspace_operator_bindings
BEGIN
  SELECT RAISE(ABORT, 'workspace_operator_bindings is append-only');
END;

CREATE TRIGGER IF NOT EXISTS workspace_operator_bindings_no_delete
BEFORE DELETE ON workspace_operator_bindings
BEGIN
  SELECT RAISE(ABORT, 'workspace_operator_bindings is append-only');
END;

CREATE TABLE IF NOT EXISTS agency_events (
  agency_sequence INTEGER PRIMARY KEY,
  agency_event_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  record_kind TEXT NOT NULL
    CHECK (record_kind IN ('intent', 'constraint', 'decision', 'goal', 'task',
                           'delegation', 'repair', 'gap', 'acquisition')),
  record_id TEXT NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('declared', 'updated')),
  proposal_id TEXT NOT NULL,
  event_json TEXT NOT NULL CHECK (json_valid(event_json)),
  event_digest TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS agency_events_record
  ON agency_events (workspace_id, record_kind, record_id, agency_sequence);
CREATE UNIQUE INDEX IF NOT EXISTS agency_events_declare_once
  ON agency_events (workspace_id, record_id)
  WHERE event_kind = 'declared';

CREATE TABLE IF NOT EXISTS agency_records (
  workspace_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  record_kind TEXT NOT NULL
    CHECK (record_kind IN ('intent', 'constraint', 'decision', 'goal', 'task',
                           'delegation', 'repair', 'gap', 'acquisition')),
  status TEXT NOT NULL CHECK (
    (record_kind IN ('intent', 'constraint') AND status IN ('active', 'superseded', 'withdrawn')) OR
    (record_kind = 'decision' AND status IN ('active', 'superseded')) OR
    (record_kind = 'goal' AND status IN ('open', 'achieved', 'abandoned')) OR
    (record_kind = 'task' AND status IN ('pending', 'ready', 'in_progress', 'blocked', 'done_unverified', 'done_verified', 'abandoned')) OR
    (record_kind = 'delegation' AND status IN ('active', 'revoked', 'expired')) OR
    (record_kind = 'repair' AND status IN ('open', 'accepted', 'dismissed')) OR
    (record_kind = 'gap' AND status IN ('open', 'acquiring', 'resolved', 'rejected')) OR
    (record_kind = 'acquisition' AND status IN ('proposed', 'shadow_tested', 'registered', 'rejected'))
  ),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  last_agency_event_id TEXT NOT NULL REFERENCES agency_events(agency_event_id),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, record_id)
) STRICT;

CREATE INDEX IF NOT EXISTS agency_records_kind_status
  ON agency_records (workspace_id, record_kind, status, record_id);

CREATE TABLE IF NOT EXISTS action_events (
  action_sequence INTEGER PRIMARY KEY,
  action_event_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  event_kind TEXT NOT NULL
    CHECK (event_kind IN ('requested', 'authorized', 'started', 'settled',
                          'reconciling', 'compensation_started',
                          'compensation_settled', 'cancelled')),
  capability_id TEXT NOT NULL,
  effect_key TEXT NOT NULL,
  attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
  proposal_id TEXT NOT NULL,
  event_json TEXT NOT NULL CHECK (json_valid(event_json)),
  event_digest TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS action_events_action
  ON action_events (action_id, action_sequence);
CREATE INDEX IF NOT EXISTS action_events_workspace
  ON action_events (workspace_id, action_sequence);
CREATE UNIQUE INDEX IF NOT EXISTS action_events_request_once
  ON action_events (action_id)
  WHERE event_kind = 'requested';

CREATE TABLE IF NOT EXISTS outcome_observations (
  observation_sequence INTEGER PRIMARY KEY,
  observation_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  method TEXT NOT NULL
    CHECK (method IN ('read_back', 'reconciliation_read', 'operator_attested')),
  matches_expected INTEGER NOT NULL CHECK (matches_expected IN (0, 1)),
  settlement_action_event_id TEXT NOT NULL UNIQUE
    REFERENCES action_events(action_event_id),
  observation_json TEXT NOT NULL CHECK (json_valid(observation_json)),
  observation_digest TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS outcome_observations_action
  ON outcome_observations (action_id, observation_sequence);

CREATE TABLE IF NOT EXISTS action_state (
  action_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  capability_id TEXT NOT NULL,
  effect_key TEXT NOT NULL,
  state TEXT NOT NULL
    CHECK (state IN ('requested', 'authorized', 'started', 'settled_succeeded',
                     'settled_failed', 'completion_unknown', 'reconciling',
                     'compensation_started', 'compensated', 'cancelled')),
  verified INTEGER NOT NULL CHECK (verified IN (0, 1)),
  attempt_number INTEGER NOT NULL CHECK (attempt_number >= 0),
  goal_id TEXT,
  task_id TEXT,
  request_json TEXT NOT NULL CHECK (json_valid(request_json)),
  last_action_event_id TEXT NOT NULL REFERENCES action_events(action_event_id),
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS action_state_workspace
  ON action_state (workspace_id, state, action_id);
-- An effect key is held only while the action is genuinely IN FLIGHT.
-- Concluded states — succeeded, failed, cancelled, compensated — release
-- it, or the one real action would be single-use per target forever.
-- completion_unknown deliberately keeps holding: its real-world outcome is
-- unknown, and letting a retry through is how one becomes two.
CREATE UNIQUE INDEX IF NOT EXISTS action_state_open_effect
  ON action_state (workspace_id, effect_key)
  WHERE state IN ('requested', 'authorized', 'started', 'completion_unknown',
                  'reconciling', 'compensation_started');

CREATE TABLE IF NOT EXISTS impact_edges (
  impact_sequence INTEGER PRIMARY KEY,
  impact_edge_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  from_kind TEXT NOT NULL
    CHECK (from_kind IN ('memory', 'source', 'intent', 'constraint', 'decision',
                         'goal', 'task', 'action', 'simulation', 'external_object')),
  from_id TEXT NOT NULL,
  to_kind TEXT NOT NULL
    CHECK (to_kind IN ('memory', 'source', 'intent', 'constraint', 'decision',
                       'goal', 'task', 'action', 'simulation', 'external_object')),
  to_id TEXT NOT NULL,
  edge_kind TEXT NOT NULL
    CHECK (edge_kind IN ('depends_on', 'derived_from', 'produced', 'affects')),
  proposal_id TEXT NOT NULL,
  edge_json TEXT NOT NULL CHECK (json_valid(edge_json)),
  edge_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, from_kind, from_id, to_kind, to_id, edge_kind)
) STRICT;

CREATE INDEX IF NOT EXISTS impact_edges_from
  ON impact_edges (workspace_id, from_kind, from_id);
CREATE INDEX IF NOT EXISTS impact_edges_to
  ON impact_edges (workspace_id, to_kind, to_id);

CREATE TRIGGER IF NOT EXISTS agency_events_no_update
BEFORE UPDATE ON agency_events
BEGIN
  SELECT RAISE(ABORT, 'agency_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS agency_events_no_delete
BEFORE DELETE ON agency_events
BEGIN
  SELECT RAISE(ABORT, 'agency_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS action_events_no_update
BEFORE UPDATE ON action_events
BEGIN
  SELECT RAISE(ABORT, 'action_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS action_events_no_delete
BEFORE DELETE ON action_events
BEGIN
  SELECT RAISE(ABORT, 'action_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS outcome_observations_no_update
BEFORE UPDATE ON outcome_observations
BEGIN
  SELECT RAISE(ABORT, 'outcome_observations is append-only');
END;

CREATE TRIGGER IF NOT EXISTS outcome_observations_no_delete
BEFORE DELETE ON outcome_observations
BEGIN
  SELECT RAISE(ABORT, 'outcome_observations is append-only');
END;

CREATE TRIGGER IF NOT EXISTS impact_edges_no_update
BEFORE UPDATE ON impact_edges
BEGIN
  SELECT RAISE(ABORT, 'impact_edges is append-only');
END;

CREATE TRIGGER IF NOT EXISTS impact_edges_no_delete
BEFORE DELETE ON impact_edges
BEGIN
  SELECT RAISE(ABORT, 'impact_edges is append-only');
END;

/*
 * Continuum Colophon authority (schema v10).
 *
 * event_json stores the complete, sealed lineage envelope. The indexed
 * columns are redundant by design: open-time verification proves that they
 * match the envelope and lets the store scope and replay projects without
 * trusting JSON extraction. colophon_projects is derived and replaceable.
 */
CREATE TABLE IF NOT EXISTS colophon_lineage_events (
  lineage_sequence INTEGER PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  project_sequence INTEGER NOT NULL CHECK (project_sequence > 0),
  proposal_id TEXT NOT NULL,
  event_kind TEXT NOT NULL
    CHECK (event_kind IN ('created', 'capsule_approved', 'contributed',
                          'derived', 'approved', 'disputed', 'published',
                          'boundary_changed', 'future_handoffs_paused',
                          'review_required', 'review_resolved',
                          'recall_reconciled')),
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('human', 'controller')),
  actor_id TEXT NOT NULL,
  event_json TEXT NOT NULL CHECK (json_valid(event_json)),
  event_digest TEXT NOT NULL,
  previous_digest TEXT NOT NULL,
  digest TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  UNIQUE (workspace_id, project_id, project_sequence)
) STRICT;

CREATE INDEX IF NOT EXISTS colophon_lineage_events_project
  ON colophon_lineage_events (
    workspace_id, project_id, project_sequence
  );
CREATE INDEX IF NOT EXISTS colophon_lineage_events_proposal
  ON colophon_lineage_events (workspace_id, proposal_id, lineage_sequence);

CREATE TABLE IF NOT EXISTS colophon_projects (
  workspace_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  state TEXT NOT NULL
    CHECK (state IN ('active', 'approved', 'published', 'disputed',
                     'review_required')),
  handoffs_paused INTEGER NOT NULL CHECK (handoffs_paused IN (0, 1)),
  review_required INTEGER NOT NULL CHECK (review_required IN (0, 1)),
  projection_json TEXT NOT NULL CHECK (json_valid(projection_json)),
  last_event_id TEXT NOT NULL UNIQUE
    REFERENCES colophon_lineage_events(event_id),
  last_project_sequence INTEGER NOT NULL CHECK (last_project_sequence > 0),
  head_digest TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, project_id)
) STRICT;

CREATE INDEX IF NOT EXISTS colophon_projects_workspace_state
  ON colophon_projects (workspace_id, state, updated_at, project_id);

CREATE TRIGGER IF NOT EXISTS colophon_lineage_events_no_update
BEFORE UPDATE ON colophon_lineage_events
BEGIN
  SELECT RAISE(ABORT, 'colophon_lineage_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS colophon_lineage_events_no_delete
BEFORE DELETE ON colophon_lineage_events
BEGIN
  SELECT RAISE(ABORT, 'colophon_lineage_events is append-only');
END;

/* Experimental Colophon Seal verification authority (schema v11). */
CREATE TABLE IF NOT EXISTS colophon_seal_verifications (
  verification_sequence INTEGER PRIMARY KEY,
  authority_event_id TEXT NOT NULL UNIQUE,
  verification_id TEXT NOT NULL UNIQUE,
  proposal_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  bundle_id TEXT NOT NULL,
  selected_claim_digest TEXT NOT NULL,
  overall_result TEXT NOT NULL
    CHECK (overall_result IN ('PASS', 'PARTIAL', 'STALE', 'NOT_PROVEN')),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  bundle_digest TEXT NOT NULL,
  trust_store_digest TEXT NOT NULL,
  prepared_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS colophon_seal_verifications_project
  ON colophon_seal_verifications (
    workspace_id, project_id, verification_sequence
  );

CREATE TRIGGER IF NOT EXISTS colophon_seal_verifications_no_update
BEFORE UPDATE ON colophon_seal_verifications
BEGIN
  SELECT RAISE(ABORT, 'colophon_seal_verifications is append-only');
END;

CREATE TRIGGER IF NOT EXISTS colophon_seal_verifications_no_delete
BEFORE DELETE ON colophon_seal_verifications
BEGIN
  SELECT RAISE(ABORT, 'colophon_seal_verifications is append-only');
END;
`;

/** Schema-14-only append-only journals for durable Action-backed Minds tasks. */
export const CONTINUUM_SQLITE_SCHEMA_V14_TASK_AUTHORITY = `
CREATE TABLE IF NOT EXISTS minds_task_preparations (
  preparation_sequence INTEGER PRIMARY KEY,
  preparation_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  task_variant TEXT NOT NULL,
  alias TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  rendered_manifest_sha256 TEXT NOT NULL,
  send_by TEXT NOT NULL,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, request_id)
) STRICT;

CREATE INDEX IF NOT EXISTS minds_task_preparations_workspace_created
  ON minds_task_preparations (workspace_id, created_at, action_id);

CREATE TRIGGER IF NOT EXISTS minds_task_preparations_no_update
BEFORE UPDATE ON minds_task_preparations
BEGIN
  SELECT RAISE(ABORT, 'minds_task_preparations is append-only');
END;

CREATE TRIGGER IF NOT EXISTS minds_task_preparations_no_delete
BEFORE DELETE ON minds_task_preparations
BEGIN
  SELECT RAISE(ABORT, 'minds_task_preparations is append-only');
END;

CREATE TABLE IF NOT EXISTS minds_task_control_events (
  control_sequence INTEGER PRIMARY KEY,
  control_event_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN
    ('dispatch_expired','dispatch_blocked','preflight_waiting','paused','resumed','check_once_requested',
     'attention_due','override_granted','circuit_opened','recovery_window_exhausted')),
  reason_code TEXT NOT NULL CHECK (
    (event_kind = 'dispatch_expired' AND reason_code = 'SEND_WINDOW_EXPIRED') OR
    (event_kind = 'dispatch_blocked' AND reason_code IN ('MIND_BINDING_MISMATCH','NONCE_PREEXISTED')) OR
    (event_kind = 'preflight_waiting' AND reason_code IN ('PREFLIGHT_UNAVAILABLE','BALANCE_BELOW_FLOOR','HISTORY_SNAPSHOT_UNUSABLE')) OR
    (event_kind = 'paused' AND reason_code = 'USER_PAUSED') OR
    (event_kind = 'resumed' AND reason_code = 'USER_RESUMED') OR
    (event_kind = 'check_once_requested' AND reason_code = 'USER_CHECK_ONCE') OR
    (event_kind = 'attention_due' AND reason_code = 'ATTENTION_DUE') OR
    (event_kind = 'override_granted' AND reason_code = 'OWNER_OVERRIDE_GRANTED') OR
    (event_kind = 'circuit_opened' AND reason_code = 'CIRCUIT_OPEN') OR
    (event_kind = 'recovery_window_exhausted' AND reason_code = 'RECOVERY_WINDOW_EXHAUSTED')
  ),
  request_id TEXT,
  preparation_id TEXT,
  related_action_id TEXT,
  source_action_event_id TEXT,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (
    (event_kind IN ('attention_due','circuit_opened','recovery_window_exhausted') AND source_action_event_id IS NOT NULL) OR
    (event_kind NOT IN ('attention_due','circuit_opened','recovery_window_exhausted') AND source_action_event_id IS NULL)
  ),
  CHECK (
    (event_kind IN ('paused','resumed','check_once_requested') AND request_id IS NOT NULL) OR
    (event_kind NOT IN ('paused','resumed','check_once_requested') AND request_id IS NULL)
  ),
  CHECK (
    (event_kind = 'override_granted' AND preparation_id IS NOT NULL AND related_action_id IS NOT NULL) OR
    (event_kind <> 'override_granted' AND preparation_id IS NULL AND related_action_id IS NULL)
  )
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_singleton_control
  ON minds_task_control_events (action_id, event_kind)
  WHERE event_kind IN
    ('dispatch_expired','dispatch_blocked','attention_due','circuit_opened',
     'recovery_window_exhausted');

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_preflight_reason
  ON minds_task_control_events (action_id, event_kind, reason_code)
  WHERE event_kind = 'preflight_waiting';

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_control_request
  ON minds_task_control_events (workspace_id, request_id)
  WHERE request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_override_preparation
  ON minds_task_control_events (preparation_id)
  WHERE event_kind = 'override_granted';

CREATE INDEX IF NOT EXISTS minds_task_control_workspace_action
  ON minds_task_control_events (workspace_id, action_id, control_sequence);

CREATE TRIGGER IF NOT EXISTS minds_task_control_events_no_update
BEFORE UPDATE ON minds_task_control_events
BEGIN
  SELECT RAISE(ABORT, 'minds_task_control_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS minds_task_control_events_no_delete
BEFORE DELETE ON minds_task_control_events
BEGIN
  SELECT RAISE(ABORT, 'minds_task_control_events is append-only');
END;

CREATE TABLE IF NOT EXISTS minds_task_notification_events (
  notification_sequence INTEGER PRIMARY KEY,
  notification_event_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN
    ('attention_enqueued','terminal_enqueued','delivery_claimed','delivered','read')),
  source_event_id TEXT NOT NULL,
  related_notification_event_id TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('inbox','browser_local')),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (action_id, source_event_id, event_kind, channel)
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_notification_relation
  ON minds_task_notification_events (
    related_notification_event_id, event_kind, channel
  )
  WHERE related_notification_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS minds_task_notification_workspace_action
  ON minds_task_notification_events (
    workspace_id, action_id, notification_sequence
  );

CREATE TRIGGER IF NOT EXISTS minds_task_notification_events_no_update
BEFORE UPDATE ON minds_task_notification_events
BEGIN
  SELECT RAISE(ABORT, 'minds_task_notification_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS minds_task_notification_events_no_delete
BEFORE DELETE ON minds_task_notification_events
BEGIN
  SELECT RAISE(ABORT, 'minds_task_notification_events is append-only');
END;

CREATE TABLE IF NOT EXISTS minds_operational_results (
  result_sequence INTEGER PRIMARY KEY,
  result_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  task_variant TEXT NOT NULL CHECK (task_variant IN
    ('creation.continue_work','explanation.memory_conflict','followup.operator_message',
     'followup.commitment_draft','probe.native_recall')),
  result_kind TEXT NOT NULL CHECK (result_kind IN
    ('authority_drifted_draft','non_authoritative_output')),
  authority_effect TEXT NOT NULL CHECK (authority_effect = 'none'),
  interaction_id TEXT NOT NULL UNIQUE,
  reply_fingerprint TEXT NOT NULL UNIQUE,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK ((task_variant = 'creation.continue_work') =
         (result_kind = 'authority_drifted_draft'))
) STRICT;

CREATE INDEX IF NOT EXISTS minds_operational_results_workspace_created
  ON minds_operational_results (workspace_id, created_at, action_id);

CREATE TRIGGER IF NOT EXISTS minds_operational_results_no_update
BEFORE UPDATE ON minds_operational_results
BEGIN
  SELECT RAISE(ABORT, 'minds_operational_results is append-only');
END;

CREATE TRIGGER IF NOT EXISTS minds_operational_results_no_delete
BEFORE DELETE ON minds_operational_results
BEGIN
  SELECT RAISE(ABORT, 'minds_operational_results is append-only');
END;
`;

/** Frozen schema-13 bootstrap used only by the explicit compatibility path. */
export const CONTINUUM_SQLITE_SCHEMA_V13_COMPAT =
  `${CONTINUUM_SQLITE_SCHEMA_PREFIX}${CONTINUUM_SQLITE_SCHEMA_MEMORY_PREFIX}` +
  `${CONTINUUM_SQLITE_MIND_AUDIT_V13}${CONTINUUM_SQLITE_SCHEMA_SUFFIX}`;

/** New databases bootstrap directly with v2 audit columns and task journals. */
export const CONTINUUM_SQLITE_SCHEMA =
  `${CONTINUUM_SQLITE_SCHEMA_PREFIX}${CONTINUUM_SQLITE_SCHEMA_MEMORY_PREFIX}` +
  `${CONTINUUM_SQLITE_MIND_AUDIT_V14}${CONTINUUM_SQLITE_SCHEMA_SUFFIX}` +
  CONTINUUM_SQLITE_SCHEMA_V14_TASK_AUTHORITY;

/**
 * Transaction body for the additive v13→v14 migration. Keeping the body
 * separate lets an Anchor-bound Store execute it inside the same SQLite
 * multi-database transaction that appends the v5 checkpoint.
 */
export const CONTINUUM_SQLITE_V13_TO_V14_BODY = `
ALTER TABLE mind_audit_events ADD COLUMN action_id TEXT;
ALTER TABLE mind_audit_events ADD COLUMN preparation_id TEXT;
ALTER TABLE mind_audit_events ADD COLUMN task_variant TEXT CHECK (
  (action_id IS NULL AND preparation_id IS NULL AND task_variant IS NULL) OR
  (action_id IS NOT NULL AND preparation_id IS NOT NULL AND task_variant IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS mind_audit_v2_action_phase
  ON mind_audit_events (workspace_id, action_id, phase)
  WHERE action_id IS NOT NULL;
${CONTINUUM_SQLITE_SCHEMA_V14_TASK_AUTHORITY}
PRAGMA user_version = 14;
`;

/** Purely additive single-database migration used by rehearsal/unbound DBs. */
export const CONTINUUM_SQLITE_V13_TO_V14 = `
BEGIN IMMEDIATE;
${CONTINUUM_SQLITE_V13_TO_V14_BODY}
COMMIT;
`;

/**
 * Exact preserving v3→v4 migration. Gate rows become immutable legacy format
 * 1. The simulation authority table is copied in sequence order so the old
 * global request-id constraint can become workspace-scoped without changing
 * any record bytes or sequence identities. Current triggers and indexes are
 * installed afterwards by CONTINUUM_SQLITE_SCHEMA.
 */
export const CONTINUUM_SQLITE_V3_TO_V4 = `
BEGIN IMMEDIATE;
ALTER TABLE gate_receipts
  ADD COLUMN receipt_format_version INTEGER NOT NULL DEFAULT 1
  CHECK (receipt_format_version IN (1, 2));
ALTER TABLE gate_receipts
  ADD COLUMN execution_input_json TEXT;
ALTER TABLE gate_receipts
  ADD COLUMN execution_input_digest TEXT;

DROP TRIGGER IF EXISTS simulation_records_no_update;
DROP TRIGGER IF EXISTS simulation_records_no_delete;
DROP INDEX IF EXISTS simulation_records_workspace;
DROP INDEX IF EXISTS simulation_records_interaction;
ALTER TABLE simulation_records RENAME TO simulation_records_v3;
CREATE TABLE simulation_records (
  simulation_sequence INTEGER PRIMARY KEY,
  simulation_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('stub', 'mind', 'human', 'stateless')),
  principal_kind TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  brief_sha256 TEXT NOT NULL,
  interaction_id TEXT,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, request_id),
  CHECK ((provider IN ('mind', 'stateless')) = (interaction_id IS NOT NULL))
) STRICT;
INSERT INTO simulation_records (
  simulation_sequence, simulation_id, request_id, proposal_id, workspace_id,
  provider, principal_kind, principal_id, brief_sha256, interaction_id,
  record_json, record_digest, created_at
)
SELECT
  simulation_sequence, simulation_id, request_id, proposal_id, workspace_id,
  provider, principal_kind, principal_id, brief_sha256, interaction_id,
  record_json, record_digest, created_at
FROM simulation_records_v3
ORDER BY simulation_sequence;
DROP TABLE simulation_records_v3;
PRAGMA user_version = 4;
COMMIT;
`;

/**
 * Exact preserving v6/v7/v8→v9 projection migration. agency_records is
 * derived entirely from agency_events, but copying its current rows before
 * the normal rebuild keeps migration independently inspectable and avoids
 * touching any append-only authority table. All three released source
 * versions use the same old global record_id key, which becomes a
 * Workspace-scoped composite key.
 */
export const CONTINUUM_SQLITE_V6_TO_V9_AGENCY_PROJECTION = `
BEGIN IMMEDIATE;
DROP INDEX IF EXISTS agency_records_kind_status;
ALTER TABLE agency_records RENAME TO agency_records_v8;
CREATE TABLE agency_records (
  workspace_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  record_kind TEXT NOT NULL
    CHECK (record_kind IN ('intent', 'constraint', 'decision', 'goal', 'task',
                           'delegation', 'repair', 'gap', 'acquisition')),
  status TEXT NOT NULL CHECK (
    (record_kind IN ('intent', 'constraint') AND status IN ('active', 'superseded', 'withdrawn')) OR
    (record_kind = 'decision' AND status IN ('active', 'superseded')) OR
    (record_kind = 'goal' AND status IN ('open', 'achieved', 'abandoned')) OR
    (record_kind = 'task' AND status IN ('pending', 'ready', 'in_progress', 'blocked', 'done_unverified', 'done_verified', 'abandoned')) OR
    (record_kind = 'delegation' AND status IN ('active', 'revoked', 'expired')) OR
    (record_kind = 'repair' AND status IN ('open', 'accepted', 'dismissed')) OR
    (record_kind = 'gap' AND status IN ('open', 'acquiring', 'resolved', 'rejected')) OR
    (record_kind = 'acquisition' AND status IN ('proposed', 'shadow_tested', 'registered', 'rejected'))
  ),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  last_agency_event_id TEXT NOT NULL REFERENCES agency_events(agency_event_id),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, record_id)
) STRICT;
INSERT INTO agency_records (
  workspace_id, record_id, record_kind, status, record_json,
  last_agency_event_id, updated_at
)
SELECT
  workspace_id, record_id, record_kind, status, record_json,
  last_agency_event_id, updated_at
FROM agency_records_v8
ORDER BY workspace_id, record_id;
DROP TABLE agency_records_v8;
CREATE INDEX agency_records_kind_status
  ON agency_records (workspace_id, record_kind, status, record_id);
PRAGMA user_version = 9;
COMMIT;
`;

/**
 * v12→v13 changes only the rebuildable agency projection. The append-only
 * agency journal remains untouched; the normal open-time replay immediately
 * proves the copied projection against every authority event.
 */
export const CONTINUUM_SQLITE_V12_TO_V13_AGENCY_STATUS_CHECK = `
BEGIN IMMEDIATE;
DROP INDEX IF EXISTS agency_records_kind_status;
ALTER TABLE agency_records RENAME TO agency_records_v12;
CREATE TABLE agency_records (
  workspace_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  record_kind TEXT NOT NULL
    CHECK (record_kind IN ('intent', 'constraint', 'decision', 'goal', 'task',
                           'delegation', 'repair', 'gap', 'acquisition')),
  status TEXT NOT NULL CHECK (
    (record_kind IN ('intent', 'constraint') AND status IN ('active', 'superseded', 'withdrawn')) OR
    (record_kind = 'decision' AND status IN ('active', 'superseded')) OR
    (record_kind = 'goal' AND status IN ('open', 'achieved', 'abandoned')) OR
    (record_kind = 'task' AND status IN ('pending', 'ready', 'in_progress', 'blocked', 'done_unverified', 'done_verified', 'abandoned')) OR
    (record_kind = 'delegation' AND status IN ('active', 'revoked', 'expired')) OR
    (record_kind = 'repair' AND status IN ('open', 'accepted', 'dismissed')) OR
    (record_kind = 'gap' AND status IN ('open', 'acquiring', 'resolved', 'rejected')) OR
    (record_kind = 'acquisition' AND status IN ('proposed', 'shadow_tested', 'registered', 'rejected'))
  ),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  last_agency_event_id TEXT NOT NULL REFERENCES agency_events(agency_event_id),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, record_id)
) STRICT;
INSERT INTO agency_records (
  workspace_id, record_id, record_kind, status, record_json,
  last_agency_event_id, updated_at
)
SELECT
  workspace_id, record_id, record_kind, status, record_json,
  last_agency_event_id, updated_at
FROM agency_records_v12
ORDER BY workspace_id, record_id;
DROP TABLE agency_records_v12;
CREATE INDEX agency_records_kind_status
  ON agency_records (workspace_id, record_kind, status, record_id);
PRAGMA user_version = 13;
COMMIT;
`;
