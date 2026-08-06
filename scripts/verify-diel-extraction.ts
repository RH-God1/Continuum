import {
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { verifyExtractedDielFiles } from './lib/diel-extraction.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vendorRoot = resolve(
  projectRoot,
  'packages/diel-memory-kernel/vendor'
);

function walk(root: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) {
      throw new Error(`vendor extraction contains a symlink: ${relative(projectRoot, path)}`);
    }
    if (stat.isDirectory()) files.push(...walk(path));
    else if (stat.isFile()) files.push(path);
    else throw new Error(`unsupported vendor filesystem entry: ${relative(projectRoot, path)}`);
  }
  return files;
}

if (realpathSync(projectRoot) !== projectRoot) {
  throw new Error('Continuum project root must be canonical');
}

const baseline = JSON.parse(
  readFileSync(
    resolve(
      projectRoot,
      'docs/diel-baseline/module-source-3be8d24/SOURCE_HASHES.json'
    ),
    'utf8'
  )
) as unknown;
const mapping = JSON.parse(
  readFileSync(
    resolve(projectRoot, 'docs/diel-extraction/extracted-files.v1.json'),
    'utf8'
  )
) as unknown;
const targetFiles = new Map(
  walk(vendorRoot).map((path) => [
    relative(projectRoot, path),
    readFileSync(path)
  ])
);
const result = verifyExtractedDielFiles(baseline, mapping, targetFiles);

console.log(
  JSON.stringify(
    {
      outcome: 'passed',
      source_commit: result.source_commit,
      byte_identical_files: result.entries.length,
      source_repository_read: false,
      entries: result.entries
    },
    null,
    2
  )
);
