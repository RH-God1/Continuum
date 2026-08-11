import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  parseStatusTranscript,
  sumTestDispositionCounts,
} from '../scripts/lib/status-transcript.ts';

test('status transcript keeps suites with skipped and todo tests visible', () => {
  const parsed = parseStatusTranscript(`
 Test Files  1 passed (1)
      Tests  3 passed (3)
 Test Files  1 passed (1)
      Tests  2 passed | 1 skipped | 1 todo (4)
ℹ tests 5
ℹ pass 4
ℹ fail 0
ℹ skipped 1
ℹ todo 0
  `, 2);
  assert.equal(parsed.parsingComplete, true);
  assert.equal(parsed.packageSuites.length, 2);
  assert.deepEqual(sumTestDispositionCounts(parsed.packageSuites), {
    passed: 5,
    failed: 0,
    skipped: 1,
    todo: 1,
    total: 7,
  });
  assert.deepEqual(parsed.root, {
    passed: 4,
    failed: 0,
    skipped: 1,
    todo: 0,
    total: 5,
  });
});

test('status transcript fails closed when a Vitest suite summary is missing', () => {
  const parsed = parseStatusTranscript(`
 Test Files  1 passed (1)
      Tests  3 passed (3)
 Test Files  1 passed (1)
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ skipped 0
ℹ todo 0
  `, 2);
  assert.equal(parsed.parsingComplete, false);
  assert.equal(parsed.packageSuites.length, 1);
  assert.equal(parsed.vitestFileSummaryCount, 2);
});

test('status transcript fails closed when disposition counts do not equal total', () => {
  const parsed = parseStatusTranscript(`
 Test Files  1 passed (1)
      Tests  2 passed | 1 skipped (99)
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ skipped 0
ℹ todo 0
  `, 1);
  assert.equal(parsed.parsingComplete, false);
});

test('status transcript fails closed when an entire package suite disappears', () => {
  const parsed = parseStatusTranscript(`
 Test Files  1 passed (1)
      Tests  3 passed (3)
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ skipped 0
ℹ todo 0
  `, 2);
  assert.equal(parsed.packageSuites.length, 1);
  assert.equal(parsed.vitestFileSummaryCount, 1);
  assert.equal(parsed.parsingComplete, false);
});

test('status generation reports a failed root gate before parsing its necessarily partial transcript', () => {
  const source = readFileSync('scripts/generate-status.ts', 'utf8');
  const gateFailure = source.indexOf('if (check.status !== 0)');
  const transcriptParse = source.indexOf(
    'const transcript = parseStatusTranscript',
  );
  assert.ok(gateFailure >= 0, 'status generator omits the root-check exit gate');
  assert.ok(
    transcriptParse > gateFailure,
    'partial transcript parsing must not mask the root check failure',
  );
  assert.match(source, /reason: 'root check failed'/u);
});
