import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { afterEach, describe, expect, it } from 'vitest';

import {
  CHECKPOINT_PROTOCOL,
  CLAIM_PROTOCOL,
  MERKLE_PROFILE,
  REQUIRED_NON_CLAIMS,
  SIGNATURE_PROFILE,
  BundlePayloadSchema,
  canonicalBytes,
  canonicalObjectDigest,
  compareCanonicalStrings,
  compileSealBundle,
  createCheckpointRecord,
  createClaimRecord,
  createInclusionProof,
  createSignerPolicy,
  createTrustKey,
  createTrustStore,
  keyIdFromPublicKey,
  merkleTreeRoot,
  serializeSealBundle,
  signSignatureEvidence,
  workSubjectCommitment,
  type SealBundle,
  type TrustStore,
} from '@continuum/colophon-seal';

const cliPath = fileURLToPath(new URL('../dist/src/cli.js', import.meta.url));
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

const fixture = (includeClaimSignature = true): {
  readonly bundle: SealBundle;
  readonly trustStore: TrustStore;
} => {
  const controller = generateKeyPairSync('ed25519');
  const counterparty = generateKeyPairSync('ed25519');
  const controllerTrustKey = createTrustKey({
    publicKey: controller.publicKey,
    principalId: 'controller-1',
    roles: ['controller'],
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: '2027-01-01T00:00:00.000Z',
  });
  const counterpartyTrustKey = createTrustKey({
    publicKey: counterparty.publicKey,
    principalId: 'counterparty-1',
    roles: ['controller'],
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: '2027-01-01T00:00:00.000Z',
  });
  const trustStore = createTrustStore({
    storeId: 'cli-trust-store',
    createdAt: '2026-08-10T11:00:00.000Z',
    keys: [controllerTrustKey, counterpartyTrustKey].sort((left, right) =>
      compareCanonicalStrings(left.key_id, right.key_id),
    ),
  });
  const claim = createClaimRecord({
    protocol: CLAIM_PROTOCOL,
    claim_id: 'cli-observation-1',
    workspace_id: 'workspace-1',
    project_id: 'project-1',
    work_subject_commitment: workSubjectCommitment(Buffer.alloc(32, 7)),
    claim_type: 'controller_observation',
    claim_version: 1,
    predicate: { channel: 'operator_attested' },
    subject_refs: [],
    object_commitments: [],
    evidence_refs: [],
    affected_principals: ['controller-1', 'counterparty-1'],
    required_signer_roles: ['controller'],
    policy_version: 'cli-policy-v1',
    created_at_bucket: '2026-08-10T12:00:00.000Z',
    valid_from_bucket: null,
    valid_until_bucket: null,
    prior_claim_digest: null,
  });
  const policy = createSignerPolicy({
    policyVersion: 'cli-policy-v1',
    claimType: 'controller_observation',
    requirements: [
      {
        role: 'controller',
        principalIds: ['controller-1', 'counterparty-1'],
      },
    ],
  });
  const claimSignature = signSignatureEvidence(
    {
      evidenceType: 'controller_attestation',
      subjectDigest: claim.claim_digest,
      signerPrincipalId: 'controller-1',
      signerRole: 'controller',
      signedAt: '2026-08-10T12:01:00.000Z',
    },
    controller.privateKey,
  );
  const counterpartySignature = signSignatureEvidence(
    {
      evidenceType: 'controller_attestation',
      subjectDigest: claim.claim_digest,
      signerPrincipalId: 'counterparty-1',
      signerRole: 'controller',
      signedAt: '2026-08-10T12:01:00.000Z',
    },
    counterparty.privateKey,
  );
  const root = merkleTreeRoot([claim.claim_digest]);
  const checkpoint = createCheckpointRecord({
    protocol: CHECKPOINT_PROTOCOL,
    work_subject_commitment: claim.claim.work_subject_commitment,
    checkpoint_sequence: 1,
    previous_checkpoint_digest: null,
    tree_size: 1,
    merkle_root: root,
    status_head_digest: canonicalObjectDigest(
      'continuum.colophon.status-head.v1',
      { empty: true },
    ),
    policy_version: 'cli-policy-v1',
    created_at_bucket: '2026-08-10T12:02:00.000Z',
    signing_key_id: keyIdFromPublicKey(controller.publicKey),
    crypto_suite_id: SIGNATURE_PROFILE,
    merkle_profile: MERKLE_PROFILE,
  });
  const checkpointSignature = signSignatureEvidence(
    {
      evidenceType: 'checkpoint_signature',
      subjectDigest: checkpoint.checkpoint_digest,
      signerPrincipalId: 'controller-1',
      signerRole: 'controller',
      signedAt: '2026-08-10T12:03:00.000Z',
    },
    controller.privateKey,
  );
  const nonClaims = [...REQUIRED_NON_CLAIMS].sort();
  const payload = BundlePayloadSchema.parse({
    bundle_id: includeClaimSignature ? 'cli-pass-bundle' : 'cli-partial-bundle',
    generated_at: '2026-08-10T12:04:00.000Z',
    selected_claim_digest: claim.claim_digest,
    claims: [claim],
    signer_policy: policy,
    signatures: includeClaimSignature
      ? [claimSignature, counterpartySignature].sort((left, right) =>
          compareCanonicalStrings(left.evidence_id, right.evidence_id),
        )
      : [],
    checkpoint,
    previous_checkpoint: null,
    checkpoint_signature: checkpointSignature,
    inclusion_proof: createInclusionProof([claim.claim_digest], 0),
    consistency_proof: null,
    transparency_receipts: [],
    status_snapshots: [],
    audience_binding: {
      audience: 'cli-auditor',
      purpose: 'offline verification test',
      challenge_nonce: 'cli-nonce-1',
      issued_at: '2026-08-10T12:04:00.000Z',
      expires_at: '2026-08-10T13:00:00.000Z',
      status_as_of: '2026-08-10T12:04:00.000Z',
      required_assurance: 'A0_observed',
      compiler_policy_version: 'cli-compiler-v1',
    },
    leakage_report: {
      disclosed_claim_count: 1,
      disclosed_event_count: 1,
      time_precision: 'minute',
      work_tree_size_disclosed: true,
      transparency_log_position_disclosed: false,
      stable_identity_linkability: 'within_work',
      cross_bundle_linkability: 'possible',
      cross_work_linkability: 'none',
      work_relationships_disclosed: false,
      content_openings_disclosed: 0,
      summary_openings_disclosed: 0,
      hidden_content_commitments_count: 0,
      unproven_claims: nonClaims,
      status_freshness: 'not_checked',
    },
    non_claims: nonClaims,
  });
  return {
    bundle: compileSealBundle({
      payload,
      compilerPrincipalId: 'controller-1',
      compilerSignedAt: '2026-08-10T12:04:00.000Z',
      compilerPrivateKey: controller.privateKey,
    }),
    trustStore,
  };
};

const writeFixture = async (includeClaimSignature = true) => {
  const directory = await mkdtemp(join(tmpdir(), 'continuum-colophon-cli-'));
  temporaryDirectories.push(directory);
  const current = fixture(includeClaimSignature);
  const bundlePath = join(directory, 'proof.colophon-seal');
  const trustPath = join(directory, 'trust-store.json');
  await writeFile(bundlePath, serializeSealBundle(current.bundle), { mode: 0o600 });
  await writeFile(trustPath, canonicalBytes(current.trustStore), { mode: 0o600 });
  return { directory, bundlePath, trustPath };
};

const run = (
  bundlePath: string,
  trustPath: string,
  nonce = 'cli-nonce-1',
  nonEquivocationPath?: string,
) =>
  spawnSync(
    process.execPath,
    [
      cliPath,
      '--bundle',
      bundlePath,
      '--trust-store',
      trustPath,
      '--audience',
      'cli-auditor',
      '--purpose',
      'offline verification test',
      '--nonce',
      nonce,
      '--at',
      '2026-08-10T12:20:00.000Z',
      ...(nonEquivocationPath === undefined
        ? []
        : ['--non-equivocation-input', nonEquivocationPath]),
    ],
    { encoding: 'utf8', shell: false, timeout: 5_000 },
  );

describe('built verifier CLI', () => {
  it('runs the real built process and exits zero only for PASS', async () => {
    const files = await writeFixture();
    const result = run(files.bundlePath, files.trustPath);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      overall_result: 'PASS',
      achieved_assurance: 'A2_mutually_attested',
      profile_status: 'experimental_not_for_production',
    });
  });

  it('uses exit code two for valid but not-proven evidence', async () => {
    const files = await writeFixture(false);
    const result = run(files.bundlePath, files.trustPath);
    expect(result.status, result.stderr).toBe(2);
    expect(JSON.parse(result.stdout)).toMatchObject({
      overall_result: 'NOT_PROVEN',
      achieved_assurance: null,
    });
  });

  it('fails a nonce replay with exit code one', async () => {
    const files = await writeFixture();
    const result = run(files.bundlePath, files.trustPath, 'wrong-nonce');
    expect(result.status, result.stderr).toBe(1);
    expect(JSON.parse(result.stdout).overall_result).toBe('FAIL');
  });

  it('accepts a separate canonical non-equivocation input without self-upgrading N0', async () => {
    const files = await writeFixture();
    const nonEquivocationPath = join(
      files.directory,
      'non-equivocation-input.json',
    );
    await writeFile(
      nonEquivocationPath,
      canonicalBytes({
        expected_policy_digest: null,
        policy: null,
        receipts: [],
      }),
      { mode: 0o600 },
    );
    const result = run(
      files.bundlePath,
      files.trustPath,
      'cli-nonce-1',
      nonEquivocationPath,
    );
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      overall_result: 'PASS',
      non_equivocation: {
        level: 'N0_operator_only',
        consistency_validated: false,
      },
    });
  });

  it('rejects symbolic links and noncanonical trust-store bytes', async () => {
    const files = await writeFixture();
    const bundleLink = join(files.directory, 'linked.colophon-seal');
    await symlink(files.bundlePath, bundleLink);
    const linked = run(bundleLink, files.trustPath);
    expect(linked.status).toBe(1);
    expect(linked.stderr).toMatch(/must not be a symbolic link/u);

    await writeFile(files.trustPath, '{}\n', { mode: 0o600 });
    const noncanonical = run(files.bundlePath, files.trustPath);
    expect(noncanonical.status).toBe(1);
    expect(noncanonical.stderr).toMatch(/exact experimental canonical/u);
  });

  it('rejects a FIFO without blocking in the lstat/open race boundary', async () => {
    const files = await writeFixture();
    const fifoPath = join(files.directory, 'racing-input.fifo');
    const created = spawnSync('/usr/bin/mkfifo', [fifoPath], {
      encoding: 'utf8',
      shell: false,
    });
    expect(created.status, created.stderr).toBe(0);

    const startedAt = Date.now();
    const result = run(fifoPath, files.trustPath);
    expect(result.status, String(result.error ?? result.stderr)).toBe(1);
    expect(Date.now() - startedAt).toBeLessThan(2_000);
    expect(result.stderr).toMatch(/regular file/u);
  });
});
