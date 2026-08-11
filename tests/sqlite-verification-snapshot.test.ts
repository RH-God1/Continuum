import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import test from 'node:test';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import { createSQLiteVerificationSnapshot } from '../scripts/lib/sqlite-verification-snapshot.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const taskTempRoot = resolve(projectRoot, '.agent-tmp');

const sha256File = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

test('verification snapshots are consistent copies and never mutate their sources', async () => {
  mkdirSync(taskTempRoot, { recursive: true });
  const fixtureRoot = mkdtempSync(
    resolve(taskTempRoot, 'verification-snapshot-test-'),
  );
  const sourceDatabasePath = resolve(fixtureRoot, 'source.sqlite');
  const sourceAnchorPath = resolve(fixtureRoot, 'source-anchor.sqlite');
  try {
    const database = new DatabaseSync(sourceDatabasePath);
    database.exec('CREATE TABLE facts (id INTEGER PRIMARY KEY, value TEXT NOT NULL)');
    database.prepare('INSERT INTO facts (value) VALUES (?)').run('authority');
    database.close();
    const anchor = new DatabaseSync(sourceAnchorPath);
    anchor.exec('CREATE TABLE heads (id INTEGER PRIMARY KEY, digest TEXT NOT NULL)');
    anchor.prepare('INSERT INTO heads (digest) VALUES (?)').run('sha256:head');
    anchor.close();

    const databaseHashBefore = sha256File(sourceDatabasePath);
    const anchorHashBefore = sha256File(sourceAnchorPath);
    const snapshot = await createSQLiteVerificationSnapshot({
      projectRoot,
      databasePath: sourceDatabasePath,
      journalAnchorPath: sourceAnchorPath,
    });
    try {
      assert.notEqual(snapshot.databasePath, sourceDatabasePath);
      assert.notEqual(snapshot.journalAnchorPath, sourceAnchorPath);
      assert.equal(sha256File(sourceDatabasePath), databaseHashBefore);
      assert.equal(sha256File(sourceAnchorPath), anchorHashBefore);

      const copiedDatabase = new DatabaseSync(snapshot.databasePath, {
        readOnly: true,
      });
      const copiedFacts = copiedDatabase
        .prepare('SELECT id, value FROM facts')
        .all();
      assert.equal(copiedFacts.length, 1);
      assert.equal(copiedFacts[0]?.['id'], 1);
      assert.equal(copiedFacts[0]?.['value'], 'authority');
      copiedDatabase.close();
      const copiedAnchor = new DatabaseSync(snapshot.journalAnchorPath, {
        readOnly: true,
      });
      const copiedHeads = copiedAnchor
        .prepare('SELECT id, digest FROM heads')
        .all();
      assert.equal(copiedHeads.length, 1);
      assert.equal(copiedHeads[0]?.['id'], 1);
      assert.equal(copiedHeads[0]?.['digest'], 'sha256:head');
      copiedAnchor.close();

      const snapshotHashBeforeMutation = sha256File(snapshot.databasePath);
      const mutableCopy = new DatabaseSync(snapshot.databasePath);
      mutableCopy.prepare('INSERT INTO facts (value) VALUES (?)').run('projection rebuild');
      mutableCopy.close();
      assert.notEqual(
        sha256File(snapshot.databasePath),
        snapshotHashBeforeMutation,
      );
      assert.equal(sha256File(sourceDatabasePath), databaseHashBefore);
      assert.equal(sha256File(sourceAnchorPath), anchorHashBefore);
    } finally {
      snapshot.cleanup();
      assert.equal(existsSync(snapshot.rootPath), false);
    }
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: false });
  }
});

test('the live Minds doctor verifies a disposable pair instead of opening the source writable', () => {
  const source = readFileSync(resolve(projectRoot, 'scripts/live-minds.ts'), 'utf8');
  const doctorStart = source.indexOf('const doctor = async');
  const doctorEnd = source.indexOf('\nconst doctorReport', doctorStart);
  assert.notEqual(doctorStart, -1);
  assert.notEqual(doctorEnd, -1);
  const doctorSource = source.slice(doctorStart, doctorEnd);

  assert.match(
    doctorSource,
    /createSQLiteVerificationSnapshot\(\{\s*projectRoot,\s*databasePath: config\.databasePath,\s*journalAnchorPath: config\.journalAnchorPath,\s*\}\)/u,
  );
  assert.match(
    doctorSource,
    /openStoreAt\(\s*verificationSnapshot\.databasePath,\s*verificationSnapshot\.journalAnchorPath,\s*\)/u,
  );
  assert.match(doctorSource, /verificationSnapshot\?\.cleanup\(\)/u);
  assert.doesNotMatch(doctorSource, /\bopenStore\(\)/u);
});
