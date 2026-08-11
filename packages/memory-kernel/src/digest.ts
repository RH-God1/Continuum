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

// Continuum accepts canonical documents up to 4 MiB in the Seal boundary. In
// the densest useful JSON shape (`[0,0,...]`) that is roughly two million
// scalar nodes, so this budget preserves the declared byte envelope while
// making traversal CPU finite. No product schema legitimately approaches 256
// nested containers; the depth cap also keeps the recursive emitter below the
// JavaScript call-stack danger zone after validation.
const MAX_PLAIN_JSON_DEPTH = 256;
const MAX_PLAIN_JSON_NODES = 2_100_000;

type JsonTraversalFrame =
  | {
      readonly kind: 'visit';
      readonly value: unknown;
      readonly path: string;
      readonly depth: number;
    }
  | { readonly kind: 'leave'; readonly value: object };

export const assertPlainJsonData = (
  value: unknown,
  path = '$',
): true => {
  const activeAncestors = new Set<object>();
  const pending: JsonTraversalFrame[] = [
    { kind: 'visit', value, path, depth: 0 },
  ];
  let visitedNodes = 0;

  while (pending.length > 0) {
    const frame = pending.pop() as JsonTraversalFrame;
    if (frame.kind === 'leave') {
      activeAncestors.delete(frame.value);
      continue;
    }
    visitedNodes += 1;
    if (visitedNodes > MAX_PLAIN_JSON_NODES) {
      jsonDataFailure(frame.path, `node budget ${String(MAX_PLAIN_JSON_NODES)} exceeded`);
    }
    if (frame.depth > MAX_PLAIN_JSON_DEPTH) {
      jsonDataFailure(frame.path, `maximum depth ${String(MAX_PLAIN_JSON_DEPTH)} exceeded`);
    }
    const current = frame.value;
    if (typeof current === 'string') {
      if (!current.isWellFormed()) {
        jsonDataFailure(
          frame.path,
          'string contains an unpaired UTF-16 surrogate',
        );
      }
      continue;
    }
    if (current === null || typeof current === 'boolean') {
      continue;
    }
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) {
        jsonDataFailure(frame.path, 'number is not finite');
      }
      continue;
    }
    if (typeof current !== 'object') {
      jsonDataFailure(frame.path, `unsupported ${typeof current} value`);
    }
    const objectValue = current as object;
    if (activeAncestors.has(objectValue)) {
      jsonDataFailure(frame.path, 'cycle detected');
    }
    activeAncestors.add(objectValue);
    pending.push({ kind: 'leave', value: objectValue });

    const prototype = Object.getPrototypeOf(objectValue);
    const descriptors = Object.getOwnPropertyDescriptors(objectValue);
    if (Array.isArray(current)) {
      if (prototype !== Array.prototype) {
        jsonDataFailure(frame.path, 'custom array prototype');
      }
      const keys = Reflect.ownKeys(descriptors);
      if (
        keys.length !== current.length + 1 ||
        keys.some(
          (key) =>
            typeof key === 'symbol' ||
            (key !== 'length' &&
              (!/^(?:0|[1-9][0-9]*)$/u.test(key) ||
                Number(key) >= current.length)),
        )
      ) {
        jsonDataFailure(frame.path, 'custom array property');
      }
      for (let index = current.length - 1; index >= 0; index -= 1) {
        const descriptor = descriptors[String(index)];
        if (
          descriptor === undefined ||
          descriptor.enumerable !== true ||
          !('value' in descriptor)
        ) {
          jsonDataFailure(
            `${frame.path}[${String(index)}]`,
            'hole, accessor, or non-enumerable item',
          );
        }
        pending.push({
          kind: 'visit',
          value: (descriptor as PropertyDescriptor & { value: unknown }).value,
          path: `${frame.path}[${String(index)}]`,
          depth: frame.depth + 1,
        });
      }
      continue;
    }
    if (prototype !== Object.prototype && prototype !== null) {
      jsonDataFailure(frame.path, 'custom object prototype');
    }
    const keys = Reflect.ownKeys(descriptors);
    for (let index = keys.length - 1; index >= 0; index -= 1) {
      const rawKey = keys[index] as PropertyKey;
      if (typeof rawKey === 'symbol') jsonDataFailure(frame.path, 'symbol key');
      const key = rawKey as string;
      const descriptor = descriptors[key];
      if (
        descriptor === undefined ||
        descriptor.enumerable !== true ||
        !('value' in descriptor)
      ) {
        jsonDataFailure(
          `${frame.path}.${key}`,
          'accessor or non-enumerable property',
        );
      }
      pending.push({
        kind: 'visit',
        value: (descriptor as PropertyDescriptor & { value: unknown }).value,
        path: `${frame.path}.${key}`,
        depth: frame.depth + 1,
      });
    }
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
  // Scalars: JSON.stringify's number/string formatting is spec-fixed. String
  // well-formedness was already enforced by assertPlainJsonData.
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
  if (value === null || typeof value !== 'object') return value;
  const seen = new Set<object>();
  const pending: Array<{ readonly value: object; readonly expanded: boolean }> = [
    { value, expanded: false },
  ];
  while (pending.length > 0) {
    const frame = pending.pop() as {
      readonly value: object;
      readonly expanded: boolean;
    };
    if (frame.expanded) {
      Object.freeze(frame.value);
      continue;
    }
    if (seen.has(frame.value)) continue;
    seen.add(frame.value);
    pending.push({ value: frame.value, expanded: true });
    for (const descriptor of Object.values(
      Object.getOwnPropertyDescriptors(frame.value),
    )) {
      if (
        'value' in descriptor &&
        descriptor.value !== null &&
        typeof descriptor.value === 'object'
      ) {
        pending.push({ value: descriptor.value, expanded: false });
      }
    }
  }
  return value;
};

export const cloneJson = <T>(value: T): T =>
  JSON.parse(canonicalJson(value)) as T;

export const cloneAndFreezeJson = <T>(value: T): T =>
  deepFreeze(cloneJson(value));
