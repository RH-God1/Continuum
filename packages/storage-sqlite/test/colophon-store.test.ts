import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it } from 'vitest';

import {
  COLOPHON_CONTEXT_MINIMIZATION_METHOD,
  COLOPHON_OBSERVED_LINEAGE_CLAIM,
  type ColophonLineageEventDraft,
  type ExecutionReceipt,
  type PolicyDecision,
  type ProposalEnvelope,
} from '@continuum/contracts';
import { colophonArtifactContentSha256 } from '@continuum/colophon';
import {
  GENESIS_DIGEST,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';

import {
  CONTINUUM_SQLITE_SCHEMA_VERSION,
  ContinuumSQLiteStore,
} from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });
const CANONICAL_TASK_TEMP_ROOT = realpathSync(TASK_TEMP_ROOT);
const directories: string[] = [];
const stores: ContinuumSQLiteStore[] = [];

const taskDirectory = (label: string): string => {
  const directory = realpathSync(
    mkdtempSync(join(CANONICAL_TASK_TEMP_ROOT, `colophon-${label}-`)),
  );
  directories.push(directory);
  return directory;
};

const openStore = (
  databasePath: string,
  options: {
    journalAnchorPath?: string;
    allowJournalAnchorBootstrap?: boolean;
    allowSchemaMigration?: boolean;
    inspectOnly?: boolean;
  } = {},
): ContinuumSQLiteStore => {
  const store = ContinuumSQLiteStore.open({ databasePath, ...options });
  stores.push(store);
  return store;
};

afterEach(() => {
  for (const store of stores.splice(0)) {
    try {
      store.close();
    } catch {
      // A test may already have closed the handle before raw inspection.
    }
  }
  for (const directory of directories.splice(0)) {
    if (!directory.startsWith(`${CANONICAL_TASK_TEMP_ROOT}/colophon-`)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

let idCounter = 0;
const freshUuid = (): string => {
  idCounter += 1;
  return `00000000-0000-4000-8000-${idCounter
    .toString(16)
    .padStart(12, '0')}`;
};
const freshId = (prefix: string): string => `${prefix}_${freshUuid()}`;

const OWNER = 'usr_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const T0 = '2026-08-10T01:00:00.000Z';
const T1 = '2026-08-10T01:00:01.000Z';
const T2 = '2026-08-10T01:00:02.000Z';
const T3 = '2026-08-10T01:00:03.000Z';

const createdDraft = (input: {
  workspaceId: string;
  projectId: string;
  proposalId: string;
  eventId?: string;
  title?: string;
}): ColophonLineageEventDraft => {
  const content = `# ${input.title ?? 'Afterlight'}\nA traceable creative brief.`;
  return {
    protocol: 'continuum.colophon-lineage-event.v1',
    eventId: input.eventId ?? freshId('evt'),
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    proposalId: input.proposalId,
    actor: { kind: 'human', principalId: OWNER },
    body: {
      kind: 'created',
      project: {
        protocol: 'continuum.colophon-project.v1',
        projectId: input.projectId,
        workspaceId: input.workspaceId,
        title: input.title ?? 'Afterlight',
        brief: 'Two persistent Minds build one creator-directed artifact.',
        creatorUserId: OWNER,
        claimStandard: COLOPHON_OBSERVED_LINEAGE_CLAIM,
        contextMinimizationMethod: COLOPHON_CONTEXT_MINIMIZATION_METHOD,
        legalAuthorshipCertified: false,
        createdAt: T2,
      },
      initialArtifact: {
        protocol: 'continuum.colophon-artifact.v1',
        artifactId: freshId('art'),
        projectId: input.projectId,
        workspaceId: input.workspaceId,
        version: 1,
        title: 'Creator brief',
        mediaType: 'text/markdown',
        content,
        contentSha256: colophonArtifactContentSha256(content),
        createdBy: { kind: 'human', userId: OWNER },
        createdAt: T2,
      },
    },
    occurredAt: T2,
  };
};

const gateBundle = (
  store: ContinuumSQLiteStore,
  input: {
    workspaceId: string;
    proposalId: string;
    capabilityId: string;
    eventIds: readonly string[];
    executionInput?: JsonValue;
  },
): {
  proposal: ProposalEnvelope;
  decision: PolicyDecision;
  receipt: ExecutionReceipt;
  executionInput: JsonValue;
} => {
  const executionInput = input.executionInput ?? {
    kind: input.capabilityId,
    proposalId: input.proposalId,
  };
  const head = store.getWorkspaceJournalHead(input.workspaceId);
  const cursor = { workspaceId: input.workspaceId, ...head };
  const proposal: ProposalEnvelope = {
    protocol: 'continuum.proposal.v1',
    proposalId: input.proposalId,
    requestId: freshId('req'),
    workspaceId: input.workspaceId,
    capabilityId: input.capabilityId,
    principal: {
      protocol: 'continuum.principal-binding.v1',
      principalId: OWNER,
      kind: 'human',
      displayName: 'Creator',
      workspaceId: input.workspaceId,
      mindId: null,
      ruleId: null,
      ruleVersion: null,
    },
    inputSha256: sha256CanonicalJson(executionInput),
    evidenceMemoryIds: [],
    evidenceSourceIds: [],
    evidenceTaint: 'user_authored',
    basedOnProjectionCursor: cursor,
    sliceSha256: sha256CanonicalJson({
      capabilityId: input.capabilityId,
      projectHead: GENESIS_DIGEST,
    }),
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    createdAt: T0,
  };
  const decision: PolicyDecision = {
    protocol: 'continuum.policy-decision.v1',
    decisionId: freshId('pdc'),
    proposalId: input.proposalId,
    proposalSha256: sha256CanonicalJson(proposal),
    verdict: 'CONFIRM_REQUIRED',
    axes: {
      effectDomain: 'lineage_authority',
      reversibility: 'compensable',
      requiredApprover: 'owner_human',
    },
    evidenceTaint: 'user_authored',
    reasons: ['Colophon authority requires creator confirmation.'],
    obligations: {
      decisionTtlMs: 900_000,
      rateLimitPerDay: null,
      notifyOwner: false,
      requireRenderedContextHash: true,
    },
    policyContext: {
      sliceSha256: sha256CanonicalJson({ constraints: [] }),
      appliedConstraintIds: [],
      delegationGrantId: null,
    },
    policyVersion: 'continuum.policy.v1',
    decidedAt: T1,
    expiresAt: '2026-08-10T01:15:01.000Z',
  };
  const receipt: ExecutionReceipt = {
    protocol: 'continuum.execution-receipt.v1',
    proposalId: input.proposalId,
    decisionId: decision.decisionId,
    outcome: 'confirmed_executed',
    executionInputSha256: proposal.inputSha256,
    cursorAtExecution: cursor,
    renderedContextSha256: sha256CanonicalJson({
      capabilityId: input.capabilityId,
      eventIds: input.eventIds,
    }),
    eventIds: [...input.eventIds],
    detail: 'Colophon lineage transition committed locally.',
    completedAt: T3,
  };
  return { proposal, decision, receipt, executionInput };
};

const commitCreated = (
  store: ContinuumSQLiteStore,
  workspaceId: string,
  projectId = freshId('clp'),
  title?: string,
) => {
  const proposalId = freshId('prp');
  const draft = createdDraft({
    workspaceId,
    projectId,
    proposalId,
    ...(title === undefined ? {} : { title }),
  });
  const gate = gateBundle(store, {
    workspaceId,
    proposalId,
    capabilityId: 'colophon.project.create',
    eventIds: [draft.eventId],
  });
  return store.commitColophonLineageWithGateReceipt({
    events: [draft],
    ...gate,
  });
};

describe('SQLite Colophon lineage authority', () => {
  it('atomically commits, anchors, replays, rebuilds, and reopens one project', () => {
    const root = taskDirectory('anchor');
    const dataDirectory = join(root, 'data');
    const anchorDirectory = join(root, 'anchor');
    mkdirSync(dataDirectory);
    mkdirSync(anchorDirectory);
    const databasePath = join(dataDirectory, 'continuum.sqlite');
    const journalAnchorPath = join(anchorDirectory, 'journal-anchor.sqlite');
    const workspaceId = freshId('wsp');
    const projectId = freshId('clp');
    const store = openStore(databasePath, {
      journalAnchorPath,
      allowJournalAnchorBootstrap: true,
    });

    const committed = commitCreated(store, workspaceId, projectId);
    expect(committed.events).toHaveLength(1);
    expect(committed.projection.state).toBe('active');
    expect(store.status()).toMatchObject({
      authorityIntegrity: 'verified',
      colophonLineageEventCount: 1,
      journalTailAnchor: 'verified',
    });
    const headBeforeRebuild = committed.projection.lineageHeadDigest;
    store.rebuildProjections();
    expect(
      store.getColophonProject(workspaceId, projectId)?.lineageHeadDigest,
    ).toBe(headBeforeRebuild);
    store.close();

    const reopened = openStore(databasePath, { journalAnchorPath });
    expect(reopened.status()).toMatchObject({
      authorityIntegrity: 'verified',
      colophonLineageEventCount: 1,
      journalTailAnchor: 'verified',
    });
    expect(reopened.readColophonLineageEvents(workspaceId, projectId)).toHaveLength(
      1,
    );
    expect(reopened.getColophonProject(workspaceId, projectId)?.project.title).toBe(
      'Afterlight',
    );
  });

  it('fails atomically when the Gate receipt does not bind the exact event list', () => {
    const root = taskDirectory('receipt');
    const databasePath = join(root, 'continuum.sqlite');
    const store = openStore(databasePath);
    const workspaceId = freshId('wsp');
    const projectId = freshId('clp');
    const proposalId = freshId('prp');
    const draft = createdDraft({ workspaceId, projectId, proposalId });
    const gate = gateBundle(store, {
      workspaceId,
      proposalId,
      capabilityId: 'colophon.project.create',
      eventIds: [freshId('evt')],
    });

    expect(() =>
      store.commitColophonLineageWithGateReceipt({ events: [draft], ...gate }),
    ).toThrow(/exact ordered event batch/u);
    expect(store.listColophonProjects(workspaceId)).toHaveLength(0);
    expect(store.status()).toMatchObject({
      colophonLineageEventCount: 0,
      gateReceiptCount: 0,
    });
  });

  it('fails closed when one Colophon authority batch has two successful receipts', () => {
    const root = taskDirectory('duplicate-receipt');
    const databasePath = join(root, 'continuum.sqlite');
    const workspaceId = freshId('wsp');
    const store = openStore(databasePath);
    const committed = commitCreated(store, workspaceId);
    store.close();

    const raw = new DatabaseSync(databasePath);
    raw.prepare(
      `INSERT INTO gate_receipts (
         receipt_sequence, proposal_id, request_id, workspace_id,
         capability_id, principal_kind, principal_id, verdict, outcome,
         receipt_format_version, execution_input_json, execution_input_digest,
         proposal_json, proposal_digest, decision_json, decision_digest,
         receipt_json, receipt_digest, created_at
       )
       SELECT receipt_sequence + 1, proposal_id, request_id, workspace_id,
              capability_id, principal_kind, principal_id, verdict, outcome,
              receipt_format_version, execution_input_json, execution_input_digest,
              proposal_json, proposal_digest, decision_json, decision_digest,
              receipt_json, receipt_digest, created_at
       FROM gate_receipts WHERE proposal_id = ?`,
    ).run(committed.events[0]!.proposalId);
    raw.close();

    const reopened = openStore(databasePath);
    expect(reopened.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(reopened.status().issues.join('\n')).toMatch(
      /does not have exactly one successful colophon\.project\.create receipt/u,
    );
  });

  it('keeps identical project IDs isolated by Workspace', () => {
    const root = taskDirectory('workspace');
    const databasePath = join(root, 'continuum.sqlite');
    const store = openStore(databasePath);
    const projectId = freshId('clp');
    const firstWorkspace = freshId('wsp');
    const secondWorkspace = freshId('wsp');

    commitCreated(store, firstWorkspace, projectId, 'Workspace One');
    commitCreated(store, secondWorkspace, projectId, 'Workspace Two');

    expect(store.listColophonProjects(firstWorkspace)).toHaveLength(1);
    expect(store.listColophonProjects(secondWorkspace)).toHaveLength(1);
    expect(store.getColophonProject(firstWorkspace, projectId)?.project.title).toBe(
      'Workspace One',
    );
    expect(store.getColophonProject(secondWorkspace, projectId)?.project.title).toBe(
      'Workspace Two',
    );
  });

  it('enforces append-only triggers and fails closed on projection drift', () => {
    const root = taskDirectory('tamper');
    const databasePath = join(root, 'continuum.sqlite');
    const workspaceId = freshId('wsp');
    const projectId = freshId('clp');
    const store = openStore(databasePath);
    commitCreated(store, workspaceId, projectId);
    store.close();

    const raw = new DatabaseSync(databasePath);
    expect(() =>
      raw.exec(
        `UPDATE colophon_lineage_events SET event_kind = 'published'`,
      ),
    ).toThrow(/append-only/u);
    expect(() => raw.exec('DELETE FROM colophon_lineage_events')).toThrow(
      /append-only/u,
    );
    raw.exec(
      `UPDATE colophon_projects
       SET projection_json = json_set(
         projection_json, '$.project.title', 'Forged projection'
       )`,
    );
    raw.close();

    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('failed');
    expect(reopened.status().issues.join('\n')).toMatch(
      /Colophon project projection .* diverges from replay/u,
    );
  });

  it('detects a forged lineage digest even if an attacker removed the SQL trigger', () => {
    const root = taskDirectory('chain');
    const databasePath = join(root, 'continuum.sqlite');
    const workspaceId = freshId('wsp');
    const store = openStore(databasePath);
    commitCreated(store, workspaceId);
    store.close();

    const raw = new DatabaseSync(databasePath);
    raw.exec('DROP TRIGGER colophon_lineage_events_no_update');
    raw.exec(
      `UPDATE colophon_lineage_events
       SET digest = '${sha256CanonicalJson('forged')}'`,
    );
    raw.close();

    const reopened = openStore(databasePath);
    expect(reopened.status().authorityIntegrity).toBe('failed');
    expect(reopened.status().issues.join('\n')).toMatch(
      /Colophon lineage event .* index mismatch/u,
    );
  });

  it('inspects schema v9 without mutation, then migrates additively to v11', () => {
    const root = taskDirectory('migration');
    const databasePath = join(root, 'continuum.sqlite');
    const created = openStore(databasePath);
    created.close();

    const downgrade = new DatabaseSync(databasePath);
    const instanceBefore = downgrade
      .prepare('SELECT instance_id FROM continuum_instance WHERE singleton = 1')
      .get() as { instance_id: string };
    downgrade.exec('DROP TABLE colophon_projects');
    downgrade.exec('DROP TABLE colophon_lineage_events');
    downgrade.exec('DROP TABLE colophon_seal_verifications');
    downgrade.exec('PRAGMA user_version = 9');
    downgrade.close();

    const inspection = openStore(databasePath, { inspectOnly: true });
    expect(inspection.inspectedSchemaVersion).toBe(9);
    expect(inspection.status()).toMatchObject({
      mode: 'INSPECTION',
      authorityIntegrity: 'verified',
      colophonLineageEventCount: 0,
    });
    inspection.close();

    const migrated = openStore(databasePath, { allowSchemaMigration: true });
    expect(migrated.status().authorityIntegrity).toBe('verified');
    migrated.close();
    const verification = new DatabaseSync(databasePath, { readOnly: true });
    const version = verification.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    const instanceAfter = verification
      .prepare('SELECT instance_id FROM continuum_instance WHERE singleton = 1')
      .get() as { instance_id: string };
    const tables = verification
      .prepare(
        `SELECT name FROM sqlite_schema
         WHERE type = 'table' AND name GLOB 'colophon_*' ORDER BY name`,
      )
      .all() as { name: string }[];
    verification.close();
    expect(version.user_version).toBe(CONTINUUM_SQLITE_SCHEMA_VERSION);
    expect(instanceAfter.instance_id).toBe(instanceBefore.instance_id);
    expect(tables.map((row) => row.name)).toEqual([
      'colophon_lineage_events',
      'colophon_projects',
      'colophon_seal_verifications',
    ]);
  });

  it('preserves v10 Colophon authority while adding the v11 Seal journal', () => {
    const root = taskDirectory('v10-to-v11');
    const databasePath = join(root, 'continuum.sqlite');
    const workspaceId = freshId('wsp');
    const created = openStore(databasePath);
    commitCreated(created, workspaceId);
    created.close();

    const downgrade = new DatabaseSync(databasePath);
    const authorityBefore = downgrade
      .prepare(
        `SELECT event_json, digest FROM colophon_lineage_events
         ORDER BY lineage_sequence`,
      )
      .all();
    const projectionBefore = downgrade
      .prepare(
        `SELECT projection_json, head_digest FROM colophon_projects
         ORDER BY workspace_id, project_id`,
      )
      .all();
    downgrade.exec('DROP TABLE colophon_seal_verifications');
    downgrade.exec('PRAGMA user_version = 10');
    downgrade.close();

    const inspection = openStore(databasePath, { inspectOnly: true });
    expect(inspection.inspectedSchemaVersion).toBe(10);
    expect(inspection.status()).toMatchObject({
      mode: 'INSPECTION',
      authorityIntegrity: 'verified',
      colophonLineageEventCount: 1,
      colophonSealVerificationCount: 0,
    });
    inspection.close();

    const migrated = openStore(databasePath, { allowSchemaMigration: true });
    expect(migrated.status()).toMatchObject({
      authorityIntegrity: 'verified',
      colophonLineageEventCount: 1,
      colophonSealVerificationCount: 0,
    });
    migrated.close();

    const verification = new DatabaseSync(databasePath, { readOnly: true });
    expect(verification.prepare('PRAGMA user_version').get()).toEqual({
      user_version: CONTINUUM_SQLITE_SCHEMA_VERSION,
    });
    expect(
      verification
        .prepare(
          `SELECT event_json, digest FROM colophon_lineage_events
           ORDER BY lineage_sequence`,
        )
        .all(),
    ).toEqual(authorityBefore);
    expect(
      verification
        .prepare(
          `SELECT projection_json, head_digest FROM colophon_projects
           ORDER BY workspace_id, project_id`,
        )
        .all(),
    ).toEqual(projectionBefore);
    expect(
      verification
        .prepare(
          `SELECT name FROM sqlite_schema
           WHERE type = 'table' AND name = 'colophon_seal_verifications'`,
        )
        .get(),
    ).toEqual({ name: 'colophon_seal_verifications' });
    verification.close();
  });
});
