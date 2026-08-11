import { createHash } from 'node:crypto';

import type { JsonValue } from '@continuum/memory-kernel';

import type { Sha256Digest } from './encoding.js';

const fail = (message: string): never => {
  throw new Error(message);
};

const isPlainRecord = (value: object): value is Record<string, unknown> => {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/**
 * Deliberately small canonical JSON implementation used only as a test
 * oracle. It does not import the production encoder or memory-kernel's
 * canonicalJson implementation.
 */
export const oracleCanonicalJson = (raw: unknown): string => {
  const active = new Set<object>();
  const visit = (value: unknown, path: string): string => {
    if (value === null || typeof value === 'boolean') return JSON.stringify(value);
    if (typeof value === 'string') {
      if (!value.isWellFormed()) fail(`${path}: unpaired Unicode surrogate`);
      return JSON.stringify(value);
    }
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value)) fail(`${path}: number is not a safe integer`);
      return JSON.stringify(value);
    }
    if (typeof value !== 'object') fail(`${path}: value is not plain JSON data`);
    const objectValue = value as object;
    if (active.has(objectValue)) fail(`${path}: cyclic value`);
    active.add(objectValue);
    try {
      if (Array.isArray(objectValue)) {
        return `[${objectValue
          .map((entry, index) => visit(entry, `${path}[${String(index)}]`))
          .join(',')}]`;
      }
      if (!isPlainRecord(objectValue)) fail(`${path}: object has a non-JSON prototype`);
      const record = objectValue as Record<string, unknown>;
      const keys = Object.keys(record).sort((left, right) =>
        left === right ? 0 : left < right ? -1 : 1,
      );
      return `{${keys
        .map((key) => {
          if (!key.isWellFormed()) fail(`${path}: key has an unpaired surrogate`);
          return `${JSON.stringify(key)}:${visit(record[key], `${path}.${key}`)}`;
        })
        .join(',')}}`;
    } finally {
      active.delete(objectValue);
    }
  };
  return visit(raw, '$');
};

export const oracleCanonicalBytes = (raw: unknown): Buffer =>
  Buffer.from(oracleCanonicalJson(raw), 'utf8');

const sha256 = (bytes: Uint8Array): Buffer =>
  createHash('sha256').update(bytes).digest();

const framed = (bytes: Uint8Array): Buffer => {
  const length = Buffer.alloc(8);
  length.writeBigUInt64BE(BigInt(bytes.byteLength));
  return Buffer.concat([length, Buffer.from(bytes)]);
};

export const oracleDomainSeparatedDigest = (
  domain: string,
  parts: readonly Uint8Array[],
): Sha256Digest => {
  if (!domain.isWellFormed() || !/^[\x20-\x7e]{1,120}$/u.test(domain)) {
    fail('oracle domain must be bounded printable ASCII');
  }
  const digest = sha256(
    Buffer.concat([
      framed(Buffer.from(domain, 'utf8')),
      ...parts.map((part) => framed(part)),
    ]),
  );
  return `sha256:${digest.toString('hex')}`;
};

export const oracleCanonicalObjectDigest = (
  domain: string,
  value: JsonValue,
): Sha256Digest => oracleDomainSeparatedDigest(domain, [oracleCanonicalBytes(value)]);

const assertSalt = (salt: Uint8Array): void => {
  if (salt.byteLength < 16 || salt.byteLength > 64) {
    fail('oracle commitment salt must be 16..64 bytes');
  }
};

export const oracleContentCommitment = (
  content: Uint8Array,
  salt: Uint8Array,
): Sha256Digest => {
  assertSalt(salt);
  return oracleDomainSeparatedDigest(
    'continuum.colophon.content-commitment.v1',
    [salt, content],
  );
};

const digestPattern = /^sha256:[0-9a-f]{64}$/u;
const assertDigest = (digest: string): void => {
  if (!digestPattern.test(digest)) fail('oracle input is not a SHA-256 digest');
};
const merkleLeaf = (digest: string): Buffer => {
  assertDigest(digest);
  return sha256(Buffer.concat([Buffer.from([0]), Buffer.from(digest, 'utf8')]));
};
const merkleNode = (left: Uint8Array, right: Uint8Array): Buffer =>
  sha256(Buffer.concat([Buffer.from([1]), Buffer.from(left), Buffer.from(right)]));
const largestPowerOfTwoBelow = (value: number): number => {
  if (!Number.isSafeInteger(value) || value <= 1) fail('invalid Merkle segment');
  let result = 1;
  while (result * 2 < value) result *= 2;
  return result;
};
const rootBytes = (leaves: readonly string[], start: number, end: number): Buffer => {
  const length = end - start;
  if (length === 0) return sha256(new Uint8Array());
  if (length === 1) return merkleLeaf(leaves[start]!);
  const split = largestPowerOfTwoBelow(length);
  return merkleNode(
    rootBytes(leaves, start, start + split),
    rootBytes(leaves, start + split, end),
  );
};

export const oracleMerkleRoot = (leaves: readonly string[]): Sha256Digest => {
  if (leaves.length > 65_536) fail('oracle tree exceeds the profile limit');
  for (const leaf of leaves) assertDigest(leaf);
  return `sha256:${rootBytes(leaves, 0, leaves.length).toString('hex')}`;
};

export interface OracleInclusionProof {
  readonly leaf_digest: string;
  readonly leaf_index: number;
  readonly tree_size: number;
  readonly audit_path: readonly string[];
}

/** Recursive proof fold, intentionally structured differently from the
 * production bit-walking verifier. */
export const oracleVerifyInclusionProof = (
  proof: OracleInclusionProof,
  expectedRoot: string,
): boolean => {
  try {
    assertDigest(proof.leaf_digest);
    assertDigest(expectedRoot);
    if (
      !Number.isSafeInteger(proof.tree_size) ||
      !Number.isSafeInteger(proof.leaf_index) ||
      proof.tree_size <= 0 ||
      proof.tree_size > 65_536 ||
      proof.leaf_index < 0 ||
      proof.leaf_index >= proof.tree_size
    ) {
      return false;
    }
    for (const sibling of proof.audit_path) assertDigest(sibling);
    let cursor = 0;
    const fold = (index: number, size: number): Buffer => {
      if (size === 1) return merkleLeaf(proof.leaf_digest);
      const split = largestPowerOfTwoBelow(size);
      if (index < split) {
        const child = fold(index, split);
        const sibling = proof.audit_path[cursor++];
        if (sibling === undefined) fail('oracle inclusion path is truncated');
        return merkleNode(
          child,
          Buffer.from(
            (sibling ?? fail('oracle inclusion path is truncated')).slice(
              'sha256:'.length,
            ),
            'hex',
          ),
        );
      }
      const child = fold(index - split, size - split);
      const sibling = proof.audit_path[cursor++];
      if (sibling === undefined) fail('oracle inclusion path is truncated');
      return merkleNode(
        Buffer.from(
          (sibling ?? fail('oracle inclusion path is truncated')).slice(
            'sha256:'.length,
          ),
          'hex',
        ),
        child,
      );
    };
    const root = fold(proof.leaf_index, proof.tree_size);
    return (
      cursor === proof.audit_path.length &&
      `sha256:${root.toString('hex')}` === expectedRoot
    );
  } catch {
    return false;
  }
};

export interface OracleCheckpointRecord {
  readonly checkpoint: {
    readonly work_subject_commitment: string;
    readonly checkpoint_sequence: number;
    readonly previous_checkpoint_digest: string | null;
    readonly tree_size: number;
    readonly merkle_root: string;
    readonly created_at_bucket: string;
    readonly [key: string]: JsonValue;
  };
  readonly checkpoint_digest: string;
}

export const oracleCheckpointDigest = (
  checkpoint: OracleCheckpointRecord['checkpoint'],
): Sha256Digest =>
  oracleCanonicalObjectDigest(
    'continuum.colophon.checkpoint.v1',
    checkpoint as JsonValue,
  );

/**
 * Full-data append-only oracle. It proves prefix equality directly instead
 * of sharing the production compact consistency-proof algorithm.
 */
export const oracleCheckpointLink = (input: {
  readonly previous: OracleCheckpointRecord;
  readonly next: OracleCheckpointRecord;
  readonly previousLeaves: readonly string[];
  readonly nextLeaves: readonly string[];
}): boolean => {
  const { previous, next, previousLeaves, nextLeaves } = input;
  try {
    if (
      oracleCheckpointDigest(previous.checkpoint) !== previous.checkpoint_digest ||
      oracleCheckpointDigest(next.checkpoint) !== next.checkpoint_digest ||
      previous.checkpoint.work_subject_commitment !==
        next.checkpoint.work_subject_commitment ||
      next.checkpoint.checkpoint_sequence !==
        previous.checkpoint.checkpoint_sequence + 1 ||
      next.checkpoint.previous_checkpoint_digest !== previous.checkpoint_digest ||
      previous.checkpoint.tree_size !== previousLeaves.length ||
      next.checkpoint.tree_size !== nextLeaves.length ||
      previous.checkpoint.merkle_root !== oracleMerkleRoot(previousLeaves) ||
      next.checkpoint.merkle_root !== oracleMerkleRoot(nextLeaves) ||
      previousLeaves.length > nextLeaves.length ||
      next.checkpoint.created_at_bucket < previous.checkpoint.created_at_bucket
    ) {
      return false;
    }
    return previousLeaves.every((leaf, index) => nextLeaves[index] === leaf);
  } catch {
    return false;
  }
};

export interface OracleStatusSnapshot {
  readonly claim_digest: string;
  readonly status:
    | 'active'
    | 'corrected'
    | 'superseded'
    | 'disputed'
    | 'withdrawn'
    | 'rights_changed'
    | 'boundary_breach_detected'
    | 'key_compromised';
  readonly superseded_by: string | null;
  readonly status_as_of: string;
  readonly valid_until: string;
}

export interface OracleSupersessionState {
  readonly status: OracleStatusSnapshot['status'] | 'not_checked';
  readonly fresh: boolean;
  readonly active: boolean;
  readonly superseded_by: string | null;
}

export const oracleSupersessionState = (input: {
  readonly claimDigest: string;
  readonly boundStatusAsOf: string;
  readonly verifiedAt: string;
  readonly snapshots: readonly OracleStatusSnapshot[];
}): OracleSupersessionState => {
  const candidates = input.snapshots.filter(
    (snapshot) => snapshot.claim_digest === input.claimDigest,
  );
  if (candidates.length !== input.snapshots.length) {
    fail('oracle status input contains a cross-claim snapshot');
  }
  if (candidates.length === 0) {
    return {
      status: 'not_checked',
      fresh: false,
      active: false,
      superseded_by: null,
    };
  }
  const sorted = [...candidates].sort((left, right) =>
    left.status_as_of === right.status_as_of
      ? 0
      : left.status_as_of > right.status_as_of
        ? -1
        : 1,
  );
  if (sorted[1]?.status_as_of === sorted[0]!.status_as_of) {
    fail('oracle found more than one latest status slot');
  }
  const latest = sorted[0]!;
  if (latest.status === 'superseded' && latest.superseded_by === null) {
    fail('oracle superseded state omits its successor');
  }
  if (latest.status !== 'superseded' && latest.superseded_by !== null) {
    fail('oracle non-superseded state names a successor');
  }
  const fresh =
    latest.status_as_of === input.boundStatusAsOf &&
    latest.status_as_of <= input.verifiedAt &&
    input.verifiedAt <= latest.valid_until;
  return {
    status: latest.status,
    fresh,
    active: fresh && latest.status === 'active',
    superseded_by: latest.superseded_by,
  };
};
