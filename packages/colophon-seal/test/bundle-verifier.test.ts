import { describe, expect, it } from 'vitest';

import {
  BUNDLE_MANIFEST_PROTOCOL,
  CLAIM_PROTOCOL,
  MAX_BUNDLE_BYTES,
  STATUS_SNAPSHOT_PROTOCOL,
  BundlePayloadSchema,
  assertSealBundleIntegrity,
  bundleManifestDigest,
  canonicalBytes,
  canonicalObjectDigest,
  compileSealBundle,
  createCheckpointRecord,
  createClaimRecord,
  createSignedStatusSnapshot,
  createSignedTransparencyReceipt,
  describeBundlePayloadObjects,
  digestBytes,
  parseSealBundleBytes,
  serializeSealBundle,
  signSignatureEvidence,
  verifySealBundle,
  type BundlePayload,
} from '../src/index.js';
import { createCompleteFixture, type CompleteFixture } from './fixture.js';

const rebuild = (
  fixture: CompleteFixture,
  payload: BundlePayload,
  compilerSignedAt = '2026-08-10T12:10:00.000Z',
) =>
  compileSealBundle({
    payload: BundlePayloadSchema.parse(payload),
    compilerPrincipalId: 'controller-1',
    compilerSignedAt,
    compilerPrivateKey: fixture.keys.controller.privateKey,
  });

describe('pure-data bundle compiler and independent verifier library', () => {
  it('verifies a complete A4 bundle without claiming real-world truth', () => {
    const fixture = createCompleteFixture();
    const verified = verifySealBundle(
      fixture.bundle,
      fixture.trustStore,
      fixture.context,
    );
    expect(verified.overall_result).toBe('PASS');
    expect(verified.achieved_assurance).toBe('A4_current_status_checked');
    expect(verified.identity_qualifiers).toEqual({
      credential_control_verified: true,
      account_identity_verified: 'unknown',
      legal_identity_verified: 'unknown',
      credential_registration_anchored: 'not_proven',
    });
    expect(verified.statement).toMatch(/Selected cryptographic checks passed/u);
    expect(verified.non_claims).toContain('legal_authorship');
    expect(
      verified.security_properties.find(
        (property) => property.property === 'real_world_correspondence',
      )?.result,
    ).toBe('NOT_PROVEN');
    expect(
      verified.checks.find(
        (property) => property.property === 'tree_size_binding',
      ),
    ).toMatchObject({
      result: 'NOT_PROVEN',
      rule_id: 'CSE-MERKLE-002',
    });
    expect(verified.warnings.join(' ')).toMatch(
      /tree size.*not independently proven/iu,
    );
    expect(fixture.bundle.payload.leakage_report).toMatchObject({
      disclosed_claim_count: 2,
      disclosed_event_count: 2,
      time_precision: 'minute',
      work_tree_size_disclosed: true,
      transparency_log_position_disclosed: true,
      stable_identity_linkability: 'unknown',
      cross_bundle_linkability: 'possible',
      cross_work_linkability: 'possible',
      work_relationships_disclosed: true,
      content_openings_disclosed: 0,
      summary_openings_disclosed: 0,
      hidden_content_commitments_count: 2,
    });
    expect(
      verified.checks.find(
        (entry) => entry.property === 'metadata_leakage_report',
      ),
    ).toMatchObject({ result: 'PASS' });
  });

  it('downgrades a selected claim when the same bundle discloses its signed correction', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const selected = payload.claims.find(
      (record) => record.claim_digest === payload.selected_claim_digest,
    )!;
    const correction = createClaimRecord({
      protocol: CLAIM_PROTOCOL,
      claim_id: 'claim-revenue-correction-2',
      workspace_id: selected.claim.workspace_id,
      project_id: selected.claim.project_id,
      work_subject_commitment: selected.claim.work_subject_commitment,
      claim_type: 'claim_corrected',
      claim_version: 2,
      predicate: { correction: 'the selected split was superseded' },
      subject_refs: [...selected.claim.subject_refs],
      object_commitments: [...selected.claim.object_commitments],
      evidence_refs: [],
      affected_principals: [...selected.claim.affected_principals],
      required_signer_roles: ['economic_stakeholder'],
      policy_version: selected.claim.policy_version,
      created_at_bucket: '2026-08-10T12:04:00.000Z',
      valid_from_bucket: null,
      valid_until_bucket: null,
      prior_claim_digest: selected.claim_digest,
    });
    const correctionSignature = signSignatureEvidence(
      {
        evidenceType: 'steward_attestation',
        subjectDigest: correction.claim_digest,
        signerPrincipalId: 'steward-b',
        signerRole: 'economic_stakeholder',
        signedAt: '2026-08-10T12:04:30.000Z',
      },
      fixture.keys.stewardB.privateKey,
    );
    payload.claims = [...payload.claims, correction].sort((left, right) =>
      left.claim_digest.localeCompare(right.claim_digest),
    );
    payload.signatures = [...payload.signatures, correctionSignature].sort(
      (left, right) => left.evidence_id.localeCompare(right.evidence_id),
    );
    payload.leakage_report.disclosed_claim_count = payload.claims.length;
    payload.leakage_report.disclosed_event_count = payload.claims.length;

    const bundle = rebuild(fixture, payload);
    const report = verifySealBundle(bundle, fixture.trustStore, fixture.context);
    expect(report.overall_result).toBe('STALE');
    expect(report.achieved_assurance).toBe('A3_transparency_anchored');
    expect(
      report.checks.find(
        (entry) => entry.property === 'included_signature_evidence',
      )?.result,
    ).toBe('PASS');
    expect(
      report.checks.find(
        (entry) => entry.property === 'current_supersession_status',
      ),
    ).toMatchObject({ result: 'STALE', rule_id: null });
  });

  it('rejects a status snapshot that contradicts the signed checkpoint status head', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const current = payload.status_snapshots[0]!;
    payload.status_snapshots = [
      createSignedStatusSnapshot({
        payload: {
          ...current.payload,
          status: 'disputed',
        },
        signerPrincipalId: current.signature.signer_principal_id,
        signedAt: current.signature.signed_at,
        privateKey: fixture.keys.status.privateKey,
      }),
    ];
    const report = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('FAIL');
    expect(
      report.checks.find(
        (entry) => entry.property === 'checkpoint_status_head',
      ),
    ).toMatchObject({ result: 'FAIL', error_code: 'STATUS_HEAD_MISMATCH' });
  });

  it('round-trips only exact canonical bytes', () => {
    const fixture = createCompleteFixture();
    const bytes = serializeSealBundle(fixture.bundle);
    expect(parseSealBundleBytes(bytes)).toEqual(fixture.bundle);
    expect(() =>
      parseSealBundleBytes(Buffer.concat([Buffer.from(' '), bytes])),
    ).toThrow(/exact experimental canonical/u);
    expect(() =>
      parseSealBundleBytes(Buffer.alloc(MAX_BUNDLE_BYTES + 1, 0x20)),
    ).toThrow(/byte length/u);
  });

  it('detects payload tampering and manifest recomputation without a new compiler signature', () => {
    const fixture = createCompleteFixture();
    const tampered = structuredClone(fixture.bundle);
    tampered.payload.audience_binding.audience = 'attacker.example';
    const payloadBytes = canonicalBytes(tampered.payload);
    tampered.manifest = {
      protocol: BUNDLE_MANIFEST_PROTOCOL,
      payload_sha256: digestBytes(payloadBytes),
      payload_byte_length: payloadBytes.byteLength,
      object_count: describeBundlePayloadObjects(tampered.payload).length,
      objects: [...describeBundlePayloadObjects(tampered.payload)],
    };
    expect(bundleManifestDigest(tampered.manifest)).not.toBe(
      fixture.bundle.compiler_signature.subject_digest,
    );
    expect(() => assertSealBundleIntegrity(tampered)).toThrow(
      /compiler signature binding/u,
    );
    expect(
      verifySealBundle(tampered, fixture.trustStore, fixture.context).overall_result,
    ).toBe('FAIL');
  });

  it('rejects a signed bundle whose leakage report understates visible linkability', () => {
    const fixture = createCompleteFixture();
    const tampered = structuredClone(fixture.bundle);
    tampered.payload.leakage_report.cross_work_linkability = 'none';
    const payloadBytes = canonicalBytes(tampered.payload);
    tampered.manifest = {
      protocol: BUNDLE_MANIFEST_PROTOCOL,
      payload_sha256: digestBytes(payloadBytes),
      payload_byte_length: payloadBytes.byteLength,
      object_count: describeBundlePayloadObjects(tampered.payload).length,
      objects: [...describeBundlePayloadObjects(tampered.payload)],
    };
    tampered.compiler_signature = signSignatureEvidence(
      {
        evidenceType: 'bundle_compiler_signature',
        subjectDigest: bundleManifestDigest(tampered.manifest),
        signerPrincipalId: 'controller-1',
        signerRole: 'controller',
        signedAt: '2026-08-10T12:10:00.000Z',
      },
      fixture.keys.controller.privateKey,
    );
    expect(() => assertSealBundleIntegrity(tampered)).toThrow(
      /leakage report/u,
    );
  });

  it('rejects audience, purpose, nonce replay and an unrelated trust store', () => {
    const fixture = createCompleteFixture();
    expect(
      verifySealBundle(fixture.bundle, fixture.trustStore, {
        ...fixture.context,
        expectedNonce: 'nonce-replayed',
      }).overall_result,
    ).toBe('FAIL');
    const unrelated = createCompleteFixture();
    expect(
      verifySealBundle(fixture.bundle, unrelated.trustStore, fixture.context)
        .overall_result,
    ).toBe('FAIL');
  });

  it('returns a closed FAIL report for an invalid verification time', () => {
    const fixture = createCompleteFixture();
    const result = verifySealBundle(fixture.bundle, fixture.trustStore, {
      ...fixture.context,
      verifiedAt: 'not-a-time',
    });
    expect(result.overall_result).toBe('FAIL');
    expect(result.verified_at).toBe('1970-01-01T00:00:00.000Z');
    expect(result.checks[0]?.property).toBe('verification_context');
  });

  it('rejects a bundle generated in the verifier future', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    payload.generated_at = '2026-08-10T12:30:00.000Z';
    const result = verifySealBundle(
      rebuild(fixture, payload, '2026-08-10T12:30:00.000Z'),
      fixture.trustStore,
      fixture.context,
    );
    expect(result.overall_result).toBe('FAIL');
    expect(
      result.checks.find(
        (entry) => entry.property === 'audience_purpose_and_expiry',
      )?.result,
    ).toBe('FAIL');
  });

  it('rejects signed evidence that postdates bundle generation', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const target = payload.signatures.find(
      (signature) => signature.signer_principal_id === 'steward-a',
    )!;
    const replacement = signSignatureEvidence(
      {
        evidenceType: 'steward_attestation',
        subjectDigest: target.subject_digest,
        signerPrincipalId: target.signer_principal_id,
        signerRole: target.signer_role,
        signedAt: '2026-08-10T12:11:00.000Z',
      },
      fixture.keys.stewardA.privateKey,
    );
    payload.signatures = payload.signatures
      .map((signature) =>
        signature.signer_principal_id === 'steward-a'
          ? replacement
          : signature,
      )
      .sort((left, right) =>
        left.evidence_id === right.evidence_id
          ? 0
          : left.evidence_id < right.evidence_id
            ? -1
            : 1,
      );
    expect(() => rebuild(fixture, payload)).toThrow(/postdate bundle generation/u);
  });

  it('rejects a disclosure set that crosses Workspace or work-subject boundaries', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const observation = payload.claims.find(
      (record) => record.claim.claim_type === 'controller_observation',
    )!;
    const foreign = createClaimRecord({
      ...structuredClone(observation.claim),
      claim_id: 'claim-foreign-1',
      workspace_id: 'workspace-foreign',
    });
    payload.claims = [...payload.claims, foreign].sort((left, right) =>
      left.claim_digest === right.claim_digest
        ? 0
        : left.claim_digest < right.claim_digest
          ? -1
          : 1,
    );
    expect(() => rebuild(fixture, payload)).toThrow(/selected Workspace/u);
  });

  it('does not return PASS for an expired selected claim', () => {
    const fixture = createCompleteFixture({
      selectedValidUntil: '2026-08-10T12:15:00.000Z',
    });
    const result = verifySealBundle(
      fixture.bundle,
      fixture.trustStore,
      fixture.context,
    );
    expect(result.overall_result).toBe('STALE');
    expect(
      result.checks.find(
        (entry) => entry.property === 'selected_claim_validity',
      )?.result,
    ).toBe('STALE');
  });

  it('rejects currently compromised signing credentials without a trusted attestation timestamp', () => {
    const fixture = createCompleteFixture();
    const trustStore = structuredClone(fixture.trustStore);
    const compromised = trustStore.keys.find(
      (key) => key.principal_id === 'steward-a',
    )!;
    compromised.compromised_at = '2026-08-10T12:15:00.000Z';
    const result = verifySealBundle(
      fixture.bundle,
      trustStore,
      fixture.context,
    );
    expect(result.overall_result).toBe('FAIL');
    expect(
      result.checks.find(
        (entry) => entry.property === 'included_signature_evidence',
      )?.detail,
    ).toMatch(/no trusted attestation timestamp/u);
  });

  it('downgrades a correctly compiled bundle with a missing required signer', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    payload.signatures = payload.signatures.filter(
      (signature) => signature.signer_principal_id !== 'steward-b',
    );
    const result = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(result.overall_result).toBe('PARTIAL');
    expect(result.achieved_assurance).toBe('A1_unilateral_attested');
  });

  it('fails instead of ignoring an included principal-impersonation signature', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const target = payload.signatures.find(
      (signature) => signature.signer_principal_id === 'steward-a',
    )!;
    target.signer_principal_id = 'steward-b';
    const result = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(result.overall_result).toBe('FAIL');
    expect(
      result.checks.find(
        (entry) => entry.property === 'included_signature_evidence',
      )?.result,
    ).toBe('FAIL');
  });

  it('keeps adversarial failure details bounded instead of throwing while reporting', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const unrelated = Array.from({ length: 96 }, (_unused, index) =>
      signSignatureEvidence(
        {
          evidenceType: 'controller_attestation',
          subjectDigest: payload.selected_claim_digest,
          signerPrincipalId: 'controller-1',
          signerRole: 'controller',
          signedAt: new Date(
            Date.parse('2026-08-10T12:04:00.000Z') + index,
          ).toISOString(),
        },
        fixture.keys.controller.privateKey,
      ),
    );
    payload.signatures = [...payload.signatures, ...unrelated].sort((left, right) =>
      left.evidence_id === right.evidence_id
        ? 0
        : left.evidence_id < right.evidence_id
          ? -1
          : 1,
    );
    const result = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    const failure = result.checks.find(
      (entry) => entry.property === 'included_signature_evidence',
    );
    expect(result.overall_result).toBe('FAIL');
    expect(failure?.detail.length).toBeLessThanOrEqual(2_048);
    expect(failure?.detail).toMatch(/truncated/u);
  });

  it('returns STALE for an expired signed status while the audience binding remains valid', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const previous = payload.status_snapshots[0]!.payload;
    payload.status_snapshots = [
      createSignedStatusSnapshot({
        payload: {
          ...previous,
          valid_until: '2026-08-10T12:15:00.000Z',
        },
        signerPrincipalId: 'status-1',
        signedAt: '2026-08-10T12:09:00.000Z',
        privateKey: fixture.keys.status.privateKey,
      }),
    ];
    payload.leakage_report.status_freshness = 'stale';
    const result = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(result.overall_result).toBe('STALE');
    expect(result.achieved_assurance).toBe('A3_transparency_anchored');
  });

  it('returns PARTIAL for a fresh disputed status', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const previous = payload.status_snapshots[0]!.payload;
    payload.status_snapshots = [
      createSignedStatusSnapshot({
        payload: {
          ...previous,
          protocol: STATUS_SNAPSHOT_PROTOCOL,
          status: 'disputed',
        },
        signerPrincipalId: 'status-1',
        signedAt: '2026-08-10T12:09:00.000Z',
        privateKey: fixture.keys.status.privateKey,
      }),
    ];
    payload.checkpoint = createCheckpointRecord({
      ...payload.checkpoint.checkpoint,
      status_head_digest: canonicalObjectDigest(
        'continuum.colophon.status-head.v1',
        {
          claim_digest: payload.selected_claim_digest,
          status: 'disputed',
        },
      ),
    });
    payload.checkpoint_signature = signSignatureEvidence(
      {
        evidenceType: 'checkpoint_signature',
        subjectDigest: payload.checkpoint.checkpoint_digest,
        signerPrincipalId: 'controller-1',
        signerRole: 'controller',
        signedAt: '2026-08-10T12:06:00.000Z',
      },
      fixture.keys.controller.privateKey,
    );
    payload.transparency_receipts = payload.transparency_receipts.map(
      (receipt) =>
        createSignedTransparencyReceipt({
          payload: {
            ...receipt.payload,
            checkpoint_digest: payload.checkpoint.checkpoint_digest,
          },
          signerPrincipalId: receipt.signature.signer_principal_id,
          signedAt: receipt.signature.signed_at,
          privateKey: fixture.keys.transparency.privateKey,
        }),
    );
    const result = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(result.overall_result).toBe('PARTIAL');
    expect(result.achieved_assurance).toBe('A3_transparency_anchored');
  });

  it('rejects a controller key masquerading as a transparency service', () => {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const receipt = payload.transparency_receipts[0]!;
    receipt.signature = signSignatureEvidence(
      {
        evidenceType: 'transparency_receipt_signature',
        subjectDigest: receipt.payload_digest,
        signerPrincipalId: 'controller-1',
        signerRole: 'transparency_service',
        signedAt: '2026-08-10T12:07:30.000Z',
      },
      fixture.keys.controller.privateKey,
    );
    const result = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(result.overall_result).toBe('FAIL');
    expect(
      result.checks.find(
        (entry) => entry.property === 'external_transparency_receipt',
      )?.result,
    ).toBe('FAIL');
  });

  it.each(['operator-boundary', 'unknown-trust-boundary'] as const)(
    'does not award A3/A4 when the transparency boundary is %s',
    (trustBoundaryId) => {
      const fixture = createCompleteFixture();
      const trustStore = structuredClone(fixture.trustStore);
      trustStore.keys.find(
        (key) => key.principal_id === 'transparency-1',
      )!.trust_boundary_id = trustBoundaryId;

      const result = verifySealBundle(
        fixture.bundle,
        trustStore,
        fixture.context,
      );
      expect(result.overall_result).toBe('PARTIAL');
      expect(result.achieved_assurance).toBe('A2_mutually_attested');
      expect(
        result.checks.find(
          (entry) => entry.property === 'external_transparency_receipt',
        )?.result,
      ).toBe('NOT_PROVEN');
    },
  );

  it('rejects an active status that also names a superseding claim', () => {
    const fixture = createCompleteFixture();
    const previous = fixture.bundle.payload.status_snapshots[0]!.payload;
    expect(() =>
      createSignedStatusSnapshot({
        payload: {
          ...previous,
          status: 'active',
          superseded_by:
            'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        },
        signerPrincipalId: 'status-1',
        signedAt: '2026-08-10T12:09:00.000Z',
        privateKey: fixture.keys.status.privateKey,
      }),
    ).toThrow(/must be null unless status is superseded/u);
  });

  it('does not accept a trust store embedded as unknown bundle data', () => {
    const fixture = createCompleteFixture();
    const injected = {
      ...structuredClone(fixture.bundle),
      trust_store: structuredClone(fixture.trustStore),
    };
    const result = verifySealBundle(injected, fixture.trustStore, fixture.context);
    expect(result.overall_result).toBe('FAIL');
    expect(result.bundle_id).toBeNull();
  });
});
