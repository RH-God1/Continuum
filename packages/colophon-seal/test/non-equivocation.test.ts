import { generateKeyPairSync } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  NON_EQUIVOCATION_POLICY_PROTOCOL,
  compareCanonicalStrings,
  createConsistencyValidatedNonEquivocationReceipt,
  createTrustKey,
  createTrustStore,
  nonEquivocationPolicyDigest,
  verifySealBundle,
  type NonEquivocationPolicy,
  type NonEquivocationVerificationInput,
} from '../src/index.js';
import {
  createCompleteFixture,
  createNonEquivocationFixture,
} from './fixture.js';

describe('non-equivocation witness and monitor policy', () => {
  it('establishes N2 only from a separately pinned 2-of-2 policy', () => {
    const fixture = createNonEquivocationFixture();
    const report = verifySealBundle(
      fixture.bundle,
      fixture.trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('PASS');
    expect(report.evidence_level).toBe('A4_current_status_checked');
    expect(report.non_equivocation).toMatchObject({
      level: 'N2_consistency_validated_and_anchored',
      checkpoint_lifecycle: 'usable',
      consistency_validated: true,
      external_anchor_observed: true,
      anchor_status_fresh: true,
    });
    expect(report.non_equivocation.qualifying_receipt_ids).toEqual([
      'neq-witness-a',
      'neq-witness-b',
    ]);
    expect(
      report.production_gates.find((gate) => gate.target === 'A4_external')
        ?.eligible,
    ).toBe(false);
  });

  it('adds N3 only when a separately controlled monitor threshold is met', () => {
    const fixture = createNonEquivocationFixture({ includeMonitor: true });
    const report = verifySealBundle(
      fixture.bundle,
      fixture.trustStore,
      fixture.context,
    );
    expect(report.non_equivocation).toMatchObject({
      level: 'N3_independently_monitored',
      qualifying_monitor_ids: ['neq-monitor-a'],
    });
  });

  it('keeps a legacy transparency receipt at N1', () => {
    const fixture = createNonEquivocationFixture();
    const report = verifySealBundle(fixture.bundle, fixture.trustStore, {
      ...fixture.context,
      nonEquivocationInput: undefined,
    });
    expect(report.overall_result).toBe('PASS');
    expect(report.non_equivocation.level).toBe('N1_externally_published');
    expect(report.non_equivocation.consistency_validated).toBe(false);
  });

  it('does not call an operator-controlled legacy receipt external publication', () => {
    const fixture = createCompleteFixture();
    const trustStore = structuredClone(fixture.trustStore);
    trustStore.keys.find(
      (key) => key.principal_id === 'transparency-1',
    )!.trust_boundary_id = 'operator-boundary';
    const report = verifySealBundle(
      fixture.bundle,
      trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('PARTIAL');
    expect(report.non_equivocation.level).toBe('N0_operator_only');
    expect(report.non_equivocation.external_anchor_observed).toBe(false);
    expect(
      report.checks.find(
        (entry) => entry.property === 'external_transparency_receipt',
      )?.result,
    ).toBe('NOT_PROVEN');
  });

  it('fails closed when the witness shares the operator control boundary', () => {
    const fixture = createNonEquivocationFixture();
    const trustStore = structuredClone(fixture.trustStore);
    const witness = trustStore.keys.find(
      (key) => key.principal_id === 'witness-a',
    )!;
    witness.trust_boundary_id = 'operator-boundary';
    const report = verifySealBundle(fixture.bundle, trustStore, fixture.context);
    expect(report.overall_result).toBe('FAIL');
    expect(
      report.checks.some(
        (entry) => entry.error_code === 'NEQ_RECEIPT_NOT_INDEPENDENT',
      ),
    ).toBe(true);
    expect(report.non_equivocation.level).toBe('N1_externally_published');
  });

  it('does not let receipts choose or rewrite their own policy', () => {
    const fixture = createNonEquivocationFixture();
    const input = structuredClone(
      fixture.nonEquivocationInput,
    ) as NonEquivocationVerificationInput;
    const report = verifySealBundle(fixture.bundle, fixture.trustStore, {
      ...fixture.context,
      nonEquivocationInput: {
        ...input,
        expected_policy_digest:
          'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
      },
    });
    expect(report.overall_result).toBe('FAIL');
    expect(
      report.checks.some(
        (entry) => entry.error_code === 'NEQ_POLICY_DIGEST_MISMATCH',
      ),
    ).toBe(true);
  });

  it('keeps N2 but blocks fresh-anchor use after receipt expiry', () => {
    const fixture = createNonEquivocationFixture();
    const report = verifySealBundle(fixture.bundle, fixture.trustStore, {
      ...fixture.context,
      verifiedAt: '2026-08-10T13:00:00.000Z',
    });
    expect(report.non_equivocation.level).toBe(
      'N2_consistency_validated_and_anchored',
    );
    expect(report.non_equivocation.anchor_status_fresh).toBe(false);
    expect(
      report.production_gates.find((gate) => gate.target === 'A4_external')
        ?.blockers,
    ).toContain('ANCHOR_STATUS_NOT_FRESH');
  });

  it('uses a fresh threshold subset instead of letting an expired surplus witness veto it', () => {
    const fixture = createNonEquivocationFixture({
      includeExpiredExtraWitness: true,
    });
    const report = verifySealBundle(
      fixture.bundle,
      fixture.trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('PASS');
    expect(report.non_equivocation).toMatchObject({
      level: 'N2_consistency_validated_and_anchored',
      anchor_status_fresh: true,
    });
    expect(report.non_equivocation.qualifying_receipt_ids).toContain(
      'neq-witness-c-expired',
    );
  });

  it('derives every public-anchor field only after local consistency validation', () => {
    const fixture = createCompleteFixture();
    const anchorKeys = generateKeyPairSync('ed25519');
    const policy = {
      protocol: NON_EQUIVOCATION_POLICY_PROTOCOL,
      policy_id: 'public-anchor-policy-v1',
      policy_version: fixture.bundle.payload.checkpoint.checkpoint.policy_version,
      anchor_mode: 'public_anchor',
      witness_principal_ids: ['public-anchor-1'],
      witness_threshold: 1,
      monitor_principal_ids: [],
      monitor_threshold: 0,
      require_consistency_validation: true,
    } satisfies NonEquivocationPolicy;
    const receipt = createConsistencyValidatedNonEquivocationReceipt({
      bundle: fixture.bundle,
      policy,
      trustStore: fixture.trustStore,
      receiptId: 'public-anchor-receipt-1',
      receiptKind: 'public_anchor',
      principalId: 'public-anchor-1',
      observedAt: '2026-08-10T12:11:00.000Z',
      validUntil: '2026-08-10T12:59:00.000Z',
      signedAt: '2026-08-10T12:11:30.000Z',
      privateKey: anchorKeys.privateKey,
    });
    const checkpoint = fixture.bundle.payload.checkpoint;
    expect(receipt.payload).toMatchObject({
      policy_digest: nonEquivocationPolicyDigest(policy),
      checkpoint_sequence: checkpoint.checkpoint.checkpoint_sequence,
      previous_checkpoint_digest:
        checkpoint.checkpoint.previous_checkpoint_digest,
      tree_size: checkpoint.checkpoint.tree_size,
      merkle_root: checkpoint.checkpoint.merkle_root,
      profile_version: checkpoint.checkpoint.policy_version,
      operator_key_id: checkpoint.checkpoint.signing_key_id,
      consistency_validated: true,
    });
    const trustStore = createTrustStore({
      storeId: 'public-anchor-test-store',
      createdAt: fixture.trustStore.created_at,
      keys: [
        ...fixture.trustStore.keys,
        createTrustKey({
          publicKey: anchorKeys.publicKey,
          principalId: 'public-anchor-1',
          roles: ['anchor_service'],
          validFrom: '2026-01-01T00:00:00.000Z',
          validUntil: '2027-01-01T00:00:00.000Z',
          trustBoundaryId: 'public-chain-boundary',
        }),
      ].sort((left, right) =>
        compareCanonicalStrings(left.key_id, right.key_id),
      ),
    });
    const report = verifySealBundle(fixture.bundle, trustStore, {
      ...fixture.context,
      nonEquivocationInput: {
        expected_policy_digest: nonEquivocationPolicyDigest(policy),
        policy,
        receipts: [receipt],
      },
    });
    expect(report.overall_result).toBe('PASS');
    expect(report.non_equivocation.level).toBe(
      'N2_consistency_validated_and_anchored',
    );
  });

  it('refuses to sign a root from a bundle whose protected checkpoint was altered', () => {
    const fixture = createCompleteFixture();
    const anchorKeys = generateKeyPairSync('ed25519');
    const policy = {
      protocol: NON_EQUIVOCATION_POLICY_PROTOCOL,
      policy_id: 'public-anchor-policy-v1',
      policy_version: fixture.bundle.payload.checkpoint.checkpoint.policy_version,
      anchor_mode: 'public_anchor',
      witness_principal_ids: ['public-anchor-1'],
      witness_threshold: 1,
      monitor_principal_ids: [],
      monitor_threshold: 0,
      require_consistency_validation: true,
    } satisfies NonEquivocationPolicy;
    const altered = structuredClone(fixture.bundle);
    altered.payload.checkpoint.checkpoint.merkle_root =
      'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
    expect(() =>
      createConsistencyValidatedNonEquivocationReceipt({
        bundle: altered,
        policy,
        trustStore: fixture.trustStore,
        receiptId: 'must-not-sign',
        receiptKind: 'public_anchor',
        principalId: 'public-anchor-1',
        observedAt: '2026-08-10T12:11:00.000Z',
        validUntil: '2026-08-10T12:59:00.000Z',
        signedAt: '2026-08-10T12:11:30.000Z',
        privateKey: anchorKeys.privateKey,
      }),
    ).toThrow();
  });

  it('aggregates adversarial receipt failures into one bounded verifier check', () => {
    const fixture = createNonEquivocationFixture();
    const input = structuredClone(fixture.nonEquivocationInput);
    const template = input.receipts[0]!;
    input.receipts = Array.from({ length: 200 }, (_unused, index) => {
      const receipt = structuredClone(template);
      receipt.payload.receipt_id = `invalid-receipt-${String(index).padStart(3, '0')}`;
      return receipt;
    });
    const report = verifySealBundle(fixture.bundle, fixture.trustStore, {
      ...fixture.context,
      nonEquivocationInput: input,
    });
    const aggregate = report.checks.filter(
      (entry) => entry.rule_id === 'CSE-NEQ-001',
    );
    expect(report.overall_result).toBe('FAIL');
    expect(report.checks.length).toBeLessThanOrEqual(160);
    expect(aggregate).toHaveLength(1);
    expect(aggregate[0]?.detail).toMatch(/200 non-equivocation failure/u);
    expect(aggregate[0]?.detail.length).toBeLessThanOrEqual(2_048);
  });
});
