export const CLAIM_PROTOCOL = 'continuum.colophon.claim.experimental-json.v1' as const;
export const SIGNER_POLICY_PROTOCOL =
  'continuum.colophon.signer-policy.experimental-json.v1' as const;
export const SIGNATURE_EVIDENCE_PROTOCOL =
  'continuum.colophon.signature-evidence.experimental-json.v1' as const;
export const TRUST_STORE_PROTOCOL =
  'continuum.colophon.trust-store.experimental-json.v1' as const;
export const CHECKPOINT_PROTOCOL =
  'continuum.colophon.checkpoint.experimental-json.v1' as const;
export const INCLUSION_PROOF_PROTOCOL =
  'continuum.colophon.inclusion-proof.rfc9162-sha256.experimental.v1' as const;
export const CONSISTENCY_PROOF_PROTOCOL =
  'continuum.colophon.consistency-proof.rfc9162-sha256.experimental.v1' as const;
export const TRANSPARENCY_RECEIPT_PROTOCOL =
  'continuum.colophon.transparency-receipt.experimental-json.v1' as const;
export const STATUS_SNAPSHOT_PROTOCOL =
  'continuum.colophon.status-snapshot.experimental-json.v1' as const;
export const BUNDLE_PROTOCOL =
  'continuum.colophon-seal.experimental-json.v1' as const;
export const BUNDLE_MANIFEST_PROTOCOL =
  'continuum.colophon-seal.manifest.experimental-json.v1' as const;
export const SIGNATURE_PROFILE =
  'continuum.ed25519-software.experimental.v1' as const;
export const MERKLE_PROFILE = 'RFC9162_SHA256' as const;
export const VERIFIER_PROTOCOL =
  'continuum.colophon-verifier.report.experimental.v2' as const;
export const VERIFIER_VERSION = '0.2.0-experimental' as const;
export const STORED_SEAL_VERIFICATION_PROTOCOL =
  'continuum.colophon-seal.stored-verification.experimental.v2' as const;
export const NON_EQUIVOCATION_POLICY_PROTOCOL =
  'continuum.colophon.non-equivocation-policy.experimental-json.v1' as const;
export const NON_EQUIVOCATION_RECEIPT_PROTOCOL =
  'continuum.colophon.non-equivocation-receipt.experimental-json.v1' as const;
export const ASSURANCE_PROGRAM_PROTOCOL =
  'continuum.colophon.assurance-program.experimental.v1' as const;
export const REJECT_COVERAGE_MATRIX_PROTOCOL =
  'continuum.colophon.reject-coverage-matrix.v1' as const;
export const VECTOR_MANIFEST_PROTOCOL =
  'continuum.colophon.conformance-vector-manifest.v1' as const;

export const MAX_BUNDLE_BYTES = 4 * 1024 * 1024;
export const MAX_BUNDLE_OBJECTS = 512;
export const MAX_TREE_LEAVES = 65_536;
export const MIN_COMMITMENT_SALT_BYTES = 16;
export const MAX_COMMITMENT_SALT_BYTES = 64;

export const CLAIM_TYPES = [
  'controller_observation',
  'provider_attribution_observed',
  'contribution_accepted',
  'credit_agreed',
  'revenue_split_agreed',
  'final_artifact_approved',
  'dispute_opened',
  'claim_corrected',
  'attestation_withdrawn',
  'key_compromised',
  'transparency_registered',
  'timestamp_existence',
] as const;

export const SIGNER_ROLES = [
  'controller',
  'accepting_steward',
  'credited_steward',
  'economic_stakeholder',
  'artifact_approver',
  'affected_party',
  'credential_holder',
  'credential_authority',
  'transparency_service',
  'status_authority',
  'timestamp_authority',
  'witness',
  'monitor',
  'anchor_service',
] as const;

/** Frozen §6.2 claim-type → eligible signer-role matrix. */
export const CLAIM_TYPE_ELIGIBLE_ROLES = Object.freeze({
  controller_observation: Object.freeze(['controller'] as const),
  provider_attribution_observed: Object.freeze(['controller'] as const),
  contribution_accepted: Object.freeze(['accepting_steward'] as const),
  credit_agreed: Object.freeze(['credited_steward'] as const),
  revenue_split_agreed: Object.freeze(['economic_stakeholder'] as const),
  final_artifact_approved: Object.freeze(['artifact_approver'] as const),
  dispute_opened: Object.freeze(['affected_party'] as const),
  // A correction must be signed through the authority role of the original
  // or replacement claim. Service/observer roles can never stand in for it.
  claim_corrected: Object.freeze([
    'controller',
    'accepting_steward',
    'credited_steward',
    'economic_stakeholder',
    'artifact_approver',
    'affected_party',
    'credential_holder',
    'credential_authority',
  ] as const),
  attestation_withdrawn: Object.freeze([
    'credential_holder',
    'credential_authority',
  ] as const),
  key_compromised: Object.freeze([
    'credential_holder',
    'credential_authority',
  ] as const),
  transparency_registered: Object.freeze(['transparency_service'] as const),
  timestamp_existence: Object.freeze(['timestamp_authority'] as const),
} satisfies Record<
  (typeof CLAIM_TYPES)[number],
  readonly (typeof SIGNER_ROLES)[number][]
>);

export const SIGNATURE_EVIDENCE_TYPES = [
  'controller_attestation',
  'steward_attestation',
  'checkpoint_signature',
  'bundle_compiler_signature',
  'transparency_receipt_signature',
  'status_snapshot_signature',
  'non_equivocation_witness_signature',
  'non_equivocation_monitor_signature',
  'non_equivocation_anchor_signature',
] as const;

export const CLAIM_STATUSES = [
  'active',
  'corrected',
  'superseded',
  'disputed',
  'withdrawn',
  'rights_changed',
  'boundary_breach_detected',
  'key_compromised',
] as const;

export const ASSURANCE_LEVELS = [
  'A0_observed',
  'A1_unilateral_attested',
  'A2_mutually_attested',
  'A3_transparency_anchored',
  'A4_current_status_checked',
] as const;

/**
 * Evidence, non-equivocation, defect assurance, and trust independence are
 * deliberately orthogonal. None of these arrays may be collapsed into a
 * single score or inferred from another axis.
 */
export const NON_EQUIVOCATION_LEVELS = [
  'N0_operator_only',
  'N1_externally_published',
  'N2_consistency_validated_and_anchored',
  'N3_independently_monitored',
] as const;

export const DEFECT_ASSURANCE_LEVELS = [
  'D0_basic_examples',
  'D1_normative_accept_and_reject_vectors',
  'D2_naive_oracles_property_testing_fuzzing',
  'D3_independently_reviewed_spec_and_corpus',
  'D4_independent_spec_implementation',
] as const;

export const TRUST_INDEPENDENCE_LEVELS = [
  'T0_official_binary_only',
  'T1_open_spec_and_open_verifier',
  'T2_independently_buildable_verifier',
  'T3_externally_maintained_implementation',
] as const;

export const INDEPENDENT_CRYPTO_REVIEW_LEVELS = [
  'none',
  'design',
  'implementation',
] as const;

export const PRODUCTION_STATUSES = [
  'experimental',
  'external_usable_candidate',
  'production_approved',
] as const;

export const CHECKPOINT_LIFECYCLE_STATES = [
  'constructed',
  'locally_verified',
  'pending_non_equivocation',
  'externally_anchored',
  'usable',
  'superseded',
  'disputed',
  'key_compromised',
] as const;

export const VECTOR_PROVENANCE_CLASSES = [
  'normative_spec_vector',
  'independent_oracle_vector',
  'adversarial_reject_vector',
  'implementation_regression_vector',
  'fuzz_discovered_vector',
] as const;

export const CONFORMANCE_PROVENANCE_CLASSES = Object.freeze([
  'normative_spec_vector',
  'independent_oracle_vector',
  'adversarial_reject_vector',
] as const);

export const CHECK_RESULTS = [
  'PASS',
  'FAIL',
  'PARTIAL',
  'STALE',
  'NOT_PROVEN',
] as const;

export const REQUIRED_NON_CLAIMS = Object.freeze([
  'legal_authorship',
  'originality',
  'copyright_ownership',
  'complete_contributor_list',
  'absence_of_hidden_events',
  'internal_mind_state',
  'provider_retention_or_deletion',
  'current_status_after_status_as_of',
] as const);
