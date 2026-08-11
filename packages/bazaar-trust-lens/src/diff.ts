import { fingerprintObservableSurface } from './fingerprint.js';
import { analyzeBazaarCandidate } from './analyze.js';
import { CAPABILITY_DIMENSIONS } from './types.js';
import type {
  BazaarToolObservation,
  CandidateCapabilityDelta,
  CandidateCapabilityReport,
  CapabilityDimension,
  CapabilityLevelDelta,
  ExposureLevel,
  ToolSurfaceChange,
} from './types.js';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const fail = (message: string): never => {
  throw new Error(message);
};

const isNullableString = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

const isNullableCount = (value: unknown): value is number | null =>
  value === null ||
  (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);

const isNullableBoolean = (value: unknown): value is boolean | null =>
  value === null || typeof value === 'boolean';

const EXPOSURE_LEVELS = new Set<ExposureLevel>([
  'none_observed',
  'low',
  'medium',
  'high',
  'unknown',
]);

const ASSESSMENT_LABELS = new Set([
  'LIMITED_OBSERVED_CAPABILITY_SURFACE',
  'MATERIAL_OBSERVED_CAPABILITY_SURFACE',
  'BROAD_OBSERVED_CAPABILITY_SURFACE',
  'INDETERMINATE',
]);

const toolIdentity = (tool: BazaarToolObservation): string =>
  tool.slug === null ? `name:${tool.name}` : `slug:${tool.slug}`;

const compareCodeUnits = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const indexedTools = (
  tools: readonly BazaarToolObservation[],
): ReadonlyMap<string, BazaarToolObservation> => {
  const groups = new Map<string, BazaarToolObservation[]>();
  for (const tool of tools) {
    const identity = toolIdentity(tool);
    const group = groups.get(identity) ?? [];
    group.push(tool);
    groups.set(identity, group);
  }
  const indexed = new Map<string, BazaarToolObservation>();
  for (const [identity, group] of groups) {
    group
      .sort((left, right) =>
        compareCodeUnits(JSON.stringify(left), JSON.stringify(right)),
      )
      .forEach((tool, index) => {
        const suffix = group.length === 1 ? '' : `#${String(index + 1)}`;
        indexed.set(`${identity}${suffix}`, tool);
      });
  }
  return indexed;
};

const changedToolSurface = (
  before: readonly BazaarToolObservation[],
  after: readonly BazaarToolObservation[],
): readonly ToolSurfaceChange[] => {
  const beforeMap = indexedTools(before);
  const afterMap = indexedTools(after);
  const identities = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();
  const changes: ToolSurfaceChange[] = [];
  for (const identity of identities) {
    const beforeTool = beforeMap.get(identity) ?? null;
    const afterTool = afterMap.get(identity) ?? null;
    if (beforeTool === null && afterTool !== null) {
      changes.push({ identity, before: null, after: afterTool, change: 'added' });
    } else if (beforeTool !== null && afterTool === null) {
      changes.push({ identity, before: beforeTool, after: null, change: 'removed' });
    } else if (
      beforeTool !== null &&
      afterTool !== null &&
      JSON.stringify(beforeTool) !== JSON.stringify(afterTool)
    ) {
      changes.push({
        identity,
        before: beforeTool,
        after: afterTool,
        change: 'metadata_changed',
      });
    }
  }
  return changes;
};

const levelMap = (
  report: CandidateCapabilityReport,
): ReadonlyMap<CapabilityDimension, ExposureLevel> =>
  new Map(
    report.capabilityExposure.map((entry) => [entry.dimension, entry.level]),
  );

export const compareCandidateCapabilityReports = (
  before: CandidateCapabilityReport,
  after: CandidateCapabilityReport,
): CandidateCapabilityDelta => {
  if (
    before.candidate.kind !== after.candidate.kind ||
    before.candidate.id !== after.candidate.id
  ) {
    fail('capability delta requires two observations of the same Bazaar item');
  }
  const beforeExpected = fingerprintObservableSurface(before.candidate);
  const afterExpected = fingerprintObservableSurface(after.candidate);
  if (before.observableSurfaceFingerprint !== beforeExpected) {
    fail('before report observable-surface fingerprint does not match its candidate');
  }
  if (after.observableSurfaceFingerprint !== afterExpected) {
    fail('after report observable-surface fingerprint does not match its candidate');
  }
  const beforeLevels = levelMap(before);
  const afterLevels = levelMap(after);
  const capabilityLevels: CapabilityLevelDelta[] = before.capabilityExposure.map(
    (entry) => {
      const afterLevel = afterLevels.get(entry.dimension) ?? 'unknown';
      return {
        dimension: entry.dimension,
        before: beforeLevels.get(entry.dimension) ?? 'unknown',
        after: afterLevel,
        changed: entry.level !== afterLevel,
      };
    },
  );
  const tools = changedToolSurface(before.candidate.tools, after.candidate.tools);
  const assessmentChanged =
    before.assessment.label !== after.assessment.label;
  return {
    protocol: 'continuum.bazaar-trust-lens.delta.v1',
    candidate: {
      kind: before.candidate.kind,
      id: before.candidate.id,
      nameBefore: before.candidate.name,
      nameAfter: after.candidate.name,
    },
    beforeFingerprint: before.observableSurfaceFingerprint,
    afterFingerprint: after.observableSurfaceFingerprint,
    changed:
      before.observableSurfaceFingerprint !== after.observableSurfaceFingerprint,
    version: {
      before: before.candidate.version,
      after: after.candidate.version,
      changed: before.candidate.version !== after.candidate.version,
    },
    tools,
    capabilityLevels,
    assessment: {
      before: before.assessment.label,
      after: after.assessment.label,
      changed: assessmentChanged,
    },
    limitations: [
      'This compares two saved public-catalog observations; it does not discover missing history.',
      'A missing tool may reflect catalog response incompleteness rather than an upstream removal.',
      'No runtime permission, equip state, or behavior was observed.',
    ],
  };
};

/**
 * Bounded structural parser for reports read back from disk by the CLI. It is
 * intentionally strict at the fields used by the delta engine and verifies
 * the embedded candidate fingerprint before returning.
 */
export const parseSavedCandidateCapabilityReport = (
  raw: unknown,
): CandidateCapabilityReport => {
  if (!isRecord(raw)) {
    fail('saved file is not a Bazaar Trust Lens v1 report');
  }
  const report = raw as Record<string, unknown>;
  if (
    report['schemaVersion'] !== 'continuum.bazaar-trust-lens.report.v1' ||
    report['reportType'] !== 'Candidate Capability Report' ||
    typeof report['observableSurfaceFingerprint'] !== 'string' ||
    !/^sha256:[a-f0-9]{64}$/u.test(report['observableSurfaceFingerprint']) ||
    !isRecord(report['candidate']) ||
    !Array.isArray(report['capabilityExposure']) ||
    !isRecord(report['assessment'])
  ) {
    fail('saved file is not a Bazaar Trust Lens v1 report');
  }
  const candidate = report['candidate'] as Record<string, unknown>;
  const assessment = report['assessment'] as Record<string, unknown>;
  if (
    (candidate['kind'] !== 'app' && candidate['kind'] !== 'skill') ||
    typeof candidate['id'] !== 'string' ||
    typeof candidate['name'] !== 'string' ||
    !isNullableString(candidate['description']) ||
    !isNullableString(candidate['provider']) ||
    !isNullableString(candidate['tier']) ||
    !isNullableString(candidate['source']) ||
    !isNullableString(candidate['version']) ||
    !isNullableString(candidate['createdAt']) ||
    !isNullableCount(candidate['equippedCount']) ||
    !isNullableString(candidate['authType']) ||
    !isNullableBoolean(candidate['approvedCatalogField']) ||
    !isNullableString(candidate['minCoreVersion']) ||
    !isNullableCount(candidate['declaredToolCount']) ||
    !Array.isArray(candidate['tools']) ||
    !['observed', 'not_exposed', 'invalid'].includes(
      String(candidate['toolSurface']),
    ) ||
    !Array.isArray(candidate['normalizationIssues']) ||
    !candidate['normalizationIssues'].every(
      (issue) => typeof issue === 'string',
    ) ||
    typeof candidate['sourceEndpoint'] !== 'string' ||
    typeof candidate['observedAt'] !== 'string' ||
    typeof assessment['label'] !== 'string' ||
    !ASSESSMENT_LABELS.has(assessment['label'])
  ) {
    fail('saved report candidate shape is invalid');
  }
  const tools = candidate['tools'] as unknown[];
  for (const tool of tools) {
    if (
      !isRecord(tool) ||
      typeof tool['name'] !== 'string' ||
      !(tool['slug'] === null || typeof tool['slug'] === 'string') ||
      !(tool['description'] === null || typeof tool['description'] === 'string') ||
      !(tool['method'] === null || typeof tool['method'] === 'string')
    ) {
      fail('saved report contains an invalid tool observation');
    }
  }
  const capabilityExposure = report['capabilityExposure'] as unknown[];
  const seenDimensions = new Set<CapabilityDimension>();
  for (const entry of capabilityExposure) {
    if (!isRecord(entry)) {
      fail('saved report contains an invalid capability exposure');
    }
    const exposure = entry as Record<string, unknown>;
    if (
      !CAPABILITY_DIMENSIONS.includes(
        exposure['dimension'] as CapabilityDimension,
      ) ||
      !EXPOSURE_LEVELS.has(exposure['level'] as ExposureLevel) ||
      seenDimensions.has(exposure['dimension'] as CapabilityDimension)
    ) {
      fail('saved report contains an invalid capability exposure');
    }
    seenDimensions.add(exposure['dimension'] as CapabilityDimension);
  }
  if (seenDimensions.size !== CAPABILITY_DIMENSIONS.length) {
    fail('saved report capability exposure is incomplete');
  }
  const parsed = raw as unknown as CandidateCapabilityReport;
  if (fingerprintObservableSurface(parsed.candidate) !== parsed.observableSurfaceFingerprint) {
    fail('saved report observable-surface fingerprint is invalid');
  }
  const recomputed = analyzeBazaarCandidate(parsed.candidate);
  if (
    JSON.stringify(parsed.capabilityExposure) !==
      JSON.stringify(recomputed.capabilityExposure) ||
    JSON.stringify(parsed.assessment) !== JSON.stringify(recomputed.assessment)
  ) {
    fail(
      'saved report derived findings do not match its candidate under this analyzer version',
    );
  }
  // The candidate is the durable observation; classifier findings are a
  // deterministic projection and must never be trusted back from a file.
  return recomputed;
};
