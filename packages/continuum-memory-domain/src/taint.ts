import {
  ProvenanceLabelSchema,
  SourceEventSchema,
  type ProvenanceLabel,
  type SourceType,
} from '@continuum/contracts';

/**
 * ADR-002 v1 taint model: provenance is derived deterministically from
 * sourceType, so the live event log replays unchanged and the mapping is
 * itself auditable code. Types that can carry other people's words are
 * conservatively external — the live threat is legitimate permissions
 * driven by attacker-authored content, so ambiguity fails toward untrusted.
 */
const SOURCE_TYPE_PROVENANCE: Readonly<Record<SourceType, ProvenanceLabel>> = {
  manual: 'user_authored',
  note: 'user_authored',
  system: 'system_derived',
  chat: 'external_untrusted',
  meeting: 'external_untrusted',
  document: 'external_untrusted',
  external: 'external_untrusted',
};

const TAINT_SEVERITY: Readonly<Record<ProvenanceLabel, number>> = {
  user_authored: 0,
  system_derived: 1,
  external_untrusted: 2,
};

export const sourceProvenance = (rawSource: unknown): ProvenanceLabel => {
  const source = SourceEventSchema.parse(rawSource);
  return SOURCE_TYPE_PROVENANCE[source.sourceType];
};

/**
 * Taint propagates as the maximum severity across an evidence set: one
 * untrusted source taints the whole proposal.
 */
export const combineTaint = (
  labels: readonly ProvenanceLabel[],
): ProvenanceLabel => {
  let combined: ProvenanceLabel = 'user_authored';
  for (const raw of labels) {
    const label = ProvenanceLabelSchema.parse(raw);
    if (TAINT_SEVERITY[label] > TAINT_SEVERITY[combined]) combined = label;
  }
  return combined;
};

export const taintAtLeast = (
  label: ProvenanceLabel,
  threshold: ProvenanceLabel,
): boolean => TAINT_SEVERITY[label] >= TAINT_SEVERITY[threshold];
