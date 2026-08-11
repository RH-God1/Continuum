/** Read-only existence/count verification for the current recovery point and retained archives. */
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
} from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const full = process.argv.length === 3 && process.argv[2] === '--full';
if (process.argv.length > (full ? 3 : 2)) {
  throw new Error('verify-recovery-assets accepts only --full');
}
const problems: string[] = [];
const sha256 = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const requireCanonicalDirectory = (path: string, label: string): boolean => {
  try {
    const state = lstatSync(path);
    if (state.isSymbolicLink() || !state.isDirectory() || realpathSync(path) !== path) {
      problems.push(`${label}:NOT_CANONICAL_DIRECTORY:${path}`);
      return false;
    }
    return true;
  } catch {
    problems.push(`${label}:MISSING:${path}`);
    return false;
  }
};
const walkFiles = (
  root: string,
  options: { readonly rejectSymlinks: boolean },
): readonly string[] => {
  const files: string[] = [];
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) break;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = resolve(current, entry.name);
      if (entry.isSymbolicLink()) {
        if (options.rejectSymlinks) {
          problems.push(`RECOVERY_ASSET_SYMLINK:${path}`);
        }
      } else if (entry.isDirectory()) {
        pending.push(path);
      } else if (entry.isFile()) {
        files.push(path);
      }
    }
  }
  return files.sort();
};
const unquote = (value: string): string | null =>
  /^`([^`]+)`$/u.exec(value.trim())?.[1] ?? null;

const registry = readFileSync(resolve(projectRoot, 'FILE_REGISTRY.md'), 'utf8');
const currentBackup =
  /^> current_pre_mutation_backup: (.+)$/mu.exec(registry)?.[1]?.trim() ?? null;
if (currentBackup === null) problems.push('CURRENT_BACKUP_POINTER_MISSING');

const backupManifest = readFileSync(
  resolve(projectRoot, 'BACKUP_MANIFEST.md'),
  'utf8',
);
const backupLine =
  currentBackup === null
    ? undefined
    : backupManifest
        .split('\n')
        .find((line) => line.startsWith(`| \`${currentBackup}\` |`));
const backupColumns = backupLine?.split('|').map((column) => column.trim());
const backupPath =
  backupColumns === undefined ? null : unquote(backupColumns[4] ?? '');
if (backupPath === null) problems.push('CURRENT_BACKUP_MANIFEST_ROW_INVALID');

let currentBackupFiles = 0;
let currentSnapshotEntries = 0;
if (backupPath !== null && requireCanonicalDirectory(backupPath, 'CURRENT_BACKUP')) {
  const receiptPath = resolve(backupPath, 'manifest/BACKUP_RECEIPT.md');
  const checksumPath = resolve(backupPath, 'manifest/SNAPSHOT_SHA256SUMS.txt');
  const pairPath = resolve(backupPath, 'manifest/BACKUP_PAIR_VERIFY.json');
  for (const required of [receiptPath, checksumPath, pairPath]) {
    if (!existsSync(required)) problems.push(`CURRENT_BACKUP_REQUIRED_FILE_MISSING:${required}`);
  }
  try {
    const receipt = readFileSync(receiptPath, 'utf8');
    const receiptId = /- `backup_id`: `([^`]+)`/u.exec(receipt)?.[1];
    const receiptCount = Number(
      /- `project_file_count`: `(\d+)`/u.exec(receipt)?.[1] ?? Number.NaN,
    );
    const checksumLines = readFileSync(checksumPath, 'utf8')
      .split('\n')
      .filter((line) => line.length > 0);
    currentSnapshotEntries = checksumLines.length;
    if (receiptId !== currentBackup) problems.push('CURRENT_BACKUP_RECEIPT_ID_MISMATCH');
    if (receiptCount !== checksumLines.length) {
      problems.push('CURRENT_BACKUP_RECEIPT_COUNT_MISMATCH');
    }
    const pair = JSON.parse(readFileSync(pairPath, 'utf8')) as Record<string, unknown>;
    if (
      pair['outcome'] !== 'verified' ||
      pair['journalTailAnchor'] !== 'verified' ||
      pair['authorityIntegrity'] !== 'verified' ||
      !Array.isArray(pair['issues']) ||
      pair['issues'].length !== 0
    ) {
      problems.push('CURRENT_BACKUP_PAIR_RECEIPT_NOT_VERIFIED');
    }
    if (full) {
      const snapshotRoot = resolve(backupPath, 'snapshot');
      for (const line of checksumLines) {
        const parsed = /^([a-f0-9]{64})  \.\/(.+)$/u.exec(line);
        if (parsed === null) {
          problems.push('CURRENT_BACKUP_CHECKSUM_LINE_INVALID');
          continue;
        }
        const absolute = resolve(snapshotRoot, parsed[2] as string);
        if (!absolute.startsWith(`${snapshotRoot}${sep}`) || sha256(absolute) !== parsed[1]) {
          problems.push(`CURRENT_BACKUP_DIGEST_MISMATCH:${parsed[2] as string}`);
        }
      }
    }
  } catch (error) {
    problems.push(
      `CURRENT_BACKUP_VERIFICATION_FAILED:${error instanceof Error ? error.message : String(error)}`,
    );
  }
  currentBackupFiles = walkFiles(backupPath, { rejectSymlinks: true }).length;
}

interface ArchiveRecord {
  readonly id: string;
  readonly path: string;
  readonly contentFiles: number;
}
const archiveManifest = readFileSync(
  resolve(projectRoot, 'ARCHIVE_MANIFEST.md'),
  'utf8',
);
const archiveRecords: ArchiveRecord[] = [];
for (const block of archiveManifest.split(/(?=\| archive_id \|)/u).slice(1)) {
  const id = /\| archive_id \| `([^`]+)` \|/u.exec(block)?.[1];
  const path = /\| 归档束绝对路径 \| `([^`]+)\/?` \|/u.exec(block)?.[1];
  const contentFiles = Number(/\| 内容 \| ([\d,]+) 个文件/u.exec(block)?.[1]?.replaceAll(',', '') ?? Number.NaN);
  if (id === undefined || path === undefined || !Number.isInteger(contentFiles)) {
    problems.push('ARCHIVE_MANIFEST_RECORD_INVALID');
  } else {
    archiveRecords.push({ id, path: path.replace(/\/+$/u, ''), contentFiles });
  }
}
if (archiveRecords.length === 0) problems.push('ARCHIVE_MANIFEST_EMPTY');
for (const archive of archiveRecords) {
  if (!requireCanonicalDirectory(archive.path, `ARCHIVE:${archive.id}`)) continue;
  // Historical archive bundles may preserve package-manager symlinks.  They are
  // intentionally neither followed nor counted as archived regular files.
  const files = walkFiles(archive.path, { rejectSymlinks: false });
  const supportFiles = archive.id === 'SEV-BUNDLE-20260806' ? 2 : 0;
  if (files.length !== archive.contentFiles + supportFiles) {
    problems.push(
      `ARCHIVE_FILE_COUNT_MISMATCH:${archive.id}:${String(files.length)}:${String(archive.contentFiles + supportFiles)}`,
    );
  }
  if (full && archive.id === 'SEV-BUNDLE-20260806') {
    const hashManifest = resolve(archive.path, 'CONTENT_HASHES.sha256');
    const contentRoot = resolve(archive.path, '2026-08-06-severance');
    if (!requireCanonicalDirectory(contentRoot, `ARCHIVE_CONTENT:${archive.id}`)) {
      continue;
    }
    const lines = readFileSync(hashManifest, 'utf8')
      .split('\n')
      .filter((line) => line.length > 0);
    if (lines.length !== archive.contentFiles) {
      problems.push(`ARCHIVE_HASH_MANIFEST_COUNT_MISMATCH:${archive.id}`);
    }
    for (const line of lines) {
      const parsed = /^([a-f0-9]{64})  (.+)$/u.exec(line);
      if (parsed === null) {
        problems.push(`ARCHIVE_HASH_LINE_INVALID:${archive.id}`);
        continue;
      }
      const relativePath = (parsed[2] as string).replace(/^\.\//u, '');
      const absolute = resolve(contentRoot, relativePath);
      try {
        if (!absolute.startsWith(`${contentRoot}${sep}`) || sha256(absolute) !== parsed[1]) {
          problems.push(`ARCHIVE_DIGEST_MISMATCH:${archive.id}:${relativePath}`);
        }
      } catch (error) {
        problems.push(
          `ARCHIVE_DIGEST_READ_FAILED:${archive.id}:${relativePath}:${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}

if (problems.length > 0) {
  console.error(JSON.stringify({ outcome: 'recovery_assets_failed', full, problems }, null, 2));
  process.exitCode = 1;
} else {
  console.log(
    JSON.stringify(
      {
        outcome: 'recovery_assets_verified',
        mode: full ? 'full_current_backup_and_small_archive' : 'quick_existence_and_counts',
        currentBackup,
        currentBackupFiles,
        currentSnapshotEntries,
        archives: archiveRecords.map((record) => ({
          archiveId: record.id,
          contentFiles: record.contentFiles,
        })),
        filesReadForSecrets: 0,
        networkCalls: 0,
      },
      null,
      2,
    ),
  );
}
