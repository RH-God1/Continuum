import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import {
  interpolate,
  resolveLocale,
} from '../apps/web/studio/js/i18n.js';
import {
  proofValue,
  redactText,
  redactValue,
} from '../apps/web/studio/js/redact.js';
import { createStore } from '../apps/web/studio/js/store.js';
import {
  BACKEND_STATES,
  stateDisplay,
} from '../apps/web/studio/js/domain/state-display.js';
import {
  allValidatorsPass,
  failedValidators,
} from '../apps/web/studio/js/domain/platform-validators.js';
import {
  buildTimelineModel,
} from '../apps/web/studio/js/domain/timeline-model.js';

const readLocale = async (name: string): Promise<Record<string, string>> =>
  JSON.parse(
    await readFile(
      new URL(`../apps/web/studio/i18n/${name}.json`, import.meta.url),
      'utf8',
    ),
  ) as Record<string, string>;

describe('Studio locale foundation', () => {
  it('keeps English and Simplified Chinese keys exactly equal', async () => {
    const [en, zh] = await Promise.all([
      readLocale('en'),
      readLocale('zh-Hans'),
    ]);
    assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
    assert.ok(Object.keys(en).length >= 100);
    for (const [key, value] of Object.entries(zh)) {
      assert.ok(value.trim().length > 0, `${key} has empty zh-Hans copy`);
    }
  });

  it('selects zh-Hans only for zh browser locales and interpolates complete sentences', () => {
    assert.equal(resolveLocale('zh-TW'), 'zh-Hans');
    assert.equal(resolveLocale('zh-CN'), 'zh-Hans');
    assert.equal(resolveLocale('en-GB'), 'en');
    assert.equal(resolveLocale(undefined), 'en');
    assert.equal(
      interpolate('Waiting since {time}.', { time: '14:02' }),
      'Waiting since 14:02.',
    );
    assert.throws(
      () => interpolate('Missing {value}.', {}),
      /Missing i18n parameter: value/u,
    );
  });
});

describe('Studio display safety boundary', () => {
  it('removes private identifiers, local paths, and balance-like decimals from primary text', () => {
    const input =
      'wsp_123 usr_456 ctm-secret scr_789 acn_012 /Users/r/private 8.24701670';
    const output = redactText(input);
    for (const forbidden of [
      'wsp_',
      'usr_',
      'ctm-',
      'scr_',
      'acn_',
      '/Users/',
      '8.24701670',
    ]) {
      assert.equal(output.includes(forbidden), false, forbidden);
    }
  });

  it('redacts nested amount fields without mutating its input', () => {
    const input = {
      title: 'Safe title',
      creditsMinted: 7.25,
      nested: { workspaceId: 'wsp_private', note: 'Visible' },
    };
    const output = redactValue(input) as Record<string, unknown>;
    assert.equal(input.creditsMinted, 7.25);
    assert.equal(output['creditsMinted'], '[protected amount]');
    assert.equal(
      (output['nested'] as Record<string, unknown>)['workspaceId'],
      '[protected identifier]',
    );
  });

  it('offers truncated proof text and a deliberate full copy value', () => {
    const proof = proofValue('sha256:0123456789abcdef0123456789abcdef');
    assert.equal(proof.visible.includes('0123456789abcdef0123456789abcdef'), false);
    assert.equal(proof.copy, 'sha256:0123456789abcdef0123456789abcdef');
  });
});

describe('Studio state and store foundation', () => {
  it('maps every declared backend state to localized narrative metadata', () => {
    assert.ok(BACKEND_STATES.length >= 15);
    for (const state of BACKEND_STATES) {
      const display = stateDisplay(state);
      assert.match(display.labelKey, /^state\./u);
      assert.match(display.narrativeKey, /^narrative\./u);
      assert.ok(['waiting', 'recovering', 'settled', 'refused', 'neutral'].includes(display.hue));
    }
    assert.equal(
      stateDisplay('completion_unknown').narrativeKey,
      'narrative.waitingHistory',
    );
    assert.equal(stateDisplay('unrecognized').hue, 'neutral');
  });

  it('owns one immutable state tree and notifies subscribers exactly once per change', () => {
    const store = createStore({ route: 'today', count: 0 });
    const seen: number[] = [];
    const unsubscribe = store.subscribe((state) => seen.push(state.count));
    store.setState((state) => ({ ...state, count: state.count + 1 }));
    assert.equal(store.getState().count, 1);
    assert.equal(Object.isFrozen(store.getState()), true);
    assert.deepEqual(seen, [1]);
    unsubscribe();
    store.setState({ count: 2 });
    assert.deepEqual(seen, [1]);
  });

  it('lets the client summarize server rows without re-validating platform rules', () => {
    const rows = [
      { id: 'one', ok: true, detail: 'Bound by server.' },
      { id: 'two', ok: false, detail: 'Rejected by server.' },
    ];
    assert.equal(allValidatorsPass(rows), false);
    assert.deepEqual(failedValidators(rows), [rows[1]]);
  });

  it('turns an unresolved backend token into a supervised human timeline', () => {
    const model = buildTimelineModel(
      {
        state: 'completion_unknown',
        confirmedAt: '2026-08-27T02:00:00.000Z',
        latestAt: '2026-08-27T02:00:02.000Z',
        recovered: false,
      },
      '2026-08-27T02:01:02.000Z',
    );
    assert.deepEqual(
      model.steps.map(({ id, phase }) => [id, phase]),
      [
        ['prepared', 'complete'],
        ['confirmed', 'complete'],
        ['sent', 'complete'],
        ['waiting', 'current'],
        ['recovering', 'upcoming'],
        ['settled', 'upcoming'],
      ],
    );
    assert.equal(model.steps[3]?.narrativeKey, 'narrative.waitingHistory');
    assert.equal(model.steps[3]?.elapsedMs, 60_000);
    assert.equal(model.steps[3]?.pulse, true);
    assert.deepEqual(model.threadEdges, [
      ['prepared', 'confirmed'],
      ['confirmed', 'sent'],
      ['sent', 'waiting'],
    ]);
  });

  it('shows recovery only when the durable projection proves that edge', () => {
    const model = buildTimelineModel(
      {
        state: 'settled_succeeded',
        confirmedAt: '2026-08-27T02:00:00.000Z',
        latestAt: '2026-08-27T02:00:06.000Z',
        recovered: true,
      },
      '2026-08-27T02:00:10.000Z',
    );
    assert.equal(model.steps[4]?.phase, 'complete');
    assert.equal(model.steps[5]?.phase, 'current');
    assert.deepEqual(model.threadEdges.at(-1), ['recovering', 'settled']);
  });
});
