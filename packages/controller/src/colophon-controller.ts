import { z } from 'zod';

import {
  BoundedLabelSchema,
  BoundedTextSchema,
  CanonicalTimestampSchema,
  ColophonArtifactIdSchema,
  ColophonLineageEventDraftSchema,
  ColophonProjectIdSchema,
  ContributionAllowedTaskSchema,
  ContributionCapsuleSchema,
  ContributionCapsuleIdSchema,
  ContributionContextAtomSchema,
  ContributionRecallClaimSchema,
  ExcludedContributionContextSchema,
  ObservedContributionRoleSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  UserIdSchema,
  WorkspaceIdSchema,
  type ColophonArtifact,
  type ColophonLineageEventDraft,
  type ColophonProjectProjection,
  type ContributionAllowedTask,
  type ContributionCapsule,
  type ContributionContextAtom,
  type ContributionRecallClaim,
  type ExcludedContributionContext,
  type ObservedContributionRole,
} from '@continuum/contracts';
import {
  assertMonotonicContextNarrowing,
  buildContributionRecallReconciliation,
  colophonArtifactContentSha256,
  contributionCapsuleSha256,
  contributionContextAtomSha256,
} from '@continuum/colophon';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { deterministicId } from './ids.js';

const fail = (message: string): never => {
  throw new Error(message);
};

export const COLOPHON_CONTROLLER_SERVICE_ID =
  'svc_c010f00d-0000-4000-8000-000000000001' as const;

export const COLOPHON_CAPABILITY_IDS = [
  'colophon.project.create',
  'colophon.capsule.disclose',
  'colophon.contribution.record',
  'colophon.project.approve',
  'colophon.project.dispute',
  'colophon.project.dispute.resolve',
  'colophon.project.publish',
  'colophon.boundary.change',
  'colophon.boundary.resolve',
  'colophon.recall.reconcile',
] as const;

export const ColophonCapabilityIdSchema = z.enum(COLOPHON_CAPABILITY_IDS);
export type ColophonCapabilityId = z.infer<
  typeof ColophonCapabilityIdSchema
>;

interface ColophonPresentationSource {
  readonly requestId: string;
  readonly workspaceId: string;
  readonly projectId: string;
  readonly capabilityId: ColophonCapabilityId;
  readonly events: readonly ColophonLineageEventDraft[];
  readonly projectSliceSha256: string;
  readonly preparedAt: string;
}

/**
 * The exact Colophon confirmation surface is derived only from the mutation
 * that will be committed and the authority slice it was prepared against.
 * A wire caller may carry a cached copy, but cannot author the copy or bless
 * a different screen by changing its digest alongside it.
 */
export const colophonMutationPresentation = (
  source: ColophonPresentationSource,
): Readonly<Record<string, JsonValue>> =>
  cloneAndFreezeJson({
    protocol: 'continuum.colophon-confirmation-presentation.v1',
    requestId: source.requestId,
    workspaceId: source.workspaceId,
    projectId: source.projectId,
    capabilityId: source.capabilityId,
    projectSliceSha256: source.projectSliceSha256,
    preparedAt: source.preparedAt,
    events: source.events,
  } as unknown as JsonValue) as unknown as Readonly<Record<string, JsonValue>>;

const ColophonMutationPlanSchema = z
  .object({
    protocol: z.literal('continuum.colophon-mutation-plan.v1'),
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    projectId: ColophonProjectIdSchema,
    capabilityId: ColophonCapabilityIdSchema,
    events: z.array(ColophonLineageEventDraftSchema).min(1).max(8),
    presentation: z.record(z.string(), z.unknown()),
    presentationSha256: Sha256DigestSchema,
    projectSliceSha256: Sha256DigestSchema,
    preparedAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const expectedProposalId = deterministicId(
      'prp',
      'continuum.proposal.v1',
      [value.workspaceId, value.requestId],
    );
    for (const [index, event] of value.events.entries()) {
      if (
        event.workspaceId !== value.workspaceId ||
        event.projectId !== value.projectId ||
        event.proposalId !== expectedProposalId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['events', index],
          message:
            'Colophon plan event crosses its workspace, project, or deterministic proposal boundary',
        });
      }
    }
    const presentation = cloneAndFreezeJson(
      value.presentation as unknown as JsonValue,
    ) as JsonValue;
    const authoritativePresentation = colophonMutationPresentation(value);
    if (
      sha256CanonicalJson(presentation) !== value.presentationSha256 ||
      sha256CanonicalJson(presentation) !==
        sha256CanonicalJson(authoritativePresentation)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['presentation'],
        message:
          'Colophon plan presentation does not match the controller-derived mutation presentation',
      });
    }
  });

export type ColophonMutationPlan = z.infer<
  typeof ColophonMutationPlanSchema
>;

export const parseColophonMutationPlan = (
  rawPlan: unknown,
): ColophonMutationPlan => ColophonMutationPlanSchema.parse(rawPlan);

export interface ColophonCapsulePreview {
  readonly protocol: 'continuum.colophon-capsule-preview.v1';
  readonly status: 'prepared_not_disclosed';
  readonly capsule: ContributionCapsule;
  readonly disclosurePayloadSha256: string;
  readonly presentation: JsonValue;
  readonly presentationSha256: string;
  readonly preparedAt: string;
}

export interface ContributionContextDraft {
  readonly contextId: string;
  readonly origin: ContributionContextAtom['origin'];
  readonly sensitivity: ContributionContextAtom['sensitivity'];
  readonly category: ContributionContextAtom['category'];
  readonly text: string;
}

interface RequestBase {
  readonly requestId: string;
  readonly workspaceId: string;
  readonly actorUserId: string;
  readonly at: string;
}

const mediaTypeSchema = z.enum([
  'text/plain',
  'text/markdown',
  'application/json',
]);

const idForEvent = (
  proposalId: string,
  kind: ColophonLineageEventDraft['body']['kind'],
  ordinal = 0,
): string =>
  deterministicId('evt', 'continuum.colophon-lineage-event.v1', [
    proposalId,
    kind,
    ordinal,
  ]);

const proposalIdFor = (workspaceId: string, requestId: string): string =>
  deterministicId('prp', 'continuum.proposal.v1', [workspaceId, requestId]);

const frozenPlan = (input: {
  requestId: string;
  workspaceId: string;
  projectId: string;
  capabilityId: ColophonCapabilityId;
  events: readonly ColophonLineageEventDraft[];
  presentation: JsonValue;
  projectSliceSha256: string;
  preparedAt: string;
}): ColophonMutationPlan => {
  const presentation = colophonMutationPresentation(input);
  return ColophonMutationPlanSchema.parse({
    protocol: 'continuum.colophon-mutation-plan.v1',
    requestId: RequestIdSchema.parse(input.requestId),
    workspaceId: WorkspaceIdSchema.parse(input.workspaceId),
    projectId: ColophonProjectIdSchema.parse(input.projectId),
    capabilityId: input.capabilityId,
    events: input.events,
    presentation,
    presentationSha256: sha256CanonicalJson(presentation),
    projectSliceSha256: Sha256DigestSchema.parse(input.projectSliceSha256),
    preparedAt: CanonicalTimestampSchema.parse(input.preparedAt),
  });
};

export const colophonProjectSliceSha256 = (
  projectId: string,
  projection: ColophonProjectProjection | null,
): string =>
  sha256CanonicalJson(
    cloneAndFreezeJson(
      projection === null
        ? ({ absent: projectId } as unknown as JsonValue)
        : (projection as unknown as JsonValue),
    ) as JsonValue,
  );

const artifactById = (
  projection: ColophonProjectProjection,
  artifactId: string,
): ColophonArtifact =>
  projection.artifacts.find((artifact) => artifact.artifactId === artifactId) ??
  fail(`artifact ${artifactId} is absent from Colophon project`);

const contextSourceSha256 = (
  projectId: string,
  draft: ContributionContextDraft,
  sourceArtifact: ColophonArtifact,
): string =>
  draft.origin === 'prior_artifact'
    ? sourceArtifact.contentSha256
    : sha256CanonicalJson({
        protocol: 'continuum.creator-context-input.v1',
        projectId,
        contextId: draft.contextId,
        sensitivity: draft.sensitivity,
        category: draft.category,
        text: draft.text,
      });

const buildContextAtom = (
  projectId: string,
  draft: ContributionContextDraft,
  sourceArtifact: ColophonArtifact,
): ContributionContextAtom => {
  const withoutDigest = ContributionContextAtomSchema.omit({
    contentSha256: true,
  }).parse({
    ...draft,
    sourceSha256: contextSourceSha256(projectId, draft, sourceArtifact),
  });
  return ContributionContextAtomSchema.parse({
    ...withoutDigest,
    contentSha256: contributionContextAtomSha256(withoutDigest),
  });
};

/**
 * Model-external Colophon planner. It performs no network activity and its
 * preview/plan methods never write SQLite. The ProposalGate owns the only
 * path that can turn one of these plans into authority.
 */
export class ColophonController {
  readonly #store: ContinuumSQLiteStore;

  constructor(store: ContinuumSQLiteStore) {
    this.#store = store;
  }

  #base(raw: RequestBase): RequestBase {
    return {
      requestId: RequestIdSchema.parse(raw.requestId),
      workspaceId: WorkspaceIdSchema.parse(raw.workspaceId),
      actorUserId: UserIdSchema.parse(raw.actorUserId),
      at: CanonicalTimestampSchema.parse(raw.at),
    };
  }

  #project(workspaceId: string, projectId: string): ColophonProjectProjection {
    const parsedProjectId = ColophonProjectIdSchema.parse(projectId);
    return (
      this.#store.getColophonProject(workspaceId, parsedProjectId) ??
      fail(`Colophon project ${parsedProjectId} does not exist`)
    );
  }

  prepareCreateProject(
    raw: RequestBase & {
      readonly title: string;
      readonly brief: string;
      readonly artifactTitle: string;
      readonly mediaType: ColophonArtifact['mediaType'];
      readonly content: string;
    },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const title = BoundedLabelSchema.parse(raw.title);
    const brief = BoundedTextSchema.parse(raw.brief);
    const artifactTitle = BoundedLabelSchema.parse(raw.artifactTitle);
    const mediaType = mediaTypeSchema.parse(raw.mediaType);
    const content = z.string().min(1).max(500_000).parse(raw.content);
    const projectId = deterministicId(
      'clp',
      'continuum.colophon-project.v1',
      [request.workspaceId, request.requestId],
    );
    if (this.#store.getColophonProject(request.workspaceId, projectId) !== null) {
      fail(`Colophon project ${projectId} already exists`);
    }
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const artifactId = deterministicId(
      'art',
      'continuum.colophon-artifact.v1',
      [projectId, request.requestId, 'initial'],
    );
    const event = ColophonLineageEventDraftSchema.parse({
      protocol: 'continuum.colophon-lineage-event.v1',
      eventId: idForEvent(proposalId, 'created'),
      workspaceId: request.workspaceId,
      projectId,
      proposalId,
      actor: { kind: 'human', principalId: request.actorUserId },
      body: {
        kind: 'created',
        project: {
          protocol: 'continuum.colophon-project.v1',
          projectId,
          workspaceId: request.workspaceId,
          title,
          brief,
          creatorUserId: request.actorUserId,
          claimStandard: 'Machine-verifiable Observed Contribution Lineage',
          contextMinimizationMethod: 'Policy-constrained Context Minimization',
          legalAuthorshipCertified: false,
          createdAt: request.at,
        },
        initialArtifact: {
          protocol: 'continuum.colophon-artifact.v1',
          artifactId,
          projectId,
          workspaceId: request.workspaceId,
          version: 1,
          title: artifactTitle,
          mediaType,
          content,
          contentSha256: colophonArtifactContentSha256(content),
          createdBy: { kind: 'human', userId: request.actorUserId },
          createdAt: request.at,
        },
      },
      occurredAt: request.at,
    });
    return frozenPlan({
      ...request,
      projectId,
      capabilityId: 'colophon.project.create',
      events: [event],
      projectSliceSha256: colophonProjectSliceSha256(projectId, null),
      presentation: {
        action: 'Create Colophon project',
        project: event.body.kind === 'created' ? event.body.project : null,
        initialArtifact:
          event.body.kind === 'created' ? event.body.initialArtifact : null,
        claimBoundary: {
          observedLineageOnly: true,
          legalAuthorshipCertified: false,
          externalPublicationPerformed: false,
        },
      },
      preparedAt: request.at,
    });
  }

  previewContributionCapsule(
    raw: RequestBase & {
      readonly projectId: string;
      readonly recipientMindId: string;
      readonly recipientAlias: string;
      readonly purpose: string;
      readonly sourceArtifactId: string;
      readonly allowedTask: ContributionAllowedTask;
      readonly minimalContext: readonly ContributionContextDraft[];
      readonly excludedContext: readonly ExcludedContributionContext[];
      readonly parentCapsuleId: string | null;
      readonly leaseMinutes: number;
    },
  ): ColophonCapsulePreview {
    const request = this.#base(raw);
    const project = this.#project(request.workspaceId, raw.projectId);
    if (project.state !== 'active' || project.handoffsPaused) {
      fail('Contribution Capsule preview requires an active unpaused project');
    }
    const sourceArtifact = artifactById(
      project,
      ColophonArtifactIdSchema.parse(raw.sourceArtifactId),
    );
    const parentCapsuleId =
      raw.parentCapsuleId === null
        ? null
        : ContributionCapsuleIdSchema.parse(raw.parentCapsuleId);
    const parent =
      parentCapsuleId === null
        ? null
        : (project.capsules.find(
            (capsule) => capsule.capsuleId === parentCapsuleId,
          ) ?? fail(`parent capsule ${parentCapsuleId} does not exist`));
    const leaseMinutes = z.number().int().min(1).max(1_440).parse(raw.leaseMinutes);
    const capsule: ContributionCapsule = {
      protocol: 'continuum.contribution-capsule.v1',
      capsuleId: deterministicId(
        'cpc',
        'continuum.contribution-capsule.v1',
        [project.project.projectId, request.requestId],
      ),
      projectId: project.project.projectId,
      workspaceId: request.workspaceId,
      recipientMindId: z.string().uuid().parse(raw.recipientMindId),
      recipientAlias: BoundedLabelSchema.parse(raw.recipientAlias),
      purpose: z.string().min(1).max(2_000).parse(raw.purpose),
      sourceArtifactHash: sourceArtifact.contentSha256,
      allowedTask: ContributionAllowedTaskSchema.parse(raw.allowedTask),
      minimalContext: raw.minimalContext.map((draft) =>
        buildContextAtom(project.project.projectId, draft, sourceArtifact),
      ),
      excludedContext: raw.excludedContext.map((entry) =>
        ExcludedContributionContextSchema.parse(entry),
      ),
      parentCapsuleId,
      parentCapsuleSha256:
        parent === null ? null : contributionCapsuleSha256(parent),
      userApprovedAt: request.at,
      leaseExpiresAt: new Date(
        Date.parse(request.at) + leaseMinutes * 60_000,
      ).toISOString(),
      createdAt: request.at,
    };
    const parsedCapsule = ContributionCapsuleSchema.parse(capsule);
    // The operator may disclose this payload before an authority event exists,
    // so a child Capsule must pass the privacy proof at preview time. Repeating
    // the same check in the reducer still protects replay and non-UI callers.
    if (parent !== null) {
      assertMonotonicContextNarrowing(parent, parsedCapsule);
    }
    const disclosurePayload = cloneAndFreezeJson(
      parsedCapsule as unknown as JsonValue,
    ) as JsonValue;
    const presentation = cloneAndFreezeJson({
      action: 'Prepare exact operator-mediated handoff',
      status: 'prepared_not_disclosed',
      capsule: disclosurePayload,
      disclosureBoundary: {
        continuumSentAnything: false,
        retentionStatus: 'provider_unknown',
        propagationStatus: 'unknown',
        leaseEnforcement: 'not_enforceable_externally',
        instruction:
          'Copy this exact Capsule to the named Mind. Return only after the handoff actually occurred.',
      },
    } as unknown as JsonValue) as JsonValue;
    return cloneAndFreezeJson({
      protocol: 'continuum.colophon-capsule-preview.v1',
      status: 'prepared_not_disclosed',
      capsule: disclosurePayload,
      disclosurePayloadSha256: contributionCapsuleSha256(parsedCapsule),
      presentation,
      presentationSha256: sha256CanonicalJson(presentation),
      preparedAt: request.at,
    } as unknown as JsonValue) as unknown as ColophonCapsulePreview;
  }

  prepareCapsuleDisclosure(
    raw: RequestBase & { readonly capsule: ContributionCapsule },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const capsule = ContributionCapsuleSchema.parse(raw.capsule);
    const project = this.#project(request.workspaceId, capsule.projectId);
    if (project.capsules.some((entry) => entry.capsuleId === capsule.capsuleId)) {
      fail(`capsule ${capsule.capsuleId} was already disclosed`);
    }
    if (request.at > capsule.leaseExpiresAt) {
      fail('Contribution Capsule lease expired before disclosure attestation');
    }
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const disclosureReceipt = {
      protocol: 'continuum.disclosure-receipt.v1' as const,
      disclosureReceiptId: deterministicId(
        'dsr',
        'continuum.disclosure-receipt.v1',
        [proposalId, capsule.capsuleId],
      ),
      projectId: capsule.projectId,
      workspaceId: request.workspaceId,
      capsuleId: capsule.capsuleId,
      disclosed_to: capsule.recipientMindId,
      disclosed_at: request.at,
      content_hash: contributionCapsuleSha256(capsule),
      purpose: capsule.purpose,
      retention_status: 'provider_unknown' as const,
      propagation_status: 'unknown' as const,
      lease_enforcement: 'not_enforceable_externally' as const,
      egress_mode: 'operator_mediated' as const,
    };
    const event = ColophonLineageEventDraftSchema.parse({
      protocol: 'continuum.colophon-lineage-event.v1',
      eventId: idForEvent(proposalId, 'capsule_approved'),
      workspaceId: request.workspaceId,
      projectId: capsule.projectId,
      proposalId,
      actor: { kind: 'human', principalId: request.actorUserId },
      body: { kind: 'capsule_approved', capsule, disclosureReceipt },
      occurredAt: request.at,
    });
    return frozenPlan({
      ...request,
      projectId: capsule.projectId,
      capabilityId: 'colophon.capsule.disclose',
      events: [event],
      projectSliceSha256: colophonProjectSliceSha256(
        project.project.projectId,
        project,
      ),
      presentation: {
        action: 'Attest exact Capsule disclosure',
        attestation:
          'I confirm that I manually disclosed this exact Capsule to the named Mind.',
        capsule,
        disclosureReceipt,
        providerBoundary: {
          retention_status: 'provider_unknown',
          propagation_status: 'unknown',
          lease_enforcement: 'not_enforceable_externally',
          continuumSentAnything: false,
        },
      },
      preparedAt: request.at,
    });
  }

  prepareContribution(
    raw: RequestBase & {
      readonly projectId: string;
      readonly capsuleId: string;
      readonly role: ObservedContributionRole;
      readonly outputTitle: string;
      readonly outputMediaType: ColophonArtifact['mediaType'];
      readonly outputContent: string;
    },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const project = this.#project(request.workspaceId, raw.projectId);
    const capsuleId = ContributionCapsuleIdSchema.parse(raw.capsuleId);
    const capsule =
      project.capsules.find((entry) => entry.capsuleId === capsuleId) ??
      fail(`capsule ${capsuleId} has no disclosure receipt`);
    if (
      project.contributions.some((entry) => entry.capsuleId === capsuleId)
    ) {
      fail(`capsule ${capsuleId} already has an observed contribution`);
    }
    const inputArtifact =
      project.artifacts.find(
        (artifact) => artifact.contentSha256 === capsule.sourceArtifactHash,
      ) ?? fail('capsule input artifact no longer exists');
    const role = ObservedContributionRoleSchema.parse(raw.role);
    const outputContent = z.string().min(1).max(500_000).parse(raw.outputContent);
    if (Buffer.byteLength(outputContent, 'utf8') > capsule.allowedTask.maxOutputBytes) {
      fail('contribution output exceeds the Capsule maxOutputBytes boundary');
    }
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const outputArtifactId = deterministicId(
      'art',
      'continuum.colophon-artifact.v1',
      [project.project.projectId, proposalId, 'output'],
    );
    const contributionId = deterministicId(
      'ctr',
      'continuum.observed-contribution.v1',
      [project.project.projectId, proposalId],
    );
    const outputArtifact: ColophonArtifact = {
      protocol: 'continuum.colophon-artifact.v1',
      artifactId: outputArtifactId,
      projectId: project.project.projectId,
      workspaceId: request.workspaceId,
      version: 1,
      title: BoundedLabelSchema.parse(raw.outputTitle),
      mediaType: mediaTypeSchema.parse(raw.outputMediaType),
      content: outputContent,
      contentSha256: colophonArtifactContentSha256(outputContent),
      createdBy: {
        kind: 'mind',
        mindId: capsule.recipientMindId,
        alias: capsule.recipientAlias,
        evidenceClass: 'operator_attested',
      },
      createdAt: request.at,
    };
    const contribution = {
      protocol: 'continuum.observed-contribution.v1' as const,
      contributionId,
      projectId: project.project.projectId,
      workspaceId: request.workspaceId,
      capsuleId,
      mindId: capsule.recipientMindId,
      alias: capsule.recipientAlias,
      role,
      inputArtifactId: inputArtifact.artifactId,
      inputArtifactHash: inputArtifact.contentSha256,
      outputArtifactId,
      outputArtifactHash: outputArtifact.contentSha256,
      interactionId: null,
      replyFingerprint: null,
      evidenceClass: 'operator_attested' as const,
      claimScope: 'observed_contribution_only' as const,
      legalAuthorshipCertified: false as const,
      observedAt: request.at,
    };
    const relation =
      role === 'original_concept'
        ? 'concept_from'
        : role === 'adaptation'
          ? 'adapted_from'
          : role === 'edit'
            ? 'edited_from'
            : 'derived_from';
    const events = [
      ColophonLineageEventDraftSchema.parse({
        protocol: 'continuum.colophon-lineage-event.v1',
        eventId: idForEvent(proposalId, 'contributed'),
        workspaceId: request.workspaceId,
        projectId: project.project.projectId,
        proposalId,
        actor: { kind: 'human', principalId: request.actorUserId },
        body: { kind: 'contributed', contribution, outputArtifact },
        occurredAt: request.at,
      }),
      ColophonLineageEventDraftSchema.parse({
        protocol: 'continuum.colophon-lineage-event.v1',
        eventId: idForEvent(proposalId, 'derived', 1),
        workspaceId: request.workspaceId,
        projectId: project.project.projectId,
        proposalId,
        actor: {
          kind: 'controller',
          principalId: COLOPHON_CONTROLLER_SERVICE_ID,
        },
        body: {
          kind: 'derived',
          derivation: {
            protocol: 'continuum.artifact-derivation.v1',
            derivationId: deterministicId(
              'drv',
              'continuum.artifact-derivation.v1',
              [contributionId],
            ),
            projectId: project.project.projectId,
            workspaceId: request.workspaceId,
            contributionId,
            fromArtifactId: inputArtifact.artifactId,
            toArtifactId: outputArtifactId,
            relation,
            recordedAt: request.at,
          },
        },
        occurredAt: request.at,
      }),
    ];
    return frozenPlan({
      ...request,
      projectId: project.project.projectId,
      capabilityId: 'colophon.contribution.record',
      events,
      projectSliceSha256: colophonProjectSliceSha256(
        project.project.projectId,
        project,
      ),
      presentation: {
        action: 'Record operator-attested Mind contribution',
        capsuleId,
        contribution,
        outputArtifact,
        derivation:
          events[1]?.body.kind === 'derived'
            ? events[1].body.derivation
            : null,
        claimBoundary: {
          evidenceClass: 'operator_attested',
          observedContributionOnly: true,
          legalAuthorshipCertified: false,
          auditedMindsInteractionClaimed: false,
        },
      },
      preparedAt: request.at,
    });
  }

  prepareApproval(
    raw: RequestBase & {
      readonly projectId: string;
      readonly artifactId: string;
      readonly note: string | null;
    },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const project = this.#project(request.workspaceId, raw.projectId);
    const artifact = artifactById(
      project,
      ColophonArtifactIdSchema.parse(raw.artifactId),
    );
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const note =
      raw.note === null ? null : z.string().min(1).max(2_000).parse(raw.note);
    const event = ColophonLineageEventDraftSchema.parse({
      protocol: 'continuum.colophon-lineage-event.v1',
      eventId: idForEvent(proposalId, 'approved'),
      workspaceId: request.workspaceId,
      projectId: project.project.projectId,
      proposalId,
      actor: { kind: 'human', principalId: request.actorUserId },
      body: {
        kind: 'approved',
        artifactId: artifact.artifactId,
        approvedBy: request.actorUserId,
        note,
      },
      occurredAt: request.at,
    });
    return frozenPlan({
      ...request,
      projectId: project.project.projectId,
      capabilityId: 'colophon.project.approve',
      events: [event],
      projectSliceSha256: colophonProjectSliceSha256(
        project.project.projectId,
        project,
      ),
      presentation: {
        action: 'Approve selected Colophon artifact',
        artifact,
        note,
        approvedBy: request.actorUserId,
      },
      preparedAt: request.at,
    });
  }

  prepareDispute(
    raw: RequestBase & {
      readonly projectId: string;
      readonly contributionId: string;
      readonly reason: string;
    },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const project = this.#project(request.workspaceId, raw.projectId);
    const contribution =
      project.contributions.find(
        (entry) => entry.contributionId === raw.contributionId,
      ) ?? fail(`contribution ${raw.contributionId} does not exist`);
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const dispute = {
      protocol: 'continuum.lineage-dispute.v1' as const,
      disputeId: deterministicId('lnd', 'continuum.lineage-dispute.v1', [
        project.project.projectId,
        proposalId,
      ]),
      projectId: project.project.projectId,
      workspaceId: request.workspaceId,
      contributionId: contribution.contributionId,
      raisedBy: request.actorUserId,
      reason: BoundedTextSchema.parse(raw.reason),
      status: 'open' as const,
      raisedAt: request.at,
    };
    const event = ColophonLineageEventDraftSchema.parse({
      protocol: 'continuum.colophon-lineage-event.v1',
      eventId: idForEvent(proposalId, 'disputed'),
      workspaceId: request.workspaceId,
      projectId: project.project.projectId,
      proposalId,
      actor: { kind: 'human', principalId: request.actorUserId },
      body: { kind: 'disputed', dispute },
      occurredAt: request.at,
    });
    return frozenPlan({
      ...request,
      projectId: project.project.projectId,
      capabilityId: 'colophon.project.dispute',
      events: [event],
      projectSliceSha256: colophonProjectSliceSha256(
        project.project.projectId,
        project,
      ),
      presentation: {
        action: 'Raise lineage dispute without rewriting history',
        contribution,
        dispute,
      },
      preparedAt: request.at,
    });
  }

  prepareDisputeResolution(
    raw: RequestBase & {
      readonly projectId: string;
      readonly disputeId: string;
      readonly resolution: string;
    },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const project = this.#project(request.workspaceId, raw.projectId);
    const openDispute =
      project.disputes.find(
        (entry) =>
          entry.disputeId === raw.disputeId && entry.status === 'open',
      ) ?? fail(`open dispute ${raw.disputeId} does not exist`);
    if (project.state !== 'disputed') {
      fail('a dispute can be resolved only while the project is disputed');
    }
    const resumeState =
      project.publishedArtifactId !== null
        ? 'published'
        : project.selectedArtifactId !== null
          ? 'approved'
          : 'active';
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const resolvedDispute = {
      ...openDispute,
      status: 'resolved' as const,
      resolvedBy: request.actorUserId,
      resolution: BoundedTextSchema.parse(raw.resolution),
      resumeState,
      resolvedAt: request.at,
    };
    const event = ColophonLineageEventDraftSchema.parse({
      protocol: 'continuum.colophon-lineage-event.v1',
      eventId: idForEvent(proposalId, 'disputed'),
      workspaceId: request.workspaceId,
      projectId: project.project.projectId,
      proposalId,
      actor: { kind: 'human', principalId: request.actorUserId },
      body: { kind: 'disputed', dispute: resolvedDispute },
      occurredAt: request.at,
    });
    return frozenPlan({
      ...request,
      projectId: project.project.projectId,
      capabilityId: 'colophon.project.dispute.resolve',
      events: [event],
      projectSliceSha256: colophonProjectSliceSha256(
        project.project.projectId,
        project,
      ),
      presentation: {
        action: 'Resolve lineage dispute without rewriting its history',
        openDispute,
        resolvedDispute,
        resumeState,
      },
      preparedAt: request.at,
    });
  }

  preparePublicationRecord(
    raw: RequestBase & {
      readonly projectId: string;
      readonly artifactId: string;
      readonly publicationReference: string;
    },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const project = this.#project(request.workspaceId, raw.projectId);
    const artifact = artifactById(
      project,
      ColophonArtifactIdSchema.parse(raw.artifactId),
    );
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const publicationReference = z
      .string()
      .min(1)
      .max(2_000)
      .parse(raw.publicationReference);
    const event = ColophonLineageEventDraftSchema.parse({
      protocol: 'continuum.colophon-lineage-event.v1',
      eventId: idForEvent(proposalId, 'published'),
      workspaceId: request.workspaceId,
      projectId: project.project.projectId,
      proposalId,
      actor: { kind: 'human', principalId: request.actorUserId },
      body: {
        kind: 'published',
        artifactId: artifact.artifactId,
        publishedBy: request.actorUserId,
        publicationReference,
        publicationObservedAt: request.at,
        externalPublicationPerformedByContinuum: false,
      },
      occurredAt: request.at,
    });
    return frozenPlan({
      ...request,
      projectId: project.project.projectId,
      capabilityId: 'colophon.project.publish',
      events: [event],
      projectSliceSha256: colophonProjectSliceSha256(
        project.project.projectId,
        project,
      ),
      presentation: {
        action: 'Record an external publication already performed by the creator',
        artifact,
        publicationReference,
        externalPublicationPerformedByContinuum: false,
      },
      preparedAt: request.at,
    });
  }

  prepareBoundaryChange(
    raw: RequestBase & {
      readonly projectId: string;
      readonly affectedMindIds: readonly string[];
      readonly reason: string;
    },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const project = this.#project(request.workspaceId, raw.projectId);
    const affectedMindIds = z
      .array(z.string().uuid())
      .min(1)
      .max(64)
      .parse(raw.affectedMindIds);
    const reason = BoundedTextSchema.parse(raw.reason);
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const event = (
      kind:
        | 'boundary_changed'
        | 'future_handoffs_paused'
        | 'review_required',
      ordinal: number,
    ): ColophonLineageEventDraft =>
      ColophonLineageEventDraftSchema.parse({
        protocol: 'continuum.colophon-lineage-event.v1',
        eventId: idForEvent(proposalId, kind, ordinal),
        workspaceId: request.workspaceId,
        projectId: project.project.projectId,
        proposalId,
        actor:
          kind === 'boundary_changed'
            ? { kind: 'human', principalId: request.actorUserId }
            : {
                kind: 'controller',
                principalId: COLOPHON_CONTROLLER_SERVICE_ID,
              },
        body:
          kind === 'boundary_changed'
            ? { kind, affectedMindIds, reason }
            : { kind, reason },
        occurredAt: request.at,
      });
    const events = [
      event('boundary_changed', 0),
      event('future_handoffs_paused', 1),
      event('review_required', 2),
    ];
    return frozenPlan({
      ...request,
      projectId: project.project.projectId,
      capabilityId: 'colophon.boundary.change',
      events,
      projectSliceSha256: colophonProjectSliceSha256(
        project.project.projectId,
        project,
      ),
      presentation: {
        action: 'Record boundary change and pause only future handoffs',
        affectedMindIds,
        reason,
        effects: {
          priorLineagePreserved: true,
          futureHandoffsPaused: true,
          reviewRequired: true,
        },
      },
      preparedAt: request.at,
    });
  }

  prepareBoundaryResolution(
    raw: RequestBase & {
      readonly projectId: string;
      readonly note: string;
    },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const project = this.#project(request.workspaceId, raw.projectId);
    const resumeState =
      project.stateBeforeReview ?? fail('project has no boundary review to resolve');
    const note = BoundedTextSchema.parse(raw.note);
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const event = ColophonLineageEventDraftSchema.parse({
      protocol: 'continuum.colophon-lineage-event.v1',
      eventId: idForEvent(proposalId, 'review_resolved'),
      workspaceId: request.workspaceId,
      projectId: project.project.projectId,
      proposalId,
      actor: { kind: 'human', principalId: request.actorUserId },
      body: {
        kind: 'review_resolved',
        resolvedBy: request.actorUserId,
        note,
        resumeState,
      },
      occurredAt: request.at,
    });
    return frozenPlan({
      ...request,
      projectId: project.project.projectId,
      capabilityId: 'colophon.boundary.resolve',
      events: [event],
      projectSliceSha256: colophonProjectSliceSha256(
        project.project.projectId,
        project,
      ),
      presentation: {
        action: 'Resolve boundary review',
        note,
        resumeState,
        priorLineagePreserved: true,
      },
      preparedAt: request.at,
    });
  }

  prepareRecallReconciliation(
    raw: RequestBase & {
      readonly projectId: string;
      readonly mindId: string;
      readonly alias: string;
      readonly prompt: string;
      readonly observedText: string;
      readonly abstained: boolean;
      readonly claimedContributions: readonly ContributionRecallClaim[];
    },
  ): ColophonMutationPlan {
    const request = this.#base(raw);
    const project = this.#project(request.workspaceId, raw.projectId);
    const mindId = z.string().uuid().parse(raw.mindId);
    const alias = BoundedLabelSchema.parse(raw.alias);
    const prompt = BoundedTextSchema.parse(raw.prompt);
    const observedText = BoundedTextSchema.parse(raw.observedText);
    const claimedContributions = raw.claimedContributions.map((claim) =>
      ContributionRecallClaimSchema.parse(claim),
    );
    const proposalId = proposalIdFor(request.workspaceId, request.requestId);
    const reconciliation = buildContributionRecallReconciliation({
      reconciliationId: deterministicId(
        'clr',
        'continuum.contribution-recall-reconciliation.v1',
        [project.project.projectId, proposalId],
      ),
      projectId: project.project.projectId,
      workspaceId: request.workspaceId,
      mindId,
      alias,
      promptSha256: sha256CanonicalJson(prompt),
      observedText,
      abstained: z.boolean().parse(raw.abstained),
      claimedContributions,
      expectedContributions: project.contributions.filter(
        (contribution) => contribution.mindId === mindId,
      ),
      interactionId: null,
      replyFingerprint: null,
      evidenceClass: 'operator_attested',
      observedAt: request.at,
    });
    const event = ColophonLineageEventDraftSchema.parse({
      protocol: 'continuum.colophon-lineage-event.v1',
      eventId: idForEvent(proposalId, 'recall_reconciled'),
      workspaceId: request.workspaceId,
      projectId: project.project.projectId,
      proposalId,
      actor: { kind: 'human', principalId: request.actorUserId },
      body: { kind: 'recall_reconciled', reconciliation },
      occurredAt: request.at,
    });
    return frozenPlan({
      ...request,
      projectId: project.project.projectId,
      capabilityId: 'colophon.recall.reconcile',
      events: [event],
      projectSliceSha256: colophonProjectSliceSha256(
        project.project.projectId,
        project,
      ),
      presentation: {
        action: 'Record non-authoritative zero-context recall reconciliation',
        prompt,
        reconciliation,
        boundary: {
          contextInjected: false,
          authoritative: false,
          witnessMindUsed: false,
        },
      },
      preparedAt: request.at,
    });
  }
}
