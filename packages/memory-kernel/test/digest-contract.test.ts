import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  assertPlainJsonData,
  canonicalJson,
  cloneAndFreezeJson,
  deepFreeze,
  sha256CanonicalJson,
  sha256Utf8,
} from '../src/index.js';

const nodeCanonicalDigest = (value: unknown): string =>
  `sha256:${createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex')}`;

describe('strict JSON guard', () => {
  it('accepts plain JSON values', () => {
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
      expect(assertPlainJsonData(value)).toBe(true);
    }
  });

  it('rejects non-JSON and hostile object shapes without running accessors', () => {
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
    const hiddenNumericArrayProperty: unknown[] = [];
    Object.defineProperty(hiddenNumericArrayProperty, '4294967295', {
      enumerable: true,
      value: 'not-an-array-index',
    });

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
      hiddenNumericArrayProperty,
      Object.create({ inherited: true }) as unknown,
    ];

    for (const value of corpus) {
      expect(() => assertPlainJsonData(value)).toThrow(/plain JSON data/u);
    }
    expect(getterInvoked).toBe(false);
  });

  it('deep-freezes cloned values through every nesting level', () => {
    const adapted = cloneAndFreezeJson({ nested: [{ value: 1 }] });
    expect(Object.isFrozen(adapted)).toBe(true);
    expect(Object.isFrozen(adapted.nested)).toBe(true);
    expect(Object.isFrozen(adapted.nested[0])).toBe(true);
  });

  it('rejects excessive nesting before recursive canonical emission can exhaust the stack', () => {
    let nested: Record<string, unknown> = { leaf: true };
    for (let depth = 0; depth < 300; depth += 1) nested = { nested };
    expect(() => canonicalJson(nested)).toThrow(/maximum depth/u);
  });

  it('rejects unpaired UTF-16 surrogates on canonical and direct-text hash paths', () => {
    const illFormed = 'a\uD83Db';
    expect(illFormed.isWellFormed()).toBe(false);
    expect(() => canonicalJson({ text: illFormed })).toThrow(
      /unpaired UTF-16 surrogate/u,
    );
    expect(() => sha256Utf8(illFormed)).toThrow(/ill-formed UTF-16/u);
  });

  it('deep-freezes cyclic and very deep runtime objects without recursion', () => {
    const cycle: { next?: unknown } = {};
    cycle.next = cycle;
    expect(deepFreeze(cycle)).toBe(cycle);
    expect(Object.isFrozen(cycle)).toBe(true);

    let root: { next?: unknown } = {};
    let cursor = root;
    for (let depth = 0; depth < 20_000; depth += 1) {
      const next: { next?: unknown } = {};
      cursor.next = next;
      cursor = next;
    }
    expect(deepFreeze(root)).toBe(root);
    expect(Object.isFrozen(root)).toBe(true);
    expect(Object.isFrozen(cursor)).toBe(true);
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
      '{"A":1,"Z":2,"a":3,"e\u0301":4,"nested":{"a":false,"z":true},"é":5,"𐀀":6,"💡":7}',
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
