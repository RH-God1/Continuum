import { describe, expect, it } from 'vitest';

import type { PrincipalBinding } from '@continuum/contracts';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import {
  COLOPHON_CONTROLLER_SERVICE_ID,
  CaptureToMemoryController,
  ColophonController,
  ProposalGate,
  type CaptureExtractionResult,
  type CaptureMemoryExtractor,
  type ColophonMutationPlan,
} from '../src/index.js';

const WORKSPACE = 'wsp_11111111-1111-4111-8111-111111111111';
const OWNER = 'usr_22222222-2222-4222-8222-222222222222';
const MIND = '33333333-3333-4333-8333-333333333333';

let requestCounter = 0;
const requestId = (): string => {
  requestCounter += 1;
  return `req_00000000-0000-4000-8000-${requestCounter
    .toString(16)
    .padStart(12, '0')}`;
};
const at = (minute: number): string =>
  `2026-08-10T03:${minute.toString().padStart(2, '0')}:00.000Z`;

class UnusedExtractor implements CaptureMemoryExtractor {
  async extract(): Promise<CaptureExtractionResult> {
    throw new Error('Colophon tests must never call a Minds extractor');
  }
}

const principal: PrincipalBinding = {
  protocol: 'continuum.principal-binding.v1',
  principalId: OWNER,
  kind: 'human',
  displayName: 'Creator',
  workspaceId: WORKSPACE,
  mindId: null,
  ruleId: null,
  ruleVersion: null,
};

const harness = () => {
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });
  const capture = new CaptureToMemoryController({
    store,
    extractor: new UnusedExtractor(),
    controllerServiceId: COLOPHON_CONTROLLER_SERVICE_ID,
  });
  const gate = new ProposalGate({ store, controller: capture });
  const colophon = new ColophonController(store);
  const execute = (plan: ColophonMutationPlan, hash = plan.presentationSha256) => {
    const compiled = gate.compileColophonMutation(plan, principal);
    const decision = gate.decide(compiled, plan.preparedAt);
    const execution = gate.execute(compiled, decision, {
      now: plan.preparedAt,
      confirmation: {
        confirmedBy: OWNER,
        confirmedAt: plan.preparedAt,
        renderedContextSha256: hash,
      },
    });
    return { compiled, decision, execution };
  };
  return { store, gate, colophon, execute };
};

const createProject = (
  colophon: ColophonController,
  minute = 1,
): ColophonMutationPlan =>
  colophon.prepareCreateProject({
    requestId: requestId(),
    workspaceId: WORKSPACE,
    actorUserId: OWNER,
    at: at(minute),
    title: 'Afterlight',
    brief: 'A creator directs two persistent Minds across one artifact.',
    artifactTitle: 'Creator brief',
    mediaType: 'text/markdown',
    content: '# Afterlight\nA quiet archive at the edge of dawn.',
  });

describe('Colophon model-external Controller and Proposal Gate', () => {
  it('runs the local operator-mediated lineage from Created through Published', () => {
    const { store, colophon, execute } = harness();
    const created = createProject(colophon);
    const createdResult = execute(created);
    expect(createdResult.decision).toMatchObject({
      verdict: 'CONFIRM_REQUIRED',
      axes: { effectDomain: 'lineage_authority' },
    });
    expect(createdResult.execution.receipt.outcome).toBe('confirmed_executed');
    const projectId = created.projectId;
    const initial = store.getColophonProject(WORKSPACE, projectId)!;
    const initialArtifact = initial.artifacts[0]!;

    const beforePreview = store.status().colophonLineageEventCount;
    const preview = colophon.previewContributionCapsule({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(2),
      projectId,
      recipientMindId: MIND,
      recipientAlias: 'afterlight-concept-mind',
      purpose: 'Create the central visual concept.',
      sourceArtifactId: initialArtifact.artifactId,
      allowedTask: {
        kind: 'concept',
        instruction: 'Return one concise visual concept in Markdown.',
        outputMediaType: 'text/markdown',
        maxOutputBytes: 8_000,
      },
      minimalContext: [
        {
          contextId: 'creator.motif',
          origin: 'creator_context',
          sensitivity: 'creator_private',
          category: 'creative_constraint',
          text: 'Use reflected light, but do not expose creator biography.',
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
      leaseMinutes: 30,
    });
    expect(preview.status).toBe('prepared_not_disclosed');
    expect(store.status().colophonLineageEventCount).toBe(beforePreview);
    expect(preview.presentation).toMatchObject({
      disclosureBoundary: {
        continuumSentAnything: false,
        retentionStatus: 'provider_unknown',
      },
    });

    const disclosure = colophon.prepareCapsuleDisclosure({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(3),
      capsule: preview.capsule,
    });
    execute(disclosure);
    expect(
      store.getColophonProject(WORKSPACE, projectId)?.disclosureReceipts[0],
    ).toMatchObject({
      egress_mode: 'operator_mediated',
      lease_enforcement: 'not_enforceable_externally',
      retention_status: 'provider_unknown',
      propagation_status: 'unknown',
    });

    const contribution = colophon.prepareContribution({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(4),
      projectId,
      capsuleId: preview.capsule.capsuleId,
      role: 'original_concept',
      outputTitle: 'Reflected archive concept',
      outputMediaType: 'text/markdown',
      outputContent:
        'The archive signs each contribution in the light it reflects.',
    });
    const contributionResult = execute(contribution);
    expect(contributionResult.compiled.proposal.evidenceTaint).toBe(
      'external_untrusted',
    );
    expect(contributionResult.execution.receipt.eventIds).toHaveLength(2);
    const afterContribution = store.getColophonProject(WORKSPACE, projectId)!;
    expect(afterContribution.contributions[0]).toMatchObject({
      evidenceClass: 'operator_attested',
      claimScope: 'observed_contribution_only',
      legalAuthorshipCertified: false,
      interactionId: null,
    });
    expect(afterContribution.derivations).toHaveLength(1);

    const output = afterContribution.artifacts.at(-1)!;
    const approval = colophon.prepareApproval({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(5),
      projectId,
      artifactId: output.artifactId,
      note: 'Creator selected this concept.',
    });
    execute(approval);

    const publication = colophon.preparePublicationRecord({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(6),
      projectId,
      artifactId: output.artifactId,
      publicationReference: 'Contest submission prepared by the creator.',
    });
    execute(publication);

    const dispute = colophon.prepareDispute({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(7),
      projectId,
      contributionId: afterContribution.contributions[0]!.contributionId,
      reason: 'Verify the recorded contribution before relying on it again.',
    });
    execute(dispute);
    const disputed = store.getColophonProject(WORKSPACE, projectId)!;
    expect(disputed.state).toBe('disputed');
    expect(disputed.disputes[0]).toMatchObject({ status: 'open' });

    const resolution = colophon.prepareDisputeResolution({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(8),
      projectId,
      disputeId: disputed.disputes[0]!.disputeId,
      resolution: 'The creator compared the source and closed the dispute.',
    });
    expect(resolution.capabilityId).toBe(
      'colophon.project.dispute.resolve',
    );
    execute(resolution);

    const final = store.getColophonProject(WORKSPACE, projectId)!;
    expect(final.state).toBe('published');
    expect(final.publishedArtifactId).toBe(output.artifactId);
    expect(final.project.legalAuthorshipCertified).toBe(false);
    expect(
      store
        .readColophonLineageEvents(WORKSPACE, projectId)
        .map((event) => event.body.kind),
    ).toEqual([
      'created',
      'capsule_approved',
      'contributed',
      'derived',
      'approved',
      'published',
      'disputed',
      'disputed',
    ]);
    expect(final.disputes[0]).toMatchObject({
      status: 'resolved',
      resumeState: 'published',
      resolvedBy: OWNER,
    });
    expect(store.listGateReceipts(WORKSPACE)).toHaveLength(7);
  });

  it('preserves prior lineage while boundary review pauses and resumes handoffs', () => {
    const { store, colophon, execute } = harness();
    const created = createProject(colophon, 10);
    execute(created);
    const boundary = colophon.prepareBoundaryChange({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(11),
      projectId: created.projectId,
      affectedMindIds: [MIND],
      reason: 'The recipient boundary changed.',
    });
    execute(boundary);
    expect(
      store.getColophonProject(WORKSPACE, created.projectId),
    ).toMatchObject({
      state: 'review_required',
      handoffsPaused: true,
      reviewRequired: true,
      artifacts: [{ title: 'Creator brief' }],
    });
    expect(() =>
      colophon.previewContributionCapsule({
        requestId: requestId(),
        workspaceId: WORKSPACE,
        actorUserId: OWNER,
        at: at(12),
        projectId: created.projectId,
        recipientMindId: MIND,
        recipientAlias: 'paused-mind',
        purpose: 'Must not proceed while paused.',
        sourceArtifactId: store.getColophonProject(WORKSPACE, created.projectId)!
          .artifacts[0]!.artifactId,
        allowedTask: {
          kind: 'concept',
          instruction: 'Do not run.',
          outputMediaType: 'text/plain',
          maxOutputBytes: 100,
        },
        minimalContext: [],
        excludedContext: [],
        parentCapsuleId: null,
        leaseMinutes: 5,
      }),
    ).toThrow(/active unpaused/u);

    const resolved = colophon.prepareBoundaryResolution({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(13),
      projectId: created.projectId,
      note: 'Creator reviewed and accepted the new boundary.',
    });
    execute(resolved);
    expect(
      store.getColophonProject(WORKSPACE, created.projectId),
    ).toMatchObject({
      state: 'active',
      handoffsPaused: false,
      reviewRequired: false,
    });
  });

  it('rejects a privacy-expanding child Capsule before it can be copied for disclosure', () => {
    const { store, colophon, execute } = harness();
    const created = createProject(colophon, 40);
    execute(created);
    const sourceArtifactId = store.getColophonProject(
      WORKSPACE,
      created.projectId,
    )!.artifacts[0]!.artifactId;
    const parent = colophon.previewContributionCapsule({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(41),
      projectId: created.projectId,
      recipientMindId: MIND,
      recipientAlias: 'first-mind',
      purpose: 'Prepare the first bounded concept.',
      sourceArtifactId,
      allowedTask: {
        kind: 'concept',
        instruction: 'Return one concept.',
        outputMediaType: 'text/plain',
        maxOutputBytes: 1_000,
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
      leaseMinutes: 30,
    });
    execute(
      colophon.prepareCapsuleDisclosure({
        requestId: requestId(),
        workspaceId: WORKSPACE,
        actorUserId: OWNER,
        at: at(42),
        capsule: parent.capsule,
      }),
    );
    const eventCount = store.status().colophonLineageEventCount;

    expect(() =>
      colophon.previewContributionCapsule({
        requestId: requestId(),
        workspaceId: WORKSPACE,
        actorUserId: OWNER,
        at: at(43),
        projectId: created.projectId,
        recipientMindId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        recipientAlias: 'second-mind',
        purpose: 'Adapt the first concept.',
        sourceArtifactId,
        allowedTask: {
          kind: 'adaptation',
          instruction: 'Return one adaptation.',
          outputMediaType: 'text/plain',
          maxOutputBytes: 1_000,
        },
        minimalContext: [
          {
            contextId: 'creator.motif',
            origin: 'creator_context',
            sensitivity: 'creator_private',
            category: 'creative_constraint',
            text: 'Use reflected light only.',
          },
          {
            contextId: 'creator.secret',
            origin: 'creator_context',
            sensitivity: 'creator_private',
            category: 'style_instruction',
            text: 'This private context did not exist in the parent.',
          },
        ],
        excludedContext: [
          {
            contextId: 'creator.biography',
            reason: 'sensitive',
            replacementLabel: '[creator biography excluded]',
          },
        ],
        parentCapsuleId: parent.capsule.capsuleId,
        leaseMinutes: 30,
      }),
    ).toThrow(/added private creator context creator\.secret/u);
    expect(store.status().colophonLineageEventCount).toBe(eventCount);
  });

  it('rejects a forged presentation hash and voids a plan whose project slice moved', () => {
    const { store, colophon, execute } = harness();
    const created = createProject(colophon, 20);
    execute(created);
    const first = colophon.prepareBoundaryChange({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(21),
      projectId: created.projectId,
      affectedMindIds: [MIND],
      reason: 'First prepared boundary change.',
    });
    const stale = colophon.prepareBoundaryChange({
      requestId: requestId(),
      workspaceId: WORKSPACE,
      actorUserId: OWNER,
      at: at(21),
      projectId: created.projectId,
      affectedMindIds: [MIND],
      reason: 'Competing prepared boundary change.',
    });

    expect(() => execute(first, sha256CanonicalJson('forged screen'))).toThrow(
      /does not match the controller-rendered presentation/u,
    );
    expect(store.status().colophonLineageEventCount).toBe(1);

    const forgedPresentation = {
      ...first,
      presentation: { action: 'Approve a different project and artifact' },
      presentationSha256: sha256CanonicalJson({
        action: 'Approve a different project and artifact',
      }),
    };
    expect(() =>
      execute(forgedPresentation as unknown as ColophonMutationPlan),
    ).toThrow(/controller-derived mutation presentation/u);
    expect(store.status().colophonLineageEventCount).toBe(1);

    const valid = execute(first);
    expect(valid.execution.receipt.outcome).toBe('confirmed_executed');
    const staleExecution = execute(stale);
    expect(staleExecution.execution.receipt.outcome).toBe('void_stale');
    expect(
      store
        .readColophonLineageEvents(WORKSPACE, created.projectId)
        .filter((event) => event.body.kind === 'boundary_changed'),
    ).toHaveLength(1);
  });
});
