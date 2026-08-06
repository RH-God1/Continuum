import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { sha256Utf8 } from '../src/index.js';

function nodeSha256Utf8(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function deterministicCorpus(): readonly string[] {
  const blockBoundaries = [55, 56, 57, 63, 64, 65, 127, 128, 129];
  const boundaryValues = blockBoundaries.flatMap((length) => [
    'a'.repeat(length),
    '昼夜'.repeat(length),
    '🧠'.repeat(length),
  ]);

  return [
    '',
    '\0',
    '\n\r\t',
    'Continuum',
    'Diel · 昼夜',
    'e\u0301',
    'é',
    '🌍🧠🚀',
    'A\0B\nC',
    ...boundaryValues,
  ];
}

describe('Continuum SHA-256 export seam', () => {
  it('matches Node crypto for a deterministic UTF-8 and block-boundary corpus', () => {
    for (const value of deterministicCorpus()) {
      expect(sha256Utf8(value)).toBe(nodeSha256Utf8(value));
    }
  });

  it('returns a stable lowercase 256-bit hexadecimal digest', () => {
    const value = 'Continuum · 连续性 🧠';
    const first = sha256Utf8(value);
    const second = sha256Utf8(value);

    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('does not collapse canonically equivalent but byte-distinct input', () => {
    expect(sha256Utf8('é')).not.toBe(sha256Utf8('e\u0301'));
  });
});
