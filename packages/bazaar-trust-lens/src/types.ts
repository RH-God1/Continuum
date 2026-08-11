/**
 * Public contracts for Bazaar Trust Lens.
 *
 * The report is deliberately a capability due-diligence preview. Its labels
 * describe catalog evidence and inferred capability exposure; none of them is
 * a security verdict, equip approval, audit result, or runtime observation.
 */

export const CAPABILITY_DIMENSIONS = [
  'read',
  'write',
  'delete',
  'communicate',
  'financial',
  'authority',
] as const;

export type CapabilityDimension = (typeof CAPABILITY_DIMENSIONS)[number];

export const BLAST_RADII = [
  'local',
  'personal',
  'team',
  'public',
  'financial',
  'account_wide',
  'unknown',
] as const;

export type BlastRadius = (typeof BLAST_RADII)[number];

export type BazaarItemKind = 'app' | 'skill';
export type EvidenceKind = 'observed' | 'inferred' | 'unknown';
export type ExposureLevel =
  | 'none_observed'
  | 'low'
  | 'medium'
  | 'high'
  | 'unknown';
export type EvidenceCompleteness = 'limited' | 'partial';

export interface BazaarToolObservation {
  readonly name: string;
  readonly slug: string | null;
  readonly description: string | null;
  readonly method: string | null;
}

export interface BazaarSearchItem {
  readonly kind: BazaarItemKind;
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly provider: string | null;
  readonly tier: string | null;
  readonly source: string | null;
  readonly version: string | null;
  readonly createdAt: string | null;
  readonly equippedCount: number | null;
  readonly declaredToolCount: number | null;
}

export interface BazaarSearchPage {
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
  readonly items: readonly BazaarSearchItem[];
}

export type ToolSurfaceState = 'observed' | 'not_exposed' | 'invalid';

export interface BazaarCandidate {
  readonly kind: BazaarItemKind;
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly provider: string | null;
  readonly tier: string | null;
  readonly source: string | null;
  readonly version: string | null;
  readonly createdAt: string | null;
  readonly equippedCount: number | null;
  readonly authType: string | null;
  readonly approvedCatalogField: boolean | null;
  readonly minCoreVersion: string | null;
  readonly declaredToolCount: number | null;
  readonly tools: readonly BazaarToolObservation[];
  readonly toolSurface: ToolSurfaceState;
  readonly normalizationIssues: readonly string[];
  readonly sourceEndpoint: string;
  readonly observedAt: string;
}

export interface EvidenceEntry {
  readonly id: string;
  readonly kind: EvidenceKind;
  readonly statement: string;
  readonly sourceField: string;
  readonly toolName: string | null;
}

export interface CapabilityExposure {
  readonly dimension: CapabilityDimension;
  readonly level: ExposureLevel;
  readonly basis: EvidenceKind;
  readonly summary: string;
  readonly matchedTools: readonly string[];
  readonly evidenceIds: readonly string[];
}

export interface BlastRadiusFinding {
  readonly radius: BlastRadius;
  readonly basis: EvidenceKind;
  readonly summary: string;
  readonly evidenceIds: readonly string[];
}

export const SIGNAL_TYPES = [
  'name_capability_mismatch',
  'declared_observed_scope_mismatch',
  'sensitive_action',
  'external_side_effect',
  'source_transparency',
  'incomplete_evidence',
] as const;

export type SignalType = (typeof SIGNAL_TYPES)[number];
export type SignalFinding = 'detected' | 'not_detected' | 'indeterminate';

export interface CapabilitySignal {
  readonly type: SignalType;
  readonly finding: SignalFinding;
  readonly summary: string;
  readonly evidenceIds: readonly string[];
}

export type TransparencyState =
  | 'observed'
  | 'partial'
  | 'not_observed'
  | 'conflicting';

export interface TransparencyFinding {
  readonly field:
    | 'provider_label'
    | 'publisher_identity'
    | 'bazaar_tier'
    | 'tool_surface'
    | 'tool_schemas'
    | 'account_connection'
    | 'version_metadata'
    | 'rollback_information'
    | 'source_code';
  readonly state: TransparencyState;
  readonly summary: string;
  readonly evidenceIds: readonly string[];
}

export type CandidateExposureLabel =
  | 'LIMITED_OBSERVED_CAPABILITY_SURFACE'
  | 'MATERIAL_OBSERVED_CAPABILITY_SURFACE'
  | 'BROAD_OBSERVED_CAPABILITY_SURFACE'
  | 'INDETERMINATE';

export interface CandidateCapabilityReport {
  readonly schemaVersion: 'continuum.bazaar-trust-lens.report.v1';
  readonly reportType: 'Candidate Capability Report';
  /** Stable hash of public observable fields; excludes timestamp and endpoint. */
  readonly observableSurfaceFingerprint: `sha256:${string}`;
  readonly candidate: BazaarCandidate;
  readonly evidenceCompleteness: EvidenceCompleteness;
  readonly capabilityExposure: readonly CapabilityExposure[];
  readonly blastRadius: readonly BlastRadiusFinding[];
  readonly signals: readonly CapabilitySignal[];
  readonly transparency: readonly TransparencyFinding[];
  readonly assessment: {
    readonly label: CandidateExposureLabel;
    readonly summary: string;
  };
  readonly evidence: {
    readonly observed: readonly EvidenceEntry[];
    readonly inferred: readonly EvidenceEntry[];
    readonly unknown: readonly EvidenceEntry[];
  };
  readonly disclaimers: readonly [
    'Not a security certification.',
    'Not an audit.',
    'Not a guarantee of safety.',
    'No equip decision was made and no capability was changed.',
  ];
}

export interface CapabilityLevelDelta {
  readonly dimension: CapabilityDimension;
  readonly before: ExposureLevel;
  readonly after: ExposureLevel;
  readonly changed: boolean;
}

export interface ToolSurfaceChange {
  readonly identity: string;
  readonly before: BazaarToolObservation | null;
  readonly after: BazaarToolObservation | null;
  readonly change: 'added' | 'removed' | 'metadata_changed';
}

export interface CandidateCapabilityDelta {
  readonly protocol: 'continuum.bazaar-trust-lens.delta.v1';
  readonly candidate: {
    readonly kind: BazaarItemKind;
    readonly id: string;
    readonly nameBefore: string;
    readonly nameAfter: string;
  };
  readonly beforeFingerprint: `sha256:${string}`;
  readonly afterFingerprint: `sha256:${string}`;
  readonly changed: boolean;
  readonly version: {
    readonly before: string | null;
    readonly after: string | null;
    readonly changed: boolean;
  };
  readonly tools: readonly ToolSurfaceChange[];
  readonly capabilityLevels: readonly CapabilityLevelDelta[];
  readonly assessment: {
    readonly before: CandidateExposureLabel;
    readonly after: CandidateExposureLabel;
    readonly changed: boolean;
  };
  readonly limitations: readonly [
    'This compares two saved public-catalog observations; it does not discover missing history.',
    'A missing tool may reflect catalog response incompleteness rather than an upstream removal.',
    'No runtime permission, equip state, or behavior was observed.',
  ];
}
