import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type {
  ConstraintRecord,
  DelegationGrant,
  PrincipalBinding,
} from '@continuum/contracts';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { afterEach, describe, expect, it } from 'vitest';

import {
  ActionAdapterRegistry,
  CaptureToMemoryController,
  CONTINUUM_FOLLOWUP_PREPARER_SERVICE_ID,
  FOLLOWUP_PREPARE_CAPABILITY_ID,
  ProposalGate,
  createFollowUpPrepareAdapter,
  deriveFollowUps,
  findAttentionRule,
  followUpEffectKey,
  followUpPrepareRequestId,
  followUpStrictRequestSha256,
  nextFollowUpDueAt,
  runFollowUpPass,
  type CreatorCard,
  type FollowUpConfirmationPort,
  type FollowUpContext,
  type FollowUpPrepareRequest,
  type FollowUpPreparedChallenge,
  type FollowUpResolverPort,
} from '../src/index.js';

/**
 * R3 §7 W4 (TARGET slice), automated with the deterministic engine and a
 * fake sink. The human authorizes the follow-up once and in advance (a
 * durable `action.request`, human-confirmed); at an injected-clock due time
 * the delegated follow-up preparer SERVICE executes it through the real gate
 * and action plane (STARTED-before-effect, independent read-back, settlement
 * + observation, notifyOwner card); a revoked grant and a declared constraint
 * are observably REFUSED at fire time and nothing retries until governance
 * changes. No Minds traffic anywhere.
 */

mkdirSync(fileURLToPath(new URL('../../../.agent-tmp/', import.meta.url)), {
  recursive: true,
});

const stores: ContinuumSQLiteStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) {
    try {
      store.close();
    } catch {
      // already closed
    }
  }
});

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const OWNER_ID = prefixedId('usr', 1);
const CONTROLLER_ID = prefixedId('svc', 1);
const PROJECT_SCOPE = '/creator/hong-kong-notes';
const X_SCOPE = `${PROJECT_SCOPE}/tasks/x_thread`;
const LINKEDIN_SCOPE = `${PROJECT_SCOPE}/tasks/linkedin_post`;
const DEP_SIMULATION = prefixedId('sim', 77);

const T_AUTH = '2026-08-26T03:00:00.000Z';
const T_SETTLED = '2026-08-26T04:00:00.000Z';
const plus = (seconds: number): string =>
  new Date(Date.parse(T_SETTLED) + seconds * 1_000).toISOString();
const T_LATER = '2026-08-27T04:00:00.000Z';

const human: PrincipalBinding = {
  protocol: 'continuum.principal-binding.v1',
  principalId: OWNER_ID as never,
  kind: 'human',
  displayName: 'owner',
  workspaceId: WORKSPACE_ID as never,
  mindId: null,
  ruleId: null,
  ruleVersion: null,
};
const preparer: PrincipalBinding = {
  protocol: 'continuum.principal-binding.v1',
  principalId: CONTINUUM_FOLLOWUP_PREPARER_SERVICE_ID as never,
  kind: 'service',
  displayName: 'follow-up preparer',
  workspaceId: WORKSPACE_ID as never,
  mindId: null,
  ruleId: null,
  ruleVersion: null,
};

const bindings = [
  {
    memoryId: prefixedId('mem', 5),
    version: 2,
    scopePath: PROJECT_SCOPE,
    recordSha256: `sha256:${'c'.repeat(64)}`,
    utf8Bytes: 120,
  },
];

class FakeResolver implements FollowUpResolverPort {
  settled = true;
  resolve(_workspaceId: string, scopePath: string, _now: string): FollowUpContext | null {
    if (scopePath !== X_SCOPE || !this.settled) return null;
    return {
      scopePath: X_SCOPE,
      title: '改写为 X thread',
      dependencyScopePath: LINKEDIN_SCOPE,
      dependencySimulationId: DEP_SIMULATION,
      dependencySettledAt: T_SETTLED,
      excerpt: '《海风与霓虹》节选',
      exact: [],
      parents: bindings,
    };
  }
}

class FakeConfirmationService implements FollowUpConfirmationPort {
  readonly live = new Map<string, FollowUpPreparedChallenge>();
  readonly prepared: string[] = [];
  async prepare(
    workspaceId: string,
    request: FollowUpPrepareRequest,
  ): Promise<FollowUpPreparedChallenge> {
    const challenge: FollowUpPreparedChallenge = {
      requestId: request.requestId,
      strictRequestSha256: followUpStrictRequestSha256(workspaceId, request),
      renderedManifestSha256: `sha256:${'a'.repeat(64)}`,
      payloadSha256: `sha256:${'b'.repeat(64)}`,
      confirmationExpiresAt: T_LATER,
    };
    this.live.set(`${workspaceId} ${request.requestId}`, challenge);
    this.prepared.push(request.requestId);
    return challenge;
  }
  findLive(workspaceId: string, requestId: string): FollowUpPreparedChallenge | null {
    return this.live.get(`${workspaceId} ${requestId}`) ?? null;
  }
  discard(workspaceId: string, requestId: string): void {
    this.live.delete(`${workspaceId} ${requestId}`);
  }
}

interface Harness {
  readonly store: ContinuumSQLiteStore;
  readonly gate: ProposalGate;
  readonly confirmations: FakeConfirmationService;
  readonly resolver: FakeResolver;
}

const harness = (): Harness => {
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });
  stores.push(store);
  const controller = new CaptureToMemoryController({
    store,
    extractor: {
      extract: async () => {
        throw new Error('this suite performs no capture');
      },
    },
    controllerServiceId: CONTROLLER_ID,
  });
  const confirmations = new FakeConfirmationService();
  const resolver = new FakeResolver();
  const gate = new ProposalGate({
    store,
    controller,
    adapters: new ActionAdapterRegistry([
      createFollowUpPrepareAdapter({ resolver, confirmations }),
    ]),
  });
  return { store, gate, confirmations, resolver };
};

let counter = 1000;
const nextId = (prefix: string): string => {
  counter += 1;
  return prefixedId(prefix, counter);
};

const declare = (
  h: Harness,
  record: DelegationGrant | ConstraintRecord,
  kind: 'declared' | 'updated' = 'declared',
  at: string = T_AUTH,
): string => {
  const compiled = h.gate.compileAgencyDeclaration({
    requestId: nextId('req'),
    workspaceId: WORKSPACE_ID,
    record,
    kind,
    changeSummary: kind === 'updated' ? 'status changed by the owner' : null,
    principal: human,
    at,
  } as never);
  const decision = h.gate.decide(compiled, at);
  const execution = h.gate.execute(compiled, decision, {
    now: at,
    confirmation: {
      confirmedBy: OWNER_ID as never,
      confirmedAt: at,
      renderedContextSha256: compiled.confirmationPresentationSha256,
    },
  });
  return execution.receipt.outcome;
};

const grant = (overrides: Partial<DelegationGrant> = {}): DelegationGrant => ({
  protocol: 'continuum.delegation-grant.v1',
  grantId: prefixedId('dlg', 7) as never,
  workspaceId: WORKSPACE_ID as never,
  grantedBy: OWNER_ID as never,
  granteePrincipalId: CONTINUUM_FOLLOWUP_PREPARER_SERVICE_ID as never,
  granteeKind: 'service',
  capabilityIds: [FOLLOWUP_PREPARE_CAPABILITY_ID] as never,
  scopePath: PROJECT_SCOPE as never,
  expiresAt: T_LATER,
  maxUses: null,
  status: 'active',
  createdAt: T_AUTH,
  ...overrides,
});

const forbidFollowUps = (scopePath: string): ConstraintRecord => ({
  protocol: 'continuum.constraint-record.v1',
  constraintId: prefixedId('cns', 9) as never,
  workspaceId: WORKSPACE_ID as never,
  statement: 'No autonomous preparation on this platform.',
  scope: {
    principalKinds: [],
    capabilityIds: [FOLLOWUP_PREPARE_CAPABILITY_ID] as never,
    capabilityPrefixes: [],
    scopePath: scopePath as never,
  },
  effect: 'forbid',
  machineCheck: { kind: 'verdict_cap', cap: 'FORBIDDEN' },
  exceptions: [],
  relations: [],
  intentId: null,
  evidenceMemoryIds: [],
  sourceEventId: null,
  status: 'active',
  supersedesConstraintId: null,
  declaredBy: OWNER_ID as never,
  createdAt: T_AUTH,
});

/** The human's standing authorization: "prepare the X thread when it is due". */
const authorize = (h: Harness, scopePath: string = X_SCOPE): string => {
  const compiled = h.gate.compileActionRequest({
    requestId: nextId('req'),
    workspaceId: WORKSPACE_ID,
    capabilityId: FOLLOWUP_PREPARE_CAPABILITY_ID,
    params: { scopePath, selection: 'exact_and_parents' },
    goalId: null,
    taskId: null,
    scopePath,
    principal: human,
    at: T_AUTH,
  } as never);
  const decision = h.gate.decide(compiled, T_AUTH);
  expect(decision.verdict).toBe('CONFIRM_REQUIRED');
  const execution = h.gate.execute(compiled, decision, {
    now: T_AUTH,
    confirmation: {
      confirmedBy: OWNER_ID as never,
      confirmedAt: T_AUTH,
      renderedContextSha256: compiled.confirmationPresentationSha256,
    },
  });
  if (execution.receipt.outcome !== 'confirmed_executed') {
    throw new Error(`authorization failed: ${String(execution.receipt.detail)}`);
  }
  return (execution.result as { readonly actionId: string }).actionId;
};

const cards = (): readonly CreatorCard[] => [
  {
    platform: 'linkedin_post',
    title: 'LinkedIn post',
    memoryId: prefixedId('mem', 1),
    memoryVersion: 1,
    scopePath: LINKEDIN_SCOPE,
    state: 'settled',
    dependsOnPlatform: null,
    settlement: {
      simulationId: DEP_SIMULATION,
      provider: 'mind',
      settledAt: T_SETTLED,
      requestId: prefixedId('req', 2),
    },
    advancedBy: null,
    latestTask: { actionId: prefixedId('acn', 3), actionState: 'settled_succeeded', resultRef: null },
  },
  {
    platform: 'x_thread',
    title: '改写为 X thread',
    memoryId: prefixedId('mem', 4),
    memoryVersion: 1,
    scopePath: X_SCOPE,
    state: 'ready',
    dependsOnPlatform: 'linkedin_post',
    settlement: null,
    advancedBy: { simulationId: DEP_SIMULATION, provider: 'mind', settledAt: T_SETTLED },
    latestTask: null,
  },
];

const pass = (h: Harness, now: string, graceSeconds = 60) =>
  runFollowUpPass({
    workspaceId: WORKSPACE_ID,
    store: h.store,
    gate: h.gate,
    principal: preparer,
    clock: () => now,
    graceMs: graceSeconds * 1_000,
    cards,
  });

const xView = (result: Awaited<ReturnType<typeof pass>>) =>
  result.views.find((view) => view.platform === 'x_thread');

describe('policy: autonomy of initiative, never of spend', () => {
  it('lets the delegated service self-execute the zero-spend prepare, and refuses it without a grant', () => {
    const h = harness();
    const actionId = authorize(h);
    const compiled = () =>
      h.gate.compileActionExecution({
        requestId: nextId('req'),
        workspaceId: WORKSPACE_ID,
        actionId,
        principal: preparer,
        at: plus(61),
      } as never);
    const ungranted = h.gate.decide(compiled(), plus(61));
    expect(ungranted.verdict).toBe('FORBIDDEN');
    expect(ungranted.reasons.join(' ')).toMatch(/delegation refused/u);

    expect(declare(h, grant())).toBe('confirmed_executed');
    const granted = h.gate.decide(compiled(), plus(61));
    expect(granted.verdict).toBe('ALLOW');
    expect(granted.reasons.join(' ')).toMatch(/zero-spend preparation/u);
    expect(granted.reasons.join(' ')).toMatch(/delegation grant .* admits this principal/u);
  });

  it('keeps the human-only request lane and the CONFIRM_REQUIRED authorization untouched', () => {
    const h = harness();
    const asService = h.gate.compileActionRequest({
      requestId: nextId('req'),
      workspaceId: WORKSPACE_ID,
      capabilityId: FOLLOWUP_PREPARE_CAPABILITY_ID,
      params: { scopePath: X_SCOPE, selection: 'exact_and_parents' },
      goalId: null,
      taskId: null,
      scopePath: X_SCOPE,
      principal: preparer,
      at: T_AUTH,
    } as never);
    expect(h.gate.decide(asService, T_AUTH).verdict).toBe('FORBIDDEN');
    authorize(h); // asserts CONFIRM_REQUIRED + confirmed_executed for the human
  });
});

describe('the follow-up pass', () => {
  it('needs a standing authorization: without one nothing is scheduled and nothing fires', async () => {
    const h = harness();
    declare(h, grant());
    const result = await pass(h, plus(61));
    expect(xView(result)?.status).toBe('unauthorized');
    expect(result.fired).toHaveLength(0);
    expect(h.store.listGateReceipts(WORKSPACE_ID).filter((e) => e.proposal.principal.kind === 'service')).toHaveLength(0);
  });

  it('does not fire before the due time and fires exactly once after it, with the full audit chain', async () => {
    const h = harness();
    declare(h, grant());
    const actionId = authorize(h);
    expect(h.store.getActionState(actionId)?.state).toBe('authorized');
    expect(h.store.getActionState(actionId)?.effectKey).toBe(followUpEffectKey(X_SCOPE));

    const early = await pass(h, plus(30));
    expect(early.fired).toHaveLength(0);
    expect(xView(early)?.status).toBe('scheduled');
    expect(xView(early)?.dueAt).toBe(plus(60));
    expect(nextFollowUpDueAt(early.views)).toBe(plus(60));
    expect(h.store.getActionState(actionId)?.state).toBe('authorized');

    const due = await pass(h, plus(61));
    expect(xView(due)?.status).toBe('due');
    expect(due.fired).toHaveLength(1);
    expect(due.fired[0]?.outcome).toBe('executed');

    const action = h.store.getActionState(actionId);
    expect(action?.state).toBe('settled_succeeded');
    expect(action?.verified).toBe(true);

    // The effect happened at the sink, from CURRENT authority, and verify read it back.
    const expectedRequestId = followUpPrepareRequestId(WORKSPACE_ID, h.resolver.resolve(WORKSPACE_ID, X_SCOPE, plus(61))!);
    expect(h.confirmations.prepared).toEqual([expectedRequestId]);
    expect(h.confirmations.findLive(WORKSPACE_ID, expectedRequestId)).not.toBeNull();

    // intent (human authorization) → due (derived) → proposal → gate → applied,
    // with the fire itself decided ALLOW for the service and nobody confirming.
    const serviceReceipts = h.store
      .listGateReceipts(WORKSPACE_ID)
      .filter((entry) => entry.proposal.principal.kind === 'service');
    expect(serviceReceipts).toHaveLength(1);
    expect(serviceReceipts[0]?.proposal.capabilityId).toBe(FOLLOWUP_PREPARE_CAPABILITY_ID);
    expect(serviceReceipts[0]?.decision.verdict).toBe('ALLOW');
    expect(serviceReceipts[0]?.receipt.outcome).toBe('executed');
    expect(serviceReceipts[0]?.decision.obligations.notifyOwner).toBe(true);
    const events = h.store
      .listActionEvents(WORKSPACE_ID)
      .filter((event) => event.actionId === actionId)
      .map((event) => event.kind);
    expect(events).toEqual(['requested', 'authorized', 'started', 'settled']);

    // The obligation to notify: the effect-notice rule derives the card.
    const rule = findAttentionRule('attention.effect-notice', 'v1');
    const seeds = rule!.derive({ store: h.store, workspaceId: WORKSPACE_ID, nowIso: plus(62) } as never);
    expect(seeds.some((seed) => seed.title.includes(FOLLOWUP_PREPARE_CAPABILITY_ID))).toBe(true);

    // Derived view afterwards: prepared, with the challenge id recomputed from authority.
    const after = deriveFollowUps({
      workspaceId: WORKSPACE_ID,
      cards: cards(),
      actions: h.store.listActionStates(WORKSPACE_ID),
      receipts: h.store.listGateReceipts(WORKSPACE_ID),
      now: plus(62),
      graceMs: 60_000,
    }).find((entry) => entry.platform === 'x_thread');
    expect(after?.status).toBe('prepared');
    expect(after?.prepared?.prepareRequestId).toBe(expectedRequestId);

    // One authorization, one prepare: a later pass changes nothing.
    const again = await pass(h, plus(600));
    expect(again.fired).toHaveLength(0);
    expect(xView(again)?.status).toBe('prepared');
    expect(h.store.listActionStates(WORKSPACE_ID)).toHaveLength(1);
  });

  it('is refused at fire time when the grant was revoked, stays refused until governance changes, then fires', async () => {
    const h = harness();
    declare(h, grant());
    const actionId = authorize(h);
    expect(declare(h, grant({ status: 'revoked' }), 'updated', plus(5))).toBe('confirmed_executed');

    const refused = await pass(h, plus(61));
    expect(refused.fired).toHaveLength(0);
    expect(refused.refused).toHaveLength(1);
    expect(refused.refused[0]?.verdict).toBe('FORBIDDEN');
    expect(refused.refused[0]?.reasons.join(' ')).toMatch(/delegation refused/u);
    // The refusal is a durable receipt; the authorization is untouched; no effect ran.
    expect(h.store.listGateReceipts(WORKSPACE_ID).filter((e) => e.receipt.outcome === 'rejected_forbidden')).toHaveLength(1);
    expect(h.store.getActionState(actionId)?.state).toBe('authorized');
    expect(h.confirmations.prepared).toHaveLength(0);

    const held = await pass(h, plus(120));
    expect(held.fired).toHaveLength(0);
    expect(held.skipped).toEqual([{ scopePath: X_SCOPE, reason: 'refused_until_governance_changes' }]);
    expect(xView(held)?.status).toBe('refused');
    expect(xView(held)?.refusal?.verdict).toBe('FORBIDDEN');

    // A fresh grant is a governance change: the pass may try again — and succeeds.
    declare(h, grant({ grantId: prefixedId('dlg', 8) as never, createdAt: plus(130) }), 'declared', plus(130));
    const fired = await pass(h, plus(140));
    expect(fired.fired).toHaveLength(1);
    expect(h.store.getActionState(actionId)?.state).toBe('settled_succeeded');
  });

  it('is refused at fire time by a declared constraint cap on the platform scope', async () => {
    const h = harness();
    declare(h, grant());
    authorize(h);
    declare(h, forbidFollowUps(X_SCOPE));
    const result = await pass(h, plus(61));
    expect(result.fired).toHaveLength(0);
    expect(result.refused[0]?.verdict).toBe('FORBIDDEN');
    expect(result.refused[0]?.reasons.join(' ')).toMatch(/declared constraints/u);
    expect(h.confirmations.prepared).toHaveLength(0);
  });

  it('settles failed — never succeeded — when the dependency turns out not to be settled at fire time', async () => {
    const h = harness();
    declare(h, grant());
    const actionId = authorize(h);
    h.resolver.settled = false;
    const result = await pass(h, plus(61));
    expect(result.fired).toHaveLength(0);
    expect(result.refused).toHaveLength(1);
    expect(h.store.getActionState(actionId)?.state).not.toBe('settled_succeeded');
    expect(h.confirmations.prepared).toHaveLength(0);
  });

  it('quarantines a follow-up after three adapter failures instead of retrying forever', async () => {
    const h = harness();
    declare(h, grant());
    const actionId = authorize(h);
    h.resolver.settled = false;
    for (const seconds of [61, 62, 63]) {
      const result = await pass(h, plus(seconds));
      expect(result.fired).toHaveLength(0);
    }
    const quarantined = await pass(h, plus(64));
    expect(xView(quarantined)?.status).toBe('failed');
    expect(quarantined.refused).toHaveLength(0);
    expect(h.store.getActionState(actionId)?.state).toBe('authorized');
  });

  it('reaches nothing on its port but prepare/findLive/discard, even through the full gate path (D-013 condition)', async () => {
    // A sealed port: any other property access — confirm, send, a transport,
    // a coordinator — throws before it can do anything. If the lane could
    // spend, this pass would fail; it fires, verifies and settles instead.
    const h = harness();
    const seen: string[] = [];
    const sealed = new Proxy(h.confirmations, {
      get(target, property) {
        if (property === 'prepare' || property === 'findLive' || property === 'discard') {
          seen.push(String(property));
          return Reflect.get(target, property).bind(target);
        }
        throw new Error(`preparation lane reached forbidden port member ${String(property)}`);
      },
    }) as FollowUpConfirmationPort;
    const gate = new ProposalGate({
      store: h.store,
      controller: new CaptureToMemoryController({
        store: h.store,
        extractor: { extract: async () => { throw new Error('no capture'); } },
        controllerServiceId: CONTROLLER_ID,
      }),
      adapters: new ActionAdapterRegistry([
        createFollowUpPrepareAdapter({ resolver: h.resolver, confirmations: sealed }),
      ]),
    });
    const sealedHarness: Harness = { ...h, gate };
    declare(sealedHarness, grant());
    const actionId = authorize(sealedHarness);
    const result = await runFollowUpPass({
      workspaceId: WORKSPACE_ID,
      store: h.store,
      gate,
      principal: preparer,
      clock: () => plus(61),
      graceMs: 60_000,
      cards,
    });
    expect(result.fired).toHaveLength(1);
    expect(h.store.getActionState(actionId)?.state).toBe('settled_succeeded');
    expect([...new Set(seen)].sort()).toEqual(['findLive', 'prepare']);
  });
});
