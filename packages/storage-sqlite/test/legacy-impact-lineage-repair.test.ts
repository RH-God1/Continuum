import {
  createHash,
} from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it } from 'vitest';

import type {
  ExecutionReceipt,
  HumanApprovalDecision,
  ImpactEdge,
  MemoryCandidate,
  PolicyDecision,
  ProposalEnvelope,
  SimulationRecord,
  SourceEvent,
} from '@continuum/contracts';
import {
  GENESIS_DIGEST,
  canonicalJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import {
  bindEvidenceToMemory,
  materializeProposal,
  transitionMemory,
} from '@continuum/memory-domain';

import {
  CONTINUUM_SQLITE_APPLICATION_ID,
  CONTINUUM_SQLITE_SCHEMA_V13_COMPAT,
  ContinuumSQLiteStore,
  applyLegacyImpactLineageRepair,
  inspectLegacyImpactLineageRepair,
  type AppendDomainEventInput,
} from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });
const CANONICAL_TASK_TEMP_ROOT = realpathSync(TASK_TEMP_ROOT);
const taskDirectories: string[] = [];

const taskDirectory = (): string => {
  const directory = mkdtempSync(
    join(CANONICAL_TASK_TEMP_ROOT, 'legacy-impact-lineage-'),
  );
  taskDirectories.push(directory);
  return directory;
};

afterEach(() => {
  for (const directory of taskDirectories.splice(0)) {
    const safePrefix = `${CANONICAL_TASK_TEMP_ROOT}/legacy-impact-lineage-`;
    if (!directory.startsWith(safePrefix)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

const id = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`;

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

const V4_AUTHORITY_JOURNALS = [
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
] as const;

const T0 = '2026-08-11T10:57:33.120Z';
const T1 = '2026-08-11T11:00:00.000Z';
const T2 = '2026-08-11T11:08:07.368Z';
const T3 = '2026-08-11T11:09:07.356Z';
const T3_RETRACT = '2026-08-11T11:10:00.000Z';
const T4 = '2026-08-13T04:30:00.000Z';
const T5 = '2026-08-13T04:35:00.000Z';
const T_EXPIRED = '2026-08-13T05:00:00.000Z';
const WORKSPACE_ID = id('wsp', 1);
const USER_ID = id('usr', 2);
const SERVICE_ID = id('svc', 3);
const NEXT_USER_ID = id('usr', 903);

const digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;

const humanPrincipal = {
  protocol: 'continuum.principal-binding.v1',
  principalId: USER_ID,
  kind: 'human',
  displayName: 'fixture owner',
  workspaceId: WORKSPACE_ID,
  mindId: null,
  ruleId: null,
  ruleVersion: null,
} as const;

const servicePrincipal = {
  protocol: 'continuum.principal-binding.v1',
  principalId: SERVICE_ID,
  kind: 'service',
  displayName: 'fixture controller',
  workspaceId: WORKSPACE_ID,
  mindId: null,
  ruleId: null,
  ruleVersion: null,
} as const;

const gateBundle = (parts: {
  readonly value: number;
  readonly capabilityId: string;
  readonly principal: typeof humanPrincipal | typeof servicePrincipal;
  readonly executionInput: JsonValue;
  readonly cursor: { readonly sequence: number; readonly digest: string };
  readonly at: string;
  readonly outcome: ExecutionReceipt['outcome'];
  readonly verdict: PolicyDecision['verdict'];
  readonly eventIds: readonly string[];
  readonly detail: string;
}): {
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: JsonValue;
} => {
  const proposalId = id('prp', parts.value);
  const requestId = id('req', parts.value);
  const decisionId = id('pdc', parts.value);
  const proposal = {
    protocol: 'continuum.proposal.v1',
    proposalId,
    requestId,
    workspaceId: WORKSPACE_ID,
    capabilityId: parts.capabilityId,
    principal: parts.principal,
    inputSha256: sha256CanonicalJson(parts.executionInput),
    evidenceMemoryIds: [],
    evidenceSourceIds: [],
    evidenceTaint: 'user_authored',
    basedOnProjectionCursor: {
      workspaceId: WORKSPACE_ID,
      sequence: parts.cursor.sequence,
      digest: parts.cursor.digest,
    },
    sliceSha256: digest(`slice-${String(parts.value)}`),
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    createdAt: parts.at,
  } as ProposalEnvelope;
  const decision = {
    protocol: 'continuum.policy-decision.v1',
    decisionId,
    proposalId,
    proposalSha256: sha256CanonicalJson(proposal),
    verdict: parts.verdict,
    axes:
      parts.verdict === 'SIMULATION_ONLY'
        ? {
            effectDomain: 'simulation',
            reversibility: 'reversible',
            requiredApprover: 'none',
          }
        : {
            effectDomain: 'memory_authority',
            reversibility: 'compensable',
            requiredApprover: 'owner_human',
          },
    evidenceTaint: 'user_authored',
    reasons: ['deterministic legacy-lineage test fixture'],
    obligations: {
      decisionTtlMs: 900_000,
      rateLimitPerDay: null,
      notifyOwner: false,
      requireRenderedContextHash: parts.verdict === 'CONFIRM_REQUIRED',
    },
    policyContext: null,
    policyVersion: 'continuum.policy.v1',
    decidedAt: parts.at,
    expiresAt: new Date(Date.parse(parts.at) + 900_000).toISOString(),
  } as PolicyDecision;
  return {
    proposal,
    decision,
    executionInput: parts.executionInput,
    receipt: {
      protocol: 'continuum.execution-receipt.v1',
      proposalId,
      decisionId,
      outcome: parts.outcome,
      executionInputSha256: sha256CanonicalJson(parts.executionInput),
      cursorAtExecution: {
        workspaceId: WORKSPACE_ID,
        sequence: parts.cursor.sequence,
        digest: parts.cursor.digest,
      },
      renderedContextSha256:
        parts.verdict === 'CONFIRM_REQUIRED'
          ? digest(`rendered-${String(parts.value)}`)
          : null,
      eventIds: [...parts.eventIds],
      detail: parts.detail,
      completedAt: parts.at,
    },
  };
};

const appendInput = (
  seed: number,
  eventType: AppendDomainEventInput['eventType'],
  createdAt: string,
  payload: unknown,
  actorId = SERVICE_ID,
): AppendDomainEventInput => ({
  workspaceId: WORKSPACE_ID,
  eventId: id('evt', seed),
  operationId: id('op', seed),
  actorId,
  eventType,
  createdAt,
  payload,
});

const impactEdge = (parts: {
  readonly proposalId: string;
  readonly fromKind: 'memory' | 'simulation';
  readonly fromId: string;
  readonly toKind: 'source' | 'memory';
  readonly toId: string;
  readonly edgeKind: 'derived_from' | 'depends_on';
  readonly key: string;
  readonly detail: string;
  readonly createdAt: string;
}): ImpactEdge => ({
  protocol: 'continuum.impact-edge.v1',
  impactEdgeId: deterministicId('ime', 'continuum.impact-edge.v1', [
    parts.proposalId,
    parts.key,
    parts.fromId,
    parts.toId,
  ]),
  workspaceId: WORKSPACE_ID,
  from: { kind: parts.fromKind, id: parts.fromId },
  to: { kind: parts.toKind, id: parts.toId },
  edgeKind: parts.edgeKind,
  detail: parts.detail,
  proposalId: parts.proposalId,
  createdAt: parts.createdAt,
});

const appendV4Checkpoint = (
  databasePath: string,
  anchorPath: string,
  replaceExisting = true,
): void => {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  const anchor = new DatabaseSync(anchorPath);
  try {
    const instance = database
      .prepare('SELECT instance_id FROM continuum_instance WHERE singleton = 1')
      .get() as { instance_id: string };
    const heads = (
      database
        .prepare(
          `SELECT event.workspace_id, event.sequence, event.digest
           FROM memory_events AS event
           WHERE event.sequence = (
             SELECT MAX(candidate.sequence) FROM memory_events AS candidate
             WHERE candidate.workspace_id = event.workspace_id
           ) ORDER BY event.workspace_id`,
        )
        .all() as {
        workspace_id: string;
        sequence: number;
        digest: string;
      }[]
    ).map((row) => ({
      workspaceId: row.workspace_id,
      sequence: row.sequence,
      digest: row.digest,
    }));
    const journals = V4_AUTHORITY_JOURNALS.map(([table, sequenceColumn]) => {
      const { row_count } = database
        .prepare(`SELECT COUNT(*) AS row_count FROM ${table}`)
        .get() as { row_count: number };
      if (row_count === 0) {
        return { journal: table, rows: 0, tailDigest: GENESIS_DIGEST };
      }
      const tail = database
        .prepare(
          sequenceColumn === 'rowid'
            ? `SELECT rowid AS anchor_order, * FROM ${table} ORDER BY rowid DESC LIMIT 1`
            : `SELECT * FROM ${table} ORDER BY ${sequenceColumn} DESC LIMIT 1`,
        )
        .get() as JsonValue;
      return {
        journal: table,
        rows: row_count,
        tailDigest: sha256CanonicalJson(tail),
      };
    }).sort((left, right) => left.journal.localeCompare(right.journal));
    const payload = { version: 4, heads, journals } as unknown as JsonValue;
    if (replaceExisting) {
      anchor.exec(`
        DROP TRIGGER anchor_checkpoints_no_delete;
        DELETE FROM anchor_checkpoints;
        CREATE TRIGGER anchor_checkpoints_no_delete
        BEFORE DELETE ON anchor_checkpoints
        BEGIN
          SELECT RAISE(ABORT, 'journal anchor checkpoints are append-only');
        END;
      `);
    }
    anchor
      .prepare(
        `INSERT INTO anchor_checkpoints (
           database_instance_id, heads_json, heads_digest, created_at
         ) VALUES (?, ?, ?, ?)`,
      )
      .run(
        instance.instance_id,
        canonicalJson(payload),
        sha256CanonicalJson(payload),
        T3,
      );
  } finally {
    database.close();
    anchor.close();
  }
};

const createLegacyPair = (
  options: { readonly retractAfterSimulations?: boolean } = {},
): {
  readonly databasePath: string;
  readonly anchorPath: string;
  readonly expectedEdges: readonly ImpactEdge[];
} => {
  const directory = taskDirectory();
  const databaseDirectory = join(directory, 'primary');
  const anchorDirectory = join(directory, 'anchor');
  mkdirSync(databaseDirectory);
  mkdirSync(anchorDirectory);
  const databasePath = join(databaseDirectory, 'continuum.sqlite');
  const anchorPath = join(anchorDirectory, 'continuum-anchor.sqlite');
  const raw = new DatabaseSync(databasePath);
  try {
    raw.exec(CONTINUUM_SQLITE_SCHEMA_V13_COMPAT);
    raw.exec(
      `PRAGMA application_id = ${String(CONTINUUM_SQLITE_APPLICATION_ID)};
       PRAGMA user_version = 13;`,
    );
    raw
      .prepare(
        `INSERT INTO continuum_instance (singleton, instance_id, created_at)
         VALUES (1, ?, ?)`,
      )
      .run(id('cdb', 4), T0);
  } finally {
    raw.close();
  }

  const store = ContinuumSQLiteStore.open({
    databasePath,
    journalAnchorPath: anchorPath,
    allowJournalAnchorBootstrap: true,
    clock: () => T0,
  });
  store.recordWorkspaceOperatorBinding({
    protocol: 'continuum.workspace-operator-binding.v1',
    bindingId: id('wob', 5),
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    operatorUserId: USER_ID,
    supersedesBindingId: null,
    boundAt: T0,
    reason: 'legacy repair fixture owner',
  });

  const source: SourceEvent = {
    protocol: 'continuum.source-event.v1',
    sourceEventId: id('src', 6),
    workspaceId: WORKSPACE_ID,
    sourceType: 'manual',
    authorId: USER_ID,
    rawText: 'project\n\nUse the verified memory.',
    rawTextSha256: digest('project\n\nUse the verified memory.'),
    occurredAt: T0,
    createdAt: T0,
  };
  const quote = 'Use the verified memory.';
  const candidate: MemoryCandidate = {
    type: 'decision',
    subject: 'project',
    canonicalClaim: quote,
    conflictKey: 'note.project',
    scopePath: '/',
    epistemicMode: 'observed',
    quote,
    startOffset: source.rawText.indexOf(quote),
    endOffset: source.rawText.indexOf(quote) + quote.length,
    offsetUnit: 'utf16_code_unit',
    rationale: 'owner note',
  };
  const proposed = materializeProposal({
    memoryId: id('mem', 7),
    workspaceId: WORKSPACE_ID,
    candidate,
    createdAt: T0,
  });
  const bound = bindEvidenceToMemory(proposed, source, candidate, {
    memoryId: proposed.memoryId,
    expectedVersion: proposed.version,
    fromStatus: proposed.status,
    toStatus: 'evidence_bound',
    actor: { kind: 'controller', actorId: SERVICE_ID },
    occurredAt: T0,
    supersededBy: null,
  });
  const pending = transitionMemory(bound.memory, {
    memoryId: bound.memory.memoryId,
    expectedVersion: bound.memory.version,
    fromStatus: bound.memory.status,
    toStatus: 'pending_review',
    actor: { kind: 'controller', actorId: SERVICE_ID },
    occurredAt: T0,
    supersededBy: null,
  });
  const noteEvents = [
    appendInput(10, 'SOURCE_CAPTURED', T0, { source }, USER_ID),
    appendInput(11, 'MEMORY_PROPOSED', T0, {
      sourceEventId: source.sourceEventId,
      memory: proposed,
    }),
    appendInput(12, 'EVIDENCE_BOUND', T0, {
      memory: bound.memory,
      binding: bound.binding,
    }),
    appendInput(13, 'MEMORY_SUBMITTED_FOR_REVIEW', T0, { memory: pending }),
  ] as const;
  const noteInput = {
    kind: 'memory.note.capture',
    requestId: id('req', 20),
    subject: 'project',
    claim: quote,
    type: 'decision',
    scopePath: '/',
    note: 'owner note',
    capturedBy: USER_ID,
    at: T0,
  } as unknown as JsonValue;
  const note = gateBundle({
    value: 20,
    capabilityId: 'memory.note.capture',
    principal: humanPrincipal,
    executionInput: noteInput,
    cursor: store.getWorkspaceJournalHead(WORKSPACE_ID),
    at: T0,
    outcome: 'confirmed_executed',
    verdict: 'CONFIRM_REQUIRED',
    eventIds: noteEvents.map((event) => event.eventId),
    detail: `captured note ${proposed.memoryId}`,
  });
  const noteEdge = impactEdge({
    proposalId: note.proposal.proposalId,
    fromKind: 'memory',
    fromId: proposed.memoryId,
    toKind: 'source',
    toId: source.sourceEventId,
    edgeKind: 'derived_from',
    key: 'manual-memory-source',
    detail: 'the memory candidate is derived from this owner-authored source',
    createdAt: T0,
  });
  store.commitDomainEventsWithGateReceipt({
    events: noteEvents,
    impactEdges: [noteEdge],
    ...note,
  });

  const active = transitionMemory(pending, {
    memoryId: pending.memoryId,
    expectedVersion: pending.version,
    fromStatus: pending.status,
    toStatus: 'active',
    actor: { kind: 'human', actorId: USER_ID },
    occurredAt: T1,
    supersededBy: null,
  });
  const approval: HumanApprovalDecision = {
    protocol: 'continuum.human-approval.v1',
    memoryId: pending.memoryId,
    expectedVersion: pending.version,
    decision: 'APPROVE',
    decidedBy: USER_ID,
    decidedAt: T1,
    rationale: 'fixture approval',
  };
  store.appendDomainEvent(
    appendInput(
      14,
      'MEMORY_APPROVED',
      T1,
      { memory: active, decision: approval },
      USER_ID,
    ),
  );

  const simulationEdges: ImpactEdge[] = [];
  for (const [index, at] of [T2, T3].entries()) {
    const value = 30 + index;
    const simulationId = id('sim', 40 + index);
    const concepts = [0, 1, 2].map((conceptIndex) => ({
      protocol: 'continuum.simulation-proposal.v1' as const,
      title: `concept ${String(index)}-${String(conceptIndex)}`,
      description: 'fixture concept',
      respectsMemoryIds: conceptIndex === 0 ? [active.memoryId] : [],
      challengesMemoryIds: [],
      constraintWarnings: [],
      simulation: true as const,
    }));
    const executionInput = {
      kind: 'simulation.continue',
      requestId: id('req', value),
      brief: `simulation ${String(index)}`,
      scopePath: '/',
      provider: 'stub',
      interactionId: null,
      concepts,
    } as unknown as JsonValue;
    const simulation = gateBundle({
      value,
      capabilityId: 'simulation.continue',
      principal: servicePrincipal,
      executionInput,
      cursor: store.getWorkspaceJournalHead(WORKSPACE_ID),
      at,
      outcome: 'simulated',
      verdict: 'SIMULATION_ONLY',
      eventIds: [],
      detail: `simulation ${simulationId}`,
    });
    const record: SimulationRecord = {
      protocol: 'continuum.simulation-record.v1',
      simulationId,
      requestId: simulation.proposal.requestId,
      proposalId: simulation.proposal.proposalId,
      workspaceId: WORKSPACE_ID,
      provider: 'stub',
      principal: servicePrincipal,
      brief: `simulation ${String(index)}`,
      scopePath: '/',
      concepts,
      interactionId: null,
      createdAt: at,
    };
    const edge = impactEdge({
      proposalId: simulation.proposal.proposalId,
      fromKind: 'simulation',
      fromId: simulationId,
      toKind: 'memory',
      toId: active.memoryId,
      edgeKind: 'depends_on',
      key: 'simulation-memory',
      detail: 'the simulation explicitly cited this active memory',
      createdAt: at,
    });
    simulationEdges.push(edge);
    store.commitSimulationRecord({
      record,
      impactEdges: [edge],
      ...simulation,
      completedAudit: null,
    });
  }
  if (options.retractAfterSimulations === true) {
    const retracted = transitionMemory(active, {
      memoryId: active.memoryId,
      expectedVersion: active.version,
      fromStatus: active.status,
      toStatus: 'retracted',
      actor: { kind: 'human', actorId: USER_ID },
      occurredAt: T3_RETRACT,
      supersededBy: null,
    });
    const decision: HumanApprovalDecision = {
      protocol: 'continuum.human-approval.v1',
      memoryId: active.memoryId,
      expectedVersion: active.version,
      decision: 'RETRACT',
      decidedBy: USER_ID,
      decidedAt: T3_RETRACT,
      rationale: 'later lifecycle change must not erase historical citation fact',
    };
    store.appendDomainEvent(
      appendInput(
        15,
        'MEMORY_RETRACTED',
        T3_RETRACT,
        { memory: retracted, decision },
        USER_ID,
      ),
    );
  }
  expect(store.status()).toMatchObject({
    mode: 'READ_WRITE',
    authorityIntegrity: 'verified',
    impactEdgeCount: 3,
  });
  store.close();

  const legacy = new DatabaseSync(databasePath);
  try {
    const trigger = legacy
      .prepare(
        `SELECT sql FROM sqlite_schema
         WHERE type = 'trigger' AND name = 'impact_edges_no_delete'`,
      )
      .get() as { sql: string };
    legacy.exec('DROP TRIGGER impact_edges_no_delete; DELETE FROM impact_edges;');
    legacy.exec(trigger.sql);
  } finally {
    legacy.close();
  }
  appendV4Checkpoint(databasePath, anchorPath);
  return {
    databasePath,
    anchorPath,
    expectedEdges: [noteEdge, ...simulationEdges],
  };
};

const fileHash = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

/**
 * Edits the Anchor the way an offline file editor could: the append-only
 * triggers stop the running process, not someone with the file.
 */
const tamperAnchorCheckpoint = (
  anchorPath: string,
  checkpointSequence: number,
  mutate: (headsJson: string) => string | null,
): void => {
  const anchor = new DatabaseSync(anchorPath);
  try {
    const triggers = (
      anchor
        .prepare(
          `SELECT sql FROM sqlite_schema WHERE type = 'trigger'
             AND name LIKE 'anchor_checkpoints_%'`,
        )
        .all() as { sql: string }[]
    ).map((row) => row.sql);
    anchor.exec(
      `DROP TRIGGER anchor_checkpoints_no_update;
       DROP TRIGGER anchor_checkpoints_no_delete;`,
    );
    const current = anchor
      .prepare(
        `SELECT heads_json FROM anchor_checkpoints WHERE checkpoint_sequence = ?`,
      )
      .get(checkpointSequence) as { heads_json: string } | undefined;
    if (current === undefined) throw new Error('checkpoint absent in fixture');
    const next = mutate(current.heads_json);
    if (next === null) {
      anchor
        .prepare(`DELETE FROM anchor_checkpoints WHERE checkpoint_sequence = ?`)
        .run(checkpointSequence);
    } else {
      anchor
        .prepare(
          `UPDATE anchor_checkpoints SET heads_json = ?
           WHERE checkpoint_sequence = ?`,
        )
        .run(next, checkpointSequence);
    }
    for (const sql of triggers) anchor.exec(sql);
  } finally {
    anchor.close();
  }
};

const insertRawEdge = (databasePath: string, edge: ImpactEdge): void => {
  const database = new DatabaseSync(databasePath);
  try {
    database
      .prepare(
        `INSERT INTO impact_edges (
           impact_edge_id, workspace_id, from_kind, from_id, to_kind, to_id,
           edge_kind, proposal_id, edge_json, edge_digest, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
  } finally {
    database.close();
  }
};

type OpenStore = ReturnType<typeof ContinuumSQLiteStore.open>;

/**
 * Ordinary use after the repair: the owner captures another note through the
 * same store path the product uses. A verifier that re-derives the legacy
 * subjects by scanning would now see two successful note receipts.
 */
const captureNoteAfterRepair = (
  store: OpenStore,
  seed: number,
  at: string,
): string => {
  const rawText = `later ${String(seed)}\n\nKeep using the product.`;
  const quote = 'Keep using the product.';
  const source: SourceEvent = {
    protocol: 'continuum.source-event.v1',
    sourceEventId: id('src', seed),
    workspaceId: WORKSPACE_ID,
    sourceType: 'manual',
    authorId: USER_ID,
    rawText,
    rawTextSha256: digest(rawText),
    occurredAt: at,
    createdAt: at,
  };
  const candidate: MemoryCandidate = {
    type: 'decision',
    subject: `later ${String(seed)}`,
    canonicalClaim: quote,
    conflictKey: `note.later.${String(seed)}`,
    scopePath: '/',
    epistemicMode: 'observed',
    quote,
    startOffset: rawText.indexOf(quote),
    endOffset: rawText.indexOf(quote) + quote.length,
    offsetUnit: 'utf16_code_unit',
    rationale: 'owner note captured after the historical repair',
  };
  const proposed = materializeProposal({
    memoryId: id('mem', seed + 1),
    workspaceId: WORKSPACE_ID,
    candidate,
    createdAt: at,
  });
  const bound = bindEvidenceToMemory(proposed, source, candidate, {
    memoryId: proposed.memoryId,
    expectedVersion: proposed.version,
    fromStatus: proposed.status,
    toStatus: 'evidence_bound',
    actor: { kind: 'controller', actorId: SERVICE_ID },
    occurredAt: at,
    supersededBy: null,
  });
  const pending = transitionMemory(bound.memory, {
    memoryId: bound.memory.memoryId,
    expectedVersion: bound.memory.version,
    fromStatus: bound.memory.status,
    toStatus: 'pending_review',
    actor: { kind: 'controller', actorId: SERVICE_ID },
    occurredAt: at,
    supersededBy: null,
  });
  const events = [
    appendInput(seed + 2, 'SOURCE_CAPTURED', at, { source }, USER_ID),
    appendInput(seed + 3, 'MEMORY_PROPOSED', at, {
      sourceEventId: source.sourceEventId,
      memory: proposed,
    }),
    appendInput(seed + 4, 'EVIDENCE_BOUND', at, {
      memory: bound.memory,
      binding: bound.binding,
    }),
    appendInput(seed + 5, 'MEMORY_SUBMITTED_FOR_REVIEW', at, { memory: pending }),
  ] as const;
  const bundle = gateBundle({
    value: seed,
    capabilityId: 'memory.note.capture',
    principal: humanPrincipal,
    executionInput: {
      kind: 'memory.note.capture',
      requestId: id('req', seed),
      subject: `later ${String(seed)}`,
      claim: quote,
      type: 'decision',
      scopePath: '/',
      note: 'owner note captured after the historical repair',
      capturedBy: USER_ID,
      at,
    } as unknown as JsonValue,
    cursor: store.getWorkspaceJournalHead(WORKSPACE_ID),
    at,
    outcome: 'confirmed_executed',
    verdict: 'CONFIRM_REQUIRED',
    eventIds: events.map((event) => event.eventId),
    detail: `captured note ${proposed.memoryId}`,
  });
  store.commitDomainEventsWithGateReceipt({
    events,
    impactEdges: [
      impactEdge({
        proposalId: bundle.proposal.proposalId,
        fromKind: 'memory',
        fromId: proposed.memoryId,
        toKind: 'source',
        toId: source.sourceEventId,
        edgeKind: 'derived_from',
        key: 'manual-memory-source',
        detail: 'the memory candidate is derived from this owner-authored source',
        createdAt: at,
      }),
    ],
    ...bundle,
  });
  return proposed.memoryId;
};

/**
 * Ordinary Continue Work after the repair, citing the same historical memory
 * the two legacy simulations cited. A verifier that counts simulation records
 * would now see three.
 */
const simulateAfterRepair = (
  store: OpenStore,
  seed: number,
  citedMemoryId: string,
  at: string,
): void => {
  const simulationId = id('sim', seed);
  const brief = `later simulation ${String(seed)}`;
  const concepts = [0, 1, 2].map((conceptIndex) => ({
    protocol: 'continuum.simulation-proposal.v1' as const,
    title: `later concept ${String(conceptIndex)}`,
    description: 'fixture concept after the historical repair',
    respectsMemoryIds: conceptIndex === 0 ? [citedMemoryId] : [],
    challengesMemoryIds: [],
    constraintWarnings: [],
    simulation: true as const,
  }));
  const bundle = gateBundle({
    value: seed,
    capabilityId: 'simulation.continue',
    principal: servicePrincipal,
    executionInput: {
      kind: 'simulation.continue',
      requestId: id('req', seed),
      brief,
      scopePath: '/',
      provider: 'stub',
      interactionId: null,
      concepts,
    } as unknown as JsonValue,
    cursor: store.getWorkspaceJournalHead(WORKSPACE_ID),
    at,
    outcome: 'simulated',
    verdict: 'SIMULATION_ONLY',
    eventIds: [],
    detail: `simulation ${simulationId}`,
  });
  const record: SimulationRecord = {
    protocol: 'continuum.simulation-record.v1',
    simulationId,
    requestId: bundle.proposal.requestId,
    proposalId: bundle.proposal.proposalId,
    workspaceId: WORKSPACE_ID,
    provider: 'stub',
    principal: servicePrincipal,
    brief,
    scopePath: '/',
    concepts,
    interactionId: null,
    createdAt: at,
  };
  store.commitSimulationRecord({
    record,
    impactEdges: [
      impactEdge({
        proposalId: bundle.proposal.proposalId,
        fromKind: 'simulation',
        fromId: simulationId,
        toKind: 'memory',
        toId: citedMemoryId,
        edgeKind: 'depends_on',
        key: 'simulation-memory',
        detail: 'the simulation explicitly cited this active memory',
        createdAt: at,
      }),
    ],
    ...bundle,
    completedAudit: null,
  });
};

describe('explicit legacy impact-lineage repair', () => {
  it('exposes a dedicated offline inspection and repair surface', async () => {
    // Production mutation caught: removing or never exporting the dedicated
    // offline repair surface must fail before any fixture can be changed.
    const storage = await import('../src/index.js');

    expect(storage).toMatchObject({
      inspectLegacyImpactLineageRepair: expect.any(Function),
      applyLegacyImpactLineageRepair: expect.any(Function),
    });
  });

  it('classifies only the exact legacy three-edge omission and derives the canonical plan', () => {
    const fixture = createLegacyPair();

    const inspection = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T4,
    });

    expect(inspection).toMatchObject({
      classification: 'LEGACY_IMPACT_LINEAGE_UPGRADE_REQUIRED',
      plan: {
        protocol: 'continuum.legacy-impact-lineage-repair-plan.v1',
        schemaVersion: 13,
        anchorVersion: 4,
        workspaceId: WORKSPACE_ID,
        operatorUserId: USER_ID,
        relationships: fixture.expectedEdges.map((edge) => ({ edge })),
      },
    });
    expect(inspection.plan.relationships).toHaveLength(3);
    expect(inspection.plan.planSha256).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(inspection.plan.presentationSha256).toMatch(
      /^sha256:[0-9a-f]{64}$/u,
    );
  });

  it('is byte-read-only and uses historical active state rather than the later current projection', () => {
    const fixture = createLegacyPair({ retractAfterSimulations: true });
    const before = {
      primary: fileHash(fixture.databasePath),
      anchor: fileHash(fixture.anchorPath),
    };

    const inspection = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T4,
    });

    expect(inspection.classification).toBe(
      'LEGACY_IMPACT_LINEAGE_UPGRADE_REQUIRED',
    );
    expect({
      primary: fileHash(fixture.databasePath),
      anchor: fileHash(fixture.anchorPath),
    }).toEqual(before);
  });

  it('ordinary Store.open fails closed without auto-writing the legacy repair', () => {
    const fixture = createLegacyPair();
    const before = {
      primary: fileHash(fixture.databasePath),
      anchor: fileHash(fixture.anchorPath),
    };

    const ordinary = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      clock: () => T4,
    });
    expect(ordinary.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
      impactEdgeCount: 0,
    });
    expect(ordinary.status().issues.join('\n')).toMatch(
      /required managed impact relationship.*is missing/u,
    );
    ordinary.close();

    expect({
      primary: fileHash(fixture.databasePath),
      anchor: fileHash(fixture.anchorPath),
    }).toEqual(before);
  });

  it('rejects an internally tampered historical event even when the anchored tail is unchanged', () => {
    const fixture = createLegacyPair();
    const database = new DatabaseSync(fixture.databasePath);
    try {
      const trigger = database
        .prepare(
          `SELECT sql FROM sqlite_schema
           WHERE type = 'trigger' AND name = 'memory_events_no_update'`,
        )
        .get() as { sql: string };
      database.exec('DROP TRIGGER memory_events_no_update');
      database
        .prepare(
          `UPDATE memory_events SET previous_digest = ?
           WHERE workspace_id = ? AND sequence = 2`,
        )
        .run(digest('tampered historical predecessor'), WORKSPACE_ID);
      database.exec(trigger.sql);
    } finally {
      database.close();
    }

    expect(() =>
      inspectLegacyImpactLineageRepair({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        now: T4,
      }),
    ).toThrow(/journal chain break/u);
  });

  it('rejects a partial relationship set instead of guessing the other two', () => {
    const fixture = createLegacyPair();
    insertRawEdge(fixture.databasePath, fixture.expectedEdges[0]!);
    appendV4Checkpoint(fixture.databasePath, fixture.anchorPath);

    expect(() =>
      inspectLegacyImpactLineageRepair({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        now: T4,
      }),
    ).toThrow(/relationship set is partial \(1\/3\)/u);
  });

  it.each([
    {
      label: 'deterministic edge ID drift',
      mutate: (edge: ImpactEdge): ImpactEdge => ({
        ...edge,
        impactEdgeId: id('ime', 900),
      }),
    },
    {
      label: 'edge detail drift',
      mutate: (edge: ImpactEdge): ImpactEdge => ({
        ...edge,
        detail: 'a vague reconstructed relationship',
      }),
    },
    {
      label: 'source proposal identity drift',
      mutate: (edge: ImpactEdge): ImpactEdge => ({
        ...edge,
        proposalId: id('prp', 901),
      }),
    },
  ])('rejects $label on an otherwise matching relationship', ({ mutate }) => {
    const fixture = createLegacyPair();
    insertRawEdge(fixture.databasePath, mutate(fixture.expectedEdges[0]!));
    appendV4Checkpoint(fixture.databasePath, fixture.anchorPath);

    expect(() =>
      inspectLegacyImpactLineageRepair({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        now: T4,
      }),
    ).toThrow(/conflicts with a drifting edge/u);
  });

  it('rejects a simulation index that crosses the source Workspace', () => {
    const fixture = createLegacyPair();
    const database = new DatabaseSync(fixture.databasePath);
    try {
      const trigger = database
        .prepare(
          `SELECT sql FROM sqlite_schema
           WHERE type = 'trigger' AND name = 'simulation_records_no_update'`,
        )
        .get() as { sql: string };
      database.exec('DROP TRIGGER simulation_records_no_update');
      database
        .prepare(
          `UPDATE simulation_records SET workspace_id = ?
           WHERE simulation_sequence = 1`,
        )
        .run(id('wsp', 902));
      database.exec(trigger.sql);
    } finally {
      database.close();
    }

    expect(() =>
      inspectLegacyImpactLineageRepair({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        now: T4,
      }),
    ).toThrow(/simulation record 1 is inconsistent/u);
  });

  it('atomically appends the owner-bound repair receipt, three edges, and v4 checkpoint; rerun is zero-write', () => {
    const fixture = createLegacyPair();
    const inspection = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T4,
    });
    const confirmation = {
      confirmedBy: USER_ID,
      confirmedAt: T4,
      planSha256: inspection.plan.planSha256,
      presentationSha256: inspection.plan.presentationSha256,
      preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
      preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
      preRepairAnchorCheckpointDigest:
        inspection.plan.preRepairAnchorCheckpointDigest,
    } as const;

    const result = applyLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      plan: inspection.plan,
      confirmation,
      clock: () => T4,
    });

    expect(result).toMatchObject({
      disposition: 'applied',
      planSha256: inspection.plan.planSha256,
      confirmedBy: USER_ID,
      appendedImpactEdgeIds: fixture.expectedEdges.map(
        (edge) => edge.impactEdgeId,
      ),
      preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
      preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
      preRepairAnchorCheckpointDigest:
        inspection.plan.preRepairAnchorCheckpointDigest,
    });
    expect(result.postRepairAnchorCheckpointDigest).not.toBe(
      inspection.plan.preRepairAnchorCheckpointDigest,
    );

    const primary = new DatabaseSync(fixture.databasePath, { readOnly: true });
    const anchor = new DatabaseSync(fixture.anchorPath, { readOnly: true });
    try {
      expect(
        primary
          .prepare(
            `SELECT capability_id, principal_kind, principal_id, verdict,
                    outcome, receipt_format_version, execution_input_json
             FROM gate_receipts ORDER BY receipt_sequence DESC LIMIT 1`,
          )
          .get(),
      ).toMatchObject({
        capability_id: 'authority.legacy-impact-lineage.repair',
        principal_kind: 'human',
        principal_id: USER_ID,
        verdict: 'CONFIRM_REQUIRED',
        outcome: 'confirmed_executed',
        receipt_format_version: 2,
      });
      const execution = JSON.parse(
        (
          primary
            .prepare(
              `SELECT execution_input_json FROM gate_receipts
               ORDER BY receipt_sequence DESC LIMIT 1`,
            )
            .get() as { execution_input_json: string }
        ).execution_input_json,
      ) as Record<string, unknown>;
      expect(execution).toMatchObject({
        protocol: 'continuum.legacy-impact-lineage-repair.v1',
        version: 1,
        planSha256: inspection.plan.planSha256,
        confirmedBy: USER_ID,
        confirmedAt: T4,
        preRepairAnchorCheckpointDigest:
          inspection.plan.preRepairAnchorCheckpointDigest,
      });
      expect(execution['relationships']).toEqual(
        inspection.plan.relationships,
      );
      expect(
        (
          primary.prepare('SELECT COUNT(*) AS count FROM impact_edges').get() as {
            count: number;
          }
        ).count,
      ).toBe(3);
      const latest = anchor
        .prepare(
          `SELECT checkpoint_sequence, heads_json, heads_digest
           FROM anchor_checkpoints ORDER BY checkpoint_sequence DESC LIMIT 1`,
        )
        .get() as {
        checkpoint_sequence: number;
        heads_json: string;
        heads_digest: string;
      };
      expect(latest.checkpoint_sequence).toBe(
        result.postRepairAnchorCheckpointSequence,
      );
      expect(latest.heads_digest).toBe(
        result.postRepairAnchorCheckpointDigest,
      );
      expect(JSON.parse(latest.heads_json)).toMatchObject({ version: 4 });
    } finally {
      primary.close();
      anchor.close();
    }

    const beforeRerun = {
      primary: fileHash(fixture.databasePath),
      anchor: fileHash(fixture.anchorPath),
    };
    const rerun = applyLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      plan: inspection.plan,
      confirmation,
      clock: () => T4,
    });
    expect(rerun.disposition).toBe('already_applied');
    expect({
      primary: fileHash(fixture.databasePath),
      anchor: fileHash(fixture.anchorPath),
    }).toEqual(beforeRerun);
    const expiredRerun = applyLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      plan: inspection.plan,
      confirmation,
      clock: () => T_EXPIRED,
    });
    expect(expiredRerun.disposition).toBe('already_applied');
    expect({
      primary: fileHash(fixture.databasePath),
      anchor: fileHash(fixture.anchorPath),
    }).toEqual(beforeRerun);

    const reopened = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      clock: () => T4,
    });
    expect(reopened.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      journalTailAnchor: 'verified',
      impactEdgeCount: 3,
    });
    reopened.close();

    const migrated = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      allowSchemaMigration: true,
      clock: () => T4,
    });
    expect(migrated.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      journalTailAnchor: 'verified',
      schemaCapabilities: { mindsTaskAuthority: 'available_schema_14' },
      impactEdgeCount: 3,
    });
    migrated.close();
  });

  it('fails open-time authority when a re-anchored reserved repair receipt drifts semantically', () => {
    const fixture = createLegacyPair();
    const inspection = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T4,
    });
    applyLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      plan: inspection.plan,
      confirmation: {
        confirmedBy: USER_ID,
        confirmedAt: T4,
        planSha256: inspection.plan.planSha256,
        presentationSha256: inspection.plan.presentationSha256,
        preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
        preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
        preRepairAnchorCheckpointDigest:
          inspection.plan.preRepairAnchorCheckpointDigest,
      },
      clock: () => T4,
    });

    const database = new DatabaseSync(fixture.databasePath);
    try {
      const trigger = database
        .prepare(
          `SELECT sql FROM sqlite_schema
           WHERE type = 'trigger' AND name = 'gate_receipts_no_update'`,
        )
        .get() as { sql: string };
      const row = database
        .prepare(
          `SELECT receipt_sequence, receipt_json FROM gate_receipts
           WHERE capability_id = 'authority.legacy-impact-lineage.repair'`,
        )
        .get() as { receipt_sequence: number; receipt_json: string };
      const receipt = JSON.parse(row.receipt_json) as Record<string, JsonValue>;
      receipt['detail'] = 'vague legacy lineage repair assertion';
      const receiptJson = canonicalJson(receipt as JsonValue);
      database.exec('DROP TRIGGER gate_receipts_no_update');
      database
        .prepare(
          `UPDATE gate_receipts SET receipt_json = ?, receipt_digest = ?
           WHERE receipt_sequence = ?`,
        )
        .run(
          receiptJson,
          sha256CanonicalJson(receipt as JsonValue),
          row.receipt_sequence,
        );
      database.exec(trigger.sql);
    } finally {
      database.close();
    }
    appendV4Checkpoint(fixture.databasePath, fixture.anchorPath, false);

    const reopened = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      clock: () => T4,
    });
    expect(reopened.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
    });
    expect(reopened.status().issues.join('\n')).toMatch(
      /reserved repair receipt identity or detail drifted/u,
    );
    reopened.close();
  });

  it('fails open-time Anchor authority when the receipt-bound pre-repair checkpoint is absent', () => {
    const fixture = createLegacyPair();
    const inspection = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T4,
    });
    applyLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      plan: inspection.plan,
      confirmation: {
        confirmedBy: USER_ID,
        confirmedAt: T4,
        planSha256: inspection.plan.planSha256,
        presentationSha256: inspection.plan.presentationSha256,
        preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
        preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
        preRepairAnchorCheckpointDigest:
          inspection.plan.preRepairAnchorCheckpointDigest,
      },
      clock: () => T4,
    });

    // Disposable tamper fixture only: keep the current head valid while
    // removing the historical checkpoint the signed repair input cites.
    appendV4Checkpoint(fixture.databasePath, fixture.anchorPath);
    const reopened = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      clock: () => T4,
    });
    expect(reopened.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
      journalTailAnchor: 'failed',
    });
    expect(reopened.status().issues.join('\n')).toMatch(
      /reserved repair receipt does not bind an existing pre-repair checkpoint/u,
    );
    reopened.close();
  });

  it.each([
    'after_receipt',
    'after_first_edge',
    'after_edges',
    'after_anchor',
  ] as const)(
    'rolls back both files byte-for-byte on injected %s failure',
    (testOnlyFaultInjection) => {
      const fixture = createLegacyPair();
      const inspection = inspectLegacyImpactLineageRepair({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        now: T4,
      });
      const before = {
        primary: fileHash(fixture.databasePath),
        anchor: fileHash(fixture.anchorPath),
      };

      expect(() =>
        applyLegacyImpactLineageRepair({
          databasePath: fixture.databasePath,
          journalAnchorPath: fixture.anchorPath,
          plan: inspection.plan,
          confirmation: {
            confirmedBy: USER_ID,
            confirmedAt: T4,
            planSha256: inspection.plan.planSha256,
            presentationSha256: inspection.plan.presentationSha256,
            preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
            preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
            preRepairAnchorCheckpointDigest:
              inspection.plan.preRepairAnchorCheckpointDigest,
          },
          clock: () => T4,
          testOnlyFaultInjection,
        }),
      ).toThrow(/injected failure/u);
      expect({
        primary: fileHash(fixture.databasePath),
        anchor: fileHash(fixture.anchorPath),
      }).toEqual(before);
      expect(
        inspectLegacyImpactLineageRepair({
          databasePath: fixture.databasePath,
          journalAnchorPath: fixture.anchorPath,
          now: T4,
        }).classification,
      ).toBe('LEGACY_IMPACT_LINEAGE_UPGRADE_REQUIRED');
    },
  );

  it.each([
    {
      label: 'another human identity',
      confirmation: (inspection: ReturnType<typeof inspectLegacyImpactLineageRepair>) => ({
        confirmedBy: id('usr', 999),
        confirmedAt: T4,
        planSha256: inspection.plan.planSha256,
        presentationSha256: inspection.plan.presentationSha256,
        preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
        preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
        preRepairAnchorCheckpointDigest:
          inspection.plan.preRepairAnchorCheckpointDigest,
      }),
    },
    {
      label: 'another rendered presentation',
      confirmation: (inspection: ReturnType<typeof inspectLegacyImpactLineageRepair>) => ({
        confirmedBy: USER_ID,
        confirmedAt: T4,
        planSha256: inspection.plan.planSha256,
        presentationSha256: digest('different presentation'),
        preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
        preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
        preRepairAnchorCheckpointDigest:
          inspection.plan.preRepairAnchorCheckpointDigest,
      }),
    },
    {
      label: 'another pre-repair Anchor checkpoint',
      confirmation: (inspection: ReturnType<typeof inspectLegacyImpactLineageRepair>) => ({
        confirmedBy: USER_ID,
        confirmedAt: T4,
        planSha256: inspection.plan.planSha256,
        presentationSha256: inspection.plan.presentationSha256,
        preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
        preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
        preRepairAnchorCheckpointDigest: digest('different checkpoint'),
      }),
    },
  ])('rejects confirmation bound to $label with zero writes', ({ confirmation }) => {
    const fixture = createLegacyPair();
    const inspection = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T4,
    });
    const before = {
      primary: fileHash(fixture.databasePath),
      anchor: fileHash(fixture.anchorPath),
    };

    expect(() =>
      applyLegacyImpactLineageRepair({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        plan: inspection.plan,
        confirmation: confirmation(inspection),
        clock: () => T4,
      }),
    ).toThrow(/operator confirmation does not bind/u);
    expect({
      primary: fileHash(fixture.databasePath),
      anchor: fileHash(fixture.anchorPath),
    }).toEqual(before);
  });

  it('keeps the historical repair authority valid after a later Workspace operator rotation', () => {
    const fixture = createLegacyPair();
    const inspection = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T4,
    });
    applyLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      plan: inspection.plan,
      confirmation: {
        confirmedBy: USER_ID,
        confirmedAt: T4,
        planSha256: inspection.plan.planSha256,
        presentationSha256: inspection.plan.presentationSha256,
        preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
        preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
        preRepairAnchorCheckpointDigest:
          inspection.plan.preRepairAnchorCheckpointDigest,
      },
      clock: () => T4,
    });

    const rotated = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      clock: () => T5,
    });
    rotated.recordWorkspaceOperatorBinding({
      protocol: 'continuum.workspace-operator-binding.v1',
      bindingId: id('wob', 904),
      bindingVersion: 2,
      workspaceId: WORKSPACE_ID,
      operatorUserId: NEXT_USER_ID,
      supersedesBindingId: id('wob', 5),
      boundAt: T5,
      reason: 'fixture operator rotation after historical repair',
    });
    rotated.close();

    const afterRotation = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T5,
    });
    expect(afterRotation).toMatchObject({
      classification: 'LEGACY_IMPACT_LINEAGE_REPAIR_ALREADY_APPLIED',
      plan: { operatorUserId: USER_ID },
    });
    const reopened = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      clock: () => T5,
    });
    expect(reopened.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      impactEdgeCount: 3,
    });
    expect(reopened.getActiveWorkspaceOperatorBinding(WORKSPACE_ID)).toMatchObject({
      operatorUserId: NEXT_USER_ID,
      bindingVersion: 2,
    });
    reopened.close();
  });

  it('keeps the historical repair authority valid after ordinary later notes and simulations', () => {
    const fixture = createLegacyPair();
    const inspection = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T4,
    });
    applyLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      plan: inspection.plan,
      confirmation: {
        confirmedBy: USER_ID,
        confirmedAt: T4,
        planSha256: inspection.plan.planSha256,
        presentationSha256: inspection.plan.presentationSha256,
        preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
        preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
        preRepairAnchorCheckpointDigest:
          inspection.plan.preRepairAnchorCheckpointDigest,
      },
      clock: () => T4,
    });

    // The database is now repaired and in ordinary daily use: two more notes
    // and one more Continue Work simulation, all through the product's own
    // store path. None of this touches the repaired legacy lineage.
    const used = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      clock: () => T5,
    });
    expect(used.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
    });
    captureNoteAfterRepair(used, 60, T5);
    captureNoteAfterRepair(used, 80, T5);
    simulateAfterRepair(used, 70, id('mem', 7), T5);
    used.close();

    const reopened = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      clock: () => T5,
    });
    expect(reopened.status().issues).toEqual([]);
    expect(reopened.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      impactEdgeCount: 6,
    });
    reopened.close();

    expect(
      inspectLegacyImpactLineageRepair({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        now: T5,
      }),
    ).toMatchObject({
      classification: 'LEGACY_IMPACT_LINEAGE_REPAIR_ALREADY_APPLIED',
      plan: { planSha256: inspection.plan.planSha256 },
    });
  });

  it('binds the reserved receipt to the Anchor checkpoint that recorded its bytes', () => {
    // The verifier reads its subjects out of the reserved receipt, so those
    // bytes must not be self-attested. Every digest column in the row is
    // recomputed from that same row, and once a later receipt lands the
    // Anchor's {rows, tailDigest} pair stops covering it — the repair's own
    // post-repair checkpoint is the only external record of the exact bytes.
    const applied = (): {
      readonly databasePath: string;
      readonly anchorPath: string;
      readonly postSequence: number;
    } => {
      const fixture = createLegacyPair();
      const inspection = inspectLegacyImpactLineageRepair({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        now: T4,
      });
      applyLegacyImpactLineageRepair({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        plan: inspection.plan,
        confirmation: {
          confirmedBy: USER_ID,
          confirmedAt: T4,
          planSha256: inspection.plan.planSha256,
          presentationSha256: inspection.plan.presentationSha256,
          preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
          preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
          preRepairAnchorCheckpointDigest:
            inspection.plan.preRepairAnchorCheckpointDigest,
        },
        clock: () => T4,
      });
      // Ordinary use afterwards, so the receipt is no longer the journal tail
      // and the Anchor's tail digest no longer covers it.
      const used = ContinuumSQLiteStore.open({
        databasePath: fixture.databasePath,
        journalAnchorPath: fixture.anchorPath,
        clock: () => T5,
      });
      captureNoteAfterRepair(used, 120, T5);
      used.close();
      return {
        databasePath: fixture.databasePath,
        anchorPath: fixture.anchorPath,
        postSequence: inspection.plan.preRepairAnchorCheckpointSequence + 1,
      };
    };

    const missing = applied();
    tamperAnchorCheckpoint(missing.anchorPath, missing.postSequence, () => null);
    const withoutCheckpoint = ContinuumSQLiteStore.open({
      databasePath: missing.databasePath,
      journalAnchorPath: missing.anchorPath,
      clock: () => T5,
    });
    expect(withoutCheckpoint.status()).toMatchObject({
      mode: 'READ_ONLY_INTEGRITY_FAILURE',
      authorityIntegrity: 'failed',
    });
    expect(withoutCheckpoint.status().issues.join('\n')).toMatch(
      /no post-repair Anchor checkpoint/u,
    );
    withoutCheckpoint.close();

    const rewritten = applied();
    tamperAnchorCheckpoint(
      rewritten.anchorPath,
      rewritten.postSequence,
      (headsJson) => {
        // Exactly what a rewritten receipt row would look like from the
        // Anchor's side: the recorded tail digest no longer matches the row.
        const heads = JSON.parse(headsJson) as {
          journals: { journal: string; tailDigest: string }[];
        };
        for (const entry of heads.journals) {
          if (entry.journal === 'gate_receipts') {
            entry.tailDigest = `sha256:${'0'.repeat(64)}`;
          }
        }
        return JSON.stringify(heads);
      },
    );
    const drifted = ContinuumSQLiteStore.open({
      databasePath: rewritten.databasePath,
      journalAnchorPath: rewritten.anchorPath,
      clock: () => T5,
    });
    expect(drifted.status().issues.join('\n')).toMatch(
      /do not match the Anchor checkpoint that recorded them/u,
    );
    drifted.close();
  });

  it('reopens repaired lineage when the cited memory was active then but is retracted now', () => {
    const fixture = createLegacyPair({ retractAfterSimulations: true });
    const inspection = inspectLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      now: T4,
    });
    applyLegacyImpactLineageRepair({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      plan: inspection.plan,
      confirmation: {
        confirmedBy: USER_ID,
        confirmedAt: T4,
        planSha256: inspection.plan.planSha256,
        presentationSha256: inspection.plan.presentationSha256,
        preRepairPrimarySha256: inspection.plan.preRepairPrimarySha256,
        preRepairAnchorSha256: inspection.plan.preRepairAnchorSha256,
        preRepairAnchorCheckpointDigest:
          inspection.plan.preRepairAnchorCheckpointDigest,
      },
      clock: () => T4,
    });

    const reopened = ContinuumSQLiteStore.open({
      databasePath: fixture.databasePath,
      journalAnchorPath: fixture.anchorPath,
      clock: () => T4,
    });
    expect(reopened.status()).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      impactEdgeCount: 3,
    });
    reopened.close();
  });
});
