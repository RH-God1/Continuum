import { createHash } from 'node:crypto';
import { isAbsolute, posix } from 'node:path';

export interface VerifiedExtractionEntry {
  readonly source_path: string;
  readonly continuum_path: string;
  readonly sha256: string;
  readonly bytes: number;
}

export interface ExtractionVerification {
  readonly source_commit: string;
  readonly entries: readonly VerifiedExtractionEntry[];
}

const fail = (message: string): never => {
  throw new Error(message);
};

const recordOf = (value: unknown, name: string): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return fail(`${name} must be an object`);
  }
  return value as Record<string, unknown>;
};

const stringOf = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || value.length === 0) {
    return fail(`${name} must be a non-empty string`);
  }
  return value;
};

const safeRelativePath = (value: unknown, name: string): string => {
  const path = stringOf(value, name);
  const normalized = posix.normalize(path);
  if (
    isAbsolute(path) ||
    path.includes('\\') ||
    normalized !== path ||
    path === '..' ||
    path.startsWith('../')
  ) {
    return fail(`${name} must be a normalized repository-relative path`);
  }
  return path;
};

export const sha256Bytes = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

export function verifyExtractedDielFiles(
  rawBaseline: unknown,
  rawMapping: unknown,
  targetFiles: ReadonlyMap<string, Uint8Array>
): ExtractionVerification {
  const baseline = recordOf(rawBaseline, 'baseline');
  const mapping = recordOf(rawMapping, 'mapping');
  if (baseline['schema_version'] !== 'continuum-diel-source-hashes.v1') {
    fail('unsupported baseline schema_version');
  }
  if (mapping['schema_version'] !== 'continuum-diel-extracted-files.v1') {
    fail('unsupported extraction mapping schema_version');
  }
  const baselineCommit = stringOf(
    baseline['source_commit'],
    'baseline.source_commit'
  );
  const mappingCommit = stringOf(
    mapping['source_commit'],
    'mapping.source_commit'
  );
  if (baselineCommit !== mappingCommit) {
    fail('extraction source_commit does not match frozen baseline');
  }

  if (!Array.isArray(baseline['files'])) fail('baseline.files must be an array');
  if (!Array.isArray(mapping['entries'])) fail('mapping.entries must be an array');

  const baselineByPath = new Map<string, { sha256: string; bytes: number }>();
  for (const [index, rawEntry] of baseline['files'].entries()) {
    const entry = recordOf(rawEntry, `baseline.files[${String(index)}]`);
    const path = safeRelativePath(
      entry['path'],
      `baseline.files[${String(index)}].path`
    );
    const sha256 = stringOf(
      entry['sha256'],
      `baseline.files[${String(index)}].sha256`
    );
    const bytes = entry['bytes'];
    if (!/^[0-9a-f]{64}$/u.test(sha256)) fail(`invalid source sha256 for ${path}`);
    if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0) {
      fail(`invalid source byte count for ${path}`);
    }
    if (baselineByPath.has(path)) fail(`duplicate source evidence path: ${path}`);
    baselineByPath.set(path, { sha256, bytes });
  }

  const seenSource = new Set<string>();
  const seenTarget = new Set<string>();
  const verified: VerifiedExtractionEntry[] = [];
  for (const [index, rawEntry] of mapping['entries'].entries()) {
    const entry = recordOf(rawEntry, `mapping.entries[${String(index)}]`);
    if (entry['classification'] !== 'EXTRACT_UNCHANGED') {
      fail('byte-identity mapping accepts only EXTRACT_UNCHANGED entries');
    }
    const sourcePath = safeRelativePath(
      entry['source_path'],
      `mapping.entries[${String(index)}].source_path`
    );
    const targetPath = safeRelativePath(
      entry['continuum_path'],
      `mapping.entries[${String(index)}].continuum_path`
    );
    if (!targetPath.startsWith('packages/diel-memory-kernel/vendor/')) {
      fail(`unchanged extraction is outside the vendor boundary: ${targetPath}`);
    }
    if (seenSource.has(sourcePath)) fail(`duplicate mapped source: ${sourcePath}`);
    if (seenTarget.has(targetPath)) fail(`duplicate mapped target: ${targetPath}`);
    seenSource.add(sourcePath);
    seenTarget.add(targetPath);

    const source = baselineByPath.get(sourcePath);
    if (source === undefined) fail(`source path absent from frozen baseline: ${sourcePath}`);
    const target = targetFiles.get(targetPath);
    if (target === undefined) fail(`mapped target file is missing: ${targetPath}`);
    const actualSha256 = sha256Bytes(target);
    if (target.byteLength !== source.bytes || actualSha256 !== source.sha256) {
      fail(`extracted bytes differ from frozen source: ${targetPath}`);
    }
    verified.push({
      source_path: sourcePath,
      continuum_path: targetPath,
      sha256: actualSha256,
      bytes: target.byteLength
    });
  }

  const unregistered = [...targetFiles.keys()].filter(
    (path) => !seenTarget.has(path)
  );
  if (unregistered.length > 0) {
    fail(`vendor file is not registered: ${unregistered.sort().join(', ')}`);
  }
  if (verified.length === 0) fail('extraction mapping contains no files');

  return Object.freeze({
    source_commit: baselineCommit,
    entries: Object.freeze(verified.map((entry) => Object.freeze(entry)))
  });
}
