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

interface ColophonSealPresentationSource {
  readonly requestId: string;
  readonly workspaceId: string;
  readonly projectId: string;
  readonly capabilityId: typeof COLOPHON_SEAL_IMPORT_CAPABILITY_ID;
  readonly verification: z.infer<typeof StoredSealVerificationSchema>;
  readonly projectSliceSha256: string;
  readonly preparedAt: string;
}

export const colophonSealImportPresentation = (
  source: ColophonSealPresentationSource,
): Readonly<Record<string, JsonValue>> =>
  cloneAndFreezeJson({
    protocol: 'continuum.colophon-seal-confirmation-presentation.v1',
    requestId: source.requestId,
    workspaceId: source.workspaceId,
    projectId: source.projectId,
    capabilityId: source.capabilityId,
    projectSliceSha256: source.projectSliceSha256,
    preparedAt: source.preparedAt,
    verification: source.verification,
    storageBoundary: {
      fullPureDataBundleStored: true,
      trustStoreKeysStored: false,
      signingPrivateKeysStored: false,
      projectTruthUpgraded: false,
      externalEffectsPerformed: false,
    },
  } as unknown as JsonValue) as unknown as Readonly<Record<string, JsonValue>>;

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
    const authoritativePresentation = colophonSealImportPresentation(plan);
    if (
      sha256CanonicalJson(plan.presentation as unknown as JsonValue) !==
        plan.presentationSha256 ||
      sha256CanonicalJson(plan.presentation as unknown as JsonValue) !==
        sha256CanonicalJson(authoritativePresentation)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['presentation'],
        message:
          'Seal import presentation does not match the controller-derived verification presentation',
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
    const planWithoutPresentation = {
      protocol: 'continuum.colophon-seal-import-plan.experimental.v1',
      requestId,
      workspaceId,
      projectId,
      capabilityId: COLOPHON_SEAL_IMPORT_CAPABILITY_ID,
      verification,
      projectSliceSha256: colophonProjectSliceSha256(projectId, project),
      preparedAt,
    } as const;
    const presentation = colophonSealImportPresentation(
      planWithoutPresentation,
    );
    return ColophonSealImportPlanSchema.parse({
      ...planWithoutPresentation,
      presentation,
      presentationSha256: sha256CanonicalJson(presentation),
    });
  }
}
