import { describe, expect, it } from 'vitest';

import type {
  ActionEvent,
  ConstraintRecord,
  DecisionRecord,
  DelegationGrant,
  GoalRecord,
  ImpactEdge,
  IntentRecord,
  PlanTaskRecord,
} from '@continuum/contracts';

import {
  auditConstraintGraph,
  compileContextPackage,
  computeCapabilityReliability,
  deriveCapabilityGaps,
  derivePlanState,
  expiredGrants,
  findPlanCycles,
  interpretReliability,
  resolveConstraints,
  resolveDelegation,
  summarizeRepair,
  traverseImpact,
} from '../src/index.js';

const WORKSPACE = 'wsp_11111111-1111-4111-8111-111111111111';
const OWNER = 'usr_55555555-5555-4555-8555-555555555555';
const SEAT = 'svc_99999999-9999-4999-8999-999999999999';
const OTHER_SEAT = 'svc_99999999-9999-4999-8999-999999999998';
const T0 = '2026-08-08T02:00:00.000Z';
const T1 = '2026-08-08T03:00:00.000Z';
const T2 = '2026-08-08T04:00:00.000Z';

let counter = 0;
const id = (prefix: string): string => {
  counter += 1;
  return `${prefix}_00000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`;
};

const constraint = (
  overrides: Partial<ConstraintRecord> = {},
): ConstraintRecord => ({
  protocol: 'continuum.constraint-record.v1',
  constraintId: id('cns'),
  workspaceId: WORKSPACE,
  statement: 'External publication requires explicit owner confirmation.',
  scope: {
    principalKinds: [],
    capabilityIds: [],
    capabilityPrefixes: ['external.'],
    scopePath: '/',
  },
  effect: 'forbid',
  machineCheck: { kind: 'verdict_cap', cap: 'CONFIRM_REQUIRED' },
  exceptions: [],
  relations: [],
  intentId: null,
  evidenceMemoryIds: [],
  sourceEventId: null,
  status: 'active',
  supersedesConstraintId: null,
  declaredBy: OWNER,
  createdAt: T0,
  ...overrides,
});

const intent = (overrides: Partial<IntentRecord> = {}): IntentRecord => ({
  protocol: 'continuum.intent-record.v1',
  intentId: id('itn'),
  workspaceId: WORKSPACE,
  title: 'Study capabilities without coupling',
  goal: 'Reimplement useful mechanisms in first-party code.',
  scope: { scopePath: '/continuum', objects: [] },
  allowed: ['capability study', 'clean-room implementation'],
  forbidden: ['runtime dependency'],
  reason: 'A studied idea is not a shared runtime.',
  evidenceMemoryIds: [],
  sourceEventId: null,
  status: 'active',
  supersedesIntentId: null,
  declaredBy: OWNER,
  createdAt: T0,
  ...overrides,
});

const task = (overrides: Partial<PlanTaskRecord> = {}): PlanTaskRecord => ({
  protocol: 'continuum.plan-task.v1',
  taskId: id('tsk'),
  goalId: id('gol'),
  workspaceId: WORKSPACE,
  title: 'Export the brief',
  detail: 'Run the export through the action plane.',
  dependsOnTaskIds: [],
  preconditions: [],
  requiredCapabilityIds: [],
  status: 'pending',
  blockers: [],
  completionEvidence: null,
  createdBy: OWNER,
  createdAt: T0,
  ...overrides,
});

const decision = (
  overrides: Partial<DecisionRecord> = {},
): DecisionRecord => ({
  protocol: 'continuum.decision-record.v1',
  decisionRecordId: id('dcr'),
  workspaceId: WORKSPACE,
  question: 'Which export format should be used?',
  alternatives: [
    { key: 'markdown', summary: 'Markdown', whyNot: null },
    { key: 'plain-text', summary: 'Plain text', whyNot: 'Less structured.' },
  ],
  selectedKey: 'markdown',
  reason: 'Markdown preserves structure.',
  confidence: 'high',
  evidenceMemoryIds: [],
  intentIds: [],
  constraintIds: [],
  status: 'active',
  supersedesDecisionRecordId: null,
  decidedBy: OWNER,
  createdAt: T0,
  ...overrides,
});

const goal = (overrides: Partial<GoalRecord> = {}): GoalRecord => ({
  protocol: 'continuum.goal-record.v1',
  goalId: id('gol'),
  workspaceId: WORKSPACE,
  title: 'Produce a continuity brief',
  objective: 'Export a verified continuity brief.',
  completionCondition: 'The brief has a verified read-back.',
  intentIds: [],
  decisionRecordIds: [],
  evidenceMemoryIds: [],
  status: 'open',
  createdBy: OWNER,
  createdAt: T0,
  ...overrides,
});

describe('constraint graph', () => {
  it('applies a prefix-scoped cap and reports every exclusion reason', () => {
    const applicable = constraint();
    const superseded = constraint({ status: 'superseded' });
    const wrongCapability = constraint({
      scope: {
        principalKinds: [],
        capabilityIds: ['memory.review.approve'],
        capabilityPrefixes: [],
        scopePath: '/',
      },
    });
    const wrongPrincipal = constraint({
      scope: {
        principalKinds: ['worker'],
        capabilityIds: [],
        capabilityPrefixes: ['external.'],
        scopePath: '/',
      },
    });
    const disjointScope = constraint({
      scope: {
        principalKinds: [],
        capabilityIds: [],
        capabilityPrefixes: ['external.'],
        scopePath: '/other',
      },
    });

    const resolution = resolveConstraints(
      [applicable, superseded, wrongCapability, wrongPrincipal, disjointScope],
      {
        capabilityId: 'external.publish',
        principalKind: 'mind',
        scopePath: '/projects/demo',
      },
    );

    expect(resolution.cap).toBe('CONFIRM_REQUIRED');
    expect(resolution.applied.map((entry) => entry.constraintId)).toEqual([
      applicable.constraintId,
    ]);
    expect(
      resolution.excluded.map((entry) => entry.reason).sort(),
    ).toEqual([
      'capability_out_of_scope',
      'principal_out_of_scope',
      'scope_disjoint',
      'superseded',
    ]);
  });

  it('composes multiple caps to the strictest, never the loosest', () => {
    const confirm = constraint();
    const forbid = constraint({
      machineCheck: { kind: 'verdict_cap', cap: 'FORBIDDEN' },
      statement: 'This surface is closed entirely.',
    });
    const resolution = resolveConstraints([confirm, forbid], {
      capabilityId: 'external.publish',
      principalKind: 'mind',
      scopePath: '/',
    });
    expect(resolution.cap).toBe('FORBIDDEN');
    expect(resolution.applied).toHaveLength(2);
  });

  it('keeps a permission from repealing a prohibition (does_not_override)', () => {
    // The scope-compression failure this whole layer exists to prevent:
    // "we may study X" must not read as "the X prohibition is lifted".
    const prohibition = constraint({
      statement: 'The runtime must never depend on a studied external system.',
      machineCheck: { kind: 'verdict_cap', cap: 'FORBIDDEN' },
      scope: {
        principalKinds: [],
        capabilityIds: [],
        capabilityPrefixes: ['external.'],
        scopePath: '/',
      },
    });
    const permission = constraint({
      statement: 'Studying a system and reimplementing it cleanly is allowed.',
      effect: 'permit',
      machineCheck: { kind: 'declarative_only' },
      relations: [
        { kind: 'does_not_override', constraintId: prohibition.constraintId },
      ],
    });
    const resolution = resolveConstraints([prohibition, permission], {
      capabilityId: 'external.publish',
      principalKind: 'mind',
      scopePath: '/',
    });
    expect(resolution.cap).toBe('FORBIDDEN');
    expect(resolution.advisory.map((entry) => entry.constraintId)).toEqual([
      permission.constraintId,
    ]);
    expect(auditConstraintGraph([prohibition, permission])).toHaveLength(0);
  });

  it('excludes a withdrawn constraint and reports that reason', () => {
    const withdrawn = constraint({ status: 'withdrawn' });
    const resolution = resolveConstraints([withdrawn], {
      capabilityId: 'external.publish',
      principalKind: 'mind',
      scopePath: '/',
    });
    expect(resolution.cap).toBe(null);
    expect(resolution.excluded[0]?.reason).toBe('withdrawn');
  });

  it('detects dangling relations, orphan supersessions, and ordering cycles', () => {
    const a = constraint();
    const b = constraint({
      relations: [{ kind: 'refines', constraintId: a.constraintId }],
    });
    const cyclicA = constraint();
    const cyclicB = constraint({
      relations: [{ kind: 'depends_on', constraintId: cyclicA.constraintId }],
    });
    const cyclicAWithBack = {
      ...cyclicA,
      relations: [
        { kind: 'depends_on' as const, constraintId: cyclicB.constraintId },
      ],
    };
    const dangling = constraint({
      relations: [
        { kind: 'exception_to', constraintId: id('cns') },
      ],
      supersedesConstraintId: id('cns'),
    });

    const issues = auditConstraintGraph([
      a,
      b,
      cyclicAWithBack,
      cyclicB,
      dangling,
    ]);
    const kinds = issues.map((issue) => issue.issue).sort();
    expect(kinds).toContain('dangling_relation');
    expect(kinds).toContain('orphan_supersession');
    expect(kinds).toContain('relation_cycle');
  });
});

describe('context compiler', () => {
  const baseInput = () => ({
    contextId: 'ctx_00000000-0000-4000-8000-000000000001',
    workspaceId: WORKSPACE,
    purpose: 'Decide the next export step.',
    scopePath: '/projects/demo',
    goalId: null,
    intents: [] as IntentRecord[],
    constraints: [] as ConstraintRecord[],
    decisions: [],
    goals: [],
    tasks: [],
    memories: [],
    openAttentionCardIds: [],
    capabilities: [],
    capabilityGaps: [],
    unknowns: [],
    conflicts: [],
    compiledAt: T1,
  });

  it('excludes superseded and out-of-scope records but audits every exclusion', () => {
    const live = intent({ scope: { scopePath: '/', objects: [] } });
    const stale = intent({ status: 'superseded' });
    const elsewhere = intent({
      scope: { scopePath: '/unrelated', objects: [] },
    });
    const pkg = compileContextPackage({
      ...baseInput(),
      intents: [live, stale, elsewhere],
      memories: [
        {
          memoryId: 'mem_00000000-0000-4000-8000-00000000000a',
          statement: 'in scope and active',
          scopePath: '/projects/demo',
          status: 'active',
        },
        {
          memoryId: 'mem_00000000-0000-4000-8000-00000000000b',
          statement: 'rejected candidate',
          scopePath: '/projects/demo',
          status: 'rejected',
        },
      ],
    });

    expect(pkg.activeIntents.map((entry) => entry.intentId)).toEqual([
      live.intentId,
    ]);
    expect(pkg.approvedMemories).toHaveLength(1);
    const reasons = pkg.excluded.map((entry) => entry.reason).sort();
    expect(reasons).toEqual(['out_of_scope', 'rejected', 'superseded']);
  });

  it('keeps narrower-scope constraints visible rather than filtering them out', () => {
    // A seat that cannot see a nearby prohibition will propose across it.
    const narrow = constraint({
      scope: {
        principalKinds: [],
        capabilityIds: [],
        capabilityPrefixes: ['external.'],
        scopePath: '/projects/demo/secret',
      },
    });
    const pkg = compileContextPackage({
      ...baseInput(),
      constraints: [narrow],
    });
    expect(pkg.activeConstraints).toHaveLength(1);
  });

  it('reports budget truncation instead of silently shortening the audit', () => {
    // A silently truncated "here is everything withheld" list is the same
    // dishonesty the exclusion audit exists to prevent.
    const many = Array.from({ length: 40 }, (_, index) => `unknown ${String(index)}`);
    const pkg = compileContextPackage({ ...baseInput(), unknowns: many });
    expect(pkg.unknowns).toHaveLength(32);
    expect(pkg.unknowns.at(-1)).toMatch(/further unknown entries omitted/u);
    expect(
      pkg.excluded.filter((entry) =>
        entry.ref.id.startsWith('context-budget:unknown:'),
      ),
    ).toHaveLength(9);
  });

  it('narrows goal-linked authority to the requested goal', () => {
    const targetIntent = intent({ scope: { scopePath: '/', objects: [] } });
    const unrelatedIntent = intent({ scope: { scopePath: '/', objects: [] } });
    const targetDecision = decision({ intentIds: [targetIntent.intentId] });
    const unrelatedDecision = decision({ intentIds: [unrelatedIntent.intentId] });
    const targetGoal = goal({
      intentIds: [targetIntent.intentId],
      decisionRecordIds: [targetDecision.decisionRecordId],
    });
    const unrelatedGoal = goal({
      intentIds: [unrelatedIntent.intentId],
      decisionRecordIds: [unrelatedDecision.decisionRecordId],
    });
    const targetTask = task({ goalId: targetGoal.goalId });
    const unrelatedTask = task({ goalId: unrelatedGoal.goalId });
    const pkg = compileContextPackage({
      ...baseInput(),
      goalId: targetGoal.goalId,
      intents: [targetIntent, unrelatedIntent],
      decisions: [targetDecision, unrelatedDecision],
      goals: [targetGoal, unrelatedGoal],
      tasks: [targetTask, unrelatedTask],
      capabilityGaps: [
        {
          protocol: 'continuum.capability-gap.v1',
          gapId: id('cgp'),
          workspaceId: WORKSPACE,
          requiredCapabilityId: 'export.continuity.brief',
          availability: 'gated',
          neededForGoalId: targetGoal.goalId,
          neededForTaskId: targetTask.taskId,
          detail: 'Target gap.',
          status: 'open',
          createdBy: OWNER,
          createdAt: T0,
        },
        {
          protocol: 'continuum.capability-gap.v1',
          gapId: id('cgp'),
          workspaceId: WORKSPACE,
          requiredCapabilityId: 'external.publish',
          availability: 'absent',
          neededForGoalId: unrelatedGoal.goalId,
          neededForTaskId: unrelatedTask.taskId,
          detail: 'Unrelated gap.',
          status: 'open',
          createdBy: OWNER,
          createdAt: T0,
        },
      ],
    });

    expect(pkg.activeIntents.map((entry) => entry.intentId)).toEqual([
      targetIntent.intentId,
    ]);
    expect(pkg.relevantDecisions.map((entry) => entry.decisionRecordId)).toEqual([
      targetDecision.decisionRecordId,
    ]);
    expect(pkg.openGoals.map((entry) => entry.goalId)).toEqual([
      targetGoal.goalId,
    ]);
    expect(pkg.openTasks.map((entry) => entry.taskId)).toEqual([
      targetTask.taskId,
    ]);
    expect(pkg.capabilityGaps).toHaveLength(1);
    expect(pkg.capabilityGaps[0]?.neededForGoalId).toBe(targetGoal.goalId);
    expect(pkg.excluded.map((entry) => entry.ref.id)).toEqual(
      expect.arrayContaining([
        unrelatedIntent.intentId,
        unrelatedDecision.decisionRecordId,
        unrelatedGoal.goalId,
        unrelatedTask.taskId,
      ]),
    );
  });

  it('records exclusions for attention and capability budget slices', () => {
    const openAttentionCardIds = Array.from({ length: 34 }, (_, index) =>
      `atc_00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    );
    const capabilities = Array.from({ length: 66 }, (_, index) => ({
      capabilityId: `capability.test${String(index)}`,
      riskLevel: 'low' as const,
      mindVerdictPreview: 'ALLOW' as const,
    }));
    const droppedCapabilityIds = [...capabilities]
      .sort((left, right) => left.capabilityId.localeCompare(right.capabilityId))
      .slice(64)
      .map((entry) => entry.capabilityId);
    const pkg = compileContextPackage({
      ...baseInput(),
      openAttentionCardIds,
      capabilities,
    });

    expect(pkg.openAttentionCardIds).toHaveLength(32);
    expect(pkg.availableCapabilities).toHaveLength(64);
    const budgetRefs = pkg.excluded
      .filter((entry) => entry.reason === 'budget')
      .map((entry) => entry.ref.id);
    expect(budgetRefs).toEqual(
      expect.arrayContaining([
        `attention:${openAttentionCardIds[32]}`,
        `attention:${openAttentionCardIds[33]}`,
        `capability:${droppedCapabilityIds[0]}`,
        `capability:${droppedCapabilityIds[1]}`,
      ]),
    );
  });

  it('produces a stable content hash for identical stored state', () => {
    const input = { ...baseInput(), intents: [intent()] };
    expect(compileContextPackage(input).contentSha256).toBe(
      compileContextPackage(input).contentSha256,
    );
    const changed = compileContextPackage({
      ...input,
      purpose: 'A different purpose.',
    });
    expect(changed.contentSha256).not.toBe(
      compileContextPackage(input).contentSha256,
    );
  });
});

describe('planning engine', () => {
  it('blocks an unresolved manual precondition until explicit evidence is supplied', () => {
    const statement = 'The owner has reviewed the final recipient list.';
    const guarded = task({
      preconditions: [{ kind: 'manual', statement }],
    });
    const environment = {
      registeredCapabilityIds: [],
      reachableCapabilityIds: [],
      verifiedObservationsByTask: {},
    };

    const unresolved = derivePlanState([guarded], environment)[0];
    expect(unresolved?.derivedStatus).toBe('blocked');
    expect(unresolved?.unmetManualPreconditions).toEqual([statement]);

    const satisfied = derivePlanState([guarded], {
      ...environment,
      manualPreconditionEvidenceByTask: {
        [guarded.taskId]: [{ statement, evidenceId: 'obs_manual_review' }],
      },
    })[0];
    expect(satisfied?.derivedStatus).toBe('ready');
    expect(satisfied?.unmetManualPreconditions).toEqual([]);
  });

  it('re-derives a stale stored blocked status once no blocker remains', () => {
    const stale = task({
      status: 'blocked',
      blockers: [
        {
          statement: 'The external review was previously unavailable.',
          since: T0,
        },
      ],
    });
    const [derived] = derivePlanState([stale], {
      registeredCapabilityIds: [],
      reachableCapabilityIds: [],
      verifiedObservationsByTask: {},
    });
    expect(derived?.currentStatus).toBe('blocked');
    expect(derived?.derivedStatus).toBe('ready');
    expect(derived?.reasons.join(' ')).toMatch(/stored status is blocked/u);
  });

  it('blocks on unmet dependencies and distinguishes absent from unreachable capabilities', () => {
    const goalId = id('gol');
    const first = task({ goalId, status: 'in_progress' });
    const second = task({
      goalId,
      dependsOnTaskIds: [first.taskId],
      requiredCapabilityIds: ['export.continuity.brief'],
    });
    const third = task({ goalId, requiredCapabilityIds: ['instagram.publish'] });

    const derived = derivePlanState([first, second, third], {
      registeredCapabilityIds: ['export.continuity.brief'],
      reachableCapabilityIds: [],
      verifiedObservationsByTask: {},
    });

    const byTask = new Map(derived.map((entry) => [entry.taskId, entry]));
    expect(byTask.get(second.taskId)?.derivedStatus).toBe('blocked');
    expect(byTask.get(second.taskId)?.unreachableCapabilities).toEqual([
      'export.continuity.brief',
    ]);
    expect(byTask.get(third.taskId)?.missingCapabilities).toEqual([
      'instagram.publish',
    ]);

    const gaps = deriveCapabilityGaps([first, second, third], derived);
    const availabilities = gaps.map((gap) => gap.availability).sort();
    expect(availabilities).toEqual(['absent', 'gated']);
  });

  it('refuses to promote done_unverified without a verification record', () => {
    const claimed = task({ status: 'done_unverified' });
    const withoutEvidence = derivePlanState([claimed], {
      registeredCapabilityIds: [],
      reachableCapabilityIds: [],
      verifiedObservationsByTask: {},
    })[0];
    expect(withoutEvidence?.derivedStatus).toBe('done_unverified');
    expect(withoutEvidence?.reasons.join(' ')).toMatch(/no verified outcome/u);

    const withEvidence = derivePlanState([claimed], {
      registeredCapabilityIds: [],
      reachableCapabilityIds: [],
      verifiedObservationsByTask: { [claimed.taskId]: 1 },
    })[0];
    expect(withEvidence?.derivedStatus).toBe('done_verified');
  });

  it('detects dependency cycles instead of looping', () => {
    const a = task();
    const b = task({ dependsOnTaskIds: [a.taskId] });
    const aWithBack = { ...a, dependsOnTaskIds: [b.taskId] };
    expect(findPlanCycles([aWithBack, b]).length).toBeGreaterThan(0);
    expect(findPlanCycles([a, b])).toHaveLength(0);
  });
});

describe('delegation', () => {
  const grant = (overrides: Partial<DelegationGrant> = {}): DelegationGrant => ({
    protocol: 'continuum.delegation-grant.v1',
    grantId: id('dlg'),
    workspaceId: WORKSPACE,
    grantedBy: OWNER,
    granteePrincipalId: SEAT,
    granteeKind: 'mind',
    capabilityIds: ['export.continuity.brief'],
    scopePath: '/',
    expiresAt: T2,
    maxUses: 2,
    status: 'active',
    createdAt: T0,
    ...overrides,
  });

  it('admits the owner without a grant and a seat only with a live one', () => {
    expect(
      resolveDelegation([], {
        principalId: OWNER,
        principalKind: 'human',
        capabilityId: 'export.continuity.brief',
        scopePath: '/',
        now: T1,
        usesByGrantId: {},
      }).granted,
    ).toBe(true);

    const live = grant();
    expect(
      resolveDelegation([live], {
        principalId: SEAT,
        principalKind: 'mind',
        capabilityId: 'export.continuity.brief',
        scopePath: '/',
        now: T1,
        usesByGrantId: {},
      }).grantId,
    ).toBe(live.grantId);

    expect(
      resolveDelegation([], {
        principalId: SEAT,
        principalKind: 'mind',
        capabilityId: 'export.continuity.brief',
        scopePath: '/',
        now: T1,
        usesByGrantId: {},
      }).granted,
    ).toBe(false);
  });

  it('refuses expired, revoked, exhausted, out-of-scope, and misaddressed grants', () => {
    const cases: readonly [DelegationGrant, string][] = [
      [grant({ expiresAt: T1 }), 'expired'],
      [grant({ status: 'revoked' }), 'revoked'],
      [grant({ scopePath: '/elsewhere' }), 'scope'],
      [grant({ granteePrincipalId: OTHER_SEAT }), 'principal'],
    ];
    for (const [entry, reason] of cases) {
      const decision = resolveDelegation([entry], {
        principalId: SEAT,
        principalKind: 'mind',
        capabilityId: 'export.continuity.brief',
        scopePath: '/',
        now: T1,
        usesByGrantId: {},
      });
      expect(decision.granted).toBe(false);
      expect(decision.nearMisses[0]?.reason).toBe(reason);
    }

    const exhausted = grant({ maxUses: 1 });
    const decision = resolveDelegation([exhausted], {
      principalId: SEAT,
      principalKind: 'mind',
      capabilityId: 'export.continuity.brief',
      scopePath: '/',
      now: T1,
      usesByGrantId: { [exhausted.grantId]: 1 },
    });
    expect(decision.granted).toBe(false);
    expect(decision.nearMisses[0]?.reason).toBe('exhausted');
  });

  it('requires the grant scope to CONTAIN the request, not merely overlap it', () => {
    // Overlap is symmetric and would let a project-scoped grant authorise
    // an action at the root. Authorization is containment in one direction.
    const projectGrant = grant({ scopePath: '/projects/demo' });
    const ask = (scopePath: string) =>
      resolveDelegation([projectGrant], {
        principalId: SEAT,
        principalKind: 'mind',
        capabilityId: 'export.continuity.brief',
        scopePath,
        now: T1,
        usesByGrantId: {},
      }).granted;

    expect(ask('/projects/demo')).toBe(true);
    expect(ask('/projects/demo/sub')).toBe(true);
    expect(ask('/')).toBe(false);
    expect(ask('/projects')).toBe(false);
    expect(ask('/projects/other')).toBe(false);

    // A root grant still covers everything beneath it.
    expect(
      resolveDelegation([grant({ scopePath: '/' })], {
        principalId: SEAT,
        principalKind: 'mind',
        capabilityId: 'export.continuity.brief',
        scopePath: '/projects/demo',
        now: T1,
        usesByGrantId: {},
      }).granted,
    ).toBe(true);
  });

  it('lists grants that have aged out', () => {
    expect(expiredGrants([grant({ expiresAt: T1 })], T2)).toHaveLength(1);
    expect(expiredGrants([grant()], T1)).toHaveLength(0);
  });
});

describe('impact graph and repair', () => {
  const edge = (
    from: ImpactEdge['from'],
    to: ImpactEdge['to'],
    edgeKind: ImpactEdge['edgeKind'],
  ): ImpactEdge => ({
    protocol: 'continuum.impact-edge.v1',
    impactEdgeId: id('ime'),
    workspaceId: WORKSPACE,
    from,
    to,
    edgeKind,
    detail: null,
    proposalId: id('prp'),
    createdAt: T0,
  });

  it('propagates a memory correction through decision, plan, action, and object', () => {
    const memory = { kind: 'memory' as const, id: 'mem_m23' };
    const decision = { kind: 'decision' as const, id: 'dcr_d8' };
    const planTask = { kind: 'task' as const, id: 'tsk_p4' };
    const action = { kind: 'action' as const, id: 'acn_a19' };
    const object = { kind: 'external_object' as const, id: 'file:/tmp/x3' };

    const result = traverseImpact(
      [
        edge(decision, memory, 'depends_on'),
        edge(planTask, decision, 'derived_from'),
        edge(planTask, action, 'produced'),
        edge(action, object, 'produced'),
      ],
      memory,
      { executedActionIds: [action.id] },
    );

    expect(result.affected.map((entry) => entry.ref.id)).toEqual([
      'dcr_d8',
      'tsk_p4',
      'acn_a19',
      'file:/tmp/x3',
    ]);
    const byId = new Map(
      result.affected.map((entry) => [entry.ref.id, entry]),
    );
    expect(byId.get('acn_a19')?.assessment).toBe(
      'already_executed_repair_candidate',
    );
    expect(byId.get('dcr_d8')?.assessment).toBe('needs_reassessment');
    // The path is preserved so the claim is explainable, not asserted.
    expect(byId.get('file:/tmp/x3')?.path.map((node) => node.id)).toEqual([
      'mem_m23',
      'dcr_d8',
      'tsk_p4',
      'acn_a19',
      'file:/tmp/x3',
    ]);
  });

  it('treats an unexecuted action as reassessment, not repair', () => {
    const memory = { kind: 'memory' as const, id: 'mem_x' };
    const action = { kind: 'action' as const, id: 'acn_planned' };
    const result = traverseImpact([edge(action, memory, 'depends_on')], memory, {
      executedActionIds: [],
    });
    expect(result.affected[0]?.assessment).toBe('needs_reassessment');
  });

  it('reports truncation instead of silently covering less', () => {
    const root = { kind: 'memory' as const, id: 'mem_root' };
    const edges: ImpactEdge[] = [];
    let previous: ImpactEdge['from'] = root;
    for (let index = 0; index < 6; index += 1) {
      const next = { kind: 'task' as const, id: `tsk_${String(index)}` };
      edges.push(edge(next, previous, 'depends_on'));
      previous = next;
    }
    const result = traverseImpact(edges, root, { maxDepth: 3, executedActionIds: [] });
    expect(result.truncated).toBe(true);
    expect(result.truncationReason).toMatch(/depth 3/u);
    expect(summarizeRepair('scope narrowed', result).summary).toMatch(
      /Coverage limit/u,
    );
  });

  it('never claims something is still valid on its own', () => {
    const memory = { kind: 'memory' as const, id: 'mem_y' };
    const result = traverseImpact(
      [edge({ kind: 'decision', id: 'dcr_y' }, memory, 'depends_on')],
      memory,
      { executedActionIds: [] },
    );
    expect(summarizeRepair('fact corrected', result).stillValid).toHaveLength(0);
  });
});

describe('capability reliability', () => {
  const started = (capabilityId: string, at: string): ActionEvent => ({
    protocol: 'continuum.action-event.v1',
    actionEventId: id('ace'),
    actionId: id('acn'),
    workspaceId: WORKSPACE,
    kind: 'started',
    capabilityId,
    effectKey: 'k:1',
    attemptNumber: 1,
    request: null,
    settlement: null,
    adapterId: 'adapter',
    proposalId: id('prp'),
    actorPrincipalId: SEAT,
    occurredAt: at,
  });

  const settled = (
    capabilityId: string,
    outcome: 'succeeded' | 'failed' | 'completion_unknown',
    observationId: string | null,
  ): ActionEvent => ({
    ...started(capabilityId, T1),
    kind: 'settled',
    settlement: { outcome, detail: null, observationId, reconciled: false },
  });

  it('refuses to conclude below the sample floor', () => {
    const reliability = computeCapabilityReliability({
      capabilityId: 'export.continuity.brief',
      actionEvents: [started('export.continuity.brief', T0)],
      gateReceipts: [],
      verifiedObservationIds: [],
      userCorrectionCount: 0,
      windowTo: T2,
    });
    const reading = interpretReliability(reliability);
    expect(reading.suggestion).toBe('insufficient_evidence');
    expect(reading.findings[0]).toMatch(/sample floor/u);
  });

  it('counts verified and unverified successes separately', () => {
    const observationId = id('obs');
    const reliability = computeCapabilityReliability({
      capabilityId: 'export.continuity.brief',
      actionEvents: [
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', observationId),
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', id('obs')),
      ],
      gateReceipts: [],
      verifiedObservationIds: [observationId],
      userCorrectionCount: 0,
      windowTo: T2,
    });
    expect(reliability.verifiedSuccesses).toBe(1);
    expect(reliability.unverifiedSuccesses).toBe(1);
  });

  it('prices the cost of caution, not only the cost of action', () => {
    // The anti-ratchet property: a capability that mostly gets refused
    // reads as a scoping problem, not as evidence for more restriction.
    const receipt = (outcome: string, verdict: string) => ({
      capabilityId: 'export.continuity.brief',
      outcome: outcome as never,
      completedAt: T1,
      verdict,
    });
    const reliability = computeCapabilityReliability({
      capabilityId: 'export.continuity.brief',
      actionEvents: [
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', 'obs_ok'),
      ],
      gateReceipts: [
        receipt('rejected_forbidden', 'FORBIDDEN'),
        receipt('void_stale', 'CONFIRM_REQUIRED'),
        receipt('void_expired', 'CONFIRM_REQUIRED'),
        receipt('void_expired', 'CONFIRM_REQUIRED'),
      ],
      verifiedObservationIds: ['obs_ok'],
      userCorrectionCount: 0,
      windowTo: T2,
    });
    expect(reliability.declinedByPolicy).toBe(1);
    expect(reliability.confirmRequiredNotExecuted).toBe(2);
    const reading = interpretReliability(reliability);
    expect(reading.suggestion).toBe('friction_concern');
    expect(reading.findings.join(' ')).toMatch(/mis-scoped/u);
  });

  it('does not report a mostly-successful capability as mostly-refused', () => {
    // The anti-ratchet ran backwards: successful gate EXECUTIONS were
    // excluded from the denominator, so a capability with no action plane
    // that executed 200 times and was voided 5 read as 100% friction and
    // was reported as a friction_concern.
    const receipt = (outcome: string, verdict: string) => ({
      capabilityId: 'memory.review.approve',
      outcome: outcome as never,
      completedAt: T1,
      verdict,
    });
    const reliability = computeCapabilityReliability({
      capabilityId: 'memory.review.approve',
      actionEvents: [],
      gateReceipts: [
        ...Array.from({ length: 200 }, () =>
          receipt('confirmed_executed', 'CONFIRM_REQUIRED'),
        ),
        ...Array.from({ length: 5 }, () =>
          receipt('void_stale', 'CONFIRM_REQUIRED'),
        ),
      ],
      verifiedObservationIds: [],
      userCorrectionCount: 0,
      windowTo: T2,
    });
    expect(reliability.gateExecutions).toBe(200);
    const reading = interpretReliability(reliability);
    expect(reading.frictionRate).toBeLessThan(0.05);
    expect(reading.suggestion).not.toBe('friction_concern');
  });

  it('flags a verification gap distinctly from a reliability failure', () => {
    const reliability = computeCapabilityReliability({
      capabilityId: 'export.continuity.brief',
      actionEvents: [
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', id('obs')),
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', id('obs')),
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', id('obs')),
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', id('obs')),
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', id('obs')),
      ],
      gateReceipts: [],
      verifiedObservationIds: [],
      userCorrectionCount: 0,
      windowTo: T2,
    });
    expect(interpretReliability(reliability).suggestion).toBe(
      'verification_gap',
    );
  });

  it('flags a genuine reliability concern when attempts really fail', () => {
    const reliability = computeCapabilityReliability({
      capabilityId: 'export.continuity.brief',
      actionEvents: [
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'failed', null),
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'failed', null),
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'completion_unknown', null),
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', 'obs_ok'),
        started('export.continuity.brief', T0),
        settled('export.continuity.brief', 'succeeded', 'obs_ok2'),
      ],
      gateReceipts: [],
      verifiedObservationIds: ['obs_ok', 'obs_ok2'],
      userCorrectionCount: 1,
      windowTo: T2,
    });
    const reading = interpretReliability(reliability);
    expect(reading.suggestion).toBe('reliability_concern');
    expect(reading.findings.join(' ')).toMatch(/completion_unknown/u);
  });
});
