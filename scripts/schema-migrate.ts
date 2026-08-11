/**
 * Sole operator entry for released SQLite schema migrations.
 *
 * The Store first rehearses the exact migration in a serialized in-memory
 * image and runs full authority verification. This wrapper adds the explicit
 * recovery-baseline acknowledgement and reports pre/post schema and Anchor
 * coverage without ever opening an unrecognized database writable.
 */
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const storageModule = await import(
  resolve(projectRoot, 'packages/storage-sqlite/dist/src/index.js')
);
const { CONTINUUM_SQLITE_SCHEMA_VERSION, ContinuumSQLiteStore } = storageModule;

const main = (): number => {
  if (
    process.argv[2] !== 'apply' ||
    !process.argv.includes('--confirm-verified-recovery-baseline')
  ) {
    throw new Error(
      'usage: schema-migrate apply --confirm-verified-recovery-baseline',
    );
  }
  const databasePath = process.env['CONTINUUM_DB_PATH'];
  const journalAnchorPath = process.env['CONTINUUM_JOURNAL_ANCHOR_PATH'];
  if (
    databasePath === undefined ||
    journalAnchorPath === undefined ||
    !isAbsolute(databasePath) ||
    !isAbsolute(journalAnchorPath)
  ) {
    throw new Error(
      'CONTINUUM_DB_PATH and CONTINUUM_JOURNAL_ANCHOR_PATH must be absolute',
    );
  }

  const inspection = ContinuumSQLiteStore.open({
    databasePath,
    inspectOnly: true,
  });
  const fromVersion = inspection.inspectedSchemaVersion;
  const preflight = inspection.status();
  inspection.close();
  if (
    fromVersion === null ||
    preflight.authorityIntegrity !== 'verified' ||
    preflight.issues.length > 0
  ) {
    throw new Error(
      `pre-migration authority inspection failed: ${preflight.issues.join('; ')}`,
    );
  }
  if (fromVersion === CONTINUUM_SQLITE_SCHEMA_VERSION) {
    process.stdout.write(
      `${JSON.stringify({
        outcome: 'already_current',
        fromVersion,
        toVersion: CONTINUUM_SQLITE_SCHEMA_VERSION,
        mutation: false,
      }, null, 2)}\n`,
    );
    return 0;
  }

  const migrated = ContinuumSQLiteStore.open({
    databasePath,
    journalAnchorPath,
    allowSchemaMigration: true,
    // The same explicit acknowledgement authorizes appending the next Anchor
    // payload version after the old payload verifies exactly.
    allowJournalAnchorBootstrap: true,
  });
  const status = migrated.status();
  migrated.close();
  if (
    status.mode !== 'READ_WRITE' ||
    status.authorityIntegrity !== 'verified' ||
    status.journalTailAnchor !== 'verified' ||
    status.journalAnchorCoverage !== 'all_authority_journals'
  ) {
    throw new Error(
      `post-migration verification failed: ${status.mode}; ${status.issues.join('; ')}`,
    );
  }
  process.stdout.write(
    `${JSON.stringify({
      outcome: 'migrated_and_verified',
      fromVersion,
      toVersion: CONTINUUM_SQLITE_SCHEMA_VERSION,
      authorityIntegrity: status.authorityIntegrity,
      journalTailAnchor: status.journalTailAnchor,
      journalAnchorCoverage: status.journalAnchorCoverage,
      mutation: true,
    }, null, 2)}\n`,
  );
  return 0;
};

try {
  process.exitCode = main();
} catch (error) {
  process.stderr.write(
    `${JSON.stringify({
      outcome: 'migration_refused',
      error: error instanceof Error ? error.message : String(error),
    })}\n`,
  );
  process.exitCode = 1;
}
