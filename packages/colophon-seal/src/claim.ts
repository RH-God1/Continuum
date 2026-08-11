import { cloneAndFreezeJson, type JsonValue } from '@continuum/memory-kernel';

import {
  MAX_COMMITMENT_SALT_BYTES,
  MIN_COMMITMENT_SALT_BYTES,
} from './constants.js';
import {
  canonicalBytes,
  canonicalObjectDigest,
  domainSeparatedDigest,
  uint64Bytes,
  type Sha256Digest,
} from './encoding.js';
import {
  CanonicalClaimSchema,
  ClaimRecordSchema,
  type CanonicalClaim,
  type ClaimRecord,
} from './schemas.js';

const fail = (message: string): never => {
  throw new Error(message);
};

export const parseCanonicalClaim = (raw: unknown): CanonicalClaim =>
  cloneAndFreezeJson(CanonicalClaimSchema.parse(raw)) as CanonicalClaim;

export const claimDigest = (raw: unknown): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon.claim.v1',
    parseCanonicalClaim(raw) as unknown as JsonValue,
  );

export const createClaimRecord = (raw: unknown): ClaimRecord => {
  const claim = parseCanonicalClaim(raw);
  return cloneAndFreezeJson(
    ClaimRecordSchema.parse({
      claim,
      claim_digest: claimDigest(claim),
    }),
  ) as ClaimRecord;
};

export const assertClaimRecordIntegrity = (raw: unknown): ClaimRecord => {
  const record = ClaimRecordSchema.parse(raw);
  if (claimDigest(record.claim) !== record.claim_digest) {
    fail(`claim ${record.claim.claim_id} digest mismatch`);
  }
  return cloneAndFreezeJson(record) as ClaimRecord;
};

const assertSalt = (salt: Uint8Array): void => {
  if (
    salt.byteLength < MIN_COMMITMENT_SALT_BYTES ||
    salt.byteLength > MAX_COMMITMENT_SALT_BYTES
  ) {
    fail(
      `commitment salt must be ${String(MIN_COMMITMENT_SALT_BYTES)}..${String(MAX_COMMITMENT_SALT_BYTES)} bytes`,
    );
  }
};

const commitment = (
  domain: 'continuum.colophon.content-commitment.v1' | 'continuum.colophon.summary-commitment.v1',
  bytes: Uint8Array,
  salt: Uint8Array,
): Sha256Digest => {
  assertSalt(salt);
  return domainSeparatedDigest(domain, [salt, bytes]);
};

export const contentCommitment = (
  content: Uint8Array,
  salt: Uint8Array,
): Sha256Digest =>
  commitment('continuum.colophon.content-commitment.v1', content, salt);

export const summaryCommitment = (
  summary: Uint8Array,
  salt: Uint8Array,
): Sha256Digest =>
  commitment('continuum.colophon.summary-commitment.v1', summary, salt);

export const verifyContentCommitment = (
  expected: string,
  content: Uint8Array,
  salt: Uint8Array,
): boolean => contentCommitment(content, salt) === expected;

export const verifySummaryCommitment = (
  expected: string,
  summary: Uint8Array,
  salt: Uint8Array,
): boolean => summaryCommitment(summary, salt) === expected;

export const workSubjectCommitment = (
  workSubjectSecret: Uint8Array,
): Sha256Digest => {
  assertSalt(workSubjectSecret);
  return domainSeparatedDigest('continuum.colophon.work-subject.v1', [
    workSubjectSecret,
  ]);
};

export const anchorSlotId = (
  workSubjectSecret: Uint8Array,
  checkpointSequence: number,
): Sha256Digest => {
  assertSalt(workSubjectSecret);
  return domainSeparatedDigest('continuum.colophon.anchor-slot.v1', [
    workSubjectSecret,
    uint64Bytes(checkpointSequence),
  ]);
};

export const presentationDigest = (presentation: JsonValue): Sha256Digest =>
  domainSeparatedDigest('continuum.colophon.presentation.v1', [
    canonicalBytes(presentation),
  ]);
