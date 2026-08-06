export const CONTINUUM_SQLITE_APPLICATION_ID = 0x43544d31;
/**
 * v3 (2026-08-06, Steps 10–11): adds the principal-system persistence —
 * gate_receipts, simulation_records, attention_events (all append-only) and
 * the rebuildable attention_items projection. The v2→v3 migration is purely
 * additive; every v2 table and row is untouched.
 */
export const CONTINUUM_SQLITE_SCHEMA_VERSION = 3;

export const CONTINUUM_SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS memory_events (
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

CREATE TABLE IF NOT EXISTS mind_audit_events (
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

CREATE TABLE IF NOT EXISTS source_events (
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
  proposal_json TEXT NOT NULL CHECK (json_valid(proposal_json)),
  proposal_digest TEXT NOT NULL,
  decision_json TEXT NOT NULL CHECK (json_valid(decision_json)),
  decision_digest TEXT NOT NULL,
  receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
  receipt_digest TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS gate_receipts_workspace
  ON gate_receipts (workspace_id, receipt_sequence);
CREATE INDEX IF NOT EXISTS gate_receipts_proposal
  ON gate_receipts (proposal_id, receipt_sequence);

CREATE TABLE IF NOT EXISTS simulation_records (
  simulation_sequence INTEGER PRIMARY KEY,
  simulation_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL UNIQUE,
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
  CHECK ((provider = 'mind') = (interaction_id IS NOT NULL))
) STRICT;

CREATE INDEX IF NOT EXISTS simulation_records_workspace
  ON simulation_records (workspace_id, created_at, simulation_id);
CREATE UNIQUE INDEX IF NOT EXISTS simulation_records_interaction
  ON simulation_records (interaction_id)
  WHERE interaction_id IS NOT NULL;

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
`;
