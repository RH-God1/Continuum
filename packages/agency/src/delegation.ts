import {
  DelegationGrantSchema,
  type DelegationGrant,
  type PrincipalKind,
} from '@continuum/contracts';
import { MemoryScopePathSchema } from '@continuum/contracts';
import { cloneAndFreezeJson } from '@continuum/memory-kernel';

/**
 * Authorization needs containment, NOT the symmetric overlap used for
 * conflict detection and constraint matching. Those two directions are
 * deliberately opposite: a restrictive constraint should over-apply when in
 * doubt (overlap), while a permissive grant must under-apply (containment).
 * Reusing the overlap helper here would let a grant scoped to one project
 * authorise an action at the root, because every path overlaps '/'.
 */
export const grantScopeContains = (
  grantScopePath: string,
  requestedScopePath: string,
): boolean => {
  const grantScope = MemoryScopePathSchema.parse(grantScopePath);
  const requested = MemoryScopePathSchema.parse(requestedScopePath);
  return (
    grantScope === '/' ||
    grantScope === requested ||
    requested.startsWith(`${grantScope}/`)
  );
};

/**
 * Capability is not permission. A Mind seat reading the shared capability
 * manifest knows what the system CAN do; a delegation grant is what lets it
 * propose one of those things, scoped and expiring. Policy consumes this —
 * it is an input to the verdict, not documentation of an intent.
 *
 * Idea provenance: video_inspired (agent identity + permission separation),
 * clean-room implemented on Continuum's own principal model.
 */

export interface DelegationQuery {
  readonly principalId: string;
  readonly principalKind: PrincipalKind;
  readonly capabilityId: string;
  readonly scopePath: string;
  readonly now: string;
  /**
   * Uses already consumed per grant, from the durable receipt trail.
   *
   * Required, and required for the same reason `journalAnchorPath` became
   * required one layer up: when it was optional, omitting it made every grant
   * read as zero uses consumed, so an exhausted `maxUses: 1` grant returned
   * `granted: true`. Omission answered PERMISSIVELY. Every in-repo caller
   * already supplies it, so the risk was never a live hole — it was the public
   * contract of an exported function, waiting for the next caller.
   */
  readonly usesByGrantId: Readonly<Record<string, number>>;
}

export interface DelegationDecision {
  readonly granted: boolean;
  readonly grantId: string | null;
  readonly reason: string;
  /** Grants that matched the capability but failed another condition. */
  readonly nearMisses: readonly {
    readonly grantId: string;
    readonly reason: 'expired' | 'revoked' | 'scope' | 'exhausted' | 'principal';
  }[];
}

/**
 * A human principal needs no grant — the owner is the source of delegation,
 * not a recipient of it. Every other principal kind must hold a live,
 * in-scope, unexhausted grant naming the exact capability.
 */
export const resolveDelegation = (
  rawGrants: readonly DelegationGrant[],
  query: DelegationQuery,
): DelegationDecision => {
  if (query.principalKind === 'human') {
    return cloneAndFreezeJson({
      granted: true,
      grantId: null,
      reason: 'the owner is the source of delegation and holds no grant',
      nearMisses: [],
    }) as DelegationDecision;
  }

  const grants = rawGrants.map((grant) => DelegationGrantSchema.parse(grant));
  const nearMisses: DelegationDecision['nearMisses'][number][] = [];
  const uses = query.usesByGrantId;

  for (const grant of [...grants].sort((left, right) =>
    left.grantId.localeCompare(right.grantId),
  )) {
    if (!grant.capabilityIds.includes(query.capabilityId)) continue;
    if (grant.granteePrincipalId !== query.principalId) {
      nearMisses.push({ grantId: grant.grantId, reason: 'principal' });
      continue;
    }
    if (grant.status === 'revoked') {
      nearMisses.push({ grantId: grant.grantId, reason: 'revoked' });
      continue;
    }
    if (grant.status === 'expired' || grant.expiresAt <= query.now) {
      nearMisses.push({ grantId: grant.grantId, reason: 'expired' });
      continue;
    }
    if (!grantScopeContains(grant.scopePath, query.scopePath)) {
      nearMisses.push({ grantId: grant.grantId, reason: 'scope' });
      continue;
    }
    const consumed = uses[grant.grantId] ?? 0;
    if (grant.maxUses !== null && consumed >= grant.maxUses) {
      nearMisses.push({ grantId: grant.grantId, reason: 'exhausted' });
      continue;
    }
    return cloneAndFreezeJson({
      granted: true,
      grantId: grant.grantId,
      reason: `grant ${grant.grantId} admits ${query.capabilityId} for ${query.principalId} until ${grant.expiresAt}`,
      nearMisses,
    }) as DelegationDecision;
  }

  return cloneAndFreezeJson({
    granted: false,
    grantId: null,
    reason:
      nearMisses.length === 0
        ? `no delegation grant names ${query.capabilityId} for ${query.principalId}`
        : `every grant naming ${query.capabilityId} failed a condition (${nearMisses.map((miss) => miss.reason).join(', ')})`,
    nearMisses,
  }) as DelegationDecision;
};

/** Grants that have aged out; surfacing them is how the desk stays honest. */
export const expiredGrants = (
  rawGrants: readonly DelegationGrant[],
  now: string,
): readonly DelegationGrant[] =>
  cloneAndFreezeJson(
    rawGrants
      .map((grant) => DelegationGrantSchema.parse(grant))
      .filter((grant) => grant.status === 'active' && grant.expiresAt <= now)
      .sort((left, right) => left.grantId.localeCompare(right.grantId)),
  ) as readonly DelegationGrant[];
