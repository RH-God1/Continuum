import { createHash } from 'node:crypto';

import {
  assertPlainJsonData,
  canonicalJson,
  cloneAndFreezeJson,
  type JsonValue,
} from '@continuum/memory-kernel';

const fail = (message: string): never => {
  throw new Error(message);
};

export type Sha256Digest = `sha256:${string}`;

/**
 * Canonical ordering is raw UTF-16 code-unit ordering, matching the
 * repository's canonical JSON encoder. Locale-aware collation is forbidden:
 * its punctuation and case order can change with the host locale.
 */
export const compareCanonicalStrings = (left: string, right: string): number => {
  if (left === right) return 0;
  return left < right ? -1 : 1;
};

export const assertWellFormedJsonStrings = (
  value: JsonValue,
  path = '$',
): void => {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      fail(`${path} contains a number outside the safe-integer domain`);
    }
    return;
  }
  if (typeof value === 'string') {
    if (!value.isWellFormed()) fail(`${path} contains an unpaired surrogate`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      assertWellFormedJsonStrings(entry, `${path}[${String(index)}]`),
    );
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (!key.isWellFormed()) fail(`${path} contains an ill-formed key`);
      assertWellFormedJsonStrings(entry, `${path}.${key}`);
    }
  }
};

export const canonicalBytes = (value: unknown): Uint8Array => {
  assertPlainJsonData(value);
  assertWellFormedJsonStrings(value as JsonValue);
  return new TextEncoder().encode(canonicalJson(value));
};

const frame = (bytes: Uint8Array): Buffer => {
  const length = Buffer.alloc(8);
  length.writeBigUInt64BE(BigInt(bytes.byteLength));
  return Buffer.concat([length, Buffer.from(bytes)]);
};

export const framedMessage = (
  domain: string,
  parts: readonly Uint8Array[],
): Buffer => {
  if (!domain.isWellFormed() || !/^[\x20-\x7e]{1,120}$/u.test(domain)) {
    fail('domain must be bounded printable ASCII');
  }
  return Buffer.concat([
    frame(new TextEncoder().encode(domain)),
    ...parts.map(frame),
  ]);
};

export const domainSeparatedDigest = (
  domain: string,
  parts: readonly Uint8Array[],
): Sha256Digest =>
  `sha256:${createHash('sha256').update(framedMessage(domain, parts)).digest('hex')}`;

export const canonicalObjectDigest = (
  domain: string,
  value: unknown,
): Sha256Digest => domainSeparatedDigest(domain, [canonicalBytes(value)]);

export const digestBytes = (bytes: Uint8Array): Sha256Digest =>
  `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

export const encodeBase64Url = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString('base64url');

export const decodeBase64Url = (value: string): Buffer => {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) fail('invalid unpadded base64url');
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.toString('base64url') !== value) {
    fail('base64url is not canonical');
  }
  return decoded;
};

export const parseCanonicalJsonBytes = (
  bytes: Uint8Array,
  maximumBytes: number,
): JsonValue => {
  if (bytes.byteLength === 0 || bytes.byteLength > maximumBytes) {
    fail(`canonical JSON byte length must be within 1..${String(maximumBytes)}`);
  }
  let text: string;
  try {
    // `ignoreBOM: true` means the decoder treats a BOM as an ordinary code
    // point instead of silently consuming it, so the explicit rejection
    // below cannot be bypassed by decoder defaults.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return fail('canonical JSON is not valid UTF-8');
  }
  if (text.startsWith('\uFEFF')) fail('canonical JSON must not contain a BOM');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('canonical JSON is not valid JSON');
  }
  assertPlainJsonData(parsed);
  assertWellFormedJsonStrings(parsed as JsonValue);
  if (canonicalJson(parsed) !== text) {
    fail('JSON bytes are not the exact experimental canonical representation');
  }
  return cloneAndFreezeJson(parsed) as JsonValue;
};

export const uint64Bytes = (value: number): Buffer => {
  if (!Number.isSafeInteger(value) || value < 0) {
    fail('uint64 input must be a non-negative safe integer');
  }
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(value));
  return bytes;
};
