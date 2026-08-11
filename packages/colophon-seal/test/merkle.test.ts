import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  CHECKPOINT_PROTOCOL,
  MERKLE_PROFILE,
  SIGNATURE_PROFILE,
  assertCheckpointSuccessor,
  createCheckpointRecord,
  createConsistencyProof,
  createInclusionProof,
  digestBytes,
  merkleTreeRoot,
  verifyConsistencyProof,
  verifyInclusionProof,
} from '../src/index.js';

const leafDigests = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) =>
    digestBytes(Buffer.from(`leaf-${String(index)}`, 'utf8')),
  );

const directLeafRoot = (leafDigest: string): string =>
  `sha256:${createHash('sha256')
    .update(Buffer.concat([Buffer.from([0]), Buffer.from(leafDigest)]))
    .digest('hex')}`;

describe('RFC 9162 SHA-256 tree mechanics', () => {
  it('matches the RFC empty and single-leaf definitions', () => {
    expect(merkleTreeRoot([])).toBe(
      'sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    const [leaf] = leafDigests(1);
    expect(merkleTreeRoot([leaf!])).toBe(directLeafRoot(leaf!));
  });

  it('verifies every inclusion position across balanced and unbalanced sizes', () => {
    for (let size = 1; size <= 40; size += 1) {
      const leaves = leafDigests(size);
      const root = merkleTreeRoot(leaves);
      for (let index = 0; index < size; index += 1) {
        const proof = createInclusionProof(leaves, index);
        expect(verifyInclusionProof(proof, root), `${size}/${index}`).toBe(true);
        expect(
          verifyInclusionProof(
            { ...proof, leaf_digest: digestBytes(Buffer.from('rewritten')) },
            root,
          ),
          `tamper ${size}/${index}`,
        ).toBe(false);
      }
    }
  });

  it('generates RFC example proof shapes for a seven-leaf tree', () => {
    const leaves = leafDigests(7);
    expect(createInclusionProof(leaves, 0).audit_path).toHaveLength(3);
    expect(createInclusionProof(leaves, 3).audit_path).toHaveLength(3);
    expect(createInclusionProof(leaves, 4).audit_path).toHaveLength(3);
    expect(createInclusionProof(leaves, 6).audit_path).toHaveLength(2);
    expect(createConsistencyProof(leaves, 3).path).toHaveLength(4);
    expect(createConsistencyProof(leaves, 4).path).toHaveLength(1);
    expect(createConsistencyProof(leaves, 6).path).toHaveLength(3);
  });

  it('verifies consistency for many old/new sizes and rejects rewritten prefixes', () => {
    for (let newSize = 2; newSize <= 48; newSize += 1) {
      const leaves = leafDigests(newSize);
      const newRoot = merkleTreeRoot(leaves);
      for (let oldSize = 1; oldSize <= newSize; oldSize += 1) {
        const proof = createConsistencyProof(leaves, oldSize);
        const oldRoot = merkleTreeRoot(leaves.slice(0, oldSize));
        expect(
          verifyConsistencyProof(proof, oldRoot, newRoot),
          `${oldSize}->${newSize}`,
        ).toBe(true);
        if (oldSize < newSize) {
          const rewritten = [...leaves];
          rewritten[0] = digestBytes(Buffer.from('rewritten-prefix'));
          const rewrittenProof = createConsistencyProof(rewritten, oldSize);
          expect(
            verifyConsistencyProof(
              rewrittenProof,
              oldRoot,
              merkleTreeRoot(rewritten),
            ),
          ).toBe(false);
        }
      }
    }
  });

  it('rejects truncated, extended, or root-swapped proofs', () => {
    const leaves = leafDigests(9);
    const inclusion = createInclusionProof(leaves, 5);
    expect(
      verifyInclusionProof(
        { ...inclusion, audit_path: inclusion.audit_path.slice(1) },
        merkleTreeRoot(leaves),
      ),
    ).toBe(false);
    expect(
      verifyInclusionProof(
        {
          ...inclusion,
          audit_path: [...inclusion.audit_path, digestBytes(Buffer.from('extra'))],
        },
        merkleTreeRoot(leaves),
      ),
    ).toBe(false);

    const consistency = createConsistencyProof(leaves, 5);
    expect(
      verifyConsistencyProof(
        { ...consistency, path: consistency.path.slice(1) },
        merkleTreeRoot(leaves.slice(0, 5)),
        merkleTreeRoot(leaves),
      ),
    ).toBe(false);
  });

  it('binds consistency-proof tree sizes to both signed checkpoints', () => {
    const leaves = leafDigests(3);
    const previous = createCheckpointRecord({
      protocol: CHECKPOINT_PROTOCOL,
      work_subject_commitment: digestBytes(Buffer.from('work-subject')),
      checkpoint_sequence: 1,
      previous_checkpoint_digest: null,
      tree_size: 1,
      merkle_root: merkleTreeRoot(leaves.slice(0, 1)),
      status_head_digest: digestBytes(Buffer.from('status-1')),
      policy_version: 'policy-v1',
      created_at_bucket: '2026-08-10T12:00:00.000Z',
      signing_key_id: 'key-1',
      crypto_suite_id: SIGNATURE_PROFILE,
      merkle_profile: MERKLE_PROFILE,
    });
    const next = createCheckpointRecord({
      protocol: CHECKPOINT_PROTOCOL,
      work_subject_commitment: previous.checkpoint.work_subject_commitment,
      checkpoint_sequence: 2,
      previous_checkpoint_digest: previous.checkpoint_digest,
      tree_size: 4,
      merkle_root: merkleTreeRoot(leaves),
      status_head_digest: digestBytes(Buffer.from('status-2')),
      policy_version: 'policy-v1',
      created_at_bucket: '2026-08-10T12:05:00.000Z',
      signing_key_id: 'key-1',
      crypto_suite_id: SIGNATURE_PROFILE,
      merkle_profile: MERKLE_PROFILE,
    });
    const proofForOneToThree = createConsistencyProof(leaves, 1);
    expect(() =>
      assertCheckpointSuccessor(previous, next, proofForOneToThree),
    ).toThrow(/tree sizes do not match checkpoints/u);
  });
});
