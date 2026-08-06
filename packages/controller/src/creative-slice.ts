import {
  MemoryScopePathSchema,
  WorkspaceIdSchema,
  type MemoryConflict,
  type MemoryRecord,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';
import { scopesOverlap } from '@continuum/memory-domain';
import type { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

export interface CreativeSlice {
  readonly activeMemories: readonly MemoryRecord[];
  readonly rejectedMemories: readonly MemoryRecord[];
  readonly unresolvedConflicts: readonly MemoryConflict[];
}

const MAX_ACTIVE = 128;
const MAX_REJECTED = 64;
const MAX_CONFLICTS = 64;

const byRecencyThenId = (a: MemoryRecord, b: MemoryRecord): number => {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
  return a.memoryId < b.memoryId ? -1 : 1;
};

/**
 * The exact projection fragment a continuation reasons over. Declared once
 * because it plays two roles that must never diverge: the ContinueWork
 * controller assembles the CreativeContext from it, and the ProposalGate
 * hashes it as the CAS slice — any movement inside this slice between
 * generation and execution voids the decision (void_stale), while unrelated
 * journal traffic does not.
 */
export const assembleCreativeSlice = (
  store: ContinuumSQLiteStore,
  rawWorkspaceId: string,
  rawScopePath: string,
): CreativeSlice => {
  const workspaceId = WorkspaceIdSchema.parse(rawWorkspaceId);
  const scopePath = MemoryScopePathSchema.parse(rawScopePath);
  const memories = store.listMemories(workspaceId);
  const activeMemories = memories
    .filter(
      (memory) =>
        memory.status === 'active' &&
        scopesOverlap(memory.scopePath, scopePath),
    )
    .sort(byRecencyThenId)
    .slice(0, MAX_ACTIVE);
  const rejectedMemories = memories
    .filter(
      (memory) =>
        memory.status === 'rejected' &&
        scopesOverlap(memory.scopePath, scopePath),
    )
    .sort(byRecencyThenId)
    .slice(0, MAX_REJECTED);
  const unresolvedConflicts = store
    .listConflicts(workspaceId)
    .filter((conflict) => conflict.status === 'unresolved')
    .sort((a, b) => (a.conflictId < b.conflictId ? -1 : 1))
    .slice(0, MAX_CONFLICTS);
  return Object.freeze({ activeMemories, rejectedMemories, unresolvedConflicts });
};

/**
 * The CAS hash of a creative slice. Computed by the ContinueWork controller
 * at context-assembly time — BEFORE generation — and carried verbatim into
 * the proposal envelope, so the staleness window covers the entire
 * generation (a live Mind takes 90–200 s; the slice may move meanwhile).
 * Recomputing this at compile time instead was the defect: it silently
 * blessed concepts generated against an older slice.
 */
export const hashCreativeSlice = (slice: CreativeSlice): string =>
  sha256CanonicalJson(cloneAndFreezeJson(slice as unknown as JsonValue) as JsonValue);
