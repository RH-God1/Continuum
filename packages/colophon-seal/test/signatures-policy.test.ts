import { generateKeyPairSync } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  createSignerPolicy,
  createTrustKey,
  createTrustStore,
  signSignatureEvidence,
  verifySignatureEvidence,
  assertPolicyMatchesClaim,
  assertTrustStoreIntegrity,
  CLAIM_PROTOCOL,
  createClaimRecord,
  requiredSignerPrincipalCount,
  workSubjectCommitment,
} from '../src/index.js';

const digest = `sha256:${'1'.repeat(64)}`;

describe('role-aware Ed25519 evidence', () => {
  it('verifies a signature only through a separately supplied authorized key', () => {
    const pair = generateKeyPairSync('ed25519');
    const key = createTrustKey({
      publicKey: pair.publicKey,
      principalId: 'steward-a',
      roles: ['economic_stakeholder'],
      validFrom: '2026-01-01T00:00:00.000Z',
      validUntil: '2027-01-01T00:00:00.000Z',
    });
    const store = createTrustStore({
      storeId: 'test-store',
      createdAt: '2026-08-10T00:00:00.000Z',
      keys: [key],
    });
    const evidence = signSignatureEvidence(
      {
        evidenceType: 'steward_attestation',
        subjectDigest: digest,
        signerPrincipalId: 'steward-a',
        signerRole: 'economic_stakeholder',
        signedAt: '2026-08-10T12:00:00.000Z',
      },
      pair.privateKey,
    );
    expect(verifySignatureEvidence(evidence, store)).toMatchObject({ valid: true });

    const tampered = structuredClone(evidence);
    tampered.subject_digest = `sha256:${'2'.repeat(64)}`;
    expect(verifySignatureEvidence(tampered, store)).toMatchObject({ valid: false });

    const impersonated = structuredClone(evidence);
    impersonated.signer_principal_id = 'steward-b';
    expect(verifySignatureEvidence(impersonated, store)).toMatchObject({
      valid: false,
      reason: 'trusted key principal does not match signer',
    });

    const renamed = structuredClone(evidence);
    renamed.evidence_id = 'sig-arbitrary-alias';
    expect(verifySignatureEvidence(renamed, store)).toMatchObject({
      valid: false,
      reason: 'evidence_id is not the deterministic evidence identity',
    });
  });

  it('fails closed for compromised, revoked, role-mismatched, or malformed trust keys', () => {
    const pair = generateKeyPairSync('ed25519');
    const evidence = signSignatureEvidence(
      {
        evidenceType: 'steward_attestation',
        subjectDigest: digest,
        signerPrincipalId: 'steward-a',
        signerRole: 'economic_stakeholder',
        signedAt: '2026-08-10T12:00:00.000Z',
      },
      pair.privateKey,
    );
    const compromisedStore = createTrustStore({
      storeId: 'compromised-store',
      createdAt: '2026-08-10T00:00:00.000Z',
      keys: [
        createTrustKey({
          publicKey: pair.publicKey,
          principalId: 'steward-a',
          roles: ['economic_stakeholder'],
          validFrom: '2026-01-01T00:00:00.000Z',
          validUntil: '2027-01-01T00:00:00.000Z',
          compromisedAt: '2026-08-10T11:59:00.000Z',
        }),
      ],
    });
    expect(verifySignatureEvidence(evidence, compromisedStore).reason).toMatch(
      /compromised/u,
    );

    const roleStore = createTrustStore({
      storeId: 'role-store',
      createdAt: '2026-08-10T00:00:00.000Z',
      keys: [
        createTrustKey({
          publicKey: pair.publicKey,
          principalId: 'steward-a',
          roles: ['artifact_approver'],
          validFrom: '2026-01-01T00:00:00.000Z',
          validUntil: '2027-01-01T00:00:00.000Z',
        }),
      ],
    });
    expect(verifySignatureEvidence(evidence, roleStore).reason).toMatch(
      /not authorized/u,
    );

    const malformed = structuredClone(roleStore);
    malformed.keys[0]!.key_id = `key-${'f'.repeat(64)}`;
    expect(() => assertTrustStoreIntegrity(malformed)).toThrow(/SPKI digest/u);
  });

  it('requires exact role and principal sets rather than signature counts', () => {
    const claim = createClaimRecord({
      protocol: CLAIM_PROTOCOL,
      claim_id: 'claim-policy-1',
      workspace_id: 'workspace-1',
      project_id: 'project-1',
      work_subject_commitment: workSubjectCommitment(Buffer.alloc(32, 4)),
      claim_type: 'revenue_split_agreed',
      claim_version: 1,
      predicate: { denominator: 100 },
      subject_refs: ['steward-a', 'steward-b'],
      object_commitments: [],
      evidence_refs: [],
      affected_principals: ['steward-a', 'steward-b'],
      required_signer_roles: ['economic_stakeholder'],
      policy_version: 'revenue-policy-v1',
      created_at_bucket: '2026-08-10T12:00:00.000Z',
      valid_from_bucket: null,
      valid_until_bucket: null,
      prior_claim_digest: null,
    });
    const exactPolicy = createSignerPolicy({
      policyVersion: 'revenue-policy-v1',
      claimType: 'revenue_split_agreed',
      requirements: [
        {
          role: 'economic_stakeholder',
          principalIds: ['steward-a', 'steward-b'],
        },
      ],
    });
    expect(() => assertPolicyMatchesClaim(claim.claim, exactPolicy)).not.toThrow();
    expect(requiredSignerPrincipalCount(exactPolicy)).toBe(2);

    const punctuationPolicy = createSignerPolicy({
      policyVersion: 'punctuation-policy-v1',
      claimType: 'controller_observation',
      requirements: [
        { role: 'controller', principalIds: ['a_1', 'a-1'] },
      ],
    });
    expect(punctuationPolicy.requirements[0]?.principal_ids).toEqual([
      'a-1',
      'a_1',
    ]);

    const missingParty = createSignerPolicy({
      policyVersion: 'revenue-policy-v1',
      claimType: 'revenue_split_agreed',
      requirements: [
        { role: 'economic_stakeholder', principalIds: ['steward-a'] },
      ],
    });
    expect(() => assertPolicyMatchesClaim(claim.claim, missingParty)).toThrow(
      /affected principals/u,
    );

    const onePrincipalInTwoRoles = createSignerPolicy({
      policyVersion: 'one-principal-policy-v1',
      claimType: 'final_artifact_approved',
      requirements: [
        { role: 'artifact_approver', principalIds: ['steward-a'] },
        { role: 'credential_holder', principalIds: ['steward-a'] },
      ],
    });
    expect(requiredSignerPrincipalCount(onePrincipalInTwoRoles)).toBe(1);

    const ineligibleClaim = createClaimRecord({
      ...claim.claim,
      claim_id: 'claim-policy-ineligible-role',
      affected_principals: ['monitor-a', 'witness-a'],
      required_signer_roles: ['monitor', 'witness'],
    });
    const ineligiblePolicy = createSignerPolicy({
      policyVersion: ineligibleClaim.claim.policy_version,
      claimType: 'revenue_split_agreed',
      requirements: [
        { role: 'monitor', principalIds: ['monitor-a'] },
        { role: 'witness', principalIds: ['witness-a'] },
      ],
    });
    expect(() =>
      assertPolicyMatchesClaim(ineligibleClaim.claim, ineligiblePolicy),
    ).toThrow(/SIGNER_ROLE_NOT_AUTHORIZED_FOR_CLAIM_TYPE/u);
  });
});
