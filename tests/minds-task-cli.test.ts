import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MINDS_TASK_STDIN_LIMIT_BYTES,
  confirmationPhraseForDigest,
  parseMindsTaskRequestStdin,
  runMindsTaskCli,
  type ConfirmationTerminal,
  type MindsTaskApi,
} from '../scripts/lib/minds-task-cli.ts';

const PRIVATE_TEXT = 'PRIVATE-CANARY-ONLY-FOR-THE-OWNER';
const TOKEN = 'confirmation-bearer-must-never-leave-memory';
const DIGEST = `sha256:${'a'.repeat(64)}`;
const REQUEST_ID = 'req_00000000-0000-4000-8000-000000000001';
const ACTION_ID = 'acn_00000000-0000-4000-8000-000000000002';

const request = Object.freeze({
  taskVariant: 'followup.operator_message',
  requestId: REQUEST_ID,
  messageText: PRIVATE_TEXT,
});

const preview = Object.freeze({
  requestId: REQUEST_ID,
  confirmationToken: TOKEN,
  confirmationExpiresAt: '2026-08-13T06:10:00.000Z',
  prepareRequestSha256: `sha256:${'b'.repeat(64)}`,
  requestSha256: `sha256:${'c'.repeat(64)}`,
  payloadSha256: `sha256:${'d'.repeat(64)}`,
  renderedManifestSha256: DIGEST,
  authorityHead: { sequence: 7, digest: `sha256:${'e'.repeat(64)}` },
  presentation: {
    protocol: 'continuum.minds-task-authorization-presentation.v1',
    privateDisclosure: PRIVATE_TEXT,
  },
});

const harness = (typed: string | null = confirmationPhraseForDigest(DIGEST)) => {
  const shown: unknown[] = [];
  const prompts: string[] = [];
  const prepareRequests: unknown[] = [];
  const confirmRequests: unknown[] = [];
  const terminal: ConfirmationTerminal = {
    available: true,
    async showPrivatePreview(value) {
      shown.push(value);
    },
    async readLine(prompt) {
      prompts.push(prompt);
      return typed;
    },
  };
  const api: MindsTaskApi = {
    async prepare(value) {
      prepareRequests.push(value);
      return preview;
    },
    async confirm(value) {
      confirmRequests.push(value);
      return {
        taskId: ACTION_ID,
        actionId: ACTION_ID,
        state: 'authorized',
        sendBy: '2026-08-13T06:10:00.000Z',
      };
    },
  };
  return { api, confirmRequests, prepareRequests, prompts, shown, terminal };
};

test('strict stdin accepts exactly one JSON object and rejects trailing or oversized input', () => {
  assert.deepEqual(
    parseMindsTaskRequestStdin(Buffer.from(JSON.stringify(request))),
    request,
  );
  for (const invalid of [
    '[]',
    'null',
    `${JSON.stringify(request)}\n${JSON.stringify(request)}`,
    `${JSON.stringify(request)} trailing`,
    '',
  ]) {
    assert.throws(
      () => parseMindsTaskRequestStdin(Buffer.from(invalid)),
      /MINDS_TASK_STDIN_INVALID/u,
    );
  }
  assert.throws(
    () =>
      parseMindsTaskRequestStdin(
        Buffer.alloc(MINDS_TASK_STDIN_LIMIT_BYTES + 1, 0x20),
      ),
    /MINDS_TASK_STDIN_TOO_LARGE/u,
  );
});

test('checks the controlling terminal before Prepare and exposes no private preview', async () => {
  const fixture = harness();
  fixture.terminal.available = false;
  const result = await runMindsTaskCli({
    argv: ['--request-stdin'],
    request,
    terminal: fixture.terminal,
    api: fixture.api,
  });

  assert.deepEqual(result, {
    exitCode: 3,
    body: {
      outcome: 'confirmation_required',
      code: 'CONFIRMATION_REQUIRES_TTY',
    },
  });
  assert.equal(fixture.prepareRequests.length, 0);
  assert.equal(fixture.confirmRequests.length, 0);
  assert.equal(fixture.shown.length, 0);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(PRIVATE_TEXT, 'u'));
});

test('shows the complete private presentation without its bearer and confirms the exact packet', async () => {
  const fixture = harness();
  const result = await runMindsTaskCli({
    argv: ['--request-stdin'],
    request,
    terminal: fixture.terminal,
    api: fixture.api,
  });

  assert.deepEqual(result, {
    exitCode: 0,
    body: {
      taskId: ACTION_ID,
      actionId: ACTION_ID,
      state: 'authorized',
      sendBy: '2026-08-13T06:10:00.000Z',
      next: 'open Continuum Task Inbox',
    },
  });
  assert.equal(fixture.prepareRequests.length, 1);
  assert.equal(fixture.confirmRequests.length, 1);
  assert.match(JSON.stringify(fixture.shown), new RegExp(PRIVATE_TEXT, 'u'));
  assert.doesNotMatch(JSON.stringify(fixture.shown), new RegExp(TOKEN, 'u'));
  assert.doesNotMatch(JSON.stringify(result), new RegExp(TOKEN, 'u'));
  assert.equal(
    fixture.prompts[0],
    `Type SEND ${'a'.repeat(12)} exactly to authorize the displayed task: `,
  );
  assert.deepEqual(fixture.confirmRequests[0], {
    confirmationToken: TOKEN,
    requestId: REQUEST_ID,
    prepareRequestSha256: preview.prepareRequestSha256,
    requestSha256: preview.requestSha256,
    payloadSha256: preview.payloadSha256,
    renderedManifestSha256: preview.renderedManifestSha256,
    authorityHead: preview.authorityHead,
  });
});

test('wrong phrase, EOF, or terminal interruption never calls Confirm', async () => {
  for (const typed of ['SEND deadbeefdead', null]) {
    const fixture = harness(typed);
    const result = await runMindsTaskCli({
      argv: ['--request-stdin'],
      request,
      terminal: fixture.terminal,
      api: fixture.api,
    });
    assert.equal(result.exitCode, 3);
    assert.ok('code' in result.body);
    assert.match(result.body.code, /^CONFIRMATION_(?:MISMATCH|INTERRUPTED)$/u);
    assert.equal(fixture.confirmRequests.length, 0);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(TOKEN, 'u'));
  }

  const fixture = harness();
  fixture.terminal.readLine = async () => {
    throw new Error('terminal closed');
  };
  const interrupted = await runMindsTaskCli({
    argv: ['--request-stdin'],
    request,
    terminal: fixture.terminal,
    api: fixture.api,
  });
  assert.ok('code' in interrupted.body);
  assert.equal(interrupted.body.code, 'CONFIRMATION_INTERRUPTED');
  assert.equal(fixture.confirmRequests.length, 0);
});

test('an unreachable API surfaces its stable code without reaching the preview or Confirm', async () => {
  const fixture = harness();
  fixture.api.prepare = async () => {
    throw new Error('MINDS_TASK_API_UNREACHABLE');
  };
  const result = await runMindsTaskCli({
    argv: ['--request-stdin'],
    request,
    terminal: fixture.terminal,
    api: fixture.api,
  });

  assert.deepEqual(result, {
    exitCode: 4,
    body: { outcome: 'failed', code: 'MINDS_TASK_API_UNREACHABLE' },
  });
  assert.equal(fixture.shown.length, 0);
  assert.equal(fixture.confirmRequests.length, 0);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(PRIVATE_TEXT, 'u'));
});

test('a gone confirmation challenge surfaces its stable code after the full consent ceremony', async () => {
  const fixture = harness();
  fixture.api.confirm = async () => {
    throw new Error('CONFIRMATION_CHALLENGE_GONE');
  };
  const result = await runMindsTaskCli({
    argv: ['--request-stdin'],
    request,
    terminal: fixture.terminal,
    api: fixture.api,
  });

  assert.deepEqual(result, {
    exitCode: 4,
    body: { outcome: 'failed', code: 'CONFIRMATION_CHALLENGE_GONE' },
  });
  assert.equal(fixture.prepareRequests.length, 1);
  assert.equal(fixture.prompts.length, 1);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(TOKEN, 'u'));
});

test('a non-code rejection collapses to the generic stage code and leaks none of its text', async () => {
  const prepareFixture = harness();
  prepareFixture.api.prepare = async () => {
    throw new Error('boom: secret-text');
  };
  const prepareResult = await runMindsTaskCli({
    argv: ['--request-stdin'],
    request,
    terminal: prepareFixture.terminal,
    api: prepareFixture.api,
  });
  assert.deepEqual(prepareResult, {
    exitCode: 4,
    body: { outcome: 'failed', code: 'MINDS_TASK_PREPARE_FAILED' },
  });
  assert.doesNotMatch(JSON.stringify(prepareResult), /boom|secret-text/u);

  const confirmFixture = harness();
  confirmFixture.api.confirm = async () => {
    throw new Error('boom: secret-text');
  };
  const confirmResult = await runMindsTaskCli({
    argv: ['--request-stdin'],
    request,
    terminal: confirmFixture.terminal,
    api: confirmFixture.api,
  });
  assert.deepEqual(confirmResult, {
    exitCode: 4,
    body: { outcome: 'failed', code: 'MINDS_TASK_CONFIRM_FAILED' },
  });
  assert.doesNotMatch(JSON.stringify(confirmResult), /boom|secret-text/u);
});

test('forbids private or bearer flags and the historical broad consent flags before Prepare', async () => {
  for (const argv of [
    ['confirm-task'],
    ['--confirmation-token', TOKEN],
    ['--question', PRIVATE_TEXT],
    ['--brief', PRIVATE_TEXT],
    ['--text', PRIVATE_TEXT],
    ['--message', PRIVATE_TEXT],
    ['--request-stdin', '--consent-cognition-spend'],
    ['--request-stdin', '--consent-memory-egress'],
  ]) {
    const fixture = harness();
    const result = await runMindsTaskCli({
      argv,
      request,
      terminal: fixture.terminal,
      api: fixture.api,
    });
    assert.equal(result.exitCode, 2);
    assert.ok('code' in result.body);
    assert.equal(result.body.code, 'NON_INTERACTIVE_PAID_CONFIRM_FORBIDDEN');
    assert.equal(fixture.prepareRequests.length, 0);
    assert.equal(fixture.confirmRequests.length, 0);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(PRIVATE_TEXT, 'u'));
    assert.doesNotMatch(JSON.stringify(result), new RegExp(TOKEN, 'u'));
  }
});
