/**
 * GENERATOR (ADR-002): docs/STATUS.md is a projection of a real `pnpm check`
 * run plus git state — never edit it by hand, and never write it from
 * memory. Run: `pnpm status:generate` (executes the full root gate).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseStatusTranscript,
  sumTestDispositionCounts,
} from './lib/status-transcript.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const git = (args: readonly string[]): string => {
  const result = spawnSync('git', [...args], {
    cwd: projectRoot,
    encoding: 'utf8',
    shell: false,
  });
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(`git metadata command failed: git ${args.join(' ')}`);
  }
  return result.stdout.trim();
};

const head = git(['rev-parse', '--short', 'HEAD']);
const headSubject = git(['log', '-1', '--pretty=%s']);
const dirty = git(['status', '--porcelain']).length > 0;
const expectedGitLine = `> git: ${head}${dirty ? ' (dirty working tree)' : ''} — ${headSubject}`;

if (process.argv.length === 3 && process.argv[2] === '--check-metadata') {
  const statusPath = resolve(projectRoot, 'docs/STATUS.md');
  let actualGitLine: string | null = null;
  try {
    actualGitLine =
      /^> git: .+$/mu.exec(readFileSync(statusPath, 'utf8'))?.[0] ?? null;
  } catch {
    actualGitLine = null;
  }
  if (actualGitLine !== expectedGitLine) {
    console.error(
      JSON.stringify(
        {
          outcome: 'status_metadata_stale',
          expectedGitLine,
          actualGitLine,
        },
        null,
        2,
      ),
    );
    process.exit(1);
  }
  console.log(
    JSON.stringify(
      {
        outcome: 'status_metadata_current',
        git: expectedGitLine.slice('> git: '.length),
      },
      null,
      2,
    ),
  );
  process.exit(0);
}
if (process.argv.length !== 2) {
  console.error(
    JSON.stringify({
      outcome: 'status_generation_blocked',
      reason: 'only --check-metadata is accepted',
    }),
  );
  process.exit(64);
}

const expectedPackageSuites = ['apps', 'packages'].reduce(
  (count, parent) =>
    count +
    readdirSync(resolve(projectRoot, parent), { withFileTypes: true }).filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(resolve(projectRoot, parent, entry.name, 'package.json')),
    ).length,
  0,
);

const check = spawnSync(
  process.execPath,
  [resolve(projectRoot, 'scripts/check.ts'), '--status-generation'],
  {
    cwd: projectRoot,
    encoding: 'utf8',
    shell: false,
    maxBuffer: 64 * 1024 * 1024,
  },
);
if (check.error !== undefined) {
  // Never generate a STATUS projection from a gate that could not even run.
  console.error(
    JSON.stringify({
      outcome: 'status_generation_blocked',
      reason: 'root check could not be spawned',
      error: check.error.message,
    }),
  );
  process.exit(1);
}
const combined = `${check.stdout ?? ''}\n${check.stderr ?? ''}`;

if (check.status !== 0) {
  // A failed gate often stops before every suite and the root tests run. In
  // that case an incomplete transcript is a consequence, not the cause. Keep
  // the operator-facing diagnosis anchored to the real failing process.
  console.error(
    JSON.stringify({
      outcome: 'status_generation_blocked',
      reason: 'root check failed',
      exitCode: check.status,
      signal: check.signal ?? null,
    }),
  );
  process.exit(check.status ?? 1);
}

const transcript = parseStatusTranscript(combined, expectedPackageSuites);
if (!transcript.parsingComplete) {
  console.error(
    JSON.stringify({
      outcome: 'status_generation_blocked',
      reason: 'test summary transcript was incomplete or unparseable',
      parsedPackageSuites: transcript.packageSuites.length,
      vitestFileSummaries: transcript.vitestFileSummaryCount,
      rootSummary: transcript.root,
    }),
  );
  process.exit(1);
}
const packageTotals = sumTestDispositionCounts(transcript.packageSuites);
const rootTests = transcript.root.passed;
const packageTests = packageTotals.passed;
const paths = /"formal_paths_checked": (\d+)/u.exec(combined)?.[1] ?? '?';
const failedVisible = /failed/u.test(combined) && check.status !== 0;

const generatedAt = new Date().toISOString();

const status = check.status === 0 ? 'PASS' : `FAIL (exit ${String(check.status)})`;
const lines = [
  '# Continuum STATUS',
  '',
  '> GENERATED from a live `pnpm check` run — do not edit by hand.',
  `> generated_at: ${generatedAt}`,
  `> git: ${head}${dirty ? ' (dirty working tree)' : ''} — ${headSubject}`,
  '',
  `- root gate: **${status}**`,
  `- formal structure paths present: ${paths}`,
  `- passing tests: root ${String(rootTests)} + packages ${String(packageTests)} = **${String(rootTests + packageTests)}**`,
  `- test exceptions: failed ${String(transcript.root.failed + packageTotals.failed)}, skipped ${String(transcript.root.skipped + packageTotals.skipped)}, todo ${String(transcript.root.todo + packageTotals.todo)}`,
  `- package suite passed counts (${String(transcript.packageSuites.length)} suites): ${transcript.packageSuites.map((entry) => String(entry.passed)).join(' + ')}`,
  failedVisible ? '- ⚠️ failures present — see the check output' : '',
  '',
  '每个数字都来自本次真实运行的输出解析；本文件是 `pnpm check` 的投影，',
  '手工修改会在下次生成时被覆盖（ADR-002：一份真相，多个投影）。',
].filter((line) => line !== '');
writeFileSync(resolve(projectRoot, 'docs/STATUS.md'), `${lines.join('\n')}\n`);
console.log(`generated docs/STATUS.md — ${status}, ${String(rootTests + packageTests)} tests`);
process.exit(check.status ?? 1);
