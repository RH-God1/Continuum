import { generateKeyPairSync, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  CHECKPOINT_PROTOCOL,
  CLAIM_PROTOCOL,
  MERKLE_PROFILE,
  REQUIRED_NON_CLAIMS,
  SIGNATURE_PROFILE,
  BundlePayloadSchema,
  canonicalObjectDigest,
  compileSealBundle,
  createCheckpointRecord,
  createClaimRecord,
  createInclusionProof,
  createSignerPolicy,
  createTrustKey,
  createTrustStore,
  keyIdFromPublicKey,
  merkleTreeRoot,
  signSignatureEvidence,
  workSubjectCommitment,
} from '@continuum/colophon-seal';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import {
  createContinuumApiServer,
  type ContinuumApiServer,
} from '../src/index.js';

const WORKSPACE = 'wsp_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OPERATOR = 'usr_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MIND = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const OTHER_WORKSPACE = 'wsp_dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const running: ContinuumApiServer[] = [];
const TASK_TEMP_ROOT = fileURLToPath(
  new URL('../../../.agent-tmp/', import.meta.url),
);
mkdirSync(TASK_TEMP_ROOT, { recursive: true });
const CANONICAL_TASK_TEMP_ROOT = realpathSync(TASK_TEMP_ROOT);
const directories: string[] = [];

const taskDirectory = (): string => {
  const directory = realpathSync(
    mkdtempSync(join(CANONICAL_TASK_TEMP_ROOT, 'colophon-api-seal-')),
  );
  directories.push(directory);
  return directory;
};

afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
  for (const directory of directories.splice(0)) {
    if (!directory.startsWith(`${CANONICAL_TASK_TEMP_ROOT}/colophon-api-seal-`)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

const start = async (): Promise<string> => {
  const server = createContinuumApiServer({
    databasePath: ':memory:',
    allowInMemory: true,
    operatorUserId: OPERATOR,
    defaultWorkspaceId: WORKSPACE,
    mindId: null,
    webIndexPath: null,
  });
  running.push(server);
  const port = await server.start(0);
  return `http://127.0.0.1:${String(port)}`;
};

const startPersistent = async (
  databasePath: string,
  journalAnchorPath: string,
): Promise<{ readonly base: string; readonly instance: ContinuumApiServer }> => {
  const instance = createContinuumApiServer({
    databasePath,
    journalAnchorPath,
    operatorUserId: OPERATOR,
    defaultWorkspaceId: WORKSPACE,
    mindId: null,
    webIndexPath: null,
  });
  running.push(instance);
  const port = await instance.start(0);
  return {
    base: `http://127.0.0.1:${String(port)}`,
    instance,
  };
};

const stopTracked = async (instance: ContinuumApiServer): Promise<void> => {
  const index = running.indexOf(instance);
  if (index >= 0) running.splice(index, 1);
  await instance.stop();
};

const ws = (rest: string): string =>
  `/api/workspaces/${encodeURIComponent(WORKSPACE)}${rest}`;

const json = async (
  base: string,
  path: string,
  options?: RequestInit,
): Promise<{ status: number; body: any }> => {
  const response = await fetch(`${base}${path}`, options);
  return { status: response.status, body: await response.json() };
};

const post = (base: string, path: string, body: unknown) =>
  json(base, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body),
  });

const executePrepared = async (base: string, prepared: any) =>
  post(base, ws('/colophon/execute'), {
    requestId: prepared.requestId,
    renderedContextSha256: prepared.renderedContextSha256,
  });

const createApiSealFixture = (projectId: string) => {
  const keys = generateKeyPairSync('ed25519');
  const controllerId = 'controller-api-test';
  const timestamp = (offsetMs: number): string =>
    new Date(Date.now() + offsetMs).toISOString();
  const issuedAt = timestamp(-120_000);
  const claimCreatedAt = timestamp(-90_000);
  const claimSignedAt = timestamp(-80_000);
  const checkpointCreatedAt = timestamp(-70_000);
  const checkpointSignedAt = timestamp(-60_000);
  const generatedAt = timestamp(-50_000);
  const expiresAt = timestamp(600_000);
  const audience = 'continuum-local-api';
  const purpose = 'verify one experimental Colophon Seal before import';
  const nonce = `nonce-${randomUUID()}`;
  const trustStore = createTrustStore({
    storeId: `api-test-store-${randomUUID()}`,
    createdAt: issuedAt,
    keys: [
      createTrustKey({
        publicKey: keys.publicKey,
        principalId: controllerId,
        roles: ['controller'],
        validFrom: timestamp(-3_600_000),
        validUntil: timestamp(3_600_000),
      }),
    ],
  });
  const workSubject = workSubjectCommitment(Buffer.alloc(32, 0x41));
  const claim = createClaimRecord({
    protocol: CLAIM_PROTOCOL,
    claim_id: `api-observation-${randomUUID()}`,
    workspace_id: WORKSPACE,
    project_id: projectId,
    work_subject_commitment: workSubject,
    claim_type: 'controller_observation',
    claim_version: 1,
    predicate: {
      observation_scope: 'test-only local integration path',
      external_truth_status: 'not_proven',
    },
    subject_refs: [],
    object_commitments: [],
    evidence_refs: [],
    affected_principals: [controllerId],
    required_signer_roles: ['controller'],
    policy_version: 'api-observation-policy-v1',
    created_at_bucket: claimCreatedAt,
    valid_from_bucket: null,
    valid_until_bucket: null,
    prior_claim_digest: null,
  });
  const signerPolicy = createSignerPolicy({
    policyVersion: 'api-observation-policy-v1',
    claimType: 'controller_observation',
    requirements: [
      { role: 'controller', principalIds: [controllerId] },
    ],
  });
  const claimSignature = signSignatureEvidence(
    {
      evidenceType: 'controller_attestation',
      subjectDigest: claim.claim_digest,
      signerPrincipalId: controllerId,
      signerRole: 'controller',
      signedAt: claimSignedAt,
    },
    keys.privateKey,
  );
  const checkpoint = createCheckpointRecord({
    protocol: CHECKPOINT_PROTOCOL,
    work_subject_commitment: workSubject,
    checkpoint_sequence: 1,
    previous_checkpoint_digest: null,
    tree_size: 1,
    merkle_root: merkleTreeRoot([claim.claim_digest]),
    status_head_digest: canonicalObjectDigest(
      'continuum.colophon.status-head.v1',
      { claim_digest: claim.claim_digest, status: 'not_checked' },
    ),
    policy_version: 'api-observation-policy-v1',
    created_at_bucket: checkpointCreatedAt,
    signing_key_id: keyIdFromPublicKey(keys.publicKey),
    crypto_suite_id: SIGNATURE_PROFILE,
    merkle_profile: MERKLE_PROFILE,
  });
  const checkpointSignature = signSignatureEvidence(
    {
      evidenceType: 'checkpoint_signature',
      subjectDigest: checkpoint.checkpoint_digest,
      signerPrincipalId: controllerId,
      signerRole: 'controller',
      signedAt: checkpointSignedAt,
    },
    keys.privateKey,
  );
  const nonClaims = [...REQUIRED_NON_CLAIMS].sort();
  const payload = BundlePayloadSchema.parse({
    bundle_id: `api-bundle-${randomUUID()}`,
    generated_at: generatedAt,
    selected_claim_digest: claim.claim_digest,
    claims: [claim],
    signer_policy: signerPolicy,
    signatures: [claimSignature],
    checkpoint,
    previous_checkpoint: null,
    checkpoint_signature: checkpointSignature,
    inclusion_proof: createInclusionProof([claim.claim_digest], 0),
    consistency_proof: null,
    transparency_receipts: [],
    status_snapshots: [],
    audience_binding: {
      audience,
      purpose,
      challenge_nonce: nonce,
      issued_at: issuedAt,
      expires_at: expiresAt,
      status_as_of: generatedAt,
      required_assurance: 'A0_observed',
      compiler_policy_version: 'compiler-policy-v1',
    },
    leakage_report: {
      disclosed_claim_count: 1,
      disclosed_event_count: 1,
      time_precision: 'exact',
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
      compilerPrincipalId: controllerId,
      compilerSignedAt: generatedAt,
      compilerPrivateKey: keys.privateKey,
    }),
    trustStore,
    audience,
    purpose,
    nonce,
  };
};

describe('Continuum Colophon HTTP product path', () => {
  it('keeps preparation read-only, then runs an exact local handoff lineage', async () => {
    const base = await start();
    const create = await post(base, ws('/colophon/prepare'), {
      action: 'create_project',
      title: 'Afterlight',
      brief: 'A creator-directed collaboration with observable handoffs.',
      artifactTitle: 'Creator brief',
      mediaType: 'text/markdown',
      content: '# Afterlight\nA quiet archive at dawn.',
    });
    expect(create.status).toBe(200);
    expect(create.body).toMatchObject({
      capabilityId: 'colophon.project.create',
      verdict: 'CONFIRM_REQUIRED',
      eventKinds: ['created'],
      mutationStatus: 'prepared_not_executed',
      liveMindsCalls: 0,
      externalEffectsPerformed: 0,
    });
    const beforeExecution = await json(base, ws('/colophon'));
    expect(beforeExecution.body.projects).toHaveLength(0);

    const forged = await post(base, ws('/colophon/execute'), {
      requestId: create.body.requestId,
      renderedContextSha256: sha256CanonicalJson('forged screen'),
    });
    expect(forged.status).toBe(409);
    expect((await json(base, ws('/colophon'))).body.projects).toHaveLength(0);

    const created = await executePrepared(base, create.body);
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      outcome: 'confirmed_executed',
      liveMindsCalls: 0,
      externalEffectsPerformed: 0,
      project: {
        state: 'active',
        project: {
          legalAuthorshipCertified: false,
          claimStandard: 'Machine-verifiable Observed Contribution Lineage',
        },
      },
    });
    const projectId = created.body.project.project.projectId as string;
    const sourceArtifactId = created.body.project.artifacts[0]
      .artifactId as string;

    const statusBeforePreview = await json(base, '/api/status');
    const previewed = await post(base, ws('/colophon/capsules/preview'), {
      projectId,
      recipientMindId: MIND,
      recipientAlias: 'afterlight-concept-mind',
      purpose: 'Create one visual concept.',
      sourceArtifactId,
      allowedTask: {
        kind: 'concept',
        instruction: 'Return one concise Markdown concept.',
        outputMediaType: 'text/markdown',
        maxOutputBytes: 8_000,
      },
      minimalContext: [
        {
          contextId: 'creator.motif',
          origin: 'creator_context',
          sensitivity: 'creator_private',
          category: 'creative_constraint',
          text: 'Use reflected light only.',
        },
      ],
      excludedContext: [
        {
          contextId: 'creator.biography',
          reason: 'sensitive',
          replacementLabel: '[creator biography excluded]',
        },
      ],
      parentCapsuleId: null,
      leaseMinutes: 60,
    });
    expect(previewed.status).toBe(200);
    expect(previewed.body).toMatchObject({
      authorityEventsWritten: 0,
      liveMindsCalls: 0,
      preview: {
        status: 'prepared_not_disclosed',
        presentation: {
          disclosureBoundary: {
            continuumSentAnything: false,
            retentionStatus: 'provider_unknown',
            propagationStatus: 'unknown',
            leaseEnforcement: 'not_enforceable_externally',
          },
        },
      },
    });
    const statusAfterPreview = await json(base, '/api/status');
    expect(statusAfterPreview.body.store.colophonLineageEventCount).toBe(
      statusBeforePreview.body.store.colophonLineageEventCount,
    );

    const preview = previewed.body.preview;
    const attestation = await post(base, ws('/colophon/prepare'), {
      action: 'attest_capsule_disclosure',
      capsuleId: preview.capsule.capsuleId,
      disclosurePayloadSha256: preview.disclosurePayloadSha256,
    });
    expect(attestation.body.presentation).toMatchObject({
      protocol: 'continuum.colophon-confirmation-presentation.v1',
      capabilityId: 'colophon.capsule.disclose',
      events: [
        {
          body: {
            kind: 'capsule_approved',
            disclosureReceipt: {
              retention_status: 'provider_unknown',
              propagation_status: 'unknown',
              lease_enforcement: 'not_enforceable_externally',
              egress_mode: 'operator_mediated',
            },
          },
        },
      ],
    });
    expect((await executePrepared(base, attestation.body)).body.outcome).toBe(
      'confirmed_executed',
    );

    const contribution = await post(base, ws('/colophon/prepare'), {
      action: 'record_contribution',
      projectId,
      capsuleId: preview.capsule.capsuleId,
      role: 'original_concept',
      outputTitle: 'Reflected archive',
      outputMediaType: 'text/markdown',
      outputContent:
        'Every reflection carries a signed trace of the handoff before it.',
    });
    expect(contribution.body.eventKinds).toEqual(['contributed', 'derived']);
    const contributed = await executePrepared(base, contribution.body);
    expect(contributed.body.outcome).toBe('confirmed_executed');
    expect(contributed.body.project.contributions[0]).toMatchObject({
      evidenceClass: 'operator_attested',
      claimScope: 'observed_contribution_only',
      legalAuthorshipCertified: false,
      interactionId: null,
    });

    const detail = await json(
      base,
      ws(`/colophon/${encodeURIComponent(projectId)}`),
    );
    expect(detail.status).toBe(200);
    expect(detail.body.project.derivations).toHaveLength(1);
    const events = await json(
      base,
      ws(`/colophon/${encodeURIComponent(projectId)}/events`),
    );
    expect(events.body.events.map((event: any) => event.body.kind)).toEqual([
      'created',
      'capsule_approved',
      'contributed',
      'derived',
    ]);

    const replay = await executePrepared(base, contribution.body);
    expect(replay.status).toBe(410);

    const dispute = await post(base, ws('/colophon/prepare'), {
      action: 'dispute_contribution',
      projectId,
      contributionId:
        contributed.body.project.contributions[0].contributionId,
      reason: 'Check the observed return against the manually disclosed input.',
    });
    expect(dispute.body).toMatchObject({
      capabilityId: 'colophon.project.dispute',
      eventKinds: ['disputed'],
    });
    const disputed = await executePrepared(base, dispute.body);
    expect(disputed.body.project.state).toBe('disputed');
    const openDispute = disputed.body.project.disputes[0];
    expect(openDispute.status).toBe('open');

    const resolution = await post(base, ws('/colophon/prepare'), {
      action: 'resolve_dispute',
      projectId,
      disputeId: openDispute.disputeId,
      resolution: 'The operator verified the exact source and closed the dispute.',
    });
    expect(resolution.body.capabilityId).toBe(
      'colophon.project.dispute.resolve',
    );
    const resolved = await executePrepared(base, resolution.body);
    expect(resolved.body.project).toMatchObject({
      state: 'active',
      disputes: [
        {
          disputeId: openDispute.disputeId,
          status: 'resolved',
          resumeState: 'active',
          resolvedBy: OPERATOR,
        },
      ],
    });
  });

  it('exposes every Colophon capability from the same generated manifest', async () => {
    const base = await start();
    const manifest = await json(base, '/api/capabilities');
    const colophon = manifest.body.capabilities.filter((entry: any) =>
      entry.capabilityId.startsWith('colophon.'),
    );
    expect(colophon).toHaveLength(11);
    expect(
      colophon.every(
        (entry: any) =>
          entry.riskLevel === 'high' &&
          entry.requiresHumanConfirmation === true &&
          entry.effectDomain === 'lineage_authority',
      ),
    ).toBe(true);
  });

  it('cannot execute a prepared mutation through another Workspace route', async () => {
    const base = await start();
    const prepared = await post(base, ws('/colophon/prepare'), {
      action: 'create_project',
      title: 'Workspace-bound proof',
      brief: 'The prepare token must not cross its Workspace route.',
      artifactTitle: 'Source',
      mediaType: 'text/plain',
      content: 'Workspace A only.',
    });
    expect(prepared.status).toBe(200);

    const crossWorkspace = await post(
      base,
      `/api/workspaces/${encodeURIComponent(OTHER_WORKSPACE)}/colophon/execute`,
      {
        requestId: prepared.body.requestId,
        renderedContextSha256: prepared.body.renderedContextSha256,
      },
    );
    expect(crossWorkspace.status).toBe(410);
    expect((await json(base, ws('/colophon'))).body.projects).toHaveLength(0);

    const rightfulExecution = await executePrepared(base, prepared.body);
    expect(rightfulExecution.status).toBe(200);
    expect(rightfulExecution.body.outcome).toBe('confirmed_executed');
    expect((await json(base, ws('/colophon'))).body.projects).toHaveLength(1);
  });

  it('verifies, confirms, stores, lists, and refuses replay of a real signed Seal', async () => {
    const root = taskDirectory();
    const dataRoot = join(root, 'data');
    const anchorRoot = join(root, 'anchor');
    mkdirSync(dataRoot);
    mkdirSync(anchorRoot);
    const databasePath = join(dataRoot, 'continuum.sqlite');
    const journalAnchorPath = join(anchorRoot, 'journal-anchor.sqlite');
    const bootstrap = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath,
      allowJournalAnchorBootstrap: true,
    });
    bootstrap.recordWorkspaceOperatorBinding({
      protocol: 'continuum.workspace-operator-binding.v1',
      bindingId: `wob_${randomUUID()}`,
      bindingVersion: 1,
      workspaceId: WORKSPACE,
      operatorUserId: OPERATOR,
      supersedesBindingId: null,
      boundAt: new Date().toISOString(),
      reason: 'persistent API integration fixture operator',
    });
    bootstrap.close();
    const started = await startPersistent(databasePath, journalAnchorPath);
    const { base } = started;
    const create = await post(base, ws('/colophon/prepare'), {
      action: 'create_project',
      title: 'Seal integration',
      brief: 'Exercise the full local verification and authority path.',
      artifactTitle: 'Source',
      mediaType: 'text/plain',
      content: 'The signed evidence remains distinct from real-world truth.',
    });
    const created = await executePrepared(base, create.body);
    const projectId = created.body.project.project.projectId as string;
    const fixture = createApiSealFixture(projectId);
    const body = {
      projectId,
      bundle: fixture.bundle,
      trustStore: fixture.trustStore,
      expectedAudience: fixture.audience,
      expectedPurpose: fixture.purpose,
      expectedNonce: fixture.nonce,
    };
    const before = await json(base, '/api/status');

    const replayedNonce = await post(
      base,
      ws('/colophon/seals/verify'),
      { ...body, expectedNonce: 'nonce-replayed' },
    );
    expect(replayedNonce.status).toBe(200);
    expect(replayedNonce.body).toMatchObject({
      report: { overall_result: 'FAIL' },
      authorityEventsWritten: 0,
      trustStoreKeysStored: false,
      projectTruthUpgraded: false,
      externalEffectsPerformed: 0,
    });
    expect(
      (await json(base, '/api/status')).body.store
        .colophonSealVerificationCount,
    ).toBe(before.body.store.colophonSealVerificationCount);

    const malformedNonEquivocation = await post(
      base,
      ws('/colophon/seals/verify'),
      { ...body, nonEquivocationInput: {} },
    );
    expect(malformedNonEquivocation.status).toBe(200);
    expect(malformedNonEquivocation.body.report.overall_result).toBe('FAIL');
    expect(
      malformedNonEquivocation.body.report.checks.some(
        (check: { readonly error_code: string | null }) =>
          check.error_code === 'NEQ_INPUT_SCHEMA_INVALID',
      ),
    ).toBe(true);
    expect(
      (await json(base, '/api/status')).body.store
        .colophonSealVerificationCount,
    ).toBe(before.body.store.colophonSealVerificationCount);

    const verified = await post(base, ws('/colophon/seals/verify'), body);
    expect(verified.status).toBe(200);
    expect(verified.body.report).toMatchObject({
      overall_result: 'PASS',
      required_assurance: 'A0_observed',
      profile_status: 'experimental_not_for_production',
      independent_crypto_review: 'none',
      evidence_level: 'A1_unilateral_attested',
      non_equivocation: {
        level: 'N0_operator_only',
      },
      defect_assurance: {
        level: 'D2_naive_oracles_property_testing_fuzzing',
      },
      trust_independence: {
        level: 'T0_official_binary_only',
      },
      production_security_approval: false,
      production_status: 'experimental',
      identity_qualifiers: {
        legal_identity_verified: 'unknown',
      },
    });
    expect(
      verified.body.report.production_gates.every(
        (gate: { readonly eligible: boolean }) => !gate.eligible,
      ),
    ).toBe(true);

    const prepared = await post(base, ws('/colophon/seals/prepare'), body);
    expect(prepared.status).toBe(200);
    expect(prepared.body).toMatchObject({
      capabilityId: 'colophon.seal.import',
      verdict: 'CONFIRM_REQUIRED',
      verificationStatus: 'prepared_not_imported',
      trustStoreKeysRetainedInPreparedPlan: false,
      authorityEventsWritten: 0,
      externalEffectsPerformed: 0,
    });
    expect(prepared.body.presentation).toMatchObject({
      protocol: 'continuum.colophon-seal-confirmation-presentation.v1',
      verification: { report: { overall_result: 'PASS' } },
      storageBoundary: {
        fullPureDataBundleStored: true,
        trustStoreKeysStored: false,
        signingPrivateKeysStored: false,
        projectTruthUpgraded: false,
      },
    });

    const forged = await post(base, ws('/colophon/seals/execute'), {
      requestId: prepared.body.requestId,
      renderedContextSha256: sha256CanonicalJson('forged Seal screen'),
    });
    expect(forged.status).toBe(409);
    expect(
      (await json(base, '/api/status')).body.store
        .colophonSealVerificationCount,
    ).toBe(before.body.store.colophonSealVerificationCount);

    const imported = await post(base, ws('/colophon/seals/execute'), {
      requestId: prepared.body.requestId,
      renderedContextSha256: prepared.body.renderedContextSha256,
    });
    expect(imported.status).toBe(200);
    expect(imported.body).toMatchObject({
      outcome: 'confirmed_executed',
      projectTruthUpgraded: false,
      trustStoreKeysStored: false,
      externalEffectsPerformed: 0,
      verification: {
        overallResult: 'PASS',
        profileStatus: 'experimental_not_for_production',
      },
    });
    expect(JSON.stringify(imported.body)).not.toContain(
      'public_key_spki_base64url',
    );

    const listing = await json(
      base,
      ws(`/colophon/${encodeURIComponent(projectId)}/seals`),
    );
    expect(listing.status).toBe(200);
    expect(listing.body).toMatchObject({
      storedBundleIncludedInListing: false,
      trustStoreKeysStored: false,
      independentTrustStoreRequiredToReverify: true,
      projectTruthUpgraded: false,
    });
    expect(listing.body.verifications).toHaveLength(1);
    expect(JSON.stringify(listing.body)).not.toContain(
      'public_key_spki_base64url',
    );

    const replay = await post(base, ws('/colophon/seals/execute'), {
      requestId: prepared.body.requestId,
      renderedContextSha256: prepared.body.renderedContextSha256,
    });
    expect(replay.status).toBe(410);

    const healthyStatus = await json(base, '/api/status');
    expect(healthyStatus.body.store).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      journalTailAnchor: 'verified',
      colophonSealVerificationCount: 1,
    });
    await stopTracked(started.instance);

    const raw = new DatabaseSync(databasePath);
    const record = raw
      .prepare(
        `SELECT record_json FROM colophon_seal_verifications
         ORDER BY verification_sequence`,
      )
      .get() as { readonly record_json: string };
    // Public verification material is retained so the exact report can be
    // recomputed later; private key material remains forbidden.
    expect(record.record_json).toContain('public_key_spki_base64url');
    expect(record.record_json).not.toContain('private_key');
    expect(record.record_json).toContain(fixture.bundle.payload.bundle_id);
    expect(record.record_json).toContain('non_equivocation_input');
    expect(() =>
      raw.exec(
        `UPDATE colophon_seal_verifications
         SET record_digest = record_digest`,
      ),
    ).toThrow(/append-only/u);
    raw.close();

    const reopened = await startPersistent(databasePath, journalAnchorPath);
    const reopenedStatus = await json(reopened.base, '/api/status');
    expect(reopenedStatus.body.store).toMatchObject({
      mode: 'READ_WRITE',
      authorityIntegrity: 'verified',
      journalTailAnchor: 'verified',
      colophonSealVerificationCount: 1,
    });
    const reopenedListing = await json(
      reopened.base,
      ws(`/colophon/${encodeURIComponent(projectId)}/seals`),
    );
    expect(reopenedListing.body.verifications).toHaveLength(1);
    await stopTracked(reopened.instance);

    const tamper = new DatabaseSync(databasePath);
    tamper.exec('DROP TRIGGER colophon_seal_verifications_no_update');
    tamper.exec(
      `UPDATE colophon_seal_verifications
       SET record_digest = 'sha256:0000000000000000000000000000000000000000000000000000000000000000'`,
    );
    tamper.close();
    const failClosed = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath,
    });
    expect(failClosed.status().mode).toBe('READ_ONLY_INTEGRITY_FAILURE');
    expect(failClosed.status().authorityIntegrity).toBe('failed');
    expect(failClosed.status().issues.join('\n')).toMatch(
      /Colophon Seal|digest|anchor/iu,
    );
    failClosed.close();
  });
});
