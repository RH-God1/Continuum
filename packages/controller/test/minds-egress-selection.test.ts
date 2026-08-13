import type {
  EvidenceBinding,
  MemoryRecord,
  SourceEvent,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import type { GroundedSnapshot } from '@continuum/storage-sqlite';
import { describe, expect, it } from 'vitest';

import { selectMindsEgressContext } from '../src/index.js';

const WORKSPACE = 'wsp_11111111-1111-4111-8111-111111111111';
const OTHER_WORKSPACE = 'wsp_11111111-1111-4111-8111-111111111112';
const TIME = '2026-08-13T00:00:00.000Z';

const memory = (
  serial: number,
  scopePath: string,
  overrides: Partial<MemoryRecord> = {},
): MemoryRecord => ({
  protocol: 'continuum.memory-record.v1',
  memoryId: `mem_00000000-0000-4000-8000-${String(serial).padStart(12, '0')}`,
  workspaceId: WORKSPACE,
  type: 'project_state',
  status: 'active',
  subject: `subject ${String(serial)}`,
  canonicalClaim: `private claim ${String(serial)}`,
  conflictKey: `claim.${String(serial)}`,
  scopePath,
  epistemicMode: 'human_approved',
  validFrom: TIME,
  supersedes: [],
  version: 1,
  createdAt: TIME,
  updatedAt: TIME,
  ...overrides,
});

const snapshot = (
  memories: readonly MemoryRecord[],
  includeEvidence = true,
): GroundedSnapshot => {
  const evidenceByMemoryId: Record<string, readonly EvidenceBinding[]> = {};
  const sourcesById: Record<string, SourceEvent> = {};
  if (includeEvidence) {
    for (const record of memories) {
      const sourceEventId = record.memoryId.replace(/^mem_/u, 'src_');
      const rawTextSha256 = `sha256:${sha256Utf8(record.canonicalClaim)}`;
      sourcesById[sourceEventId] = {
        protocol: 'continuum.source-event.v1',
        sourceEventId,
        workspaceId: record.workspaceId,
        sourceType: 'manual',
        authorId: 'usr_99999999-9999-4999-8999-999999999999',
        rawText: record.canonicalClaim,
        rawTextSha256,
        occurredAt: TIME,
        createdAt: TIME,
      };
      evidenceByMemoryId[record.memoryId] = [{
        protocol: 'continuum.evidence-binding.v1',
        memoryId: record.memoryId,
        sourceEventId,
        quote: record.canonicalClaim,
        startOffset: 0,
        endOffset: record.canonicalClaim.length,
        offsetUnit: 'utf16_code_unit',
        quoteSha256: rawTextSha256,
        sourceSha256: rawTextSha256,
      }];
    }
  }
  return {
    head: { sequence: 17, digest: `sha256:${'a'.repeat(64)}` },
    memories,
    unresolvedConflicts: [],
    evidenceByMemoryId,
    sourcesById,
    integrityVerified: true,
  };
};

const binding = (record: MemoryRecord) => ({
  memoryId: record.memoryId,
  version: record.version,
  scopePath: record.scopePath,
  recordSha256: sha256CanonicalJson(
    cloneAndFreezeJson(record as unknown as JsonValue) as JsonValue,
  ),
  utf8Bytes: new TextEncoder().encode(
    JSON.stringify(record),
  ).byteLength,
});

describe('Minds outbound exact-scope selection', () => {
  it('keeps parent scope out unless the owner selects it explicitly', () => {
    const exact = memory(1, '/evaluation');
    const parent = memory(2, '/');
    const result = selectMindsEgressContext({
      workspaceId: WORKSPACE,
      snapshot: snapshot([parent, exact]),
      requestedScopePath: '/evaluation',
      evaluatedAt: TIME,
      selectedExactBindings: null,
      selectedParentBindings: [],
    });
    expect(result.selected.map((row) => row.memoryId)).toEqual([exact.memoryId]);
    expect(result.optionalParentCandidates.items.map((row) => row.memoryId))
      .toEqual([parent.memoryId]);
    expect(result.unselectedExactCandidates.items).toEqual([]);
    expect(result.authorityHead).toEqual(snapshot([]).head);
  });

  it('accepts an exact explicit subset and a true ancestor with exact bindings', () => {
    const exactA = memory(1, '/projects/demo');
    const exactB = memory(2, '/projects/demo');
    const parent = memory(3, '/projects');
    const unrelated = memory(4, '/projects/other');
    const result = selectMindsEgressContext({
      workspaceId: WORKSPACE,
      snapshot: snapshot([unrelated, parent, exactB, exactA]),
      requestedScopePath: '/projects/demo',
      evaluatedAt: TIME,
      selectedExactBindings: [binding(exactB)],
      selectedParentBindings: [binding(parent)],
    });
    expect(result.selected.map((row) => row.memoryId)).toEqual([
      exactB.memoryId,
      parent.memoryId,
    ]);
    expect(result.unselectedExactCandidates.items.map((row) => row.memoryId))
      .toEqual([exactA.memoryId]);
    expect(result.optionalParentCandidates.items).toEqual([]);
  });

  it('fails closed on stale, duplicate, cross-workspace, inactive, and false-parent bindings', () => {
    const exact = memory(1, '/evaluation');
    const root = memory(2, '/');
    const foreign = memory(3, '/evaluation', { workspaceId: OTHER_WORKSPACE });
    const inactive = memory(4, '/evaluation', {
      status: 'rejected',
      epistemicMode: 'observed',
    });
    const falseParent = memory(5, '/other');
    const base = {
      workspaceId: WORKSPACE,
      snapshot: snapshot([exact, root, foreign, inactive, falseParent]),
      requestedScopePath: '/evaluation',
      evaluatedAt: TIME,
      selectedExactBindings: [binding(exact)],
      selectedParentBindings: [] as readonly ReturnType<typeof binding>[],
    };
    for (const input of [
      { ...base, selectedExactBindings: [{ ...binding(exact), version: 2 }] },
      { ...base, selectedExactBindings: [binding(exact), binding(exact)] },
      { ...base, selectedExactBindings: [binding(foreign)] },
      { ...base, selectedExactBindings: [binding(inactive)] },
      { ...base, selectedParentBindings: [binding(falseParent)] },
      { ...base, selectedParentBindings: [binding(root), binding(root)] },
    ]) {
      expect(() => selectMindsEgressContext(input)).toThrow();
    }
  });

  it('never truncates selected egress and reports bounded candidate overflow honestly', () => {
    const exact65 = Array.from({ length: 65 }, (_, index) =>
      memory(index + 1, '/evaluation'),
    );
    expect(() =>
      selectMindsEgressContext({
        workspaceId: WORKSPACE,
        snapshot: snapshot(exact65),
        requestedScopePath: '/evaluation',
        evaluatedAt: TIME,
        selectedExactBindings: null,
        selectedParentBindings: [],
      }),
    ).toThrow(/EGRESS_SELECTION_TOO_LARGE/u);

    // Only true ancestors can enter optionalParentCandidates. A deep scope
    // supplies enough distinct ancestor candidates by allowing multiple
    // memories at each ancestor path.
    const trueParents = Array.from({ length: 65 }, (_, index) =>
      memory(index + 300, index % 2 === 0 ? '/' : '/projects'),
    );
    const result = selectMindsEgressContext({
      workspaceId: WORKSPACE,
      snapshot: snapshot(trueParents),
      requestedScopePath: '/projects/evaluation',
      evaluatedAt: TIME,
      selectedExactBindings: [],
      selectedParentBindings: [],
    });
    expect(result.optionalParentCandidates.totalCandidateCount).toBe(65);
    expect(result.optionalParentCandidates.returnedCandidateCount).toBe(64);
    expect(result.optionalParentCandidates.items).toHaveLength(64);
    expect(result.optionalParentCandidates.candidateSetSha256).toMatch(
      /^sha256:[0-9a-f]{64}$/u,
    );
  });

  it('does not select active-looking records without complete evidence or a current validity window', () => {
    const missingEvidence = memory(801, '/evaluation', {
      epistemicMode: 'human_approved',
    });
    const notYetValid = memory(802, '/evaluation', {
      epistemicMode: 'human_approved',
      validFrom: '2026-08-14T00:00:00.000Z',
    });
    const expired = memory(803, '/evaluation', {
      epistemicMode: 'human_approved',
      validFrom: '2026-08-11T00:00:00.000Z',
      validUntil: '2026-08-12T23:59:59.999Z',
    });
    const result = selectMindsEgressContext({
      workspaceId: WORKSPACE,
      snapshot: snapshot([missingEvidence, notYetValid, expired], false),
      requestedScopePath: '/evaluation',
      selectedExactBindings: null,
      selectedParentBindings: [],
      evaluatedAt: TIME,
    });
    expect(result.selected).toEqual([]);
    expect(result.unselectedExactCandidates.items).toEqual([]);
  });
});
