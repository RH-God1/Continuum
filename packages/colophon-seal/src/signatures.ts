import {
  createPublicKey,
  sign as signBytes,
  verify as verifyBytes,
  type KeyObject,
} from 'node:crypto';

import { cloneAndFreezeJson, type JsonValue } from '@continuum/memory-kernel';

import {
  SIGNATURE_EVIDENCE_PROTOCOL,
  SIGNATURE_PROFILE,
  TRUST_STORE_PROTOCOL,
} from './constants.js';
import {
  canonicalBytes,
  canonicalObjectDigest,
  compareCanonicalStrings,
  decodeBase64Url,
  digestBytes,
  encodeBase64Url,
  framedMessage,
} from './encoding.js';
import {
  SignatureEvidenceSchema,
  TrustKeySchema,
  TrustStoreSchema,
  UnsignedSignatureEvidenceSchema,
  type SignatureEvidence,
  type SignerRole,
  type TrustKey,
  type TrustStore,
  type UnsignedSignatureEvidence,
} from './schemas.js';

const SIGNATURE_DOMAIN = 'continuum.colophon.signature-evidence.v1';

const fail = (message: string): never => {
  throw new Error(message);
};

const publicKeyDer = (key: KeyObject): Buffer => {
  const publicKey = key.type === 'private' ? createPublicKey(key) : key;
  if (publicKey.type !== 'public' || publicKey.asymmetricKeyType !== 'ed25519') {
    fail('experimental signature profile requires an Ed25519 public key');
  }
  return publicKey.export({ format: 'der', type: 'spki' });
};

export const publicKeySpkiBase64Url = (key: KeyObject): string =>
  encodeBase64Url(publicKeyDer(key));

export const keyIdFromPublicKey = (key: KeyObject): string =>
  `key-${digestBytes(publicKeyDer(key)).slice('sha256:'.length)}`;

export interface TrustKeyInput {
  readonly publicKey: KeyObject;
  readonly principalId: string;
  readonly roles: readonly SignerRole[];
  readonly validFrom: string;
  readonly validUntil: string;
  readonly compromisedAt?: string | null;
  readonly revokedAt?: string | null;
  readonly trustBoundaryId?: string;
}

export const createTrustKey = (input: TrustKeyInput): TrustKey => {
  const roles = [...input.roles].sort(compareCanonicalStrings);
  return cloneAndFreezeJson(
    TrustKeySchema.parse({
      key_id: keyIdFromPublicKey(input.publicKey),
      principal_id: input.principalId,
      roles,
      signature_profile: SIGNATURE_PROFILE,
      public_key_spki_base64url: publicKeySpkiBase64Url(input.publicKey),
      valid_from: input.validFrom,
      valid_until: input.validUntil,
      compromised_at: input.compromisedAt ?? null,
      revoked_at: input.revokedAt ?? null,
      trust_boundary_id: input.trustBoundaryId ?? 'unknown-trust-boundary',
    }),
  ) as TrustKey;
};

export const createTrustStore = (input: {
  readonly storeId: string;
  readonly createdAt: string;
  readonly keys: readonly TrustKey[];
}): TrustStore =>
  cloneAndFreezeJson(
    TrustStoreSchema.parse({
      protocol: TRUST_STORE_PROTOCOL,
      store_id: input.storeId,
      created_at: input.createdAt,
      keys: [...input.keys].sort((left, right) =>
        compareCanonicalStrings(left.key_id, right.key_id),
      ),
    }),
  ) as TrustStore;

export const assertTrustStoreIntegrity = (raw: unknown): TrustStore => {
  const store = TrustStoreSchema.parse(raw);
  for (const key of store.keys) {
    const spki = decodeBase64Url(key.public_key_spki_base64url);
    const publicKey = createPublicKey({ key: spki, format: 'der', type: 'spki' });
    if (publicKey.asymmetricKeyType !== 'ed25519') {
      fail(`trust key ${key.key_id} is not Ed25519`);
    }
    if (publicKeySpkiBase64Url(publicKey) !== key.public_key_spki_base64url) {
      fail(`trust key ${key.key_id} SPKI is not the canonical DER encoding`);
    }
    if (keyIdFromPublicKey(publicKey) !== key.key_id) {
      fail(`trust key ${key.key_id} does not match its SPKI digest`);
    }
  }
  return cloneAndFreezeJson(store) as TrustStore;
};

export const trustStoreDigest = (raw: unknown): `sha256:${string}` =>
  canonicalObjectDigest(
    'continuum.colophon-seal.trust-store.v1',
    assertTrustStoreIntegrity(raw) as unknown as JsonValue,
  );

export interface SignatureIntent {
  readonly evidenceType: SignatureEvidence['evidence_type'];
  readonly subjectDigest: string;
  readonly signerPrincipalId: string;
  readonly signerRole: SignerRole;
  readonly signedAt: string;
}

const evidenceIdFor = (input: {
  readonly evidenceType: SignatureIntent['evidenceType'];
  readonly subjectDigest: string;
  readonly signerPrincipalId: string;
  readonly signerRole: SignerRole;
  readonly keyId: string;
  readonly signedAt: string;
}): string => {
  const identity = canonicalObjectDigest(
    'continuum.colophon.signature-evidence-id.v1',
    {
      evidence_type: input.evidenceType,
      subject_digest: input.subjectDigest,
      signer_principal_id: input.signerPrincipalId,
      signer_role: input.signerRole,
      key_id: input.keyId,
      signed_at: input.signedAt,
    },
  );
  return `sig-${identity.slice('sha256:'.length)}`;
};

const signatureMessage = (unsigned: UnsignedSignatureEvidence): Buffer =>
  framedMessage(SIGNATURE_DOMAIN, [canonicalBytes(unsigned)]);

export const signSignatureEvidence = (
  intent: SignatureIntent,
  privateKey: KeyObject,
): SignatureEvidence => {
  if (privateKey.type !== 'private' || privateKey.asymmetricKeyType !== 'ed25519') {
    fail('experimental signature profile requires an Ed25519 private key');
  }
  const keyId = keyIdFromPublicKey(privateKey);
  const unsigned = UnsignedSignatureEvidenceSchema.parse({
    protocol: SIGNATURE_EVIDENCE_PROTOCOL,
    evidence_id: evidenceIdFor({
      evidenceType: intent.evidenceType,
      subjectDigest: intent.subjectDigest,
      signerPrincipalId: intent.signerPrincipalId,
      signerRole: intent.signerRole,
      keyId,
      signedAt: intent.signedAt,
    }),
    evidence_type: intent.evidenceType,
    subject_digest: intent.subjectDigest,
    signer_principal_id: intent.signerPrincipalId,
    signer_role: intent.signerRole,
    key_id: keyId,
    signature_profile: SIGNATURE_PROFILE,
    signed_at: intent.signedAt,
  });
  const signature = signBytes(null, signatureMessage(unsigned), privateKey);
  return cloneAndFreezeJson(
    SignatureEvidenceSchema.parse({
      ...unsigned,
      signature_base64url: encodeBase64Url(signature),
    }),
  ) as SignatureEvidence;
};

export interface SignatureVerification {
  readonly valid: boolean;
  readonly reason: string;
  readonly key: TrustKey | null;
  readonly evidence: SignatureEvidence | null;
}

const invalid = (
  reason: string,
  evidence: SignatureEvidence | null = null,
  key: TrustKey | null = null,
): SignatureVerification => ({ valid: false, reason, key, evidence });

export const verifySignatureEvidence = (
  rawEvidence: unknown,
  rawTrustStore: unknown,
): SignatureVerification => {
  let evidence: SignatureEvidence;
  let trustStore: TrustStore;
  try {
    evidence = SignatureEvidenceSchema.parse(rawEvidence);
    trustStore = TrustStoreSchema.parse(rawTrustStore);
  } catch (error) {
    return invalid(
      `signature or trust-store schema rejected: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const key = trustStore.keys.find((candidate) => candidate.key_id === evidence.key_id);
  if (key === undefined) return invalid('key_id is not trusted', evidence);
  if (key.principal_id !== evidence.signer_principal_id) {
    return invalid('trusted key principal does not match signer', evidence, key);
  }
  if (!key.roles.includes(evidence.signer_role)) {
    return invalid('trusted key is not authorized for signer role', evidence, key);
  }
  if (key.signature_profile !== evidence.signature_profile) {
    return invalid('signature profile does not match trusted key', evidence, key);
  }
  if (
    evidence.evidence_id !==
    evidenceIdFor({
      evidenceType: evidence.evidence_type,
      subjectDigest: evidence.subject_digest,
      signerPrincipalId: evidence.signer_principal_id,
      signerRole: evidence.signer_role,
      keyId: evidence.key_id,
      signedAt: evidence.signed_at,
    })
  ) {
    return invalid('evidence_id is not the deterministic evidence identity', evidence, key);
  }
  if (evidence.signed_at < key.valid_from || evidence.signed_at > key.valid_until) {
    return invalid('signature time is outside key validity', evidence, key);
  }
  if (key.compromised_at !== null && evidence.signed_at >= key.compromised_at) {
    return invalid('key was compromised at signature time', evidence, key);
  }
  if (key.revoked_at !== null && evidence.signed_at >= key.revoked_at) {
    return invalid('key was revoked at signature time', evidence, key);
  }

  try {
    const spki = decodeBase64Url(key.public_key_spki_base64url);
    const publicKey = createPublicKey({ key: spki, format: 'der', type: 'spki' });
    if (publicKey.asymmetricKeyType !== 'ed25519') {
      return invalid('trusted SPKI is not an Ed25519 key', evidence, key);
    }
    if (publicKeySpkiBase64Url(publicKey) !== key.public_key_spki_base64url) {
      return invalid('trusted SPKI is not canonical DER', evidence, key);
    }
    if (keyIdFromPublicKey(publicKey) !== key.key_id) {
      return invalid('trusted key_id does not match SPKI digest', evidence, key);
    }
    const signature = decodeBase64Url(evidence.signature_base64url);
    if (signature.byteLength !== 64) {
      return invalid('Ed25519 signature length is not 64 bytes', evidence, key);
    }
    const { signature_base64url: _signature, ...unsignedRaw } = evidence;
    const unsigned = UnsignedSignatureEvidenceSchema.parse(unsignedRaw);
    const valid = verifyBytes(
      null,
      signatureMessage(unsigned),
      publicKey,
      signature,
    );
    return valid
      ? { valid: true, reason: 'Ed25519 signature verified', key, evidence }
      : invalid('Ed25519 signature verification failed', evidence, key);
  } catch (error) {
    return invalid(
      `signature verification failed closed: ${error instanceof Error ? error.message : String(error)}`,
      evidence,
      key,
    );
  }
};
