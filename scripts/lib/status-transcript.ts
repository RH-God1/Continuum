export interface TestDispositionCounts {
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
  readonly todo: number;
  readonly total: number;
}

export interface StatusTranscriptCounts {
  readonly root: TestDispositionCounts;
  readonly packageSuites: readonly TestDispositionCounts[];
  readonly vitestFileSummaryCount: number;
  readonly parsingComplete: boolean;
}

const emptyCounts = (): TestDispositionCounts => ({
  passed: 0,
  failed: 0,
  skipped: 0,
  todo: 0,
  total: 0,
});

const add = (
  left: TestDispositionCounts,
  right: TestDispositionCounts,
): TestDispositionCounts => ({
  passed: left.passed + right.passed,
  failed: left.failed + right.failed,
  skipped: left.skipped + right.skipped,
  todo: left.todo + right.todo,
  total: left.total + right.total,
});

export const sumTestDispositionCounts = (
  values: readonly TestDispositionCounts[],
): TestDispositionCounts => values.reduce(add, emptyCounts());

const parseNodeCount = (transcript: string, disposition: string): number =>
  [...transcript.matchAll(
    new RegExp(`^\\s*ℹ ${disposition} (\\d+)\\s*$`, 'gmu'),
  )].reduce((sum, match) => sum + Number(match[1]), 0);

const parseVitestSummary = (summary: string): TestDispositionCounts | null => {
  const counts = { ...emptyCounts() };
  for (const match of summary.matchAll(
    /(\d+)\s+(passed|failed|skipped|todo)/gu,
  )) {
    counts[match[2] as keyof Omit<TestDispositionCounts, 'total'>] +=
      Number(match[1]);
  }
  const total = counts.passed + counts.failed + counts.skipped + counts.todo;
  return total === 0 ? null : { ...counts, total };
};

export interface StatusGitReference {
  readonly shortHash: string;
  readonly subject: string;
}

export interface StatusGitLineInput {
  /** The `> git: …` line found in docs/STATUS.md, or null when absent. */
  readonly actualGitLine: string | null;
  readonly head: StatusGitReference;
  readonly dirty: boolean;
  /** HEAD's first parent, or null at a root commit. */
  readonly parent: StatusGitReference | null;
  /** True when the docs/STATUS.md in the tree was committed by HEAD itself. */
  readonly statusIntroducedByHead: boolean;
}

export type StatusGitLineDisposition =
  | 'current'
  | 'landing_commit_projection'
  | 'stale';

export const statusGitLine = (
  reference: StatusGitReference,
  dirty: boolean,
): string =>
  `> git: ${reference.shortHash}${dirty ? ' (dirty working tree)' : ''} — ${reference.subject}`;

/**
 * Whether the recorded STATUS git line still describes the working tree.
 *
 * A projection generated as the last step before a landing commit necessarily
 * records "<parent> (dirty working tree)": the commit that will contain it
 * does not exist yet. At that commit — clean tree, docs/STATUS.md introduced
 * by HEAD — the line is the landing projection, not drift (before this rule
 * every fresh checkout failed the metadata gate until STATUS was regenerated,
 * observed 2026-08-12 at 250ba1a). Any edit after the commit dirties the tree
 * and only the exact HEAD line is accepted again, so in-session drift is
 * still caught immediately.
 */
export const statusGitLineDisposition = (
  input: StatusGitLineInput,
): StatusGitLineDisposition => {
  if (input.actualGitLine === statusGitLine(input.head, input.dirty)) {
    return 'current';
  }
  if (
    !input.dirty &&
    input.statusIntroducedByHead &&
    input.parent !== null &&
    input.actualGitLine === statusGitLine(input.parent, true)
  ) {
    return 'landing_commit_projection';
  }
  return 'stale';
};

export const parseStatusTranscript = (
  transcript: string,
  expectedPackageSuiteCount: number,
): StatusTranscriptCounts => {
  const packageSuites: TestDispositionCounts[] = [];
  let everySuiteTotalMatches = true;
  for (const match of transcript.matchAll(
    /^\s*Tests\s+(.+?)\s+\((\d+)\)\s*$/gmu,
  )) {
    const parsed = parseVitestSummary(match[1] ?? '');
    const declaredTotal = Number(match[2]);
    if (parsed === null || parsed.total !== declaredTotal) {
      everySuiteTotalMatches = false;
      continue;
    }
    packageSuites.push(parsed);
  }
  const vitestFileSummaryCount = [
    ...transcript.matchAll(/^\s*Test Files\s+.+$/gmu),
  ].length;
  const root = {
    passed: parseNodeCount(transcript, 'pass'),
    failed: parseNodeCount(transcript, 'fail'),
    skipped: parseNodeCount(transcript, 'skipped'),
    todo: parseNodeCount(transcript, 'todo'),
    total: parseNodeCount(transcript, 'tests'),
  };
  const rootDispositionTotal =
    root.passed + root.failed + root.skipped + root.todo;
  const rootComplete = root.total > 0 && rootDispositionTotal === root.total;
  return {
    root,
    packageSuites,
    vitestFileSummaryCount,
    parsingComplete:
      rootComplete &&
      everySuiteTotalMatches &&
      vitestFileSummaryCount > 0 &&
      packageSuites.length === vitestFileSummaryCount &&
      packageSuites.length === expectedPackageSuiteCount,
  };
};
