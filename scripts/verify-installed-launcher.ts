/**
 * Reports what the installed Desktop launcher actually is.
 *
 * Nothing in this repository has ever looked at `$HOME/Desktop/Continuum.app`
 * — `pnpm check` verifies only the build-evidence Bundle under
 * `apps/desktop/dist`. So the app the owner double-clicks was the one artifact
 * with no inspection at all.
 *
 * This reporter never fails the gate. The installed copy is the owner's
 * machine state, not a repository compliance item: a check that goes red
 * because someone edited a file after installing would be permanently red,
 * and a permanently red check is one nobody reads. Exit code is always 0
 * unless this script itself is misused.
 *
 * The load-bearing comparison is PAYLOAD equality — the SHA-256 of the three
 * output components against the current build-evidence record. Provenance
 * fields (`sourceCommit`, `sourceWorktreeState`) decay on the first keystroke
 * after a build; payload equality does not.
 *
 * Usage: node scripts/verify-installed-launcher.ts [--path <bundle>] [--json]
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseBuildIdentityRecord,
  type ContinuumBuildIdentityV1,
} from './lib/product-identity.ts';

const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const BUILD_EVIDENCE_BUNDLE = join(
  PROJECT_ROOT,
  'apps/desktop/dist/Continuum.app',
);
const RECORD_PATH = 'Contents/Resources/ContinuumBuildIdentity.json';
const PAYLOAD_PATHS = [
  'Contents/Info.plist',
  'Contents/MacOS/Continuum',
  'Contents/PkgInfo',
] as const;

type Disposition =
  | 'ABSENT'
  | 'RECORD_UNREADABLE'
  | 'BOUND_TO_OTHER_ROOT'
  | 'PAYLOAD_MATCHES_CURRENT_BUILD'
  | 'PAYLOAD_DIVERGED'
  | 'BUILD_EVIDENCE_ABSENT';

interface Report {
  readonly protocol: 'continuum.installed-launcher-report.v1';
  readonly bundlePath: string;
  readonly disposition: Disposition;
  readonly detail: string;
  readonly payloadComparison: readonly {
    readonly path: string;
    readonly installed: string | null;
    readonly buildEvidence: string | null;
    readonly equal: boolean;
  }[];
  readonly installedRecord: {
    readonly sourceCommit: string;
    readonly sourceWorktreeState: string | null;
    readonly authoritativeRoot: string;
  } | null;
  readonly provenanceNote: string;
}

const digestOf = (path: string): string | null => {
  try {
    if (!statSync(path).isFile()) return null;
    return `sha256:${createHash('sha256').update(readFileSync(path)).digest('hex')}`;
  } catch {
    return null;
  }
};

const readRecord = (bundlePath: string): ContinuumBuildIdentityV1 | null => {
  try {
    return parseBuildIdentityRecord(
      readFileSync(join(bundlePath, RECORD_PATH), 'utf8'),
    );
  } catch {
    return null;
  }
};

const parseArguments = (
  argv: readonly string[],
): { readonly bundlePath: string; readonly json: boolean } => {
  let bundlePath = join(homedir(), 'Desktop/Continuum.app');
  let json = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--json') {
      json = true;
      continue;
    }
    if (argument === '--path') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error('--path requires a value');
      bundlePath = resolve(value);
      index += 1;
      continue;
    }
    throw new Error(`unknown argument: ${String(argument)}`);
  }
  return { bundlePath, json };
};

const buildReport = (bundlePath: string): Report => {
  const provenanceNote =
    'Provenance currency is not a defect: sourceCommit and sourceWorktreeState ' +
    'go stale on the first edit after a build. Payload equality is the claim ' +
    'that matters, and no running process can yet prove which build it is.';
  let installedExists = false;
  try {
    installedExists = statSync(bundlePath).isDirectory();
  } catch {
    installedExists = false;
  }
  if (!installedExists) {
    return {
      protocol: 'continuum.installed-launcher-report.v1',
      bundlePath,
      disposition: 'ABSENT',
      detail: 'No installed launcher at this path; nothing to compare.',
      payloadComparison: [],
      installedRecord: null,
      provenanceNote,
    };
  }

  const installedRecord = readRecord(bundlePath);
  const evidenceRecord = readRecord(BUILD_EVIDENCE_BUNDLE);
  const payloadComparison = PAYLOAD_PATHS.map((path) => {
    const installed = digestOf(join(bundlePath, path));
    const buildEvidence = digestOf(join(BUILD_EVIDENCE_BUNDLE, path));
    return {
      path,
      installed,
      buildEvidence,
      equal: installed !== null && installed === buildEvidence,
    };
  });

  if (evidenceRecord === null) {
    return {
      protocol: 'continuum.installed-launcher-report.v1',
      bundlePath,
      disposition: 'BUILD_EVIDENCE_ABSENT',
      detail:
        'No readable build-evidence record under apps/desktop/dist; run pnpm desktop:build first.',
      payloadComparison,
      installedRecord: null,
      provenanceNote,
    };
  }
  if (installedRecord === null) {
    return {
      protocol: 'continuum.installed-launcher-report.v1',
      bundlePath,
      disposition: 'RECORD_UNREADABLE',
      detail:
        'The installed Bundle carries no readable identity record — it predates identity recording or was replaced by hand.',
      payloadComparison,
      installedRecord: null,
      provenanceNote,
    };
  }

  const summary = {
    sourceCommit: installedRecord.sourceCommit,
    sourceWorktreeState:
      installedRecord.sourceWorktreeState.disposition ?? null,
    authoritativeRoot: installedRecord.authoritativeRootBinding.canonicalPath,
  };
  if (summary.authoritativeRoot !== PROJECT_ROOT) {
    return {
      protocol: 'continuum.installed-launcher-report.v1',
      bundlePath,
      disposition: 'BOUND_TO_OTHER_ROOT',
      detail: `The installed launcher is bound to ${summary.authoritativeRoot}, not this repository.`,
      payloadComparison,
      installedRecord: summary,
      provenanceNote,
    };
  }

  const equal = payloadComparison.every((entry) => entry.equal);
  return {
    protocol: 'continuum.installed-launcher-report.v1',
    bundlePath,
    disposition: equal ? 'PAYLOAD_MATCHES_CURRENT_BUILD' : 'PAYLOAD_DIVERGED',
    detail: equal
      ? 'Every payload component is byte-identical to the current build evidence; the installed app runs the launcher this repository builds today.'
      : 'At least one payload component differs from the current build evidence; reinstall with pnpm desktop:install to make them agree.',
    payloadComparison,
    installedRecord: summary,
    provenanceNote,
  };
};

try {
  const args = parseArguments(process.argv.slice(2));
  const report = buildReport(args.bundlePath);
  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(JSON.stringify({
      outcome: 'installed_launcher_reported',
      disposition: report.disposition,
      bundlePath: report.bundlePath,
      detail: report.detail,
    }));
  }
  // Always 0: installed state is the owner's machine, not a repo gate.
  process.exitCode = 0;
} catch (error) {
  console.error(
    JSON.stringify({
      outcome: 'installed_launcher_report_failed',
      reason: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exitCode = 1;
}
