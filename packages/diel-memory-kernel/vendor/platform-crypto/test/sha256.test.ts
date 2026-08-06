import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { sha256Utf8 } from '../src/index.js';

describe('portable SHA-256', () => {
  const vectors = [
    '',
    'abc',
    'Diel · 昼夜',
    'a'.repeat(63),
    'a'.repeat(64),
    'a'.repeat(65),
    'brain-🧠-local',
  ];

  it.each(vectors)('matches the Node reference for %j', (value) => {
    const expected = createHash('sha256').update(value, 'utf8').digest('hex');
    expect(sha256Utf8(value)).toBe(expected);
  });

  it('matches the published SHA-256 abc vector', () => {
    expect(sha256Utf8('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
