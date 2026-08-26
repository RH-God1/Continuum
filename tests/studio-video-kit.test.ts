import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

const read = (path: string): Promise<string> =>
  readFile(new URL(`../${path}`, import.meta.url), 'utf8');

describe('Studio identity assets', () => {
  it('ships one two-node thread mark and an exact Continuum wordmark', async () => {
    const [mark, wordmark, shell] = await Promise.all([
      read('apps/web/studio/assets/continuum-mark.svg'),
      read('apps/web/studio/assets/continuum-wordmark.svg'),
      read('apps/web/studio/index.html'),
    ]);
    assert.match(mark, /viewBox="0 0 40 40"/u);
    assert.equal((mark.match(/<circle\b/gu) ?? []).length, 2);
    assert.equal((mark.match(/<path\b/gu) ?? []).length, 1);
    assert.match(mark, /stroke-width="2"/u);
    assert.match(wordmark, />Continuum</u);
    assert.match(wordmark, /font-weight="600"/u);
    assert.match(shell, /M8 28 C14 28 15 12 22 12 S27 20 32 20/u);
  });

  it('ships exact 1920 by 1080 light and dark cover sources', async () => {
    for (const variant of ['light', 'dark']) {
      const cover = await read(`docs/review-20260827/cover-${variant}.svg`);
      const png = await readFile(
        new URL(
          `../docs/review-20260827/cover-${variant}.png`,
          import.meta.url,
        ),
      );
      assert.match(cover, /width="1920"/u);
      assert.match(cover, /height="1080"/u);
      assert.match(cover, /viewBox="0 0 1920 1080"/u);
      assert.match(cover, />Memory the Mind is not allowed to own\.</u);
      assert.equal(png.readUInt32BE(16), 1920);
      assert.equal(png.readUInt32BE(20), 1080);
    }
  });
});

describe('Studio bilingual video kit', () => {
  it('provides one 105-second story in English and native zh-Hans', async () => {
    const [english, chinese] = await Promise.all([
      read('docs/video-kit-20260827/script-en.md'),
      read('docs/video-kit-20260827/script-zh-Hans.md'),
    ]);
    for (const script of [english, chinese]) {
      assert.match(script, /00:00[\s\S]*01:45/u);
      assert.match(script, /Deterministic engine|\u786e\u5b9a\u6027\u5f15\u64ce/u);
      assert.match(script, /Sent once|\u53ea\u53d1\u9001\u4e00\u6b21/u);
    }
    assert.match(
      english,
      /Continuum derives when the next task becomes eligible and prepares it autonomously; the Mind drafts; you confirm anything that leaves\./u,
    );
    assert.match(chinese, /Continuum \u81ea\u4e3b\u63a8\u5bfc\u4e0b\u4e00\u9879\u4efb\u52a1\u4f55\u65f6\u53d6\u5f97\u8d44\u683c/u);
  });

  it('keeps both subtitle tracks within the 105-second runtime', async () => {
    for (const locale of ['en', 'zh-Hans']) {
      const srt = await read(
        `docs/video-kit-20260827/continuum-studio-${locale}.srt`,
      );
      assert.match(srt, /00:00:00,000 --> 00:00:05,000/u);
      assert.match(srt, /00:01:40,000 --> 00:01:45,000/u);
      assert.equal(srt.includes('00:01:46'), false);
    }
  });

  it('provides a non-overwriting ffmpeg assembly scaffold', async () => {
    const scaffold = await read('docs/video-kit-20260827/render-video.sh');
    assert.match(scaffold, /command -v ffmpeg/u);
    assert.match(scaffold, /ffmpeg -n/u);
    assert.match(scaffold, /cover-\$\{theme\}\.png/u);
    assert.match(scaffold, /continuum-studio-\$\{locale\}\.srt/u);
    assert.equal(scaffold.includes('rm '), false);
  });
});
