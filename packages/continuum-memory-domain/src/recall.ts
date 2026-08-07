import {
  CanonicalTimestampSchema,
  MemoryRecordSchema,
  MemoryScopePathSchema,
  WorkspaceIdSchema,
  type MemoryRecord,
} from '@continuum/contracts';
import { cloneAndFreezeJson } from '@continuum/memory-kernel';

import { scopesOverlap } from './conflicts.js';

export const RecallExclusionReason = Object.freeze({
  INTEGRITY_NOT_VERIFIED: 'integrity_not_verified',
  FOREIGN_WORKSPACE: 'foreign_workspace',
  STATUS_NOT_ACTIVE: 'status_not_active',
  NOT_HUMAN_APPROVED: 'not_human_approved',
  SIMULATION: 'simulation',
  NOT_YET_VALID: 'not_yet_valid',
  EXPIRED: 'expired',
  SCOPE_MISMATCH: 'scope_mismatch',
  EVIDENCE_INCOMPLETE: 'evidence_incomplete',
  EVIDENCE_OVERFLOW: 'evidence_overflow',
} as const);

export type RecallExclusionReason =
  (typeof RecallExclusionReason)[keyof typeof RecallExclusionReason];

export interface RecallEligibilityOptions {
  readonly now: string;
  /**
   * The workspace the recall belongs to. The firewall checks it itself rather
   * than trusting that every caller assembled its candidate list with a
   * `WHERE workspace_id = ?`: this predicate is the last thing standing
   * between another workspace's claim and an outbound Minds payload, and the
   * sibling conflict predicate in this package already checks it.
   */
  readonly workspaceId: string;
  readonly scopePath: string;
  readonly integrityVerified: boolean;
  readonly evidenceCompleteMemoryIds: ReadonlySet<string>;
  /**
   * Memories whose distinct evidence sources exceed the grounded-reference
   * bound (32). They are excluded per-memory instead of letting the context
   * schema reject the whole request.
   */
  readonly evidenceOverflowMemoryIds: ReadonlySet<string>;
}

export interface RecallEligibility {
  readonly eligible: boolean;
  readonly reasons: readonly RecallExclusionReason[];
}

export const assessRecallEligibility = (
  rawMemory: unknown,
  options: RecallEligibilityOptions,
): RecallEligibility => {
  const memory = MemoryRecordSchema.parse(rawMemory);
  const now = CanonicalTimestampSchema.parse(options.now);
  const scopePath = MemoryScopePathSchema.parse(options.scopePath);
  const workspaceId = WorkspaceIdSchema.parse(options.workspaceId);
  const reasons: RecallExclusionReason[] = [];
  if (!options.integrityVerified) {
    reasons.push(RecallExclusionReason.INTEGRITY_NOT_VERIFIED);
  }
  if (memory.workspaceId !== workspaceId) {
    reasons.push(RecallExclusionReason.FOREIGN_WORKSPACE);
  }
  if (memory.status !== 'active') {
    reasons.push(RecallExclusionReason.STATUS_NOT_ACTIVE);
  }
  if (memory.epistemicMode !== 'human_approved') {
    reasons.push(RecallExclusionReason.NOT_HUMAN_APPROVED);
  }
  if (memory.type === 'simulation' || memory.epistemicMode === 'simulation') {
    reasons.push(RecallExclusionReason.SIMULATION);
  }
  if (memory.validFrom > now) {
    reasons.push(RecallExclusionReason.NOT_YET_VALID);
  }
  if (memory.validUntil !== undefined && memory.validUntil <= now) {
    reasons.push(RecallExclusionReason.EXPIRED);
  }
  if (!scopesOverlap(memory.scopePath, scopePath)) {
    reasons.push(RecallExclusionReason.SCOPE_MISMATCH);
  }
  if (!options.evidenceCompleteMemoryIds.has(memory.memoryId)) {
    reasons.push(RecallExclusionReason.EVIDENCE_INCOMPLETE);
  }
  if (options.evidenceOverflowMemoryIds.has(memory.memoryId)) {
    reasons.push(RecallExclusionReason.EVIDENCE_OVERFLOW);
  }
  return cloneAndFreezeJson({
    eligible: reasons.length === 0,
    reasons,
  });
};

export const selectRecallEligibleMemories = (
  rawMemories: readonly unknown[],
  options: RecallEligibilityOptions,
): readonly MemoryRecord[] =>
  cloneAndFreezeJson(
    rawMemories
      .map((entry) => MemoryRecordSchema.parse(entry))
      .filter((memory) => assessRecallEligibility(memory, options).eligible)
      .sort((left, right) =>
        left.memoryId === right.memoryId
          ? 0
          : left.memoryId < right.memoryId
            ? -1
            : 1,
      ),
  );
