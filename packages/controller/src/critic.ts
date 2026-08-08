import { CAPABILITY_REGISTRY } from './capabilities.js';

/**
 * The Independent Critic the owner's plan asked for, as executing code
 * rather than a promise to be careful.
 *
 * The failure it exists to prevent is specific: a system that proposes
 * something and then, in the same breath, calls it innovative. So the
 * critic answers one question about a claimed capability — is this
 * genuinely new, is it a recombination, or is it an existing thing wearing
 * a new name — and it answers from evidence in the repository, not from
 * the proposer's description.
 *
 * The honest limit, stated up front: this runs inside the same system that
 * built the thing. It is a *separated role*, not an independent reviewer.
 * `docs/CLAIMS.md` records `independent_review: not_performed` regardless
 * of what this returns, and `criticIsIndependent` below is hardcoded false
 * so no caller can accidentally claim otherwise.
 */

export type CriticVerdict =
  | 'ORIGINAL'
  | 'COMBINATION_INNOVATION'
  | 'EXISTING'
  | 'RENAMED_EXISTING'
  | 'UNSUPPORTED_CLAIM';

/** A separated role inside one system is not an independent reviewer. */
export const criticIsIndependent = false as const;

export interface NoveltyClaim {
  /** What is being claimed as new. */
  readonly subject: string;
  /** The claim in the proposer's own words. */
  readonly claim: string;
  /**
   * Capability ids the claim says it provides. A claim that names a
   * capability already in the registry is, at best, a re-description.
   */
  readonly claimedCapabilityIds: readonly string[];
  /**
   * Prior art the proposer acknowledges (other systems, the plan, industry
   * practice). Acknowledged prior art is what separates a recombination
   * from a rename.
   */
  readonly acknowledgedPriorArt: readonly string[];
  /**
   * The mechanism that is claimed to be new, in one sentence. Empty means
   * the claim has no described mechanism, which is unsupportable.
   */
  readonly claimedMechanism: string;
  /**
   * Evidence anchors — test names, file paths — that a reader can check.
   * A novelty claim with no checkable anchor is unsupported by definition.
   */
  readonly evidenceAnchors: readonly string[];
}

export interface CriticReview {
  readonly subject: string;
  readonly verdict: CriticVerdict;
  readonly reasons: readonly string[];
  /** Capability ids the claim names that already exist. */
  readonly preexistingCapabilityIds: readonly string[];
  readonly independent: false;
}

/**
 * Judge a novelty claim from repository evidence. Deterministic: the same
 * claim against the same registry always yields the same verdict, so the
 * review can be re-run and disagreed with rather than taken on trust.
 *
 * The ordering matters. Unsupported comes first because a claim nobody can
 * check should not be graded on its content at all.
 */
export const reviewNoveltyClaim = (claim: NoveltyClaim): CriticReview => {
  const reasons: string[] = [];
  const registered = new Set(
    CAPABILITY_REGISTRY.map((entry) => entry.capabilityId),
  );
  const preexisting = [...claim.claimedCapabilityIds]
    .filter((capabilityId) => registered.has(capabilityId))
    .sort();

  const verdict = ((): CriticVerdict => {
    if (claim.evidenceAnchors.length === 0) {
      reasons.push(
        'the claim cites no checkable anchor (test name or file path), so nothing about it can be verified or refuted',
      );
      return 'UNSUPPORTED_CLAIM';
    }
    if (claim.claimedMechanism.trim().length === 0) {
      reasons.push(
        'the claim describes no mechanism, only an outcome; an outcome with no mechanism cannot be distinguished from an existing capability',
      );
      return 'UNSUPPORTED_CLAIM';
    }
    if (
      preexisting.length > 0 &&
      preexisting.length === claim.claimedCapabilityIds.length
    ) {
      // Every capability it claims already exists. Whether that is a
      // rename or an honest restatement depends on whether the proposer
      // said so.
      if (claim.acknowledgedPriorArt.length === 0) {
        reasons.push(
          `every capability named (${preexisting.join(', ')}) is already in the registry, and the claim acknowledges no prior art — this is an existing capability presented under a new name`,
        );
        return 'RENAMED_EXISTING';
      }
      reasons.push(
        `every capability named (${preexisting.join(', ')}) is already in the registry, and the claim says so`,
      );
      return 'EXISTING';
    }
    if (claim.acknowledgedPriorArt.length > 0) {
      reasons.push(
        `the claim builds on acknowledged prior art (${claim.acknowledgedPriorArt.join('; ')}) and adds a described mechanism: ${claim.claimedMechanism}`,
      );
      return 'COMBINATION_INNOVATION';
    }
    reasons.push(
      `the claim names no pre-existing capability, acknowledges no prior art, and describes a mechanism with checkable evidence: ${claim.claimedMechanism}`,
    );
    return 'ORIGINAL';
  })();

  if (preexisting.length > 0 && verdict === 'COMBINATION_INNOVATION') {
    reasons.push(
      `note: ${preexisting.join(', ')} already exist(s); only the remainder can be new`,
    );
  }

  return Object.freeze({
    subject: claim.subject,
    verdict,
    reasons: Object.freeze(reasons),
    preexistingCapabilityIds: Object.freeze(preexisting),
    independent: criticIsIndependent,
  });
};

/**
 * Roll several reviews into the honest summary line. Deliberately
 * pessimistic in one direction only: a single unsupported claim makes the
 * whole set unsupported, because a set of claims is only as checkable as
 * its weakest member.
 */
export const summarizeCriticReviews = (
  reviews: readonly CriticReview[],
): {
  readonly counts: Readonly<Record<CriticVerdict, number>>;
  readonly headline: string;
  readonly independent: false;
} => {
  const counts: Record<CriticVerdict, number> = {
    ORIGINAL: 0,
    COMBINATION_INNOVATION: 0,
    EXISTING: 0,
    RENAMED_EXISTING: 0,
    UNSUPPORTED_CLAIM: 0,
  };
  for (const review of reviews) counts[review.verdict] += 1;
  const headline =
    counts.UNSUPPORTED_CLAIM > 0
      ? `${String(counts.UNSUPPORTED_CLAIM)} claim(s) cannot be checked at all; treat the set as unsupported until they carry evidence`
      : counts.RENAMED_EXISTING > 0
        ? `${String(counts.RENAMED_EXISTING)} claim(s) rename something that already exists`
        : counts.ORIGINAL > 0
          ? `${String(counts.ORIGINAL)} original, ${String(counts.COMBINATION_INNOVATION)} recombination(s), ${String(counts.EXISTING)} acknowledged-existing`
          : `nothing in this set is claimed as original; ${String(counts.COMBINATION_INNOVATION)} recombination(s), ${String(counts.EXISTING)} acknowledged-existing`;
  return Object.freeze({
    counts: Object.freeze(counts),
    headline,
    independent: criticIsIndependent,
  });
};
