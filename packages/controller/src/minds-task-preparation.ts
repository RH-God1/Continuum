import {
  BoundedTextSchema,
  CanonicalTimestampSchema,
  ConflictIdSchema,
  GroundedAnswerSchema,
  GroundedMemoryContextSchema,
  GroundedMemoryReferenceSchema,
  MemoryIdSchema,
  MemoryProposalSchema,
  MemoryScopePathSchema,
  MindsTaskVariantSchema,
  PersonalTrustLensExplanationSchema,
  RequestIdSchema,
  SelectedMemoryBindingSchema,
  Sha256DigestSchema,
  SourceTypeSchema,
  WorkspaceAuthorityHeadSchema,
  WorkspaceIdSchema,
  transportTaskForVariant,
  type CanonicalJsonObject,
  type MemoryRecord,
  type MindsTaskProviderRequestV2,
  type MindsTaskVariant,
} from '@continuum/contracts';
import { verifyEvidenceBinding } from '@continuum/memory-domain';
import {
  ConflictExplanationSchema,
  FollowUpDraftOutputSchema,
  NativeRecallProbeResultSchema,
  OperatorMessageReplySchema,
  SimulationProposalListSchema,
  buildMindsTaskEnvelopeV2,
} from '@continuum/minds-adapter';
import {
  assertPlainJsonData,
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import type { GroundedSnapshot } from '@continuum/storage-sqlite';
import { z } from 'zod';

import { buildCreationContext } from './creation-context-template.js';
import {
  validateCreationPlatformContract,
  type PlatformValidatorRow,
} from './platform-validators.js';
import {
  selectConflictExplanationEgress,
  selectMindsEgressContext,
  type MindsEgressSelection,
} from './minds-egress-selection.js';
import { CONTINUUM_API_CONTROLLER_SERVICE_ID } from './service-identities.js';
import { deterministicId } from './ids.js';

const MAX_PROVIDER_REQUEST_BYTES = 1_048_576;
const MAX_PRESENTATION_BYTES = 2_097_152;

const selectedBindings = z.array(SelectedMemoryBindingSchema).max(64);

const PersonalTrustLensTaskPrepareRequestSchema = z
  .object({
    taskVariant: z.literal('explanation.personal_trust_lens'),
    requestId: RequestIdSchema,
    candidateKind: z.enum(['app', 'skill']),
    candidateId: z.string().min(1).max(256),
    candidateFingerprint: Sha256DigestSchema,
    /**
     * The personal layer that makes this a PERSONAL Trust Lens (ADR-006,
     * restored on the durable task path): the owner's own question, a
     * this-round-only context statement, and an explicit selection of
     * Active memories. Every field is server-revalidated against the
     * authority snapshot and disclosed verbatim in the confirmation
     * presentation; nothing egresses that the owner did not see listed.
     */
    question: BoundedTextSchema.nullable(),
    temporaryContext: BoundedTextSchema.nullable(),
    scopePath: MemoryScopePathSchema,
    selectedExactBindings: selectedBindings.nullable(),
    selectedParentBindings: selectedBindings,
  })
  .strict();

const ConflictExplanationTaskPrepareRequestSchema = z
  .object({
    taskVariant: z.literal('explanation.memory_conflict'),
    requestId: RequestIdSchema,
    conflictId: ConflictIdSchema,
  })
  .strict();

const OperatorMessageTaskPrepareRequestSchema = z
  .object({
    taskVariant: z.literal('followup.operator_message'),
    requestId: RequestIdSchema,
    messageText: BoundedTextSchema,
  })
  .strict();

const CommitmentDraftTaskPrepareRequestSchema = z
  .object({
    taskVariant: z.literal('followup.commitment_draft'),
    requestId: RequestIdSchema,
    commitmentMemoryIds: z.array(MemoryIdSchema).min(1).max(64),
    scopePath: MemoryScopePathSchema,
    selectedExactBindings: selectedBindings.nullable(),
    selectedParentBindings: selectedBindings,
  })
  .strict();

const NativeRecallProbeTaskPrepareRequestSchema = z
  .object({
    taskVariant: z.literal('probe.native_recall'),
    requestId: RequestIdSchema,
    question: BoundedTextSchema,
    isolationMode: z.literal('NO_VERIFIED_MEMORY_INJECTED'),
  })
  .strict();

export const MindsTaskPrepareRequestSchema = z.discriminatedUnion(
  'taskVariant',
  [
    z
      .object({
        taskVariant: z.literal('capture.memory_extraction'),
        requestId: RequestIdSchema,
        rawText: BoundedTextSchema,
        sourceType: SourceTypeSchema,
        scopePath: MemoryScopePathSchema,
      })
      .strict(),
    z
      .object({
        taskVariant: z.literal('conversation.grounded_recall'),
        requestId: RequestIdSchema,
        question: BoundedTextSchema,
        scopePath: MemoryScopePathSchema,
        selectedExactBindings: selectedBindings.nullable(),
        selectedParentBindings: selectedBindings,
      })
      .strict(),
    z
      .object({
        taskVariant: z.literal('creation.continue_work'),
        requestId: RequestIdSchema,
        brief: BoundedTextSchema,
        scopePath: MemoryScopePathSchema,
        selectedExactBindings: selectedBindings.nullable(),
        selectedParentBindings: selectedBindings,
      })
      .strict(),
    PersonalTrustLensTaskPrepareRequestSchema,
    ConflictExplanationTaskPrepareRequestSchema,
    OperatorMessageTaskPrepareRequestSchema,
    CommitmentDraftTaskPrepareRequestSchema,
    NativeRecallProbeTaskPrepareRequestSchema,
  ],
);

export type MindsTaskPrepareRequest = z.infer<
  typeof MindsTaskPrepareRequestSchema
>;

export interface MindsConflictPreparationContext {
  readonly conflictId: string;
  readonly existingMemory: MemoryRecord;
  readonly proposedMemory: MemoryRecord;
}

export interface PrepareMindsTaskInput {
  readonly workspaceId: string;
  readonly mindId: string;
  readonly request: unknown;
  readonly responseNonce: string;
  /** Server clock sampled for eligibility; never accepted from task request. */
  readonly evaluatedAt: string;
  readonly authorityHead: { readonly sequence: number; readonly digest: string };
  readonly snapshot: GroundedSnapshot;
  readonly conflictContext: MindsConflictPreparationContext | null;
  readonly publicEvidence: CanonicalJsonObject | null;
}

export interface MindsTaskPreparationPresentation {
  readonly protocol: 'continuum.minds-task-confirmation-presentation.v1';
  readonly rendererVersion: 1;
  readonly workspaceId: string;
  readonly mindId: string;
  readonly alias: string;
  readonly transportTask: string;
  readonly taskVariant: MindsTaskVariant;
  readonly validators: readonly PlatformValidatorRow[];
  readonly disclosure: CanonicalJsonObject;
  readonly selectedMemories: readonly CanonicalJsonObject[];
  readonly unselectedExactCandidates: CanonicalJsonObject;
  readonly optionalParentCandidates: CanonicalJsonObject;
  readonly providerRequestBytes: number;
  readonly providerRequestSha256: string;
  readonly cost: 'UNKNOWN_UNTIL_PROVIDER_OBSERVATION';
  readonly runtimeAuthorization: {
    readonly servicePrincipalId: string;
    readonly beforeStarted: readonly string[];
    readonly singleMessagePost: 1;
    readonly afterStarted: 'GET_ONLY';
    readonly pauseStopsRecoveryReads: true;
    readonly secondPostAuthorized: false;
    readonly arbitraryCommandAuthorized: false;
  };
}

export interface MindsTaskPreparationPreview {
  readonly protocol: 'continuum.minds-task-preparation-preview.v1';
  readonly requestId: string;
  readonly workspaceId: string;
  readonly mindId: string;
  readonly alias: string;
  readonly transportTask: string;
  readonly taskVariant: MindsTaskVariant;
  readonly selectedMemoryBindings: readonly ReturnType<
    typeof SelectedMemoryBindingSchema.parse
  >[];
  readonly canonicalProviderRequest: MindsTaskProviderRequestV2;
  readonly prepareRequestSha256: string;
  readonly requestSha256: string;
  readonly payloadSha256: string;
  readonly responseNonceSha256: string;
  readonly renderedManifestSha256: string;
  readonly authorityHead: { readonly sequence: number; readonly digest: string };
  readonly presentation: MindsTaskPreparationPresentation;
  readonly externalReads: readonly CanonicalJsonObject[];
  readonly externalWritesPerformed: 0;
  readonly providerMessagePostsPerformed: 0;
  readonly authorityWritesPerformed: 0;
}

export class MindsTaskPreparationError extends Error {
  readonly code: string;
  readonly actualBytes: number | undefined;

  constructor(code: string, message: string, actualBytes?: number) {
    super(`${code}: ${message}`);
    this.name = 'MindsTaskPreparationError';
    this.code = code;
    this.actualBytes = actualBytes;
  }
}

const fail = (code: string, message: string, actualBytes?: number): never => {
  throw new MindsTaskPreparationError(code, message, actualBytes);
};

/**
 * The single task-result validator shared by preparation, recovery matching,
 * and the later durable finalizers. Keeping this public prevents subtly
 * different schemas from deciding egress and settlement.
 */
export const mindsTaskResultSchemaFor = (
  variant: MindsTaskVariant,
): z.ZodType => {
  switch (variant) {
    case 'capture.memory_extraction':
      return MemoryProposalSchema;
    case 'conversation.grounded_recall':
      return GroundedAnswerSchema;
    case 'creation.continue_work':
      return SimulationProposalListSchema;
    case 'explanation.personal_trust_lens':
      return PersonalTrustLensExplanationSchema;
    case 'explanation.memory_conflict':
      return ConflictExplanationSchema;
    case 'followup.operator_message':
      return OperatorMessageReplySchema;
    case 'followup.commitment_draft':
      return FollowUpDraftOutputSchema;
    case 'probe.native_recall':
      return NativeRecallProbeResultSchema;
  }
};

const readableCandidateSet = (
  candidateSet: {
    readonly items: readonly { readonly memoryId: string }[];
    readonly totalCandidateCount: number;
    readonly returnedCandidateCount: number;
    readonly candidateSetSha256: string;
  },
  snapshot: GroundedSnapshot,
): CanonicalJsonObject => {
  const byId = new Map(snapshot.memories.map((memory) => [memory.memoryId, memory]));
  return {
    totalCandidateCount: candidateSet.totalCandidateCount,
    returnedCandidateCount: candidateSet.returnedCandidateCount,
    overflowCount:
      candidateSet.totalCandidateCount - candidateSet.returnedCandidateCount,
    candidateSetSha256: candidateSet.candidateSetSha256,
    items: candidateSet.items.map(({ memoryId }) => {
      const record = byId.get(memoryId);
      return {
        memoryId,
        subject: record?.subject ?? 'unavailable',
        scopePath: record?.scopePath ?? 'unavailable',
        version: record?.version ?? 0,
      };
    }),
  };
};

const noSelection = (
  authorityHead: MindsEgressSelection['authorityHead'],
): MindsEgressSelection => ({
  selected: [] as const,
  unselectedExactCandidates: {
    items: [] as const,
    totalCandidateCount: 0,
    returnedCandidateCount: 0,
    candidateSetSha256: sha256CanonicalJson([]),
  },
  optionalParentCandidates: {
    items: [] as const,
    totalCandidateCount: 0,
    returnedCandidateCount: 0,
    candidateSetSha256: sha256CanonicalJson([]),
  },
  authorityHead,
});

/** Pure zero-write preparation. Routes own nonce/challenge persistence later. */
export const prepareMindsTask = (
  rawInput: PrepareMindsTaskInput,
): MindsTaskPreparationPreview => {
  assertPlainJsonData(rawInput.request, '$request');
  const request = MindsTaskPrepareRequestSchema.parse(rawInput.request);
  const workspaceId = WorkspaceIdSchema.parse(rawInput.workspaceId);
  const mindId = z.string().uuid().parse(rawInput.mindId);
  const responseNonce = z
    .string()
    .regex(/^[A-Za-z0-9_-]{32,128}$/u)
    .parse(rawInput.responseNonce);
  const evaluatedAt = CanonicalTimestampSchema.parse(rawInput.evaluatedAt);
  const authorityHead = WorkspaceAuthorityHeadSchema.parse(
    rawInput.authorityHead,
  );
  if (
    rawInput.snapshot.head.sequence !== authorityHead.sequence ||
    rawInput.snapshot.head.digest !== authorityHead.digest
  ) {
    return fail(
      'PREPARATION_AUTHORITY_HEAD_DRIFT',
      'snapshot head does not match the requested authority head',
    );
  }
  const taskVariant = MindsTaskVariantSchema.parse(request.taskVariant);
  // This variant cannot settle, so it must never be authorized. Preparation
  // derives its `sourceEventId` deterministically (further down) for a source
  // event that nothing ever writes, and settlement requires that row to exist
  // ('validated extraction source is absent'). Authorizing it would spend real
  // Cognition and then wedge the task at completion_unknown with no reachable
  // terminal state. Refuse before any money can be committed; this reopens
  // when the missing source_events write lands together with a test that
  // proves settlement. See docs/LIMITATIONS.md #164.
  if (taskVariant === 'capture.memory_extraction') {
    return fail(
      'PREPARATION_VARIANT_CANNOT_SETTLE',
      'capture.memory_extraction has no source-event writer, so a paid task could never settle',
    );
  }
  const transportTask = transportTaskForVariant(taskVariant);
  const alias = `ctm-${sha256Utf8(workspaceId).slice(0, 20)}-${transportTask}`;

  let selection = noSelection(authorityHead);
  if (
    request.taskVariant === 'conversation.grounded_recall' ||
    request.taskVariant === 'creation.continue_work' ||
    request.taskVariant === 'followup.commitment_draft' ||
    request.taskVariant === 'explanation.personal_trust_lens'
  ) {
    selection = selectMindsEgressContext({
      workspaceId,
      snapshot: rawInput.snapshot,
      requestedScopePath: request.scopePath,
      evaluatedAt,
      selectedExactBindings: request.selectedExactBindings,
      selectedParentBindings: request.selectedParentBindings,
    });
  } else if (request.taskVariant === 'explanation.memory_conflict') {
    const context = rawInput.conflictContext;
    if (context === null || context.conflictId !== request.conflictId) {
      return fail(
        'PREPARATION_CONFLICT_BINDING_INVALID',
        'conflict context is absent or does not bind the requested conflict',
      );
    }
    selection = selectConflictExplanationEgress({
      workspaceId,
      snapshot: rawInput.snapshot,
      conflictId: request.conflictId,
      existingMemory: context.existingMemory,
      proposedMemory: context.proposedMemory,
    });
  }

  const selectedRecords = selection.selected.map((binding) => {
    const record = rawInput.snapshot.memories.find(
      ({ memoryId }) => memoryId === binding.memoryId,
    );
    if (record === undefined) {
      return fail(
        'PREPARATION_SELECTED_MEMORY_MISSING',
        'selected memory disappeared from the authority snapshot',
      );
    }
    return record;
  });

  if (request.taskVariant === 'followup.commitment_draft') {
    const requestedIds = [...request.commitmentMemoryIds].sort();
    const selectedIds = selectedRecords.map(({ memoryId }) => memoryId).sort();
    if (
      new Set(request.commitmentMemoryIds).size !==
        request.commitmentMemoryIds.length ||
      requestedIds.length !== selectedIds.length ||
      requestedIds.some((memoryId, index) => memoryId !== selectedIds[index])
    ) {
      return fail(
        'PREPARATION_COMMITMENT_SELECTION_INVALID',
        'the commitment ID set must exactly equal the selected egress set',
      );
    }
    if (selectedRecords.some((record) => record.type !== 'commitment')) {
      return fail(
        'PREPARATION_COMMITMENT_TYPE_INVALID',
        'commitment drafts may disclose only commitment memory records',
      );
    }
  }

  let disclosure: CanonicalJsonObject;
  let privateInput: CanonicalJsonObject;
  let externalReads: readonly CanonicalJsonObject[] = [];
  if (request.taskVariant === 'explanation.memory_conflict') {
    const context = rawInput.conflictContext;
    if (
      context === null ||
      context.conflictId !== request.conflictId ||
      context.existingMemory.workspaceId !== workspaceId ||
      context.proposedMemory.workspaceId !== workspaceId
    ) {
      return fail(
        'PREPARATION_CONFLICT_BINDING_INVALID',
        'conflict context is absent or not bound to this request and Workspace',
      );
    }
    const existingMemory = selectedRecords.find(
      ({ memoryId }) => memoryId === context.existingMemory.memoryId,
    );
    const proposedMemory = selectedRecords.find(
      ({ memoryId }) => memoryId === context.proposedMemory.memoryId,
    );
    if (existingMemory === undefined || proposedMemory === undefined) {
      return fail(
        'PREPARATION_CONFLICT_BINDING_INVALID',
        'conflict egress selection did not preserve both role-specific memories',
      );
    }
    disclosure = {
      conflictId: request.conflictId,
      existingMemory: existingMemory as unknown as CanonicalJsonObject,
      proposedMemory: proposedMemory as unknown as CanonicalJsonObject,
    };
    privateInput = disclosure;
  } else if (request.taskVariant === 'explanation.personal_trust_lens') {
    if (rawInput.publicEvidence === null) {
      return fail(
        'PREPARATION_PUBLIC_EVIDENCE_MISSING',
        'Personal Trust Lens requires its bounded public evidence result',
      );
    }
    // Each personal disclosure item carries a citable contextId in the
    // established `ctx.(operator|memory).*` vocabulary (ContextFactIdSchema
    // constrains reply citations to exactly that shape) so the Mind's
    // explanation points can attribute claims to the exact question,
    // statement, or memory that grounds them — deep validation admits only
    // these IDs. Memory entries egress a bounded projection (never the full
    // authority record); the confirmation presentation still lists the full
    // records via selectedMemories.
    const personalContext = [
      ...(request.question === null
        ? []
        : [
            {
              contextId: 'ctx.operator.question',
              kind: 'question',
              text: request.question,
            },
          ]),
      ...(request.temporaryContext === null
        ? []
        : [
            {
              contextId: 'ctx.operator.statement',
              kind: 'temporary_context',
              text: request.temporaryContext,
            },
          ]),
      ...selectedRecords.map((record) => ({
        contextId: `ctx.memory.${record.memoryId}`,
        kind: 'personal_memory',
        memoryId: record.memoryId,
        version: record.version,
        type: record.type,
        subject: record.subject,
        canonicalClaim: record.canonicalClaim,
        scopePath: record.scopePath,
      })),
    ];
    disclosure = {
      candidateKind: request.candidateKind,
      candidateId: request.candidateId,
      candidateFingerprint: request.candidateFingerprint,
      question: request.question,
      temporaryContext: request.temporaryContext,
      personalMemoryCount: selectedRecords.length,
      publicEvidence: rawInput.publicEvidence,
    };
    // candidateKind/candidateId/candidateFingerprint/publicEvidence stay at
    // the top level: the settlement finalizer and the v2 record's
    // publicEvidenceSha256 read exactly those keys, and payloadSha256 (the
    // record's contextSha256) binds the personal fields without any record
    // schema change.
    privateInput = {
      candidateKind: request.candidateKind,
      candidateId: request.candidateId,
      candidateFingerprint: request.candidateFingerprint,
      publicEvidence: rawInput.publicEvidence,
      personalContext,
    } as unknown as CanonicalJsonObject;
    externalReads = [
      {
        kind: 'public_bazaar_evidence',
        method: 'GET',
        candidateId: request.candidateId,
      },
    ];
  } else if (request.taskVariant === 'creation.continue_work') {
    // W3.5: the versioned context-assembly template renders the exact
    // grounded projection the Mind receives; payloadSha256 (already bound
    // into the confirmed egress manifest) therefore hashes this rendering,
    // and the confirmation presentation discloses the same object verbatim.
    const renderedContext = buildCreationContext({
      workspaceId,
      brief: request.brief,
      scopePath: request.scopePath,
      selectedRecords,
    });
    disclosure = renderedContext;
    privateInput = renderedContext;
  } else {
    const { requestId: _requestId, taskVariant: _taskVariant, ...taskInput } =
      request;
    disclosure =
      request.taskVariant === 'capture.memory_extraction'
        ? ({
            ...taskInput,
            sourceEventId: deterministicId(
              'src',
              'continuum.minds-task.capture.source.v1',
              [workspaceId, request.requestId],
            ),
          } as unknown as CanonicalJsonObject)
        : (taskInput as unknown as CanonicalJsonObject);
    privateInput = {
      taskInput: disclosure,
      selectedMemories: selectedRecords as unknown as readonly CanonicalJsonObject[],
    };
  }

  if (request.taskVariant === 'conversation.grounded_recall') {
    const activeMemories = selectedRecords.map((memory) => {
      const bindings = rawInput.snapshot.evidenceByMemoryId[memory.memoryId] ?? [];
      const sourceEventIds = new Set<string>();
      if (bindings.length === 0) {
        return fail(
          'PREPARATION_GROUNDED_EVIDENCE_INVALID',
          'a selected grounded memory has no evidence binding',
        );
      }
      for (const binding of bindings) {
        const source = rawInput.snapshot.sourcesById[binding.sourceEventId];
        if (source === undefined) {
          return fail(
            'PREPARATION_GROUNDED_EVIDENCE_INVALID',
            'a selected grounded memory references an absent source',
          );
        }
        try {
          verifyEvidenceBinding(source, memory, binding);
        } catch {
          return fail(
            'PREPARATION_GROUNDED_EVIDENCE_INVALID',
            'a selected grounded memory has invalid evidence bytes',
          );
        }
        sourceEventIds.add(binding.sourceEventId);
      }
      return GroundedMemoryReferenceSchema.parse({
        memoryId: memory.memoryId,
        version: memory.version,
        type: memory.type,
        canonicalClaim: memory.canonicalClaim,
        scopePath: memory.scopePath,
        memoryDigest: sha256CanonicalJson(memory as unknown as JsonValue),
        sourceEventIds: [...sourceEventIds].sort(),
      });
    });
    privateInput = GroundedMemoryContextSchema.parse({
      protocol: 'continuum.grounded-context.v1',
      workspaceId,
      contextNonce: sha256Utf8(
        `continuum.minds-grounded-context.v1\u0000${responseNonce}`,
      ).slice(0, 16),
      question: request.question,
      scopePath: request.scopePath,
      activeMemories,
      // Unselected and conflict IDs are deliberately absent from the paid
      // envelope. The finalizer still rejects every usedMemoryId outside the
      // exact confirmed allowlist.
      unresolvedConflicts: [],
      prohibitedMemoryIds: [],
    }) as unknown as CanonicalJsonObject;
  }

  const allowedMemoryIds = selectedRecords
    .map(({ memoryId }) => memoryId)
    .sort();
  const builtEnvelope = buildMindsTaskEnvelopeV2({
    task: transportTask,
    taskVariant,
    responseNonce,
    allowedMemoryIds,
    privateInput,
    resultSchema: mindsTaskResultSchemaFor(taskVariant),
  });
  const canonicalProviderRequest = builtEnvelope.envelope;
  assertPlainJsonData(canonicalProviderRequest, '$canonicalProviderRequest');
  const providerRequestBytes = new TextEncoder().encode(
    canonicalJson(canonicalProviderRequest),
  ).byteLength;
  if (providerRequestBytes > MAX_PROVIDER_REQUEST_BYTES) {
    return fail(
      'PROVIDER_REQUEST_TOO_LARGE',
      `canonical Provider request exceeds ${String(MAX_PROVIDER_REQUEST_BYTES)} UTF-8 bytes`,
      providerRequestBytes,
    );
  }
  const requestSha256 = builtEnvelope.requestSha256;
  const validators =
    taskVariant === 'creation.continue_work'
      ? validateCreationPlatformContract(privateInput['platformContract'])
      : Object.freeze([] as readonly PlatformValidatorRow[]);
  const presentation: MindsTaskPreparationPresentation = {
    protocol: 'continuum.minds-task-confirmation-presentation.v1',
    rendererVersion: 1,
    workspaceId,
    mindId,
    alias,
    transportTask,
    taskVariant,
    validators,
    disclosure,
    selectedMemories: selectedRecords as unknown as readonly CanonicalJsonObject[],
    unselectedExactCandidates: readableCandidateSet(
      selection.unselectedExactCandidates,
      rawInput.snapshot,
    ),
    optionalParentCandidates: readableCandidateSet(
      selection.optionalParentCandidates,
      rawInput.snapshot,
    ),
    providerRequestBytes,
    providerRequestSha256: requestSha256,
    cost: 'UNKNOWN_UNTIL_PROVIDER_OBSERVATION',
    runtimeAuthorization: {
      servicePrincipalId: CONTINUUM_API_CONTROLLER_SERVICE_ID,
      beforeStarted: [
        'mind.get',
        'balance.get',
        'conversation.get',
        'conversation.ensure_idempotent',
        'conversation.history.get',
      ],
      singleMessagePost: 1,
      afterStarted: 'GET_ONLY',
      pauseStopsRecoveryReads: true,
      secondPostAuthorized: false,
      arbitraryCommandAuthorized: false,
    },
  };
  assertPlainJsonData(presentation, '$presentation');
  const presentationBytes = new TextEncoder().encode(
    canonicalJson(presentation),
  ).byteLength;
  if (presentationBytes > MAX_PRESENTATION_BYTES) {
    return fail(
      'PREPARATION_PRESENTATION_TOO_LARGE',
      `confirmation presentation exceeds ${String(MAX_PRESENTATION_BYTES)} UTF-8 bytes`,
      presentationBytes,
    );
  }

  return cloneAndFreezeJson({
    protocol: 'continuum.minds-task-preparation-preview.v1',
    requestId: request.requestId,
    workspaceId,
    mindId,
    alias,
    transportTask,
    taskVariant,
    selectedMemoryBindings: selection.selected,
    canonicalProviderRequest,
    prepareRequestSha256: sha256CanonicalJson({ workspaceId, request }),
    requestSha256,
    payloadSha256: sha256CanonicalJson(privateInput),
    responseNonceSha256: builtEnvelope.responseNonceSha256,
    renderedManifestSha256: sha256CanonicalJson(presentation),
    authorityHead,
    presentation,
    externalReads,
    externalWritesPerformed: 0,
    providerMessagePostsPerformed: 0,
    authorityWritesPerformed: 0,
  } as unknown as JsonValue) as unknown as MindsTaskPreparationPreview;
};
