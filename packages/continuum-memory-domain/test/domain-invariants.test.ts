import { describe, expect, it } from 'vitest';

import {
  MemoryRecordSchema,
  type MemoryCandidate,
  type MemoryRecord,
  type MemoryTransitionRequest,
  type SourceEvent,
} from '@continuum/contracts';
import { sha256Utf8 } from '@continuum/memory-kernel';

import {
  RecallExclusionReason,
  assessGroundedAnswerHonesty,
  assessRecallEligibility,
  bindEvidenceToMemory,
  buildEvidenceBinding,
  buildLocalAbstentionAnswer,
  describeConflictForContext,
  findPotentialConflicts,
  groundedContextNonce,
  materializeProposal,
  scopesOverlap,
  selectGroundedReferences,
  selectRecallEligibleMemories,
  transitionMemory,
  verifyEvidenceBinding,
  verifySourceEventIntegrity,
} from '../src/index.js';

const IDS = Object.freeze({
  workspace: 'wsp_11111111-1111-4111-8111-111111111111',
  workspace2: 'wsp_11111111-1111-4111-8111-111111111112',
  source: 'src_22222222-2222-4222-8222-222222222222',
  memory: 'mem_33333333-3333-4333-8333-333333333333',
  memory2: 'mem_44444444-4444-4444-8444-444444444444',
  memory3: 'mem_55555555-5555-4555-8555-555555555555',
  user: 'usr_66666666-6666-4666-8666-666666666666',
  controller: 'svc_77777777-7777-4777-8777-777777777777',
  mind: 'svc_88888888-8888-4888-8888-888888888888',
});

const T0 = '2026-08-05T12:00:00.000Z';
const T1 = '2026-08-05T12:01:00.000Z';
const T2 = '2026-08-05T12:02:00.000Z';
const T3 = '2026-08-05T12:03:00.000Z';
const T4 = '2026-08-05T12:04:00.000Z';

const sourceText = '方向🧠：我们决定采用暖色模拟胶片质感。';
const quote = '我们决定采用暖色模拟胶片质感';
const quoteStart = sourceText.indexOf(quote);

const digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;

const sourceEvent = (overrides: Partial<SourceEvent> = {}): SourceEvent => ({
  protocol: 'continuum.source-event.v1',
  sourceEventId: IDS.source,
  workspaceId: IDS.workspace,
  sourceType: 'meeting',
  authorId: IDS.user,
  rawText: sourceText,
  rawTextSha256: digest(sourceText),
  occurredAt: T0,
  createdAt: T0,
  ...overrides,
});

const candidate = (
  overrides: Partial<MemoryCandidate> = {},
): MemoryCandidate => ({
  type: 'decision',
  subject: 'visual style',
  canonicalClaim: 'Use warm analogue film texture',
  conflictKey: 'visual.primary_style',
  scopePath: '/projects/neon-garden',
  epistemicMode: 'observed',
  quote,
  startOffset: quoteStart,
  endOffset: quoteStart + quote.length,
  offsetUnit: 'utf16_code_unit',
  rationale: null,
  modelConfidence: 1,
  ...overrides,
});

const proposal = (
  memoryId: string = IDS.memory,
  overrides: Partial<MemoryCandidate> = {},
): MemoryRecord =>
  materializeProposal({
    memoryId,
    workspaceId: IDS.workspace,
    candidate: candidate(overrides),
    createdAt: T0,
  });

const controllerTransition = (
  memory: MemoryRecord,
  toStatus: MemoryTransitionRequest['toStatus'],
  occurredAt: string,
  supersededBy: string | null = null,
): MemoryRecord =>
  transitionMemory(memory, {
    memoryId: memory.memoryId,
    expectedVersion: memory.version,
    fromStatus: memory.status,
    toStatus,
    actor: { kind: 'controller', actorId: IDS.controller },
    occurredAt,
    supersededBy,
  });

const bindEvidence = (
  memory: MemoryRecord,
  memoryCandidate: MemoryCandidate = candidate(),
): MemoryRecord =>
  bindEvidenceToMemory(memory, sourceEvent(), memoryCandidate, {
    memoryId: memory.memoryId,
    expectedVersion: memory.version,
    fromStatus: memory.status,
    toStatus: 'evidence_bound',
    actor: { kind: 'controller', actorId: IDS.controller },
    occurredAt: T1,
    supersededBy: null,
  }).memory;

const humanTransition = (
  memory: MemoryRecord,
  toStatus: MemoryTransitionRequest['toStatus'],
  occurredAt: string,
): MemoryRecord =>
  transitionMemory(memory, {
    memoryId: memory.memoryId,
    expectedVersion: memory.version,
    fromStatus: memory.status,
    toStatus,
    actor: { kind: 'human', actorId: IDS.user },
    occurredAt,
    supersededBy: null,
  });

const activate = (memory: MemoryRecord): MemoryRecord => {
  const evidence = bindEvidence(memory);
  const pending = controllerTransition(evidence, 'pending_review', T2);
  return humanTransition(pending, 'active', T3);
};

describe('source and evidence authority', () => {
  it('verifies source and exact UTF-16 quote binding including emoji prefix', () => {
    const source = sourceEvent();
    const memory = proposal();
    const binding = buildEvidenceBinding(source, memory, candidate());

    expect(quoteStart).toBe(5);
    expect(verifySourceEventIntegrity(source)).toBe(true);
    expect(binding.startOffset).toBe(quoteStart);
    expect(binding.endOffset - binding.startOffset).toBe(quote.length);
    expect(verifyEvidenceBinding(source, memory, binding)).toBe(true);
  });

  it('rejects source, quote, offset, digest, memory, and workspace drift', () => {
    const source = sourceEvent();
    const memory = proposal();
    const binding = buildEvidenceBinding(source, memory, candidate());

    expect(() =>
      verifySourceEventIntegrity({ ...source, rawText: `${source.rawText}!` }),
    ).toThrow(/digest mismatch/u);
    expect(() =>
      buildEvidenceBinding(source, memory, {
        ...candidate(),
        quote: '改写后的内容',
        endOffset: quoteStart + '改写后的内容'.length,
      }),
    ).toThrow(/do not match source/u);
    expect(() =>
      buildEvidenceBinding(
        source,
        memory,
        candidate({ canonicalClaim: 'A different materialized claim' }),
      ),
    ).toThrow(/does not match the materialized memory/u);
    expect(() =>
      verifyEvidenceBinding(source, memory, {
        ...binding,
        quoteSha256: `sha256:${'0'.repeat(64)}`,
      }),
    ).toThrow(/quote digest mismatch/u);
    expect(() =>
      verifyEvidenceBinding(source, memory, {
        ...binding,
        memoryId: IDS.memory2,
      }),
    ).toThrow(/different memory/u);
    expect(() =>
      buildEvidenceBinding(
        sourceEvent({ workspaceId: IDS.workspace2 }),
        memory,
        candidate(),
      ),
    ).toThrow(/cross workspace/u);
  });
});

describe('controller-outside-model state machine', () => {
  it('materializes model output only as a frozen proposal and drops confidence', () => {
    const memory = proposal();

    expect(memory.status).toBe('proposed');
    expect(memory.epistemicMode).toBe('observed');
    expect('modelConfidence' in memory).toBe(false);
    expect(Object.isFrozen(memory)).toBe(true);
  });

  it('requires evidence, review, and explicit human activation in sequence', () => {
    const proposed = proposal();
    const evidence = bindEvidence(proposed);
    const pending = controllerTransition(evidence, 'pending_review', T2);
    const active = humanTransition(pending, 'active', T3);

    expect([proposed.version, evidence.version, pending.version, active.version]).toEqual([
      1, 2, 3, 4,
    ]);
    expect(active.status).toBe('active');
    expect(active.epistemicMode).toBe('human_approved');
    expect(active.canonicalClaim).toBe(proposed.canonicalClaim);
  });

  it('rejects Mind authority, illegal jumps, wrong actor, stale CAS, and time travel', () => {
    const proposed = proposal();
    const mindRequest: MemoryTransitionRequest = {
      memoryId: proposed.memoryId,
      expectedVersion: proposed.version,
      fromStatus: proposed.status,
      toStatus: 'evidence_bound',
      actor: { kind: 'mind', actorId: IDS.mind },
      occurredAt: T1,
      supersededBy: null,
    };
    expect(() => transitionMemory(proposed, mindRequest)).toThrow(
      /Mind cannot/u,
    );
    expect(() =>
      controllerTransition(proposed, 'evidence_bound', T1),
    ).toThrow(/verified evidence binding entrypoint/u);
    expect(() => humanTransition(proposed, 'active', T1)).toThrow(
      /illegal memory transition/u,
    );
    expect(() =>
      transitionMemory(proposed, {
        ...mindRequest,
        actor: { kind: 'human', actorId: IDS.user },
      }),
    ).toThrow(/requires controller/u);
    expect(() =>
      transitionMemory(proposed, {
        ...mindRequest,
        expectedVersion: 99,
        actor: { kind: 'controller', actorId: IDS.controller },
      }),
    ).toThrow(/stale memory version/u);
    const evidence = bindEvidence(proposed);
    expect(() =>
      transitionMemory(evidence, {
        memoryId: evidence.memoryId,
        expectedVersion: evidence.version,
        fromStatus: evidence.status,
        toStatus: 'pending_review',
        actor: { kind: 'controller', actorId: IDS.controller },
        occurredAt: '2026-08-05T11:59:00.000Z',
        supersededBy: null,
      }),
    ).toThrow(/cannot precede/u);
  });

  it('makes concurrent approval retry fail against the incremented version', () => {
    const pending = controllerTransition(
      bindEvidence(proposal()),
      'pending_review',
      T2,
    );
    const request: MemoryTransitionRequest = {
      memoryId: pending.memoryId,
      expectedVersion: pending.version,
      fromStatus: 'pending_review',
      toStatus: 'active',
      actor: { kind: 'human', actorId: IDS.user },
      occurredAt: T3,
      supersededBy: null,
    };
    const first = transitionMemory(pending, request);

    expect(() => transitionMemory(first, request)).toThrow(/stale memory version/u);
  });

  it('supersedes without rewriting the old claim and requires a replacement ID', () => {
    const active = activate(proposal());
    expect(() =>
      controllerTransition(active, 'superseded', T4),
    ).toThrow(/must exclusively name/u);
    const superseded = controllerTransition(
      active,
      'superseded',
      T4,
      IDS.memory2,
    );

    expect(superseded.status).toBe('superseded');
    expect(superseded.supersededBy).toBe(IDS.memory2);
    expect(superseded.canonicalClaim).toBe(active.canonicalClaim);
  });

  it('never converts a Simulation into a Decision or Active record', () => {
    const simulation = proposal(IDS.memory3, {
      type: 'simulation',
      epistemicMode: 'simulation',
      canonicalClaim: 'Imagine a full neon visual field',
    });
    expect(() =>
      bindEvidence(
        simulation,
        candidate({
          type: 'simulation',
          epistemicMode: 'simulation',
          canonicalClaim: 'Imagine a full neon visual field',
        }),
      ),
    ).toThrow(/simulation remains isolated/u);
    expect(humanTransition(simulation, 'rejected', T1).status).toBe('rejected');
  });
});

describe('conflict and recall firewalls', () => {
  it('uses segment-aware hierarchical scope overlap', () => {
    expect(scopesOverlap('/', '/projects/neon-garden')).toBe(true);
    expect(
      scopesOverlap('/projects/neon-garden', '/projects/neon-garden/posters'),
    ).toBe(true);
    expect(scopesOverlap('/projects/a', '/projects/ab')).toBe(false);
    expect(scopesOverlap('/projects/a', '/projects/b')).toBe(false);
  });

  it('flags only same-workspace, same-key, overlapping, unequal active records', () => {
    const active = activate(proposal());
    const conflicting = proposal(IDS.memory2, {
      canonicalClaim: 'Use full-frame saturated cyberpunk neon',
      scopePath: '/projects/neon-garden/posters',
    });
    expect(findPotentialConflicts([active], conflicting)).toEqual([active]);
    expect(
      findPotentialConflicts(
        [active],
        MemoryRecordSchema.parse({
          ...conflicting,
          canonicalClaim: active.canonicalClaim,
        }),
      ),
    ).toEqual([]);
    expect(
      findPotentialConflicts(
        [active],
        MemoryRecordSchema.parse({
          ...conflicting,
          workspaceId: IDS.workspace2,
        }),
      ),
    ).toEqual([]);
  });

  it('excludes non-active, expired, wrong-scope, incomplete, and integrity-failed memory', () => {
    const active = activate(proposal());
    const options = {
      now: T4,
      workspaceId: IDS.workspace,
      scopePath: '/projects/neon-garden/posters',
      integrityVerified: true,
      evidenceCompleteMemoryIds: new Set([active.memoryId]),
      evidenceOverflowMemoryIds: new Set<string>(),
    };
    expect(assessRecallEligibility(active, options)).toEqual({
      eligible: true,
      reasons: [],
    });
    expect(selectRecallEligibleMemories([proposal(), active], options)).toEqual([
      active,
    ]);

    const expired = MemoryRecordSchema.parse({
      ...active,
      validUntil: T4,
    });
    expect(assessRecallEligibility(expired, options).reasons).toContain(
      RecallExclusionReason.EXPIRED,
    );
    expect(
      assessRecallEligibility(active, {
        ...options,
        workspaceId: IDS.workspace2,
      }).reasons,
    ).toContain(RecallExclusionReason.FOREIGN_WORKSPACE);
    expect(
      assessRecallEligibility(active, {
        ...options,
        scopePath: '/projects/other',
      }).reasons,
    ).toContain(RecallExclusionReason.SCOPE_MISMATCH);
    expect(
      assessRecallEligibility(active, {
        ...options,
        evidenceCompleteMemoryIds: new Set(),
      }).reasons,
    ).toContain(RecallExclusionReason.EVIDENCE_INCOMPLETE);
    expect(
      assessRecallEligibility(active, {
        ...options,
        integrityVerified: false,
      }).reasons,
    ).toContain(RecallExclusionReason.INTEGRITY_NOT_VERIFIED);
    expect(
      assessRecallEligibility(active, {
        ...options,
        evidenceOverflowMemoryIds: new Set([active.memoryId]),
      }).reasons,
    ).toContain(RecallExclusionReason.EVIDENCE_OVERFLOW);
  });
});

describe('grounded recall domain rules', () => {
  it('derives a stable copyable nonce and a canonical recomputable abstention', () => {
    const requestId = 'req_00000000-0000-4000-8000-000000000042';
    const nonce = groundedContextNonce(requestId);
    expect(nonce).toMatch(/^[0-9a-f]{16}$/u);
    expect(groundedContextNonce(requestId)).toBe(nonce);
    const abstention = buildLocalAbstentionAnswer(requestId);
    expect(abstention).toMatchObject({
      contextNonce: nonce,
      usedMemoryIds: [],
      uncertainty: 'high',
    });
    expect(buildLocalAbstentionAnswer(requestId)).toEqual(abstention);
  });

  it('enforces the honesty contract once for both adapter and controller', () => {
    const requestId = 'req_00000000-0000-4000-8000-000000000043';
    const nonce = groundedContextNonce(requestId);
    const memoryId = 'mem_00000000-0000-4000-8000-000000000001';
    const base = {
      protocol: 'continuum.grounded-answer.v1',
      contextNonce: nonce,
      answer: 'Grounded enough.',
      usedMemoryIds: [memoryId],
      uncertainty: 'none',
      unsupportedClaims: [],
    };
    expect(assessGroundedAnswerHonesty(base, nonce)).toBe('grounded');
    expect(
      assessGroundedAnswerHonesty(
        { ...base, usedMemoryIds: [], uncertainty: 'high' },
        nonce,
      ),
    ).toBe('abstention');
    expect(() =>
      assessGroundedAnswerHonesty(
        { ...base, usedMemoryIds: [], uncertainty: 'partial' },
        nonce,
      ),
    ).toThrow(/high uncertainty/u);
    expect(() =>
      assessGroundedAnswerHonesty(
        { ...base, unsupportedClaims: ['left unverified'] },
        nonce,
      ),
    ).toThrow(/incompatible with zero uncertainty/u);
    expect(() =>
      assessGroundedAnswerHonesty(
        { ...base, contextNonce: '0123456789abcdef' },
        nonce,
      ),
    ).toThrow(/does not echo/u);
  });

  it('keeps conflicted claim text out of context summaries and selects deterministically', () => {
    const conflict = {
      protocol: 'continuum.memory-conflict.v1',
      conflictId: 'cfl_00000000-0000-4000-8000-000000000009',
      workspaceId: IDS.workspace,
      conflictKey: 'visual.primary_style',
      existingMemoryId: 'mem_00000000-0000-4000-8000-000000000001',
      proposedMemoryId: 'mem_00000000-0000-4000-8000-000000000002',
      status: 'unresolved',
      detectedAt: T4,
      resolution: null,
      resolvedAt: null,
      resolvedBy: null,
    };
    const summary = describeConflictForContext(conflict);
    expect(summary).toContain('visual.primary_style');
    expect(summary).not.toContain('mem_');

    const reference = (
      memoryId: string,
      scopePath: string,
    ): Parameters<typeof selectGroundedReferences>[0][number] => ({
      memoryId,
      version: 4,
      type: 'decision',
      canonicalClaim: 'A claim.',
      scopePath,
      memoryDigest: `sha256:${'a'.repeat(64)}`,
      sourceEventIds: ['src_00000000-0000-4000-8000-000000000001'],
    });
    const shallow = reference('mem_00000000-0000-4000-8000-00000000000a', '/');
    const deep = reference(
      'mem_00000000-0000-4000-8000-00000000000b',
      '/projects/neon-garden',
    );
    const selection = selectGroundedReferences([shallow, deep], {
      maxCount: 1,
      byteBudget: 100_000,
      measureBytes: () => 10,
    });
    expect(selection.included.map((entry) => entry.memoryId)).toEqual([
      deep.memoryId,
    ]);
    expect(selection.truncated).toBe(true);
    const budgeted = selectGroundedReferences([shallow, deep], {
      maxCount: 8,
      byteBudget: 100_000,
      measureBytes: (included) => (included.length > 1 ? 200_000 : 10),
    });
    expect(budgeted.included).toHaveLength(1);
    expect(budgeted.truncated).toBe(true);
  });
});
