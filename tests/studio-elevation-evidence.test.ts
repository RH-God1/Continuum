/**
 * Phase E evidence gate: `docs/elevation-20260827/screens/` must hold a real,
 * complete browser QA run — every requested cell captured as a non-empty PNG,
 * every journey passing, zero axe serious/critical, zero leaks, zero overflow.
 * The ledger is written only by `scripts/studio-browser-qa.ts`; this test
 * refuses a partial or invented run instead of letting docs outrun evidence.
 */
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { describe, it } from 'node:test';

const root = new URL('../docs/elevation-20260827/screens/', import.meta.url);

interface Cell {
  readonly screen: string;
  readonly theme: string;
  readonly locale: string;
  readonly width: number;
  readonly file: string | null;
  readonly captured: boolean;
  readonly overflow: boolean | null;
  readonly leaks: readonly string[];
  readonly axe: { readonly serious: number; readonly critical: number } | null;
}
interface Ledger {
  readonly meta: { readonly protocol: string; readonly base: string; readonly studioMode: string; readonly axe: string; readonly failure: string | null };
  readonly journeys: readonly { readonly id: string; readonly status: string; readonly screenshots: readonly string[] }[];
  readonly cells: readonly Cell[];
}

const ledger = JSON.parse(await readFile(new URL('qa-ledger.json', root), 'utf8')) as Ledger;

describe('Elevation browser QA evidence (docs/elevation-20260827/screens)', () => {
  it('comes from the harness against the stub lane and did not abort', () => {
    assert.equal(ledger.meta.protocol, 'continuum.studio-browser-qa.v1');
    assert.match(ledger.meta.base, /^http:\/\/127\.0\.0\.1:\d+$/u);
    assert.equal(ledger.meta.studioMode, 'demo');
    assert.equal(ledger.meta.failure, null);
    assert.notEqual(ledger.meta.axe, 'not run');
  });

  it('covers the full 64-cell matrix with real PNG captures', async () => {
    const expected = new Set<string>();
    for (const screen of ['today', 'working', 'airlock', 'preflight', 'memory', 'result', 'proof', 'help']) {
      for (const theme of ['light', 'dark']) {
        for (const locale of ['en', 'zh-Hans']) {
          for (const width of [1280, 390]) expected.add(`${screen}--${theme}-${locale}-${String(width)}.png`);
        }
      }
    }
    assert.equal(ledger.cells.length, 64);
    for (const cell of ledger.cells) {
      assert.equal(cell.captured, true, `${cell.screen} ${cell.theme} ${cell.locale} ${String(cell.width)} not captured`);
      assert.ok(cell.file !== null && expected.has(cell.file), String(cell.file));
      expected.delete(cell.file);
      const png = await readFile(new URL(cell.file, root));
      assert.ok(png.length > 1_000, `${cell.file} is too small to be a capture`);
      assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${cell.file} is not a PNG`);
    }
    assert.deepEqual([...expected], [], 'every requested cell present exactly once');
  });

  it('records zero axe serious/critical, zero leaks and zero horizontal overflow on every cell', () => {
    for (const cell of ledger.cells) {
      assert.ok(cell.axe !== null, `${String(cell.file)} axe not run`);
      assert.equal(cell.axe.serious + cell.axe.critical, 0, `${String(cell.file)} axe`);
      assert.deepEqual(cell.leaks, [], `${String(cell.file)} leaks`);
      assert.equal(cell.overflow, false, `${String(cell.file)} overflow`);
    }
  });

  it('passes every journey J1–J16 with the screenshots it names on disk', async () => {
    assert.deepEqual(
      ledger.journeys.map(({ id }) => id),
      ['J1', 'J12', 'J13', 'J16', 'J2', 'J3', 'J4', 'J5', 'J6', 'J15', 'J14', 'J7', 'J8', 'J9', 'J10', 'J11'],
    );
    for (const journey of ledger.journeys) {
      assert.equal(journey.status, 'PASS', journey.id);
      for (const file of journey.screenshots) {
        const info = await stat(new URL(file, root));
        assert.ok(info.size > 1_000, `${journey.id} ${file}`);
      }
    }
  });

  it('accounts for every cell in the contact sheet without a placeholder image', async () => {
    const html = await readFile(new URL('index.html', root), 'utf8');
    assert.equal((html.match(/data-cell=/gu) ?? []).length, 64);
    assert.equal((html.match(/class="not-captured"/gu) ?? []).length, 0);
    assert.doesNotMatch(html, /placeholder|data:image/iu);
  });
});
