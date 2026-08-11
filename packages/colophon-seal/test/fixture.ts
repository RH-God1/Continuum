import { generateKeyPairSync, type KeyObject } from 'node:crypto';

import {
  CHECKPOINT_PROTOCOL,
  CLAIM_PROTOCOL,
  MERKLE_PROFILE,
  NON_EQUIVOCATION_POLICY_PROTOCOL,
  REQUIRED_NON_CLAIMS,
  SIGNATURE_PROFILE,
  STATUS_SNAPSHOT_PROTOCOL,
  TRANSPARENCY_RECEIPT_PROTOCOL,
  anchorSlotId,
  canonicalObjectDigest,
  compileSealBundle,
  contentCommitment,
  createCheckpointRecord,
  createClaimRecord,
  createInclusionProof,
  createConsistencyValidatedNonEquivocationReceipt,
  createSignedStatusSnapshot,
  createSignedTransparencyReceipt,
  createSignerPolicy,
  createTrustKey,
  createTrustStore,
  keyIdFromPublicKey,
  merkleTreeRoot,
  nonEquivocationPolicyDigest,
  signSignatureEvidence,
  summaryCommitment,
  workSubjectCommitment,
  BundlePayloadSchema,
  type SealBundle,
  type TrustStore,
  type VerificationContext,
  type NonEquivocationPolicy,
  type NonEquivocationVerificationInput,
} from '../src/index.js';

const keyPair = (): { readonly publicKey: KeyObject; readonly privateKey: KeyObject } =>
  generateKeyPairSync('ed25519');

export interface CompleteFixture {
  readonly bundle: SealBundle;
  readonly trustStore: TrustStore;
  readonly context: VerificationContext;
  readonly keys: {
    readonly controller: ReturnType<typeof keyPair>;
    readonly stewardA: ReturnType<typeof keyPair>;
    readonly stewardB: ReturnType<typeof keyPair>;
    readonly transparency: ReturnType<typeof keyPair>;
    readonly status: ReturnType<typeof keyPair>;
  };
}

export const createCompleteFixture = (options: {
  readonly selectedValidFrom?: string | null;
  readonly selectedValidUntil?: string | null;
  readonly verifiedAt?: string;
} = {}): CompleteFixture => {
  const keys = {
    controller: keyPair(),
    stewardA: keyPair(),
    stewardB: keyPair(),
    transparency: keyPair(),
    status: keyPair(),
  };
  const trustStore = createTrustStore({
    storeId: 'continuum-test-trust-store',
    createdAt: '2026-08-10T11:00:00.000Z',
    keys: [
      createTrustKey({
        publicKey: keys.controller.publicKey,
        principalId: 'controller-1',
        roles: ['controller'],
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
        trustBoundaryId: 'operator-boundary',
      }),
      createTrustKey({
        publicKey: keys.stewardA.publicKey,
        principalId: 'steward-a',
        roles: ['economic_stakeholder'],
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
        trustBoundaryId: 'steward-a-boundary',
      }),
      createTrustKey({
        publicKey: keys.stewardB.publicKey,
        principalId: 'steward-b',
        roles: ['economic_stakeholder'],
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
        trustBoundaryId: 'steward-b-boundary',
      }),
      createTrustKey({
        publicKey: keys.transparency.publicKey,
        principalId: 'transparency-1',
        roles: ['transparency_service'],
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
        trustBoundaryId: 'transparency-boundary',
      }),
      createTrustKey({
        publicKey: keys.status.publicKey,
        principalId: 'status-1',
        roles: ['status_authority'],
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
        trustBoundaryId: 'status-boundary',
      }),
    ],
  });

  const workSecret = Buffer.alloc(32, 0x5a);
  const contentSalt = Buffer.alloc(32, 0x21);
  const summarySalt = Buffer.alloc(32, 0x22);
  const workSubject = workSubjectCommitment(workSecret);
  const artifactCommitment = contentCommitment(
    Buffer.from('exact final artifact', 'utf8'),
    contentSalt,
  );
  const artifactSummaryCommitment = summaryCommitment(
    Buffer.from('agreed revenue scope', 'utf8'),
    summarySalt,
  );

  const observation = createClaimRecord({
    protocol: CLAIM_PROTOCOL,
    claim_id: 'claim-observation-1',
    workspace_id: 'workspace-1',
    project_id: 'project-1',
    work_subject_commitment: workSubject,
    claim_type: 'controller_observation',
    claim_version: 1,
    predicate: {
      observed_channel: 'operator_attested',
      provider_claim_status: 'unverified_external_attribution',
    },
    subject_refs: [],
    object_commitments: [artifactCommitment],
    evidence_refs: [],
    affected_principals: ['controller-1'],
    required_signer_roles: ['controller'],
    policy_version: 'observation-policy-v1',
    created_at_bucket: '2026-08-10T12:00:00.000Z',
    valid_from_bucket: null,
    valid_until_bucket: null,
    prior_claim_digest: null,
  });

  const selected = createClaimRecord({
    protocol: CLAIM_PROTOCOL,
    claim_id: 'claim-revenue-1',
    workspace_id: 'workspace-1',
    project_id: 'project-1',
    work_subject_commitment: workSubject,
    claim_type: 'revenue_split_agreed',
    claim_version: 1,
    predicate: {
      currency: 'USD',
      denominator: 100,
      distributions: [
        { principal_id: 'steward-a', units: 60 },
        { principal_id: 'steward-b', units: 40 },
      ],
      rounding: 'largest_remainder',
      scope: 'artifact-1',
    },
    subject_refs: ['steward-a', 'steward-b'],
    object_commitments: [artifactCommitment, artifactSummaryCommitment].sort(),
    evidence_refs: [observation.claim_digest],
    affected_principals: ['steward-a', 'steward-b'],
    required_signer_roles: ['economic_stakeholder'],
    policy_version: 'revenue-policy-v1',
    created_at_bucket: '2026-08-10T12:01:00.000Z',
    valid_from_bucket: options.selectedValidFrom ?? null,
    valid_until_bucket: options.selectedValidUntil ?? null,
    prior_claim_digest: null,
  });
  const signerPolicy = createSignerPolicy({
    policyVersion: 'revenue-policy-v1',
    claimType: 'revenue_split_agreed',
    requirements: [
      {
        role: 'economic_stakeholder',
        principalIds: ['steward-a', 'steward-b'],
      },
    ],
  });

  const observationSignature = signSignatureEvidence(
    {
      evidenceType: 'controller_attestation',
      subjectDigest: observation.claim_digest,
      signerPrincipalId: 'controller-1',
      signerRole: 'controller',
      signedAt: '2026-08-10T12:00:30.000Z',
    },
    keys.controller.privateKey,
  );
  const stewardASignature = signSignatureEvidence(
    {
      evidenceType: 'steward_attestation',
      subjectDigest: selected.claim_digest,
      signerPrincipalId: 'steward-a',
      signerRole: 'economic_stakeholder',
      signedAt: '2026-08-10T12:02:00.000Z',
    },
    keys.stewardA.privateKey,
  );
  const stewardBSignature = signSignatureEvidence(
    {
      evidenceType: 'steward_attestation',
      subjectDigest: selected.claim_digest,
      signerPrincipalId: 'steward-b',
      signerRole: 'economic_stakeholder',
      signedAt: '2026-08-10T12:03:00.000Z',
    },
    keys.stewardB.privateKey,
  );

  const treeLeaves = [observation.claim_digest, selected.claim_digest];
  const checkpoint = createCheckpointRecord({
    protocol: CHECKPOINT_PROTOCOL,
    work_subject_commitment: workSubject,
    checkpoint_sequence: 1,
    previous_checkpoint_digest: null,
    tree_size: treeLeaves.length,
    merkle_root: merkleTreeRoot(treeLeaves),
    status_head_digest: canonicalObjectDigest(
      'continuum.colophon.status-head.v1',
      { claim_digest: selected.claim_digest, status: 'active' },
    ),
    policy_version: 'revenue-policy-v1',
    created_at_bucket: '2026-08-10T12:05:00.000Z',
    signing_key_id: keyIdFromPublicKey(keys.controller.publicKey),
    crypto_suite_id: SIGNATURE_PROFILE,
    merkle_profile: MERKLE_PROFILE,
  });
  const checkpointSignature = signSignatureEvidence(
    {
      evidenceType: 'checkpoint_signature',
      subjectDigest: checkpoint.checkpoint_digest,
      signerPrincipalId: 'controller-1',
      signerRole: 'controller',
      signedAt: '2026-08-10T12:06:00.000Z',
    },
    keys.controller.privateKey,
  );
  const receipt = createSignedTransparencyReceipt({
    payload: {
      protocol: TRANSPARENCY_RECEIPT_PROTOCOL,
      receipt_id: 'receipt-1',
      service_id: 'transparency-1',
      anchor_slot_id: anchorSlotId(workSecret, 1),
      checkpoint_digest: checkpoint.checkpoint_digest,
      registration_time: '2026-08-10T12:07:00.000Z',
      policy_version: 'revenue-policy-v1',
    },
    signerPrincipalId: 'transparency-1',
    signedAt: '2026-08-10T12:07:30.000Z',
    privateKey: keys.transparency.privateKey,
  });
  const statusSnapshot = createSignedStatusSnapshot({
    payload: {
      protocol: STATUS_SNAPSHOT_PROTOCOL,
      snapshot_id: 'status-snapshot-1',
      claim_digest: selected.claim_digest,
      status: 'active',
      superseded_by: null,
      status_as_of: '2026-08-10T12:08:00.000Z',
      valid_until: '2026-08-10T13:00:00.000Z',
      authority_id: 'status-1',
      policy_version: 'revenue-policy-v1',
    },
    signerPrincipalId: 'status-1',
    signedAt: '2026-08-10T12:09:00.000Z',
    privateKey: keys.status.privateKey,
  });

  const nonClaims = [...REQUIRED_NON_CLAIMS].sort();
  const payload = BundlePayloadSchema.parse({
    bundle_id: 'bundle-complete-a4',
    generated_at: '2026-08-10T12:10:00.000Z',
    selected_claim_digest: selected.claim_digest,
    claims: [observation, selected].sort((left, right) =>
      left.claim_digest === right.claim_digest
        ? 0
        : left.claim_digest < right.claim_digest
          ? -1
          : 1,
    ),
    signer_policy: signerPolicy,
    signatures: [
      observationSignature,
      stewardASignature,
      stewardBSignature,
    ].sort((left, right) =>
      left.evidence_id === right.evidence_id
        ? 0
        : left.evidence_id < right.evidence_id
          ? -1
          : 1,
    ),
    checkpoint,
    previous_checkpoint: null,
    checkpoint_signature: checkpointSignature,
    inclusion_proof: createInclusionProof(treeLeaves, 1),
    consistency_proof: null,
    transparency_receipts: [receipt],
    status_snapshots: [statusSnapshot],
    audience_binding: {
      audience: 'auditor.example',
      purpose: 'verify exact revenue split before negotiation',
      challenge_nonce: 'nonce-001',
      issued_at: '2026-08-10T12:10:00.000Z',
      expires_at: '2026-08-10T13:00:00.000Z',
      status_as_of: '2026-08-10T12:08:00.000Z',
      required_assurance: 'A4_current_status_checked',
      compiler_policy_version: 'compiler-policy-v1',
    },
    leakage_report: {
      disclosed_claim_count: 2,
      disclosed_event_count: 2,
      time_precision: 'minute',
      work_tree_size_disclosed: true,
      transparency_log_position_disclosed: false,
      stable_identity_linkability: 'within_work',
      cross_bundle_linkability: 'possible',
      cross_work_linkability: 'none',
      work_relationships_disclosed: true,
      content_openings_disclosed: 0,
      summary_openings_disclosed: 0,
      hidden_content_commitments_count: 2,
      unproven_claims: nonClaims,
      status_freshness: 'fresh',
    },
    non_claims: nonClaims,
  });
  const bundle = compileSealBundle({
    payload,
    compilerPrincipalId: 'controller-1',
    compilerSignedAt: '2026-08-10T12:10:00.000Z',
    compilerPrivateKey: keys.controller.privateKey,
  });

  return {
    bundle,
    trustStore,
    context: {
      expectedAudience: 'auditor.example',
      expectedPurpose: 'verify exact revenue split before negotiation',
      expectedNonce: 'nonce-001',
      verifiedAt: options.verifiedAt ?? '2026-08-10T12:20:00.000Z',
    },
    keys,
  };
};

export interface NonEquivocationFixture extends CompleteFixture {
  readonly nonEquivocationInput: NonEquivocationVerificationInput;
  readonly nonEquivocationPolicy: NonEquivocationPolicy;
  readonly witnessPrincipalIds: readonly string[];
  readonly monitorPrincipalId: string | null;
}

export const createNonEquivocationFixture = (options: {
  readonly includeMonitor?: boolean;
  readonly includeExpiredExtraWitness?: boolean;
} = {}): NonEquivocationFixture => {
  const base = createCompleteFixture();
  const witnessA = keyPair();
  const witnessB = keyPair();
  const witnessC = keyPair();
  const monitor = keyPair();
  const includeMonitor = options.includeMonitor ?? false;
  const includeExpiredExtraWitness =
    options.includeExpiredExtraWitness ?? false;
  const witnessPrincipalIds = includeExpiredExtraWitness
    ? (['witness-a', 'witness-b', 'witness-c'] as const)
    : (['witness-a', 'witness-b'] as const);
  const monitorPrincipalId = includeMonitor ? 'monitor-a' : null;
  const policy = {
    protocol: NON_EQUIVOCATION_POLICY_PROTOCOL,
    policy_id: 'non-equivocation-policy-v1',
    policy_version: base.bundle.payload.checkpoint.checkpoint.policy_version,
    anchor_mode: 'witness_threshold',
    witness_principal_ids: [...witnessPrincipalIds],
    witness_threshold: 2,
    monitor_principal_ids: includeMonitor ? ['monitor-a'] : [],
    monitor_threshold: includeMonitor ? 1 : 0,
    require_consistency_validation: true,
  } satisfies NonEquivocationPolicy;
  const receipts = [
    createConsistencyValidatedNonEquivocationReceipt({
      bundle: base.bundle,
      policy,
      trustStore: base.trustStore,
      receiptId: 'neq-witness-a',
      receiptKind: 'witness',
      principalId: 'witness-a',
      observedAt: '2026-08-10T12:11:00.000Z',
      validUntil: '2026-08-10T12:59:00.000Z',
      signedAt: '2026-08-10T12:11:30.000Z',
      privateKey: witnessA.privateKey,
    }),
    createConsistencyValidatedNonEquivocationReceipt({
      bundle: base.bundle,
      policy,
      trustStore: base.trustStore,
      receiptId: 'neq-witness-b',
      receiptKind: 'witness',
      principalId: 'witness-b',
      observedAt: '2026-08-10T12:12:00.000Z',
      validUntil: '2026-08-10T12:59:00.000Z',
      signedAt: '2026-08-10T12:12:30.000Z',
      privateKey: witnessB.privateKey,
    }),
    ...(includeExpiredExtraWitness
      ? [
          createConsistencyValidatedNonEquivocationReceipt({
            bundle: base.bundle,
            policy,
            trustStore: base.trustStore,
            receiptId: 'neq-witness-c-expired',
            receiptKind: 'witness',
            principalId: 'witness-c',
            observedAt: '2026-08-10T12:13:00.000Z',
            validUntil: '2026-08-10T12:15:00.000Z',
            signedAt: '2026-08-10T12:13:30.000Z',
            privateKey: witnessC.privateKey,
          }),
        ]
      : []),
    ...(includeMonitor
      ? [
          createConsistencyValidatedNonEquivocationReceipt({
            bundle: base.bundle,
            policy,
            trustStore: base.trustStore,
            receiptId: 'neq-monitor-a',
            receiptKind: 'monitor',
            principalId: 'monitor-a',
            observedAt: '2026-08-10T12:13:00.000Z',
            validUntil: '2026-08-10T12:59:00.000Z',
            signedAt: '2026-08-10T12:13:30.000Z',
            privateKey: monitor.privateKey,
          }),
        ]
      : []),
  ].sort((left, right) =>
    left.payload.receipt_id === right.payload.receipt_id
      ? 0
      : left.payload.receipt_id < right.payload.receipt_id
        ? -1
        : 1,
  );
  const trustStore = createTrustStore({
    storeId: 'continuum-non-equivocation-test-store',
    createdAt: base.trustStore.created_at,
    keys: [
      ...base.trustStore.keys,
      createTrustKey({
        publicKey: witnessA.publicKey,
        principalId: 'witness-a',
        roles: ['witness'],
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
        trustBoundaryId: 'witness-a-boundary',
      }),
      createTrustKey({
        publicKey: witnessB.publicKey,
        principalId: 'witness-b',
        roles: ['witness'],
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
        trustBoundaryId: 'witness-b-boundary',
      }),
      ...(includeExpiredExtraWitness
        ? [
            createTrustKey({
              publicKey: witnessC.publicKey,
              principalId: 'witness-c',
              roles: ['witness'],
              validFrom: '2026-01-01T00:00:00.000Z',
              validUntil: '2027-01-01T00:00:00.000Z',
              trustBoundaryId: 'witness-c-boundary',
            }),
          ]
        : []),
      ...(includeMonitor
        ? [
            createTrustKey({
              publicKey: monitor.publicKey,
              principalId: 'monitor-a',
              roles: ['monitor'],
              validFrom: '2026-01-01T00:00:00.000Z',
              validUntil: '2027-01-01T00:00:00.000Z',
              trustBoundaryId: 'monitor-a-boundary',
            }),
          ]
        : []),
    ].sort((left, right) =>
      left.key_id === right.key_id ? 0 : left.key_id < right.key_id ? -1 : 1,
    ),
  });
  const nonEquivocationInput = {
    expected_policy_digest: nonEquivocationPolicyDigest(policy),
    policy,
    receipts,
  } satisfies NonEquivocationVerificationInput;
  return {
    ...base,
    trustStore,
    context: {
      ...base.context,
      nonEquivocationInput,
    },
    nonEquivocationInput,
    nonEquivocationPolicy: policy,
    witnessPrincipalIds,
    monitorPrincipalId,
  };
};
