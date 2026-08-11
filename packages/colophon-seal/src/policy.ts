import { cloneAndFreezeJson } from '@continuum/memory-kernel';

import {
  CLAIM_TYPE_ELIGIBLE_ROLES,
  SIGNER_POLICY_PROTOCOL,
} from './constants.js';
import { compareCanonicalStrings } from './encoding.js';
import {
  CanonicalClaimSchema,
  SignerPolicySchema,
  type CanonicalClaim,
  type SignerPolicy,
  type SignerRole,
} from './schemas.js';

const fail = (message: string): never => {
  throw new Error(message);
};

export interface SignerRequirementInput {
  readonly role: SignerRole;
  readonly principalIds: readonly string[];
}

export const createSignerPolicy = (input: {
  readonly policyVersion: string;
  readonly claimType: CanonicalClaim['claim_type'];
  readonly requirements: readonly SignerRequirementInput[];
}): SignerPolicy =>
  cloneAndFreezeJson(
    SignerPolicySchema.parse({
      protocol: SIGNER_POLICY_PROTOCOL,
      policy_version: input.policyVersion,
      claim_type: input.claimType,
      requirements: input.requirements
        .map((requirement) => ({
          role: requirement.role,
          principal_ids: [...requirement.principalIds].sort(
            compareCanonicalStrings,
          ),
        }))
        .sort((left, right) =>
          compareCanonicalStrings(left.role, right.role),
        ),
    }),
  ) as SignerPolicy;

export const requiredSignerPairs = (
  rawPolicy: unknown,
): readonly string[] => {
  const policy = SignerPolicySchema.parse(rawPolicy);
  return Object.freeze(
    policy.requirements.flatMap((requirement) =>
      requirement.principal_ids.map(
        (principalId) => `${requirement.role}\0${principalId}`,
      ),
    ),
  );
};

export const requiredSignerPrincipalCount = (rawPolicy: unknown): number => {
  const policy = SignerPolicySchema.parse(rawPolicy);
  return new Set(
    policy.requirements.flatMap((requirement) => requirement.principal_ids),
  ).size;
};

export const signerPair = (role: SignerRole, principalId: string): string =>
  `${role}\0${principalId}`;

export const isSignerRoleEligibleForClaimType = (
  claimType: CanonicalClaim['claim_type'],
  role: SignerRole,
): boolean =>
  (CLAIM_TYPE_ELIGIBLE_ROLES[claimType] as readonly SignerRole[]).includes(
    role,
  );

export const assertPolicyMatchesClaim = (
  rawClaim: unknown,
  rawPolicy: unknown,
): { readonly claim: CanonicalClaim; readonly policy: SignerPolicy } => {
  const claim = CanonicalClaimSchema.parse(rawClaim);
  const policy = SignerPolicySchema.parse(rawPolicy);
  if (policy.policy_version !== claim.policy_version) {
    fail('signer policy version does not match claim');
  }
  if (policy.claim_type !== claim.claim_type) {
    fail('signer policy claim type does not match claim');
  }
  for (const requirement of policy.requirements) {
    if (!isSignerRoleEligibleForClaimType(claim.claim_type, requirement.role)) {
      fail(
        `SIGNER_ROLE_NOT_AUTHORIZED_FOR_CLAIM_TYPE: ${requirement.role} cannot sign ${claim.claim_type}`,
      );
    }
  }
  const policyRoles = policy.requirements.map((requirement) => requirement.role);
  if (policyRoles.join('\0') !== claim.required_signer_roles.join('\0')) {
    fail('signer policy roles do not exactly match claim required roles');
  }
  const policyPrincipals = [
    ...new Set(
      policy.requirements.flatMap((requirement) => requirement.principal_ids),
    ),
  ].sort(compareCanonicalStrings);
  if (policyPrincipals.join('\0') !== claim.affected_principals.join('\0')) {
    fail('signer policy principals do not exactly match affected principals');
  }
  return {
    claim: cloneAndFreezeJson(claim) as CanonicalClaim,
    policy: cloneAndFreezeJson(policy) as SignerPolicy,
  };
};
