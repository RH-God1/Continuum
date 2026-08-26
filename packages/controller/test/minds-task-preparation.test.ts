import type { MemoryRecord } from '@continuum/contracts';
import { sha256Utf8 } from '@continuum/memory-kernel';
import type { GroundedSnapshot } from '@continuum/storage-sqlite';
import { describe, expect, it } from 'vitest';

import {
  MindsTaskPrepareRequestSchema,
  prepareMindsTask,
} from '../src/index.js';

const WORKSPACE = 'wsp_11111111-1111-4111-8111-111111111111';
const REQUEST = 'req_22222222-2222-4222-8222-222222222222';
const MEMORY = 'mem_33333333-3333-4333-8333-333333333333';
const PROPOSED_MEMORY = 'mem_66666666-6666-4666-8666-666666666666';
const CONFLICT = 'cfl_44444444-4444-4444-8444-444444444444';
const MIND = '55555555-5555-4555-8555-555555555555';
const NONCE = '0123456789abcdefghijklmnopqrstuv';
const HEAD = { sequence: 7, digest: `sha256:${'a'.repeat(64)}` };
const TIME = '2026-08-13T00:00:00.000Z';
const SOURCE = 'src_77777777-7777-4777-8777-777777777777';

const activeMemory: MemoryRecord = {
  protocol: 'continuum.memory-record.v1',
  memoryId: MEMORY,
  workspaceId: WORKSPACE,
  type: 'commitment',
  status: 'active',
  subject: 'Current milestone',
  canonicalClaim: 'The local milestone is ready for review.',
  conflictKey: 'milestone.current',
  scopePath: '/project',
  epistemicMode: 'human_approved',
  validFrom: TIME,
  supersedes: [],
  version: 1,
  createdAt: TIME,
  updatedAt: TIME,
};

const proposedMemory: MemoryRecord = {
  ...activeMemory,
  memoryId: PROPOSED_MEMORY,
  status: 'conflicted',
  epistemicMode: 'observed',
  canonicalClaim: 'The local milestone needs a different review outcome.',
  version: 4,
};

const unresolvedConflict = {
  protocol: 'continuum.memory-conflict.v1' as const,
  conflictId: CONFLICT,
  workspaceId: WORKSPACE,
  conflictKey: activeMemory.conflictKey,
  existingMemoryId: activeMemory.memoryId,
  proposedMemoryId: proposedMemory.memoryId,
  status: 'unresolved' as const,
  detectedAt: TIME,
  resolution: null,
  resolvedAt: null,
  resolvedBy: null,
};

const source = {
  protocol: 'continuum.source-event.v1' as const,
  sourceEventId: SOURCE,
  workspaceId: WORKSPACE,
  sourceType: 'manual' as const,
  authorId: 'usr_88888888-8888-4888-8888-888888888888',
  rawText: activeMemory.canonicalClaim,
  rawTextSha256: `sha256:${sha256Utf8(activeMemory.canonicalClaim)}`,
  occurredAt: TIME,
  createdAt: TIME,
};

const evidence = {
  protocol: 'continuum.evidence-binding.v1' as const,
  memoryId: MEMORY,
  sourceEventId: SOURCE,
  quote: activeMemory.canonicalClaim,
  startOffset: 0,
  endOffset: activeMemory.canonicalClaim.length,
  offsetUnit: 'utf16_code_unit' as const,
  quoteSha256: `sha256:${sha256Utf8(activeMemory.canonicalClaim)}`,
  sourceSha256: source.rawTextSha256,
};

const snapshot: GroundedSnapshot = {
  head: HEAD,
  memories: [activeMemory, proposedMemory],
  unresolvedConflicts: [unresolvedConflict],
  evidenceByMemoryId: { [MEMORY]: [evidence] },
  sourcesById: { [SOURCE]: source },
  integrityVerified: true,
};

const variants = [
  {
    taskVariant: 'capture.memory_extraction',
    requestId: REQUEST,
    rawText: 'Owner supplied note',
    sourceType: 'manual',
    scopePath: '/project',
  },
  {
    taskVariant: 'conversation.grounded_recall',
    requestId: REQUEST,
    question: 'What is the milestone?',
    scopePath: '/project',
    selectedExactBindings: null,
    selectedParentBindings: [],
  },
  {
    taskVariant: 'creation.continue_work',
    requestId: REQUEST,
    brief: 'Continue the product handoff.',
    scopePath: '/project/tasks/linkedin_post',
    selectedExactBindings: null,
    selectedParentBindings: [],
  },
  {
    taskVariant: 'explanation.personal_trust_lens',
    requestId: REQUEST,
    candidateKind: 'app',
    candidateId: 'candidate-1',
    candidateFingerprint: `sha256:${'b'.repeat(64)}`,
    question: 'Does this candidate fit how I currently work?',
    temporaryContext: 'Evaluating tools for the current handoff round only.',
    scopePath: '/project',
    selectedExactBindings: null,
    selectedParentBindings: [],
  },
  {
    taskVariant: 'explanation.memory_conflict',
    requestId: REQUEST,
    conflictId: CONFLICT,
  },
  {
    taskVariant: 'followup.operator_message',
    requestId: REQUEST,
    messageText: 'Draft a concise owner-facing update.',
  },
  {
    taskVariant: 'followup.commitment_draft',
    requestId: REQUEST,
    commitmentMemoryIds: [MEMORY],
    scopePath: '/project',
    selectedExactBindings: null,
    selectedParentBindings: [],
  },
  {
    taskVariant: 'probe.native_recall',
    requestId: REQUEST,
    question: 'What do you recall without injected verified memory?',
    isolationMode: 'NO_VERIFIED_MEMORY_INJECTED',
  },
] as const;

const resultProtocols = {
  'capture.memory_extraction': 'continuum.memory.v1',
  'conversation.grounded_recall': 'continuum.grounded-answer.v1',
  'creation.continue_work': 'continuum.simulation-list.v1',
  'explanation.personal_trust_lens':
    'continuum.personal-trust-lens-explanation.v1',
  'explanation.memory_conflict': 'continuum.conflict-explanation.v1',
  'followup.operator_message': 'continuum.operator-message-reply.v1',
  'followup.commitment_draft': 'continuum.follow-up-draft.v1',
  'probe.native_recall': 'continuum.native-recall-probe-result.v1',
} as const;

describe('deterministic Minds task preparation', () => {
  const preparableVariants = variants.filter(
    (variant) => variant.taskVariant !== 'capture.memory_extraction',
  );

  it.each(preparableVariants)(
    'prepares $taskVariant twice with byte-stable evidence',
    (request) => {
    const input = {
      workspaceId: WORKSPACE,
      mindId: MIND,
      request,
      responseNonce: NONCE,
      evaluatedAt: TIME,
      authorityHead: HEAD,
      snapshot,
      conflictContext:
        request.taskVariant === 'explanation.memory_conflict'
          ? {
              conflictId: CONFLICT,
              existingMemory: activeMemory,
              proposedMemory,
            }
          : null,
      publicEvidence:
        request.taskVariant === 'explanation.personal_trust_lens'
          ? { candidateId: 'candidate-1', report: { publicScore: 0.8 } }
          : null,
    };
    const first = prepareMindsTask(input);
    const second = prepareMindsTask(input);
    expect(second).toEqual(first);
    expect(first.protocol).toBe('continuum.minds-task-preparation-preview.v1');
    expect(first.providerMessagePostsPerformed).toBe(0);
    expect(first.authorityWritesPerformed).toBe(0);
    expect(first.externalWritesPerformed).toBe(0);
    expect(first.renderedManifestSha256).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(first.canonicalProviderRequest.taskVariant).toBe(request.taskVariant);
    expect(first.presentation.runtimeAuthorization.singleMessagePost).toBe(1);
    expect(first.presentation.runtimeAuthorization.afterStarted).toBe('GET_ONLY');
    if (request.taskVariant === 'creation.continue_work') {
      expect(first.presentation.validators).toHaveLength(5);
      expect(first.presentation.validators.every(({ ok }) => ok)).toBe(true);
    } else {
      expect(first.presentation.validators).toEqual([]);
    }

    const outputSchema = first.canonicalProviderRequest.outputSchema as {
      readonly properties?: Readonly<Record<string, unknown>>;
    };
    const properties = outputSchema.properties as
      | Readonly<Record<string, { readonly const?: unknown; readonly properties?: unknown }>>
      | undefined;
    expect(properties?.['protocol']?.const).toBe(
      'continuum.minds-task-reply.v2',
    );
    expect(properties?.['taskVariant']?.const).toBe(request.taskVariant);
    expect(properties?.['responseNonce']?.const).toBe(NONCE);
    const result = properties?.['result'] as
      | { readonly properties?: Readonly<Record<string, { readonly const?: unknown }>> }
      | undefined;
    expect(result?.properties?.['protocol']?.const).toBe(
      resultProtocols[request.taskVariant],
    );

    const exampleText = JSON.stringify(
      first.canonicalProviderRequest.responseFormatExample,
    );
    expect(exampleText).not.toContain(NONCE);
    expect(first.canonicalProviderRequest.responseFormatExample).toMatchObject({
      exampleOnly: true,
      reply: {
        protocol: 'continuum.minds-task-reply.v2',
        taskVariant: request.taskVariant,
        responseNonce: '<copy request.responseNonce exactly>',
      },
    });
  });

  it('rejects unknown request fields and transport-task mismatches at the contract boundary', () => {
    expect(
      MindsTaskPrepareRequestSchema.safeParse({
        ...variants[0],
        callerSelectedTransport: 'probe',
      }).success,
    ).toBe(false);
  });

  it('refuses to prepare the capture variant, which could take money and never settle', () => {
    // This test used to assert that preparation minted a deterministic
    // `sourceEventId` for the capture task. That id names a source_events row
    // nothing ever writes, and settlement requires the row to exist
    // ('validated extraction source is absent'), so a paid capture task could
    // only ever burn Cognition and wedge at completion_unknown. The old
    // assertion pinned the trap; this one pins the refusal. It goes back to
    // asserting a successful preparation when the missing source-event write
    // lands with a settlement test — see docs/LIMITATIONS.md #164.
    expect(() =>
      prepareMindsTask({
        workspaceId: WORKSPACE,
        mindId: MIND,
        request: variants[0],
        responseNonce: NONCE,
        evaluatedAt: TIME,
        authorityHead: HEAD,
        snapshot,
        conflictContext: null,
        publicEvidence: null,
      }),
    ).toThrow(/PREPARATION_VARIANT_CANNOT_SETTLE/u);
  });

  it('binds both exact conflict memories in the Provider allowlist and egress evidence', () => {
    const preview = prepareMindsTask({
      workspaceId: WORKSPACE,
      mindId: MIND,
      request: variants[4],
      responseNonce: NONCE,
      evaluatedAt: TIME,
      authorityHead: HEAD,
      snapshot,
      conflictContext: {
        conflictId: CONFLICT,
        existingMemory: activeMemory,
        proposedMemory,
      },
      publicEvidence: null,
    });

    expect(preview.selectedMemoryBindings.map(({ memoryId }) => memoryId)).toEqual([
      MEMORY,
      PROPOSED_MEMORY,
    ]);
    expect(preview.canonicalProviderRequest.allowedMemoryIds).toEqual([
      MEMORY,
      PROPOSED_MEMORY,
    ]);
    expect(preview.presentation.selectedMemories.map(({ memoryId }) => memoryId))
      .toEqual([MEMORY, PROPOSED_MEMORY]);
  });

  it('fails closed when the conflict journal or either role-specific memory drifts', () => {
    const base = {
      workspaceId: WORKSPACE,
      mindId: MIND,
      request: variants[4],
      responseNonce: NONCE,
      evaluatedAt: TIME,
      authorityHead: HEAD,
      snapshot,
      conflictContext: {
        conflictId: CONFLICT,
        existingMemory: activeMemory,
        proposedMemory,
      },
      publicEvidence: null,
    };
    const wrongWorkspace = 'wsp_99999999-9999-4999-8999-999999999999';
    for (const input of [
      {
        ...base,
        snapshot: { ...snapshot, unresolvedConflicts: [] },
      },
      {
        ...base,
        snapshot: {
          ...snapshot,
          unresolvedConflicts: [{ ...unresolvedConflict, status: 'resolved' as const,
            resolution: 'KEEP_EXISTING' as const, resolvedAt: TIME,
            resolvedBy: 'usr_99999999-9999-4999-8999-999999999999' }],
        },
      },
      {
        ...base,
        conflictContext: {
          ...base.conflictContext,
          proposedMemory: { ...proposedMemory, version: proposedMemory.version + 1 },
        },
      },
      {
        ...base,
        conflictContext: {
          ...base.conflictContext,
          existingMemory: { ...activeMemory, workspaceId: wrongWorkspace },
        },
      },
      {
        ...base,
        conflictContext: {
          conflictId: CONFLICT,
          existingMemory: proposedMemory,
          proposedMemory: activeMemory,
        },
      },
    ]) {
      expect(() => prepareMindsTask(input)).toThrow(/CONFLICT_BINDING/u);
    }
  });

  it('does not inject parent or unrelated private memory into exact-scope recall', () => {
    const parent = { ...activeMemory, memoryId: 'mem_77777777-7777-4777-8777-777777777777', scopePath: '/' };
    const unrelated = { ...activeMemory, memoryId: 'mem_88888888-8888-4888-8888-888888888888', scopePath: '/other' };
    const preview = prepareMindsTask({
      workspaceId: WORKSPACE,
      mindId: MIND,
      request: variants[1],
      responseNonce: NONCE,
      evaluatedAt: TIME,
      authorityHead: HEAD,
      snapshot: { ...snapshot, memories: [parent, unrelated, activeMemory] },
      conflictContext: null,
      publicEvidence: null,
    });
    expect(preview.canonicalProviderRequest.allowedMemoryIds).toEqual([MEMORY]);
    expect(JSON.stringify(preview.canonicalProviderRequest)).not.toContain(
      parent.memoryId,
    );
    expect(JSON.stringify(preview.canonicalProviderRequest)).not.toContain(
      unrelated.memoryId,
    );
  });

  it('builds a nonce-bound grounded context instead of sending bare memory records', () => {
    const preview = prepareMindsTask({
      workspaceId: WORKSPACE,
      mindId: MIND,
      request: variants[1],
      responseNonce: NONCE,
      evaluatedAt: TIME,
      authorityHead: HEAD,
      snapshot,
      conflictContext: null,
      publicEvidence: null,
    });
    const privateInput = preview.canonicalProviderRequest.privateInput;
    expect(privateInput).toMatchObject({
      protocol: 'continuum.grounded-context.v1',
      workspaceId: WORKSPACE,
      contextNonce: sha256Utf8(
        `continuum.minds-grounded-context.v1\u0000${NONCE}`,
      ).slice(0, 16),
      question: variants[1].question,
      scopePath: variants[1].scopePath,
      prohibitedMemoryIds: [],
      unresolvedConflicts: [],
      activeMemories: [
        expect.objectContaining({
          memoryId: MEMORY,
          version: activeMemory.version,
          canonicalClaim: activeMemory.canonicalClaim,
          sourceEventIds: [SOURCE],
        }),
      ],
    });
    expect(privateInput).not.toHaveProperty('selectedMemories');
    expect(privateInput).not.toHaveProperty('taskInput');
  });

  it('requires the commitment draft egress set to contain exactly commitment records', () => {
    const nonCommitment = {
      ...activeMemory,
      type: 'project_state' as const,
    };
    expect(() =>
      prepareMindsTask({
        workspaceId: WORKSPACE,
        mindId: MIND,
        request: variants[6],
        responseNonce: NONCE,
        evaluatedAt: TIME,
        authorityHead: HEAD,
        snapshot: { ...snapshot, memories: [nonCommitment] },
        conflictContext: null,
        publicEvidence: null,
      }),
    ).toThrow(/PREPARATION_COMMITMENT/u);

    const extraCommitment = {
      ...activeMemory,
      memoryId: 'mem_99999999-9999-4999-8999-999999999999',
      conflictKey: 'commitment.extra',
    };
    const extraSourceId = 'src_99999999-9999-4999-8999-999999999999';
    const extraSource = {
      ...source,
      sourceEventId: extraSourceId,
    };
    const extraEvidence = {
      ...evidence,
      memoryId: extraCommitment.memoryId,
      sourceEventId: extraSourceId,
    };
    expect(() =>
      prepareMindsTask({
        workspaceId: WORKSPACE,
        mindId: MIND,
        request: variants[6],
        responseNonce: NONCE,
        evaluatedAt: TIME,
        authorityHead: HEAD,
        snapshot: {
          ...snapshot,
          memories: [activeMemory, extraCommitment],
          evidenceByMemoryId: {
            ...snapshot.evidenceByMemoryId,
            [extraCommitment.memoryId]: [extraEvidence],
          },
          sourcesById: {
            ...snapshot.sourcesById,
            [extraSourceId]: extraSource,
          },
        },
        conflictContext: null,
        publicEvidence: null,
      }),
    ).toThrow(/PREPARATION_COMMITMENT/u);
  });

  it('enforces canonical request and presentation byte ceilings', () => {
    expect(() =>
      prepareMindsTask({
        workspaceId: WORKSPACE,
        mindId: MIND,
        request: {
          ...variants[0],
          rawText: '界'.repeat(700_000),
        },
        responseNonce: NONCE,
        evaluatedAt: TIME,
        authorityHead: HEAD,
        snapshot,
        conflictContext: null,
        publicEvidence: null,
      }),
    ).toThrow();
  });
});

describe('personal Trust Lens preparation carries the restored personal layer', () => {
  const trustRequest = variants[3];
  const trustInput = {
    workspaceId: WORKSPACE,
    mindId: MIND,
    request: trustRequest,
    responseNonce: NONCE,
    evaluatedAt: TIME,
    authorityHead: HEAD,
    snapshot,
    conflictContext: null,
    publicEvidence: { candidateId: 'candidate-1', report: { publicScore: 0.8 } },
  };

  it('discloses question, statement, and the exact selected memories', () => {
    const preview = prepareMindsTask(trustInput);
    const disclosure = preview.presentation.disclosure as Record<string, unknown>;
    expect(disclosure['question']).toBe(trustRequest.question);
    expect(disclosure['temporaryContext']).toBe(trustRequest.temporaryContext);
    expect(disclosure['personalMemoryCount']).toBe(1);
    expect(preview.selectedMemoryBindings.map(({ memoryId }) => memoryId)).toEqual(
      [MEMORY],
    );
    expect(preview.canonicalProviderRequest.allowedMemoryIds).toEqual([MEMORY]);
    const privateInput = preview.canonicalProviderRequest.privateInput as {
      readonly personalContext: readonly Record<string, unknown>[];
    };
    expect(privateInput.personalContext.map((entry) => entry['contextId'])).toEqual([
      'ctx.operator.question',
      'ctx.operator.statement',
      `ctx.memory.${MEMORY}`,
    ]);
    const memoryEntry = privateInput.personalContext[2] as Record<string, unknown>;
    expect(memoryEntry['canonicalClaim']).toBe(activeMemory.canonicalClaim);
    expect(memoryEntry['version']).toBe(activeMemory.version);
    // Bounded projection only — the full authority record (conflictKey,
    // epistemicMode, timestamps) must not ride into the paid payload.
    expect(memoryEntry['conflictKey']).toBeUndefined();
    expect(memoryEntry['epistemicMode']).toBeUndefined();
  });

  it('binds the personal layer into payloadSha256: a different question is a different payload', () => {
    const first = prepareMindsTask(trustInput);
    const second = prepareMindsTask({
      ...trustInput,
      request: { ...trustRequest, question: 'A materially different question?' },
    });
    expect(first.payloadSha256).not.toBe(second.payloadSha256);
    // And the two payloads stay distinct even though candidate, evidence,
    // and memory selection are identical (the collision direction).
    expect(first.requestSha256).not.toBe(second.requestSha256);
  });

  it('a zero-personal request still prepares with an explicitly empty personal layer', () => {
    const preview = prepareMindsTask({
      ...trustInput,
      request: {
        ...trustRequest,
        question: null,
        temporaryContext: null,
        selectedExactBindings: [],
      },
    });
    const disclosure = preview.presentation.disclosure as Record<string, unknown>;
    expect(disclosure['question']).toBeNull();
    expect(disclosure['personalMemoryCount']).toBe(0);
    expect(preview.canonicalProviderRequest.allowedMemoryIds).toEqual([]);
    expect(
      (preview.canonicalProviderRequest.privateInput as {
        readonly personalContext: readonly unknown[];
      }).personalContext,
    ).toEqual([]);
  });

  it('refuses a stale explicit memory binding instead of silently egressing the current bytes', () => {
    expect(() =>
      prepareMindsTask({
        ...trustInput,
        request: {
          ...trustRequest,
          selectedExactBindings: [
            {
              memoryId: MEMORY,
              version: activeMemory.version + 1,
              scopePath: activeMemory.scopePath,
              recordSha256: `sha256:${'c'.repeat(64)}`,
              utf8Bytes: 64,
            },
          ],
        },
      }),
    ).toThrow(/EGRESS_BINDING_STALE|EGRESS_BINDING_INELIGIBLE/u);
  });
});
