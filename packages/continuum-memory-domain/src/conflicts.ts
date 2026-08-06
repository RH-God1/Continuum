import {
  MemoryRecordSchema,
  MemoryScopePathSchema,
  type MemoryRecord,
} from '@continuum/contracts';
import { cloneAndFreezeJson } from '@continuum/diel-memory-kernel';

export const scopesOverlap = (left: string, right: string): boolean => {
  const leftPath = MemoryScopePathSchema.parse(left);
  const rightPath = MemoryScopePathSchema.parse(right);
  return (
    leftPath === '/' ||
    rightPath === '/' ||
    leftPath === rightPath ||
    leftPath.startsWith(`${rightPath}/`) ||
    rightPath.startsWith(`${leftPath}/`)
  );
};

export const findPotentialConflicts = (
  rawExisting: readonly unknown[],
  rawCandidate: unknown,
): readonly MemoryRecord[] => {
  const candidate = MemoryRecordSchema.parse(rawCandidate);
  if (
    candidate.type === 'simulation' ||
    candidate.epistemicMode === 'simulation'
  ) {
    return Object.freeze([]);
  }
  const conflicts = rawExisting
    .map((entry) => MemoryRecordSchema.parse(entry))
    .filter(
      (entry) =>
        entry.status === 'active' &&
        entry.workspaceId === candidate.workspaceId &&
        entry.conflictKey === candidate.conflictKey &&
        scopesOverlap(entry.scopePath, candidate.scopePath) &&
        entry.canonicalClaim !== candidate.canonicalClaim,
    )
    .sort((left, right) =>
      left.memoryId === right.memoryId
        ? 0
        : left.memoryId < right.memoryId
          ? -1
          : 1,
    );
  return cloneAndFreezeJson(conflicts);
};
