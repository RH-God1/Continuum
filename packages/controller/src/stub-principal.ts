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
    // W3.5: when the creative slice contains an open platform task
    // (`open-task:<platform>` as data), the stub produces realistic,
    // platform-shaped drafts — labeled 模拟 — so the zero-spend dry run and
    // any fallback footage read like the product, not like lorem. Provenance
    // stays 'stub' in every record; nothing here can pass as a Mind's output.
    const openTask = context.activeMemories.find(
      (memory) =>
        memory.type === 'commitment' && memory.subject.startsWith('open-task:'),
    );
    const platform = openTask?.subject.split(':')[1] ?? null;
    if (platform === 'linkedin_post' || platform === 'x_thread') {
      const style = context.activeMemories.find(
        (memory) => memory.type === 'preference',
      );
      const fact = context.activeMemories.find(
        (memory) => memory.type === 'project_state',
      );
      const avoided = context.activeMemories
        .filter((memory) => memory.type === 'mistake')
        .map((memory) => snippet(memory));
      const styleNote = style === undefined ? '' : `按「${snippet(style)}」执行。`;
      const factLine = fact === undefined ? brief : snippet(fact);
      const avoidNote =
        avoided.length === 0 ? '' : `全程避开：${avoided.join('；')}。`;
      const respected = context.activeMemories
        .filter((memory) => memory.type !== 'commitment')
        .slice(0, 8)
        .map((memory) => memory.memoryId);
      const drafts: readonly (readonly [string, string])[] =
        platform === 'linkedin_post'
          ? [
              [
                '模拟 · LinkedIn 帖子草稿 A（直述）',
                `我把一篇长文压成了一次可以复现的过程。\n\n${factLine}\n\n这一版按事实顺序讲：先说什么成立，再说为什么成立，最后说它对创作者意味着什么。${styleNote}${avoidNote}`,
              ],
              [
                '模拟 · LinkedIn 帖子草稿 B（提问开场）',
                `如果关掉页面，你的创作助手还记得你拒绝过什么吗？\n\n${factLine}\n\n这一版从读者的工作场景切入，用两段说明机制，结尾落在一个可验证的结论上。${styleNote}${avoidNote}`,
              ],
              [
                '模拟 · LinkedIn 帖子草稿 C（最小版）',
                `一句话版本：${brief}\n\n${factLine}\n\n这一版只保留最强的一个事实与一个结论，控制在折叠线以上完整可读。${styleNote}${avoidNote}`,
              ],
            ]
          : [
              [
                '模拟 · X thread 草稿 A（六条）',
                `1/ ${brief}\n2/ ${factLine}\n3/ 机制：每条产出只来自被明确允许的记忆，其余一律不出站。\n4/ 边界：拒绝过的说法不会再次出现。\n5/ 停机重启后，任务、边界与后续动作都还在。\n6/ 收束：这不是承诺，是可以验证的记录。${styleNote}${avoidNote}`,
              ],
              [
                '模拟 · X thread 草稿 B（四条，机制优先）',
                `1/ 先说机制：记忆是权威、模型只能提案。\n2/ ${factLine}\n3/ 每条草稿附带出站清单：用了哪几条记忆、版本与哈希。\n4/ 结尾回到长文本体。${styleNote}${avoidNote}`,
              ],
              [
                '模拟 · X thread 草稿 C（最小三条）',
                `1/ ${brief}\n2/ ${factLine}\n3/ 全文与验证入口见原文链接位。${styleNote}${avoidNote}`,
              ],
            ];
      const concepts: SimulationProposal[] = drafts.map(([title, description]) =>
        SimulationProposalSchema.parse({
          protocol: 'continuum.simulation-proposal.v1',
          title,
          description,
          respectsMemoryIds: respected,
          challengesMemoryIds: [],
          constraintWarnings: warnings,
          simulation: true,
        }),
      );
      return Promise.resolve(
        Object.freeze({ concepts, interactionId: null, completedAudit: null }),
      );
    }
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
