import { describe, expect, it } from 'vitest';

import {
  COLOPHON_CONTEXT_MINIMIZATION_METHOD,
  COLOPHON_OBSERVED_LINEAGE_CLAIM,
  type ColophonArtifact,
  type ColophonLineageEvent,
  type ColophonLineageEventBody,
  type ColophonProjectProjection,
  type ContributionCapsule,
  type ContributionContextAtom,
  type ObservedContribution,
} from '@continuum/contracts';
import { GENESIS_DIGEST, sha256CanonicalJson } from '@continuum/memory-kernel';

import {
  assertColophonLineageEventIntegrity,
  assertMonotonicContextNarrowing,
  buildContributionRecallReconciliation,
  classifyContributionRecall,
  colophonArtifactContentSha256,
  contributionCapsuleSha256,
  contributionContextAtomSha256,
  reduceColophonLineageEvent,
  sealColophonLineageEvent,
} from '../src/index.js';

const prefixed = (prefix: string, n: number): string =>
  `${prefix}_00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const rawUuid = (n: number): string =>
  `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const workspaceId = prefixed('wsp', 1);
const projectId = prefixed('clp', 2);
const userId = prefixed('usr', 3);
const serviceId = prefixed('svc', 4);
const mindA = rawUuid(5);
const mindB = rawUuid(6);
const time = (minute: number): string =>
  `2026-08-09T12:${minute.toString().padStart(2, '0')}:00.000Z`;

const contextAtom = (
  contextId: string,
  text: string,
  sensitivity: ContributionContextAtom['sensitivity'] = 'creator_private',
): ContributionContextAtom => {
  const withoutDigest = {
    contextId,
    origin: 'creator_context' as const,
    sensitivity,
    category: 'project_fact' as const,
    text,
    sourceSha256: sha256CanonicalJson(`source:${contextId}`),
  };
  return {
    ...withoutDigest,
    contentSha256: contributionContextAtomSha256(withoutDigest),
  };
};

const artifact = (input: {
  id: number;
  title: string;
  content: string;
  creator: ColophonArtifact['createdBy'];
  minute: number;
  version?: number;
}): ColophonArtifact => ({
  protocol: 'continuum.colophon-artifact.v1',
  artifactId: prefixed('art', input.id),
  projectId,
  workspaceId,
  version: input.version ?? 1,
  title: input.title,
  mediaType: 'text/markdown',
  content: input.content,
  contentSha256: colophonArtifactContentSha256(input.content),
  createdBy: input.creator,
  createdAt: time(input.minute),
});

const capsule = (input: {
  id: number;
  mindId: string;
  alias: string;
  source: ColophonArtifact;
  minute: number;
  context: readonly ContributionContextAtom[];
  excluded?: ContributionCapsule['excludedContext'];
  parent?: ContributionCapsule;
}): ContributionCapsule => ({
  protocol: 'continuum.contribution-capsule.v1',
  capsuleId: prefixed('cpc', input.id),
  projectId,
  workspaceId,
  recipientMindId: input.mindId,
  recipientAlias: input.alias,
  purpose: `Create contribution for ${input.source.title}`,
  sourceArtifactHash: input.source.contentSha256,
  allowedTask: {
    kind: input.parent === undefined ? 'concept' : 'adaptation',
    instruction: 'Return only the requested creative artifact.',
    outputMediaType: 'text/markdown',
    maxOutputBytes: 16_000,
  },
  minimalContext: [...input.context],
  excludedContext: [...(input.excluded ?? [])],
  parentCapsuleId: input.parent?.capsuleId ?? null,
  parentCapsuleSha256:
    input.parent === undefined ? null : contributionCapsuleSha256(input.parent),
  userApprovedAt: time(input.minute),
  leaseExpiresAt: time(input.minute + 5),
  createdAt: time(input.minute),
});

const contribution = (input: {
  id: number;
  capsule: ContributionCapsule;
  source: ColophonArtifact;
  output: ColophonArtifact;
  role: ObservedContribution['role'];
  minute: number;
}): ObservedContribution => ({
  protocol: 'continuum.observed-contribution.v1',
  contributionId: prefixed('ctr', input.id),
  projectId,
  workspaceId,
  capsuleId: input.capsule.capsuleId,
  mindId: input.capsule.recipientMindId,
  alias: input.capsule.recipientAlias,
  role: input.role,
  inputArtifactId: input.source.artifactId,
  inputArtifactHash: input.source.contentSha256,
  outputArtifactId: input.output.artifactId,
  outputArtifactHash: input.output.contentSha256,
  interactionId: null,
  replyFingerprint: null,
  evidenceClass: 'operator_attested',
  claimScope: 'observed_contribution_only',
  legalAuthorshipCertified: false,
  observedAt: time(input.minute),
});

const apply = (
  projection: ColophonProjectProjection | null,
  body: ColophonLineageEventBody,
  n: number,
): { projection: ColophonProjectProjection; event: ColophonLineageEvent } => {
  const controllerKinds = new Set([
    'derived',
    'future_handoffs_paused',
    'review_required',
  ]);
  const event = sealColophonLineageEvent(
    {
      protocol: 'continuum.colophon-lineage-event.v1',
      eventId: prefixed('evt', n),
      workspaceId,
      projectId,
      proposalId: prefixed('prp', n),
      actor: controllerKinds.has(body.kind)
        ? { kind: 'controller', principalId: serviceId }
        : { kind: 'human', principalId: userId },
      body,
      occurredAt: time(n),
    },
    projection === null ? 1 : projection.lastSequence + 1,
    projection?.lineageHeadDigest ?? GENESIS_DIGEST,
  );
  return { projection: reduceColophonLineageEvent(projection, event), event };
};

const created = (): {
  projection: ColophonProjectProjection;
  brief: ColophonArtifact;
} => {
  const brief = artifact({
    id: 10,
    title: 'Creator brief',
    content: '# Afterlight\nA quiet archive at the edge of dawn.',
    creator: { kind: 'human', userId },
    minute: 1,
  });
  const result = apply(
    null,
    {
      kind: 'created',
      project: {
        protocol: 'continuum.colophon-project.v1',
        projectId,
        workspaceId,
        title: 'Afterlight',
        brief: 'Two persistent Minds build one creative artifact.',
        creatorUserId: userId,
        claimStandard: COLOPHON_OBSERVED_LINEAGE_CLAIM,
        contextMinimizationMethod: COLOPHON_CONTEXT_MINIMIZATION_METHOD,
        legalAuthorshipCertified: false,
        createdAt: time(1),
      },
      initialArtifact: brief,
    },
    1,
  );
  return { projection: result.projection, brief };
};

const withObservedContribution = (): {
  projection: ColophonProjectProjection;
  observed: ObservedContribution;
  output: ColophonArtifact;
} => {
  let { projection, brief } = created();
  const handoff = capsule({
    id: 70,
    mindId: mindA,
    alias: 'dispute-test-mind',
    source: brief,
    minute: 2,
    context: [],
  });
  ({ projection } = apply(
    projection,
    {
      kind: 'capsule_approved',
      capsule: handoff,
      disclosureReceipt: {
        protocol: 'continuum.disclosure-receipt.v1',
        disclosureReceiptId: prefixed('dsr', 70),
        projectId,
        workspaceId,
        capsuleId: handoff.capsuleId,
        disclosed_to: mindA,
        disclosed_at: time(2),
        content_hash: contributionCapsuleSha256(handoff),
        purpose: handoff.purpose,
        retention_status: 'provider_unknown',
        propagation_status: 'unknown',
        lease_enforcement: 'not_enforceable_externally',
        egress_mode: 'operator_mediated',
      },
    },
    2,
  ));
  const output = artifact({
    id: 71,
    title: 'Observed contribution',
    content: 'A contribution whose lineage may be disputed.',
    creator: {
      kind: 'mind',
      mindId: mindA,
      alias: handoff.recipientAlias,
      evidenceClass: 'operator_attested',
    },
    minute: 3,
  });
  const observed = contribution({
    id: 72,
    capsule: handoff,
    source: brief,
    output,
    role: 'original_concept',
    minute: 3,
  });
  ({ projection } = apply(
    projection,
    { kind: 'contributed', contribution: observed, outputArtifact: output },
    3,
  ));
  return { projection, observed, output };
};

describe('Contribution Airlock monotonic narrowing', () => {
  it('permits private context to shrink and records every dropped atom', () => {
    const { brief } = created();
    const privateA = contextAtom('creator.private-a', 'private A');
    const privateB = contextAtom('creator.private-b', 'private B');
    const parent = capsule({
      id: 20,
      mindId: mindA,
      alias: 'afterlight-concept-a',
      source: brief,
      minute: 2,
      context: [privateA, privateB],
    });
    const output = artifact({
      id: 11,
      title: 'Concept',
      content: 'The archive remembers in reflected light.',
      creator: {
        kind: 'mind',
        mindId: mindA,
        alias: parent.recipientAlias,
        evidenceClass: 'operator_attested',
      },
      minute: 3,
    });
    const child = capsule({
      id: 21,
      mindId: mindB,
      alias: 'afterlight-adaptation-b',
      source: output,
      minute: 4,
      context: [privateA],
      excluded: [
        {
          contextId: privateB.contextId,
          reason: 'monotonic_narrowing',
          replacementLabel: '[private background excluded]',
        },
      ],
      parent,
    });
    expect(() => assertMonotonicContextNarrowing(parent, child)).not.toThrow();
  });

  it('rejects added, mutated, or silently dropped private context', () => {
    const { brief } = created();
    const first = contextAtom('creator.private-a', 'private A');
    const parent = capsule({
      id: 20,
      mindId: mindA,
      alias: 'afterlight-concept-a',
      source: brief,
      minute: 2,
      context: [first],
    });
    const source = artifact({
      id: 11,
      title: 'Concept',
      content: 'Concept',
      creator: {
        kind: 'mind',
        mindId: mindA,
        alias: parent.recipientAlias,
        evidenceClass: 'operator_attested',
      },
      minute: 3,
    });
    const added = capsule({
      id: 21,
      mindId: mindB,
      alias: 'afterlight-adaptation-b',
      source,
      minute: 4,
      context: [first, contextAtom('creator.new-private', 'new private')],
      parent,
    });
    expect(() => assertMonotonicContextNarrowing(parent, added)).toThrow(
      /added private creator context/u,
    );
    const dropped = capsule({
      id: 22,
      mindId: mindB,
      alias: 'afterlight-adaptation-b',
      source,
      minute: 4,
      context: [],
      parent,
    });
    expect(() => assertMonotonicContextNarrowing(parent, dropped)).toThrow(
      /without an exclusion receipt/u,
    );
  });
});

describe('append-only Colophon lineage state machine', () => {
  it('resolves disputes back to each exact pre-dispute state without rewriting the open event', () => {
    for (const target of ['active', 'approved', 'published'] as const) {
      let { projection, observed, output } = withObservedContribution();
      let sequence = 4;
      if (target === 'approved' || target === 'published') {
        ({ projection } = apply(
          projection,
          {
            kind: 'approved',
            artifactId: output.artifactId,
            approvedBy: userId,
            note: 'Select before dispute.',
          },
          sequence,
        ));
        sequence += 1;
      }
      if (target === 'published') {
        ({ projection } = apply(
          projection,
          {
            kind: 'published',
            artifactId: output.artifactId,
            publishedBy: userId,
            publicationReference: 'Observed publication before dispute.',
            publicationObservedAt: time(sequence),
            externalPublicationPerformedByContinuum: false,
          },
          sequence,
        ));
        sequence += 1;
      }
      const open = {
        protocol: 'continuum.lineage-dispute.v1' as const,
        disputeId: prefixed('lnd', 80 + sequence),
        projectId,
        workspaceId,
        contributionId: observed.contributionId,
        raisedBy: userId,
        reason: `Verify the ${target} lineage observation.`,
        status: 'open' as const,
        raisedAt: time(sequence),
      };
      const opened = apply(
        projection,
        { kind: 'disputed', dispute: open },
        sequence,
      );
      projection = opened.projection;
      expect(projection.state).toBe('disputed');
      expect(opened.event.body).toMatchObject({
        kind: 'disputed',
        dispute: { status: 'open' },
      });
      sequence += 1;
      const resolved = {
        ...open,
        status: 'resolved' as const,
        resolvedBy: userId,
        resolution: 'The creator reviewed the evidence and closed the dispute.',
        resumeState: target,
        resolvedAt: time(sequence),
      };
      ({ projection } = apply(
        projection,
        { kind: 'disputed', dispute: resolved },
        sequence,
      ));
      expect(projection.state).toBe(target);
      expect(projection.disputes).toEqual([resolved]);
      expect(() =>
        apply(
          projection,
          { kind: 'disputed', dispute: resolved },
          sequence + 1,
        ),
      ).toThrow(/existing open dispute|restore its exact pre-dispute state/u);
    }
  });

  it('replays two Mind handoffs through human approval and local publication record', () => {
    let { projection, brief } = created();
    const contextA = contextAtom('creator.private-a', 'Only the necessary motif.');
    const capsuleA = capsule({
      id: 20,
      mindId: mindA,
      alias: 'afterlight-concept-a',
      source: brief,
      minute: 2,
      context: [contextA],
    });
    ({ projection } = apply(
      projection,
      {
        kind: 'capsule_approved',
        capsule: capsuleA,
        disclosureReceipt: {
          protocol: 'continuum.disclosure-receipt.v1',
          disclosureReceiptId: prefixed('dsr', 20),
          projectId,
          workspaceId,
          capsuleId: capsuleA.capsuleId,
          disclosed_to: mindA,
          disclosed_at: time(2),
          content_hash: contributionCapsuleSha256(capsuleA),
          purpose: capsuleA.purpose,
          retention_status: 'provider_unknown',
          propagation_status: 'unknown',
          lease_enforcement: 'not_enforceable_externally',
          egress_mode: 'operator_mediated',
        },
      },
      2,
    ));
    const concept = artifact({
      id: 11,
      title: 'Original concept',
      content: 'The archive remembers in reflected light.',
      creator: {
        kind: 'mind',
        mindId: mindA,
        alias: capsuleA.recipientAlias,
        evidenceClass: 'operator_attested',
      },
      minute: 3,
    });
    const contributionA = contribution({
      id: 30,
      capsule: capsuleA,
      source: brief,
      output: concept,
      role: 'original_concept',
      minute: 3,
    });
    ({ projection } = apply(
      projection,
      { kind: 'contributed', contribution: contributionA, outputArtifact: concept },
      3,
    ));
    ({ projection } = apply(
      projection,
      {
        kind: 'derived',
        derivation: {
          protocol: 'continuum.artifact-derivation.v1',
          derivationId: prefixed('drv', 30),
          projectId,
          workspaceId,
          contributionId: contributionA.contributionId,
          fromArtifactId: brief.artifactId,
          toArtifactId: concept.artifactId,
          relation: 'concept_from',
          recordedAt: time(4),
        },
      },
      4,
    ));

    const artifactContext = {
      contextId: 'artifact.concept',
      origin: 'prior_artifact' as const,
      sensitivity: 'public' as const,
      category: 'project_fact' as const,
      text: concept.content,
      sourceSha256: concept.contentSha256,
      contentSha256: '',
    };
    artifactContext.contentSha256 = contributionContextAtomSha256({
      contextId: artifactContext.contextId,
      origin: artifactContext.origin,
      sensitivity: artifactContext.sensitivity,
      category: artifactContext.category,
      text: artifactContext.text,
      sourceSha256: artifactContext.sourceSha256,
    });
    const capsuleB = capsule({
      id: 21,
      mindId: mindB,
      alias: 'afterlight-adaptation-b',
      source: concept,
      minute: 5,
      context: [artifactContext],
      excluded: [
        {
          contextId: contextA.contextId,
          reason: 'monotonic_narrowing',
          replacementLabel: '[creator-private motif excluded]',
        },
      ],
      parent: capsuleA,
    });
    ({ projection } = apply(
      projection,
      {
        kind: 'capsule_approved',
        capsule: capsuleB,
        disclosureReceipt: {
          protocol: 'continuum.disclosure-receipt.v1',
          disclosureReceiptId: prefixed('dsr', 21),
          projectId,
          workspaceId,
          capsuleId: capsuleB.capsuleId,
          disclosed_to: mindB,
          disclosed_at: time(5),
          content_hash: contributionCapsuleSha256(capsuleB),
          purpose: capsuleB.purpose,
          retention_status: 'provider_unknown',
          propagation_status: 'unknown',
          lease_enforcement: 'not_enforceable_externally',
          egress_mode: 'operator_mediated',
        },
      },
      5,
    ));
    const adaptation = artifact({
      id: 12,
      title: 'Adaptation',
      content: 'At dawn, every reflection signs the work it carried forward.',
      creator: {
        kind: 'mind',
        mindId: mindB,
        alias: capsuleB.recipientAlias,
        evidenceClass: 'operator_attested',
      },
      minute: 6,
    });
    const contributionB = contribution({
      id: 31,
      capsule: capsuleB,
      source: concept,
      output: adaptation,
      role: 'adaptation',
      minute: 6,
    });
    ({ projection } = apply(
      projection,
      {
        kind: 'contributed',
        contribution: contributionB,
        outputArtifact: adaptation,
      },
      6,
    ));
    ({ projection } = apply(
      projection,
      {
        kind: 'derived',
        derivation: {
          protocol: 'continuum.artifact-derivation.v1',
          derivationId: prefixed('drv', 31),
          projectId,
          workspaceId,
          contributionId: contributionB.contributionId,
          fromArtifactId: concept.artifactId,
          toArtifactId: adaptation.artifactId,
          relation: 'adapted_from',
          recordedAt: time(7),
        },
      },
      7,
    ));
    ({ projection } = apply(
      projection,
      {
        kind: 'approved',
        artifactId: adaptation.artifactId,
        approvedBy: userId,
        note: 'Human creator selected the adaptation.',
      },
      8,
    ));
    ({ projection } = apply(
      projection,
      {
        kind: 'published',
        artifactId: adaptation.artifactId,
        publishedBy: userId,
        publicationReference: 'Local contest preview candidate',
        publicationObservedAt: time(9),
        externalPublicationPerformedByContinuum: false,
      },
      9,
    ));

    expect(projection.state).toBe('published');
    expect(projection.contributions.map((entry) => entry.role)).toEqual([
      'original_concept',
      'adaptation',
    ]);
    expect(projection.derivations).toHaveLength(2);
    expect(projection.disclosureReceipts).toHaveLength(2);
    expect(projection.publishedArtifactId).toBe(adaptation.artifactId);
    expect(projection.project.legalAuthorshipCertified).toBe(false);
  });

  it('keeps past lineage valid while a boundary change pauses future handoffs', () => {
    let { projection } = created();
    ({ projection } = apply(
      projection,
      {
        kind: 'boundary_changed',
        affectedMindIds: [mindA],
        reason: 'Recipient boundary changed.',
      },
      2,
    ));
    ({ projection } = apply(
      projection,
      { kind: 'future_handoffs_paused', reason: 'Pause only future handoffs.' },
      3,
    ));
    ({ projection } = apply(
      projection,
      { kind: 'review_required', reason: 'Human review is required.' },
      4,
    ));
    expect(projection.state).toBe('review_required');
    expect(projection.artifacts).toHaveLength(1);
    expect(projection.handoffsPaused).toBe(true);
    ({ projection } = apply(
      projection,
      {
        kind: 'review_resolved',
        resolvedBy: userId,
        note: 'The creator accepted the new boundary.',
        resumeState: 'active',
      },
      5,
    ));
    expect(projection.state).toBe('active');
    expect(projection.handoffsPaused).toBe(false);
  });

  it('rejects chain tampering and illegal publication before approval', () => {
    const { projection, brief } = created();
    const forged = sealColophonLineageEvent(
      {
        protocol: 'continuum.colophon-lineage-event.v1',
        eventId: prefixed('evt', 2),
        workspaceId,
        projectId,
        proposalId: prefixed('prp', 2),
        actor: { kind: 'human', principalId: userId },
        body: {
          kind: 'published',
          artifactId: brief.artifactId,
          publishedBy: userId,
          publicationReference: 'not approved',
          publicationObservedAt: time(2),
          externalPublicationPerformedByContinuum: false,
        },
        occurredAt: time(2),
      },
      2,
      projection.lineageHeadDigest,
    );
    expect(() => reduceColophonLineageEvent(projection, forged)).toThrow(
      /requires the human-approved selected artifact/u,
    );
    expect(() =>
      assertColophonLineageEventIntegrity({
        ...forged,
        digest: sha256CanonicalJson('forged'),
      }),
    ).toThrow(/digest mismatch/u);
  });
});

describe('contribution recall reconciliation', () => {
  const expected = (hashSeed: string): ObservedContribution => ({
    protocol: 'continuum.observed-contribution.v1',
    contributionId: prefixed('ctr', 30),
    projectId,
    workspaceId,
    capsuleId: prefixed('cpc', 20),
    mindId: mindA,
    alias: 'afterlight-concept-a',
    role: 'original_concept',
    inputArtifactId: prefixed('art', 10),
    inputArtifactHash: sha256CanonicalJson('input'),
    outputArtifactId: prefixed('art', 11),
    outputArtifactHash: sha256CanonicalJson(hashSeed),
    interactionId: null,
    replyFingerprint: null,
    evidenceClass: 'operator_attested',
    claimScope: 'observed_contribution_only',
    legalAuthorshipCertified: false,
    observedAt: time(3),
  });

  it('classifies exact, partial, conflicting, and unknown claims conservatively', () => {
    const row = expected('output');
    expect(
      classifyContributionRecall({
        expectedContributions: [row],
        claimedContributions: [
          {
            contributionId: row.contributionId,
            outputArtifactHash: row.outputArtifactHash,
          },
        ],
        abstained: false,
      }).classification,
    ).toBe('memory_match');
    expect(
      classifyContributionRecall({
        expectedContributions: [row, { ...row, contributionId: prefixed('ctr', 31) }],
        claimedContributions: [
          {
            contributionId: row.contributionId,
            outputArtifactHash: row.outputArtifactHash,
          },
        ],
        abstained: false,
      }).classification,
    ).toBe('partial');
    expect(
      classifyContributionRecall({
        expectedContributions: [row],
        claimedContributions: [
          {
            contributionId: row.contributionId,
            outputArtifactHash: sha256CanonicalJson('wrong'),
          },
        ],
        abstained: false,
      }).classification,
    ).toBe('conflict');
    expect(
      classifyContributionRecall({
        expectedContributions: [row],
        claimedContributions: [],
        abstained: true,
      }).classification,
    ).toBe('unknown');
  });

  it('builds a non-authoritative zero-context reconciliation record', () => {
    const row = expected('output');
    const record = buildContributionRecallReconciliation({
      reconciliationId: prefixed('clr', 40),
      projectId,
      workspaceId,
      mindId: mindA,
      alias: row.alias,
      promptSha256: sha256CanonicalJson('What did you contribute?'),
      observedText: 'I created the original concept.',
      abstained: false,
      claimedContributions: [
        {
          contributionId: row.contributionId,
          outputArtifactHash: row.outputArtifactHash,
        },
      ],
      expectedContributions: [row],
      interactionId: null,
      replyFingerprint: null,
      evidenceClass: 'operator_attested',
      observedAt: time(10),
    });
    expect(record.classification).toBe('memory_match');
    expect(record.contextInjected).toBe(false);
    expect(record.authoritative).toBe(false);
  });
});
