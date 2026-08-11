import assert from 'node:assert/strict';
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
  `);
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
  `);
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
  `);
  assert.equal(parsed.parsingComplete, false);
});
