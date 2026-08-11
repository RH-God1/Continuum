import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { JsonValue } from '@continuum/memory-kernel';

import {
  BUNDLE_MANIFEST_PROTOCOL,
  LOCAL_CONFORMANCE_CORPUS_DIGEST,
  REQUIRED_NON_CLAIMS,
  SealBundleSchema,
  assertRejectCoverageComplete,
  bundleManifestDigest,
  canonicalBytes,
  classifyVerifierDisagreement,
  compileSealBundle,
  conformanceCorpusDigest,
  contentCommitment,
  createInclusionProof,
  createSignedStatusSnapshot,
  describeBundlePayloadObjects,
  digestBytes,
  merkleTreeRoot,
  oracleCanonicalBytes,
  oracleCheckpointLink,
  oracleContentCommitment,
  oracleMerkleRoot,
  oracleSupersessionState,
  oracleVerifyInclusionProof,
  parseCanonicalJsonBytes,
  signSignatureEvidence,
  verifyInclusionProof,
  verifySealBundle,
  type BundlePayload,
  type ConformanceVectorManifest,
  type SealBundle,
  type VerifierReport,
} from '../src/index.js';
import {
  createCompleteFixture,
  createNonEquivocationFixture,
  type CompleteFixture,
} from './fixture.js';

const readJson = (relative: string): unknown =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`../conformance/${relative}`, import.meta.url)),
      'utf8',
    ),
  );

const manifestRaw = readJson('vector-manifest.json');
const matrixRaw = readJson('reject-coverage-matrix.json');
const corpus = assertRejectCoverageComplete({
  manifest: manifestRaw,
  matrix: matrixRaw,
});

type Vector = ConformanceVectorManifest['vectors'][number];

const record = (value: JsonValue): Readonly<Record<string, JsonValue>> =>
  value as Readonly<Record<string, JsonValue>>;

const rebuild = (
  fixture: CompleteFixture,
  payload: BundlePayload,
): SealBundle =>
  compileSealBundle({
    payload,
    compilerPrincipalId: 'controller-1',
    compilerSignedAt: '2026-08-10T12:10:00.000Z',
    compilerPrivateKey: fixture.keys.controller.privateKey,
  });

const unnormalizedSignedBundle = (
  fixture: CompleteFixture,
  payload: BundlePayload,
): SealBundle => {
  const payloadBytes = canonicalBytes(payload);
  const objects = describeBundlePayloadObjects(payload);
  const manifest = {
    protocol: BUNDLE_MANIFEST_PROTOCOL,
    payload_sha256: digestBytes(payloadBytes),
    payload_byte_length: payloadBytes.byteLength,
    object_count: objects.length,
    objects: [...objects],
  } as const;
  return SealBundleSchema.parse({
    protocol: fixture.bundle.protocol,
    manifest,
    payload,
    compiler_signature: signSignatureEvidence(
      {
        evidenceType: 'bundle_compiler_signature',
        subjectDigest: bundleManifestDigest(manifest),
        signerPrincipalId: 'controller-1',
        signerRole: 'controller',
        signedAt: '2026-08-10T12:10:00.000Z',
      },
      fixture.keys.controller.privateKey,
    ),
  });
};

const reportHasError = (report: VerifierReport, errorCode: string): boolean =>
  report.checks.some((check) => check.error_code === errorCode);

const executeBundleVector = (vector: Vector): void => {
  const expectedError = vector.expected_error_code!;
  if (vector.vector_id === 'reject-audience-mismatch-v1') {
    const fixture = createCompleteFixture();
    const report = verifySealBundle(fixture.bundle, fixture.trustStore, {
      ...fixture.context,
      expectedAudience: 'wrong.example',
    });
    expect(report.overall_result).toBe('FAIL');
    expect(reportHasError(report, expectedError)).toBe(true);
    return;
  }
  if (vector.vector_id === 'reject-bundle-manifest-v1') {
    const fixture = createCompleteFixture();
    const bundle = structuredClone(fixture.bundle);
    bundle.manifest.payload_sha256 =
      'sha256:0000000000000000000000000000000000000000000000000000000000000000';
    const report = verifySealBundle(bundle, fixture.trustStore, fixture.context);
    expect(report.overall_result).toBe('FAIL');
    expect(reportHasError(report, expectedError)).toBe(true);
    return;
  }
  if (vector.vector_id === 'reject-anchor-receipt-tamper-v1') {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const signature = payload.transparency_receipts[0]!.signature;
    signature.signature_base64url = `${signature.signature_base64url.startsWith('A') ? 'B' : 'A'}${signature.signature_base64url.slice(1)}`;
    const report = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('FAIL');
    expect(reportHasError(report, expectedError)).toBe(true);
    return;
  }
  if (vector.vector_id === 'reject-leakage-understatement-v1') {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    payload.leakage_report.status_freshness = 'not_checked';
    const report = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('FAIL');
    expect(reportHasError(report, expectedError)).toBe(true);
    return;
  }
  if (vector.vector_id === 'reject-mandatory-nonclaims-v1') {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    payload.non_claims = payload.non_claims.filter(
      (entry) => entry !== 'legal_authorship',
    );
    payload.leakage_report.unproven_claims =
      payload.leakage_report.unproven_claims.filter(
        (entry) => entry !== 'legal_authorship',
      );
    const report = verifySealBundle(
      unnormalizedSignedBundle(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('FAIL');
    expect(reportHasError(report, expectedError)).toBe(true);
    return;
  }
  if (vector.vector_id === 'reject-policy-signer-v1') {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    payload.signer_policy.requirements[0]!.principal_ids = ['steward-a'];
    const report = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('FAIL');
    expect(reportHasError(report, expectedError)).toBe(true);
    return;
  }
  if (vector.vector_id === 'reject-signature-tamper-v1') {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const signature = payload.signatures[0]!;
    signature.signature_base64url = `${signature.signature_base64url.startsWith('A') ? 'B' : 'A'}${signature.signature_base64url.slice(1)}`;
    const report = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('FAIL');
    expect(reportHasError(report, expectedError)).toBe(true);
    return;
  }
  if (vector.vector_id === 'reject-status-duplicate-latest-v1') {
    const fixture = createCompleteFixture();
    const payload = structuredClone(fixture.bundle.payload);
    const original = payload.status_snapshots[0]!.payload;
    payload.status_snapshots.push(
      createSignedStatusSnapshot({
        payload: { ...original, snapshot_id: 'status-snapshot-2' },
        signerPrincipalId: 'status-1',
        signedAt: '2026-08-10T12:09:00.000Z',
        privateKey: fixture.keys.status.privateKey,
      }),
    );
    const report = verifySealBundle(
      rebuild(fixture, payload),
      fixture.trustStore,
      fixture.context,
    );
    expect(report.overall_result).toBe('FAIL');
    expect(reportHasError(report, expectedError)).toBe(true);
    return;
  }
  if (vector.vector_id === 'reject-trust-store-duplicate-key-v1') {
    const fixture = createCompleteFixture();
    const trustStore = structuredClone(fixture.trustStore);
    trustStore.keys = [trustStore.keys[0]!, trustStore.keys[0]!];
    const report = verifySealBundle(fixture.bundle, trustStore, fixture.context);
    expect(report.overall_result).toBe('FAIL');
    expect(reportHasError(report, expectedError)).toBe(true);
    return;
  }
  throw new Error(`unhandled bundle vector ${vector.vector_id}`);
};

const executeVector = (vector: Vector): void => {
  const input = record(vector.input);
  const expected =
    vector.expected_output === null ? null : record(vector.expected_output);
  switch (vector.vector_id) {
    case 'accept-canonical-basic-v1': {
      const bytes = canonicalBytes(record(input['value']!));
      expect(Buffer.from(bytes).toString('base64url')).toBe(
        expected?.['utf8_base64url'],
      );
      expect(oracleCanonicalBytes(input['value'])).toEqual(Buffer.from(bytes));
      return;
    }
    case 'accept-commitment-basic-v1': {
      const content = Buffer.from(String(input['content_base64url']), 'base64url');
      const salt = Buffer.from(String(input['salt_base64url']), 'base64url');
      expect(contentCommitment(content, salt)).toBe(expected?.['digest']);
      expect(oracleContentCommitment(content, salt)).toBe(expected?.['digest']);
      return;
    }
    case 'accept-merkle-three-v1': {
      const currentLeaves = input['leaves'] as readonly string[];
      expect(merkleTreeRoot(currentLeaves)).toBe(expected?.['root']);
      expect(oracleMerkleRoot(currentLeaves)).toBe(expected?.['root']);
      return;
    }
    case 'accept-checkpoint-prefix-v1': {
      expect(
        oracleCheckpointLink({
          previous: input['previous'] as unknown as Parameters<
            typeof oracleCheckpointLink
          >[0]['previous'],
          next: input['next'] as unknown as Parameters<
            typeof oracleCheckpointLink
          >[0]['next'],
          previousLeaves: input['previous_leaves'] as readonly string[],
          nextLeaves: input['next_leaves'] as readonly string[],
        }),
      ).toBe(expected?.['linked']);
      return;
    }
    case 'accept-supersession-active-v1': {
      expect(
        oracleSupersessionState({
          claimDigest: String(input['claim_digest']),
          boundStatusAsOf: String(input['bound_status_as_of']),
          verifiedAt: String(input['verified_at']),
          snapshots: input['snapshots'] as unknown as Parameters<
            typeof oracleSupersessionState
          >[0]['snapshots'],
        }),
      ).toEqual(expected);
      return;
    }
    case 'reject-encoding-fraction-v1':
    case 'reject-encoding-noncanonical-v1': {
      const bytes = Buffer.from(String(input['raw_utf8_base64url']), 'base64url');
      expect(() => parseCanonicalJsonBytes(bytes, 1_024)).toThrow();
      return;
    }
    case 'reject-commitment-short-salt-v1': {
      const content = Buffer.from(String(input['content_base64url']), 'base64url');
      const salt = Buffer.from(String(input['salt_base64url']), 'base64url');
      expect(() => contentCommitment(content, salt)).toThrow();
      expect(() => oracleContentCommitment(content, salt)).toThrow();
      return;
    }
    case 'reject-merkle-altered-leaf-v1': {
      const accepted = corpus.manifest.vectors.find(
        (entry) => entry.vector_id === 'accept-merkle-three-v1',
      )!;
      const acceptedInput = record(accepted.input);
      const currentLeaves = [...(acceptedInput['leaves'] as readonly string[])];
      const expectedRoot = record(accepted.expected_output!)['root'];
      currentLeaves[1] =
        'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
      expect(merkleTreeRoot(currentLeaves)).not.toBe(expectedRoot);
      expect(oracleMerkleRoot(currentLeaves)).not.toBe(expectedRoot);
      return;
    }
    case 'reject-proof-generation-index-v1': {
      expect(() =>
        createInclusionProof(
          input['leaves'] as readonly string[],
          Number(input['leaf_index']),
        ),
      ).toThrow();
      return;
    }
    case 'reject-inclusion-proof-root-v1': {
      const accepted = corpus.manifest.vectors.find(
        (entry) => entry.vector_id === 'accept-merkle-three-v1',
      )!;
      const currentLeaves = record(accepted.input)['leaves'] as readonly string[];
      const proof = createInclusionProof(currentLeaves, 1);
      const wrongRoot =
        'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
      expect(verifyInclusionProof(proof, wrongRoot)).toBe(false);
      expect(oracleVerifyInclusionProof(proof, wrongRoot)).toBe(false);
      return;
    }
    case 'reject-checkpoint-link-v1': {
      const accepted = corpus.manifest.vectors.find(
        (entry) => entry.vector_id === 'accept-checkpoint-prefix-v1',
      )!;
      const acceptedInput = record(accepted.input);
      const nextLeaves = [
        'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        ...(acceptedInput['next_leaves'] as readonly string[]).slice(1),
      ];
      expect(
        oracleCheckpointLink({
          previous: acceptedInput['previous'] as unknown as Parameters<
            typeof oracleCheckpointLink
          >[0]['previous'],
          next: acceptedInput['next'] as unknown as Parameters<
            typeof oracleCheckpointLink
          >[0]['next'],
          previousLeaves: acceptedInput['previous_leaves'] as readonly string[],
          nextLeaves,
        }),
      ).toBe(false);
      return;
    }
    case 'reject-supersession-ambiguous-v1': {
      const accepted = corpus.manifest.vectors.find(
        (entry) => entry.vector_id === 'accept-supersession-active-v1',
      )!;
      const acceptedInput = record(accepted.input);
      const snapshots = acceptedInput['snapshots'] as unknown as Parameters<
        typeof oracleSupersessionState
      >[0]['snapshots'];
      expect(() =>
        oracleSupersessionState({
          claimDigest: String(acceptedInput['claim_digest']),
          boundStatusAsOf: String(acceptedInput['bound_status_as_of']),
          verifiedAt: String(acceptedInput['verified_at']),
          snapshots: [...snapshots, snapshots[0]!],
        }),
      ).toThrow();
      return;
    }
    case 'reject-equivocation-policy-v1': {
      const fixture = createNonEquivocationFixture();
      const trustStore = structuredClone(fixture.trustStore);
      trustStore.keys.find(
        (key) => key.principal_id === 'witness-a',
      )!.trust_boundary_id = 'operator-boundary';
      const report = verifySealBundle(fixture.bundle, trustStore, fixture.context);
      expect(report.overall_result).toBe('FAIL');
      expect(reportHasError(report, vector.expected_error_code!)).toBe(true);
      return;
    }
    case 'reject-verifier-disagreement-v1': {
      const decisions = input['decisions'] as unknown as ReadonlyArray<{
        readonly verifier_id: string;
        readonly implementation_id: string;
        readonly transcript_digest: `sha256:${string}`;
      }>;
      const disposition = classifyVerifierDisagreement(
        decisions.map((decision) => ({
          verifierId: decision.verifier_id,
          implementationId: decision.implementation_id,
          decisionTranscriptDigest: decision.transcript_digest,
        })),
      );
      expect(disposition.status).toBe('quarantined');
      return;
    }
    default:
      if (vector.target === 'bundle_verifier') {
        executeBundleVector(vector);
        return;
      }
      throw new Error(`unhandled vector ${vector.vector_id}`);
  }
};

describe('versioned conformance corpus and Reject Coverage Matrix', () => {
  it('pins an exact, complete rule set without a percentage claim', () => {
    expect(corpus.manifest.vectors).toHaveLength(24);
    expect(corpus.matrix.rows).toHaveLength(19);
    expect(conformanceCorpusDigest({ manifest: manifestRaw, matrix: matrixRaw })).toBe(
      LOCAL_CONFORMANCE_CORPUS_DIGEST,
    );
    expect(JSON.stringify(matrixRaw)).not.toMatch(/percent|percentage|%/iu);
    expect(
      corpus.manifest.vectors.filter(
        (vector) => vector.expected_disposition === 'reject',
      ).length,
    ).toBeGreaterThan(
      corpus.manifest.vectors.filter(
        (vector) => vector.expected_disposition === 'accept',
      ).length,
    );
  });

  it('executes every versioned vector and honors its provenance class', () => {
    for (const vector of corpus.manifest.vectors) {
      expect(vector.conformance_defining).toBe(
        [
          'normative_spec_vector',
          'independent_oracle_vector',
          'adversarial_reject_vector',
        ].includes(vector.provenance),
      );
      executeVector(vector);
    }
  });

  it('keeps every machine-referenced test path real', () => {
    const projectRoot = fileURLToPath(new URL('../../../', import.meta.url));
    for (const row of corpus.matrix.rows) {
      for (const reference of row.test_references) {
        expect(
          () => readFileSync(`${projectRoot}${reference}`, 'utf8'),
          `${row.rule_id}/${reference}`,
        ).not.toThrow();
      }
    }
    expect(REQUIRED_NON_CLAIMS).toContain('legal_authorship');
  });
});
