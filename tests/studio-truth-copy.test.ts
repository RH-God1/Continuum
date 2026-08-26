/**
 * Studio J1 truth-pass guard: public copy must describe only the verified
 * creator canary and the owner-approved autonomy boundary. Moon-owned rule
 * signatures remain untouched.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

const canonicalAutonomy =
  'Continuum derives when the next task becomes eligible and prepares it autonomously; the Mind drafts; you confirm anything that leaves.';

const read = (path: string): Promise<string> =>
  readFile(new URL(`../${path}`, import.meta.url), 'utf8');

describe('Continuum Studio truth copy', () => {
  it('records the completed live creator canary without reviving the stale pending claim', async () => {
    const readme = await read('README.md');
    assert.doesNotMatch(
      readme,
      /live creation variant[^\n]+pending the owner-initiated canary/iu,
    );
    assert.match(
      readme,
      /2026-08-26[^\n]+two owner-confirmed sends[^\n]+settled/iu,
    );
  });

  it('uses the owner-approved autonomy sentence in current public submission copy', async () => {
    const [readme, staging] = await Promise.all([
      read('README.md'),
      read('docs/SUBMISSION_STAGING.md'),
    ]);
    assert.ok(readme.includes(canonicalAutonomy));
    assert.ok(staging.includes(canonicalAutonomy));
  });

  it('leaves all five Moon-owned JAM signature slots empty', async () => {
    const rules = await read('docs/JAM-RULES.md');
    const signatureTable = rules.slice(
      rules.indexOf('| field | value (Moon signs)'),
      rules.indexOf('\n\nSigning procedure:'),
    );
    assert.equal(
      [...signatureTable.matchAll(/`PENDING_MOON_SIGNATURE`/gu)].length,
      5,
    );
  });
});
