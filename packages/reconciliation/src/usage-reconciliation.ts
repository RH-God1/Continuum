import {
  CanonicalTimestampSchema,
} from '@continuum/contracts';
import { z } from 'zod';

/**
 * Step 12 billing half: compare the local paid-call trail with what the
 * platform reports. Billing is asynchronous on the platform side
 * (LIMITATIONS 7: balance can move with no new replies, and per-reply
 * deductions were measured from 0.000016 to 0.695), so this report
 * deliberately produces an *observational* comparison with explicit
 * attribution limits — never a settlement claim.
 */
export const LocalAuditSummarySchema = z
  .object({
    interactionId: z.string(),
    task: z.string(),
    phase: z.enum(['STARTED', 'COMPLETED', 'FAILED', 'REJECTED']),
    cognitionBalanceBefore: z.number().nullable(),
    occurredAt: CanonicalTimestampSchema,
  })
  .strict();

export type LocalAuditSummary = z.infer<typeof LocalAuditSummarySchema>;

export const PlatformUsageEntrySchema = z
  .object({})
  .passthrough();

export interface CognitionUsageReport {
  readonly protocol: 'continuum.cognition-usage-report.v1';
  readonly window: { readonly start: string; readonly end: string };
  readonly local: {
    readonly completedByTask: Readonly<Record<string, number>>;
    readonly failedCount: number;
    readonly danglingStartedIds: readonly string[];
    readonly earliestBalanceBefore: number | null;
    readonly balanceNow: number;
  };
  readonly platform: {
    readonly usageEntryCount: number | null;
    readonly usageRaw: unknown;
  };
  readonly assessment: {
    readonly observedBalanceDecline: number | null;
    readonly localCompletionsInWindow: number;
    readonly attributionLimit: string;
  };
}

export const buildCognitionUsageReport = (input: {
  readonly windowStart: string;
  readonly windowEnd: string;
  readonly audits: readonly LocalAuditSummary[];
  readonly balanceNow: number;
  readonly platformUsage: unknown | null;
}): CognitionUsageReport => {
  const start = CanonicalTimestampSchema.parse(input.windowStart);
  const end = CanonicalTimestampSchema.parse(input.windowEnd);
  if (end <= start) throw new Error('usage window must end after it starts');
  const audits = input.audits
    .map((audit) => LocalAuditSummarySchema.parse(audit))
    .filter((audit) => audit.occurredAt >= start && audit.occurredAt <= end)
    .sort((a, b) => (a.occurredAt < b.occurredAt ? -1 : 1));

  const completedByTask: Record<string, number> = {};
  let failedCount = 0;
  const startedWithoutOutcome = new Map<string, string>();
  for (const audit of audits) {
    if (audit.phase === 'STARTED') {
      startedWithoutOutcome.set(audit.interactionId, audit.interactionId);
    } else {
      startedWithoutOutcome.delete(audit.interactionId);
      if (audit.phase === 'COMPLETED') {
        completedByTask[audit.task] = (completedByTask[audit.task] ?? 0) + 1;
      }
      if (audit.phase === 'FAILED') failedCount += 1;
    }
  }
  const earliestBalanceBefore =
    audits.find((audit) => audit.cognitionBalanceBefore !== null)
      ?.cognitionBalanceBefore ?? null;

  let usageEntryCount: number | null = null;
  if (Array.isArray(input.platformUsage)) {
    usageEntryCount = input.platformUsage.length;
  } else if (
    input.platformUsage !== null &&
    typeof input.platformUsage === 'object'
  ) {
    const data = (input.platformUsage as Record<string, unknown>)['data'];
    if (Array.isArray(data)) usageEntryCount = data.length;
  }

  const localCompletionsInWindow = Object.values(completedByTask).reduce(
    (sum, count) => sum + count,
    0,
  );
  return Object.freeze({
    protocol: 'continuum.cognition-usage-report.v1',
    window: { start, end },
    local: {
      completedByTask: Object.freeze(completedByTask),
      failedCount,
      danglingStartedIds: Object.freeze([...startedWithoutOutcome.keys()]),
      earliestBalanceBefore,
      balanceNow: input.balanceNow,
    },
    platform: {
      usageEntryCount,
      usageRaw: input.platformUsage,
    },
    assessment: {
      observedBalanceDecline:
        earliestBalanceBefore === null
          ? null
          : earliestBalanceBefore - input.balanceNow,
      localCompletionsInWindow,
      attributionLimit:
        '平台计费异步入账且余额单位与 Mind 自述 runway 不可换算（LIMITATIONS 7）；本报告只陈述本地完成数、悬空 STARTED 与观察到的余额变化，不把差额归因到具体调用。',
    },
  });
};
