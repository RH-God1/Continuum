import { afterEach, describe, expect, it } from 'vitest';

import {
  PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  type PersonalTrustLensContext,
} from '@continuum/contracts';
import {
  conversationAlias,
  type NativeBrokerCall,
} from '@continuum/minds-adapter';
import { CAPABILITY_MANIFEST_VERSION } from '@continuum/controller';
import { sha256Utf8 } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { createBrokerTrustLensProviderFactory } from '../src/index.js';

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(seed).padStart(12, '0')}`;
const digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;
const WORKSPACE_ID = prefixedId('wsp', 1);
const OPERATOR_ID = prefixedId('usr', 2);
const MIND_ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-08-11T12:00:00.000Z';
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
    reason: 'live Trust Lens test operator',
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

const factoryOptions = (nativeBrokerCall: NativeBrokerCall) => ({
  config: {
    mindId: MIND_ID,
    databasePath: '/var/lib/continuum/continuum.sqlite',
    journalAnchorPath: '/var/lib/continuum-anchor/continuum.sqlite',
    operatorUserId: OPERATOR_ID,
    minimumCognitionBalance: 1,
    maxCompletedCallsPerDay: 8,
  },
  nativeBrokerCall,
  now: () => new Date(NOW),
  interactionIdFactory: () => prefixedId('min', 6),
});

describe('production Broker-backed Personal Trust Lens provider', () => {
  it('cannot mint egress authorization outside the consumed API confirmation', async () => {
    const store = seededStore();
    let brokerCalls = 0;
    const provider = createBrokerTrustLensProviderFactory(
      factoryOptions(async () => {
        brokerCalls += 1;
        throw new Error('broker must not be reached');
      }),
    )(store, {
      assertConfirmed: () => {
        throw new Error('confirmation window absent');
      },
    });

    await expect(provider.explain(context)).rejects.toThrow(
      /confirmation window absent/u,
    );
    expect(brokerCalls).toBe(0);
    expect(store.status().mindsAuditCount).toBe(0);
  });

  it('uses read and exact admitted-effect Broker lanes after confirmation', async () => {
    const store = seededStore();
    const calls: Parameters<NativeBrokerCall>[] = [];
    let sent = false;
    const reply = JSON.stringify({
      protocol: 'continuum.personal-trust-lens-explanation.v1',
      candidateId: context.candidate.id,
      candidateFingerprint: context.candidate.observableSurfaceFingerprint,
      summary: 'The observed read surface fits only the stated read-only use.',
      fit: 'good_fit',
      recommendation: 'consider_equipping',
      benefits: [
        {
          text: 'Repository listing supports the stated workflow.',
          evidenceIds: ['ev.observed.1'],
          contextIds: ['ctx.operator.001'],
        },
      ],
      concerns: [],
      conditions: [],
      unknowns: [],
      uncertainty: 'partial',
      boundary: PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
    });
    const nativeBrokerCall: NativeBrokerCall = async (...input) => {
      calls.push(input);
      const parameters = input[1];
      const operation = String(parameters['operationId']);
      const arguments_ = parameters['arguments'] as Record<string, unknown>;
      let data: unknown;
      if (operation === 'get') data = { mindId: MIND_ID, isEnabled: true };
      else if (operation === 'balance') data = { mindId: MIND_ID, swarm: 40 };
      else if (operation === 'conversation.create') {
        data = {
          conversationId: 'cnv_1',
          alias: arguments_['alias'],
          mindId: MIND_ID,
        };
      } else if (operation === 'message.send') {
        sent = true;
        data = { accepted: true };
      } else if (operation === 'history') {
        data = sent
          ? [
              {
                alias: arguments_['alias'],
                fingerprint: '20260811120000000001',
                messageText: reply,
                senderType: 0,
                senderId: MIND_ID,
              },
            ]
          : [];
      } else {
        throw new Error(`unexpected operation ${operation}`);
      }
      return {
        outcome: 'ok',
        statusCode: 200,
        errorCode: null,
        result: {
          provider: 'minds',
          operation,
          effect:
            operation === 'message.send'
              ? 'metered'
              : operation === 'conversation.create'
                ? 'state_changing'
                : 'read_only',
          data,
        },
      };
    };
    const provider = createBrokerTrustLensProviderFactory(
      factoryOptions(nativeBrokerCall),
    )(store, {
      assertConfirmed: (received) => expect(received).toEqual(context),
    });

    const result = await provider.explain(context);
    expect(result.value).toMatchObject({
      candidateId: 'github',
      fit: 'good_fit',
    });
    expect(result.completedAudit).toMatchObject({
      phase: 'COMPLETED',
      task: 'explanation',
    });
    expect(store.status().mindsAuditCount).toBe(1);
    expect(calls.map((entry) => entry[0])).toEqual([
      'channel.call',
      'channel.call',
      'channel.execute',
      'channel.call',
      'channel.execute',
      'channel.call',
    ]);
    for (const [action, parameters] of calls) {
      if (action === 'channel.execute') {
        expect(parameters['authorization']).toMatchObject({
          protocol: 'continuum.minds-broker-execution.v1',
          workspaceId: WORKSPACE_ID,
          task: 'explanation',
          approvedBy: OPERATOR_ID,
        });
      } else {
        expect(parameters).not.toHaveProperty('authorization');
      }
    }
  });
});
