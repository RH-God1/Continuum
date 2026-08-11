import type { KeyObject } from 'node:crypto';

import {
  canonicalJson,
  cloneAndFreezeJson,
  type JsonValue,
} from '@continuum/memory-kernel';

import {
  BUNDLE_MANIFEST_PROTOCOL,
  BUNDLE_PROTOCOL,
  MAX_BUNDLE_BYTES,
  REQUIRED_NON_CLAIMS,
} from './constants.js';
import { assertClaimRecordIntegrity } from './claim.js';
import {
  assertCheckpointRecordIntegrity,
  assertCheckpointSuccessor,
  assertStatusSnapshotIntegrity,
  assertTransparencyReceiptIntegrity,
} from './evidence.js';
import {
  canonicalBytes,
  canonicalObjectDigest,
  compareCanonicalStrings,
  digestBytes,
  parseCanonicalJsonBytes,
  type Sha256Digest,
} from './encoding.js';
import {
  BundleManifestSchema,
  BundleObjectDescriptorSchema,
  BundlePayloadSchema,
  SealBundleSchema,
  type BundlePayload,
  type SealBundle,
} from './schemas.js';
import { signSignatureEvidence } from './signatures.js';

const fail = (message: string): never => {
  throw new Error(message);
};

type BundleObjectDescriptor = ReturnType<
  typeof BundleObjectDescriptorSchema.parse
>;

const safeDigestToken = (digest: string): string => digest.replace(':', '-');

const descriptor = (
  objectId: string,
  mediaType: string,
  value: unknown,
): BundleObjectDescriptor => {
  const bytes = canonicalBytes(value);
  return {
    object_id: objectId,
    media_type: mediaType,
    sha256: digestBytes(bytes),
    byte_length: bytes.byteLength,
  };
};

export const describeBundlePayloadObjects = (
  payload: BundlePayload,
): readonly BundleObjectDescriptor[] =>
  Object.freeze(
    [
      ...payload.claims.map((record) =>
        descriptor(
          `claim/${safeDigestToken(record.claim_digest)}`,
          'application/vnd.continuum.colophon.claim+json;profile=experimental-1',
          record,
        ),
      ),
      ...payload.signatures.map((signature) =>
        descriptor(
          `signature/${signature.evidence_id}`,
          'application/vnd.continuum.colophon.signature-evidence+json;profile=experimental-1',
          signature,
        ),
      ),
      ...payload.transparency_receipts.map((receipt) =>
        descriptor(
          `transparency-receipt/${receipt.payload.receipt_id}`,
          'application/vnd.continuum.colophon.transparency-receipt+json;profile=experimental-1',
          receipt,
        ),
      ),
      ...payload.status_snapshots.map((snapshot) =>
        descriptor(
          `status-snapshot/${snapshot.payload.snapshot_id}`,
          'application/vnd.continuum.colophon.status-snapshot+json;profile=experimental-1',
          snapshot,
        ),
      ),
      descriptor(
        `audience-binding/${payload.bundle_id}`,
        'application/vnd.continuum.colophon.audience-binding+json;profile=experimental-1',
        payload.audience_binding,
      ),
      descriptor(
        `checkpoint/${safeDigestToken(payload.checkpoint.checkpoint_digest)}`,
        'application/vnd.continuum.colophon.checkpoint+json;profile=experimental-1',
        payload.checkpoint,
      ),
      ...(payload.previous_checkpoint === null
        ? []
        : [
            descriptor(
              `previous-checkpoint/${safeDigestToken(payload.previous_checkpoint.checkpoint_digest)}`,
              'application/vnd.continuum.colophon.checkpoint+json;profile=experimental-1',
              payload.previous_checkpoint,
            ),
          ]),
      descriptor(
        `checkpoint-signature/${payload.checkpoint_signature.evidence_id}`,
        'application/vnd.continuum.colophon.signature-evidence+json;profile=experimental-1',
        payload.checkpoint_signature,
      ),
      descriptor(
        `inclusion-proof/${safeDigestToken(payload.inclusion_proof.leaf_digest)}`,
        'application/vnd.continuum.colophon.inclusion-proof+json;profile=experimental-1',
        payload.inclusion_proof,
      ),
      ...(payload.consistency_proof === null
        ? []
        : [
            descriptor(
              `consistency-proof/${safeDigestToken(payload.checkpoint.checkpoint_digest)}`,
              'application/vnd.continuum.colophon.consistency-proof+json;profile=experimental-1',
              payload.consistency_proof,
            ),
          ]),
      descriptor(
        `leakage-report/${payload.bundle_id}`,
        'application/vnd.continuum.colophon.leakage-report+json;profile=experimental-1',
        payload.leakage_report,
      ),
      descriptor(
        `non-claims/${payload.bundle_id}`,
        'application/vnd.continuum.colophon.non-claims+json;profile=experimental-1',
        payload.non_claims,
      ),
      descriptor(
        `signer-policy/${payload.signer_policy.policy_version}`,
        'application/vnd.continuum.colophon.signer-policy+json;profile=experimental-1',
        payload.signer_policy,
      ),
    ].sort((left, right) =>
      compareCanonicalStrings(left.object_id, right.object_id),
    ),
  );

export const bundleManifestDigest = (raw: unknown): Sha256Digest =>
  canonicalObjectDigest(
    'continuum.colophon.bundle-manifest.v1',
    BundleManifestSchema.parse(raw) as unknown as JsonValue,
  );

const disclosedTimePrecision = (
  payload: BundlePayload,
): BundlePayload['leakage_report']['time_precision'] => {
  const buckets = [
    ...payload.claims.flatMap((record) => [
      record.claim.created_at_bucket,
      record.claim.valid_from_bucket,
      record.claim.valid_until_bucket,
    ]),
    payload.checkpoint.checkpoint.created_at_bucket,
    payload.previous_checkpoint?.checkpoint.created_at_bucket ?? null,
  ].filter((value): value is string => value !== null);
  let precision: BundlePayload['leakage_report']['time_precision'] = 'day';
  for (const bucket of buckets) {
    const timestamp = new Date(bucket);
    if (
      timestamp.getUTCSeconds() !== 0 ||
      timestamp.getUTCMilliseconds() !== 0
    ) {
      return 'exact';
    }
    if (timestamp.getUTCMinutes() !== 0) precision = 'minute';
    else if (timestamp.getUTCHours() !== 0 && precision === 'day') {
      precision = 'hour';
    }
  }
  return precision;
};

const normalizePayload = (raw: BundlePayload): BundlePayload => {
  const requiredNonClaims = [...REQUIRED_NON_CLAIMS].sort(
    compareCanonicalStrings,
  );
  const hiddenCommitments = new Set(
    raw.claims.flatMap((record) => record.claim.object_commitments),
  );
  return cloneAndFreezeJson(
    BundlePayloadSchema.parse({
      ...raw,
      claims: [...raw.claims].sort((left, right) =>
        compareCanonicalStrings(left.claim_digest, right.claim_digest),
      ),
      signatures: [...raw.signatures].sort((left, right) =>
        compareCanonicalStrings(left.evidence_id, right.evidence_id),
      ),
      transparency_receipts: [...raw.transparency_receipts].sort((left, right) =>
        compareCanonicalStrings(
          left.payload.receipt_id,
          right.payload.receipt_id,
        ),
      ),
      status_snapshots: [...raw.status_snapshots].sort((left, right) =>
        compareCanonicalStrings(
          left.payload.snapshot_id,
          right.payload.snapshot_id,
        ),
      ),
      leakage_report: {
        ...raw.leakage_report,
        disclosed_claim_count: raw.claims.length,
        disclosed_event_count: raw.claims.length,
        time_precision: disclosedTimePrecision(raw),
        work_tree_size_disclosed: true,
        transparency_log_position_disclosed: true,
        stable_identity_linkability: 'unknown',
        cross_bundle_linkability: 'possible',
        cross_work_linkability: 'possible',
        work_relationships_disclosed: true,
        content_openings_disclosed: 0,
        summary_openings_disclosed: 0,
        hidden_content_commitments_count: hiddenCommitments.size,
        unproven_claims: requiredNonClaims,
      },
      non_claims: requiredNonClaims,
    }),
  ) as BundlePayload;
};

export const compileSealBundle = (input: {
  readonly payload: BundlePayload;
  readonly compilerPrincipalId: string;
  readonly compilerSignedAt: string;
  readonly compilerPrivateKey: KeyObject;
}): SealBundle => {
  const payload = normalizePayload(input.payload);
  for (const record of payload.claims) assertClaimRecordIntegrity(record);
  assertCheckpointRecordIntegrity(payload.checkpoint);
  if (payload.previous_checkpoint === null) {
    if (
      payload.checkpoint.checkpoint.checkpoint_sequence !== 1 ||
      payload.checkpoint.checkpoint.previous_checkpoint_digest !== null ||
      payload.consistency_proof !== null
    ) {
      fail('only a sequence-1 genesis checkpoint may omit predecessor evidence');
    }
  } else {
    if (payload.consistency_proof === null) {
      fail('non-genesis checkpoint requires a consistency proof');
    }
    assertCheckpointSuccessor(
      payload.previous_checkpoint,
      payload.checkpoint,
      payload.consistency_proof,
    );
  }
  for (const receipt of payload.transparency_receipts) {
    assertTransparencyReceiptIntegrity(receipt);
  }
  for (const snapshot of payload.status_snapshots) {
    assertStatusSnapshotIntegrity(snapshot);
  }
  const payloadBytes = canonicalBytes(payload);
  const objects = describeBundlePayloadObjects(payload);
  const manifest = BundleManifestSchema.parse({
    protocol: BUNDLE_MANIFEST_PROTOCOL,
    payload_sha256: digestBytes(payloadBytes),
    payload_byte_length: payloadBytes.byteLength,
    object_count: objects.length,
    objects,
  });
  const manifestDigest = bundleManifestDigest(manifest);
  const compilerSignature = signSignatureEvidence(
    {
      evidenceType: 'bundle_compiler_signature',
      subjectDigest: manifestDigest,
      signerPrincipalId: input.compilerPrincipalId,
      signerRole: 'controller',
      signedAt: input.compilerSignedAt,
    },
    input.compilerPrivateKey,
  );
  const bundle = cloneAndFreezeJson(
    SealBundleSchema.parse({
      protocol: BUNDLE_PROTOCOL,
      manifest,
      payload,
      compiler_signature: compilerSignature,
    }),
  ) as SealBundle;
  if (canonicalBytes(bundle).byteLength > MAX_BUNDLE_BYTES) {
    fail(`bundle exceeds ${String(MAX_BUNDLE_BYTES)} bytes`);
  }
  return bundle;
};

export const assertSealBundleIntegrity = (raw: unknown): SealBundle => {
  const bundle = SealBundleSchema.parse(raw);
  if (canonicalBytes(bundle).byteLength > MAX_BUNDLE_BYTES) {
    fail(`bundle exceeds ${String(MAX_BUNDLE_BYTES)} bytes`);
  }
  if (
    canonicalJson(normalizePayload(bundle.payload)) !==
    canonicalJson(bundle.payload)
  ) {
    fail('bundle leakage report or canonical payload normalization mismatch');
  }
  const payloadBytes = canonicalBytes(bundle.payload);
  if (digestBytes(payloadBytes) !== bundle.manifest.payload_sha256) {
    fail('bundle payload digest mismatch');
  }
  if (payloadBytes.byteLength !== bundle.manifest.payload_byte_length) {
    fail('bundle payload byte length mismatch');
  }
  const expectedObjects = describeBundlePayloadObjects(bundle.payload);
  if (canonicalJson(expectedObjects) !== canonicalJson(bundle.manifest.objects)) {
    fail('bundle manifest object descriptors mismatch');
  }
  if (bundle.manifest.object_count !== expectedObjects.length) {
    fail('bundle manifest object count mismatch');
  }
  const expectedManifestDigest = bundleManifestDigest(bundle.manifest);
  if (
    bundle.compiler_signature.evidence_type !== 'bundle_compiler_signature' ||
    bundle.compiler_signature.signer_role !== 'controller' ||
    bundle.compiler_signature.subject_digest !== expectedManifestDigest
  ) {
    fail('bundle compiler signature binding mismatch');
  }
  for (const record of bundle.payload.claims) assertClaimRecordIntegrity(record);
  const checkpoint = assertCheckpointRecordIntegrity(bundle.payload.checkpoint);
  if (bundle.payload.previous_checkpoint === null) {
    if (
      checkpoint.checkpoint.checkpoint_sequence !== 1 ||
      checkpoint.checkpoint.previous_checkpoint_digest !== null ||
      bundle.payload.consistency_proof !== null
    ) {
      fail('only a sequence-1 genesis checkpoint may omit predecessor evidence');
    }
  } else {
    if (bundle.payload.consistency_proof === null) {
      fail('non-genesis checkpoint requires a consistency proof');
    }
    assertCheckpointSuccessor(
      bundle.payload.previous_checkpoint,
      checkpoint,
      bundle.payload.consistency_proof,
    );
  }
  if (
    bundle.payload.checkpoint_signature.evidence_type !==
      'checkpoint_signature' ||
    bundle.payload.checkpoint_signature.signer_role !== 'controller' ||
    bundle.payload.checkpoint_signature.subject_digest !==
      checkpoint.checkpoint_digest ||
    bundle.payload.checkpoint_signature.key_id !== checkpoint.checkpoint.signing_key_id
  ) {
    fail('checkpoint signature binding mismatch');
  }
  for (const receipt of bundle.payload.transparency_receipts) {
    assertTransparencyReceiptIntegrity(receipt);
  }
  for (const snapshot of bundle.payload.status_snapshots) {
    assertStatusSnapshotIntegrity(snapshot);
  }
  return cloneAndFreezeJson(bundle) as SealBundle;
};

export const serializeSealBundle = (raw: unknown): Uint8Array => {
  const bytes = canonicalBytes(assertSealBundleIntegrity(raw));
  if (bytes.byteLength > MAX_BUNDLE_BYTES) {
    fail(`bundle exceeds ${String(MAX_BUNDLE_BYTES)} bytes`);
  }
  return bytes;
};

export const parseSealBundleBytes = (bytes: Uint8Array): SealBundle =>
  assertSealBundleIntegrity(parseCanonicalJsonBytes(bytes, MAX_BUNDLE_BYTES));
