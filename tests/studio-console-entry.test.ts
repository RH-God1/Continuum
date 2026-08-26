import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

const html = await readFile(
  new URL('../apps/web/index.html', import.meta.url),
  'utf8',
);

describe('additive Studio entry from the frozen Console', () => {
  it('adds exactly one Studio entry while leaving the Console as the root page', () => {
    const entries = [...html.matchAll(/href="\/studio\/#today"/gu)];
    assert.equal(entries.length, 1);
    assert.match(html, /<title>Continuum Colophon/u);
  });

  it('persists the shared light or dark choice without making storage mandatory', () => {
    assert.match(
      html,
      /const PAGE_THEME_STORAGE_KEY = "continuum\.studio\.theme"/u,
    );
    assert.match(html, /localStorage\.getItem\(PAGE_THEME_STORAGE_KEY\)/u);
    assert.match(
      html,
      /localStorage\.setItem\(PAGE_THEME_STORAGE_KEY, PAGE_THEME\)/u,
    );
    assert.match(html, /catch \{/u);
  });
});

