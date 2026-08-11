import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  PersonalTrustLensContextSchema,
  PersonalTrustLensExplanationRecordSchema,
  PersonalTrustLensExplanationSchema,
} from '@continuum/contracts';
import { sha256CanonicalJson, sha256Utf8 } from '@continuum/memory-kernel';

import { ContinuumSQLiteStore } from '../src/index.js';

const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });
const CANONICAL_TASK_TEMP_ROOT = realpathSync(TASK_TEMP_ROOT);
const directories: string[] = [];
const stores: ContinuumSQLiteStore[] = [];

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const directory of directories.splice(0)) {
    if (!directory.startsWith(`${CANONICAL_TASK_TEMP_ROOT}/trust-lens-store-`)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(seed).padStart(12, '0')}`;
const digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const REQUEST_ID = prefixedId('req', 2);
const INTERACTION_ID = prefixedId('min', 3);
const EXPLANATION_ID = prefixedId('tle', 4);
const T0 = '2026-08-08T13:00:00.000Z';
const ALIAS = 'ctm-00000000000000000000-explanation';

const fixture = () => {
  const context = PersonalTrustLensContextSchema.parse({
    protocol: 'continuum.personal-trust-lens-context.v1',
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID,
    question: 'Is this a fit?',
    reportSha256: digest('report'),
    candidate: {
      kind: 'skill',
      id: 'research-assistant',
      name: 'Research Assistant',
      provider: 'Minds',
      version: null,
      observableSurfaceFingerprint: digest('candidate'),
    },
    evidenceCompleteness: 'limited',
    assessment: {
      label: 'INDETERMINATE',
      summary: 'The catalog does not expose a complete tool surface.',
    },
    capabilityExposure: [
      'read',
      'write',
      'delete',
      'communicate',
      'financial',
      'authority',
    ].map((dimension) => ({
      dimension,
      level: 'unknown',
      basis: 'unknown',
      summary: `${dimension} remains unknown`,
      evidenceIds: ['ev.unknown.1'],
    })),
    blastRadius: [],
    signals: [],
    evidence: {
      observed: [],
      inferred: [],
      unknown: [
        {
          id: 'ev.unknown.1',
          kind: 'unknown',
          statement: 'Tool metadata is not exposed.',
          sourceField: 'tools',
          toolName: null,
        },
      ],
    },
    approvedContext: [],
    preparedAt: T0,
  });
  const explanation = PersonalTrustLensExplanationSchema.parse({
    protocol: 'continuum.personal-trust-lens-explanation.v1',
    candidateId: context.candidate.id,
    candidateFingerprint: context.candidate.observableSurfaceFingerprint,
    summary: 'More catalog evidence is needed before making a fit judgment.',
    fit: 'insufficient_context',
    recommendation: 'need_more_information',
    benefits: [],
    concerns: [],
    conditions: [],
    unknowns: [
      {
        text: 'The effective tool surface is unknown.',
        evidenceIds: ['ev.unknown.1'],
        contextIds: [],
      },
    ],
    uncertainty: 'high',
    boundary: PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  });
  const requestSha256 = digest('request');
  const replySha256 = digest('reply');
  const replyFingerprint = digest('reply-fingerprint');
  const invocationReceipt = {
    protocol: 'continuum.minds-invocation-receipt.v1' as const,
    interactionId: INTERACTION_ID,
    task: 'explanation' as const,
    alias: ALIAS,
    requestSha256,
    replySha256,
    replyFingerprint,
    deliveryPath: 'wait_for_reply' as const,
    historyFingerprintBefore: null,
    cognitionBalanceBefore: 30,
    completedAt: T0,
  };
  const record = PersonalTrustLensExplanationRecordSchema.parse({
    protocol: 'continuum.personal-trust-lens-record.v1',
    context,
    explanation,
    invocationReceipt,
    receipt: {
      protocol: 'continuum.personal-trust-lens-receipt.v1',
      explanationId: EXPLANATION_ID,
      requestId: REQUEST_ID,
      workspaceId: WORKSPACE_ID,
      candidateKind: context.candidate.kind,
      candidateId: context.candidate.id,
      candidateFingerprint: context.candidate.observableSurfaceFingerprint,
      reportSha256: context.reportSha256,
      contextSha256: sha256CanonicalJson(context as never),
      explanationSha256: sha256CanonicalJson(explanation as never),
      interactionId: INTERACTION_ID,
      replyFingerprint,
      createdAt: T0,
    },
  });
  const completedAudit = {
    protocol: 'continuum.minds-audit.v1' as const,
    interactionId: INTERACTION_ID,
    phase: 'COMPLETED' as const,
    task: 'explanation' as const,
    workspaceId: WORKSPACE_ID,
    alias: ALIAS,
    requestSha256,
    replySha256,
    replyFingerprint,
    deliveryPath: 'wait_for_reply' as const,
    cognitionBalanceBefore: 30,
    errorCode: null,
    occurredAt: T0,
  };
  return { record, completedAudit };
};

describe('SQLite Personal Trust Lens authority journal', () => {
  it('commits the COMPLETED audit and explanation atomically, replays, and survives reopen', () => {
    const directory = mkdtempSync(
      join(CANONICAL_TASK_TEMP_ROOT, 'trust-lens-store-'),
    );
    directories.push(directory);
    const databasePath = join(directory, 'continuum.sqlite');
    const store = ContinuumSQLiteStore.open({ databasePath });
    stores.push(store);
    const { record, completedAudit } = fixture();

    expect(() =>
      store.appendMindsAuditRecord({
        interactionId: INTERACTION_ID,
        phase: 'COMPLETED',
        task: 'explanation',
        workspaceId: WORKSPACE_ID,
        replyFingerprint: record.receipt.replyFingerprint,
        createdAt: T0,
        record: completedAudit,
      }),
    ).toThrow(/atomically with its Trust Lens record/u);
    expect(store.status().mindsAuditCount).toBe(0);

    expect(() =>
      store.commitPersonalTrustLensExplanation({
        audit: {
          interactionId: INTERACTION_ID,
          phase: 'COMPLETED',
          task: 'explanation',
          workspaceId: WORKSPACE_ID,
          replyFingerprint: record.receipt.replyFingerprint,
          createdAt: T0,
          record: { ...completedAudit, replySha256: digest('wrong') },
        },
        record,
      }),
    ).toThrow(/do not match/u);
    expect(store.status().mindsAuditCount).toBe(0);
    expect(store.status().trustLensExplanationCount).toBe(0);

    const committed = store.commitPersonalTrustLensExplanation({
      audit: {
        interactionId: INTERACTION_ID,
        phase: 'COMPLETED',
        task: 'explanation',
        workspaceId: WORKSPACE_ID,
        replyFingerprint: record.receipt.replyFingerprint,
        createdAt: T0,
        record: completedAudit,
      },
      record,
    });
    expect(committed.disposition).toBe('committed');
    expect(store.status().mindsAuditCount).toBe(1);
    expect(store.status().trustLensExplanationCount).toBe(1);
    expect(
      store.commitPersonalTrustLensExplanation({
        audit: {
          interactionId: INTERACTION_ID,
          phase: 'COMPLETED',
          task: 'explanation',
          workspaceId: WORKSPACE_ID,
          replyFingerprint: record.receipt.replyFingerprint,
          createdAt: T0,
          record: completedAudit,
        },
        record,
      }).disposition,
    ).toBe('already_committed');
    expect(store.status().mindsAuditCount).toBe(1);

    store.close();
    stores.splice(stores.indexOf(store), 1);
    const reopened = ContinuumSQLiteStore.open({ databasePath });
    stores.push(reopened);
    expect(reopened.status().authorityIntegrity).toBe('verified');
    expect(reopened.listPersonalTrustLensExplanations(WORKSPACE_ID)).toHaveLength(1);
    expect(
      reopened.getPersonalTrustLensExplanationByRequestId(
        WORKSPACE_ID,
        REQUEST_ID,
      )?.record.receipt.explanationId,
    ).toBe(EXPLANATION_ID);
  });
});
