/**
 * GENERATOR (ADR-002): docs/STATUS.md is a projection of a real `pnpm check`
 * run plus git state — never edit it by hand, and never write it from
 * memory. Run: `pnpm status:generate` (executes the full root gate).
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveNestedPnpm } from './lib/nested-pnpm.ts';
import {
  parseStatusTranscript,
  sumTestDispositionCounts,
} from './lib/status-transcript.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const git = (args: readonly string[]): string =>
  spawnSync('git', [...args], { cwd: projectRoot, encoding: 'utf8' })
    .stdout.trim();

const nestedPnpm = resolveNestedPnpm(process.env, process.execPath);
const check = spawnSync(
  nestedPnpm.command,
  [...nestedPnpm.leadingArgs, 'check'],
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
      reason: 'pnpm check could not be spawned',
      pnpmResolution: nestedPnpm.source,
      error: check.error.message,
    }),
  );
  process.exit(1);
}
const combined = `${check.stdout ?? ''}\n${check.stderr ?? ''}`;

const transcript = parseStatusTranscript(combined);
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
const head = git(['rev-parse', '--short', 'HEAD']);
const headSubject = git(['log', '-1', '--pretty=%s']);
const dirty = git(['status', '--porcelain']).length > 0;

const status = check.status === 0 ? 'PASS' : `FAIL (exit ${String(check.status)})`;
const lines = [
  '# Continuum STATUS',
  '',
  '> GENERATED from a live `pnpm check` run — do not edit by hand.',
  `> generated_at: ${generatedAt}`,
  `> git: ${head}${dirty ? ' (dirty working tree)' : ''} — ${headSubject}`,
  '',
  `- root gate: **${status}**`,
  `- formal structure paths verified: ${paths}`,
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
