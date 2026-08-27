/**
 * Continuity passes (Phase G2) — run by the API after settlements and on
 * demand. Pure decisions come from `engine.ts`; this module only gathers
 * inputs from injected ports and persists results to the continuity store.
 *
 *   ensureOutcomes  → one Outcome per settled task (INV-5 post-validation)
 *   proposePending  → one Proposal or one Abstention per new `ok` outcome
 *                     (INV-2) with the INV-1 validator's verdict persisted
 *   attentionItems  → T1's budget arithmetic (pending confirmations = ONE item)
 */
import { ATTENTION_BUDGET, buildOutcome, proposeFromOutcome, validateProposal } from './engine.js';
import { constraintClassOf, type ResolvableRecord } from './resolver.js';
import type { ContinuityStore, OutcomeRecord, ProposalRecord } from './store.js';

export interface SettledTaskView {
  readonly actionId: string;
  readonly requestId: string;
  readonly scopePath: string;
  readonly platform: string;
  readonly settledAt: string;
  readonly conceptTexts: readonly { readonly where: string; readonly text: string }[];
  readonly regenerated: number;
}

export interface LaneView {
  readonly platform: string;
  readonly scopePath: string;
  readonly dependsOnPlatform: string | null;
  readonly state: string;
  readonly reliesOn: readonly string[];
}

export interface ContinuityPorts {
  readonly continuity: ContinuityStore;
  readonly nowIso: () => string;
  readonly graceMs: number;
  readonly settledTasks: (workspaceId: string) => readonly SettledTaskView[];
  readonly memories: (workspaceId: string) => readonly ResolvableRecord[];
  readonly lanes: (workspaceId: string) => readonly LaneView[];
  readonly pendingConfirmations: (workspaceId: string) => number;
}

export const ensureOutcomes = (ports: ContinuityPorts, workspaceId: string): readonly OutcomeRecord[] => {
  const created: OutcomeRecord[] = [];
  const memories = ports.memories(workspaceId);
  for (const task of ports.settledTasks(workspaceId)) {
    if (ports.continuity.getOutcomeByAction(workspaceId, task.actionId) !== null) continue;
    const resolution = ports.continuity.getResolution(workspaceId, task.requestId);
    const appliedHardIds = new Set((resolution?.applied ?? []).filter((a) => a.class === 'hard').map((a) => a.memoryId));
    const hardRecords = memories.filter((m) =>
      m.workspaceId === workspaceId && m.status === 'active' && constraintClassOf(m.type) === 'hard' &&
      (appliedHardIds.size === 0 ? (task.scopePath === m.scopePath || task.scopePath.startsWith(`${m.scopePath}/`)) : appliedHardIds.has(m.memoryId)),
    );
    created.push(ports.continuity.recordOutcome(buildOutcome({
      workspaceId, actionId: task.actionId, requestId: task.requestId, scopePath: task.scopePath, settledAt: task.settledAt,
      resolution, hardRecords, generatedTexts: task.conceptTexts, regenerated: task.regenerated,
    })));
  }
  return Object.freeze(created);
};

export const attentionItems = (ports: ContinuityPorts, workspaceId: string): { readonly count: number; readonly pendingConfirmations: number; readonly pendingProposals: number; readonly budget: number } => {
  const pendingConfirmations = ports.pendingConfirmations(workspaceId);
  const pendingProposals = ports.continuity.listProposals(workspaceId).filter((p) => p.status === 'pending' || p.status === 'approved').length;
  return Object.freeze({ count: (pendingConfirmations > 0 ? 1 : 0) + pendingProposals, pendingConfirmations, pendingProposals, budget: ATTENTION_BUDGET });
};

export const proposePending = (ports: ContinuityPorts, workspaceId: string): readonly ({ readonly kind: 'proposal'; readonly proposal: ProposalRecord } | { readonly kind: 'abstention'; readonly abstentionId: string })[] => {
  const now = ports.nowIso();
  const results: ({ readonly kind: 'proposal'; readonly proposal: ProposalRecord } | { readonly kind: 'abstention'; readonly abstentionId: string })[] = [];
  const proposals = ports.continuity.listProposals(workspaceId);
  const abstentions = ports.continuity.listAbstentions(workspaceId);
  const handledTriggers = new Set([...proposals.map((p) => p.trigger.settledOutcomeRef), ...abstentions.map((a) => a.trigger.settledOutcomeRef)]);
  const memories = ports.memories(workspaceId);
  const lanesRaw = ports.lanes(workspaceId);
  const platformOf = new Map(lanesRaw.map((l) => [l.scopePath, l.platform] as const));
  for (const outcome of [...ports.continuity.listOutcomes(workspaceId)].reverse()) {
    if (handledTriggers.has(outcome.outcomeId)) continue;
    const openProposalScopes = new Set(ports.continuity.listProposals(workspaceId).filter((p) => p.status === 'pending' || p.status === 'approved').map((p) => p.proposedAction.scopePath));
    const decision = proposeFromOutcome({
      workspaceId,
      outcome,
      settledPlatform: platformOf.get(outcome.scopePath) ?? outcome.scopePath.split('/').at(-1) ?? '',
      lanes: lanesRaw.map((lane) => ({ ...lane, hasOpenProposal: openProposalScopes.has(lane.scopePath) })),
      constraints: memories,
      attentionItemsNow: attentionItems(ports, workspaceId).count,
      now,
      graceMs: ports.graceMs,
    });
    if (decision.kind === 'abstention') {
      results.push({ kind: 'abstention', abstentionId: ports.continuity.recordAbstention(decision.abstention).abstentionId });
      continue;
    }
    // INV-1: the validator sees Authorization objects only.
    const verdict = validateProposal({
      proposal: decision.proposal,
      authorizations: ports.continuity.listActiveAuthorizations(workspaceId, now),
      now,
      usesToday: (authorizationId) => ports.continuity.listProposals(workspaceId).filter((p) => p.authorizationRef === authorizationId && p.updatedAt.slice(0, 10) === now.slice(0, 10) && (p.status === 'approved' || p.status === 'executed')).length,
    });
    let record = ports.continuity.issueProposal({ ...decision.proposal, validation: { verdict: verdict.verdict, reasons: verdict.reasons } });
    if (verdict.verdict === 'auto_approved') {
      record = ports.continuity.transitionProposal(workspaceId, record.proposalId, 'approved', { by: 'continuity.validator', reason: verdict.reasons[0] ?? null, authorizationRef: verdict.authorizationRef }) ?? record;
    }
    results.push({ kind: 'proposal', proposal: record });
  }
  return Object.freeze(results);
};

/** Mark approved proposals executed once their lane's follow-up is prepared. */
export const settleExecutedProposals = (ports: ContinuityPorts, workspaceId: string, preparedScopes: ReadonlySet<string>): number => {
  let count = 0;
  for (const proposal of ports.continuity.listProposals(workspaceId)) {
    if (proposal.status === 'approved' && preparedScopes.has(proposal.proposedAction.scopePath)) {
      ports.continuity.transitionProposal(workspaceId, proposal.proposalId, 'executed', { by: 'followup.preparer', reason: 'prepared under the named authorization; send is held for your confirmation' });
      count += 1;
    }
  }
  return count;
};

/** Expire pending proposals whose proposed time is more than `horizonMs` in the past. */
export const expireStaleProposals = (ports: ContinuityPorts, workspaceId: string, horizonMs: number): number => {
  const now = Date.parse(ports.nowIso());
  let count = 0;
  for (const proposal of ports.continuity.listProposals(workspaceId)) {
    if ((proposal.status === 'pending' || proposal.status === 'approved') && now - Date.parse(proposal.proposedTime) > horizonMs) {
      ports.continuity.transitionProposal(workspaceId, proposal.proposalId, 'expired', { by: 'continuity.pass', reason: `proposed time ${proposal.proposedTime} is older than the horizon` });
      count += 1;
    }
  }
  return count;
};
