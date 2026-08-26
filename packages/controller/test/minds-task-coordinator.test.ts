import type {
  ConfirmedMindsTaskPreparation,
  MemoryRecord,
  PrincipalBinding,
  SourceEvent,
} from '@continuum/contracts';
import {
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import type {
  ConfirmedMindsTaskAuthorizationInput,
  MindsTaskProjection,
} from '@continuum/storage-sqlite';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_MINDS_TASK_SAFETY_POLICY,
  CaptureToMemoryController,
  MindsTaskCoordinator,
  ProposalGate,
  assertPrivateMindsTaskAuthority,
  prepareMindsTask,
  type MindsTaskPreparationPreview,
} from '../src/index.js';

const id = (prefix: string, n: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const WORKSPACE_ID = id('wsp', 1);
const OTHER_WORKSPACE_ID = id('wsp', 11);
const REQUEST_ID = id('req', 2);
const OWNER_ID = id('usr', 3);
const OTHER_OWNER_ID = id('usr', 13);
const MIND_ID = '00000000-0000-4000-8000-000000000004';
const OTHER_MIND_ID = '00000000-0000-4000-8000-000000000014';
const MEMORY_ID = id('mem', 21);
const SOURCE_ID = id('src', 22);
const NOW = '2026-08-13T04:00:00.000Z';
const TOKEN = '00000000-0000-4000-8000-000000000005';
const PRIVATE_CANARY = 'PRIVATE-CANARY-DO-NOT-COPY';
const TASK_TEMP_ROOT = realpathSync(
  fileURLToPath(new URL('../../../.agent-tmp/', import.meta.url)),
);
const taskDirectories: string[] = [];

const principalFor = (
  workspaceId = WORKSPACE_ID,
  ownerId = OWNER_ID,
): PrincipalBinding => ({
  protocol: 'continuum.principal-binding.v1',
  principalId: ownerId,
  kind: 'human',
  displayName: 'Continuum owner',
  workspaceId,
  mindId: null,
  ruleId: null,
  ruleVersion: null,
});

const activeMemoryFor = (workspaceId: string): MemoryRecord => ({
  protocol: 'continuum.memory-record.v1',
  memoryId: MEMORY_ID,
  workspaceId,
  type: 'project_state',
  status: 'active',
  subject: 'Private milestone',
  canonicalClaim: PRIVATE_CANARY,
  conflictKey: 'project.private_milestone',
  scopePath: '/project',
  epistemicMode: 'human_approved',
  validFrom: NOW,
  supersedes: [],
  version: 1,
  createdAt: NOW,
  updatedAt: NOW,
});

const sourceFor = (workspaceId: string): SourceEvent => ({
  protocol: 'continuum.source-event.v1',
  sourceEventId: SOURCE_ID,
  workspaceId,
  sourceType: 'manual',
  authorId: OWNER_ID,
  rawText: PRIVATE_CANARY,
  rawTextSha256: `sha256:${sha256Utf8(PRIVATE_CANARY)}`,
  occurredAt: NOW,
  createdAt: NOW,
});

const preview = (options: {
  readonly workspaceId?: string;
  readonly mindId?: string;
  readonly requestId?: string;
  readonly selectedEvidence?: boolean;
  readonly privateCanary?: string;
} = {}): MindsTaskPreparationPreview => {
  const workspaceId = options.workspaceId ?? WORKSPACE_ID;
  const mindId = options.mindId ?? MIND_ID;
  const requestId = options.requestId ?? REQUEST_ID;
  const selectedEvidence = options.selectedEvidence === true;
  const privateCanary = options.privateCanary ?? PRIVATE_CANARY;
  const memory = activeMemoryFor(workspaceId);
  const selectedMemoryBindings = selectedEvidence
    ? [
        {
          memoryId: MEMORY_ID,
          version: 1,
          scopePath: '/project',
          recordSha256: sha256CanonicalJson(memory as unknown as JsonValue),
          utf8Bytes: new TextEncoder().encode(JSON.stringify(memory)).byteLength,
        },
      ]
    : [];
  const canonicalProviderRequest = {
    protocol: 'continuum.minds-task.v2' as const,
    task: 'probe' as const,
    taskVariant: 'probe.native_recall' as const,
    responseNonce: '0123456789abcdefghijklmnopqrstuv',
    instruction: 'Return exactly one JSON object.',
    allowedMemoryIds: selectedMemoryBindings.map(({ memoryId }) => memoryId),
    privateInput: { privateCanary },
    outputSchema: {},
    responseFormatExample: {},
  };
  const presentation = {
    protocol: 'continuum.minds-task-confirmation-presentation.v1' as const,
    rendererVersion: 1 as const,
    workspaceId,
    mindId,
    alias: 'ctm-11111111111111111111-probe',
    transportTask: 'probe',
    taskVariant: 'probe.native_recall' as const,
    validators: [],
    disclosure: { question: 'Private question' },
    selectedMemories: selectedEvidence
      ? ([memory] as unknown as readonly Record<string, JsonValue>[])
      : [],
    unselectedExactCandidates: {},
    optionalParentCandidates: {},
    providerRequestBytes: 1,
    providerRequestSha256: sha256CanonicalJson(canonicalProviderRequest),
    cost: 'UNKNOWN_UNTIL_PROVIDER_OBSERVATION' as const,
    runtimeAuthorization: {
      servicePrincipalId: id('svc', 101),
      beforeStarted: [
        'mind.get',
        'balance.get',
        'conversation.get',
        'conversation.ensure_idempotent',
        'conversation.history.get',
      ],
      singleMessagePost: 1 as const,
      afterStarted: 'GET_ONLY' as const,
      pauseStopsRecoveryReads: true as const,
      secondPostAuthorized: false as const,
      arbitraryCommandAuthorized: false as const,
    },
  };
  return {
    protocol: 'continuum.minds-task-preparation-preview.v1',
    requestId,
    workspaceId,
    mindId,
    alias: presentation.alias,
    transportTask: 'probe',
    taskVariant: 'probe.native_recall',
    selectedMemoryBindings,
    canonicalProviderRequest,
    prepareRequestSha256: `sha256:${'1'.repeat(64)}`,
    requestSha256: sha256CanonicalJson(canonicalProviderRequest),
    payloadSha256: sha256CanonicalJson(canonicalProviderRequest.privateInput),
    responseNonceSha256: `sha256:${sha256Utf8(canonicalProviderRequest.responseNonce)}`,
    renderedManifestSha256: sha256CanonicalJson(presentation),
    authorityHead: { sequence: 0, digest: `sha256:${'0'.repeat(64)}` },
    presentation,
    externalReads: [],
    externalWritesPerformed: 0,
    providerMessagePostsPerformed: 0,
    authorityWritesPerformed: 0,
  };
};

interface HarnessOptions {
  readonly maxAttemptedSendsPerWindow?: number;
  readonly count?: number;
  readonly unresolved?: readonly MindsTaskProjection[];
  readonly evidenceWorkspaceId?: string;
  readonly commitDisposition?: 'committed' | 'already_committed';
}

const harness = (options: HarnessOptions = {}) => {
  const commit = vi.fn(
    (bundle: ConfirmedMindsTaskAuthorizationInput) => ({
      disposition: options.commitDisposition ?? ('committed' as const),
      actionId: bundle.preparation.actionId,
    }),
  );
  const count = vi.fn(() => options.count ?? 0);
  const memory = activeMemoryFor(options.evidenceWorkspaceId ?? WORKSPACE_ID);
  const source = sourceFor(options.evidenceWorkspaceId ?? WORKSPACE_ID);
  const store = {
    status: () => ({ databasePath: ':memory:', journalAnchorPath: null }),
    getWorkspaceJournalHead: () => ({
      sequence: 0,
      digest: `sha256:${'0'.repeat(64)}`,
    }),
    listActionStates: () => [],
    listAgencyRecords: () => [],
    listUnresolvedMindsTaskProjectionsForMind: () => options.unresolved ?? [],
    countCredentialWideAttemptedMindsSendsSince: count,
    commitConfirmedMindsTaskAuthorization: commit,
    getMemory: (memoryId: string) =>
      memoryId === MEMORY_ID ? memory : null,
    getProposalSourceEvent: (memoryId: string) =>
      memoryId === MEMORY_ID ? source : null,
    getEvidenceBindings: () => [],
    getSource: (sourceEventId: string) =>
      sourceEventId === SOURCE_ID ? source : null,
  };
  const controller = new CaptureToMemoryController({
    store: store as never,
    extractor: {
      extract: async () => {
        throw new Error('confirmation never invokes extraction');
      },
    },
    controllerServiceId: id('svc', 101),
  });
  const gate = new ProposalGate({ store: store as never, controller });
  const safetyPolicy = {
    ...DEFAULT_MINDS_TASK_SAFETY_POLICY,
    maxAttemptedSendsPerWindow:
      options.maxAttemptedSendsPerWindow ?? 8,
  };
  const coordinator = new MindsTaskCoordinator({
    store,
    gate,
    clock: () => NOW,
    safetyPolicy,
  });
  return { coordinator, gate, commit, count, safetyPolicy, store };
};

const confirmation = (
  coordinator: MindsTaskCoordinator,
  current: MindsTaskPreparationPreview,
  overrides: Readonly<Record<string, unknown>> = {},
) => ({
  current,
  confirmationToken: TOKEN,
  principal: principalFor(current.workspaceId),
  renderedContextSha256: sha256CanonicalJson(
    coordinator.renderConfirmation(current) as unknown as JsonValue,
  ),
  overrideForActionId: null,
  ...overrides,
});

const unresolvedProjection = (options: {
  readonly actionId?: string;
  readonly alias?: string;
  readonly confirmedAt?: string;
  readonly responseConflict?: boolean;
} = {}): MindsTaskProjection =>
  ({
    preparation: {
      actionId: options.actionId ?? id('acn', 31),
      alias: options.alias ?? 'ctm-22222222222222222222-probe',
      confirmedAt: options.confirmedAt ?? NOW,
    },
    latestAudit: options.responseConflict
      ? { responseConflict: true }
      : null,
  }) as unknown as MindsTaskProjection;

const deepClone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const forbiddenPrivateKeys = [
  'canonicalProviderRequest',
  'privateInput',
  'responseNonce',
  'confirmationToken',
  'confirmationTokenSha256',
  'canonicalPrivateInput',
  'canonicalPrompt',
] as const;

const collectKeys = (value: unknown, target: string[] = []): readonly string[] => {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, target);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      target.push(key);
      collectKeys(child, target);
    }
  }
  return target;
};

const presentationMutations: readonly [
  string,
  (value: Record<string, unknown>) => void,
][] = [
  ['protocol', (value) => { value['protocol'] = 'forged'; }],
  ['rendererVersion', (value) => { value['rendererVersion'] = 2; }],
  ['preparationPreview.disclosure', (value) => {
    ((value['preparationPreview'] as Record<string, unknown>)['disclosure'] as Record<string, unknown>)['question'] = 'forged';
  }],
  ['identities.actionId', (value) => {
    (value['identities'] as Record<string, unknown>)['actionId'] = id('acn', 999);
  }],
  ['bindings.authorityHead', (value) => {
    ((value['bindings'] as Record<string, unknown>)['authorityHead'] as Record<string, unknown>)['sequence'] = 1;
  }],
  ['safetyPolicy.maxAttemptedSendsPerWindow', (value) => {
    (value['safetyPolicy'] as Record<string, unknown>)['maxAttemptedSendsPerWindow'] = 7;
  }],
  ['safetyPolicy.maxSendDelayMs', (value) => {
    (value['safetyPolicy'] as Record<string, unknown>)['maxSendDelayMs'] = 1;
  }],
  ['safetyPolicy.minimumCognitionBalance', (value) => {
    (value['safetyPolicy'] as Record<string, unknown>)['minimumCognitionBalance'] = 2;
  }],
  ['runtimeAuthorization.protocol', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['protocol'] = 'forged';
  }],
  ['runtimeAuthorization.preparationId', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['preparationId'] = id('mtp', 998);
  }],
  ['runtimeAuthorization.actionId', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['actionId'] = id('acn', 997);
  }],
  ['runtimeAuthorization.requestSha256', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['requestSha256'] = `sha256:${'f'.repeat(64)}`;
  }],
  ['runtimeAuthorization.servicePrincipalId', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['servicePrincipalId'] = id('svc', 996);
  }],
  ['runtimeAuthorization.mode', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['mode'] = 'two_posts';
  }],
  ['runtimeAuthorization.allowedPreStartOperations', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['allowedPreStartOperations'] = ['mind.get'];
  }],
  ['runtimeAuthorization.allowedSendOperation', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['allowedSendOperation'] = 'message.send_twice';
  }],
  ['runtimeAuthorization.allowedPostStartProviderReads', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['allowedPostStartProviderReads'] = ['mind.get'];
  }],
  ['runtimeAuthorization.allowedLocalTransitions', (value) => {
    (value['runtimeAuthorization'] as Record<string, unknown>)['allowedLocalTransitions'] = ['settled_succeeded'];
  }],
  ['confirmationSemantics.maxSendDelayMs', (value) => {
    (value['confirmationSemantics'] as Record<string, unknown>)['maxSendDelayMs'] = 1;
  }],
  ['confirmationSemantics.providerPostsAuthorized', (value) => {
    (value['confirmationSemantics'] as Record<string, unknown>)['providerPostsAuthorized'] = 2;
  }],
  ['confirmationSemantics.confirmedAt', (value) => {
    (value['confirmationSemantics'] as Record<string, unknown>)['confirmedAt'] = NOW;
  }],
  ['confirmationSemantics.sendBy', (value) => {
    (value['confirmationSemantics'] as Record<string, unknown>)['sendBy'] = 'CALLER_TIME';
  }],
  ['confirmationSemantics.providerPostOccursDuringConfirmation', (value) => {
    (value['confirmationSemantics'] as Record<string, unknown>)['providerPostOccursDuringConfirmation'] = true;
  }],
  ['confirmationSemantics.confirmationTokenDisplayedOrPersisted', (value) => {
    (value['confirmationSemantics'] as Record<string, unknown>)['confirmationTokenDisplayedOrPersisted'] = true;
  }],
];

afterEach(() => {
  for (const directory of taskDirectories.splice(0)) {
    if (!directory.startsWith(`${TASK_TEMP_ROOT}/minds-coordinator-`)) {
      throw new Error(`refusing to clean unexpected test path: ${directory}`);
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('Minds task confirmation coordinator', () => {
  it('confirms one exact server-rendered draft as one local authorized Action', () => {
    const { coordinator, commit } = harness();
    const current = preview();
    const result = coordinator.confirm(confirmation(coordinator, current));

    expect(result.taskId).toBe(result.actionId);
    expect(result.state).toBe('authorized');
    expect(commit).toHaveBeenCalledOnce();
  });

  it('keeps the private request in only the Preparation and emits one bounded Gate reference', () => {
    const { coordinator } = harness();
    const current = preview({ selectedEvidence: true });
    const bundle = coordinator.buildAuthorizationBundle(
      confirmation(coordinator, current),
    );

    expect(JSON.stringify(bundle.preparation)).toContain(PRIVATE_CANARY);
    expect(bundle.proposal.evidenceMemoryIds).toEqual([MEMORY_ID]);
    expect(bundle.preparation.selectedMemoryBindings.map(({ memoryId }) => memoryId))
      .toEqual(bundle.proposal.evidenceMemoryIds);
    expect(bundle.preparation.taskId).toBe(bundle.preparation.actionId);
    expect(bundle.actionEvents[0].request?.taskId).toBeNull();
    expect(bundle.actionEvents[0].request?.params).toEqual(
      bundle.executionInput.params,
    );

    for (const publicAuthority of [
      bundle.executionInput,
      bundle.proposal,
      bundle.decision,
      bundle.receipt,
      bundle.actionEvents,
      bundle.overrideEvent,
    ]) {
      const serialized = JSON.stringify(publicAuthority);
      expect(serialized).not.toContain(PRIVATE_CANARY);
      expect(serialized).not.toContain(current.canonicalProviderRequest.responseNonce);
      for (const key of forbiddenPrivateKeys) {
        expect(collectKeys(publicAuthority)).not.toContain(key);
      }
    }
  });

  it('re-renders every authorization field and writes nothing for any presentation drift', () => {
    const current = preview();
    for (const [label, mutate] of presentationMutations) {
      const { coordinator, commit } = harness();
      const rendered = coordinator.renderConfirmation(current);
      const forged = deepClone(
        rendered as unknown as Record<string, unknown>,
      );
      mutate(forged);
      expect(
        () =>
          coordinator.confirm(
            confirmation(coordinator, current, {
              renderedContextSha256: sha256CanonicalJson(
                forged as unknown as JsonValue,
              ),
            }),
          ),
        label,
      ).toThrow(/controller-rendered presentation/u);
      expect(commit, label).not.toHaveBeenCalled();
    }
  });

  it('rejects caller-owned time, IDs, policy and execution fields before any write', () => {
    const current = preview();
    for (const [field, value] of [
      ['evaluatedAt', '2026-08-13T03:59:00.000Z'],
      ['confirmedAt', NOW],
      ['sendBy', '2026-08-13T04:10:00.000Z'],
      ['actionId', id('acn', 700)],
      ['effectKey', 'caller-effect'],
      ['executionMode', 'minds_paid'],
      ['safetyPolicy', DEFAULT_MINDS_TASK_SAFETY_POLICY],
    ] as const) {
      const { coordinator, commit } = harness();
      expect(() =>
        coordinator.confirm(
          confirmation(coordinator, current, { [field]: value }),
        ),
      ).toThrow(/unrecognized|Unrecognized/u);
      expect(commit).not.toHaveBeenCalled();
    }
  });

  it('binds grounded contextNonce to the server nonce without leaking it into Gate authority', () => {
    const emptySnapshot = {
      head: { sequence: 0, digest: `sha256:${'0'.repeat(64)}` },
      memories: [],
      unresolvedConflicts: [],
      evidenceByMemoryId: {},
      sourcesById: {},
      integrityVerified: true,
    };
    const current = prepareMindsTask({
      workspaceId: WORKSPACE_ID,
      mindId: MIND_ID,
      request: {
        taskVariant: 'conversation.grounded_recall',
        requestId: REQUEST_ID,
        question: 'What is current?',
        scopePath: '/project',
        selectedExactBindings: null,
        selectedParentBindings: [],
      },
      responseNonce: '0123456789abcdefghijklmnopqrstuv',
      evaluatedAt: NOW,
      authorityHead: emptySnapshot.head,
      snapshot: emptySnapshot,
      conflictContext: null,
      publicEvidence: null,
    });
    const privateInput = current.canonicalProviderRequest.privateInput as {
      readonly contextNonce: string;
    };
    expect(privateInput.contextNonce).toBe(
      sha256Utf8(
        `continuum.minds-grounded-context.v1\u0000${current.canonicalProviderRequest.responseNonce}`,
      ).slice(0, 16),
    );
    const { coordinator } = harness();
    const bundle = coordinator.buildAuthorizationBundle(
      confirmation(coordinator, current),
    );
    expect(JSON.stringify(bundle.executionInput)).not.toContain(
      privateInput.contextNonce,
    );
    expect(JSON.stringify(bundle.proposal)).not.toContain(privateInput.contextNonce);
  });

  it('rejects wrong principal, Workspace and authority-head drift with zero writes', () => {
    const cases: readonly [string, () => {
      readonly current: MindsTaskPreparationPreview;
      readonly overrides: Readonly<Record<string, unknown>>;
      readonly alterHead?: boolean;
    }][] = [
      ['non-human', () => ({
        current: preview(),
        overrides: {
          principal: {
            ...principalFor(),
            principalId: id('svc', 42),
            kind: 'service',
          },
        },
      })],
      ['cross-workspace', () => ({
        current: preview(),
        overrides: {
          principal: principalFor(OTHER_WORKSPACE_ID, OTHER_OWNER_ID),
        },
      })],
      ['authority-head', () => ({
        current: preview(),
        overrides: {},
        alterHead: true,
      })],
    ];
    for (const [label, build] of cases) {
      const fixture = build();
      const { coordinator, commit, store } = harness();
      if (fixture.alterHead) {
        store.getWorkspaceJournalHead = () => ({
          sequence: 1,
          digest: `sha256:${'9'.repeat(64)}`,
        });
      }
      expect(
        () =>
          coordinator.confirm(
            confirmation(coordinator, fixture.current, fixture.overrides),
          ),
        label,
      ).toThrow(/human principal|Workspace|authority head/u);
      expect(commit).not.toHaveBeenCalled();
    }
  });

  it('defaults the production paid-attempt cap to zero and writes nothing', () => {
    const { coordinator, commit } = harness({
      maxAttemptedSendsPerWindow: 0,
    });
    const current = preview();
    expect(() => coordinator.confirm(confirmation(coordinator, current)))
      .toThrow(/PAID_MINDS_DISABLED/u);
    expect(commit).not.toHaveBeenCalled();
  });

  it('prechecks one credential-wide rolling cap across Workspaces', () => {
    const sharedCount = vi.fn(() => 8);
    for (const [workspaceId, mindId, requestId, ownerId] of [
      [WORKSPACE_ID, MIND_ID, REQUEST_ID, OWNER_ID],
      [OTHER_WORKSPACE_ID, OTHER_MIND_ID, id('req', 12), OTHER_OWNER_ID],
    ] as const) {
      const { coordinator, commit, store } = harness({ count: 8 });
      store.countCredentialWideAttemptedMindsSendsSince = sharedCount;
      const current = preview({ workspaceId, mindId, requestId });
      expect(() =>
        coordinator.confirm(
          confirmation(coordinator, current, {
            principal: principalFor(workspaceId, ownerId),
          }),
        ),
      ).toThrow(/ROLLING_ATTEMPT_CAP/u);
      expect(commit).not.toHaveBeenCalled();
    }
    expect(sharedCount).toHaveBeenCalledTimes(2);
    expect(sharedCount).toHaveBeenNthCalledWith(
      1,
      '2026-08-12T04:00:00.000Z',
    );
    expect(sharedCount).toHaveBeenNthCalledWith(
      2,
      '2026-08-12T04:00:00.000Z',
    );
  });

  it('allows one different-alias override only for the exact unresolved Action', () => {
    const oldActionId = id('acn', 31);
    const unresolved = [unresolvedProjection({ actionId: oldActionId })];
    for (const overrideForActionId of [null, id('acn', 32)]) {
      const { coordinator, commit } = harness({ unresolved });
      const current = preview();
      expect(() =>
        coordinator.confirm(
          confirmation(coordinator, current, { overrideForActionId }),
        ),
      ).toThrow(/UNRESOLVED_TASK/u);
      expect(commit).not.toHaveBeenCalled();
    }

    const { coordinator } = harness({ unresolved });
    const current = preview();
    const bundle = coordinator.buildAuthorizationBundle(
      confirmation(coordinator, current, {
        overrideForActionId: oldActionId,
      }),
    );
    expect(bundle.overrideEvent).toMatchObject({
      kind: 'override_granted',
      actionId: bundle.preparation.actionId,
      relatedActionId: oldActionId,
      preparationId: bundle.preparation.preparationId,
    });
  });

  it('rejects a same-alias task even when an override names the exact old Action', () => {
    const oldActionId = id('acn', 31);
    const current = preview();
    const { coordinator, commit } = harness({
      unresolved: [
        unresolvedProjection({ actionId: oldActionId, alias: current.alias }),
      ],
    });
    expect(() =>
      coordinator.confirm(
        confirmation(coordinator, current, {
          overrideForActionId: oldActionId,
        }),
      ),
    ).toThrow(/ALIAS_CONFLICT/u);
    expect(commit).not.toHaveBeenCalled();
  });

  it('returns the Store idempotent replay and rejects request drift before commit', () => {
    const { coordinator, commit } = harness({
      commitDisposition: 'already_committed',
    });
    const current = preview();
    const replay = coordinator.confirm(confirmation(coordinator, current));
    expect(replay).toMatchObject({
      state: 'authorized',
      disposition: 'already_committed',
    });
    expect(commit).toHaveBeenCalledOnce();

    const drifted = preview({ privateCanary: 'DIFFERENT-PRIVATE-BYTES' });
    expect(() =>
      coordinator.confirm(
        confirmation(coordinator, current, {
          current: drifted,
          renderedContextSha256: sha256CanonicalJson(
            coordinator.renderConfirmation(current) as unknown as JsonValue,
          ),
        }),
      ),
    ).toThrow(/controller-rendered presentation/u);
    expect(commit).toHaveBeenCalledOnce();
  });

  it('fails closed if Gate receives a forged Preparation presentation binding', () => {
    const { coordinator, gate } = harness();
    const current = preview();
    const bundle = coordinator.buildAuthorizationBundle(
      confirmation(coordinator, current),
    );
    const forged = {
      ...bundle.preparation,
      renderedManifestSha256: `sha256:${'f'.repeat(64)}`,
    } as ConfirmedMindsTaskPreparation;
    expect(() =>
      gate.compileDeferredMindsActionRequest({
        current,
        preparation: forged,
        principal: principalFor(),
        at: NOW,
      }),
    ).toThrow(/confirmation presentation/u);
  });

  it('allows only the strict bounded deferred compiler input', () => {
    const { coordinator, gate } = harness();
    const current = preview();
    const bundle = coordinator.buildAuthorizationBundle(
      confirmation(coordinator, current),
    );
    for (const [field, value] of [
      ['actionId', id('acn', 801)],
      ['effectKey', 'caller-effect'],
      ['executionMode', 'minds_paid'],
      ['params', {}],
      ['policy', DEFAULT_MINDS_TASK_SAFETY_POLICY],
    ] as const) {
      expect(() =>
        gate.compileDeferredMindsActionRequest({
          current,
          preparation: bundle.preparation,
          principal: principalFor(),
          at: NOW,
          [field]: value,
        } as never),
      ).toThrow(/unrecognized|Unrecognized/u);
    }
  });

  it('preserves legacy action.request policy behavior outside deferred Minds', () => {
    const { gate } = harness();
    expect(() =>
      gate.compileActionRequest({
        requestId: REQUEST_ID,
        workspaceId: WORKSPACE_ID,
        capabilityId: 'export.continuity.brief',
        params: {},
        goalId: null,
        taskId: null,
        scopePath: '/',
        principal: principalFor(),
        at: NOW,
      }),
    ).toThrow(/no registered execution adapter/u);
  });

  it('accepts 0755 directory traversal and 0600 authority files', () => {
    const directory = mkdtempSync(join(TASK_TEMP_ROOT, 'minds-coordinator-'));
    taskDirectories.push(directory);
    const databaseDirectory = join(directory, 'database');
    const anchorDirectory = join(directory, 'anchor');
    mkdirSync(databaseDirectory, { mode: 0o755 });
    mkdirSync(anchorDirectory, { mode: 0o755 });
    const databasePath = join(databaseDirectory, 'continuum.sqlite');
    const anchorPath = join(anchorDirectory, 'continuum-anchor.sqlite');
    writeFileSync(databasePath, 'database', { mode: 0o600 });
    writeFileSync(anchorPath, 'anchor', { mode: 0o600 });

    expect(() =>
      assertPrivateMindsTaskAuthority({
        databasePath,
        journalAnchorPath: anchorPath,
      }),
    ).not.toThrow();
  });

  it('refuses readable files, writable directories and symlinked authority', () => {
    for (const defect of ['readable-file', 'writable-directory', 'symlink'] as const) {
      const directory = mkdtempSync(join(TASK_TEMP_ROOT, 'minds-coordinator-'));
      taskDirectories.push(directory);
      const databaseDirectory = join(directory, 'database');
      const anchorDirectory = join(directory, 'anchor');
      mkdirSync(databaseDirectory, { mode: 0o755 });
      mkdirSync(anchorDirectory, { mode: 0o755 });
      const databasePath = join(databaseDirectory, 'continuum.sqlite');
      const anchorPath = join(anchorDirectory, 'continuum-anchor.sqlite');
      writeFileSync(anchorPath, 'anchor', { mode: 0o600 });
      if (defect === 'symlink') {
        const target = join(databaseDirectory, 'target.sqlite');
        writeFileSync(target, 'database', { mode: 0o600 });
        symlinkSync(target, databasePath);
      } else {
        writeFileSync(databasePath, 'database', {
          mode: defect === 'readable-file' ? 0o640 : 0o600,
        });
        if (defect === 'writable-directory') chmodSync(databaseDirectory, 0o775);
      }
      expect(
        () =>
          assertPrivateMindsTaskAuthority({
            databasePath,
            journalAnchorPath: anchorPath,
          }),
        defect,
      ).toThrow(/private authority permissions/u);
    }
  });

  it('has no Broker, Provider adapter, or send implementation dependency', () => {
    const sourcePath = fileURLToPath(
      new URL('../src/minds-task-coordinator.ts', import.meta.url),
    );
    const productionSource = readFileSync(sourcePath, 'utf8');
    expect(productionSource).not.toMatch(
      /@continuum\/minds-adapter|secret-broker|sendMessage|message\.send\(/u,
    );
    expect(productionSource).not.toMatch(
      /canonicalPrivateInput|canonicalPrompt/u,
    );
  });
});
