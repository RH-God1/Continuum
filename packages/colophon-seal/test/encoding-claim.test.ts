import { describe, expect, it } from 'vitest';

import {
  CLAIM_PROTOCOL,
  canonicalBytes,
  canonicalObjectDigest,
  contentCommitment,
  createClaimRecord,
  parseCanonicalJsonBytes,
  summaryCommitment,
  verifyContentCommitment,
  verifySummaryCommitment,
  workSubjectCommitment,
} from '../src/index.js';

const validClaim = () => ({
  protocol: CLAIM_PROTOCOL,
  claim_id: 'claim-1',
  workspace_id: 'workspace-1',
  project_id: 'project-1',
  work_subject_commitment: workSubjectCommitment(Buffer.alloc(32, 1)),
  claim_type: 'controller_observation' as const,
  claim_version: 1,
  predicate: { channel: 'operator_attested', count: 1 },
  subject_refs: [],
  object_commitments: [] as string[],
  evidence_refs: [] as string[],
  affected_principals: ['controller-1'],
  required_signer_roles: ['controller'] as const,
  policy_version: 'policy-v1',
  created_at_bucket: '2026-08-10T12:00:00.000Z',
  valid_from_bucket: null,
  valid_until_bucket: null,
  prior_claim_digest: null,
});

describe('experimental canonical encoding and claim commitments', () => {
  it('emits one canonical representation and rejects whitespace or duplicate keys', () => {
    expect(new TextDecoder().decode(canonicalBytes({ z: 1, a: 2 }))).toBe(
      '{"a":2,"z":1}',
    );
    expect(parseCanonicalJsonBytes(Buffer.from('{"a":2,"z":1}'), 128)).toEqual({
      a: 2,
      z: 1,
    });
    expect(() =>
      parseCanonicalJsonBytes(Buffer.from('{ "a":2,"z":1}'), 128),
    ).toThrow(/exact experimental canonical/u);
    expect(() =>
      parseCanonicalJsonBytes(Buffer.from('{"a":1,"a":2}'), 128),
    ).toThrow(/exact experimental canonical/u);
  });

  it('rejects BOM, invalid UTF-8, ill-formed strings, and resource overflow', () => {
    expect(() =>
      parseCanonicalJsonBytes(Buffer.from('\uFEFF{}'), 128),
    ).toThrow(/BOM/u);
    expect(() => parseCanonicalJsonBytes(Buffer.from([0xff]), 128)).toThrow(
      /UTF-8/u,
    );
    expect(() => canonicalBytes({ bad: '\uD800' })).toThrow(
      /unpaired .*surrogate/u,
    );
    expect(() => canonicalBytes({ unsafe_float: 1.5 })).toThrow(
      /safe-integer domain/u,
    );
    expect(() => parseCanonicalJsonBytes(Buffer.from('{}'), 1)).toThrow(
      /byte length/u,
    );
  });

  it('domain-separates structurally identical objects', () => {
    const value = { exact: 'bytes' };
    expect(canonicalObjectDigest('continuum.test.one', value)).not.toBe(
      canonicalObjectDigest('continuum.test.two', value),
    );
  });

  it('uses independent salted content and summary commitments', () => {
    const bytes = Buffer.from('short low-entropy content');
    const contentSalt = Buffer.alloc(32, 1);
    const summarySalt = Buffer.alloc(32, 2);
    const content = contentCommitment(bytes, contentSalt);
    const summary = summaryCommitment(bytes, summarySalt);
    expect(content).not.toBe(summary);
    expect(verifyContentCommitment(content, bytes, contentSalt)).toBe(true);
    expect(verifySummaryCommitment(summary, bytes, summarySalt)).toBe(true);
    expect(verifyContentCommitment(content, bytes, summarySalt)).toBe(false);
    expect(() => contentCommitment(bytes, Buffer.alloc(15))).toThrow(/16\.\.64/u);
  });

  it('detects claim mutation and rejects unknown or unsorted fields', () => {
    const record = createClaimRecord(validClaim());
    const mutated = structuredClone(record);
    mutated.claim.predicate = { channel: 'changed', count: 1 };
    expect(() =>
      createClaimRecord({ ...validClaim(), unknown: true }),
    ).toThrow(/unrecognized|unknown/i);
    expect(() =>
      createClaimRecord({
        ...validClaim(),
        affected_principals: ['z-principal', 'a-principal'],
      }),
    ).toThrow(/strictly sorted/u);
    expect(() =>
      createClaimRecord({
        ...validClaim(),
        predicate: { unsafe_float: 1.5 },
      }),
    ).toThrow(/safe integer/u);
    expect(createClaimRecord(mutated.claim).claim_digest).not.toBe(
      record.claim_digest,
    );
  });
});
