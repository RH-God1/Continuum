import { z } from 'zod';

import {
  ArtifactDerivationIdSchema,
  BoundedLabelSchema,
  BoundedTextSchema,
  CanonicalTimestampSchema,
  ColophonArtifactIdSchema,
  ColophonProjectIdSchema,
  ContributionCapsuleIdSchema,
  ContributionRecallIdSchema,
  DisclosureReceiptIdSchema,
  EventIdSchema,
  InteractionIdSchema,
  LineageDisputeIdSchema,
  ObservedContributionIdSchema,
  ProposalIdSchema,
  ServiceIdSchema,
  Sha256DigestSchema,
  UserIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';

const uniqueBy = <T>(
  values: readonly T[],
  key: (value: T) => string,
): boolean => new Set(values.map(key)).size === values.length;

export const COLOPHON_OBSERVED_LINEAGE_CLAIM =
  'Machine-verifiable Observed Contribution Lineage' as const;
export const COLOPHON_CONTEXT_MINIMIZATION_METHOD =
  'Policy-constrained Context Minimization' as const;

export const ColophonProjectSchema = z
  .object({
    protocol: z.literal('continuum.colophon-project.v1'),
    projectId: ColophonProjectIdSchema,
    workspaceId: WorkspaceIdSchema,
    title: BoundedLabelSchema,
    brief: BoundedTextSchema,
    creatorUserId: UserIdSchema,
    claimStandard: z.literal(COLOPHON_OBSERVED_LINEAGE_CLAIM),
    contextMinimizationMethod: z.literal(
      COLOPHON_CONTEXT_MINIMIZATION_METHOD,
    ),
    legalAuthorshipCertified: z.literal(false),
    createdAt: CanonicalTimestampSchema,
  })
  .strict();

export const ColophonArtifactCreatorSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('human'),
      userId: UserIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('mind'),
      mindId: z.string().uuid(),
      alias: BoundedLabelSchema,
      evidenceClass: z.enum(['controller_observed', 'operator_attested']),
    })
    .strict(),
]);

export const ColophonArtifactSchema = z
  .object({
    protocol: z.literal('continuum.colophon-artifact.v1'),
    artifactId: ColophonArtifactIdSchema,
    projectId: ColophonProjectIdSchema,
    workspaceId: WorkspaceIdSchema,
    version: z.number().int().positive().max(1_000_000),
    title: BoundedLabelSchema,
    mediaType: z.enum(['text/plain', 'text/markdown', 'application/json']),
    content: z.string().min(1).max(500_000),
    contentSha256: Sha256DigestSchema,
    createdBy: ColophonArtifactCreatorSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict();

export const ContributionContextAtomSchema = z
  .object({
    contextId: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u),
    origin: z.enum(['creator_context', 'prior_artifact']),
    sensitivity: z.enum(['public', 'project_private', 'creator_private']),
    category: z.enum([
      'project_fact',
      'creative_constraint',
      'style_instruction',
      'delivery_requirement',
    ]),
    text: z.string().min(1).max(2_000),
    sourceSha256: Sha256DigestSchema,
    contentSha256: Sha256DigestSchema,
  })
  .strict();

export const ExcludedContributionContextSchema = z
  .object({
    contextId: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u),
    reason: z.enum([
      'not_required',
      'sensitive',
      'purpose_mismatch',
      'lease_expired',
      'monotonic_narrowing',
    ]),
    replacementLabel: z.string().min(1).max(256),
  })
  .strict();

export const ContributionAllowedTaskSchema = z
  .object({
    kind: z.enum(['concept', 'adaptation', 'copy', 'edit', 'critique', 'other']),
    instruction: z.string().min(1).max(8_000),
    outputMediaType: z.enum([
      'text/plain',
      'text/markdown',
      'application/json',
    ]),
    maxOutputBytes: z.number().int().positive().max(1_000_000),
  })
  .strict();

export const ContributionCapsuleSchema = z
  .object({
    protocol: z.literal('continuum.contribution-capsule.v1'),
    capsuleId: ContributionCapsuleIdSchema,
    projectId: ColophonProjectIdSchema,
    workspaceId: WorkspaceIdSchema,
    recipientMindId: z.string().uuid(),
    recipientAlias: BoundedLabelSchema,
    purpose: z.string().min(1).max(2_000),
    sourceArtifactHash: Sha256DigestSchema,
    allowedTask: ContributionAllowedTaskSchema,
    minimalContext: z.array(ContributionContextAtomSchema).max(64),
    excludedContext: z.array(ExcludedContributionContextSchema).max(128),
    parentCapsuleId: ContributionCapsuleIdSchema.nullable(),
    parentCapsuleSha256: Sha256DigestSchema.nullable(),
    userApprovedAt: CanonicalTimestampSchema,
    leaseExpiresAt: CanonicalTimestampSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (path: (string | number)[], message: string): void => {
      context.addIssue({ code: 'custom', path, message });
    };
    if (!uniqueBy(value.minimalContext, (entry) => entry.contextId)) {
      issue(['minimalContext'], 'minimal context IDs must be unique');
    }
    if (!uniqueBy(value.excludedContext, (entry) => entry.contextId)) {
      issue(['excludedContext'], 'excluded context IDs must be unique');
    }
    const disclosed = new Set(value.minimalContext.map((entry) => entry.contextId));
    if (value.excludedContext.some((entry) => disclosed.has(entry.contextId))) {
      issue(
        ['excludedContext'],
        'one context ID cannot be both disclosed and excluded',
      );
    }
    if ((value.parentCapsuleId === null) !== (value.parentCapsuleSha256 === null)) {
      issue(
        ['parentCapsuleId'],
        'parent capsule identity and digest must be present together',
      );
    }
    if (value.parentCapsuleId === value.capsuleId) {
      issue(['parentCapsuleId'], 'a capsule cannot descend from itself');
    }
    if (value.createdAt > value.userApprovedAt) {
      issue(['userApprovedAt'], 'approval cannot predate capsule creation');
    }
    if (value.leaseExpiresAt <= value.userApprovedAt) {
      issue(['leaseExpiresAt'], 'context lease must expire after approval');
    }
  });

export const ContextLeaseEnforcementSchema = z.enum([
  'controller_enforced',
  'provider_attested',
  'provider_unknown',
  'not_enforceable_externally',
]);

export const DisclosureReceiptSchema = z
  .object({
    protocol: z.literal('continuum.disclosure-receipt.v1'),
    disclosureReceiptId: DisclosureReceiptIdSchema,
    projectId: ColophonProjectIdSchema,
    workspaceId: WorkspaceIdSchema,
    capsuleId: ContributionCapsuleIdSchema,
    disclosed_to: z.string().uuid(),
    disclosed_at: CanonicalTimestampSchema,
    content_hash: Sha256DigestSchema,
    purpose: z.string().min(1).max(2_000),
    retention_status: z.literal('provider_unknown'),
    propagation_status: z.literal('unknown'),
    lease_enforcement: ContextLeaseEnforcementSchema,
    egress_mode: z.enum(['controller_routed', 'operator_mediated']),
  })
  .strict();

export const ObservedContributionRoleSchema = z.enum([
  'original_concept',
  'adaptation',
  'copy',
  'edit',
  'critique',
  'other',
]);

export const ObservedContributionSchema = z
  .object({
    protocol: z.literal('continuum.observed-contribution.v1'),
    contributionId: ObservedContributionIdSchema,
    projectId: ColophonProjectIdSchema,
    workspaceId: WorkspaceIdSchema,
    capsuleId: ContributionCapsuleIdSchema,
    mindId: z.string().uuid(),
    alias: BoundedLabelSchema,
    role: ObservedContributionRoleSchema,
    inputArtifactId: ColophonArtifactIdSchema,
    inputArtifactHash: Sha256DigestSchema,
    outputArtifactId: ColophonArtifactIdSchema,
    outputArtifactHash: Sha256DigestSchema,
    interactionId: InteractionIdSchema.nullable(),
    replyFingerprint: z.string().min(1).max(512).nullable(),
    evidenceClass: z.enum(['controller_observed', 'operator_attested']),
    claimScope: z.literal('observed_contribution_only'),
    legalAuthorshipCertified: z.literal(false),
    observedAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.evidenceClass === 'controller_observed' &&
      (value.interactionId === null || value.replyFingerprint === null)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['evidenceClass'],
        message:
          'controller_observed contribution requires interaction and reply fingerprint',
      });
    }
    if (
      value.evidenceClass === 'operator_attested' &&
      value.interactionId !== null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['interactionId'],
        message: 'operator-attested contribution cannot claim an audited interaction',
      });
    }
    if (value.inputArtifactId === value.outputArtifactId) {
      context.addIssue({
        code: 'custom',
        path: ['outputArtifactId'],
        message: 'a contribution output must be a new artifact',
      });
    }
  });

export const ArtifactDerivationSchema = z
  .object({
    protocol: z.literal('continuum.artifact-derivation.v1'),
    derivationId: ArtifactDerivationIdSchema,
    projectId: ColophonProjectIdSchema,
    workspaceId: WorkspaceIdSchema,
    contributionId: ObservedContributionIdSchema,
    fromArtifactId: ColophonArtifactIdSchema,
    toArtifactId: ColophonArtifactIdSchema,
    relation: z.enum(['concept_from', 'adapted_from', 'edited_from', 'derived_from']),
    recordedAt: CanonicalTimestampSchema,
  })
  .strict();

const lineageDisputeBase = {
  protocol: z.literal('continuum.lineage-dispute.v1'),
  disputeId: LineageDisputeIdSchema,
  projectId: ColophonProjectIdSchema,
  workspaceId: WorkspaceIdSchema,
  contributionId: ObservedContributionIdSchema,
  raisedBy: UserIdSchema,
  reason: BoundedTextSchema,
  raisedAt: CanonicalTimestampSchema,
} as const;

/**
 * A resolution is another immutable lineage event carrying the same dispute
 * identity and original facts. The projection replaces the open view with
 * this resolved view; the earlier open event remains in the hash chain.
 * Keeping both variants on the existing `disputed` event kind preserves
 * compatibility with released SQLite CHECK constraints while still making
 * resolution append-only and machine-verifiable.
 */
export const LineageDisputeSchema = z.discriminatedUnion('status', [
  z
    .object({
      ...lineageDisputeBase,
      status: z.literal('open'),
    })
    .strict(),
  z
    .object({
      ...lineageDisputeBase,
      status: z.literal('resolved'),
      resolvedBy: UserIdSchema,
      resolution: BoundedTextSchema,
      resumeState: z.enum(['active', 'approved', 'published']),
      resolvedAt: CanonicalTimestampSchema,
    })
    .strict(),
]);

export const ContributionRecallClassificationSchema = z.enum([
  'memory_match',
  'partial',
  'conflict',
  'unknown',
]);

export const ContributionRecallClaimSchema = z
  .object({
    contributionId: ObservedContributionIdSchema,
    outputArtifactHash: Sha256DigestSchema,
  })
  .strict();

export const ContributionRecallReconciliationSchema = z
  .object({
    protocol: z.literal('continuum.contribution-recall-reconciliation.v1'),
    reconciliationId: ContributionRecallIdSchema,
    projectId: ColophonProjectIdSchema,
    workspaceId: WorkspaceIdSchema,
    mindId: z.string().uuid(),
    alias: BoundedLabelSchema,
    promptMode: z.literal('zero_lineage_context'),
    promptSha256: Sha256DigestSchema,
    contextInjected: z.literal(false),
    observedText: BoundedTextSchema,
    abstained: z.boolean(),
    claimedContributions: z.array(ContributionRecallClaimSchema).max(256),
    expectedContributionIds: z.array(ObservedContributionIdSchema).max(256),
    matchedContributionIds: z.array(ObservedContributionIdSchema).max(256),
    conflictingClaims: z.array(BoundedTextSchema).max(256),
    classification: ContributionRecallClassificationSchema,
    interactionId: InteractionIdSchema.nullable(),
    replyFingerprint: z.string().min(1).max(512).nullable(),
    evidenceClass: z.enum(['controller_observed', 'operator_attested']),
    authoritative: z.literal(false),
    observedAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    for (const [path, ids] of [
      ['claimedContributions', value.claimedContributions.map((entry) => entry.contributionId)],
      ['expectedContributionIds', value.expectedContributionIds],
      ['matchedContributionIds', value.matchedContributionIds],
    ] as const) {
      if (new Set(ids).size !== ids.length) {
        context.addIssue({
          code: 'custom',
          path: [path],
          message: `${path} must contain unique contribution IDs`,
        });
      }
    }
    if (
      value.evidenceClass === 'controller_observed' &&
      (value.interactionId === null || value.replyFingerprint === null)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['evidenceClass'],
        message:
          'controller_observed reconciliation requires interaction and reply fingerprint',
      });
    }
    if (
      value.evidenceClass === 'operator_attested' &&
      value.interactionId !== null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['interactionId'],
        message: 'operator-attested reconciliation cannot claim an audited interaction',
      });
    }
  });

export const ColophonProjectStateSchema = z.enum([
  'active',
  'approved',
  'published',
  'disputed',
  'review_required',
]);

export const ColophonEventActorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('human'), principalId: UserIdSchema }).strict(),
  z
    .object({ kind: z.literal('controller'), principalId: ServiceIdSchema })
    .strict(),
]);

export const ColophonLineageEventBodySchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('created'),
      project: ColophonProjectSchema,
      initialArtifact: ColophonArtifactSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('capsule_approved'),
      capsule: ContributionCapsuleSchema,
      disclosureReceipt: DisclosureReceiptSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('contributed'),
      contribution: ObservedContributionSchema,
      outputArtifact: ColophonArtifactSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('derived'),
      derivation: ArtifactDerivationSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('approved'),
      artifactId: ColophonArtifactIdSchema,
      approvedBy: UserIdSchema,
      note: z.string().min(1).max(2_000).nullable(),
    })
    .strict(),
  z
    .object({ kind: z.literal('disputed'), dispute: LineageDisputeSchema })
    .strict(),
  z
    .object({
      kind: z.literal('published'),
      artifactId: ColophonArtifactIdSchema,
      publishedBy: UserIdSchema,
      publicationReference: z.string().min(1).max(2_000),
      publicationObservedAt: CanonicalTimestampSchema,
      externalPublicationPerformedByContinuum: z.literal(false),
    })
    .strict(),
  z
    .object({
      kind: z.literal('boundary_changed'),
      affectedMindIds: z.array(z.string().uuid()).max(64),
      reason: BoundedTextSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('future_handoffs_paused'),
      reason: BoundedTextSchema,
    })
    .strict(),
  z
    .object({ kind: z.literal('review_required'), reason: BoundedTextSchema })
    .strict(),
  z
    .object({
      kind: z.literal('review_resolved'),
      resolvedBy: UserIdSchema,
      note: BoundedTextSchema,
      resumeState: z.enum(['active', 'approved', 'published', 'disputed']),
    })
    .strict(),
  z
    .object({
      kind: z.literal('recall_reconciled'),
      reconciliation: ContributionRecallReconciliationSchema,
    })
    .strict(),
]);

const lineageDraftShape = {
  protocol: z.literal('continuum.colophon-lineage-event.v1'),
  eventId: EventIdSchema,
  workspaceId: WorkspaceIdSchema,
  projectId: ColophonProjectIdSchema,
  proposalId: ProposalIdSchema,
  actor: ColophonEventActorSchema,
  body: ColophonLineageEventBodySchema,
  occurredAt: CanonicalTimestampSchema,
} as const;

const refineLineageEvent = (
  value: {
    readonly workspaceId: string;
    readonly projectId: string;
    readonly body: z.infer<typeof ColophonLineageEventBodySchema>;
  },
  context: z.RefinementCtx,
): void => {
  const records: unknown[] = [];
  switch (value.body.kind) {
    case 'created':
      records.push(value.body.project, value.body.initialArtifact);
      break;
    case 'capsule_approved':
      records.push(value.body.capsule, value.body.disclosureReceipt);
      break;
    case 'contributed':
      records.push(value.body.contribution, value.body.outputArtifact);
      break;
    case 'derived':
      records.push(value.body.derivation);
      break;
    case 'disputed':
      records.push(value.body.dispute);
      break;
    case 'recall_reconciled':
      records.push(value.body.reconciliation);
      break;
    default:
      break;
  }
  for (const record of records) {
    const scoped = record as { workspaceId?: unknown; projectId?: unknown };
    if (
      scoped.workspaceId !== value.workspaceId ||
      scoped.projectId !== value.projectId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['body'],
        message: 'lineage event body crosses its workspace or project boundary',
      });
      return;
    }
  }
};

export const ColophonLineageEventDraftSchema = z
  .object(lineageDraftShape)
  .strict()
  .superRefine(refineLineageEvent);

export const ColophonLineageEventSchema = z
  .object({
    ...lineageDraftShape,
    projectSequence: z.number().int().positive(),
    eventDigest: Sha256DigestSchema,
    previousDigest: Sha256DigestSchema,
    digest: Sha256DigestSchema,
  })
  .strict()
  .superRefine(refineLineageEvent);

export const ColophonProjectProjectionSchema = z
  .object({
    protocol: z.literal('continuum.colophon-project-projection.v1'),
    project: ColophonProjectSchema,
    state: ColophonProjectStateSchema,
    handoffsPaused: z.boolean(),
    reviewRequired: z.boolean(),
    stateBeforeReview: z
      .enum(['active', 'approved', 'published', 'disputed'])
      .nullable(),
    artifacts: z.array(ColophonArtifactSchema).max(512),
    capsules: z.array(ContributionCapsuleSchema).max(512),
    disclosureReceipts: z.array(DisclosureReceiptSchema).max(512),
    contributions: z.array(ObservedContributionSchema).max(512),
    derivations: z.array(ArtifactDerivationSchema).max(512),
    disputes: z.array(LineageDisputeSchema).max(512),
    reconciliations: z.array(ContributionRecallReconciliationSchema).max(512),
    selectedArtifactId: ColophonArtifactIdSchema.nullable(),
    publishedArtifactId: ColophonArtifactIdSchema.nullable(),
    lastEventId: EventIdSchema,
    lastSequence: z.number().int().positive(),
    lineageHeadDigest: Sha256DigestSchema,
    updatedAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const groups: readonly [string, readonly { readonly [key: string]: unknown }[], string][] = [
      ['artifacts', value.artifacts, 'artifactId'],
      ['capsules', value.capsules, 'capsuleId'],
      ['disclosureReceipts', value.disclosureReceipts, 'disclosureReceiptId'],
      ['contributions', value.contributions, 'contributionId'],
      ['derivations', value.derivations, 'derivationId'],
      ['disputes', value.disputes, 'disputeId'],
      ['reconciliations', value.reconciliations, 'reconciliationId'],
    ];
    for (const [path, rows, key] of groups) {
      const ids = rows.map((row) => String(row[key]));
      if (new Set(ids).size !== ids.length) {
        context.addIssue({
          code: 'custom',
          path: [path],
          message: `${path} identities must be unique`,
        });
      }
    }
    if (value.handoffsPaused !== value.reviewRequired) {
      context.addIssue({
        code: 'custom',
        message: 'review-required projects must pause future handoffs',
      });
    }
    if ((value.state === 'review_required') !== value.reviewRequired) {
      context.addIssue({
        code: 'custom',
        path: ['state'],
        message: 'review_required state and review flag must agree',
      });
    }
  });

export type ColophonProject = z.infer<typeof ColophonProjectSchema>;
export type ColophonArtifact = z.infer<typeof ColophonArtifactSchema>;
export type ContributionContextAtom = z.infer<
  typeof ContributionContextAtomSchema
>;
export type ExcludedContributionContext = z.infer<
  typeof ExcludedContributionContextSchema
>;
export type ContributionAllowedTask = z.infer<
  typeof ContributionAllowedTaskSchema
>;
export type ContributionCapsule = z.infer<typeof ContributionCapsuleSchema>;
export type DisclosureReceipt = z.infer<typeof DisclosureReceiptSchema>;
export type ObservedContribution = z.infer<typeof ObservedContributionSchema>;
export type ObservedContributionRole = z.infer<
  typeof ObservedContributionRoleSchema
>;
export type ArtifactDerivation = z.infer<typeof ArtifactDerivationSchema>;
export type LineageDispute = z.infer<typeof LineageDisputeSchema>;
export type ContributionRecallClaim = z.infer<
  typeof ContributionRecallClaimSchema
>;
export type ContributionRecallReconciliation = z.infer<
  typeof ContributionRecallReconciliationSchema
>;
export type ContributionRecallClassification = z.infer<
  typeof ContributionRecallClassificationSchema
>;
export type ColophonProjectState = z.infer<typeof ColophonProjectStateSchema>;
export type ColophonLineageEventBody = z.infer<
  typeof ColophonLineageEventBodySchema
>;
export type ColophonLineageEventDraft = z.infer<
  typeof ColophonLineageEventDraftSchema
>;
export type ColophonLineageEvent = z.infer<
  typeof ColophonLineageEventSchema
>;
export type ColophonProjectProjection = z.infer<
  typeof ColophonProjectProjectionSchema
>;
