/**
 * Phase E1.2 — notifications. The policy is pure and tested here; the shell
 * contract (off by default, permission requested only from the bell's own
 * click handler, aria-live + toast on every transition) is pinned by source.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import {
  NOTIFY_STORAGE_KEY,
  detectTransitions,
  notifyPreferenceFromStorage,
  shouldNotifyBrowser,
  transitionKind,
} from '../apps/web/studio/js/domain/notification-policy.js';

const read = (path: string): Promise<string> =>
  readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const item = (key: string, state: string, title = 'Card') => ({ key: { copy: key }, state, title });

describe('Studio notification policy (pure)', () => {
  it('is off by default and only "on" turns it on', () => {
    assert.equal(notifyPreferenceFromStorage(null), false);
    assert.equal(notifyPreferenceFromStorage(undefined), false);
    assert.equal(notifyPreferenceFromStorage('true'), false);
    assert.equal(notifyPreferenceFromStorage('on'), true);
    assert.equal(NOTIFY_STORAGE_KEY, 'continuum.studio.notify');
  });

  it('classifies terminal states and treats everything else as progress', () => {
    assert.equal(transitionKind('settled_succeeded'), 'settled');
    assert.equal(transitionKind('compensated'), 'settled');
    assert.equal(transitionKind('settled_failed'), 'refused');
    assert.equal(transitionKind('refused'), 'refused');
    assert.equal(transitionKind('completion_unknown'), 'progress');
    assert.equal(transitionKind('reconciling'), 'progress');
  });

  it('detects only state changes on items it already knew (a reload replays nothing)', () => {
    const first = detectTransitions([], [item('a', 'settled_succeeded'), item('b', 'started')]);
    assert.deepEqual(first, []);
    const next = detectTransitions(
      [item('a', 'started'), item('b', 'started')],
      [item('a', 'completion_unknown'), item('b', 'settled_succeeded', 'Thread')],
    );
    assert.deepEqual(next.map(({ key, from, to, kind, title }) => [key, from, to, kind, title]), [
      ['a', 'started', 'completion_unknown', 'progress', 'Card'],
      ['b', 'started', 'settled_succeeded', 'settled', 'Thread'],
    ]);
    assert.deepEqual(detectTransitions([item('a', 'started')], [item('a', 'started')]), []);
  });

  it('notifies the browser only when enabled, granted, hidden, and terminal', () => {
    const base = { kind: 'settled', hidden: true, permission: 'granted', enabled: true };
    assert.equal(shouldNotifyBrowser(base), true);
    assert.equal(shouldNotifyBrowser({ ...base, kind: 'refused' }), true);
    assert.equal(shouldNotifyBrowser({ ...base, kind: 'progress' }), false);
    assert.equal(shouldNotifyBrowser({ ...base, hidden: false }), false);
    assert.equal(shouldNotifyBrowser({ ...base, permission: 'default' }), false);
    assert.equal(shouldNotifyBrowser({ ...base, permission: 'denied' }), false);
    assert.equal(shouldNotifyBrowser({ ...base, enabled: false }), false);
  });
});

describe('Studio notification shell contract (source)', () => {
  it('ships the bell off by default and asks permission only inside its own click handler', async () => {
    const [html, main, notifications] = await Promise.all([
      read('apps/web/studio/index.html'),
      read('apps/web/studio/js/main.js'),
      read('apps/web/studio/js/notifications.js'),
    ]);
    assert.match(html, /id="notify-button"[^>]*aria-pressed="false"/u);
    assert.equal(
      [...notifications.matchAll(/Notification\.requestPermission\(\)/gu)].length,
      1,
      'permission is requested from exactly one place',
    );
    assert.doesNotMatch(main, /requestPermission/u, 'main.js never requests permission');
    const handler = notifications.slice(
      notifications.indexOf("button.addEventListener('click'"),
      notifications.indexOf('Notification.requestPermission()'),
    );
    assert.ok(handler.length > 0, 'the request lives inside the bell click handler');
    assert.doesNotMatch(
      notifications.slice(0, notifications.indexOf("button.addEventListener('click'")),
      /requestPermission/u,
    );
    assert.match(notifications, /shouldNotifyBrowser\(/u);
    assert.match(notifications, /document\.hidden/u);
    assert.match(notifications, /detectTransitions\(/u);
    assert.match(main, /bindTransitionNotices\(/u);
    assert.match(main, /bindNotifyButton\(/u);
    assert.match(main, /#announcer/u);
  });

  it('adds no runtime dependency for notifications', async () => {
    const pkg = JSON.parse(await read('package.json')) as { dependencies?: Record<string, string> };
    assert.deepEqual(pkg.dependencies ?? {}, {});
    const html = await read('apps/web/studio/index.html');
    assert.doesNotMatch(html, /https?:\/\//u);
  });
});
