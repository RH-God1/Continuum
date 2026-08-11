import { describe, expect, it } from 'vitest';

import {
  assertStoredSealVerificationIntegrity,
  assertVerifierReportIntegrity,
  canonicalObjectDigest,
  createStoredSealVerification,
  sealTrustStoreDigest,
  verifySealBundle,
} from '../src/index.js';
import {
  createCompleteFixture,
  createNonEquivocationFixture,
} from './fixture.js';

describe('decision transcript and stored verification integrity', () => {
  const recomputeVerificationId = (
    record: ReturnType<typeof createStoredSealVerification>,
  ): string => {
    const identityDigest = canonicalObjectDigest(
      'continuum.colophon-seal.verification-id.v2',
      {
        workspace_id: record.workspace_id,
        project_id: record.project_id,
        bundle_digest: record.bundle_digest,
        trust_store_digest: record.trust_store_digest,
        expected_audience: record.verification_context.expected_audience,
        expected_purpose: record.verification_context.expected_purpose,
        expected_nonce: record.verification_context.expected_nonce,
        verified_at: record.verification_context.verified_at,
        non_equivocation_input:
          record.verification_context.non_equivocation_input,
      },
    );
    return `csv-${identityDigest.slice('sha256:'.length)}`;
  };

  it('binds every verifier report field into the decision transcript digest', () => {
    const fixture = createCompleteFixture();
    const report = verifySealBundle(
      fixture.bundle,
      fixture.trustStore,
      fixture.context,
    );

    expect(assertVerifierReportIntegrity(report)).toEqual(report);

    const changedStatement = structuredClone(report);
    changedStatement.statement = 'A forged success statement.';
    expect(() => assertVerifierReportIntegrity(changedStatement)).toThrow(
      /VERIFIER_DECISION_TRANSCRIPT_DIGEST_MISMATCH/u,
    );

    const changedGate = structuredClone(report);
    changedGate.production_gates[0]!.eligible = true;
    expect(() => assertVerifierReportIntegrity(changedGate)).toThrow();
  });

  it('binds the separately supplied non-equivocation evidence into the stored record', () => {
    const fixture = createNonEquivocationFixture({ includeMonitor: true });
    const stored = createStoredSealVerification({
      authorityEventId: 'evt-seal-authority-1',
      proposalId: 'proposal-seal-1',
      workspaceId: 'workspace-1',
      projectId: 'project-1',
      bundle: fixture.bundle,
      trustStore: fixture.trustStore,
      context: fixture.context,
      importedBy: 'principal-owner-1',
      preparedAt: '2026-08-10T12:21:00.000Z',
    });

    expect(stored.report.non_equivocation.level).toBe(
      'N3_independently_monitored',
    );
    expect(stored.trust_store).toEqual(fixture.trustStore);
    expect(JSON.stringify(stored)).not.toMatch(/private[_-]?key/iu);
    expect(assertStoredSealVerificationIntegrity(stored)).toEqual(stored);

    const changedReport = structuredClone(stored);
    (
      changedReport.report as unknown as {
        production_security_approval: boolean;
      }
    ).production_security_approval = true;
    expect(() => assertStoredSealVerificationIntegrity(changedReport)).toThrow();

    const changedEvidence = structuredClone(stored);
    changedEvidence.verification_context.non_equivocation_input.receipts =
      changedEvidence.verification_context.non_equivocation_input.receipts.slice(
        1,
      );
    expect(() => assertStoredSealVerificationIntegrity(changedEvidence)).toThrow(
      /report does not bind|non-equivocation evidence|verification identity/u,
    );
  });

  it.each([
    ['expected_audience', 'forged-audience'],
    ['expected_purpose', 'forged-purpose'],
    ['expected_nonce', 'forged-nonce'],
  ] as const)(
    'rejects %s drift even after the public verification id is recomputed',
    (field, value) => {
      const fixture = createCompleteFixture();
      const stored = createStoredSealVerification({
        authorityEventId: 'evt-seal-context-1',
        proposalId: 'proposal-seal-context-1',
        workspaceId: 'workspace-1',
        projectId: 'project-1',
        bundle: fixture.bundle,
        trustStore: fixture.trustStore,
        context: fixture.context,
        importedBy: 'principal-owner-1',
        preparedAt: '2026-08-10T12:21:00.000Z',
      });
      const forged = structuredClone(stored);
      forged.verification_context[field] = value;
      forged.verification_id = recomputeVerificationId(forged);

      expect(() => assertStoredSealVerificationIntegrity(forged)).toThrow(
        /report does not bind|exact result/u,
      );
    },
  );

  it('rejects exact Trust Store drift after every public digest and id is recomputed', () => {
    const fixture = createCompleteFixture();
    const stored = createStoredSealVerification({
      authorityEventId: 'evt-seal-trust-1',
      proposalId: 'proposal-seal-trust-1',
      workspaceId: 'workspace-1',
      projectId: 'project-1',
      bundle: fixture.bundle,
      trustStore: fixture.trustStore,
      context: fixture.context,
      importedBy: 'principal-owner-1',
      preparedAt: '2026-08-10T12:21:00.000Z',
    });
    const forged = structuredClone(stored);
    forged.trust_store.store_id = 'forged-trust-store';
    forged.trust_store_id = forged.trust_store.store_id;
    forged.trust_store_digest = sealTrustStoreDigest(forged.trust_store);
    forged.verification_id = recomputeVerificationId(forged);

    expect(() => assertStoredSealVerificationIntegrity(forged)).toThrow(
      /report does not bind|exact result/u,
    );
  });
});
