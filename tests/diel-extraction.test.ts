import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  sha256Bytes,
  verifyExtractedDielFiles
} from '../scripts/lib/diel-extraction.ts';

const bytes = new TextEncoder().encode('source bytes\n');
const sourcePath = 'packages/source/src/value.ts';
const targetPath =
  'packages/diel-memory-kernel/vendor/source/src/value.ts';

const baseline = {
  schema_version: 'continuum-diel-source-hashes.v1',
  source_commit: 'a'.repeat(40),
  files: [
    {
      path: sourcePath,
      sha256: sha256Bytes(bytes),
      bytes: bytes.byteLength
    }
  ]
};

const mapping = {
  schema_version: 'continuum-diel-extracted-files.v1',
  source_commit: 'a'.repeat(40),
  entries: [
    {
      classification: 'EXTRACT_UNCHANGED',
      source_path: sourcePath,
      continuum_path: targetPath
    }
  ]
};

describe('Diel extraction evidence verifier', () => {
  it('accepts only byte-identical registered vendor files', () => {
    const result = verifyExtractedDielFiles(
      baseline,
      mapping,
      new Map([[targetPath, bytes]])
    );
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]?.sha256, sha256Bytes(bytes));
  });

  it('rejects a changed extracted byte', () => {
    assert.throws(
      () =>
        verifyExtractedDielFiles(
          baseline,
          mapping,
          new Map([[targetPath, new TextEncoder().encode('changed\n')]])
        ),
      /differ from frozen source/u
    );
  });

  it('rejects an unregistered vendor file', () => {
    assert.throws(
      () =>
        verifyExtractedDielFiles(
          baseline,
          mapping,
          new Map([
            [targetPath, bytes],
            [
              'packages/diel-memory-kernel/vendor/source/src/hidden.ts',
              bytes
            ]
          ])
        ),
      /not registered/u
    );
  });

  it('rejects source identity drift and target path escape', () => {
    assert.throws(
      () =>
        verifyExtractedDielFiles(
          baseline,
          { ...mapping, source_commit: 'b'.repeat(40) },
          new Map([[targetPath, bytes]])
        ),
      /source_commit/u
    );
    assert.throws(
      () =>
        verifyExtractedDielFiles(
          baseline,
          {
            ...mapping,
            entries: [
              {
                ...mapping.entries[0],
                continuum_path: '../outside.ts'
              }
            ]
          },
          new Map([['../outside.ts', bytes]])
        ),
      /repository-relative path/u
    );
  });
});
