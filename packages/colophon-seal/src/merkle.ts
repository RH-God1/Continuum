import { createHash } from 'node:crypto';

import { cloneAndFreezeJson } from '@continuum/memory-kernel';

import {
  CONSISTENCY_PROOF_PROTOCOL,
  INCLUSION_PROOF_PROTOCOL,
  MAX_TREE_LEAVES,
} from './constants.js';
import {
  ConsistencyProofSchema,
  DigestSchema,
  InclusionProofSchema,
  type ConsistencyProof,
  type InclusionProof,
} from './schemas.js';

const fail = (message: string): never => {
  throw new Error(message);
};

const hash = (bytes: Uint8Array): Buffer =>
  createHash('sha256').update(bytes).digest();

const digestFromHash = (value: Uint8Array): `sha256:${string}` =>
  `sha256:${Buffer.from(value).toString('hex')}`;

const hashFromDigest = (raw: string): Buffer => {
  const digest = DigestSchema.parse(raw);
  return Buffer.from(digest.slice('sha256:'.length), 'hex');
};

const leafHash = (leafDigest: string): Buffer => {
  DigestSchema.parse(leafDigest);
  return hash(
    Buffer.concat([
      Buffer.from([0x00]),
      Buffer.from(leafDigest, 'utf8'),
    ]),
  );
};

const nodeHash = (left: Uint8Array, right: Uint8Array): Buffer =>
  hash(Buffer.concat([Buffer.from([0x01]), Buffer.from(left), Buffer.from(right)]));

const largestPowerOfTwoLessThan = (value: number): number => {
  if (!Number.isSafeInteger(value) || value <= 1) {
    return fail('tree segment must contain at least two leaves');
  }
  let power = 1;
  while (power * 2 < value) power *= 2;
  return power;
};

const assertLeaves = (leaves: readonly string[]): void => {
  if (leaves.length > MAX_TREE_LEAVES) {
    fail(`tree exceeds ${String(MAX_TREE_LEAVES)} leaves`);
  }
  for (const leaf of leaves) DigestSchema.parse(leaf);
};

interface TreeContext {
  readonly leaves: readonly Buffer[];
  readonly roots: Map<string, Buffer>;
}

const rootForRange = (
  context: TreeContext,
  start: number,
  end: number,
): Buffer => {
  const cacheKey = `${String(start)}:${String(end)}`;
  const cached = context.roots.get(cacheKey);
  if (cached !== undefined) return cached;
  const length = end - start;
  let root: Buffer;
  if (length === 0) {
    root = hash(new Uint8Array());
  } else if (length === 1) {
    root = context.leaves[start]!;
  } else {
    const split = largestPowerOfTwoLessThan(length);
    root = nodeHash(
      rootForRange(context, start, start + split),
      rootForRange(context, start + split, end),
    );
  }
  context.roots.set(cacheKey, root);
  return root;
};

const treeContext = (leafDigests: readonly string[]): TreeContext => {
  assertLeaves(leafDigests);
  return {
    leaves: leafDigests.map(leafHash),
    roots: new Map<string, Buffer>(),
  };
};

export const merkleTreeRoot = (
  leafDigests: readonly string[],
): `sha256:${string}` => {
  const context = treeContext(leafDigests);
  return digestFromHash(rootForRange(context, 0, leafDigests.length));
};

/**
 * Streaming producer path for RFC 9162 roots. The frontier representation is
 * intentionally different from the recursive batch implementation so P1 can
 * continuously compare two construction strategies.
 */
export class IncrementalMerkleAccumulator {
  #leafCount = 0;
  readonly #frontier: Array<Buffer | undefined> = [];

  get leafCount(): number {
    return this.#leafCount;
  }

  append(leafDigest: string): void {
    if (this.#leafCount >= MAX_TREE_LEAVES) {
      fail(`tree exceeds ${String(MAX_TREE_LEAVES)} leaves`);
    }
    let node = leafHash(leafDigest);
    let occupied = this.#leafCount;
    let height = 0;
    while ((occupied & 1) === 1) {
      const left = this.#frontier[height];
      if (left === undefined) fail('incremental Merkle frontier is inconsistent');
      node = nodeHash(
        left ?? fail('incremental Merkle frontier is inconsistent'),
        node,
      );
      this.#frontier[height] = undefined;
      occupied >>= 1;
      height += 1;
    }
    this.#frontier[height] = node;
    this.#leafCount += 1;
  }

  root(): `sha256:${string}` {
    if (this.#leafCount === 0) return digestFromHash(hash(new Uint8Array()));
    let accumulator: Buffer | undefined;
    for (const subtree of this.#frontier) {
      if (subtree === undefined) continue;
      accumulator =
        accumulator === undefined
          ? subtree
          : nodeHash(subtree, accumulator);
    }
    if (accumulator === undefined) fail('incremental Merkle root is missing');
    return digestFromHash(
      accumulator ?? fail('incremental Merkle root is missing'),
    );
  }
}

export const incrementalMerkleTreeRoot = (
  leafDigests: readonly string[],
): `sha256:${string}` => {
  const accumulator = new IncrementalMerkleAccumulator();
  for (const leafDigest of leafDigests) accumulator.append(leafDigest);
  return accumulator.root();
};

const inclusionPath = (
  context: TreeContext,
  leafIndex: number,
  start: number,
  end: number,
): readonly Buffer[] => {
  const length = end - start;
  if (length === 1) return [];
  const split = largestPowerOfTwoLessThan(length);
  const boundary = start + split;
  return leafIndex < boundary
    ? [
        ...inclusionPath(context, leafIndex, start, boundary),
        rootForRange(context, boundary, end),
      ]
    : [
        ...inclusionPath(context, leafIndex, boundary, end),
        rootForRange(context, start, boundary),
      ];
};

export const createInclusionProof = (
  leafDigests: readonly string[],
  leafIndex: number,
): InclusionProof => {
  if (leafDigests.length === 0) fail('cannot prove inclusion in an empty tree');
  if (
    !Number.isSafeInteger(leafIndex) ||
    leafIndex < 0 ||
    leafIndex >= leafDigests.length
  ) {
    fail('leaf index is outside the tree');
  }
  const context = treeContext(leafDigests);
  return cloneAndFreezeJson(
    InclusionProofSchema.parse({
      protocol: INCLUSION_PROOF_PROTOCOL,
      leaf_digest: leafDigests[leafIndex],
      leaf_index: leafIndex,
      tree_size: leafDigests.length,
      audit_path: inclusionPath(context, leafIndex, 0, leafDigests.length).map(
        digestFromHash,
      ),
    }),
  ) as InclusionProof;
};

export const verifyInclusionProof = (
  rawProof: unknown,
  expectedRoot: string,
): boolean => {
  let proof: InclusionProof;
  let root: Buffer;
  try {
    proof = InclusionProofSchema.parse(rawProof);
    root = leafHash(proof.leaf_digest);
    DigestSchema.parse(expectedRoot);
  } catch {
    return false;
  }
  if (proof.leaf_index >= proof.tree_size) return false;
  let nodeIndex = proof.leaf_index;
  let lastNode = proof.tree_size - 1;
  for (const siblingDigest of proof.audit_path) {
    if (lastNode === 0) return false;
    const sibling = hashFromDigest(siblingDigest);
    if ((nodeIndex & 1) === 1 || nodeIndex === lastNode) {
      root = nodeHash(sibling, root);
      while ((nodeIndex & 1) === 0 && nodeIndex !== 0) {
        nodeIndex >>= 1;
        lastNode >>= 1;
      }
    } else {
      root = nodeHash(root, sibling);
    }
    nodeIndex >>= 1;
    lastNode >>= 1;
  }
  return lastNode === 0 && digestFromHash(root) === expectedRoot;
};

const consistencySubproof = (
  context: TreeContext,
  oldSize: number,
  start: number,
  end: number,
  completeSubtree: boolean,
): readonly Buffer[] => {
  const length = end - start;
  if (oldSize === length) {
    return completeSubtree ? [] : [rootForRange(context, start, end)];
  }
  const split = largestPowerOfTwoLessThan(length);
  const boundary = start + split;
  return oldSize <= split
    ? [
        ...consistencySubproof(
          context,
          oldSize,
          start,
          boundary,
          completeSubtree,
        ),
        rootForRange(context, boundary, end),
      ]
    : [
        ...consistencySubproof(
          context,
          oldSize - split,
          boundary,
          end,
          false,
        ),
        rootForRange(context, start, boundary),
      ];
};

export const createConsistencyProof = (
  leafDigests: readonly string[],
  oldTreeSize: number,
): ConsistencyProof => {
  if (
    !Number.isSafeInteger(oldTreeSize) ||
    oldTreeSize <= 0 ||
    oldTreeSize > leafDigests.length
  ) {
    fail('old tree size must be within the non-empty new tree');
  }
  const context = treeContext(leafDigests);
  return cloneAndFreezeJson(
    ConsistencyProofSchema.parse({
      protocol: CONSISTENCY_PROOF_PROTOCOL,
      old_tree_size: oldTreeSize,
      new_tree_size: leafDigests.length,
      path: consistencySubproof(
        context,
        oldTreeSize,
        0,
        leafDigests.length,
        true,
      ).map(digestFromHash),
    }),
  ) as ConsistencyProof;
};

export const verifyConsistencyProof = (
  rawProof: unknown,
  oldRootDigest: string,
  newRootDigest: string,
): boolean => {
  let proof: ConsistencyProof;
  let oldRoot: Buffer;
  let newRoot: Buffer;
  try {
    proof = ConsistencyProofSchema.parse(rawProof);
    oldRoot = hashFromDigest(oldRootDigest);
    newRoot = hashFromDigest(newRootDigest);
  } catch {
    return false;
  }
  if (proof.old_tree_size === proof.new_tree_size) {
    return proof.path.length === 0 && oldRoot.equals(newRoot);
  }

  let oldNode = proof.old_tree_size - 1;
  let newNode = proof.new_tree_size - 1;
  while ((oldNode & 1) === 1) {
    oldNode >>= 1;
    newNode >>= 1;
  }

  let pathIndex = 0;
  let oldAccumulator: Buffer;
  let newAccumulator: Buffer;
  if (oldNode === 0) {
    oldAccumulator = oldRoot;
    newAccumulator = oldRoot;
  } else {
    const first = proof.path[pathIndex];
    if (first === undefined) return false;
    oldAccumulator = hashFromDigest(first);
    newAccumulator = oldAccumulator;
    pathIndex += 1;
  }

  for (; pathIndex < proof.path.length; pathIndex += 1) {
    if (newNode === 0) return false;
    const sibling = hashFromDigest(proof.path[pathIndex]!);
    if ((oldNode & 1) === 1 || oldNode === newNode) {
      oldAccumulator = nodeHash(sibling, oldAccumulator);
      newAccumulator = nodeHash(sibling, newAccumulator);
      while ((oldNode & 1) === 0 && oldNode !== 0) {
        oldNode >>= 1;
        newNode >>= 1;
      }
    } else {
      newAccumulator = nodeHash(newAccumulator, sibling);
    }
    oldNode >>= 1;
    newNode >>= 1;
  }

  return (
    newNode === 0 &&
    oldAccumulator.equals(oldRoot) &&
    newAccumulator.equals(newRoot)
  );
};
