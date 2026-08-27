import { proofValue, redactText, redactValue } from './redact.js';

/** @param {unknown} scopePath */
export const scopeSegments = (scopePath) =>
  String(scopePath ?? '').split('/').filter(Boolean);

/**
 * A lane is the task segment under `tasks/`; a memory declared at project
 * scope has no lane and is shown as project-wide rather than as a fake lane.
 * @param {unknown} scopePath
 */
export const scopeLane = (scopePath) => {
  const segments = scopeSegments(scopePath);
  const index = segments.indexOf('tasks');
  return index === -1 ? '' : segments[index + 1] ?? '';
};

export const cardView = (card, ref) => {
  const refusal = card.followUp?.status === 'refused' ? card.followUp.refusal : null;
  return Object.freeze({
    ref,
    key: proofValue(card.memoryId),
    title: redactText(card.title),
    platform: redactText(card.platform),
    state: refusal === null ? String(card.state) : 'refused',
    predecessor: card.dependsOnPlatform
      ? redactText(card.dependsOnPlatform)
      : null,
    settledAt: card.settlement?.settledAt ?? null,
    advancedAt: card.advancedBy?.settledAt ?? null,
    prepared: card.followUp?.status === 'prepared' && card.followUp?.prepared?.prepareRequestId
      ? String(card.followUp.prepared.prepareRequestId)
      : null,
    followUpStatus: String(card.followUp?.status ?? 'none'),
    refusal: refusal === null ? null : Object.freeze({
      reasonKey: 'refusal.declaredBoundary',
      proof: Object.freeze({
        receipt: proofValue(refusal.proposalId ?? ''),
        journal: proofValue(''),
        anchor: proofValue(''),
        raw: proofValue(refusal.proposalId ?? ''),
      }),
      raw: Object.freeze({ display: redactValue(refusal) }),
    }),
    task: card.latestTask
      ? Object.freeze({
          key: proofValue(card.latestTask.actionId),
          state: String(card.latestTask.actionState),
        })
      : null,
  });
};

export const memoryView = (memory, ref) => Object.freeze({
  ref,
  key: proofValue(memory.memoryId),
  statement: redactText(memory.canonicalClaim),
  subject: redactText(memory.subject),
  type: redactText(memory.type),
  status: String(memory.status),
  scope: redactText(memory.scopePath),
  when: memory.updatedAt ?? memory.createdAt,
  sources: Array.isArray(memory.evidenceSourceIds)
    ? memory.evidenceSourceIds.map(proofValue)
    : [],
  whyKey: memory.epistemicMode === 'human_approved'
    ? 'memory.whyHumanApproved'
    : 'memory.whyApproved',
  kind: redactText(memory.type),
  version: Number(memory.version ?? 1),
  since: memory.validFrom ?? memory.createdAt,
  project: redactText(scopeSegments(memory.scopePath)[1] ?? ''),
  lane: redactText(scopeLane(memory.scopePath)),
  proof: Object.freeze({
    receipt: proofValue(Object.values(memory.reviewContextSha256 ?? {})[0] ?? ''),
    journal: proofValue(memory.evidenceSourceIds?.[0] ?? ''),
    anchor: proofValue(''),
    raw: proofValue(memory.memoryId),
  }),
});

export const taskView = (task, ref) => Object.freeze({
  ref,
  key: proofValue(task.actionId ?? task.preparation?.actionId ?? ''),
  state: String(task.actionState ?? task.state ?? 'unknown'),
  variant: redactText(task.taskVariant ?? task.preparation?.taskVariant ?? ''),
  confirmedAt: task.preparation?.confirmedAt ?? task.confirmedAt ?? null,
  latestAt: task.latestAudit?.occurredAt ?? task.confirmedAt ?? null,
  recovered: task.latestAudit?.reconciled === true,
  resultAvailable: task.resultRef !== null && task.resultRef !== undefined,
  outbound: redactValue(
    task.preparation?.canonicalProviderRequest?.privateInput ?? {},
  ),
  proof: Object.freeze({
    receipt: proofValue(task.preparation?.renderedManifestSha256 ?? ''),
    journal: proofValue(
      task.latestAudit?.replySha256 ?? task.latestAudit?.requestSha256 ?? '',
    ),
    anchor: proofValue(task.preparation?.authorityHead?.lastEventHash ?? ''),
    raw: proofValue(task.actionId ?? task.preparation?.actionId ?? ''),
  }),
});

