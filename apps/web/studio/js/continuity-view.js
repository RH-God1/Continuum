import { proofValue, redactText } from './redact.js';

/** @param {unknown} scopePath */
const scopeLane = (scopePath) => {
  const segments = String(scopePath ?? '').split('/').filter(Boolean);
  const index = segments.indexOf('tasks');
  return index === -1 ? '' : segments[index + 1] ?? '';
};

/**
 * Phase G2 — maps the server's continuity view (the four objects) into
 * display-safe view models. Only `api.js` calls this; components never see
 * server shapes.
 * @param {any} dto
 */
const constraintClassOfType = (value) => (['constraint', 'mistake', 'hard'].includes(String(value)) ? 'hard' : 'soft');

export const continuityView = (dto) => {
  const ordinalOf = new Map((dto.constraints ?? []).map((c) => [c.memoryId, c.correctionOrdinal]));
  const constraintById = new Map((dto.constraints ?? []).map((c) => [String(c.memoryId), { class: constraintClassOfType(c.type ?? c.class), statement: String(c.statement ?? c.canonicalClaim ?? '') }]));
  return Object.freeze({
    constraints: Object.freeze((dto.constraints ?? []).map((c) => Object.freeze({
      id: String(c.memoryId), key: proofValue(c.memoryId), class: String(c.class), kind: redactText(c.type), subject: redactText(c.subject),
      statement: redactText(c.statement), scope: redactText(c.scopePath), lane: redactText(scopeLane(c.scopePath)), status: String(c.status),
      source: String(c.source), ordinal: c.correctionOrdinal, expiresAt: c.expiresAt ?? null, supersededBy: c.supersededBy ?? null, since: c.validFrom,
    }))),
    resolutions: Object.freeze((dto.resolutions ?? []).map((r) => Object.freeze({
      lane: redactText(r.platform), scope: redactText(r.scopePath),
      applied: Object.freeze((r.resolution?.applied ?? []).map((a) => Object.freeze({ id: String(a.memoryId), class: String(a.class), statement: redactText(a.statement), tier: a.tier }))),
      suppressed: Object.freeze((r.resolution?.suppressed ?? []).map((x) => Object.freeze({ id: String(x.memoryId), class: String(x.class), reason: String(x.reason), detail: redactText(x.detail) }))),
    }))),
    proposals: Object.freeze((dto.proposals ?? []).map((p) => Object.freeze({
      id: String(p.proposalId), key: proofValue(p.proposalId), status: String(p.status), platform: redactText(p.proposedAction?.platform ?? ''), lane: redactText(scopeLane(p.proposedAction?.scopePath)),
      whyThis: redactText(p.whyThis), whyNow: redactText(p.whyNow), reliesOn: Object.freeze((p.reliesOn ?? []).map(proofValue)), worthAttentionBecause: redactText(p.worthAttentionBecause),
      proposedTime: p.proposedTime, predecessor: redactText(scopeLane(p.trigger?.scopePath ?? '')), verdict: String(p.validation?.verdict ?? ''), verdictReason: redactText(p.validation?.reasons?.[0] ?? ''), authorization: p.authorizationRef ? proofValue(p.authorizationRef) : null,
      decision: p.decision ? Object.freeze({ at: p.decision.at, reason: redactText(p.decision.reason ?? '') }) : null,
      // Phase H (WS-8 P0 slice): the boundaries this proposal was shaped by — reliesOn[] ∩ known constraints.
      governedBy: Object.freeze((p.reliesOn ?? []).filter((id) => ordinalOf.has(id) || constraintById.has(id)).map((id) => Object.freeze({ id: String(id), ordinal: ordinalOf.get(id) ?? null, class: constraintById.get(id)?.class ?? 'soft', statement: redactText(constraintById.get(id)?.statement ?? '') }))),
    }))),
    abstentions: Object.freeze((dto.abstentions ?? []).map((a) => Object.freeze({
      id: String(a.abstentionId), reason: String(a.reason), detail: redactText(a.detail), constraint: a.suppressingConstraintRef ? proofValue(a.suppressingConstraintRef) : null,
      constraintOrdinal: a.suppressingConstraintRef ? ordinalOf.get(a.suppressingConstraintRef) ?? null : null, at: a.createdAt, lane: redactText(scopeLane(a.trigger?.scopePath)),
    }))),
    authorizations: Object.freeze((dto.authorizations ?? []).map((x) => Object.freeze({
      id: String(x.authorizationId), key: proofValue(x.authorizationId), scope: redactText(scopeLane(x.scopePath)), class: String(x.class), status: String(x.status), expiresAt: x.expiresAt, revokedAt: x.revokedAt ?? null, maxPerDay: x.limits?.maxPerDay ?? null, createdAt: x.createdAt,
    }))),
    outcomes: Object.freeze((dto.outcomes ?? []).map((o) => Object.freeze({
      actionKey: proofValue(o.actionId), status: String(o.status), reason: redactText(o.reason ?? ''), lane: redactText(scopeLane(o.scopePath)), settledAt: o.settledAt, regenerated: Number(o.regenerated ?? 0),
      shapedBy: Object.freeze((o.resolution?.applied ?? []).map((a) => Object.freeze({ id: String(a.memoryId), ordinal: ordinalOf.get(a.memoryId) ?? null, class: String(a.class), statement: redactText(a.statement) }))),
      suppressed: Object.freeze((o.resolution?.suppressed ?? []).map((x) => Object.freeze({ id: String(x.memoryId), reason: String(x.reason), detail: redactText(x.detail) }))),
    }))),
    attention: Object.freeze({ count: Number(dto.attention?.count ?? 0), pendingConfirmations: Number(dto.attention?.pendingConfirmations ?? 0), pendingProposals: Number(dto.attention?.pendingProposals ?? 0), budget: Number(dto.attention?.budget ?? 3) }),
  });
};
