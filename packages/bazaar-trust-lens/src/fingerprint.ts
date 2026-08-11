import { createHash } from 'node:crypto';

import type { BazaarCandidate, BazaarToolObservation } from './types.js';

const toolKey = (tool: BazaarToolObservation): string =>
  [tool.slug ?? '', tool.name, tool.method ?? '', tool.description ?? ''].join(
    '\u0000',
  );

const compareCodeUnits = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

/**
 * Hash only observable catalog content. The endpoint and observation time are
 * excluded so two byte-equivalent observations compare equal.
 */
export const fingerprintObservableSurface = (
  candidate: BazaarCandidate,
): `sha256:${string}` => {
  const surface = {
    kind: candidate.kind,
    id: candidate.id,
    name: candidate.name,
    description: candidate.description,
    provider: candidate.provider,
    tier: candidate.tier,
    source: candidate.source,
    version: candidate.version,
    createdAt: candidate.createdAt,
    authType: candidate.authType,
    approvedCatalogField: candidate.approvedCatalogField,
    minCoreVersion: candidate.minCoreVersion,
    declaredToolCount: candidate.declaredToolCount,
    toolSurface: candidate.toolSurface,
    tools: [...candidate.tools].sort((left, right) =>
      compareCodeUnits(toolKey(left), toolKey(right)),
    ),
    normalizationIssues: [...candidate.normalizationIssues].sort(),
  };
  const digest = createHash('sha256')
    .update(JSON.stringify(surface), 'utf8')
    .digest('hex');
  return `sha256:${digest}`;
};
