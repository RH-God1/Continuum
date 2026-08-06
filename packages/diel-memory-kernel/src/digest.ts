/**
 * Continuum's deterministic adapter for Diel's strict JSON and digest
 * primitives. The untouched source is retained under vendor/; this adapter
 * deliberately replaces locale collation with host-independent UTF-16 code
 * unit ordering before any authoritative hash is calculated.
 */
import { sha256Utf8 } from '../vendor/platform-crypto/src/index.js';

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type Sha256Digest = `sha256:${string}`;

const jsonDataFailure = (path: string, detail: string): never => {
  throw new Error(`${path} is not plain JSON data: ${detail}`);
};

// Adapted from the byte-preserved Diel digest primitive. The rejection
// semantics stay intact; only canonical key ordering is changed below.
export const assertPlainJsonData = (
  value: unknown,
  path = '$',
  ancestors: Set<object> = new Set(),
): true => {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return true;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) jsonDataFailure(path, 'number is not finite');
    return true;
  }
  if (typeof value !== 'object') {
    return jsonDataFailure(path, `unsupported ${typeof value} value`);
  }
  if (ancestors.has(value)) jsonDataFailure(path, 'cycle detected');
  const nextAncestors = new Set(ancestors).add(value);
  const prototype = Object.getPrototypeOf(value);
  if (Array.isArray(value)) {
    if (prototype !== Array.prototype) {
      jsonDataFailure(path, 'custom array prototype');
    }
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Reflect.ownKeys(descriptors);
    if (
      keys.some(
        (key) =>
          typeof key === 'symbol' ||
          (key !== 'length' && !/^(?:0|[1-9][0-9]*)$/u.test(key)),
      )
    ) {
      jsonDataFailure(path, 'custom array property');
    }
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = descriptors[String(index)];
      if (
        descriptor === undefined ||
        descriptor.enumerable !== true ||
        !('value' in descriptor)
      ) {
        jsonDataFailure(
          `${path}[${String(index)}]`,
          'hole, accessor, or non-enumerable item',
        );
      }
      const dataDescriptor = descriptor as PropertyDescriptor & {
        value: unknown;
      };
      assertPlainJsonData(
        dataDescriptor.value,
        `${path}[${String(index)}]`,
        nextAncestors,
      );
    }
    return true;
  }
  if (prototype !== Object.prototype && prototype !== null) {
    jsonDataFailure(path, 'custom object prototype');
  }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const rawKey of Reflect.ownKeys(descriptors)) {
    if (typeof rawKey === 'symbol') jsonDataFailure(path, 'symbol key');
    const key = rawKey as string;
    const descriptor = descriptors[key];
    if (
      descriptor === undefined ||
      descriptor.enumerable !== true ||
      !('value' in descriptor)
    ) {
      jsonDataFailure(`${path}.${key}`, 'accessor or non-enumerable property');
    }
    const dataDescriptor = descriptor as PropertyDescriptor & {
      value: unknown;
    };
    assertPlainJsonData(
      dataDescriptor.value,
      `${path}.${key}`,
      nextAncestors,
    );
  }
  return true;
};

const compareUtf16CodeUnits = (left: string, right: string): number => {
  if (left === right) return 0;
  return left < right ? -1 : 1;
};

const canonicalize = (value: JsonValue): JsonValue => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
        .map(([key, entry]) => [key, canonicalize(entry)]),
    );
  }
  return value;
};

export const canonicalJson = (value: unknown): string => {
  assertPlainJsonData(value);
  return JSON.stringify(canonicalize(value as JsonValue));
};

export const sha256CanonicalJson = (value: unknown): Sha256Digest =>
  `sha256:${sha256Utf8(canonicalJson(value))}`;

export const GENESIS_DIGEST: Sha256Digest = `sha256:${'0'.repeat(64)}`;

export const deepFreeze = <T>(value: T): T => {
  if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      deepFreeze(entry);
    }
    Object.freeze(value);
  }
  return value;
};

export const cloneJson = <T>(value: T): T =>
  JSON.parse(canonicalJson(value)) as T;

export const cloneAndFreezeJson = <T>(value: T): T =>
  deepFreeze(cloneJson(value));
