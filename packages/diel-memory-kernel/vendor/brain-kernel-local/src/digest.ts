import { sha256Utf8 } from '@personal-brain/platform-crypto';

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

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

// Same canonicalization as every other verifier in this repository: recursive
// key sort with the en collation, then plain JSON.stringify.
export const canonical = (value: JsonValue): JsonValue => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right, 'en'))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  }
  return value;
};

export const canonicalJson = (value: unknown): string => {
  assertPlainJsonData(value);
  return JSON.stringify(canonical(value as JsonValue));
};

export const sha256CanonicalJson = (value: unknown): `sha256:${string}` =>
  `sha256:${sha256Utf8(canonicalJson(value))}`;

export const GENESIS_DIGEST: `sha256:${string}` = `sha256:${'0'.repeat(64)}`;

export const deepFreeze = <T>(value: T): T => {
  if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      deepFreeze(entry);
    }
    Object.freeze(value);
  }
  return value;
};
