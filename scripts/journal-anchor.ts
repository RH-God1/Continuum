/**
 * Offline operator utility for the external journal-tail anchor.
 *
 * Bootstrap is a one-time trust decision and therefore requires both an
 * explicit subcommand and confirmation flag after a verified recovery
 * snapshot exists. Verification never contacts Minds or any network service.
 */
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSQLiteVerificationSnapshot } from './lib/sqlite-verification-snapshot.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const storageModule = await import(
  resolve(projectRoot, 'packages/storage-sqlite/dist/src/index.js')
);
const { ContinuumSQLiteStore } = storageModule;

const command = process.argv[2];
const databasePath = process.env['CONTINUUM_DB_PATH'];
const journalAnchorPath = process.env['CONTINUUM_JOURNAL_ANCHOR_PATH'];
const confirmBootstrap = process.argv.includes(
  '--confirm-verified-recovery-baseline',
);

const output = (payload: Record<string, unknown>): void => {
  console.log(JSON.stringify(payload, null, 2));
};

if (command !== 'bootstrap' && command !== 'verify') {
  output({
    outcome: 'invalid_command',
    usage:
      'node scripts/journal-anchor.ts <bootstrap|verify> [--confirm-verified-recovery-baseline]',
  });
  process.exit(2);
}
if (
  databasePath === undefined ||
  !isAbsolute(databasePath) ||
  journalAnchorPath === undefined ||
  !isAbsolute(journalAnchorPath)
) {
  output({
    outcome: 'not_configured',
    required: [
      'CONTINUUM_DB_PATH (absolute)',
      'CONTINUUM_JOURNAL_ANCHOR_PATH (absolute, outside the database directory)',
    ],
  });
  process.exit(2);
}
if (command === 'bootstrap' && !confirmBootstrap) {
  output({
    outcome: 'confirmation_required',
    requiredFlag: '--confirm-verified-recovery-baseline',
    reason:
      'bootstrapping makes the current internally verified journal heads the independent baseline',
  });
  process.exit(3);
}

let verificationSnapshot:
  | Awaited<ReturnType<typeof createSQLiteVerificationSnapshot>>
  | undefined;
try {
  if (command === 'verify') {
    verificationSnapshot = await createSQLiteVerificationSnapshot({
      projectRoot,
      databasePath,
      journalAnchorPath,
    });
  }
  const store = ContinuumSQLiteStore.open({
    databasePath: verificationSnapshot?.databasePath ?? databasePath,
    journalAnchorPath:
      verificationSnapshot?.journalAnchorPath ?? journalAnchorPath,
    ...(command === 'bootstrap'
      ? { allowJournalAnchorBootstrap: true }
      : {}),
  });
  try {
    const status = store.status();
    /**
     * Reduced coverage must be visible HERE. A v1 anchor covers
     * memory_events alone, so on a current-schema database the agency,
     * action, observation, impact and receipt journals are unprotected —
     * and this tool used to print a bare `verified`, exit 0, and say
     * nothing about it. An owner reading that had no way to learn their
     * anchor protected almost nothing.
     */
    const reducedCoverage =
      status.journalAnchorCoverage === 'memory_journal_only';
    const passed =
      status.mode === 'READ_WRITE' && status.journalTailAnchor === 'verified';
    output({
      outcome: passed
        ? command === 'bootstrap'
          ? 'bootstrapped_and_verified'
          : reducedCoverage
            ? 'verified_reduced_coverage'
            : 'verified'
        : 'failed_closed',
      databasePath,
      journalAnchorPath,
      journalTailAnchor: status.journalTailAnchor,
      journalAnchorCoverage: status.journalAnchorCoverage,
      ...(reducedCoverage
        ? {
            coverageWarning:
              'this anchor only covers memory_events; agency, action, observation, impact and receipt journals are NOT anchored. Re-run `pnpm journal-anchor:bootstrap` to upgrade it in place.',
          }
        : {}),
      authorityIntegrity: status.authorityIntegrity,
      eventCount: status.eventCount,
      workspaceCount: status.workspaceCount,
      issues: status.issues,
      verificationMode:
        command === 'verify'
          ? 'consistent read-only source snapshots; temporary copies removed'
          : 'direct bootstrap after verified recovery baseline',
      externalEffects:
        command === 'verify'
          ? 'source SQLite files opened read-only; no network'
          : 'local primary and anchor SQLite files only; no network',
    });
    process.exitCode =
      status.mode === 'READ_WRITE' &&
      status.journalTailAnchor === 'verified'
        ? 0
        : 1;
  } finally {
    store.close();
  }
} catch (error) {
  output({
    outcome: 'failed',
    error: error instanceof Error ? error.message : String(error),
    externalEffects: 'none; local SQLite files only',
  });
  process.exitCode = 1;
} finally {
  verificationSnapshot?.cleanup();
}
