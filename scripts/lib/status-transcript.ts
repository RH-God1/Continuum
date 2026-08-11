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
