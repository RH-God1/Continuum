import assert from 'node:assert/strict';
import test from 'node:test';

import {
  argumentValue,
  commaSeparatedArgument,
  renderDanglingAcknowledgement,
} from '../scripts/lib/live-minds-args.ts';

const FIRST = 'min_11111111-1111-4111-8111-111111111111';
const SECOND = 'min_22222222-2222-4222-8222-222222222222';

test('the rendered dangling-interaction remediation is accepted byte-for-byte by the parser', () => {
  const rendered = renderDanglingAcknowledgement([FIRST, SECOND]);
  assert.equal(rendered, `--acknowledge-dangling ${FIRST},${SECOND}`);
  assert.deepEqual(
    commaSeparatedArgument(
      ['node', 'scripts/live-minds.ts', ...rendered.split(' ')],
      '--acknowledge-dangling',
    ),
    [FIRST, SECOND],
  );
});

test('historical equals-form remediation remains executable', () => {
  assert.equal(
    argumentValue(
      ['node', 'scripts/live-minds.ts', `--acknowledge-dangling=${FIRST}`],
      '--acknowledge-dangling',
    ),
    FIRST,
  );
});

test('space-form arguments remain executable', () => {
  assert.equal(
    argumentValue(
      ['node', 'scripts/live-minds.ts', '--request', 'req_fixture'],
      '--request',
    ),
    'req_fixture',
  );
});

test('duplicate mixed forms fail closed instead of choosing one', () => {
  assert.throws(
    () =>
      argumentValue(
        [
          'node',
          'scripts/live-minds.ts',
          '--acknowledge-dangling',
          FIRST,
          `--acknowledge-dangling=${SECOND}`,
        ],
        '--acknowledge-dangling',
      ),
    /must appear exactly once/u,
  );
});

test('missing or empty values fail closed', () => {
  for (const argv of [
    ['node', 'scripts/live-minds.ts', '--acknowledge-dangling'],
    ['node', 'scripts/live-minds.ts', '--acknowledge-dangling='],
    [
      'node',
      'scripts/live-minds.ts',
      '--acknowledge-dangling',
      '--consent-cognition-spend',
    ],
  ]) {
    assert.throws(
      () => argumentValue(argv, '--acknowledge-dangling'),
      /requires a value/u,
    );
  }
});

test('the parser only accepts an exact long flag, not a prefix lookalike', () => {
  assert.equal(
    argumentValue(
      [
        'node',
        'scripts/live-minds.ts',
        `--acknowledge-dangling-extra=${FIRST}`,
      ],
      '--acknowledge-dangling',
    ),
    undefined,
  );
});

test('the remediation renderer refuses an empty or unsafe token list', () => {
  assert.throws(() => renderDanglingAcknowledgement([]), /at least one/u);
  assert.throws(
    () => renderDanglingAcknowledgement([`${FIRST},${SECOND}`]),
    /invalid interaction id/u,
  );
  assert.throws(
    () => renderDanglingAcknowledgement([`${FIRST} --other`]),
    /invalid interaction id/u,
  );
});
