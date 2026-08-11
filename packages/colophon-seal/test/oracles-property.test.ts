import { describe, expect, it } from 'vitest';

import type { JsonValue } from '@continuum/memory-kernel';

import {
  MAX_BUNDLE_BYTES,
  canonicalBytes,
  contentCommitment,
  createConsistencyProof,
  createInclusionProof,
  digestBytes,
  incrementalMerkleTreeRoot,
  merkleTreeRoot,
  oracleCanonicalBytes,
  oracleCheckpointDigest,
  oracleCheckpointLink,
  oracleContentCommitment,
  oracleMerkleRoot,
  oracleSupersessionState,
  oracleVerifyInclusionProof,
  parseCanonicalJsonBytes,
  verifyConsistencyProof,
  verifyInclusionProof,
  verifySealBundle,
  type SealBundle,
} from '../src/index.js';
import { createCompleteFixture } from './fixture.js';

const makePrng = (seed: number) => {
  let state = seed >>> 0;
  return (): number => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state;
  };
};

const generatedJson = (next: () => number, depth = 0): JsonValue => {
  const choice = depth >= 3 ? next() % 4 : next() % 6;
  if (choice === 0) return null;
  if (choice === 1) return (next() & 1) === 1;
  if (choice === 2) return (next() % 2_000_001) - 1_000_000;
  if (choice === 3) return `s-${String(next())}-é`;
  if (choice === 4) {
    return Array.from({ length: next() % 5 }, () => generatedJson(next, depth + 1));
  }
  const record: Record<string, JsonValue> = {};
  for (let index = 0; index < next() % 5; index += 1) {
    record[`k-${String(index)}-${String(next() % 17)}`] = generatedJson(
      next,
      depth + 1,
    );
  }
  return record;
};

const leaves = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) =>
    digestBytes(Buffer.from(`property-leaf-${String(index)}`, 'utf8')),
  );

describe('frozen Colophon properties P1-P8', () => {
  it('P1: batch_root(leaves) equals incremental_root(leaves) and the naive oracle', () => {
    for (let size = 0; size <= 512; size += 1) {
      const current = leaves(size);
      expect(incrementalMerkleTreeRoot(current), `incremental ${size}`).toBe(
        merkleTreeRoot(current),
      );
      expect(oracleMerkleRoot(current), `oracle ${size}`).toBe(
        merkleTreeRoot(current),
      );
    }
  });

  it('P2: every valid index in generated trees has a proof accepted by both verifiers', () => {
    for (let size = 1; size <= 96; size += 1) {
      const current = leaves(size);
      const root = merkleTreeRoot(current);
      for (let index = 0; index < size; index += 1) {
        const proof = createInclusionProof(current, index);
        expect(verifyInclusionProof(proof, root), `production ${size}/${index}`).toBe(
          true,
        );
        expect(
          oracleVerifyInclusionProof(proof, root),
          `oracle ${size}/${index}`,
        ).toBe(true);
      }
      const validProof = createInclusionProof(current, size - 1);
      for (let invalidIndex = size; invalidIndex < size + 8; invalidIndex += 1) {
        const invalid = { ...validProof, leaf_index: invalidIndex };
        expect(
          verifyInclusionProof(invalid, root),
          `production out-of-range ${size}/${invalidIndex}`,
        ).toBe(false);
        expect(
          oracleVerifyInclusionProof(invalid, root),
          `oracle out-of-range ${size}/${invalidIndex}`,
        ).toBe(false);
      }
    }
  });

  it('P3: every old-tree prefix has a valid consistency proof, while rewrites fail', () => {
    const allLeaves = leaves(96);
    const prefixRoots = Array.from({ length: 97 }, (_, size) =>
      oracleMerkleRoot(allLeaves.slice(0, size)),
    );
    for (let newSize = 1; newSize <= 96; newSize += 1) {
      const current = allLeaves.slice(0, newSize);
      const currentRoot = prefixRoots[newSize]!;
      const rewritten = [...current];
      rewritten[0] = digestBytes(Buffer.from(`rewrite-${String(newSize)}`));
      const rewrittenRoot = oracleMerkleRoot(rewritten);
      for (let oldSize = 1; oldSize <= newSize; oldSize += 1) {
        const proof = createConsistencyProof(current, oldSize);
        expect(
          verifyConsistencyProof(
            proof,
            prefixRoots[oldSize]!,
            currentRoot,
          ),
          `${oldSize}->${newSize}`,
        ).toBe(true);
        if (oldSize < newSize) {
          expect(
            verifyConsistencyProof(
              createConsistencyProof(rewritten, oldSize),
              prefixRoots[oldSize]!,
              rewrittenRoot,
            ),
          ).toBe(false);
        }
      }
    }
  });

  it('P4: changing any sampled signed protected field fails verification', () => {
    const fixture = createCompleteFixture();
    const mutators: ReadonlyArray<(bundle: SealBundle) => void> = [
      (bundle) => {
        bundle.payload.audience_binding.audience = 'mutated.example';
      },
      (bundle) => {
        bundle.payload.audience_binding.purpose = 'mutated purpose';
      },
      (bundle) => {
        bundle.payload.audience_binding.challenge_nonce = 'mutated-nonce';
      },
      (bundle) => {
        bundle.payload.claims[0]!.claim.predicate = { mutated: true };
      },
      (bundle) => {
        bundle.payload.checkpoint.checkpoint.merkle_root =
          'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
      },
      (bundle) => {
        bundle.payload.checkpoint.checkpoint.tree_size += 1;
      },
      (bundle) => {
        bundle.payload.status_snapshots[0]!.payload.status = 'disputed';
      },
      (bundle) => {
        bundle.payload.checkpoint_signature.subject_digest =
          'sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
      },
    ];
    for (const mutate of mutators) {
      const candidate = structuredClone(fixture.bundle);
      mutate(candidate);
      const report = verifySealBundle(candidate, fixture.trustStore, fixture.context);
      expect(report.overall_result).toBe('FAIL');
      expect(report.checks.some((entry) => entry.error_code !== null)).toBe(true);
    }
  });

  it('P5: decode(encode(value)) re-encodes to identical canonical bytes', () => {
    const next = makePrng(0xc010f00d);
    for (let index = 0; index < 1_000; index += 1) {
      const value = generatedJson(next);
      const produced = canonicalBytes(value);
      expect(
        oracleCanonicalBytes(value).equals(Buffer.from(produced)),
        `oracle ${index}`,
      ).toBe(true);
      const decoded = parseCanonicalJsonBytes(produced, MAX_BUNDLE_BYTES);
      expect(canonicalBytes(decoded), `round-trip ${index}`).toEqual(produced);
    }
  });

  it('P6: unknown profiles, algorithms, and duplicate trust keys fail closed', () => {
    const fixture = createCompleteFixture();
    const unknownProfile = structuredClone(fixture.bundle) as unknown as Record<
      string,
      unknown
    >;
    unknownProfile['protocol'] = 'continuum.colophon-seal.unknown.v999';
    expect(
      verifySealBundle(unknownProfile, fixture.trustStore, fixture.context)
        .overall_result,
    ).toBe('FAIL');

    const unknownAlgorithm = structuredClone(fixture.bundle) as unknown as {
      payload: { checkpoint: { checkpoint: { crypto_suite_id: string } } };
    };
    unknownAlgorithm.payload.checkpoint.checkpoint.crypto_suite_id =
      'unknown-signature-suite';
    expect(
      verifySealBundle(unknownAlgorithm, fixture.trustStore, fixture.context)
        .overall_result,
    ).toBe('FAIL');

    const duplicateTrustKey = structuredClone(fixture.trustStore);
    duplicateTrustKey.keys = [
      duplicateTrustKey.keys[0]!,
      duplicateTrustKey.keys[0]!,
    ];
    expect(
      verifySealBundle(fixture.bundle, duplicateTrustKey, fixture.context)
        .overall_result,
    ).toBe('FAIL');
  });

  it('P7: legal producer output is accepted by production and reference surfaces', () => {
    for (let sample = 0; sample < 12; sample += 1) {
      const fixture = createCompleteFixture();
      const report = verifySealBundle(
        fixture.bundle,
        fixture.trustStore,
        fixture.context,
      );
      const claimLeaves = fixture.bundle.payload.claims.map(
        (record) => record.claim_digest,
      );
      expect(report.overall_result, `production sample ${sample}`).toBe('PASS');
      expect(
        oracleCanonicalBytes(fixture.bundle).equals(
          Buffer.from(canonicalBytes(fixture.bundle)),
        ),
      ).toBe(true);
      expect(oracleMerkleRoot(claimLeaves)).toBe(
        fixture.bundle.payload.checkpoint.checkpoint.merkle_root,
      );
      expect(
        oracleVerifyInclusionProof(
          fixture.bundle.payload.inclusion_proof,
          fixture.bundle.payload.checkpoint.checkpoint.merkle_root,
        ),
      ).toBe(true);
    }
  });

  it('P8: every sampled single-field malicious mutation is non-PASS with a rule', () => {
    const fixture = createCompleteFixture();
    const mutations: ReadonlyArray<{
      readonly name: string;
      readonly mutate: (bundle: SealBundle) => void;
    }> = [
      { name: 'manifest payload digest', mutate: (bundle) => {
        bundle.manifest.payload_sha256 =
          'sha256:0000000000000000000000000000000000000000000000000000000000000000';
      } },
      { name: 'selected claim digest', mutate: (bundle) => {
        bundle.payload.selected_claim_digest =
          'sha256:1111111111111111111111111111111111111111111111111111111111111111';
      } },
      { name: 'out-of-range leaf index', mutate: (bundle) => {
        bundle.payload.inclusion_proof.leaf_index =
          bundle.payload.inclusion_proof.tree_size;
      } },
      { name: 'signature byte', mutate: (bundle) => {
        const signature = bundle.payload.signatures[0]!.signature_base64url;
        const replacement = signature.startsWith('A') ? 'B' : 'A';
        bundle.payload.signatures[0]!.signature_base64url =
          `${replacement}${signature.slice(1)}`;
      } },
      { name: 'status validity', mutate: (bundle) => {
        bundle.payload.status_snapshots[0]!.payload.valid_until =
          '2026-08-10T12:00:00.000Z';
      } },
    ];
    for (const mutation of mutations) {
      const candidate = structuredClone(fixture.bundle);
      mutation.mutate(candidate);
      const report = verifySealBundle(candidate, fixture.trustStore, fixture.context);
      expect(report.overall_result, mutation.name).not.toBe('PASS');
      expect(
        report.checks.some(
          (entry) => entry.result === 'FAIL' && entry.rule_id !== null,
        ),
        mutation.name,
      ).toBe(true);
    }
  });
});

describe('independent simple oracles beyond P1-P8', () => {
  it('differentially checks commitment construction across varied openings', () => {
    const next = makePrng(0x51a17ed);
    for (let index = 0; index < 512; index += 1) {
      const content = Buffer.alloc(next() % 257);
      for (let offset = 0; offset < content.length; offset += 1) {
        content[offset] = next() & 0xff;
      }
      const salt = Buffer.alloc(16 + (next() % 49));
      for (let offset = 0; offset < salt.length; offset += 1) {
        salt[offset] = next() & 0xff;
      }
      expect(contentCommitment(content, salt)).toBe(
        oracleContentCommitment(content, salt),
      );
    }
  });

  it('checks full-data checkpoint prefixes and supersession ambiguity', () => {
    const currentLeaves = leaves(2);
    const fixture = createCompleteFixture();
    const previous = {
      checkpoint: {
        ...fixture.bundle.payload.checkpoint.checkpoint,
        checkpoint_sequence: 1,
        previous_checkpoint_digest: null,
        tree_size: 1,
        merkle_root: oracleMerkleRoot(currentLeaves.slice(0, 1)),
      },
      checkpoint_digest: '',
    };
    previous.checkpoint_digest = oracleCheckpointDigest(previous.checkpoint);
    const next = {
      checkpoint: {
        ...previous.checkpoint,
        checkpoint_sequence: 2,
        previous_checkpoint_digest: previous.checkpoint_digest,
        tree_size: 2,
        merkle_root: oracleMerkleRoot(currentLeaves),
        created_at_bucket: '2026-08-10T12:06:00.000Z',
      },
      checkpoint_digest: '',
    };
    next.checkpoint_digest = oracleCheckpointDigest(next.checkpoint);
    expect(
      oracleCheckpointLink({
        previous,
        next,
        previousLeaves: currentLeaves.slice(0, 1),
        nextLeaves: currentLeaves,
      }),
    ).toBe(true);
    expect(
      oracleCheckpointLink({
        previous,
        next,
        previousLeaves: currentLeaves.slice(0, 1),
        nextLeaves: [digestBytes(Buffer.from('rewrite')), currentLeaves[1]!],
      }),
    ).toBe(false);

    const claimDigest = digestBytes(Buffer.from('claim'));
    const state = {
      claim_digest: claimDigest,
      status: 'active' as const,
      superseded_by: null,
      status_as_of: '2026-08-10T12:00:00.000Z',
      valid_until: '2026-08-10T13:00:00.000Z',
    };
    expect(
      oracleSupersessionState({
        claimDigest,
        boundStatusAsOf: state.status_as_of,
        verifiedAt: '2026-08-10T12:30:00.000Z',
        snapshots: [state],
      }),
    ).toEqual({
      status: 'active',
      fresh: true,
      active: true,
      superseded_by: null,
    });
    expect(() =>
      oracleSupersessionState({
        claimDigest,
        boundStatusAsOf: state.status_as_of,
        verifiedAt: '2026-08-10T12:30:00.000Z',
        snapshots: [state, state],
      }),
    ).toThrow(/more than one latest status slot/u);
    expect(() =>
      oracleSupersessionState({
        claimDigest,
        boundStatusAsOf: state.status_as_of,
        verifiedAt: '2026-08-10T12:30:00.000Z',
        snapshots: [
          {
            ...state,
            superseded_by:
              'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          },
        ],
      }),
    ).toThrow(/non-superseded state names a successor/u);
  });
});
