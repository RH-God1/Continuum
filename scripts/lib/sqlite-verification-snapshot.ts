import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

export interface SQLiteVerificationSnapshot {
  readonly rootPath: string;
  readonly databasePath: string;
  readonly journalAnchorPath: string;
  cleanup(): void;
}

const consistentBackup = async (
  sourcePath: string,
  destinationPath: string,
): Promise<void> => {
  const source = new DatabaseSync(sourcePath, {
    readOnly: true,
    enableForeignKeyConstraints: true,
    enableDoubleQuotedStringLiterals: false,
    allowExtension: false,
  });
  try {
    await backup(source, destinationPath);
  } finally {
    source.close();
  }
};

/**
 * Build transactionally consistent SQLite copies for an integrity-only open.
 * Continuum's normal Store open intentionally rebuilds derived projections;
 * doing that against the operator's source database would make a command
 * named `verify` mutate it. The SQLite backup API holds the required read
 * transaction while copying, including a source database currently in WAL.
 */
export const createSQLiteVerificationSnapshot = async (parts: {
  readonly projectRoot: string;
  readonly databasePath: string;
  readonly journalAnchorPath: string;
}): Promise<SQLiteVerificationSnapshot> => {
  const tempParent = resolve(parts.projectRoot, '.agent-tmp');
  mkdirSync(tempParent, { recursive: true });
  const rootPath = mkdtempSync(
    resolve(tempParent, 'journal-anchor-verify-'),
  );
  const databaseDirectory = resolve(rootPath, 'primary');
  const anchorDirectory = resolve(rootPath, 'anchor');
  mkdirSync(databaseDirectory);
  mkdirSync(anchorDirectory);
  const databasePath = resolve(databaseDirectory, 'continuum.sqlite');
  const journalAnchorPath = resolve(anchorDirectory, 'continuum-anchor.sqlite');

  const cleanup = (): void => {
    // rootPath is the exact directory returned by mkdtemp inside the fixed
    // .agent-tmp parent. Never accept a caller-supplied deletion target.
    if (existsSync(rootPath)) {
      rmSync(rootPath, { recursive: true, force: false });
    }
  };

  try {
    await consistentBackup(parts.databasePath, databasePath);
    await consistentBackup(parts.journalAnchorPath, journalAnchorPath);
    return Object.freeze({
      rootPath,
      databasePath,
      journalAnchorPath,
      cleanup,
    });
  } catch (error) {
    cleanup();
    throw error;
  }
};
