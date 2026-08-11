import {
  CanonicalTimestampSchema,
  ColophonProjectIdSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  UserIdSchema,
  WorkspaceIdSchema,
} from '@continuum/contracts';
import {
  StoredSealVerificationSchema,
  createStoredSealVerification,
  type VerificationContext,
} from '@continuum/colophon-seal';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { z } from 'zod';

import { colophonProjectSliceSha256 } from './colophon-controller.js';
import { deterministicId } from './ids.js';

export const COLOPHON_SEAL_IMPORT_CAPABILITY_ID =
  'colophon.seal.import' as const;

const fail = (message: string): never => {
  throw new Error(message);
};

export const ColophonSealImportPlanSchema = z
  .object({
    protocol: z.literal('continuum.colophon-seal-import-plan.experimental.v1'),
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    projectId: ColophonProjectIdSchema,
    capabilityId: z.literal(COLOPHON_SEAL_IMPORT_CAPABILITY_ID),
    verification: StoredSealVerificationSchema,
    presentation: z.record(z.string(), z.unknown()),
    presentationSha256: Sha256DigestSchema,
    projectSliceSha256: Sha256DigestSchema,
    preparedAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((plan, context) => {
    const expectedProposalId = deterministicId(
      'prp',
      'continuum.proposal.v1',
      [plan.workspaceId, plan.requestId],
    );
    const expectedEventId = deterministicId(
      'evt',
      'continuum.colophon-seal.import.v1',
      [expectedProposalId],
    );
    if (
      plan.verification.proposal_id !== expectedProposalId ||
      plan.verification.authority_event_id !== expectedEventId ||
      plan.verification.workspace_id !== plan.workspaceId ||
      plan.verification.project_id !== plan.projectId ||
      plan.verification.prepared_at !== plan.preparedAt
    ) {
      context.addIssue({
        code: 'custom',
        path: ['verification'],
        message: 'Seal verification crosses the deterministic plan boundary',
      });
    }
    if (
      sha256CanonicalJson(plan.presentation as unknown as JsonValue) !==
      plan.presentationSha256
    ) {
      context.addIssue({
        code: 'custom',
        path: ['presentationSha256'],
        message: 'Seal import presentation digest mismatch',
      });
    }
  });

export type ColophonSealImportPlan = z.infer<
  typeof ColophonSealImportPlanSchema
>;

export const parseColophonSealImportPlan = (
  raw: unknown,
): ColophonSealImportPlan => ColophonSealImportPlanSchema.parse(raw);

/**
 * Read-only verifier/compiler for the experimental Seal import path. It has
 * no signing key and performs no network work. Only ProposalGate execution
 * can persist the returned plan.
 */
export class ColophonSealController {
  readonly #store: ContinuumSQLiteStore;

  constructor(store: ContinuumSQLiteStore) {
    this.#store = store;
  }

  prepareImport(raw: {
    readonly requestId: string;
    readonly workspaceId: string;
    readonly projectId: string;
    readonly actorUserId: string;
    readonly at: string;
    readonly bundle: unknown;
    readonly trustStore: unknown;
    readonly verificationContext: VerificationContext;
  }): ColophonSealImportPlan {
    const requestId = RequestIdSchema.parse(raw.requestId);
    const workspaceId = WorkspaceIdSchema.parse(raw.workspaceId);
    const projectId = ColophonProjectIdSchema.parse(raw.projectId);
    const actorUserId = UserIdSchema.parse(raw.actorUserId);
    const preparedAt = CanonicalTimestampSchema.parse(raw.at);
    const project =
      this.#store.getColophonProject(workspaceId, projectId) ??
      fail(`Colophon project ${projectId} does not exist`);
    const proposalId = deterministicId('prp', 'continuum.proposal.v1', [
      workspaceId,
      requestId,
    ]);
    const authorityEventId = deterministicId(
      'evt',
      'continuum.colophon-seal.import.v1',
      [proposalId],
    );
    const verification = createStoredSealVerification({
      authorityEventId,
      proposalId,
      workspaceId,
      projectId,
      bundle: raw.bundle,
      trustStore: raw.trustStore,
      context: raw.verificationContext,
      importedBy: actorUserId,
      preparedAt,
    });
    if (
      this.#store
        .listColophonSealVerifications(workspaceId, projectId)
        .some(
          (existing) =>
            existing.verification_id === verification.verification_id,
        )
    ) {
      fail(`Seal verification ${verification.verification_id} already exists`);
    }
    const selected = verification.bundle.payload.claims.find(
      (record) =>
        record.claim_digest ===
        verification.bundle.payload.selected_claim_digest,
    )!;
    const presentation = cloneAndFreezeJson({
      action: 'Import experimentally verified Colophon Seal',
      verificationId: verification.verification_id,
      bundleId: verification.bundle.payload.bundle_id,
      bundleDigest: verification.bundle_digest,
      selectedClaimDigest:
        verification.bundle.payload.selected_claim_digest,
      selectedClaimType: selected.claim.claim_type,
      overallResult: verification.report.overall_result,
      requiredAssurance: verification.report.required_assurance,
      achievedAssurance: verification.report.achieved_assurance,
      evidenceLevel: verification.report.evidence_level,
      nonEquivocation: verification.report.non_equivocation,
      defectAssurance: verification.report.defect_assurance,
      trustIndependence: verification.report.trust_independence,
      independentCryptoReview:
        verification.report.independent_crypto_review,
      productionStatus: verification.report.production_status,
      productionSecurityApproval:
        verification.report.production_security_approval,
      productionGates: verification.report.production_gates,
      audience:
        verification.verification_context.expected_audience,
      purpose: verification.verification_context.expected_purpose,
      verifiedAt: verification.verification_context.verified_at,
      trustStoreId: verification.trust_store_id,
      trustStoreDigest: verification.trust_store_digest,
      nonClaims: verification.report.non_claims,
      warnings: verification.report.warnings,
      storageBoundary: {
        fullPureDataBundleStored: true,
        trustStoreKeysStored: false,
        signingPrivateKeysStored: false,
        projectTruthUpgraded: false,
        externalEffectsPerformed: false,
      },
    } as unknown as JsonValue) as JsonValue;
    return ColophonSealImportPlanSchema.parse({
      protocol: 'continuum.colophon-seal-import-plan.experimental.v1',
      requestId,
      workspaceId,
      projectId,
      capabilityId: COLOPHON_SEAL_IMPORT_CAPABILITY_ID,
      verification,
      presentation,
      presentationSha256: sha256CanonicalJson(presentation),
      projectSliceSha256: colophonProjectSliceSha256(projectId, project),
      preparedAt,
    });
  }
}
