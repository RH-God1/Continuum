import type { KeyObject } from 'node:crypto';

import { cloneAndFreezeJson, type JsonValue } from '@continuum/memory-kernel';

import {
  ConsistencyProofSchema,
  CheckpointRecordSchema,
  SignedStatusSnapshotSchema,
  SignedTransparencyReceiptSchema,
  StatusSnapshotPayloadSchema,
  TransparencyReceiptPayloadSchema,
  WorkCheckpointSchema,
  type CheckpointRecord,
  type SignedStatusSnapshot,
  type SignedTransparencyReceipt,
  type StatusSnapshotPayload,
  type TransparencyReceiptPayload,
} from './schemas.js';
import { canonicalObjectDigest, type Sha256Digest } from './encoding.js';
import { verifyConsistencyProof } from './merkle.js';
import { signSignatureEvidence } from './signatures.js';

const fail = (message: string): never => {
  throw new Error(message);
};

export const checkpointDigest = (raw: unknown): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon.checkpoint.v1',
    WorkCheckpointSchema.parse(raw) as unknown as JsonValue,
  );

export const createCheckpointRecord = (raw: unknown): CheckpointRecord => {
  const checkpoint = WorkCheckpointSchema.parse(raw);
  return cloneAndFreezeJson(
    CheckpointRecordSchema.parse({
      checkpoint,
      checkpoint_digest: checkpointDigest(checkpoint),
    }),
  ) as CheckpointRecord;
};

export const assertCheckpointRecordIntegrity = (
  raw: unknown,
): CheckpointRecord => {
  const record = CheckpointRecordSchema.parse(raw);
  if (checkpointDigest(record.checkpoint) !== record.checkpoint_digest) {
    fail('checkpoint digest mismatch');
  }
  return cloneAndFreezeJson(record) as CheckpointRecord;
};

export const assertCheckpointSuccessor = (
  rawPrevious: unknown,
  rawNext: unknown,
  consistencyProof: unknown,
): void => {
  const previous = assertCheckpointRecordIntegrity(rawPrevious);
  const next = assertCheckpointRecordIntegrity(rawNext);
  const proof = ConsistencyProofSchema.parse(consistencyProof);
  if (
    previous.checkpoint.work_subject_commitment !==
    next.checkpoint.work_subject_commitment
  ) {
    fail('checkpoint successor changed work subject');
  }
  if (
    next.checkpoint.checkpoint_sequence !==
    previous.checkpoint.checkpoint_sequence + 1
  ) {
    fail('checkpoint sequence is not the unique next sequence');
  }
  if (next.checkpoint.previous_checkpoint_digest !== previous.checkpoint_digest) {
    fail('checkpoint predecessor digest mismatch');
  }
  if (next.checkpoint.tree_size < previous.checkpoint.tree_size) {
    fail('checkpoint tree size regressed');
  }
  if (next.checkpoint.created_at_bucket < previous.checkpoint.created_at_bucket) {
    fail('checkpoint creation time regressed');
  }
  if (
    proof.old_tree_size !== previous.checkpoint.tree_size ||
    proof.new_tree_size !== next.checkpoint.tree_size
  ) {
    fail('checkpoint consistency proof tree sizes do not match checkpoints');
  }
  if (
    !verifyConsistencyProof(
      proof,
      previous.checkpoint.merkle_root,
      next.checkpoint.merkle_root,
    )
  ) {
    fail('checkpoint consistency proof failed');
  }
};

export const transparencyReceiptPayloadDigest = (
  raw: unknown,
): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon.transparency-receipt.v1',
    TransparencyReceiptPayloadSchema.parse(raw) as unknown as JsonValue,
  );

export const createSignedTransparencyReceipt = (input: {
  readonly payload: TransparencyReceiptPayload;
  readonly signerPrincipalId: string;
  readonly signedAt: string;
  readonly privateKey: KeyObject;
}): SignedTransparencyReceipt => {
  const payload = TransparencyReceiptPayloadSchema.parse(input.payload);
  const payloadDigest = transparencyReceiptPayloadDigest(payload);
  return cloneAndFreezeJson(
    SignedTransparencyReceiptSchema.parse({
      payload,
      payload_digest: payloadDigest,
      signature: signSignatureEvidence(
        {
          evidenceType: 'transparency_receipt_signature',
          subjectDigest: payloadDigest,
          signerPrincipalId: input.signerPrincipalId,
          signerRole: 'transparency_service',
          signedAt: input.signedAt,
        },
        input.privateKey,
      ),
    }),
  ) as SignedTransparencyReceipt;
};

export const assertTransparencyReceiptIntegrity = (
  raw: unknown,
): SignedTransparencyReceipt => {
  const receipt = SignedTransparencyReceiptSchema.parse(raw);
  if (transparencyReceiptPayloadDigest(receipt.payload) !== receipt.payload_digest) {
    fail('transparency receipt payload digest mismatch');
  }
  if (
    receipt.signature.evidence_type !== 'transparency_receipt_signature' ||
    receipt.signature.signer_role !== 'transparency_service' ||
    receipt.signature.subject_digest !== receipt.payload_digest
  ) {
    fail('transparency receipt signature binding mismatch');
  }
  return cloneAndFreezeJson(receipt) as SignedTransparencyReceipt;
};

export const statusSnapshotPayloadDigest = (raw: unknown): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon.status.v1',
    StatusSnapshotPayloadSchema.parse(raw) as unknown as JsonValue,
  );

export const createSignedStatusSnapshot = (input: {
  readonly payload: StatusSnapshotPayload;
  readonly signerPrincipalId: string;
  readonly signedAt: string;
  readonly privateKey: KeyObject;
}): SignedStatusSnapshot => {
  const payload = StatusSnapshotPayloadSchema.parse(input.payload);
  const payloadDigest = statusSnapshotPayloadDigest(payload);
  return cloneAndFreezeJson(
    SignedStatusSnapshotSchema.parse({
      payload,
      payload_digest: payloadDigest,
      signature: signSignatureEvidence(
        {
          evidenceType: 'status_snapshot_signature',
          subjectDigest: payloadDigest,
          signerPrincipalId: input.signerPrincipalId,
          signerRole: 'status_authority',
          signedAt: input.signedAt,
        },
        input.privateKey,
      ),
    }),
  ) as SignedStatusSnapshot;
};

export const assertStatusSnapshotIntegrity = (
  raw: unknown,
): SignedStatusSnapshot => {
  const snapshot = SignedStatusSnapshotSchema.parse(raw);
  if (statusSnapshotPayloadDigest(snapshot.payload) !== snapshot.payload_digest) {
    fail('status snapshot payload digest mismatch');
  }
  if (
    snapshot.signature.evidence_type !== 'status_snapshot_signature' ||
    snapshot.signature.signer_role !== 'status_authority' ||
    snapshot.signature.subject_digest !== snapshot.payload_digest
  ) {
    fail('status snapshot signature binding mismatch');
  }
  return cloneAndFreezeJson(snapshot) as SignedStatusSnapshot;
};
