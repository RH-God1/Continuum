import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

const read = (path: string): Promise<string> =>
  readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const channel = (value: number): number => {
  const normalized = value / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string): number => {
  const value = hex.replace('#', '');
  const red = channel(Number.parseInt(value.slice(0, 2), 16));
  const green = channel(Number.parseInt(value.slice(2, 4), 16));
  const blue = channel(Number.parseInt(value.slice(4, 6), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const contrast = (foreground: string, background: string): number => {
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  return (
    (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
    (Math.min(foregroundLuminance, backgroundLuminance) + 0.05)
  );
};

const blend = (foreground: string, background: string, alpha: number): string => {
  const parts = [0, 2, 4].map((offset) => {
    const foregroundPart = Number.parseInt(
      foreground.replace('#', '').slice(offset, offset + 2),
      16,
    );
    const backgroundPart = Number.parseInt(
      background.replace('#', '').slice(offset, offset + 2),
      16,
    );
    return Math.round(foregroundPart * alpha + backgroundPart * (1 - alpha))
      .toString(16)
      .padStart(2, '0');
  });
  return `#${parts.join('')}`;
};

const token = (css: string, scope: 'light' | 'dark', name: string): string => {
  const source =
    scope === 'light'
      ? css.slice(0, css.indexOf(':root[data-theme="dark"]'))
      : css.slice(css.indexOf(':root[data-theme="dark"]'));
  const match = source.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'u'));
  const value = match?.[1];
  assert.ok(value, `missing ${scope} --${name}`);
  return value;
};

describe('Studio measurable color contrast', () => {
  it('keeps body, secondary, and primary-button text at 4.5 to 1', async () => {
    const css = await read('apps/web/studio/styles/tokens.css');
    for (const scope of ['light', 'dark'] as const) {
      const backgrounds = [token(css, scope, 'bg'), token(css, scope, 'surface')];
      for (const foreground of [
        token(css, scope, 'ink'),
        token(css, scope, 'ink2'),
      ]) {
        for (const background of backgrounds) {
          assert.ok(
            contrast(foreground, background) >= 4.5,
            `${scope} ${foreground} on ${background}`,
          );
        }
      }
      const buttonContrast = contrast(
        token(css, scope, 'thread-ink'),
        token(css, scope, 'thread'),
      );
      assert.ok(buttonContrast >= 4.5, `${scope} primary button contrast`);
    }
  });

  it('keeps 12px chip text at 4.5 to 1 on its tint and live-strip prose in the body-safe ink', async () => {
    const [tokens, components] = await Promise.all([
      read('apps/web/studio/styles/tokens.css'),
      read('apps/web/studio/styles/components.css'),
    ]);
    for (const scope of ['light', 'dark'] as const) {
      // Chips are 12px text, so WCAG AA needs 4.5:1 — measured on the 12%
      // tint over both grounds a chip can sit on (2026-08-27 axe finding:
      // the light settled chip measured 4.33:1 on a card).
      for (const ground of [token(tokens, scope, 'surface'), token(tokens, scope, 'bg')]) {
        for (const name of ['waiting', 'recovering', 'settled', 'refused']) {
          const foreground = token(tokens, scope, name);
          assert.ok(
            contrast(foreground, blend(foreground, ground, 0.12)) >= 4.5,
            `${scope} ${name} chip contrast on ${ground}`,
          );
        }
      }
    }
    assert.match(
      components,
      /\.mode-strip\[data-mode="live"\]\s*\{[^}]*background: var\(--waiting-tint\);[^}]*color: var\(--ink\);[^}]*\}/u,
    );
  });
});

describe('Studio contrast on tinted grounds and keyboard-reachable scroll regions', () => {
  it('keeps secondary ink at 4.5 to 1 on the line tint (mode strip, segmented nav, neutral chips)', async () => {
    const tokens = await read('apps/web/studio/styles/tokens.css');
    for (const scope of ['light', 'dark'] as const) {
      const source =
        scope === 'light'
          ? tokens.slice(0, tokens.indexOf(':root[data-theme="dark"]'))
          : tokens.slice(tokens.indexOf(':root[data-theme="dark"]'));
      const tint = /--line-tint:\s*rgba\((\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\)/u.exec(source);
      assert.ok(tint, `${scope} --line-tint`);
      const tintHex = `#${[tint[1], tint[2], tint[3]]
        .map((part) => Number(part).toString(16).padStart(2, '0'))
        .join('')}`;
      const alpha = Number(tint[4]);
      for (const ground of ['bg', 'surface'] as const) {
        const blended = blend(tintHex, token(tokens, scope, ground), alpha);
        assert.ok(
          contrast(token(tokens, scope, 'ink2'), blended) >= 4.5,
          `${scope} ink2 on line-tint over ${ground} (${blended})`,
        );
      }
    }
  });

  it('never dims timeline text through opacity and keeps verbatim scroll regions focusable', async () => {
    const [screens, airlock, result, proof] = await Promise.all([
      read('apps/web/studio/styles/screens.css'),
      read('apps/web/studio/js/views/airlock.js'),
      read('apps/web/studio/js/views/result.js'),
      read('apps/web/studio/js/views/proof.js'),
    ]);
    const upcoming = /\.timeline__step\[data-phase="upcoming"\]\s*\{[^}]*\}/u.exec(screens);
    assert.equal(upcoming === null || !/opacity/u.test(upcoming[0]), true, 'upcoming step uses opacity');
    for (const [name, source] of [['airlock', airlock], ['result', result], ['proof', proof]] as const) {
      assert.match(source, /tabIndex: 0/u, `${name} scroll region focusable`);
      assert.match(source, /role: 'region'/u, `${name} scroll region labelled`);
    }
  });
});

describe('Studio reduced-motion and keyboard baseline', () => {
  it('turns all motion off and retains the specified focus ring', async () => {
    const base = await read('apps/web/studio/styles/base.css');
    assert.match(base, /:focus-visible\s*\{[\s\S]*outline: 2px solid var\(--thread\)/u);
    const reduced = base.slice(base.indexOf('@media (prefers-reduced-motion: reduce)'));
    assert.match(reduced, /animation: none !important/u);
    assert.match(reduced, /transition: none !important/u);
    assert.equal(reduced.includes('scroll-behavior: smooth'), false);
  });

  it('keeps mobile controls at least 44px and exposes polite live regions', async () => {
    const [components, shell, main] = await Promise.all([
      read('apps/web/studio/styles/components.css'),
      read('apps/web/studio/index.html'),
      read('apps/web/studio/js/main.js'),
    ]);
    const narrow = components.slice(components.indexOf('@media (max-width: 900px)'));
    assert.match(narrow, /min-width: 44px/u);
    assert.match(narrow, /min-height: 44px/u);
    assert.match(shell, /id="studio-main"[^>]*aria-live="polite"/u);
    assert.match(shell, /id="announcer"[^>]*aria-live="polite"/u);
    assert.match(
      main,
      /window\.setInterval\([\s\S]*?renderView\(studioStore\.getState\(\)\);[\s\S]*?\}, 500\);/u,
    );
  });
});

describe('Studio visual review accountability', () => {
  it('accounts for every requested screenshot cell without inventing captures', async () => {
    const index = await read('docs/review-20260827/index.html');
    assert.equal((index.match(/data-screen=/gu) ?? []).length, 8);
    assert.equal((index.match(/data-variant=/gu) ?? []).length, 8);
    assert.equal((index.match(/class="not-captured"/gu) ?? []).length, 64);
    assert.match(index, /ERR_BLOCKED_BY_CLIENT/u);
    assert.match(index, /cover-light\.png/u);
    assert.match(index, /cover-dark\.png/u);
  });
});
