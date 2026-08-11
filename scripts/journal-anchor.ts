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
const { CONTINUUM_SQLITE_SCHEMA_VERSION, ContinuumSQLiteStore } = storageModule;

const command = process.argv[2];
const databasePath = process.env['CONTINUUM_DB_PATH'];
const journalAnchorPath = process.env['CONTINUUM_JOURNAL_ANCHOR_PATH'];
const confirmBootstrap = process.argv.includes(
  '--confirm-verified-recovery-baseline',
);
const confirmReplacement = process.argv.includes(
  '--confirm-anchor-replacement',
);

const output = (payload: Record<string, unknown>): void => {
  console.log(JSON.stringify(payload, null, 2));
};

if (command !== 'bootstrap' && command !== 'verify') {
  output({
    outcome: 'invalid_command',
    usage:
      'node scripts/journal-anchor.ts <bootstrap|verify> [--confirm-verified-recovery-baseline] [--confirm-anchor-replacement]',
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

let inspectionStatus: ReturnType<InstanceType<typeof ContinuumSQLiteStore>['status']>;
let schemaVersionBefore: number | null;
try {
  const inspection = ContinuumSQLiteStore.open({
    databasePath,
    inspectOnly: true,
  });
  try {
    inspectionStatus = inspection.status();
    schemaVersionBefore = inspection.inspectedSchemaVersion;
  } finally {
    inspection.close();
  }
} catch (error) {
  output({
    outcome: 'inspection_failed',
    error: error instanceof Error ? error.message : String(error),
    externalEffects: 'source SQLite file opened read-only; no Anchor or network write',
  });
  process.exit(1);
}
if (schemaVersionBefore !== CONTINUUM_SQLITE_SCHEMA_VERSION) {
  output({
    outcome: 'migration_required',
    schemaVersionBefore,
    schemaVersionRequired: CONTINUUM_SQLITE_SCHEMA_VERSION,
    authorityIntegrity: inspectionStatus.authorityIntegrity,
    issues: inspectionStatus.issues,
    remediation:
      'create and verify a fresh paired database/Anchor recovery point, then run the separately approved schema migration before bootstrapping or verifying this Anchor',
    externalEffects: 'source SQLite file opened read-only; no Anchor or network write',
  });
  process.exit(4);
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
      ? {
          allowJournalAnchorBootstrap: true,
          ...(confirmReplacement
            ? { allowJournalAnchorReplacement: true }
            : {}),
        }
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
      status.journalAnchorCoverage === 'memory_journal_only' ||
      status.journalAnchorCoverage === 'registered_authority_journals_v2' ||
      status.journalAnchorCoverage === 'registered_authority_journals_v3';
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
              status.journalAnchorCoverage === 'memory_journal_only'
                ? 'this v1 anchor only covers memory_events. Re-run the explicitly confirmed bootstrap on the current schema to append a v4 checkpoint.'
                : status.journalAnchorCoverage ===
                    'registered_authority_journals_v2'
                  ? 'this v2 anchor covers only its registered subset and excludes several spend/attention/delegation journals. Re-run the explicitly confirmed bootstrap on the current schema to append a v4 checkpoint.'
                  : 'this v3 anchor covers every authority journal registered before independent Workspace operator bindings. Re-run the explicitly confirmed bootstrap on the current schema to append a v4 checkpoint.',
          }
        : {}),
      authorityIntegrity: status.authorityIntegrity,
      eventCount: status.eventCount,
      workspaceCount: status.workspaceCount,
      issues: status.issues,
      schemaVersionBefore,
      schemaVersionAfter: CONTINUUM_SQLITE_SCHEMA_VERSION,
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
