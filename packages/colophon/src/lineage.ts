import {
  ArtifactDerivationSchema,
  ColophonArtifactSchema,
  ColophonLineageEventDraftSchema,
  ColophonLineageEventSchema,
  ColophonProjectProjectionSchema,
  ContributionCapsuleSchema,
  ContributionContextAtomSchema,
  ContributionRecallClaimSchema,
  ContributionRecallReconciliationSchema,
  DisclosureReceiptSchema,
  LineageDisputeSchema,
  ObservedContributionSchema,
  type ColophonArtifact,
  type ColophonLineageEvent,
  type ColophonLineageEventDraft,
  type ColophonProjectProjection,
  type ContributionCapsule,
  type ContributionContextAtom,
  type ContributionRecallClaim,
  type ContributionRecallClassification,
  type ContributionRecallReconciliation,
  type ObservedContribution,
} from '@continuum/contracts';
import {
  GENESIS_DIGEST,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';

const fail = (message: string): never => {
  throw new Error(message);
};

export const colophonArtifactContentSha256 = (content: string): string =>
  `sha256:${sha256Utf8(content)}`;

const contextAtomDigestInput = (
  atom: Omit<ContributionContextAtom, 'contentSha256'>,
): JsonValue => ({
  contextId: atom.contextId,
  origin: atom.origin,
  sensitivity: atom.sensitivity,
  category: atom.category,
  text: atom.text,
  sourceSha256: atom.sourceSha256,
});

export const contributionContextAtomSha256 = (
  rawAtom: Omit<ContributionContextAtom, 'contentSha256'>,
): string => {
  const parsed = ContributionContextAtomSchema.omit({ contentSha256: true }).parse(
    rawAtom,
  );
  return sha256CanonicalJson(
    contextAtomDigestInput(parsed as Omit<ContributionContextAtom, 'contentSha256'>),
  );
};

export const contributionCapsuleSha256 = (
  rawCapsule: ContributionCapsule,
): string =>
  sha256CanonicalJson(
    ContributionCapsuleSchema.parse(rawCapsule) as unknown as JsonValue,
  );

export const assertColophonArtifactIntegrity = (
  rawArtifact: ColophonArtifact,
): ColophonArtifact => {
  const artifact = ColophonArtifactSchema.parse(rawArtifact);
  if (colophonArtifactContentSha256(artifact.content) !== artifact.contentSha256) {
    fail(`artifact ${artifact.artifactId} content digest mismatch`);
  }
  return artifact;
};

export const assertContributionCapsuleIntegrity = (
  rawCapsule: ContributionCapsule,
): ContributionCapsule => {
  const capsule = ContributionCapsuleSchema.parse(rawCapsule);
  for (const atom of capsule.minimalContext) {
    const { contentSha256: _digest, ...digestInput } = atom;
    if (contributionContextAtomSha256(digestInput) !== atom.contentSha256) {
      fail(`capsule ${capsule.capsuleId} context ${atom.contextId} digest mismatch`);
    }
  }
  return capsule;
};

/**
 * The privacy proof is intentionally narrower than semantic minimisation:
 * Continuum can prove that creator-private context did not grow or mutate
 * between two capsules. It cannot prove that the remaining words were the
 * mathematically smallest possible prompt, so the product names the method
 * Policy-constrained Context Minimization rather than making an absolute
 * optimisation claim.
 */
export const assertMonotonicContextNarrowing = (
  rawParent: ContributionCapsule,
  rawChild: ContributionCapsule,
): void => {
  const parent = assertContributionCapsuleIntegrity(rawParent);
  const child = assertContributionCapsuleIntegrity(rawChild);
  if (
    child.workspaceId !== parent.workspaceId ||
    child.projectId !== parent.projectId
  ) {
    fail('capsule narrowing crosses a workspace or project boundary');
  }
  if (
    child.parentCapsuleId !== parent.capsuleId ||
    child.parentCapsuleSha256 !== contributionCapsuleSha256(parent)
  ) {
    fail('child capsule does not bind the exact parent capsule');
  }

  const parentPrivate = new Map(
    parent.minimalContext
      .filter(
        (atom) =>
          atom.origin === 'creator_context' && atom.sensitivity !== 'public',
      )
      .map((atom) => [atom.contextId, atom]),
  );
  const childPrivate = child.minimalContext.filter(
    (atom) =>
      atom.origin === 'creator_context' && atom.sensitivity !== 'public',
  );
  for (const atom of childPrivate) {
    const prior =
      parentPrivate.get(atom.contextId) ??
      fail(`child capsule added private creator context ${atom.contextId}`);
    if (prior.contentSha256 !== atom.contentSha256) {
      fail(`child capsule mutated private creator context ${atom.contextId}`);
    }
  }

  const childById = new Map(
    child.minimalContext.map((atom) => [atom.contextId, atom]),
  );
  for (const [contextId, prior] of parentPrivate) {
    const next = childById.get(contextId);
    if (next !== undefined && next.contentSha256 !== prior.contentSha256) {
      fail(`child capsule relabelled private context ${contextId}`);
    }
  }

  const excludedIds = new Set(
    child.excludedContext.map((entry) => entry.contextId),
  );
  for (const excluded of parent.excludedContext) {
    if (!excludedIds.has(excluded.contextId)) {
      fail(`child capsule forgot inherited exclusion ${excluded.contextId}`);
    }
  }
  for (const contextId of parentPrivate.keys()) {
    if (!childById.has(contextId) && !excludedIds.has(contextId)) {
      fail(`child capsule dropped ${contextId} without an exclusion receipt`);
    }
  }
  for (const atom of child.minimalContext) {
    if (
      atom.origin === 'prior_artifact' &&
      atom.sourceSha256 !== child.sourceArtifactHash
    ) {
      fail(
        `prior-artifact context ${atom.contextId} is not bound to the child source artifact`,
      );
    }
  }
  const inheritedExclusions = new Set(
    parent.excludedContext.map((entry) => entry.contextId),
  );
  if (
    child.minimalContext.some((atom) => inheritedExclusions.has(atom.contextId))
  ) {
    fail('child capsule reintroduced context the parent excluded');
  }
};

export const assertDisclosureReceiptIntegrity = (
  rawReceipt: unknown,
  rawCapsule: ContributionCapsule,
): void => {
  const receipt = DisclosureReceiptSchema.parse(rawReceipt);
  const capsule = assertContributionCapsuleIntegrity(rawCapsule);
  if (
    receipt.workspaceId !== capsule.workspaceId ||
    receipt.projectId !== capsule.projectId ||
    receipt.capsuleId !== capsule.capsuleId ||
    receipt.disclosed_to !== capsule.recipientMindId ||
    receipt.purpose !== capsule.purpose ||
    receipt.content_hash !== contributionCapsuleSha256(capsule)
  ) {
    fail('disclosure receipt does not bind the exact capsule and recipient');
  }
  if (
    receipt.disclosed_at < capsule.userApprovedAt ||
    receipt.disclosed_at > capsule.leaseExpiresAt
  ) {
    fail('disclosure occurred outside the approved context lease');
  }
  if (
    receipt.egress_mode === 'operator_mediated' &&
    receipt.lease_enforcement !== 'not_enforceable_externally'
  ) {
    fail('operator-mediated egress cannot claim external lease enforcement');
  }
};

const lineageDraftFromStored = (
  event: ColophonLineageEvent,
): ColophonLineageEventDraft =>
  ColophonLineageEventDraftSchema.parse({
    protocol: event.protocol,
    eventId: event.eventId,
    workspaceId: event.workspaceId,
    projectId: event.projectId,
    proposalId: event.proposalId,
    actor: event.actor,
    body: event.body,
    occurredAt: event.occurredAt,
  });

export const sealColophonLineageEvent = (
  rawDraft: ColophonLineageEventDraft,
  projectSequence: number,
  previousDigest: string,
): ColophonLineageEvent => {
  const draft = ColophonLineageEventDraftSchema.parse(rawDraft);
  if (!Number.isSafeInteger(projectSequence) || projectSequence < 1) {
    fail('lineage project sequence must be a positive safe integer');
  }
  const eventDigest = sha256CanonicalJson(draft as unknown as JsonValue);
  const digest = sha256CanonicalJson({
    protocol: 'continuum.colophon-lineage-chain.v1',
    projectId: draft.projectId,
    projectSequence,
    eventDigest,
    previousDigest,
  });
  return ColophonLineageEventSchema.parse({
    ...draft,
    projectSequence,
    eventDigest,
    previousDigest,
    digest,
  });
};

export const assertColophonLineageEventIntegrity = (
  rawEvent: ColophonLineageEvent,
): ColophonLineageEvent => {
  const event = ColophonLineageEventSchema.parse(rawEvent);
  const rebuilt = sealColophonLineageEvent(
    lineageDraftFromStored(event),
    event.projectSequence,
    event.previousDigest,
  );
  if (
    rebuilt.eventDigest !== event.eventDigest ||
    rebuilt.digest !== event.digest
  ) {
    fail(`lineage event ${event.eventId} digest mismatch`);
  }
  return event;
};

const requireHumanActor = (event: ColophonLineageEvent): string => {
  if (event.actor.kind !== 'human') {
    fail(`${event.body.kind} requires a human actor`);
  }
  return event.actor.principalId;
};

const requireControllerActor = (event: ColophonLineageEvent): void => {
  if (event.actor.kind !== 'controller') {
    fail(`${event.body.kind} requires the model-external controller actor`);
  }
};

const ensureArtifactScope = (
  artifact: ColophonArtifact,
  workspaceId: string,
  projectId: string,
): void => {
  if (
    artifact.workspaceId !== workspaceId ||
    artifact.projectId !== projectId
  ) {
    fail('artifact crosses the lineage workspace or project boundary');
  }
};

const contributionById = (
  projection: ColophonProjectProjection,
  contributionId: string,
): ObservedContribution | null =>
  projection.contributions.find(
    (contribution) => contribution.contributionId === contributionId,
  ) ?? null;

export const reduceColophonLineageEvent = (
  current: ColophonProjectProjection | null,
  rawEvent: ColophonLineageEvent,
): ColophonProjectProjection => {
  const event = assertColophonLineageEventIntegrity(rawEvent);
  if (current === null) {
    if (
      event.projectSequence !== 1 ||
      event.previousDigest !== GENESIS_DIGEST
    ) {
      fail('a Colophon lineage must begin with created at genesis sequence 1');
    }
    if (event.body.kind !== 'created') {
      return fail('a Colophon lineage must begin with a created event');
    }
    const body = event.body;
    const actorId = requireHumanActor(event);
    const project = body.project;
    const artifact = assertColophonArtifactIntegrity(body.initialArtifact);
    ensureArtifactScope(artifact, event.workspaceId, event.projectId);
    if (
      project.workspaceId !== event.workspaceId ||
      project.projectId !== event.projectId ||
      project.creatorUserId !== actorId ||
      artifact.createdBy.kind !== 'human' ||
      artifact.createdBy.userId !== actorId ||
      artifact.version !== 1
    ) {
      fail('created lineage does not bind its human creator and initial artifact');
    }
    return ColophonProjectProjectionSchema.parse({
      protocol: 'continuum.colophon-project-projection.v1',
      project,
      state: 'active',
      handoffsPaused: false,
      reviewRequired: false,
      stateBeforeReview: null,
      artifacts: [artifact],
      capsules: [],
      disclosureReceipts: [],
      contributions: [],
      derivations: [],
      disputes: [],
      reconciliations: [],
      selectedArtifactId: null,
      publishedArtifactId: null,
      lastEventId: event.eventId,
      lastSequence: event.projectSequence,
      lineageHeadDigest: event.digest,
      updatedAt: event.occurredAt,
    });
  }

  const projection = ColophonProjectProjectionSchema.parse(current);
  if (
    event.workspaceId !== projection.project.workspaceId ||
    event.projectId !== projection.project.projectId ||
    event.projectSequence !== projection.lastSequence + 1 ||
    event.previousDigest !== projection.lineageHeadDigest
  ) {
    fail('lineage event does not continue the current project head');
  }
  if (event.body.kind === 'created') {
    fail('a Colophon project can be created only once');
  }

  const next = {
    ...projection,
    artifacts: [...projection.artifacts],
    capsules: [...projection.capsules],
    disclosureReceipts: [...projection.disclosureReceipts],
    contributions: [...projection.contributions],
    derivations: [...projection.derivations],
    disputes: [...projection.disputes],
    reconciliations: [...projection.reconciliations],
    lastEventId: event.eventId,
    lastSequence: event.projectSequence,
    lineageHeadDigest: event.digest,
    updatedAt: event.occurredAt,
  };

  switch (event.body.kind) {
    case 'capsule_approved': {
      requireHumanActor(event);
      if (projection.state !== 'active' || projection.handoffsPaused) {
        fail('new contribution handoffs require an active unpaused project');
      }
      const capsule = assertContributionCapsuleIntegrity(event.body.capsule);
      if (
        next.capsules.some((entry) => entry.capsuleId === capsule.capsuleId)
      ) {
        fail('capsule identity already exists');
      }
      const sourceArtifact = next.artifacts.find(
        (artifact) => artifact.contentSha256 === capsule.sourceArtifactHash,
      );
      if (sourceArtifact === undefined) {
        fail('capsule source artifact hash is absent from this project');
      }
      if (capsule.parentCapsuleId !== null) {
        const parent =
          next.capsules.find(
            (entry) => entry.capsuleId === capsule.parentCapsuleId,
          ) ?? fail('capsule parent is absent');
        assertMonotonicContextNarrowing(parent, capsule);
      }
      assertDisclosureReceiptIntegrity(
        event.body.disclosureReceipt,
        capsule,
      );
      next.capsules.push(capsule);
      next.disclosureReceipts.push(event.body.disclosureReceipt);
      break;
    }
    case 'contributed': {
      requireHumanActor(event);
      if (projection.state !== 'active' || projection.handoffsPaused) {
        fail('contributions require an active unpaused project');
      }
      const contribution = ObservedContributionSchema.parse(
        event.body.contribution,
      );
      const output = assertColophonArtifactIntegrity(event.body.outputArtifact);
      ensureArtifactScope(output, event.workspaceId, event.projectId);
      if (
        next.contributions.some(
          (entry) => entry.contributionId === contribution.contributionId,
        ) ||
        next.artifacts.some((entry) => entry.artifactId === output.artifactId)
      ) {
        fail('contribution or output artifact identity already exists');
      }
      const capsule =
        next.capsules.find(
          (entry) => entry.capsuleId === contribution.capsuleId,
        ) ?? fail('contribution capsule is absent');
      if (
        next.contributions.some(
          (entry) => entry.capsuleId === contribution.capsuleId,
        )
      ) {
        fail('one capsule cannot authorize two observed contributions');
      }
      const input = next.artifacts.find(
        (artifact) => artifact.artifactId === contribution.inputArtifactId,
      );
      if (
        input === undefined ||
        input.contentSha256 !== contribution.inputArtifactHash ||
        capsule.sourceArtifactHash !== contribution.inputArtifactHash ||
        contribution.mindId !== capsule.recipientMindId ||
        contribution.alias !== capsule.recipientAlias ||
        output.artifactId !== contribution.outputArtifactId ||
        output.contentSha256 !== contribution.outputArtifactHash ||
        output.createdBy.kind !== 'mind' ||
        output.createdBy.mindId !== contribution.mindId ||
        output.createdBy.alias !== contribution.alias ||
        output.createdBy.evidenceClass !== contribution.evidenceClass
      ) {
        fail('contribution does not bind its capsule, input, output, Mind, and alias');
      }
      next.artifacts.push(output);
      next.contributions.push(contribution);
      break;
    }
    case 'derived': {
      requireControllerActor(event);
      const derivation = ArtifactDerivationSchema.parse(event.body.derivation);
      if (
        next.derivations.some(
          (entry) => entry.derivationId === derivation.derivationId,
        )
      ) {
        fail('derivation identity already exists');
      }
      const contribution = contributionById(
        projection,
        derivation.contributionId,
      );
      if (
        contribution === null ||
        contribution.inputArtifactId !== derivation.fromArtifactId ||
        contribution.outputArtifactId !== derivation.toArtifactId
      ) {
        fail('derivation does not match its observed contribution');
      }
      next.derivations.push(derivation);
      break;
    }
    case 'approved': {
      const body = event.body;
      const actorId = requireHumanActor(event);
      if (projection.state !== 'active' || projection.contributions.length < 1) {
        fail('approval requires an active project with an observed contribution');
      }
      if (
        actorId !== body.approvedBy ||
        !projection.artifacts.some(
          (artifact) => artifact.artifactId === body.artifactId,
        )
      ) {
        fail('approval does not bind the human actor and a project artifact');
      }
      next.state = 'approved';
      next.selectedArtifactId = body.artifactId;
      break;
    }
    case 'disputed': {
      const actorId = requireHumanActor(event);
      const dispute = LineageDisputeSchema.parse(event.body.dispute);
      const existingIndex = projection.disputes.findIndex(
        (entry) => entry.disputeId === dispute.disputeId,
      );
      if (dispute.status === 'open') {
        if (
          !['active', 'approved', 'published'].includes(projection.state) ||
          projection.disputes.some((entry) => entry.status === 'open') ||
          actorId !== dispute.raisedBy ||
          contributionById(projection, dispute.contributionId) === null ||
          existingIndex !== -1
        ) {
          fail(
            'an open dispute requires a unique observed contribution, a human raiser, and no existing open dispute',
          );
        }
        next.disputes.push(dispute);
        next.state = 'disputed';
        next.selectedArtifactId = projection.selectedArtifactId;
        break;
      }
      const existing =
        existingIndex === -1
          ? fail('a dispute resolution must name an existing open dispute')
          : projection.disputes[existingIndex]!;
      const expectedResumeState =
        projection.publishedArtifactId !== null
          ? 'published'
          : projection.selectedArtifactId !== null
            ? 'approved'
            : 'active';
      if (
        projection.state !== 'disputed' ||
        existing.status !== 'open' ||
        dispute.resolvedBy !== actorId ||
        dispute.resolvedAt !== event.occurredAt ||
        dispute.resumeState !== expectedResumeState ||
        dispute.projectId !== existing.projectId ||
        dispute.workspaceId !== existing.workspaceId ||
        dispute.contributionId !== existing.contributionId ||
        dispute.raisedBy !== existing.raisedBy ||
        dispute.reason !== existing.reason ||
        dispute.raisedAt !== existing.raisedAt
      ) {
        fail(
          'dispute resolution must preserve the open dispute and restore its exact pre-dispute state',
        );
      }
      next.disputes[existingIndex] = dispute;
      next.state = dispute.resumeState;
      break;
    }
    case 'published': {
      const body = event.body;
      const actorId = requireHumanActor(event);
      if (
        projection.state !== 'approved' ||
        actorId !== body.publishedBy ||
        projection.selectedArtifactId !== body.artifactId
      ) {
        fail('publication record requires the human-approved selected artifact');
      }
      next.state = 'published';
      next.publishedArtifactId = body.artifactId;
      break;
    }
    case 'boundary_changed': {
      requireHumanActor(event);
      const stateBeforeReview =
        projection.state === 'review_required'
          ? fail('an unresolved boundary review cannot be opened twice')
          : projection.state;
      next.stateBeforeReview = stateBeforeReview;
      next.state = 'review_required';
      next.handoffsPaused = true;
      next.reviewRequired = true;
      break;
    }
    case 'future_handoffs_paused':
    case 'review_required':
      requireControllerActor(event);
      if (projection.state !== 'review_required' || !projection.handoffsPaused) {
        fail(`${event.body.kind} requires an open boundary review`);
      }
      break;
    case 'review_resolved': {
      const actorId = requireHumanActor(event);
      if (
        projection.state !== 'review_required' ||
        projection.stateBeforeReview === null ||
        event.body.resumeState !== projection.stateBeforeReview ||
        event.body.resolvedBy !== actorId
      ) {
        fail('review resolution does not match the paused state and human actor');
      }
      next.state = event.body.resumeState;
      next.stateBeforeReview = null;
      next.handoffsPaused = false;
      next.reviewRequired = false;
      break;
    }
    case 'recall_reconciled': {
      if (
        event.actor.kind !== 'human' &&
        event.actor.kind !== 'controller'
      ) {
        fail('recall reconciliation requires a human or controller actor');
      }
      const reconciliation = ContributionRecallReconciliationSchema.parse(
        event.body.reconciliation,
      );
      if (
        projection.reconciliations.some(
          (entry) =>
            entry.reconciliationId === reconciliation.reconciliationId,
        )
      ) {
        fail('recall reconciliation identity already exists');
      }
      const expected = projection.contributions
        .filter((entry) => entry.mindId === reconciliation.mindId)
        .map((entry) => entry.contributionId)
        .sort();
      if (
        expected.join('\u0000') !==
        [...reconciliation.expectedContributionIds].sort().join('\u0000')
      ) {
        fail('recall reconciliation expected set diverges from the ledger');
      }
      next.reconciliations.push(reconciliation);
      break;
    }
  }

  return cloneAndFreezeJson(
    ColophonProjectProjectionSchema.parse(next) as unknown as JsonValue,
  ) as unknown as ColophonProjectProjection;
};

export const replayColophonLineage = (
  rawEvents: readonly ColophonLineageEvent[],
): ColophonProjectProjection => {
  if (rawEvents.length === 0) fail('cannot replay an empty Colophon lineage');
  let projection: ColophonProjectProjection | null = null;
  for (const event of rawEvents) {
    projection = reduceColophonLineageEvent(projection, event);
  }
  return projection ?? fail('lineage replay produced no project');
};

export interface RecallClassificationResult {
  readonly classification: ContributionRecallClassification;
  readonly expectedContributionIds: readonly string[];
  readonly matchedContributionIds: readonly string[];
  readonly conflictingClaims: readonly string[];
}

export const classifyContributionRecall = (input: {
  readonly expectedContributions: readonly ObservedContribution[];
  readonly claimedContributions: readonly ContributionRecallClaim[];
  readonly abstained: boolean;
}): RecallClassificationResult => {
  const expected = input.expectedContributions.map((entry) =>
    ObservedContributionSchema.parse(entry),
  );
  const claims = input.claimedContributions.map((entry) =>
    ContributionRecallClaimSchema.parse(entry),
  );
  const expectedById = new Map(
    expected.map((entry) => [entry.contributionId, entry]),
  );
  const matched: string[] = [];
  const conflicts: string[] = [];
  for (const claim of claims) {
    const stored = expectedById.get(claim.contributionId);
    if (stored === undefined) {
      conflicts.push(`claim names non-ledger contribution ${claim.contributionId}`);
    } else if (stored.outputArtifactHash !== claim.outputArtifactHash) {
      conflicts.push(`claim hash conflicts for ${claim.contributionId}`);
    } else {
      matched.push(claim.contributionId);
    }
  }
  const classification: ContributionRecallClassification =
    expected.length === 0 || (input.abstained && claims.length === 0)
      ? 'unknown'
      : conflicts.length > 0
        ? 'conflict'
        : matched.length === expected.length && claims.length === expected.length
          ? 'memory_match'
          : matched.length > 0
            ? 'partial'
            : 'unknown';
  return Object.freeze({
    classification,
    expectedContributionIds: Object.freeze(
      expected.map((entry) => entry.contributionId).sort(),
    ),
    matchedContributionIds: Object.freeze([...matched].sort()),
    conflictingClaims: Object.freeze([...conflicts]),
  });
};

export const buildContributionRecallReconciliation = (input: {
  readonly reconciliationId: string;
  readonly projectId: string;
  readonly workspaceId: string;
  readonly mindId: string;
  readonly alias: string;
  readonly promptSha256: string;
  readonly observedText: string;
  readonly abstained: boolean;
  readonly claimedContributions: readonly ContributionRecallClaim[];
  readonly expectedContributions: readonly ObservedContribution[];
  readonly interactionId: string | null;
  readonly replyFingerprint: string | null;
  readonly evidenceClass: 'controller_observed' | 'operator_attested';
  readonly observedAt: string;
}): ContributionRecallReconciliation => {
  const classification = classifyContributionRecall({
    expectedContributions: input.expectedContributions,
    claimedContributions: input.claimedContributions,
    abstained: input.abstained,
  });
  return ContributionRecallReconciliationSchema.parse({
    protocol: 'continuum.contribution-recall-reconciliation.v1',
    reconciliationId: input.reconciliationId,
    projectId: input.projectId,
    workspaceId: input.workspaceId,
    mindId: input.mindId,
    alias: input.alias,
    promptMode: 'zero_lineage_context',
    promptSha256: input.promptSha256,
    contextInjected: false,
    observedText: input.observedText,
    abstained: input.abstained,
    claimedContributions: input.claimedContributions,
    expectedContributionIds: classification.expectedContributionIds,
    matchedContributionIds: classification.matchedContributionIds,
    conflictingClaims: classification.conflictingClaims,
    classification: classification.classification,
    interactionId: input.interactionId,
    replyFingerprint: input.replyFingerprint,
    evidenceClass: input.evidenceClass,
    authoritative: false,
    observedAt: input.observedAt,
  });
};

export { GENESIS_DIGEST as COLOPHON_LINEAGE_GENESIS_DIGEST };
