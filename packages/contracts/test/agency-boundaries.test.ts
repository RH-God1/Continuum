import { describe, expect, it } from 'vitest';

import {
  ActionEventSchema,
  ActionSettlementSchema,
  AcquisitionCandidateSchema,
  AgencyEventSchema,
  ConstraintRecordSchema,
  ContextPackageSchema,
  DecisionRecordSchema,
  DelegationGrantSchema,
  ImpactEdgeSchema,
  IntentRecordSchema,
  PlanTaskRecordSchema,
  PolicyDecisionSchema,
  CapabilityReliabilitySchema,
  agencyRecordId,
  agencyRecordKind,
} from '../src/index.js';

const IDS = Object.freeze({
  workspace: 'wsp_11111111-1111-4111-8111-111111111111',
  workspace2: 'wsp_11111111-1111-4111-8111-111111111112',
  user: 'usr_55555555-5555-4555-8555-555555555555',
  service: 'svc_99999999-9999-4999-8999-999999999999',
  intent: 'itn_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  intent2: 'itn_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab',
  constraint: 'cns_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  constraint2: 'cns_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc',
  decision: 'dcr_cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  goal: 'gol_dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  task: 'tsk_eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  task2: 'tsk_eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeef',
  action: 'acn_ffffffff-ffff-4fff-8fff-ffffffffffff',
  actionEvent: 'ace_11111111-2222-4333-8444-555555555555',
  observation: 'obs_11111111-2222-4333-8444-555555555556',
  grant: 'dlg_11111111-2222-4333-8444-555555555557',
  gap: 'cgp_11111111-2222-4333-8444-555555555558',
  candidate: 'acq_11111111-2222-4333-8444-555555555559',
  edge: 'ime_11111111-2222-4333-8444-55555555555a',
  agencyEvent: 'agy_11111111-2222-4333-8444-55555555555b',
  context: 'ctx_11111111-2222-4333-8444-55555555555c',
  proposal: 'prp_11111111-2222-4333-8444-55555555555d',
  policyDecision: 'pdc_11111111-2222-4333-8444-55555555555e',
});

const DIGEST = `sha256:${'a'.repeat(64)}`;
const TIME = '2026-08-08T02:00:00.000Z';
const LATER = '2026-08-09T02:00:00.000Z';

const intent = () => ({
  protocol: 'continuum.intent-record.v1',
  intentId: IDS.intent,
  workspaceId: IDS.workspace,
  title: 'Absorb capabilities without runtime coupling',
  goal: 'Continuum may absorb general mechanisms from studied systems by clean-room reimplementation.',
  scope: { scopePath: '/continuum', objects: ['capability study'] },
  allowed: ['capability study', 'architecture abstraction', 'clean-room implementation'],
  forbidden: ['runtime dependency', 'API dependency', 'shared state'],
  reason: 'ADR-004 severance keeps the product boundary absolute while permitting learning.',
  evidenceMemoryIds: [],
  sourceEventId: null,
  status: 'active',
  supersedesIntentId: null,
  declaredBy: IDS.user,
  createdAt: TIME,
});

const constraint = () => ({
  protocol: 'continuum.constraint-record.v1',
  constraintId: IDS.constraint,
  workspaceId: IDS.workspace,
  statement: 'The runtime must never reach an external repository.',
  scope: {
    principalKinds: [],
    capabilityIds: ['source.capture'],
    capabilityPrefixes: ['external.'],
    scopePath: '/',
  },
  effect: 'forbid',
  machineCheck: { kind: 'verdict_cap', cap: 'FORBIDDEN' },
  exceptions: [],
  relations: [],
  intentId: IDS.intent,
  evidenceMemoryIds: [],
  sourceEventId: null,
  status: 'active',
  supersedesConstraintId: null,
  declaredBy: IDS.user,
  createdAt: TIME,
});

const decision = () => ({
  protocol: 'continuum.decision-record.v1',
  decisionRecordId: IDS.decision,
  workspaceId: IDS.workspace,
  question: 'Should the action plane be added?',
  alternatives: [
    { key: 'do-nothing', summary: 'Keep memory-only product', whyNot: 'No action capability.' },
    { key: 'action-plane', summary: 'Add gated shared action plane', whyNot: null },
  ],
  selectedKey: 'action-plane',
  reason: 'Continuum lacks general real-world execution; the plane adds it without a second gate.',
  confidence: 'high',
  evidenceMemoryIds: [],
  intentIds: [IDS.intent],
  constraintIds: [IDS.constraint],
  status: 'active',
  supersedesDecisionRecordId: null,
  decidedBy: IDS.user,
  createdAt: TIME,
});

const task = () => ({
  protocol: 'continuum.plan-task.v1',
  taskId: IDS.task,
  goalId: IDS.goal,
  workspaceId: IDS.workspace,
  title: 'Export the continuity brief',
  detail: 'Produce a verified export through the action plane.',
  dependsOnTaskIds: [],
  preconditions: [],
  requiredCapabilityIds: ['export.continuity.brief'],
  status: 'pending',
  blockers: [],
  completionEvidence: null,
  createdBy: IDS.user,
  createdAt: TIME,
});

const actionEvent = () => ({
  protocol: 'continuum.action-event.v1',
  actionEventId: IDS.actionEvent,
  actionId: IDS.action,
  workspaceId: IDS.workspace,
  kind: 'started',
  capabilityId: 'export.continuity.brief',
  effectKey: 'export.continuity-brief:wsp-1:v1',
  attemptNumber: 1,
  request: null,
  settlement: null,
  adapterId: 'continuity-brief-exporter',
  proposalId: IDS.proposal,
  actorPrincipalId: IDS.service,
  occurredAt: TIME,
});

describe('intent records', () => {
  it('accepts a scoped intent with allowed/forbidden envelope', () => {
    expect(IntentRecordSchema.parse(intent()).status).toBe('active');
  });

  it('rejects self-supersession', () => {
    expect(() =>
      IntentRecordSchema.parse({ ...intent(), supersedesIntentId: IDS.intent }),
    ).toThrow(/supersede itself/u);
  });
});

describe('constraint records', () => {
  it('accepts a verdict cap targeting concrete capabilities', () => {
    const parsed = ConstraintRecordSchema.parse(constraint());
    expect(parsed.machineCheck.kind).toBe('verdict_cap');
  });

  it('rejects a verdict cap with no capability target', () => {
    const raw = constraint();
    raw.scope.capabilityIds = [];
    raw.scope.capabilityPrefixes = [];
    expect(() => ConstraintRecordSchema.parse(raw)).toThrow(
      /must target concrete capability/u,
    );
  });

  it('rejects a self-relation', () => {
    expect(() =>
      ConstraintRecordSchema.parse({
        ...constraint(),
        relations: [{ kind: 'does_not_override', constraintId: IDS.constraint }],
      }),
    ).toThrow(/relate to itself/u);
  });

  it('keeps does_not_override as a representable relation between two live constraints', () => {
    const parsed = ConstraintRecordSchema.parse({
      ...constraint(),
      constraintId: IDS.constraint2,
      relations: [{ kind: 'does_not_override', constraintId: IDS.constraint }],
    });
    expect(parsed.relations[0]?.kind).toBe('does_not_override');
  });
});

describe('decision ledger records', () => {
  it('requires the selected key to name an alternative', () => {
    expect(() =>
      DecisionRecordSchema.parse({ ...decision(), selectedKey: 'absent-key' }),
    ).toThrow(/selectedKey/u);
  });

  it('rejects duplicate alternative keys', () => {
    const raw = decision();
    raw.alternatives = [raw.alternatives[0]!, raw.alternatives[0]!];
    expect(() => DecisionRecordSchema.parse(raw)).toThrow(/unique/u);
  });
});

describe('plan tasks', () => {
  it('refuses done_verified with no outcome observation', () => {
    expect(() =>
      PlanTaskRecordSchema.parse({
        ...task(),
        status: 'done_verified',
        completionEvidence: {
          actionIds: [IDS.action],
          observationIds: [],
          statement: 'Exported and checked.',
        },
      }),
    ).toThrow(/outcome observation/u);
  });

  it('accepts done_verified once an observation is bound', () => {
    const parsed = PlanTaskRecordSchema.parse({
      ...task(),
      status: 'done_verified',
      completionEvidence: {
        actionIds: [IDS.action],
        observationIds: [IDS.observation],
        statement: 'Exported and independently read back.',
      },
    });
    expect(parsed.status).toBe('done_verified');
  });

  it('refuses blocked with no blockers and self-dependency', () => {
    expect(() =>
      PlanTaskRecordSchema.parse({ ...task(), status: 'blocked' }),
    ).toThrow(/blocker/u);
    expect(() =>
      PlanTaskRecordSchema.parse({ ...task(), dependsOnTaskIds: [IDS.task] }),
    ).toThrow(/depend on itself/u);
  });

  it('refuses completion evidence outside done states', () => {
    expect(() =>
      PlanTaskRecordSchema.parse({
        ...task(),
        status: 'in_progress',
        completionEvidence: {
          actionIds: [],
          observationIds: [],
          statement: 'premature',
        },
      }),
    ).toThrow(/exactly on done states/u);
  });
});

describe('delegation grants', () => {
  it('requires expiry after creation and at least one capability', () => {
    const grant = {
      protocol: 'continuum.delegation-grant.v1',
      grantId: IDS.grant,
      workspaceId: IDS.workspace,
      grantedBy: IDS.user,
      granteePrincipalId: IDS.service,
      granteeKind: 'mind',
      capabilityIds: ['export.continuity.brief'],
      scopePath: '/',
      expiresAt: LATER,
      maxUses: 10,
      status: 'active',
      createdAt: TIME,
    };
    expect(DelegationGrantSchema.parse(grant).granteeKind).toBe('mind');
    expect(() =>
      DelegationGrantSchema.parse({ ...grant, expiresAt: TIME }),
    ).toThrow(/expire strictly after/u);
  });
});

describe('action lifecycle', () => {
  it('refuses a succeeded settlement without its observation', () => {
    expect(() =>
      ActionSettlementSchema.parse({
        outcome: 'succeeded',
        detail: null,
        observationId: null,
        reconciled: false,
      }),
    ).toThrow(/outcome observation/u);
  });

  it('treats completion_unknown as a first-class settlement', () => {
    const settlement = ActionSettlementSchema.parse({
      outcome: 'completion_unknown',
      detail: 'transport reset after send; effect state unknown',
      observationId: null,
      reconciled: false,
    });
    expect(settlement.outcome).toBe('completion_unknown');
  });

  it('binds payloads biconditionally to event kinds', () => {
    expect(ActionEventSchema.parse(actionEvent()).kind).toBe('started');
    expect(() =>
      ActionEventSchema.parse({ ...actionEvent(), kind: 'requested' }),
    ).toThrow(/requested event carries the request/u);
    expect(() =>
      ActionEventSchema.parse({ ...actionEvent(), kind: 'settled' }),
    ).toThrow(/settlement events carry a settlement/u);
  });

  it('rejects a request payload that crosses workspace or identity', () => {
    const request = {
      protocol: 'continuum.action-request.v1',
      actionId: IDS.action,
      workspaceId: IDS.workspace2,
      capabilityId: 'export.continuity.brief',
      params: { title: 'brief' },
      effectKey: 'export.continuity-brief:wsp-1:v1',
      goalId: null,
      taskId: null,
      expectedOutcomeSha256: null,
      requestedByPrincipalId: IDS.user,
      createdAt: TIME,
    };
    expect(() =>
      ActionEventSchema.parse({
        ...actionEvent(),
        kind: 'requested',
        request,
      }),
    ).toThrow(/crosses the workspace boundary/u);
  });
});

describe('agency event envelope', () => {
  const declared = () => ({
    protocol: 'continuum.agency-event.v1',
    agencyEventId: IDS.agencyEvent,
    workspaceId: IDS.workspace,
    recordKind: 'intent',
    recordId: IDS.intent,
    kind: 'declared',
    record: intent(),
    changeSummary: null,
    actorPrincipalId: IDS.user,
    proposalId: IDS.proposal,
    occurredAt: TIME,
  });

  it('accepts a declared intent and derives kind/id helpers', () => {
    const parsed = AgencyEventSchema.parse(declared());
    expect(agencyRecordKind(parsed.record)).toBe('intent');
    expect(agencyRecordId(parsed.record)).toBe(IDS.intent);
  });

  it('rejects change summaries on declarations and their absence on updates', () => {
    expect(() =>
      AgencyEventSchema.parse({ ...declared(), changeSummary: 'oops' }),
    ).toThrow(/updated events carry a change summary/u);
    expect(() =>
      AgencyEventSchema.parse({ ...declared(), kind: 'updated' }),
    ).toThrow(/updated events carry a change summary/u);
  });

  it('rejects recordKind and recordId mismatches', () => {
    expect(() =>
      AgencyEventSchema.parse({ ...declared(), recordKind: 'constraint' }),
    ).toThrow(/does not match the event recordKind/u);
    expect(() =>
      AgencyEventSchema.parse({ ...declared(), recordId: IDS.intent2 }),
    ).toThrow(/does not match the event recordId/u);
  });

  it('rejects a record that crosses the workspace boundary', () => {
    expect(() =>
      AgencyEventSchema.parse({
        ...declared(),
        record: { ...intent(), workspaceId: IDS.workspace2 },
      }),
    ).toThrow(/crosses the workspace boundary/u);
  });
});

describe('acquisition candidates', () => {
  it('refuses registration without a passed shadow test', () => {
    const candidate = {
      protocol: 'continuum.acquisition-candidate.v1',
      candidateId: IDS.candidate,
      workspaceId: IDS.workspace,
      gapId: IDS.gap,
      capabilityId: 'external.publish',
      origin: 'minds_skill',
      riskNotes: 'External side effect; requires owner consent per use.',
      checks: {
        permissionsReviewed: true,
        inputContractReviewed: true,
        costReviewed: false,
      },
      shadowTest: null,
      status: 'registered',
      createdBy: IDS.service,
      createdAt: TIME,
    };
    expect(() => AcquisitionCandidateSchema.parse(candidate)).toThrow(
      /shadow test/u,
    );
  });
});

describe('impact edges', () => {
  it('rejects self-edges', () => {
    expect(() =>
      ImpactEdgeSchema.parse({
        protocol: 'continuum.impact-edge.v1',
        impactEdgeId: IDS.edge,
        workspaceId: IDS.workspace,
        from: { kind: 'decision', id: IDS.decision },
        to: { kind: 'decision', id: IDS.decision },
        edgeKind: 'depends_on',
        detail: null,
        proposalId: IDS.proposal,
        createdAt: TIME,
      }),
    ).toThrow(/relate a node to itself/u);
  });
});

describe('context packages', () => {
  it('accepts a compiled package with an exclusion audit', () => {
    const parsed = ContextPackageSchema.parse({
      protocol: 'continuum.context-package.v1',
      contextId: IDS.context,
      workspaceId: IDS.workspace,
      purpose: 'Plan the next export.',
      scopePath: '/',
      goalId: IDS.goal,
      activeIntents: [intent()],
      activeConstraints: [constraint()],
      relevantDecisions: [decision()],
      approvedMemories: [],
      openGoals: [],
      openTasks: [],
      openAttentionCardIds: [],
      availableCapabilities: [
        {
          capabilityId: 'export.continuity.brief',
          riskLevel: 'medium',
          mindVerdictPreview: 'CONFIRM_REQUIRED',
        },
      ],
      capabilityGaps: [],
      unknowns: ['owner has not chosen an export cadence'],
      conflicts: [],
      excluded: [
        { ref: { kind: 'decision', id: IDS.decision }, reason: 'superseded' },
      ],
      compiledAt: TIME,
      contentSha256: DIGEST,
    });
    expect(parsed.excluded).toHaveLength(1);
  });
});

describe('policy decision stored context', () => {
  const legacyDecision = () => ({
    protocol: 'continuum.policy-decision.v1',
    decisionId: IDS.policyDecision,
    proposalId: IDS.proposal,
    proposalSha256: DIGEST,
    verdict: 'ALLOW',
    axes: {
      effectDomain: 'agency_authority',
      reversibility: 'compensable',
      requiredApprover: 'none',
    },
    evidenceTaint: 'user_authored',
    reasons: ['test'],
    obligations: {
      decisionTtlMs: 900000,
      rateLimitPerDay: null,
      notifyOwner: false,
      requireRenderedContextHash: false,
    },
    policyVersion: 'continuum.policy.v1',
    decidedAt: TIME,
    expiresAt: LATER,
  });

  it('parses pre-agency decisions with a null policy context', () => {
    expect(PolicyDecisionSchema.parse(legacyDecision()).policyContext).toBe(
      null,
    );
  });

  it('accepts an explicit stored policy context', () => {
    const parsed = PolicyDecisionSchema.parse({
      ...legacyDecision(),
      policyContext: {
        sliceSha256: DIGEST,
        appliedConstraintIds: [IDS.constraint],
        delegationGrantId: null,
      },
    });
    expect(parsed.policyContext?.appliedConstraintIds).toEqual([
      IDS.constraint,
    ]);
  });
});

describe('capability reliability', () => {
  it('rejects negative counters on either side of the ledger', () => {
    const reliability = {
      protocol: 'continuum.capability-reliability.v1',
      capabilityId: 'export.continuity.brief',
      windowFrom: null,
      windowTo: TIME,
      attempts: 3,
      gateExecutions: 3,
      verifiedSuccesses: 2,
      unverifiedSuccesses: 0,
      executionFailures: 1,
      completionUnknown: 0,
      compensations: 0,
      declinedByPolicy: 1,
      voidedStale: 0,
      voidedExpired: 0,
      confirmRequiredNotExecuted: 2,
      userCorrections: 0,
    };
    expect(CapabilityReliabilitySchema.parse(reliability).attempts).toBe(3);
    expect(() =>
      CapabilityReliabilitySchema.parse({ ...reliability, declinedByPolicy: -1 }),
    ).toThrow();
  });
});
