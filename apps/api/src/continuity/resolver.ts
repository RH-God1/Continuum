/**
 * Constraint resolver (Phase G2 · D1/D2/INV-4/INV-5) — pure, deterministic.
 *
 * A Constraint is a human-approved memory record: hard = type `constraint`
 * or `mistake` (a rejected pattern), soft = type `preference`. Its scope is
 * the record's `scopePath`, its expiry `validUntil`, its supersession the
 * record's `supersedes`/`supersededBy`. Provenance (`source`) comes from the
 * continuity store's constraint metadata; a record without metadata is
 * treated as `explicit_statement` (it went through the human review gate).
 *
 * Resolution for a target scope:
 *   in scope (record scope is the target or an ancestor of it) AND active AND
 *   unexpired AND same workspace →
 *   precedence: explicit_supersede > narrower_scope > explicit > inferred >
 *   recency (recency only tie-breaks within a tier) →
 *   ALL hard constraints in scope apply; the soft governing set is capped at
 *   K = 5 by precedence → { applied[], suppressed[] + reasons }.
 *
 * Nothing here grants power: constraints only tighten (INV-1 lives in the
 * validator, which never reads this output for authorization).
 */
export type ConstraintClass = 'hard' | 'soft';
export type ConstraintSource =
  | 'explicit_correction'
  | 'explicit_statement'
  | 'decline_reason'
  | 'inferred';

export interface ResolvableRecord {
  readonly memoryId: string;
  readonly workspaceId: string;
  readonly version: number;
  readonly type: string;
  readonly subject: string;
  readonly canonicalClaim: string;
  readonly scopePath: string;
  readonly status: string;
  readonly validFrom: string;
  readonly validUntil?: string;
  readonly supersedes: readonly string[];
  readonly supersededBy?: string;
  readonly createdAt: string;
}

export interface ConstraintMeta {
  readonly memoryId: string;
  readonly source: ConstraintSource;
}

export interface AppliedConstraint {
  readonly memoryId: string;
  readonly version: number;
  readonly class: ConstraintClass;
  readonly scopePath: string;
  readonly source: ConstraintSource;
  readonly statement: string;
  readonly subject: string;
  readonly tier: PrecedenceTier;
}

export type SuppressionReason =
  | 'other_workspace'
  | 'not_active'
  | 'expired'
  | 'not_yet_valid'
  | 'out_of_scope'
  | 'superseded'
  | 'soft_cap_exceeded';

export interface SuppressedConstraint {
  readonly memoryId: string;
  readonly version: number;
  readonly class: ConstraintClass;
  readonly scopePath: string;
  readonly reason: SuppressionReason;
  readonly detail: string;
}

export interface Resolution {
  readonly protocol: 'continuum.constraint-resolution.v1';
  readonly workspaceId: string;
  readonly scopePath: string;
  readonly resolvedAt: string;
  readonly softCap: number;
  readonly applied: readonly AppliedConstraint[];
  readonly suppressed: readonly SuppressedConstraint[];
}

export type PrecedenceTier = 1 | 2 | 3 | 4;
export const SOFT_GOVERNING_CAP = 5;

export const constraintClassOf = (type: string): ConstraintClass | null =>
  type === 'constraint' || type === 'mistake'
    ? 'hard'
    : type === 'preference'
      ? 'soft'
      : null;

export const scopeContains = (recordScope: string, target: string): boolean =>
  target === recordScope || target.startsWith(`${recordScope.replace(/\/+$/u, '')}/`);

const tierOf = (
  record: ResolvableRecord,
  source: ConstraintSource,
  targetScope: string,
  supersedesAnother: boolean,
): PrecedenceTier => {
  if (supersedesAnother) return 1; // explicit_supersede
  if (record.scopePath === targetScope) return 2; // narrower_scope (exact)
  if (source !== 'inferred') return 3; // explicit
  return 4; // inferred
};

const byPrecedence = (
  left: { tier: PrecedenceTier; depth: number; createdAt: string; memoryId: string },
  right: { tier: PrecedenceTier; depth: number; createdAt: string; memoryId: string },
): number =>
  left.tier - right.tier ||
  right.depth - left.depth || // narrower (deeper) scope first within a tier
  (left.createdAt < right.createdAt ? 1 : left.createdAt > right.createdAt ? -1 : 0) || // recency
  left.memoryId.localeCompare(right.memoryId);

export const resolveConstraints = (input: {
  readonly workspaceId: string;
  readonly scopePath: string;
  readonly now: string;
  readonly records: readonly ResolvableRecord[];
  readonly meta?: readonly ConstraintMeta[];
  readonly softCap?: number;
}): Resolution => {
  const softCap = input.softCap ?? SOFT_GOVERNING_CAP;
  const sourceOf = new Map((input.meta ?? []).map((entry) => [entry.memoryId, entry.source] as const));
  const applied: (AppliedConstraint & { depth: number; createdAt: string })[] = [];
  const suppressed: SuppressedConstraint[] = [];
  const candidates = input.records.filter((record) => constraintClassOf(record.type) !== null);
  for (const record of candidates) {
    const cls = constraintClassOf(record.type) as ConstraintClass;
    const base = { memoryId: record.memoryId, version: record.version, class: cls, scopePath: record.scopePath };
    if (record.workspaceId !== input.workspaceId) {
      // INV-4: another workspace's memory is never a resolver input.
      suppressed.push({ ...base, reason: 'other_workspace', detail: 'belongs to another workspace' });
      continue;
    }
    if (record.status !== 'active') {
      suppressed.push({ ...base, reason: record.supersededBy ? 'superseded' : 'not_active', detail: `status ${record.status}` });
      continue;
    }
    if (record.validUntil !== undefined && record.validUntil <= input.now) {
      suppressed.push({ ...base, reason: 'expired', detail: `expired at ${record.validUntil}` });
      continue;
    }
    if (record.validFrom > input.now) {
      suppressed.push({ ...base, reason: 'not_yet_valid', detail: `valid from ${record.validFrom}` });
      continue;
    }
    if (!scopeContains(record.scopePath, input.scopePath)) {
      suppressed.push({ ...base, reason: 'out_of_scope', detail: `${record.scopePath} does not contain ${input.scopePath}` });
      continue;
    }
    const source = sourceOf.get(record.memoryId) ?? 'explicit_statement';
    applied.push({
      ...base,
      source,
      statement: record.canonicalClaim,
      subject: record.subject,
      tier: tierOf(record, source, input.scopePath, record.supersedes.length > 0),
      depth: record.scopePath.split('/').filter(Boolean).length,
      createdAt: record.createdAt,
    });
  }
  applied.sort(byPrecedence);
  const hard = applied.filter((entry) => entry.class === 'hard');
  const soft = applied.filter((entry) => entry.class === 'soft');
  const governingSoft = soft.slice(0, softCap);
  for (const entry of soft.slice(softCap)) {
    suppressed.push({
      memoryId: entry.memoryId, version: entry.version, class: 'soft', scopePath: entry.scopePath,
      reason: 'soft_cap_exceeded', detail: `soft governing set is capped at ${String(softCap)} by precedence`,
    });
  }
  const strip = ({ depth: _d, createdAt: _c, ...rest }: AppliedConstraint & { depth: number; createdAt: string }): AppliedConstraint => rest;
  return Object.freeze({
    protocol: 'continuum.constraint-resolution.v1',
    workspaceId: input.workspaceId,
    scopePath: input.scopePath,
    resolvedAt: input.now,
    softCap,
    applied: Object.freeze([...hard, ...governingSoft].map(strip)),
    suppressed: Object.freeze(suppressed),
  });
};

/**
 * INV-5 machine-checkable hard rules. A hard constraint's claim may name
 * forbidden phrases with `forbid:"…"` (any number), `禁用词：「…」` or
 * `禁用：「…」`; a `mistake` record's quoted segments (「…」 or "…") are the
 * rejected phrasing itself.
 */
export const extractForbiddenPhrases = (record: { readonly type: string; readonly canonicalClaim: string }): readonly string[] => {
  const phrases = new Set<string>();
  for (const match of record.canonicalClaim.matchAll(/forbid:\s*"([^"]+)"/gu)) phrases.add(match[1] ?? '');
  for (const match of record.canonicalClaim.matchAll(/禁用(?:词)?[：:]\s*「([^」]+)」/gu)) phrases.add(match[1] ?? '');
  if (record.type === 'mistake') {
    for (const match of record.canonicalClaim.matchAll(/「([^」]+)」|"([^"]+)"/gu)) phrases.add(match[1] ?? match[2] ?? '');
  }
  return Object.freeze([...phrases].filter((phrase) => phrase.trim().length > 0));
};

export interface HardViolation {
  readonly memoryId: string;
  readonly phrase: string;
  readonly where: string;
}

/** Post-validation of generated text against the applied hard constraints. */
export const checkHardConstraints = (
  texts: readonly { readonly where: string; readonly text: string }[],
  hard: readonly { readonly memoryId: string; readonly type: string; readonly canonicalClaim: string }[],
): readonly HardViolation[] => {
  const violations: HardViolation[] = [];
  for (const record of hard) {
    for (const phrase of extractForbiddenPhrases(record)) {
      for (const { where, text } of texts) {
        if (text.includes(phrase)) violations.push({ memoryId: record.memoryId, phrase, where });
      }
    }
  }
  return Object.freeze(violations);
};
