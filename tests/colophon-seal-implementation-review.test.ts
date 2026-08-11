import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const packetPath = 'docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md';
const packet = readFileSync(resolve(packetPath), 'utf8');

const inventory = spawnSync(
  'git',
  [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    'packages/colophon-seal',
    'apps/colophon-verifier',
  ],
  { encoding: 'utf8', shell: false },
);
assert.equal(inventory.status, 0, 'cannot derive the Seal review surface');
const sealTreeFiles = inventory.stdout
  .split('\0')
  .filter((path) => path.length > 0);

const requiredIntegrationFiles = Object.freeze([
  'apps/api/src/server.ts',
  'apps/api/test/colophon-api.test.ts',
  'apps/web/index.html',
  'docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md',
  'docs/adr/ADR-011-colophon-seal-orthogonal-assurance-program.md',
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
  const paths = entries.map((entry) => entry.path);
  assert.deepEqual(paths, [...paths].sort(), 'review manifest must be sorted');
  assert.equal(new Set(paths).size, paths.length, 'review manifest contains duplicate paths');
  for (const required of [
    ...sealTreeFiles,
    ...requiredIntegrationFiles,
  ]) {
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
