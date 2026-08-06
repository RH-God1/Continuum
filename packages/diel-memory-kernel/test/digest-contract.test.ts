import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  assertPlainJsonData as extractedAssertPlainJsonData,
  deepFreeze as extractedDeepFreeze,
} from '../vendor/brain-kernel-local/src/digest.js';
import {
  assertPlainJsonData,
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
} from '../src/index.js';

const nodeCanonicalDigest = (value: unknown): string =>
  `sha256:${createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex')}`;

describe('strict JSON extraction adapter', () => {
  it('preserves Diel acceptance for plain JSON values', () => {
    const corpus = [
      null,
      true,
      false,
      0,
      -0,
      1.25,
      'Continuum · 连续性',
      [],
      [1, 'two', null, { nested: true }],
      {},
      Object.assign(Object.create(null) as Record<string, unknown>, {
        source: 'meeting',
      }),
    ];

    for (const value of corpus) {
      expect(extractedAssertPlainJsonData(value)).toBe(true);
      expect(assertPlainJsonData(value)).toBe(true);
    }
  });

  it('preserves Diel rejection for non-JSON and hostile object shapes', () => {
    const cycle: Record<string, unknown> = {};
    cycle['self'] = cycle;
    const sparse = [1, 2];
    delete sparse[0];
    const accessor: Record<string, unknown> = {};
    let getterInvoked = false;
    Object.defineProperty(accessor, 'secret', {
      enumerable: true,
      get: () => {
        getterInvoked = true;
        return 'must not run';
      },
    });
    const symbolKey = { valid: true } as Record<PropertyKey, unknown>;
    symbolKey[Symbol('hidden')] = 'value';
    const customArray = [1] as unknown[] & { extra?: number };
    customArray.extra = 2;

    const corpus: readonly unknown[] = [
      undefined,
      1n,
      Symbol('value'),
      () => 'value',
      Number.NaN,
      Number.POSITIVE_INFINITY,
      new Date('2026-08-05T00:00:00.000Z'),
      cycle,
      sparse,
      accessor,
      symbolKey,
      customArray,
      Object.create({ inherited: true }) as unknown,
    ];

    for (const value of corpus) {
      expect(() => extractedAssertPlainJsonData(value)).toThrow(
        /plain JSON data/u,
      );
      expect(() => assertPlainJsonData(value)).toThrow(/plain JSON data/u);
    }
    expect(getterInvoked).toBe(false);
  });

  it('keeps the extracted and adapted deep-freeze behavior aligned', () => {
    const extracted = extractedDeepFreeze({ nested: [{ value: 1 }] });
    const adapted = cloneAndFreezeJson({ nested: [{ value: 1 }] });

    expect(Object.isFrozen(extracted)).toBe(true);
    expect(Object.isFrozen(extracted.nested)).toBe(true);
    expect(Object.isFrozen(extracted.nested[0])).toBe(true);
    expect(Object.isFrozen(adapted)).toBe(true);
    expect(Object.isFrozen(adapted.nested)).toBe(true);
    expect(Object.isFrozen(adapted.nested[0])).toBe(true);
  });
});

describe('host-independent canonical JSON', () => {
  it('sorts recursively by UTF-16 code units without locale or ICU rules', () => {
    const value = {
      '💡': 7,
      é: 5,
      a: 3,
      '𐀀': 6,
      Z: 2,
      'e\u0301': 4,
      A: 1,
      nested: { z: true, a: false },
    };

    expect(canonicalJson(value)).toBe(
      '{"A":1,"Z":2,"a":3,"é":4,"nested":{"a":false,"z":true},"é":5,"𐀀":6,"💡":7}',
    );
  });

  it('is independent of insertion order across a deterministic permutation corpus', () => {
    const entries = [
      ['constraint', 'no full-frame neon'],
      ['decision', 'warm analogue film'],
      ['理由', 'preserve human texture'],
      ['é', 'precomposed'],
      ['e\u0301', 'combining'],
    ] as const;
    const baseline = canonicalJson(Object.fromEntries(entries));

    for (let shift = 0; shift < entries.length; shift += 1) {
      const rotated = [
        ...entries.slice(shift),
        ...entries.slice(0, shift),
      ].reverse();
      expect(canonicalJson(Object.fromEntries(rotated))).toBe(baseline);
    }
  });

  it('matches Node SHA-256 over the exact canonical UTF-8 bytes', () => {
    const value = {
      source: { quote: '我们决定采用暖色模拟胶片质感', offset: 0 },
      status: 'pending_review',
      version: 1,
    };

    expect(sha256CanonicalJson(value)).toBe(nodeCanonicalDigest(value));
    expect(sha256CanonicalJson(value)).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });

  it('does not collapse canonically equivalent but byte-distinct strings', () => {
    expect(sha256CanonicalJson({ key: 'é' })).not.toBe(
      sha256CanonicalJson({ key: 'e\u0301' }),
    );
  });
});
