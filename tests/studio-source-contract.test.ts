import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

const root = resolve('apps/web/studio');

const filesUnder = async (directory: string): Promise<string[]> => {
  const output: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) output.push(...(await filesUnder(path)));
    else if (entry.isFile()) output.push(path);
  }
  return output.sort();
};

describe('Studio static source contract', () => {
  it('contains the complete no-framework foundation map', async () => {
    const requiredPaths = [
      'index.html',
      'styles/tokens.css',
      'styles/base.css',
      'styles/components.css',
      'js/main.js',
      'js/api.js',
      'js/redact.js',
      'js/store.js',
      'js/i18n.js',
      'js/format.js',
    ];
    const actual = new Set(
      (await filesUnder(root)).map((path) => relative(root, path)),
    );
    for (const path of requiredPaths) assert.ok(actual.has(path), path);
  });

  it('pins the exact owner-approved light and dark design tokens', async () => {
    const css = await readFile(join(root, 'styles/tokens.css'), 'utf8');
    for (const token of [
      '--bg: #fafaf8',
      '--surface: #ffffff',
      '--ink: #20201e',
      '--ink2: #6e6e68',
      '--thread: #5b5bd6',
      '--bg: #161615',
      '--surface: #1e1e1c',
      '--ink: #ececea',
      '--ink2: #a3a39c',
      '--thread: #8a8af0',
      '--content-max: 840px',
      '--reading-max: 720px',
    ]) {
      assert.ok(css.toLowerCase().includes(token), token);
    }
  });

  it('starts from semantic landmarks and a native module entry', async () => {
    const html = await readFile(join(root, 'index.html'), 'utf8');
    assert.match(html, /<a[^>]+class="skip-link"/u);
    assert.match(html, /<nav[^>]+aria-label/u);
    assert.match(html, /<main[^>]+id="studio-main"/u);
    assert.match(html, /<script type="module" src="\.\/js\/main\.js"><\/script>/u);
    assert.doesNotMatch(html, /https?:\/\//u);
  });

  it('keeps every authored Studio file within 300 lines', async () => {
    for (const path of await filesUnder(root)) {
      const metadata = await stat(path);
      assert.ok(metadata.size > 0, `${relative(root, path)} is empty`);
      const lines = (await readFile(path, 'utf8')).split('\n').length;
      assert.ok(lines <= 300, `${relative(root, path)} has ${String(lines)} lines`);
    }
  });

  it('never injects server strings through innerHTML', async () => {
    for (const path of await filesUnder(join(root, 'js'))) {
      if (extname(path) !== '.js') continue;
      const source = await readFile(path, 'utf8');
      assert.doesNotMatch(source, /\.innerHTML\s*=/u, relative(root, path));
      assert.doesNotMatch(source, /insertAdjacentHTML/u, relative(root, path));
    }
  });

  it('parses every browser module before runtime', async () => {
    for (const path of await filesUnder(join(root, 'js'))) {
      if (extname(path) !== '.js') continue;
      const checked = spawnSync(process.execPath, ['--check', path], {
        encoding: 'utf8',
      });
      assert.equal(
        checked.status,
        0,
        `${relative(root, path)}: ${checked.stderr}`,
      );
    }
  });

  it('keeps browser platform validators presentation-only', async () => {
    const source = await readFile(
      join(root, 'js/domain/platform-validators.js'),
      'utf8',
    );
    assert.doesNotMatch(source, /1,?300|280|hashtag|clickbait|engagement/iu);
  });

  it('keeps view copy in locale files and backend vocabulary below the proof layer', async () => {
    for (const directory of ['components', 'views']) {
      for (const path of await filesUnder(join(root, 'js', directory))) {
        const source = await readFile(path, 'utf8');
        assert.doesNotMatch(
          source,
          /text:\s*['"](?!✓|✗)/u,
          relative(root, path),
        );
        assert.doesNotMatch(
          source,
          /COMPLETION_UNKNOWN|completion_unknown|cns_|dlg_|prp_|wsp_|usr_|acn_/u,
          relative(root, path),
        );
      }
    }
  });
});
