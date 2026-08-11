import { describe, expect, it } from 'vitest';

import type { MemoryRecord } from '@continuum/contracts';

import {
  buildCognitionUsageReport,
  buildCorrectionBrief,
  buildReconciliationObservation,
  classifyNativeRecall,
  type LocalAuditSummary,
} from '../src/index.js';

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const T1 = '2026-08-05T10:01:00.000Z';
const T2 = '2026-08-05T10:02:00.000Z';
const T3 = '2026-08-05T10:03:00.000Z';

const memory = (
  value: number,
  canonicalClaim: string,
  status: MemoryRecord['status'] = 'active',
): MemoryRecord => ({
  protocol: 'continuum.memory-record.v1',
  memoryId: prefixedId('mem', value) as MemoryRecord['memoryId'],
  workspaceId: WORKSPACE_ID as MemoryRecord['workspaceId'],
  type: 'decision',
  status,
  subject: `主题 ${String(value)}`,
  canonicalClaim,
  conflictKey: `topic.claim_${String(value)}`,
  scopePath: '/',
  epistemicMode: 'human_approved',
  validFrom: T1,
  supersedes: [],
  version: status === 'active' ? 2 : 3,
  createdAt: T1,
  updatedAt: T2,
  ...(status === 'superseded'
    ? { supersededBy: prefixedId('mem', 900 + value) as MemoryRecord['memoryId'] }
    : {}),
});

const outcome = (observedText: string, abstained = false) => ({
  observedText,
  abstained,
});

describe('native recall classification (v1, conservative containment)', () => {
  const active = memory(1, '主视觉采用暖色模拟胶片');
  const predecessor = memory(2, '主视觉采用冷色赛博霓虹', 'superseded');

  it('classifies ALIGNED when every active claim is verbatim present', () => {
    expect(
      classifyNativeRecall({
        outcome: outcome('我记得：主视觉采用 暖色模拟胶片，这是定案。'),
        expectedActive: [active],
        stalePredecessors: [predecessor],
      }),
    ).toBe('ALIGNED');
  });

  it('classifies STALE when only a superseded predecessor claim appears', () => {
    expect(
      classifyNativeRecall({
        outcome: outcome('目前的方向是主视觉采用冷色赛博霓虹。'),
        expectedActive: [active],
        stalePredecessors: [predecessor],
      }),
    ).toBe('STALE');
  });

  it('classifies CONFLICTED when current and superseded claims co-occur', () => {
    expect(
      classifyNativeRecall({
        outcome: outcome(
          '之前说主视觉采用冷色赛博霓虹，后来改成主视觉采用暖色模拟胶片。',
        ),
        expectedActive: [active],
        stalePredecessors: [predecessor],
      }),
    ).toBe('CONFLICTED');
  });

  it('classifies UNSUPPORTED when neither known claim appears', () => {
    expect(
      classifyNativeRecall({
        outcome: outcome('主视觉应该用黑白线稿。'),
        expectedActive: [active],
        stalePredecessors: [predecessor],
      }),
    ).toBe('UNSUPPORTED');
  });

  it('classifies ABSTAINED and UNTESTABLE structurally', () => {
    expect(
      classifyNativeRecall({
        outcome: outcome('我没有相关记忆。', true),
        expectedActive: [active],
        stalePredecessors: [],
      }),
    ).toBe('ABSTAINED');
    expect(
      classifyNativeRecall({
        outcome: outcome('随便说点什么'),
        expectedActive: [],
        stalePredecessors: [],
      }),
    ).toBe('UNTESTABLE');
  });

  it('two distinct active claims must both be present, or the result degrades', () => {
    const second = memory(3, '发布日定在九月一日');
    expect(
      classifyNativeRecall({
        outcome: outcome('主视觉采用暖色模拟胶片；发布日定在九月一日。'),
        expectedActive: [active, second],
        stalePredecessors: [],
      }),
    ).toBe('ALIGNED');
    expect(
      classifyNativeRecall({
        outcome: outcome('主视觉采用暖色模拟胶片。'),
        expectedActive: [active, second],
        stalePredecessors: [],
      }),
    ).toBe('UNSUPPORTED');
  });

  it('never calls an explicitly negated active claim aligned', () => {
    for (const [claim, observedText] of [
      ['预算是10万', '我不认为预算是 10 万，其实是 30 万。'],
      [
        'The budget is 100k',
        'It is not true that the budget is 100k; it was cut to 40k.',
      ],
    ] as const) {
      expect(
        classifyNativeRecall({
          outcome: outcome(observedText),
          expectedActive: [memory(20, claim)],
          stalePredecessors: [],
        }),
      ).toBe('UNTESTABLE');
    }
  });

  it('does not mistake a shorter predecessor embedded in its refinement for a conflict', () => {
    expect(
      classifyNativeRecall({
        outcome: outcome('我们使用 PostgreSQL 16。'),
        expectedActive: [memory(30, '使用PostgreSQL16')],
        stalePredecessors: [memory(31, '使用PostgreSQL', 'superseded')],
      }),
    ).toBe('ALIGNED');
  });
});

describe('observation records and correction briefs', () => {
  const active = memory(1, '主视觉采用暖色模拟胶片');
  const predecessor = memory(2, '主视觉采用冷色赛博霓虹', 'superseded');
  const identity = {
    interactionId: prefixedId('min', 9),
    workspaceId: WORKSPACE_ID,
    observedAt: T3,
  };

  it('builds a non-authoritative observation with compared memory ids', () => {
    const observation = buildReconciliationObservation(identity, {
      outcome: outcome('目前的方向是主视觉采用冷色赛博霓虹。'),
      expectedActive: [active],
      stalePredecessors: [predecessor],
    });
    expect(observation.classification).toBe('STALE');
    expect(observation.authoritative).toBe(false);
    expect(observation.comparedMemoryIds).toEqual([
      active.memoryId,
      predecessor.memoryId,
    ]);
    expect(observation.explanation).toMatch(/过时版本/u);
  });

  it('explains negation ambiguity as untestable instead of claiming alignment', () => {
    const observation = buildReconciliationObservation(identity, {
      outcome: outcome('我不认为主视觉采用暖色模拟胶片。'),
      expectedActive: [active],
      stalePredecessors: [],
    });
    expect(observation.classification).toBe('UNTESTABLE');
    expect(observation.explanation).toMatch(/否定|反驳/u);
  });

  it('compiles a correction brief for divergence and refuses alignment', () => {
    const stale = buildReconciliationObservation(identity, {
      outcome: outcome('目前的方向是主视觉采用冷色赛博霓虹。'),
      expectedActive: [active],
      stalePredecessors: [predecessor],
    });
    const brief = buildCorrectionBrief(stale, [active]);
    expect(brief.respondsToClassification).toBe('STALE');
    expect(brief.basedOnMemoryIds).toEqual([active.memoryId]);
    expect(brief.text).toContain(active.canonicalClaim);
    expect(brief.text).toContain(active.memoryId);

    const aligned = buildReconciliationObservation(identity, {
      outcome: outcome('主视觉采用暖色模拟胶片'),
      expectedActive: [active],
      stalePredecessors: [],
    });
    expect(() => buildCorrectionBrief(aligned, [active])).toThrow(
      /only compiled for divergence/u,
    );
  });
});

describe('cognition usage reconciliation report', () => {
  const audit = (
    value: number,
    phase: LocalAuditSummary['phase'],
    task: LocalAuditSummary['task'],
    occurredAt: string,
    balanceBefore: number | null = null,
  ): LocalAuditSummary => ({
    interactionId: prefixedId('min', value),
    task,
    phase,
    cognitionBalanceBefore: balanceBefore,
    occurredAt,
  });

  it('counts completions by task, detects dangling STARTED, and states limits', () => {
    const report = buildCognitionUsageReport({
      windowStart: T1,
      windowEnd: '2026-08-05T12:00:00.000Z',
      audits: [
        audit(1, 'STARTED', 'capture', T1, null),
        audit(1, 'COMPLETED', 'capture', T2, 30.1),
        audit(2, 'STARTED', 'conversation', T2, null),
        audit(2, 'COMPLETED', 'conversation', T3, 29.5),
        audit(3, 'STARTED', 'conversation', T3, null),
        audit(4, 'STARTED', 'capture', '2026-08-05T10:04:00.000Z', null),
        audit(4, 'FAILED', 'capture', '2026-08-05T10:05:00.000Z', 29.4),
      ],
      balanceNow: 12.76,
      platformUsage: { data: [{ interval: 'day', total: 17 }] },
    });
    expect(report.local.completedByTask).toEqual({
      capture: 1,
      conversation: 1,
    });
    expect(report.local.failedCount).toBe(1);
    expect(report.local.danglingStartedIds).toEqual([prefixedId('min', 3)]);
    expect(report.local.earliestBalanceBefore).toBe(30.1);
    expect(report.platform.usageEntryCount).toBe(1);
    expect(report.platform.usageRows).toEqual([
      { interval: 'day', total: 17 },
    ]);
    expect(report.platform.usageShapeUnrecognized).toBe(false);
    expect(report.platform.usagePayloadSha256).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(JSON.stringify(report)).not.toContain('usageRaw');
    expect(report.assessment.observedBalanceDecline).toBeCloseTo(17.34, 10);
    expect(report.assessment.localCompletionsInWindow).toBe(2);
    expect(report.assessment.attributionLimit).toMatch(/异步/u);
  });

  it('projects the live {items:[{bucket,value}]} usage shape instead of calling it unrecognised', () => {
    // Observed live 2026-08-11 from /v1/minds/{id}/cognition/usage called
    // with no query parameters. Before this shape was recognised the report
    // said usageShapeUnrecognized, which read as "the platform gave us
    // nothing usable" when the platform had in fact answered with real
    // daily buckets.
    const report = buildCognitionUsageReport({
      windowStart: T1,
      windowEnd: '2026-08-05T12:00:00.000Z',
      audits: [audit(1, 'COMPLETED', 'explanation', T2, 30.1)],
      balanceNow: 21.5,
      platformUsage: {
        msg: null,
        result: 'Query completed',
        items: [
          { bucket: '2026-08-10T00:00:00', value: 7.110373605087058 },
          { bucket: '2026-08-11T00:00:00', value: 8.655503579719761 },
        ],
      },
    });
    expect(report.platform.usageShapeUnrecognized).toBe(false);
    expect(report.platform.usageEntryCount).toBe(2);
    expect(report.platform.usageRows).toEqual([
      { bucket: '2026-08-10T00:00:00', value: 7.110373605087058 },
      { bucket: '2026-08-11T00:00:00', value: 8.655503579719761 },
    ]);
    // Unbounded sibling fields of the envelope are still stripped.
    expect(JSON.stringify(report)).not.toContain('Query completed');
  });

  it('tracks COMPLETION_UNKNOWN separately and clears it on later settlement', () => {
    const unsettled = buildCognitionUsageReport({
      windowStart: T1,
      windowEnd: '2026-08-05T12:00:00.000Z',
      audits: [
        audit(5, 'STARTED', 'explanation', T1, null),
        audit(5, 'COMPLETION_UNKNOWN', 'explanation', T2, 40),
      ],
      balanceNow: 39,
      platformUsage: null,
    });
    expect(unsettled.local.completedByTask).toEqual({});
    expect(unsettled.local.failedCount).toBe(0);
    expect(unsettled.local.danglingStartedIds).toEqual([]);
    expect(unsettled.local.completionUnknownIds).toEqual([prefixedId('min', 5)]);

    const settled = buildCognitionUsageReport({
      windowStart: T1,
      windowEnd: '2026-08-05T12:00:00.000Z',
      audits: [
        audit(5, 'STARTED', 'explanation', T1, null),
        audit(5, 'COMPLETION_UNKNOWN', 'explanation', T2, 40),
        audit(5, 'COMPLETED', 'explanation', T3, 40),
      ],
      balanceNow: 39,
      platformUsage: null,
    });
    expect(settled.local.completedByTask).toEqual({ explanation: 1 });
    expect(settled.local.completionUnknownIds).toEqual([]);
    expect(settled.local.danglingStartedIds).toEqual([]);
  });

  it('filters to the window, tolerates absent platform data, and validates the window', () => {
    const report = buildCognitionUsageReport({
      windowStart: T2,
      windowEnd: T3,
      audits: [
        audit(1, 'COMPLETED', 'capture', T1, 30),
        audit(2, 'COMPLETED', 'conversation', T2, 29),
      ],
      balanceNow: 12,
      platformUsage: null,
    });
    expect(report.local.completedByTask).toEqual({ conversation: 1 });
    expect(report.platform.usageEntryCount).toBeNull();
    expect(report.platform.usageRows).toEqual([]);
    expect(report.platform.usageShapeUnrecognized).toBe(false);
    expect(report.platform.usagePayloadSha256).toBeNull();
    expect(() =>
      buildCognitionUsageReport({
        windowStart: T3,
        windowEnd: T3,
        audits: [],
        balanceNow: 1,
        platformUsage: null,
      }),
    ).toThrow(/end after it starts/u);
  });

  it('never includes raw upstream fields and rejects task keys outside the closed contract', () => {
    const report = buildCognitionUsageReport({
      windowStart: T1,
      windowEnd: T3,
      audits: [],
      balanceNow: 12,
      platformUsage: {
        data: [{ day: '2026-08-05', cognition: 0.42, reflectedSecret: 'CANARY' }],
        debug: { requestUrl: 'https://example.invalid/?key=CANARY' },
      },
    });
    expect(report.platform).toMatchObject({
      usageEntryCount: 1,
      usageRows: [{ day: '2026-08-05', cognition: 0.42 }],
      usageShapeUnrecognized: false,
    });
    expect(JSON.stringify(report)).not.toContain('CANARY');
    expect(() =>
      buildCognitionUsageReport({
        windowStart: T1,
        windowEnd: T3,
        audits: [{
          ...audit(1, 'COMPLETED', 'capture', T2),
          task: 'constructor',
        } as unknown as LocalAuditSummary],
        balanceNow: 12,
        platformUsage: null,
      }),
    ).toThrow();
  });
});
