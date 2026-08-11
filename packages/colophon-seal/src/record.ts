import {
  canonicalJson,
  cloneAndFreezeJson,
  type JsonValue,
} from '@continuum/memory-kernel';

import { STORED_SEAL_VERIFICATION_PROTOCOL } from './constants.js';
import { assertSealBundleIntegrity } from './bundle.js';
import { canonicalObjectDigest, type Sha256Digest } from './encoding.js';
import {
  NonEquivocationVerificationInputSchema,
  StoredSealVerificationSchema,
  type NonEquivocationVerificationInput,
  type StoredSealVerification,
} from './schemas.js';
import {
  assertTrustStoreIntegrity,
  trustStoreDigest,
} from './signatures.js';
import {
  assertVerifierReportIntegrity,
  verificationContextDigest,
  verifySealBundle,
  type VerificationContext,
} from './verifier.js';

const fail = (message: string): never => {
  throw new Error(message);
};

const normalizedNonEquivocationInput = (
  raw: unknown,
): NonEquivocationVerificationInput =>
  NonEquivocationVerificationInputSchema.parse(
    raw ?? {
      expected_policy_digest: null,
      policy: null,
      receipts: [],
    },
  );

export const sealBundleDigest = (raw: unknown): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon-seal.bundle.v1',
    assertSealBundleIntegrity(raw) as unknown as JsonValue,
  );

export const sealTrustStoreDigest = (raw: unknown): Sha256Digest =>
  trustStoreDigest(raw);

const verificationIdentityDigest = (input: {
  readonly workspaceId: string;
  readonly projectId: string;
  readonly bundleDigest: string;
  readonly trustStoreDigest: string;
  readonly context: VerificationContext;
  readonly nonEquivocationInput: NonEquivocationVerificationInput;
}): Sha256Digest =>
  canonicalObjectDigest('continuum.colophon-seal.verification-id.v2', {
    workspace_id: input.workspaceId,
    project_id: input.projectId,
    bundle_digest: input.bundleDigest,
    trust_store_digest: input.trustStoreDigest,
    expected_audience: input.context.expectedAudience,
    expected_purpose: input.context.expectedPurpose,
    expected_nonce: input.context.expectedNonce,
    verified_at: input.context.verifiedAt,
    non_equivocation_input: input.nonEquivocationInput as unknown as JsonValue,
  });

export const createStoredSealVerification = (input: {
  readonly authorityEventId: string;
  readonly proposalId: string;
  readonly workspaceId: string;
  readonly projectId: string;
  readonly bundle: unknown;
  readonly trustStore: unknown;
  readonly context: VerificationContext;
  readonly importedBy: string;
  readonly preparedAt: string;
}): StoredSealVerification => {
  const bundle = assertSealBundleIntegrity(input.bundle);
  const trustStore = assertTrustStoreIntegrity(input.trustStore);
  const selected = bundle.payload.claims.find(
    (record) => record.claim_digest === bundle.payload.selected_claim_digest,
  )!;
  if (
    selected.claim.workspace_id !== input.workspaceId ||
    selected.claim.project_id !== input.projectId
  ) {
    fail('selected claim crosses the requested Workspace or project');
  }
  const report = verifySealBundle(bundle, trustStore, input.context);
  if (report.overall_result === 'FAIL') {
    fail('a failed Seal verification cannot be imported as an authority record');
  }
  const bundleDigest = sealBundleDigest(bundle);
  const trustStoreDigest = sealTrustStoreDigest(trustStore);
  const nonEquivocationInput = normalizedNonEquivocationInput(
    input.context.nonEquivocationInput,
  );
  const identityDigest = verificationIdentityDigest({
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    bundleDigest,
    trustStoreDigest,
    context: input.context,
    nonEquivocationInput,
  });
  return cloneAndFreezeJson(
    StoredSealVerificationSchema.parse({
      protocol: STORED_SEAL_VERIFICATION_PROTOCOL,
      verification_id: `csv-${identityDigest.slice('sha256:'.length)}`,
      authority_event_id: input.authorityEventId,
      proposal_id: input.proposalId,
      workspace_id: input.workspaceId,
      project_id: input.projectId,
      bundle,
      bundle_digest: bundleDigest,
      trust_store: trustStore,
      trust_store_id: trustStore.store_id,
      trust_store_digest: trustStoreDigest,
      verification_context: {
        expected_audience: input.context.expectedAudience,
        expected_purpose: input.context.expectedPurpose,
        expected_nonce: input.context.expectedNonce,
        verified_at: input.context.verifiedAt,
        non_equivocation_input: nonEquivocationInput,
      },
      report,
      imported_by: input.importedBy,
      prepared_at: input.preparedAt,
    }),
  ) as StoredSealVerification;
};

export const assertStoredSealVerificationIntegrity = (
  raw: unknown,
): StoredSealVerification => {
  const record = StoredSealVerificationSchema.parse(raw);
  assertVerifierReportIntegrity(record.report);
  const bundle = assertSealBundleIntegrity(record.bundle);
  const trustStore = assertTrustStoreIntegrity(record.trust_store);
  if (sealBundleDigest(bundle) !== record.bundle_digest) {
    fail('stored Seal bundle digest mismatch');
  }
  if (
    trustStore.store_id !== record.trust_store_id ||
    sealTrustStoreDigest(trustStore) !== record.trust_store_digest
  ) {
    fail('stored Seal Trust Store identity or digest mismatch');
  }
  const selected = bundle.payload.claims.find(
    (claim) => claim.claim_digest === bundle.payload.selected_claim_digest,
  )!;
  if (
    selected.claim.workspace_id !== record.workspace_id ||
    selected.claim.project_id !== record.project_id
  ) {
    fail('stored Seal selected claim crosses its Workspace or project');
  }
  if (
    record.report.bundle_id !== bundle.payload.bundle_id ||
    record.report.selected_claim_digest !== bundle.payload.selected_claim_digest ||
    record.report.trust_store_id !== record.trust_store_id ||
    record.report.trust_store_digest !== record.trust_store_digest ||
    record.report.verification_context_digest !==
      verificationContextDigest({
        expectedAudience: record.verification_context.expected_audience,
        expectedPurpose: record.verification_context.expected_purpose,
        expectedNonce: record.verification_context.expected_nonce,
        verifiedAt: record.verification_context.verified_at,
        nonEquivocationInput:
          record.verification_context.non_equivocation_input,
      }) ||
    record.report.verified_at !== record.verification_context.verified_at ||
    record.report.overall_result === 'FAIL'
  ) {
    fail('stored Seal report does not bind the bundle or verification context');
  }
  const expectedPolicy =
    record.verification_context.non_equivocation_input.policy;
  if (
    record.report.non_equivocation.policy_digest !==
      record.verification_context.non_equivocation_input
        .expected_policy_digest ||
    record.report.non_equivocation.policy_id !==
      (expectedPolicy?.policy_id ?? null)
  ) {
    fail('stored Seal report does not bind the non-equivocation policy');
  }
  const suppliedReceiptIds = new Set(
    record.verification_context.non_equivocation_input.receipts.map(
      (receipt) => receipt.payload.receipt_id,
    ),
  );
  if (
    [...record.report.non_equivocation.qualifying_receipt_ids,
      ...record.report.non_equivocation.qualifying_monitor_ids].some(
      (receiptId) => !suppliedReceiptIds.has(receiptId),
    )
  ) {
    fail('stored Seal report cites non-equivocation evidence not present in its context');
  }
  const identityDigest = verificationIdentityDigest({
    workspaceId: record.workspace_id,
    projectId: record.project_id,
    bundleDigest: record.bundle_digest,
    trustStoreDigest: record.trust_store_digest,
    context: {
      expectedAudience: record.verification_context.expected_audience,
      expectedPurpose: record.verification_context.expected_purpose,
      expectedNonce: record.verification_context.expected_nonce,
      verifiedAt: record.verification_context.verified_at,
      nonEquivocationInput:
        record.verification_context.non_equivocation_input,
    },
    nonEquivocationInput:
      record.verification_context.non_equivocation_input,
  });
  if (record.verification_id !== `csv-${identityDigest.slice('sha256:'.length)}`) {
    fail('stored Seal verification identity mismatch');
  }
  const reproducedReport = verifySealBundle(bundle, trustStore, {
    expectedAudience: record.verification_context.expected_audience,
    expectedPurpose: record.verification_context.expected_purpose,
    expectedNonce: record.verification_context.expected_nonce,
    verifiedAt: record.verification_context.verified_at,
    nonEquivocationInput:
      record.verification_context.non_equivocation_input,
  });
  if (canonicalJson(reproducedReport) !== canonicalJson(record.report)) {
    fail('stored Seal report is not the exact result for its Trust Store and context');
  }
  return cloneAndFreezeJson(record) as StoredSealVerification;
};

export const storedSealVerificationDigest = (raw: unknown): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon-seal.stored-verification.v2',
    assertStoredSealVerificationIntegrity(raw) as unknown as JsonValue,
  );
