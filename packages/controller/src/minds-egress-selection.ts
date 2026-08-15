import {
  CanonicalTimestampSchema,
  ConflictIdSchema,
  MemoryRecordSchema,
  MemoryScopePathSchema,
  SelectedMemoryBindingSchema,
  WorkspaceAuthorityHeadSchema,
  WorkspaceIdSchema,
  type MemoryRecord,
} from '@continuum/contracts';
import {
  assessRecallEligibility,
  verifyEvidenceBinding,
} from '@continuum/memory-domain';
import {
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';
import type { GroundedSnapshot } from '@continuum/storage-sqlite';

const MAX_SELECTED_MEMORIES = 64;
const MAX_RETURNED_CANDIDATES = 64;

export type MindsEgressMemoryBinding = ReturnType<
  typeof SelectedMemoryBindingSchema.parse
>;

export interface MindsEgressCandidateSet {
  readonly items: readonly MindsEgressMemoryBinding[];
  readonly totalCandidateCount: number;
  readonly returnedCandidateCount: number;
  readonly candidateSetSha256: string;
}

export interface MindsEgressSelection {
  readonly selected: readonly MindsEgressMemoryBinding[];
  readonly unselectedExactCandidates: MindsEgressCandidateSet;
  readonly optionalParentCandidates: MindsEgressCandidateSet;
  readonly authorityHead: {
    readonly sequence: number;
    readonly digest: string;
  };
}

export interface SelectMindsEgressContextInput {
  readonly workspaceId: string;
  readonly snapshot: GroundedSnapshot;
  readonly requestedScopePath: string;
  /** Server-owned evaluation time; callers cannot put this in the HTTP body. */
  readonly evaluatedAt: string;
  /** null means select every eligible exact-scope record. */
  readonly selectedExactBindings:
    | readonly MindsEgressMemoryBinding[]
    | null;
  /** Parent records are always opt-in. */
  readonly selectedParentBindings: readonly MindsEgressMemoryBinding[];
}

export interface SelectConflictExplanationEgressInput {
  readonly workspaceId: string;
  readonly snapshot: GroundedSnapshot;
  readonly conflictId: string;
  readonly existingMemory: MemoryRecord;
  readonly proposedMemory: MemoryRecord;
}

export class MindsEgressSelectionError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = 'MindsEgressSelectionError';
    this.code = code;
  }
}

const fail = (code: string, message: string): never => {
  throw new MindsEgressSelectionError(code, message);
};

const byScopeThenId = (left: MemoryRecord, right: MemoryRecord): number => {
  if (left.scopePath !== right.scopePath) {
    return left.scopePath < right.scopePath ? -1 : 1;
  }
  return left.memoryId < right.memoryId ? -1 : left.memoryId > right.memoryId ? 1 : 0;
};

const isStrictAncestorScope = (parent: string, child: string): boolean =>
  parent !== child &&
  (parent === '/' || child.startsWith(`${parent}/`));

const bindMemoryVersion = (record: MemoryRecord): MindsEgressMemoryBinding => {
  const frozen = cloneAndFreezeJson(
    record as unknown as JsonValue,
  ) as JsonValue;
  return SelectedMemoryBindingSchema.parse({
    memoryId: record.memoryId,
    version: record.version,
    scopePath: record.scopePath,
    recordSha256: sha256CanonicalJson(frozen),
    utf8Bytes: new TextEncoder().encode(canonicalJson(frozen)).byteLength,
  });
};

const candidateSet = (
  records: readonly MemoryRecord[],
): MindsEgressCandidateSet => {
  const all = records.map(bindMemoryVersion);
  const items = all.slice(0, MAX_RETURNED_CANDIDATES);
  return Object.freeze({
    items: Object.freeze(items),
    totalCandidateCount: all.length,
    returnedCandidateCount: items.length,
    candidateSetSha256: sha256CanonicalJson(all),
  });
};

const assertNoDuplicateBindings = (
  bindings: readonly MindsEgressMemoryBinding[],
  label: string,
): void => {
  const ids = bindings.map(({ memoryId }) => memoryId);
  if (new Set(ids).size !== ids.length) {
    fail('EGRESS_BINDING_DUPLICATE', `${label} contains a duplicate memory ID`);
  }
};

const resolveBindings = (
  candidates: readonly MemoryRecord[],
  rawBindings: readonly MindsEgressMemoryBinding[],
  label: string,
): readonly MemoryRecord[] => {
  const bindings = rawBindings.map((raw) =>
    SelectedMemoryBindingSchema.parse(raw),
  );
  assertNoDuplicateBindings(bindings, label);
  const candidatesById = new Map(
    candidates.map((record) => [record.memoryId, record] as const),
  );
  return bindings.map((binding) => {
    const record = candidatesById.get(binding.memoryId);
    if (record === undefined) {
      return fail(
        'EGRESS_BINDING_INELIGIBLE',
        `${label} references a memory outside its eligible scope`,
      );
    }
    const current = bindMemoryVersion(record);
    if (
      current.version !== binding.version ||
      current.scopePath !== binding.scopePath ||
      current.recordSha256 !== binding.recordSha256 ||
      current.utf8Bytes !== binding.utf8Bytes
    ) {
      return fail(
        'EGRESS_BINDING_STALE',
        `${label} does not bind the current memory version and bytes`,
      );
    }
    return record;
  });
};

const assertCurrentConflictMemory = (
  snapshotRecord: MemoryRecord | undefined,
  suppliedRecord: MemoryRecord,
  expectedWorkspaceId: string,
  expectedMemoryId: string,
  expectedStatus: 'active' | 'conflicted',
  expectedConflictKey: string,
  role: 'existing' | 'proposed',
): MemoryRecord => {
  if (
    snapshotRecord === undefined ||
    snapshotRecord.memoryId !== expectedMemoryId ||
    snapshotRecord.workspaceId !== expectedWorkspaceId ||
    snapshotRecord.status !== expectedStatus ||
    snapshotRecord.conflictKey !== expectedConflictKey
  ) {
    return fail(
      'EGRESS_CONFLICT_BINDING_INVALID',
      `${role} conflict memory is not the exact eligible authority record`,
    );
  }
  if (
    suppliedRecord.memoryId !== expectedMemoryId ||
    suppliedRecord.workspaceId !== expectedWorkspaceId ||
    suppliedRecord.status !== expectedStatus ||
    suppliedRecord.conflictKey !== expectedConflictKey ||
    sha256CanonicalJson(suppliedRecord as unknown as JsonValue) !==
      sha256CanonicalJson(snapshotRecord as unknown as JsonValue)
  ) {
    return fail(
      'EGRESS_CONFLICT_BINDING_STALE',
      `${role} conflict memory does not match the current authority bytes`,
    );
  }
  return snapshotRecord;
};

/**
 * Conflict explanation is the only paid path allowed to disclose an
 * unresolved conflict. It binds exactly the two role-specific current
 * records named by one unresolved conflict; general unresolved-conflict
 * state never leaks into another task variant.
 */
export const selectConflictExplanationEgress = (
  rawInput: SelectConflictExplanationEgressInput,
): MindsEgressSelection => {
  const workspaceId = WorkspaceIdSchema.parse(rawInput.workspaceId);
  const conflictId = ConflictIdSchema.parse(rawInput.conflictId);
  if (!rawInput.snapshot.integrityVerified) {
    return fail(
      'EGRESS_AUTHORITY_UNVERIFIED',
      'the authority snapshot is not integrity verified',
    );
  }
  const authorityHead = WorkspaceAuthorityHeadSchema.parse(
    rawInput.snapshot.head,
  );
  const existingMemory = MemoryRecordSchema.parse(rawInput.existingMemory);
  const proposedMemory = MemoryRecordSchema.parse(rawInput.proposedMemory);
  const conflicts = rawInput.snapshot.unresolvedConflicts.filter(
    (candidate) =>
      candidate.conflictId === conflictId &&
      candidate.workspaceId === workspaceId &&
      candidate.status === 'unresolved',
  );
  if (conflicts.length !== 1) {
    return fail(
      'EGRESS_CONFLICT_BINDING_INVALID',
      'the requested conflict is not one unique unresolved Workspace conflict',
    );
  }
  const conflict = conflicts[0]!;
  const currentById = new Map(
    rawInput.snapshot.memories.map((record) => [record.memoryId, record] as const),
  );
  const currentExisting = assertCurrentConflictMemory(
    currentById.get(conflict.existingMemoryId),
    existingMemory,
    workspaceId,
    conflict.existingMemoryId,
    'active',
    conflict.conflictKey,
    'existing',
  );
  const currentProposed = assertCurrentConflictMemory(
    currentById.get(conflict.proposedMemoryId),
    proposedMemory,
    workspaceId,
    conflict.proposedMemoryId,
    'conflicted',
    conflict.conflictKey,
    'proposed',
  );
  const selected = [currentExisting, currentProposed]
    .sort((left, right) =>
      left.memoryId < right.memoryId
        ? -1
        : left.memoryId > right.memoryId
          ? 1
          : 0,
    )
    .map(bindMemoryVersion);
  const emptyCandidates = candidateSet([]);
  return Object.freeze({
    selected: Object.freeze(selected),
    unselectedExactCandidates: emptyCandidates,
    optionalParentCandidates: emptyCandidates,
    authorityHead: Object.freeze(authorityHead),
  });
};

/**
 * Select only the exact-scope private memories that the owner chose for a
 * paid Provider request. Local recall continues to see ancestors; that local
 * visibility is intentionally not reused as egress consent.
 */
export const selectMindsEgressContext = (
  rawInput: SelectMindsEgressContextInput,
): MindsEgressSelection => {
  const workspaceId = WorkspaceIdSchema.parse(rawInput.workspaceId);
  const evaluatedAt = CanonicalTimestampSchema.parse(rawInput.evaluatedAt);
  const requestedScopePath = MemoryScopePathSchema.parse(
    rawInput.requestedScopePath,
  );
  if (!rawInput.snapshot.integrityVerified) {
    return fail(
      'EGRESS_AUTHORITY_UNVERIFIED',
      'the authority snapshot is not integrity verified',
    );
  }
  const authorityHead = WorkspaceAuthorityHeadSchema.parse(
    rawInput.snapshot.head,
  );
  const evidenceComplete = new Set<string>();
  const evidenceOverflow = new Set<string>();
  for (const record of rawInput.snapshot.memories) {
    if (record.workspaceId !== workspaceId || record.status !== 'active') {
      continue;
    }
    const bindings = rawInput.snapshot.evidenceByMemoryId[record.memoryId] ?? [];
    if (bindings.length === 0) continue;
    const sourceIds = new Set<string>();
    let verified = true;
    for (const binding of bindings) {
      const source = rawInput.snapshot.sourcesById[binding.sourceEventId];
      if (source === undefined) {
        verified = false;
        break;
      }
      try {
        verifyEvidenceBinding(source, record, binding);
      } catch {
        verified = false;
        break;
      }
      sourceIds.add(binding.sourceEventId);
    }
    if (!verified) continue;
    evidenceComplete.add(record.memoryId);
    if (sourceIds.size > 32) evidenceOverflow.add(record.memoryId);
  }
  const eligibility = {
    now: evaluatedAt,
    workspaceId,
    requestedScopePath,
    integrityVerified: rawInput.snapshot.integrityVerified,
    evidenceCompleteMemoryIds: evidenceComplete,
    evidenceOverflowMemoryIds: evidenceOverflow,
  };
  const active = rawInput.snapshot.memories
    .filter((record) =>
      assessRecallEligibility(record, {
        now: eligibility.now,
        workspaceId: eligibility.workspaceId,
        scopePath: eligibility.requestedScopePath,
        integrityVerified: eligibility.integrityVerified,
        evidenceCompleteMemoryIds: eligibility.evidenceCompleteMemoryIds,
        evidenceOverflowMemoryIds: eligibility.evidenceOverflowMemoryIds,
      }).eligible,
    )
    .sort(byScopeThenId);
  const exact = active.filter(
    (record) => record.scopePath === requestedScopePath,
  );
  const parents = active.filter((record) =>
    isStrictAncestorScope(record.scopePath, requestedScopePath),
  );

  const selectedExact =
    rawInput.selectedExactBindings === null
      ? exact
      : resolveBindings(
          exact,
          rawInput.selectedExactBindings,
          'selectedExactBindings',
        );
  const selectedParents = resolveBindings(
    parents,
    rawInput.selectedParentBindings,
    'selectedParentBindings',
  );
  const selectedIds = [
    ...selectedExact.map(({ memoryId }) => memoryId),
    ...selectedParents.map(({ memoryId }) => memoryId),
  ];
  if (new Set(selectedIds).size !== selectedIds.length) {
    return fail(
      'EGRESS_BINDING_DUPLICATE',
      'a memory cannot be selected through more than one scope lane',
    );
  }
  if (selectedIds.length > MAX_SELECTED_MEMORIES) {
    return fail(
      'EGRESS_SELECTION_TOO_LARGE',
      `selected ${String(selectedIds.length)} memories; limit is ${String(MAX_SELECTED_MEMORIES)}`,
    );
  }

  const selectedExactIds = new Set(
    selectedExact.map(({ memoryId }) => memoryId),
  );
  const selectedParentIds = new Set(
    selectedParents.map(({ memoryId }) => memoryId),
  );
  return Object.freeze({
    // Globally sorted by memoryId: the confirmed-preparation schema requires
    // selectedMemoryBindings to equal the sorted allowedMemoryIds position by
    // position, and a mixed exact+parent selection concatenated in lane order
    // could never satisfy that at confirm time.
    selected: Object.freeze(
      [...selectedExact, ...selectedParents]
        .sort((left, right) =>
          left.memoryId < right.memoryId
            ? -1
            : left.memoryId > right.memoryId
              ? 1
              : 0,
        )
        .map(bindMemoryVersion),
    ),
    unselectedExactCandidates: candidateSet(
      exact.filter(({ memoryId }) => !selectedExactIds.has(memoryId)),
    ),
    optionalParentCandidates: candidateSet(
      parents.filter(({ memoryId }) => !selectedParentIds.has(memoryId)),
    ),
    authorityHead: Object.freeze(authorityHead),
  });
};
