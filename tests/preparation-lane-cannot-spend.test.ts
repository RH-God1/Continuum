import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * D-013 condition (Moon, 2026-08-26): the `preparation` lane must be
 * INCAPABLE of spend, not merely labeled non-spend. These pins are
 * structural — they read production source, not behaviour — so a future
 * edit that hands a preparation-domain adapter a way to send, confirm, or
 * reach the Broker's effect lane fails the root gate before it can run.
 *
 * The argument, made checkable:
 *   1. an adapter receives nothing but store/workspace/params/clock/abort —
 *      no transport, no coordinator, no Broker handle (ActionAdapterInput);
 *   2. the follow-up adapter's only external reach is a three-method port
 *      (prepare / findLive / discard) that the API binds to the confirmation
 *      service's zero-post `prepare` and its live-challenge table — never to
 *      `confirm`, the coordinator, or the Runner;
 *   3. the preparation modules never name the send path at all, while the
 *      single-sender gate (tests/minds-single-sender.test.ts) keeps
 *      `sendMessage` in the Runner alone — and the Runner only ever sends a
 *      human-confirmed Preparation after a STARTED CAS;
 *   4. every registry entry in the `preparation` domain promises no spend
 *      records: no message.send, no Minds audit, no durable task tables.
 * Together: the only road to Minds-side cost starts at a human confirmation,
 * and nothing a preparation executes can reach that road.
 */

const repoRoot = resolve(fileURLToPath(import.meta.url), '../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

const SPEND_TOKENS: readonly RegExp[] = [
  /sendMessage/u,
  /message\.send/u,
  /conversation\.create/u,
  /beginConfirmedMindsTaskAttempt/u,
  /\.confirm\(/u,
  /MindsTaskRunner\b/u,
  /MindsTaskCoordinator\b/u,
  /forInvocation\(/u,
  /minds_task_preparations/u,
  /mind_audit_events/u,
  /CONTINUUM_MINDS_PAID_ATTEMPT_CAP/u,
];

test('an action adapter receives no transport, coordinator or Broker handle', () => {
  const source = read('packages/controller/src/action-adapters.ts');
  const block = /export interface ActionAdapterInput \{(?<body>[\s\S]*?)\n\}/u.exec(source);
  assert.ok(block?.groups?.['body'], 'ActionAdapterInput is absent');
  const fields = [...block.groups['body'].matchAll(/readonly (?<name>[a-zA-Z]+)\??:/gu)]
    .map((match) => match.groups?.['name'])
    .sort();
  assert.deepEqual(fields, ['now', 'params', 'signal', 'store', 'workspaceId']);
});

test('the follow-up port exposes exactly prepare / findLive / discard — no confirm, no send', () => {
  const source = read('packages/controller/src/followup-prepare.ts');
  const block = /export interface FollowUpConfirmationPort \{(?<body>[\s\S]*?)\n\}/u.exec(source);
  assert.ok(block?.groups?.['body'], 'FollowUpConfirmationPort is absent');
  const methods = [...block.groups['body'].matchAll(/^\s{2}(?<name>[a-zA-Z]+)\(/gmu)]
    .map((match) => match.groups?.['name'])
    .sort();
  assert.deepEqual(methods, ['discard', 'findLive', 'prepare']);
});

test('the preparation modules never name the send, confirm, Runner or Broker effect path', () => {
  for (const path of [
    'packages/controller/src/followup-prepare.ts',
    'packages/controller/src/action-adapter-set.ts',
    'packages/controller/src/action-adapters.ts',
  ]) {
    const source = read(path);
    for (const token of SPEND_TOKENS) {
      assert.doesNotMatch(source, token, `${path} references ${String(token)}`);
    }
  }
});

test('the API binds the follow-up port to prepare/findLive/discard only, never to confirm', () => {
  const source = read('apps/api/src/server.ts');
  const block = /followUpConfirmations = \{(?<body>[\s\S]*?)\n  \};/u.exec(source);
  assert.ok(block?.groups?.['body'], 'the follow-up port binding is absent');
  const body = block.groups['body'];
  const calls = [...body.matchAll(/mindsTaskApi\.(?<method>[a-zA-Z]+)\(/gu)]
    .map((match) => match.groups?.['method'])
    .sort();
  assert.deepEqual([...new Set(calls)], ['discard', 'findLive', 'prepare']);
  assert.doesNotMatch(body, /coordinator|Runner|confirm\(|sendMessage/u);
});

test('every preparation-domain capability promises no spend record and no send', () => {
  const source = read('packages/controller/src/capabilities.ts');
  const entries = source.split(/\n  \{\n/u).slice(1).map((chunk) => chunk.split(/\n  \},/u)[0] ?? '');
  const preparation = entries.filter((entry) => /effectDomain: 'preparation'/u.test(entry));
  assert.ok(preparation.length > 0, 'no preparation-domain capability is registered');
  for (const entry of preparation) {
    assert.match(entry, /requiredApprover: 'none'/u);
    assert.match(entry, /dispatch: 'gate'/u);
    assert.doesNotMatch(entry, /message\.send|mind_audit_events|minds_task_preparations|external_egress/u);
    assert.match(entry, /零消耗|zero-spend|不消耗 Cognition/u, 'the entry must state it spends nothing');
  }
});

test('the single-sender gate still exists and still pins the Runner as the only sender', () => {
  const gate = read('tests/minds-single-sender.test.ts');
  assert.match(gate, /sendMessage/u);
  assert.match(gate, /Runner/u);
  const runner = read('packages/controller/src/minds-task-runner.ts');
  assert.match(runner, /beginConfirmedMindsTaskAttempt/u, 'the Runner sends only after the STARTED CAS');
});
