import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
} from '../packages/contracts/dist/src/index.js';
import {
  PersonalTrustLensController,
  type PersonalTrustLensExplanationProvider,
  type BazaarTrustLensPort,
} from '../packages/controller/dist/src/personal-trust-lens.js';
import { ContinuumSQLiteStore } from '../packages/storage-sqlite/dist/src/store.js';
import type { MindsMessage } from '../packages/minds-adapter/dist/src/port.js';
import {
  canonicalJson,
  sha256CanonicalJson,
  type JsonValue,
} from '../packages/memory-kernel/dist/src/index.js';
import {
  SettlementRefusedError,
  planUnknownExplanationSettlement,
  type SettlementStore,
} from '../scripts/lib/settle-unknown-explanation.ts';

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(seed).padStart(12, '0')}`;
const WORKSPACE_ID = prefixedId('wsp', 1);
const OPERATOR_ID = prefixedId('usr', 2);
const REQUEST_ID = prefixedId('req', 3);
const INTERACTION_ID = prefixedId('min', 4);
const MIND_ID = '11111111-1111-4111-8111-111111111111';
const ALIAS = 'ctm-00000000000000000000-explanation';
const T0 = '2026-08-11T12:00:00.000Z';
const T1 = '2026-08-11T12:01:00.000Z';
const T2 = '2026-08-11T12:02:00.000Z';

const searchItem = {
  kind: 'app' as const,
  id: 'github',
  name: 'GitHub',
  description: 'Repository capability surface.',
  provider: 'Minds',
  tier: 'official',
  source: 'public-bazaar',
  version: '1',
  createdAt: null,
  equippedCount: 5,
  declaredToolCount: 1,
};

const fakeBazaar: BazaarTrustLensPort = {
  async searchApps() {
    return { totalCount: 1, page: 1, pageSize: 12, items: [searchItem] };
  },
  async searchSkills() {
    return { totalCount: 0, page: 1, pageSize: 12, items: [] };
  },
  async inspectApp() {
    return {
      ...searchItem,
      authType: 'oauth',
      approvedCatalogField: true,
      minCoreVersion: null,
      tools: [
        {
          name: 'list_repositories',
          slug: 'list-repositories',
          description: 'List repositories.',
          method: 'GET',
        },
      ],
      toolSurface: 'observed',
      normalizationIssues: [],
      sourceEndpoint: '/v1/bazaar/apps/github',
      observedAt: T0,
    } as never;
  },
  async inspectSkill(): Promise<never> {
    throw new Error('unexpected skill inspection');
  },
};

const neverProvider: PersonalTrustLensExplanationProvider = {
  async explain(): Promise<never> {
    throw new Error('settlement tests never invoke the live provider');
  },
};

interface Fixture {
  readonly store: ContinuumSQLiteStore;
  readonly context: JsonValue;
  readonly promptPayload: JsonValue;
  readonly requestSha256: string;
  readonly evidenceId: string;
  readonly explanation: Record<string, unknown>;
  readonly outbound: MindsMessage;
  readonly reply: MindsMessage;
}

const buildFixture = async (
  options: { readonly seedUnknown?: boolean } = {},
): Promise<Fixture> => {
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });
  store.recordWorkspaceOperatorBinding({
    protocol: 'continuum.workspace-operator-binding.v1',
    bindingId: prefixedId('wob', 9),
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    operatorUserId: OPERATOR_ID,
    supersedesBindingId: null,
    boundAt: T0,
    reason: 'settlement test bootstrap',
  });
  const controller = new PersonalTrustLensController({
    store,
    bazaar: fakeBazaar,
    provider: neverProvider,
  });
  const prepared = await controller.prepare(
    {
      requestId: REQUEST_ID,
      workspaceId: WORKSPACE_ID,
      kind: 'app',
      candidateId: 'github',
      question: 'Is this candidate safe to rely on for read-only listing?',
      selectedMemoryIds: [],
      operatorContext: ['Read-only evaluation constraint for this test.'],
      askedAt: T0,
    },
    searchItem,
  );
  assert.equal(prepared.disposition, 'prepared');
  const context = (prepared as { context: JsonValue }).context;
  const contextObject = context as unknown as {
    candidate: { id: string; observableSurfaceFingerprint: string };
    evidence: { observed: readonly { id: string }[] };
  };
  const evidenceId = contextObject.evidence.observed[0]?.id;
  assert.ok(evidenceId, 'fixture expects observed evidence');
  const example = {
    protocol: 'continuum.personal-trust-lens-explanation.v1',
    candidateId: contextObject.candidate.id,
    candidateFingerprint: contextObject.candidate.observableSurfaceFingerprint,
    summary:
      'The catalog evidence suggests a conditional fit; review the observed capabilities and unresolved unknowns before considering equip.',
    fit: 'conditional_fit',
    recommendation: 'equip_only_with_conditions',
    benefits: [
      {
        text: 'One observed capability may support the stated goal.',
        evidenceIds: [evidenceId],
        contextIds: ['ctx.operator.001'],
      },
    ],
    concerns: [],
    conditions: [],
    unknowns: [],
    uncertainty: 'partial',
    boundary: PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  };
  const promptPayload = {
    protocol: 'continuum.minds-task.v1',
    task: 'explanation',
    instruction: 'Return exactly one JSON object matching outputSchema.',
    allowedMemoryIds: [],
    prohibitedMemoryIds: [],
    privateInput: context,
    outputSchema: { type: 'object' },
    correctExample: example,
  } as unknown as JsonValue;
  const requestSha256 = sha256CanonicalJson(promptPayload);
  store.appendMindsAuditRecord({
    interactionId: INTERACTION_ID,
    phase: 'STARTED',
    task: 'explanation',
    workspaceId: WORKSPACE_ID,
    replyFingerprint: null,
    createdAt: T0,
    record: {
      protocol: 'continuum.minds-audit.v1',
      interactionId: INTERACTION_ID,
      phase: 'STARTED',
      task: 'explanation',
      workspaceId: WORKSPACE_ID,
      alias: ALIAS,
      requestSha256,
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: 'none',
      cognitionBalanceBefore: null,
      errorCode: null,
      occurredAt: T0,
    } as unknown as JsonValue,
  });
  if (options.seedUnknown !== false) {
    store.appendMindsAuditRecord({
      interactionId: INTERACTION_ID,
      phase: 'COMPLETION_UNKNOWN',
      task: 'explanation',
      workspaceId: WORKSPACE_ID,
      replyFingerprint: null,
      createdAt: T1,
      record: {
        protocol: 'continuum.minds-audit.v1',
        interactionId: INTERACTION_ID,
        phase: 'COMPLETION_UNKNOWN',
        task: 'explanation',
        workspaceId: WORKSPACE_ID,
        alias: ALIAS,
        requestSha256,
        replySha256: null,
        replyFingerprint: null,
        deliveryPath: null,
        cognitionBalanceBefore: 40,
        errorCode: 'BROKER_REJECTED',
        occurredAt: T1,
      } as unknown as JsonValue,
    });
  }
  const explanation = {
    ...example,
    summary:
      'Based on the supplied read-only catalog evidence, the observed single GET tool suggests a narrow read surface; unknowns remain about runtime scopes.',
    fit: 'insufficient_context',
    recommendation: 'need_more_information',
  };
  const outbound: MindsMessage = {
    messageText: canonicalJson(promptPayload),
    fingerprint: '0001000000000000_outbound',
    senderType: 1,
    senderId: 'user-side',
  };
  const reply: MindsMessage = {
    messageText: `<pre>${JSON.stringify(explanation)}</pre>`,
    fingerprint: '0002000000000000_reply',
    senderType: 0,
    senderId: MIND_ID,
  };
  return {
    store,
    context,
    promptPayload,
    requestSha256,
    evidenceId,
    explanation,
    outbound,
    reply,
  };
};

const planInput = (
  fixture: Fixture,
  history: readonly MindsMessage[],
  overrides: Partial<Parameters<typeof planUnknownExplanationSettlement>[0]> = {},
) => ({
  store: fixture.store as unknown as SettlementStore,
  history,
  mindId: MIND_ID,
  workspaceId: WORKSPACE_ID,
  interactionId: INTERACTION_ID,
  requestId: REQUEST_ID,
  operatorUserId: OPERATOR_ID,
  settledAt: T2,
  ...overrides,
});

const refusalCode = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (error instanceof SettlementRefusedError) return error.code;
    throw error;
  }
  throw new Error('expected a settlement refusal');
};

test('settles a completion-unknown explanation from the paid reply and closes the dangle', async () => {
  const fixture = await buildFixture();
  const { store, outbound, reply } = fixture;
  assert.equal(store.listDanglingMindsInteractions().length, 1);

  const plan = planUnknownExplanationSettlement(
    planInput(fixture, [outbound, reply]),
  );
  assert.equal(plan.disposition, 'planned');
  const planned = plan as Extract<typeof plan, { disposition: 'planned' }>;

  // The confirmation digest must be reproducible across processes even though
  // the commit timestamps differ between the print run and the confirm run.
  const secondPlan = planUnknownExplanationSettlement(
    planInput(fixture, [outbound, reply], { settledAt: '2026-08-11T12:59:59.000Z' }),
  );
  assert.equal(secondPlan.disposition, 'planned');
  assert.equal(
    (secondPlan as typeof planned).presentationSha256,
    planned.presentationSha256,
  );

  const committed = store.commitPersonalTrustLensExplanation(
    planned.commitInput as never,
  );
  assert.equal(committed.disposition, 'committed');
  assert.equal(store.listDanglingMindsInteractions().length, 0);
  const stored = store.getPersonalTrustLensExplanationByRequestId(
    WORKSPACE_ID,
    REQUEST_ID,
  );
  assert.notEqual(stored, null);
  const audits = store
    .listMindsAuditRecords(WORKSPACE_ID)
    .map((record) => record as { phase?: unknown; deliveryPath?: unknown });
  assert.ok(
    audits.some(
      (record) =>
        record.phase === 'COMPLETED' &&
        record.deliveryPath === 'history_recovery',
    ),
  );

  const afterSettled = planUnknownExplanationSettlement(
    planInput(fixture, [outbound, reply]),
  );
  assert.equal(afterSettled.disposition, 'already_settled');
  store.close();
});

test('refuses replies that break the explanation contract and leaves the store unchanged', async () => {
  const fixture = await buildFixture();
  const { store, outbound, reply } = fixture;

  const badBoundary: MindsMessage = {
    ...reply,
    messageText: `<pre>${JSON.stringify({
      ...fixture.explanation,
      boundary: 'I changed the boundary sentence.',
    })}</pre>`,
  };
  assert.equal(
    refusalCode(() =>
      planUnknownExplanationSettlement(planInput(fixture, [outbound, badBoundary])),
    ),
    'REPLY_CONTRACT_INVALID',
  );

  const echo: MindsMessage = {
    ...reply,
    messageText: `<pre>${JSON.stringify(
      (fixture.promptPayload as { correctExample?: unknown }).correctExample,
    )}</pre>`,
  };
  assert.equal(
    refusalCode(() =>
      planUnknownExplanationSettlement(planInput(fixture, [outbound, echo])),
    ),
    'REPLY_ECHOES_EXAMPLE',
  );

  const foreignCitation: MindsMessage = {
    ...reply,
    messageText: `<pre>${JSON.stringify({
      ...fixture.explanation,
      benefits: [
        {
          text: 'Cites evidence that was never supplied.',
          evidenceIds: ['obs.not-a-real-evidence-id'],
          contextIds: ['ctx.operator.001'],
        },
      ],
    })}</pre>`,
  };
  assert.equal(
    refusalCode(() =>
      planUnknownExplanationSettlement(
        planInput(fixture, [outbound, foreignCitation]),
      ),
    ),
    'REPLY_BINDING_INVALID',
  );

  assert.equal(
    refusalCode(() =>
      planUnknownExplanationSettlement(planInput(fixture, [outbound])),
    ),
    'REPLY_NOT_FOUND',
  );

  assert.equal(store.listDanglingMindsInteractions().length, 1);
  assert.equal(
    store.getPersonalTrustLensExplanationByRequestId(WORKSPACE_ID, REQUEST_ID),
    null,
  );
  store.close();
});

test('refuses identity and state mismatches before touching history content', async () => {
  const fixture = await buildFixture();
  const { store, outbound, reply } = fixture;

  assert.equal(
    refusalCode(() =>
      planUnknownExplanationSettlement(
        planInput(fixture, [outbound, reply], {
          requestId: prefixedId('req', 99),
        }),
      ),
    ),
    'REQUEST_ID_MISMATCH',
  );
  assert.equal(
    refusalCode(() =>
      planUnknownExplanationSettlement(
        planInput(fixture, [outbound, reply], {
          operatorUserId: prefixedId('usr', 98),
        }),
      ),
    ),
    'OPERATOR_BINDING_MISMATCH',
  );
  assert.equal(
    refusalCode(() =>
      planUnknownExplanationSettlement(
        planInput(fixture, [outbound, reply], {
          interactionId: prefixedId('min', 97),
        }),
      ),
    ),
    'INTERACTION_NOT_FOUND',
  );
  assert.equal(
    refusalCode(() =>
      planUnknownExplanationSettlement(planInput(fixture, [reply])),
    ),
    'OUTBOUND_MESSAGE_NOT_IDENTIFIED',
  );
  store.close();
});

test('refuses a bare STARTED interaction: settlement is only for completion-unknown', async () => {
  const fixture = await buildFixture({ seedUnknown: false });
  assert.equal(
    refusalCode(() =>
      planUnknownExplanationSettlement(
        planInput(fixture, [fixture.outbound, fixture.reply]),
      ),
    ),
    'INTERACTION_NOT_UNKNOWN',
  );
  fixture.store.close();
});
