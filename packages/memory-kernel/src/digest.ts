/**
 * Continuum's deterministic strict-JSON and digest primitives: hostile-shape
 * rejection (accessors, symbol keys, custom prototypes, cycles, holes,
 * non-finite numbers) before any hash, and host-independent UTF-16 code
 * unit key ordering so canonical bytes never depend on locale or ICU.
 */
import { sha256Utf8 } from './sha256.js';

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

/**
 * Serialization is emitted directly instead of sorting keys into a fresh
 * object and handing it to JSON.stringify. That older shape looked correct
 * but did not implement the declared rule: JavaScript objects keep
 * integer-like keys in ascending numeric order ahead of every other key, so
 * `{'10':a,'2':b}` re-serialized as `2` before `10` while the UTF-16
 * code-unit order is `'10' < '2'`. A second implementation written from
 * INVARIANTS 10 would then compute a different digest for the same event and
 * read the journal as corrupt. Emitting the string ourselves means the
 * declared order is the actual order for every key shape.
 */
const canonicalJsonString = (value: JsonValue): string => {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJsonString).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, JsonValue>;
    const keys = Object.keys(record).sort(compareUtf16CodeUnits);
    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJsonString(
            record[key] as JsonValue,
          )}`,
      )
      .join(',')}}`;
  }
  // Scalars: JSON.stringify's number/string formatting is spec-fixed, and it
  // escapes lone surrogates, so the output is always well-formed UTF-8.
  return JSON.stringify(value);
};

export const canonicalJson = (value: unknown): string => {
  assertPlainJsonData(value);
  return canonicalJsonString(value as JsonValue);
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
