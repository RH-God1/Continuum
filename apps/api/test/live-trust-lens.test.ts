/**
 * API-level closure proofs for the legacy synchronous Personal Trust Lens
 * execution path.
 *
 * The API no longer exposes `createBrokerTrustLensProviderFactory` or the
 * `TrustLensConfirmedExecutionGuard` seam (the old provider file is archived
 * under archive/2026-08-13-legacy-sync-paid-path/). Constructing the legacy
 * execution stack by hand — a Broker-backed client under the historical
 * `VerifiableMindsAdapter` — now fails closed before any Broker traffic or
 * audit write. The paid explanation exists only as the durable
 * `explanation.personal_trust_lens` Minds task behind Prepare → Confirm.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { type PersonalTrustLensContext } from '@continuum/contracts';
import {
  BrokerMindsClient,
  MindsAdapterError,
  MindsRuntimeControl,
  VerifiableMindsAdapter,
  conversationAlias,
  createMindsBrokerInvoker,
  createMindsEgressApproval,
  type NativeBrokerCall,
} from '@continuum/minds-adapter';
import {
  CAPABILITY_MANIFEST_VERSION,
  MindsBackedPersonalTrustLensExplainer,
  SQLiteMindsAuditSink,
} from '@continuum/controller';
import { sha256Utf8 } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import * as api from '../src/index.js';

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(seed).padStart(12, '0')}`;
const digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;
const WORKSPACE_ID = prefixedId('wsp', 1);
const OPERATOR_ID = prefixedId('usr', 2);
const MIND_ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-08-11T12:00:00.000Z';
const EXPIRES = '2026-08-11T12:10:00.000Z';
const tasks = [
  'capture',
  'conversation',
  'creation',
  'explanation',
  'followup',
  'probe',
] as const;

const context: PersonalTrustLensContext = {
  protocol: 'continuum.personal-trust-lens-context.v1',
  requestId: prefixedId('req', 3),
  workspaceId: WORKSPACE_ID,
  question: 'Does this observed read surface fit a read-only workflow?',
  reportSha256: digest('report'),
  candidate: {
    kind: 'app',
    id: 'github',
    name: 'GitHub',
    provider: 'Minds',
    version: '1',
    observableSurfaceFingerprint: digest('candidate'),
  },
  evidenceCompleteness: 'limited',
  assessment: {
    label: 'LIMITED_OBSERVED_CAPABILITY_SURFACE',
    summary: 'Only one read operation is observed.',
  },
  capabilityExposure: [
    'read',
    'write',
    'delete',
    'communicate',
    'financial',
    'authority',
  ].map((dimension) => ({
    dimension: dimension as
      | 'read'
      | 'write'
      | 'delete'
      | 'communicate'
      | 'financial'
      | 'authority',
    level: dimension === 'read' ? ('low' as const) : ('none_observed' as const),
    basis: 'observed' as const,
    summary:
      dimension === 'read'
        ? 'Repository listing is observed.'
        : `No ${dimension} capability is observed.`,
    evidenceIds: dimension === 'read' ? ['ev.observed.1'] : [],
  })),
  blastRadius: [],
  signals: [],
  evidence: {
    observed: [
      {
        id: 'ev.observed.1',
        kind: 'observed',
        statement: 'The catalog exposes repository listing.',
        sourceField: 'tools',
        toolName: 'list_repositories',
      },
    ],
    inferred: [],
    unknown: [],
  },
  approvedContext: [
    {
      contextId: 'ctx.operator.001',
      sourceKind: 'operator_statement',
      sourceId: null,
      statement: 'Do not mutate external state.',
      sourceDigest: null,
    },
  ],
  preparedAt: NOW,
};

const stores: ContinuumSQLiteStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

const seededStore = (): ContinuumSQLiteStore => {
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });
  stores.push(store);
  store.recordWorkspaceOperatorBinding({
    protocol: 'continuum.workspace-operator-binding.v1',
    bindingId: prefixedId('wob', 4),
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    operatorUserId: OPERATOR_ID,
    supersedesBindingId: null,
    boundAt: NOW,
    reason: 'live Trust Lens closure test operator',
  });
  store.recordMindsPrincipalBinding({
    protocol: 'continuum.minds-principal-binding.v1',
    bindingId: prefixedId('mpb', 5),
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    mindId: MIND_ID,
    operatorUserId: OPERATOR_ID,
    taskAliases: Object.fromEntries(
      tasks.map((task) => [task, conversationAlias(WORKSPACE_ID, task)]),
    ),
    permittedOutboundTasks: [...tasks],
    introduceAuthorization: {
      evidenceClass: 'operator_attested',
      interactionId: null,
      acknowledgedAt: NOW,
      tenetSha256: digest('tenet'),
      tenetSummary: 'test standing instruction',
    },
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    capabilityManifestVersion: CAPABILITY_MANIFEST_VERSION,
    supersedesBindingId: null,
    boundAt: NOW,
  });
  return store;
};

/**
 * The full legacy execution stack, rebuilt by hand: a Broker-backed client
 * whose native calls are counted, under the historical adapter, auditing
 * into the real seeded store. Everything must stay untouched.
 */
const legacyExecutionStack = (store: ContinuumSQLiteStore) => {
  const brokerCalls: Array<{ action: string; operation: unknown }> = [];
  const nativeBrokerCall: NativeBrokerCall = async (action, parameters) => {
    brokerCalls.push({ action, operation: parameters['operationId'] });
    throw new Error('the native Broker must never be reached');
  };
  const client = new BrokerMindsClient({
    invoke: createMindsBrokerInvoker({
      callBroker: nativeBrokerCall,
      socketPath: '/tmp/never-used-continuum-broker.sock',
      createError: (input) =>
        Object.assign(new Error(input.message), {
          status: input.status,
          code: input.code,
        }),
    }),
  });
  let admissionCalls = 0;
  const adapter = new VerifiableMindsAdapter({
    admission: {
      assertCanInvoke: () => {
        admissionCalls += 1;
      },
    },
    mindId: MIND_ID,
    client,
    audit: new SQLiteMindsAuditSink(store),
    runtimeControl: new MindsRuntimeControl({
      maxCallsPerWindow: 8,
      windowMs: 60_000,
    }),
    minimumCognitionBalance: 1,
    maxPromptUtf8Bytes: 900_000,
    timeoutMs: 5_000,
    now: () => new Date(NOW),
    interactionIdFactory: () => prefixedId('min', 6),
  });
  return {
    adapter,
    brokerCalls,
    admissionCalls: () => admissionCalls,
  };
};

const explanationApproval = () =>
  createMindsEgressApproval({
    workspaceId: WORKSPACE_ID,
    task: 'explanation',
    privateInput: context,
    approvedBy: OPERATOR_ID,
    approvedAt: NOW,
    expiresAt: EXPIRES,
  });

describe('closed legacy Personal Trust Lens execution surface', () => {
  it('the API exports no synchronous provider factory or confirmed-execution guard', () => {
    expect(
      (api as Record<string, unknown>)['createBrokerTrustLensProviderFactory'],
    ).toBeUndefined();
    expect(Object.keys(api)).not.toContain(
      'createBrokerTrustLensProviderFactory',
    );
    // TrustLensConfirmedExecutionGuard is gone as a type export too: this
    // file used to import it, and the package typecheck (tsc --noEmit) now
    // enforces that no such import compiles. Type-only exports leave no
    // runtime key to probe beyond the factory checked above.
  });

  it('the direct legacy execution path fails closed with zero Broker traffic and zero audit rows', async () => {
    // Direct conversion of the previously green engine test 'uses read and
    // exact admitted-effect Broker lanes after confirmation': the same
    // Broker-backed stack, rebuilt by hand, can no longer produce its
    // channel.call/channel.execute lane sequence — the closed adapter
    // rejects before the first native Broker call, the first audit row,
    // and the admission gate.
    const store = seededStore();
    const stack = legacyExecutionStack(store);

    const rejection = await stack.adapter
      .explainBazaarCandidate(context, { egressApproval: explanationApproval() })
      .then(
        () => {
          throw new Error('expected the closed adapter to reject');
        },
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(MindsAdapterError);
    const failure = rejection as MindsAdapterError;
    expect(failure.code).toBe('LEGACY_SYNC_EXECUTION_DISABLED');
    expect(failure.message).toContain('minds-tasks/prepare');
    expect(stack.brokerCalls).toEqual([]);
    expect(stack.admissionCalls()).toBe(0);
    expect(store.status().mindsAuditCount).toBe(0);
    expect(store.listMindsAuditRecords(WORKSPACE_ID)).toEqual([]);
  });

  it('the controller explainer over the closed adapter rejects after its authorization callback and writes nothing', async () => {
    // Real order, per packages/controller/src/personal-trust-lens.ts
    // explain(): the authorization provider is awaited FIRST, then the
    // adapter is called — so the callback is reached exactly once, and the
    // closure fires immediately after it, before any Broker or audit work.
    const store = seededStore();
    const stack = legacyExecutionStack(store);
    let authorizationCalls = 0;
    const explainer = new MindsBackedPersonalTrustLensExplainer(
      stack.adapter,
      async (receivedContext) => {
        authorizationCalls += 1;
        expect(receivedContext).toEqual(context);
        return { egressApproval: explanationApproval() };
      },
    );

    await expect(explainer.explain(context)).rejects.toMatchObject({
      name: 'MindsAdapterError',
      code: 'LEGACY_SYNC_EXECUTION_DISABLED',
    });
    expect(authorizationCalls).toBe(1);
    expect(stack.brokerCalls).toEqual([]);
    expect(stack.admissionCalls()).toBe(0);
    expect(store.status().mindsAuditCount).toBe(0);
  });

  it('an absent confirmation still blocks everything before the Broker', async () => {
    // Keeps the spirit of 'cannot mint egress authorization outside the
    // consumed API confirmation': a provider whose confirmation window is
    // absent throws first (it runs before the adapter), and either way —
    // confirmation present or absent — nothing reaches the Broker and no
    // audit row is written.
    const store = seededStore();
    const stack = legacyExecutionStack(store);
    const guarded = new MindsBackedPersonalTrustLensExplainer(
      stack.adapter,
      async () => {
        throw new Error('confirmation window absent');
      },
    );

    await expect(guarded.explain(context)).rejects.toThrow(
      /confirmation window absent/u,
    );
    expect(stack.brokerCalls).toEqual([]);
    expect(store.status().mindsAuditCount).toBe(0);
  });
});
