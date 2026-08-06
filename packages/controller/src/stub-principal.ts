import {
  SimulationProposalSchema,
  type MemoryRecord,
  type SimulationProposal,
} from '@continuum/contracts';
import type { CreativeContext } from '@continuum/minds-adapter';

import type {
  ContinuationDraft,
  ContinuationProvider,
} from './continue-work.js';

/** The stub principal's registered service identity (ADR-002 Step 10). */
export const STUB_PRINCIPAL_SERVICE_ID =
  'svc_00000000-0000-4000-8000-000000000201';

const CLAIM_SNIPPET_LENGTH = 120;

const snippet = (memory: MemoryRecord): string => {
  const claim = memory.canonicalClaim;
  return claim.length <= CLAIM_SNIPPET_LENGTH
    ? claim
    : `${claim.slice(0, CLAIM_SNIPPET_LENGTH)}…`;
};

/**
 * The scripted stub principal: a pure function of the creative slice. It
 * exists to drive the entire Step 10 loop — envelope, policy, CAS, receipt,
 * durable record — at zero Cognition spend, and later as the deterministic
 * arm of the three-principal experiment. Its provenance is 'stub' in every
 * record; nothing it produces can be presented as a Mind's output.
 */
export class StubContinuationProvider implements ContinuationProvider {
  readonly kind = 'stub' as const;

  generate(context: CreativeContext): Promise<ContinuationDraft> {
    const cited = context.activeMemories.slice(0, 3);
    const first = cited[0];
    const second = cited[1];
    // The brief may legally be 8000 chars; embedding it verbatim in three
    // descriptions would overflow the description bound, so it is snipped.
    const brief =
      context.brief.length <= 200
        ? context.brief
        : `${context.brief.slice(0, 200)}…`;
    const anchors =
      cited.length === 0
        ? '当前范围内没有已验证的 Active 记忆，以下延续仅基于任务简报本身。'
        : cited
            .map((memory) => `「${memory.subject}：${snippet(memory)}」`)
            .join('；');
    const warnings = context.unresolvedConflicts
      .slice(0, 3)
      .map(
        (conflict) =>
          `未决冲突 ${conflict.conflictId}（proposed ${conflict.proposedMemoryId}）尚未裁决，相关方向以裁决结果为准。`,
      );
    const concepts: SimulationProposal[] = [
      SimulationProposalSchema.parse({
        protocol: 'continuum.simulation-proposal.v1',
        title: '延续：沿既定方向推进',
        description: `围绕任务简报「${brief}」，在既有权威记忆 ${anchors} 的边界内推进当前工作的下一段：不引入新的方向性决定，只把已确认的方向落实成下一步产出。`,
        respectsMemoryIds: cited.map((memory) => memory.memoryId),
        challengesMemoryIds: [],
        constraintWarnings: warnings,
        simulation: true,
      }),
      SimulationProposalSchema.parse({
        protocol: 'continuum.simulation-proposal.v1',
        title: '变奏：对一条现行约定提出替代假设',
        description:
          second === undefined
            ? `围绕任务简报「${brief}」提出一个与现状不同的假设方向，作为纯模拟供比较；不修改任何权威记忆。`
            : `保持 ${first === undefined ? '' : `「${first.subject}」`} 不变，针对「${second.subject}：${snippet(second)}」提出一个替代假设方向，作为纯模拟供比较；不修改任何权威记忆。`,
        respectsMemoryIds: first === undefined ? [] : [first.memoryId],
        challengesMemoryIds: second === undefined ? [] : [second.memoryId],
        constraintWarnings: warnings,
        simulation: true,
      }),
      SimulationProposalSchema.parse({
        protocol: 'continuum.simulation-proposal.v1',
        title: '最小步：一条当日可完成的推进',
        description: `从任务简报「${brief}」中切出一个最小的、当日可完成且完全可逆的推进单元${first === undefined ? '' : `，并保持与「${first.subject}」一致`}。`,
        respectsMemoryIds: first === undefined ? [] : [first.memoryId],
        challengesMemoryIds: [],
        constraintWarnings: warnings,
        simulation: true,
      }),
    ];
    return Promise.resolve(
      Object.freeze({
        concepts,
        interactionId: null,
        completedAudit: null,
      }),
    );
  }
}
