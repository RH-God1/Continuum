import {
  CanonicalTimestampSchema,
} from '@continuum/contracts';
import { sha256Utf8, type Sha256Digest } from '@continuum/memory-kernel';
import { z } from 'zod';

const LocalMindsTaskSchema = z.enum([
  'capture',
  'conversation',
  'creation',
  'explanation',
  'followup',
  'probe',
]);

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
    task: LocalMindsTaskSchema,
    phase: z.enum([
      'STARTED',
      'COMPLETED',
      'COMPLETION_UNKNOWN',
      'FAILED',
      'REJECTED',
    ]),
    cognitionBalanceBefore: z.number().nullable(),
    occurredAt: CanonicalTimestampSchema,
  })
  .strict();

export type LocalAuditSummary = z.infer<typeof LocalAuditSummarySchema>;

const PlatformUsageLabelSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9:._+-]+$/u);

export const PlatformUsageEntrySchema = z
  .object({
    interval: PlatformUsageLabelSchema.optional(),
    day: PlatformUsageLabelSchema.optional(),
    // The live endpoint labels each daily row `bucket` and carries its
    // number in `value` (observed 2026-08-11). Both are projected under the
    // same bounded-field allowlist as the previously assumed names.
    bucket: PlatformUsageLabelSchema.optional(),
    timestamp: PlatformUsageLabelSchema.optional(),
    startTime: PlatformUsageLabelSchema.optional(),
    endTime: PlatformUsageLabelSchema.optional(),
    total: z.number().finite().nonnegative().optional(),
    cognition: z.number().finite().nonnegative().optional(),
    value: z.number().finite().nonnegative().optional(),
  })
  .strip()
  .refine((entry) => Object.keys(entry).length > 0, {
    message: 'usage entry carries no recognised bounded field',
  });

export type PlatformUsageEntry = z.infer<typeof PlatformUsageEntrySchema>;

const PlatformUsagePayloadSchema = z.union([
  z.array(PlatformUsageEntrySchema).max(4_096),
  z
    .object({ data: z.array(PlatformUsageEntrySchema).max(4_096) })
    .strip(),
  // Live shape: { result, msg, items: [{ bucket, value }] }.
  z
    .object({ items: z.array(PlatformUsageEntrySchema).max(4_096) })
    .strip(),
]);

const usageEntriesOf = (
  payload: z.infer<typeof PlatformUsagePayloadSchema>,
): readonly z.infer<typeof PlatformUsageEntrySchema>[] => {
  if (Array.isArray(payload)) return payload;
  if ('data' in payload) return payload.data;
  return payload.items;
};

const fingerprintPlatformUsage = (value: unknown): Sha256Digest | null => {
  if (value === null) return null;
  let serialised: string;
  try {
    serialised = JSON.stringify(value) ?? 'undefined';
  } catch {
    serialised = Object.prototype.toString.call(value);
  }
  return `sha256:${sha256Utf8(`continuum.cognition-usage-payload.v1\0${serialised}`)}`;
};

export interface CognitionUsageReport {
  readonly protocol: 'continuum.cognition-usage-report.v1';
  readonly window: { readonly start: string; readonly end: string };
  readonly local: {
    readonly completedByTask: Readonly<Record<string, number>>;
    readonly failedCount: number;
    readonly danglingStartedIds: readonly string[];
    /** Dispatched calls whose remote outcome is recorded as unknown and not
     * yet settled to COMPLETED; a spend may exist without a reply record. */
    readonly completionUnknownIds: readonly string[];
    readonly earliestBalanceBefore: number | null;
    readonly balanceNow: number;
  };
  readonly platform: {
    readonly usageEntryCount: number | null;
    readonly usageRows: readonly PlatformUsageEntry[];
    readonly usageShapeUnrecognized: boolean;
    readonly usagePayloadSha256: Sha256Digest | null;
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
    .sort((a, b) =>
      a.occurredAt === b.occurredAt ? 0 : a.occurredAt < b.occurredAt ? -1 : 1,
    );

  const completedByTask = Object.create(null) as Record<string, number>;
  let failedCount = 0;
  const startedWithoutOutcome = new Map<string, string>();
  const completionUnknown = new Set<string>();
  for (const audit of audits) {
    if (audit.phase === 'STARTED') {
      startedWithoutOutcome.set(audit.interactionId, audit.interactionId);
    } else if (audit.phase === 'COMPLETION_UNKNOWN') {
      // Still not an outcome: the spend may exist without a reply record.
      // Tracked separately from a bare STARTED so the operator can see which
      // interactions are candidates for history settlement.
      startedWithoutOutcome.delete(audit.interactionId);
      completionUnknown.add(audit.interactionId);
    } else {
      startedWithoutOutcome.delete(audit.interactionId);
      if (audit.phase === 'COMPLETED') {
        completionUnknown.delete(audit.interactionId);
        completedByTask[audit.task] = (completedByTask[audit.task] ?? 0) + 1;
      }
      if (audit.phase === 'FAILED') failedCount += 1;
    }
  }
  const earliestBalanceBefore =
    audits.find((audit) => audit.cognitionBalanceBefore !== null)
      ?.cognitionBalanceBefore ?? null;

  let usageEntryCount: number | null = null;
  let usageRows: readonly PlatformUsageEntry[] = [];
  let usageShapeUnrecognized = input.platformUsage !== null;
  if (Array.isArray(input.platformUsage)) {
    usageEntryCount = input.platformUsage.length;
  } else if (
    input.platformUsage !== null &&
    typeof input.platformUsage === 'object'
  ) {
    const record = input.platformUsage as Record<string, unknown>;
    const rows = record['data'] ?? record['items'];
    if (Array.isArray(rows)) usageEntryCount = rows.length;
  }
  const projectedUsage = PlatformUsagePayloadSchema.safeParse(input.platformUsage);
  if (projectedUsage.success) {
    usageRows = Object.freeze(
      usageEntriesOf(projectedUsage.data).map((entry) =>
        Object.freeze({ ...entry }),
      ),
    );
    usageShapeUnrecognized = false;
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
      completionUnknownIds: Object.freeze([...completionUnknown]),
      earliestBalanceBefore,
      balanceNow: input.balanceNow,
    },
    platform: {
      usageEntryCount,
      usageRows,
      usageShapeUnrecognized,
      usagePayloadSha256: fingerprintPlatformUsage(input.platformUsage),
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
