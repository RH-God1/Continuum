import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const packetPath = 'docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md';
const packet = readFileSync(resolve(packetPath), 'utf8');

const requiredReviewFiles = Object.freeze([
  'apps/api/src/server.ts',
  'apps/api/test/colophon-api.test.ts',
  'apps/colophon-verifier/src/cli.ts',
  'apps/colophon-verifier/test/cli.test.ts',
  'apps/web/index.html',
  'docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md',
  'docs/adr/ADR-011-colophon-seal-orthogonal-assurance-program.md',
  'packages/colophon-seal/conformance/reject-coverage-matrix.json',
  'packages/colophon-seal/conformance/vector-manifest.json',
  'packages/colophon-seal/src/assurance.ts',
  'packages/colophon-seal/src/bundle.ts',
  'packages/colophon-seal/src/conformance.ts',
  'packages/colophon-seal/src/non-equivocation.ts',
  'packages/colophon-seal/src/oracles.ts',
  'packages/colophon-seal/src/record.ts',
  'packages/colophon-seal/src/schemas.ts',
  'packages/colophon-seal/src/signatures.ts',
  'packages/colophon-seal/src/verifier.ts',
  'packages/colophon-seal/test/bundle-verifier.test.ts',
  'packages/colophon-seal/test/conformance-corpus.test.ts',
  'packages/colophon-seal/test/merkle.test.ts',
  'packages/colophon-seal/test/non-equivocation.test.ts',
  'packages/colophon-seal/test/oracles-property.test.ts',
  'packages/colophon-seal/test/record-integrity.test.ts',
  'packages/colophon-seal/test/structure-fuzz.test.ts',
  'packages/controller/src/colophon-seal-controller.ts',
  'packages/controller/src/proposal-gate.ts',
  'packages/storage-sqlite/src/schema.ts',
  'packages/storage-sqlite/src/store.ts',
  'packages/storage-sqlite/test/colophon-store.test.ts',
  'pnpm-lock.yaml',
]);

test('the Colophon Seal implementation review packet pins the exact reviewed source bytes', () => {
  const match =
    /<!-- SOURCE_MANIFEST_BEGIN -->\n```text\n(?<manifest>[\s\S]*?)\n```\n<!-- SOURCE_MANIFEST_END -->/u.exec(
      packet,
    );
  assert.ok(match?.groups?.['manifest'], 'review packet source manifest is absent');
  const entries = match.groups['manifest'].split('\n').map((line) => {
    const parsed = /^(?<digest>[0-9a-f]{64})  (?<path>[^\s].*)$/u.exec(line);
    assert.ok(parsed?.groups, `invalid review manifest line: ${line}`);
    return {
      digest: parsed.groups['digest']!,
      path: parsed.groups['path']!,
    };
  });
  assert.ok(entries.length >= 30, 'review packet does not cover the implementation surface');
  const paths = entries.map((entry) => entry.path);
  assert.deepEqual(paths, [...paths].sort(), 'review manifest must be sorted');
  assert.equal(new Set(paths).size, paths.length, 'review manifest contains duplicate paths');
  for (const required of requiredReviewFiles) {
    assert.ok(paths.includes(required), `review manifest omits ${required}`);
  }
  for (const entry of entries) {
    assert.doesNotMatch(entry.path, /(?:^|\/)(?:dist|node_modules|\.agent-tmp)(?:\/|$)/u);
    const actual = createHash('sha256')
      .update(readFileSync(resolve(entry.path)))
      .digest('hex');
    assert.equal(actual, entry.digest, `${entry.path} changed after review packet freeze`);
  }
  assert.match(packet, /independent_review: `not_performed`/u);
  assert.match(packet, /production_security_approval: `false`/u);
});
