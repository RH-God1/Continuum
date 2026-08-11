import { describe, expect, it } from 'vitest';

import {
  COLOPHON_CONTEXT_MINIMIZATION_METHOD,
  COLOPHON_OBSERVED_LINEAGE_CLAIM,
  ColophonLineageEventDraftSchema,
  ColophonProjectSchema,
  ContributionCapsuleSchema,
  ContributionRecallReconciliationSchema,
  DisclosureReceiptSchema,
  ObservedContributionSchema,
} from '../src/index.js';

const DIGEST = `sha256:${'a'.repeat(64)}`;
const TIME = '2026-08-09T12:00:00.000Z';
const LATER = '2026-08-09T13:00:00.000Z';
const ids = Object.freeze({
  workspace: 'wsp_00000000-0000-4000-8000-000000000001',
  project: 'clp_00000000-0000-4000-8000-000000000002',
  artifact: 'art_00000000-0000-4000-8000-000000000003',
  capsule: 'cpc_00000000-0000-4000-8000-000000000004',
  contribution: 'ctr_00000000-0000-4000-8000-000000000005',
  disclosure: 'dsr_00000000-0000-4000-8000-000000000006',
  recall: 'clr_00000000-0000-4000-8000-000000000007',
  event: 'evt_00000000-0000-4000-8000-000000000008',
  proposal: 'prp_00000000-0000-4000-8000-000000000009',
  user: 'usr_00000000-0000-4000-8000-000000000010',
  mind: '00000000-0000-4000-8000-000000000011',
});

const capsule = () => ({
  protocol: 'continuum.contribution-capsule.v1',
  capsuleId: ids.capsule,
  projectId: ids.project,
  workspaceId: ids.workspace,
  recipientMindId: ids.mind,
  recipientAlias: 'colophon-concept-seat',
  purpose: 'Create one concept from the disclosed brief.',
  sourceArtifactHash: DIGEST,
  allowedTask: {
    kind: 'concept',
    instruction: 'Return one concept.',
    outputMediaType: 'text/markdown',
    maxOutputBytes: 8_000,
  },
  minimalContext: [],
  excludedContext: [],
  parentCapsuleId: null,
  parentCapsuleSha256: null,
  userApprovedAt: TIME,
  leaseExpiresAt: LATER,
  createdAt: TIME,
});

describe('Colophon claim and Airlock contract boundaries', () => {
  it('freezes the observed-lineage claim without legal authorship escalation', () => {
    const project = {
      protocol: 'continuum.colophon-project.v1',
      projectId: ids.project,
      workspaceId: ids.workspace,
      title: 'Afterlight',
      brief: 'A two-seat creative handoff.',
      creatorUserId: ids.user,
      claimStandard: COLOPHON_OBSERVED_LINEAGE_CLAIM,
      contextMinimizationMethod: COLOPHON_CONTEXT_MINIMIZATION_METHOD,
      legalAuthorshipCertified: false,
      createdAt: TIME,
    };
    expect(ColophonProjectSchema.parse(project)).toEqual(project);
    expect(
      ColophonProjectSchema.safeParse({
        ...project,
        legalAuthorshipCertified: true,
      }).success,
    ).toBe(false);
    expect(
      ColophonProjectSchema.safeParse({
        ...project,
        claimStandard: 'Certified legal author',
      }).success,
    ).toBe(false);
  });

  it('requires paired parent identity/digest, bounded lease, and disjoint context sets', () => {
    expect(ContributionCapsuleSchema.safeParse(capsule()).success).toBe(true);
    expect(
      ContributionCapsuleSchema.safeParse({
        ...capsule(),
        parentCapsuleId: ids.capsule,
      }).success,
    ).toBe(false);
    expect(
      ContributionCapsuleSchema.safeParse({
        ...capsule(),
        leaseExpiresAt: TIME,
      }).success,
    ).toBe(false);
    const atom = {
      contextId: 'private.note',
      origin: 'creator_context',
      sensitivity: 'creator_private',
      category: 'project_fact',
      text: 'private',
      sourceSha256: DIGEST,
      contentSha256: DIGEST,
    };
    expect(
      ContributionCapsuleSchema.safeParse({
        ...capsule(),
        minimalContext: [atom],
        excludedContext: [
          {
            contextId: 'private.note',
            reason: 'sensitive',
            replacementLabel: '[private context excluded]',
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('freezes honest provider-unknown disclosure fields', () => {
    const receipt = {
      protocol: 'continuum.disclosure-receipt.v1',
      disclosureReceiptId: ids.disclosure,
      projectId: ids.project,
      workspaceId: ids.workspace,
      capsuleId: ids.capsule,
      disclosed_to: ids.mind,
      disclosed_at: TIME,
      content_hash: DIGEST,
      purpose: 'Create one concept from the disclosed brief.',
      retention_status: 'provider_unknown',
      propagation_status: 'unknown',
      lease_enforcement: 'not_enforceable_externally',
      egress_mode: 'operator_mediated',
    };
    expect(DisclosureReceiptSchema.parse(receipt)).toEqual(receipt);
    expect(
      DisclosureReceiptSchema.safeParse({
        ...receipt,
        retention_status: 'deleted',
      }).success,
    ).toBe(false);
    expect(
      DisclosureReceiptSchema.safeParse({
        ...receipt,
        propagation_status: 'contained',
      }).success,
    ).toBe(false);
  });
});

describe('observed contribution and recall authority boundaries', () => {
  it('requires audited evidence for controller_observed but not operator attestation', () => {
    const contribution = {
      protocol: 'continuum.observed-contribution.v1',
      contributionId: ids.contribution,
      projectId: ids.project,
      workspaceId: ids.workspace,
      capsuleId: ids.capsule,
      mindId: ids.mind,
      alias: 'colophon-concept-seat',
      role: 'original_concept',
      inputArtifactId: ids.artifact,
      inputArtifactHash: DIGEST,
      outputArtifactId: 'art_00000000-0000-4000-8000-000000000012',
      outputArtifactHash: DIGEST,
      interactionId: null,
      replyFingerprint: null,
      evidenceClass: 'operator_attested',
      claimScope: 'observed_contribution_only',
      legalAuthorshipCertified: false,
      observedAt: TIME,
    };
    expect(ObservedContributionSchema.safeParse(contribution).success).toBe(true);
    expect(
      ObservedContributionSchema.safeParse({
        ...contribution,
        evidenceClass: 'controller_observed',
      }).success,
    ).toBe(false);
    expect(
      ObservedContributionSchema.safeParse({
        ...contribution,
        legalAuthorshipCertified: true,
      }).success,
    ).toBe(false);
  });

  it('keeps recall reconciliation explicitly non-authoritative', () => {
    const reconciliation = {
      protocol: 'continuum.contribution-recall-reconciliation.v1',
      reconciliationId: ids.recall,
      projectId: ids.project,
      workspaceId: ids.workspace,
      mindId: ids.mind,
      alias: 'colophon-concept-seat',
      promptMode: 'zero_lineage_context',
      promptSha256: DIGEST,
      contextInjected: false,
      observedText: 'I created the original concept.',
      abstained: false,
      claimedContributions: [],
      expectedContributionIds: [ids.contribution],
      matchedContributionIds: [],
      conflictingClaims: [],
      classification: 'unknown',
      interactionId: null,
      replyFingerprint: null,
      evidenceClass: 'operator_attested',
      authoritative: false,
      observedAt: TIME,
    };
    expect(
      ContributionRecallReconciliationSchema.safeParse(reconciliation).success,
    ).toBe(true);
    expect(
      ContributionRecallReconciliationSchema.safeParse({
        ...reconciliation,
        authoritative: true,
      }).success,
    ).toBe(false);
  });

  it('rejects event bodies that cross the project boundary', () => {
    const project = ColophonProjectSchema.parse({
      protocol: 'continuum.colophon-project.v1',
      projectId: ids.project,
      workspaceId: ids.workspace,
      title: 'Afterlight',
      brief: 'A two-seat creative handoff.',
      creatorUserId: ids.user,
      claimStandard: COLOPHON_OBSERVED_LINEAGE_CLAIM,
      contextMinimizationMethod: COLOPHON_CONTEXT_MINIMIZATION_METHOD,
      legalAuthorshipCertified: false,
      createdAt: TIME,
    });
    const artifact = {
      protocol: 'continuum.colophon-artifact.v1',
      artifactId: ids.artifact,
      projectId: 'clp_00000000-0000-4000-8000-000000000099',
      workspaceId: ids.workspace,
      version: 1,
      title: 'Brief',
      mediaType: 'text/markdown',
      content: 'brief',
      contentSha256: DIGEST,
      createdBy: { kind: 'human', userId: ids.user },
      createdAt: TIME,
    };
    expect(
      ColophonLineageEventDraftSchema.safeParse({
        protocol: 'continuum.colophon-lineage-event.v1',
        eventId: ids.event,
        workspaceId: ids.workspace,
        projectId: ids.project,
        proposalId: ids.proposal,
        actor: { kind: 'human', principalId: ids.user },
        body: { kind: 'created', project, initialArtifact: artifact },
        occurredAt: TIME,
      }).success,
    ).toBe(false);
  });
});
