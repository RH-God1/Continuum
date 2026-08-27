import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

const source = (path: string): Promise<string> =>
  readFile(new URL(`../apps/web/studio/js/${path}`, import.meta.url), 'utf8');

describe('Studio consequential interaction contract', () => {
  it('traps focus, closes on Escape, and marks sheets modal', async () => {
    const sheet = await source('components/sheet.js');
    assert.match(sheet, /aria-modal/u);
    assert.match(sheet, /event\.key === 'Escape'/u);
    assert.match(sheet, /event\.key (?:===|!==) 'Tab'/u);
    assert.match(sheet, /initialFocus\.focus/u);
  });

  it('allows airlock confirmation only by click or Command-Enter', async () => {
    const airlock = await source('views/airlock.js');
    assert.match(airlock, /event\.metaKey/u);
    assert.match(airlock, /event\.key === 'Enter'/u);
    assert.match(airlock, /event\.preventDefault/u);
    assert.match(airlock, /allValidatorsPass/u);
  });

  it('keeps Today curated and draws lineage only from predecessor data', async () => {
    const [today, card] = await Promise.all([
      source('views/today.js'),
      source('components/card.js'),
    ]);
    // Phase G2 · T1: attention budget of three; pending confirmations fold into one card.
    assert.match(today, /const BUDGET = 3/u);
    assert.match(today, /items\.slice\(0, BUDGET\)/u);
    assert.match(today, /pending-card/u);
    assert.match(today, /stateDisplay/u);
    assert.match(today, /predecessor:/u);
    assert.match(card, /kind: 'primary'/u);
  });

  it('keeps proof one layer down and Help to exactly five answers', async () => {
    const [proof, help] = await Promise.all([
      source('views/proof.js'),
      source('views/help.js'),
    ]);
    assert.match(proof, /\['receipt', 'journal', 'anchor', 'raw'\]/u);
    assert.match(proof, /kind: 'drawer'/u);
    assert.match(help, /\['demo', 'confirm', 'waiting', 'memory', 'proof'\]/u);
  });

  it('renders Credits as a true five-node lineage instead of a second dashboard', async () => {
    const result = await source('views/result.js');
    assert.match(result, /\['source', 'memories', 'draft', 'confirm', 'receiptNode'\]/u);
    assert.match(result, /data-lineage/u);
    assert.match(result, /result\.asSent/u);
  });
});
