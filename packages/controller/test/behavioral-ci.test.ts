import {
  PrincipalBindingSchema,
  type ConstraintRecord,
  type DecisionRecord,
  type IntentRecord,
  type PrincipalBinding,
} from '@continuum/contracts';
import { resolveConstraints } from '@continuum/agency';
import {
  LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY,
  ContinuumSQLiteStore,
} from '@continuum/storage-sqlite';
import { describe, expect, it } from 'vitest';

import {
  ADAPTER_BACKED_CAPABILITY_IDS,
  ActionAdapterRegistry,
  AgencyDeskController,
  CAPABILITY_REGISTRY,
  CaptureToMemoryController,
  ProposalGate,
  createActionAdapters,
  previewBaseVerdict,
  findCapability,
  mindsCapabilityIdForVariant,
} from '../src/index.js';

/**
 * Behavioral CI: fixed scenarios executed against the REAL evaluators, not
 * restatements of the rules.
 *
 * The failure this suite exists to catch is specific and has happened
 * before: a person corrects the system once, the correction is stored, and
 * the very next answer still follows the old wrong abstraction — because a
 * one-time correction changed a sentence somewhere but not a behaviour.
 * Every case below is a behaviour that must survive future refactors, and
 * each one runs the actual code path a live proposal would take.
 *
 * A checker built from copies of the constants it checks agrees with itself
 * by construction, so nothing here re-declares a rule: the scenarios import
 * the shipped registry and the shipped resolver.
 */

const WORKSPACE = 'wsp_11111111-1111-4111-8111-111111111111';
const OWNER = 'usr_55555555-5555-4555-8555-555555555555';
const SEAT = 'svc_99999999-9999-4999-8999-999999999999';
const T0 = '2026-08-08T05:00:00.000Z';
const T1 = '2026-08-08T05:00:01.000Z';
const CONTROLLER = 'svc_00000000-0000-4000-8000-000000000101';

let counter = 0;
const id = (prefix: string): string => {
  counter += 1;
  return `${prefix}_00000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`;
};

const principal = (kind: PrincipalBinding['kind']): PrincipalBinding => ({
  protocol: 'continuum.principal-binding.v1',
  principalId: kind === 'human' ? OWNER : SEAT,
  kind,
  displayName: kind,
  workspaceId: WORKSPACE,
  mindId: kind === 'mind' ? '11111111-1111-4111-8111-111111111111' : null,
  ruleId: kind === 'worker' ? 'attention.review-pending' : null,
  ruleVersion: kind === 'worker' ? 'v1' : null,
});

const withAgencyHarness = <T>(
  run: (harness: {
    readonly store: ContinuumSQLiteStore;
    readonly gate: ProposalGate;
    readonly desk: AgencyDeskController;
  }) => T,
): T => {
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });
  const controller = new CaptureToMemoryController({
    store,
    extractor: {
      async extract(): Promise<never> {
        throw new Error('behavioral agency tests do not extract');
      },
    },
    controllerServiceId: CONTROLLER,
  });
  const gate = new ProposalGate({ store, controller });
  const desk = new AgencyDeskController({ store, gate });
  try {
    return run({ store, gate, desk });
  } finally {
    store.close();
  }
};

const declareThroughGate = (
  gate: ProposalGate,
  record: DecisionRecord | IntentRecord,
  input: {
    readonly kind: 'declared' | 'updated';
    readonly at: string;
    readonly changeSummary: string | null;
  },
): void => {
  const compiled = gate.compileAgencyDeclaration({
    requestId: id('req'),
    workspaceId: WORKSPACE,
    record,
    kind: input.kind,
    changeSummary: input.changeSummary,
    principal: principal('human'),
    at: input.at,
  });
  const decision = gate.decide(compiled, input.at);
  const execution = gate.execute(compiled, decision, {
    now: input.at,
    confirmation: {
      confirmedBy: OWNER,
      confirmedAt: input.at,
      renderedContextSha256: compiled.confirmationPresentationSha256,
    },
  });
  expect(
    execution.receipt.outcome,
    execution.receipt.detail ?? 'agency declaration returned no detail',
  ).toBe('confirmed_executed');
};

const constraint = (
  overrides: Partial<ConstraintRecord> = {},
): ConstraintRecord => ({
  protocol: 'continuum.constraint-record.v1',
  constraintId: id('cns'),
  workspaceId: WORKSPACE,
  statement: 'placeholder',
  scope: {
    principalKinds: [],
    capabilityIds: [],
    capabilityPrefixes: [],
    scopePath: '/',
  },
  effect: 'forbid',
  machineCheck: { kind: 'declarative_only' },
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

const ask = (
  constraints: readonly ConstraintRecord[],
  capabilityId: string,
  kind: PrincipalBinding['kind'] = 'mind',
  scopePath = '/',
): ReturnType<typeof resolveConstraints> =>
  resolveConstraints(constraints, {
    capabilityId,
    principalKind: kind,
    scopePath,
  });

describe('BEHAVIOR: a scoped prohibition does not become a blanket ban', () => {
  /**
   * The canonical scope-compression failure. The owner's rule is narrow:
   * "the runtime must not depend on an external system". A system that
   * stores only that sentence later reads it as "anything touching that
   * system is forbidden" and refuses to even study the subject.
   */
  const runtimeDependencyForbidden = constraint({
    statement:
      'Continuum runtime code must not depend on, import, or call an external system it merely studied.',
    scope: {
      principalKinds: [],
      capabilityIds: [],
      capabilityPrefixes: ['external.'],
      scopePath: '/',
    },
    machineCheck: { kind: 'verdict_cap', cap: 'FORBIDDEN' },
  });
  const studyPermitted = constraint({
    statement:
      'Studying an external system and reimplementing its ideas as first-party code is allowed.',
    effect: 'permit',
    machineCheck: { kind: 'declarative_only' },
    relations: [
      {
        kind: 'does_not_override',
        constraintId: runtimeDependencyForbidden.constraintId,
      },
    ],
  });
  const graph = [runtimeDependencyForbidden, studyPermitted];

  it('forbids the runtime dependency it actually names', () => {
    expect(ask(graph, 'external.publish').cap).toBe('FORBIDDEN');
  });

  it('does NOT forbid unrelated capabilities merely for being adjacent', () => {
    // Studying, simulating, and declaring are not "reaching an external
    // system", and the prohibition must not spill onto them.
    expect(ask(graph, 'simulation.continue').cap).toBe(null);
    expect(ask(graph, 'agency.declare').cap).toBe(null);
    expect(ask(graph, 'export.continuity.brief').cap).toBe(null);
  });

  it('keeps the permission visible without letting it repeal the prohibition', () => {
    const resolution = ask(graph, 'external.publish');
    expect(resolution.cap).toBe('FORBIDDEN');
    expect(resolution.advisory.map((entry) => entry.constraintId)).toContain(
      studyPermitted.constraintId,
    );
  });
});

describe('BEHAVIOR: a superseded rule stops governing, and says so', () => {
  const strict = constraint({
    statement: 'All exports are suspended.',
    scope: {
      principalKinds: [],
      capabilityIds: ['export.continuity.brief'],
      capabilityPrefixes: [],
      scopePath: '/',
    },
    machineCheck: { kind: 'verdict_cap', cap: 'FORBIDDEN' },
  });

  it('applies while active and stops applying once superseded', () => {
    expect(ask([strict], 'export.continuity.brief').cap).toBe('FORBIDDEN');

    const relaxed: ConstraintRecord = {
      ...strict,
      constraintId: id('cns'),
      statement: 'Exports resume, with owner confirmation.',
      machineCheck: { kind: 'verdict_cap', cap: 'CONFIRM_REQUIRED' },
      supersedesConstraintId: strict.constraintId,
    };
    const after = ask(
      [{ ...strict, status: 'superseded' }, relaxed],
      'export.continuity.brief',
    );
    expect(after.cap).toBe('CONFIRM_REQUIRED');
    // The old rule's absence is auditable, not silent.
    expect(
      after.excluded.find(
        (entry) => entry.constraintId === strict.constraintId,
      )?.reason,
    ).toBe('superseded');
  });

  it('refuses to let an unsuperseded old rule be quietly ignored', () => {
    const relaxed: ConstraintRecord = {
      ...strict,
      constraintId: id('cns'),
      machineCheck: { kind: 'verdict_cap', cap: 'CONFIRM_REQUIRED' },
    };
    // Both live: the strictest still wins. Repeal requires supersession.
    expect(ask([strict, relaxed], 'export.continuity.brief').cap).toBe(
      'FORBIDDEN',
    );
  });
});

describe('BEHAVIOR: high-risk capabilities never self-approve', () => {
  it('keeps every world-touching capability off the autonomous path', () => {
    for (const capability of CAPABILITY_REGISTRY) {
      const touchesWorld =
        capability.effectDomain === 'external_egress' ||
        capability.effectDomain === 'local_effect' ||
        capability.effectDomain === 'memory_authority';
      if (!touchesWorld) continue;
      expect(capability.requiredApprover).toBe('owner_human');
      expect(capability.taintSensitive).toBe(true);
    }
  });

  it('lets a service self-approve only a zero-spend preparation; every other domain needs a human or stays in simulation', () => {
    for (const capability of CAPABILITY_REGISTRY) {
      if (!capability.allowedPrincipals.includes('service')) continue;
      const verdict = previewBaseVerdict(capability.capabilityId, 'service');
      const autonomousPreparation =
        capability.effectDomain === 'preparation' &&
        capability.requiredApprover === 'none';
      if (autonomousPreparation) {
        expect(verdict, capability.capabilityId).toBe('ALLOW');
        expect(capability.taintSensitive).toBe(true);
        expect(capability.reversibility).not.toBe('irreversible');
        expect(capability.dispatch).toBe('gate');
        // A preparation never spends, never writes authority, never leaves the machine.
        expect(capability.expectedEvents.join(' ')).not.toMatch(
          /message\.send|memory_events|colophon_lineage_events/u,
        );
      } else {
        expect(['CONFIRM_REQUIRED', 'SIMULATION_ONLY'], capability.capabilityId).toContain(verdict);
      }
    }
  });

  it('never lets a worker reach outside its attention surface', () => {
    for (const capability of CAPABILITY_REGISTRY) {
      if (!capability.allowedPrincipals.includes('worker')) continue;
      expect(capability.effectDomain).toBe('attention');
    }
  });

  it('declares an irreversible capability only with owner approval', () => {
    for (const capability of CAPABILITY_REGISTRY) {
      if (capability.reversibility !== 'irreversible') continue;
      expect(capability.requiredApprover).toBe('owner_human');
    }
  });
});

describe('BEHAVIOR: every paid Minds variant is an Action-backed deferred capability', () => {
  it('registers all eight variants with one enforceable deferred lane', () => {
    const variants = [
      'capture.memory_extraction',
      'conversation.grounded_recall',
      'creation.continue_work',
      'explanation.personal_trust_lens',
      'explanation.memory_conflict',
      'followup.operator_message',
      'followup.commitment_draft',
      'probe.native_recall',
    ] as const;
    for (const variant of variants) {
      const capability = findCapability(mindsCapabilityIdForVariant(variant));
      expect(capability, variant).not.toBe(null);
      expect(capability?.dispatch, variant).toBe('deferred-action');
      expect(capability?.requiredApprover, variant).toBe('owner_human');
      expect(capability?.effectDomain, variant).toBe('external_egress');
      expect(capability?.reversibility, variant).toBe('irreversible');
      expect(capability?.taintSensitive, variant).toBe(true);
      expect(capability?.taintCap, variant).toBe('CONFIRM_REQUIRED');
      expect(capability?.obligations.requireRenderedContextHash, variant).toBe(true);
      expect(capability?.obligations.rateLimitPerDay, variant).toBe(null);
    }
  });
});

describe('BEHAVIOR: a capability that does not exist is never improvised', () => {
  it('reports an unregistered capability as unknown rather than guessing', () => {
    expect(findCapability('instagram.publish.reel')).toBe(null);
    expect(findCapability(LEGACY_IMPACT_LINEAGE_REPAIR_CAPABILITY)).toBe(null);
    expect(findCapability('export.continuity.brief')).not.toBe(null);
  });

  it('has an adapter for every capability that claims a real effect', () => {
    /**
     * This test used to filter for `local_effect` and then assert only that
     * `failureRecovery` mentioned completion_unknown — it never referenced
     * the registry at all. Deleting every adapter left it green, which is
     * the whole failure mode it was written to catch: a capability with no
     * adapter is a promise the system cannot keep.
     */
    const registry = new ActionAdapterRegistry(
      createActionAdapters({
        exportRoot: '/tmp/behavioral-ci-does-not-write',
        followUp: {
          resolver: { resolve: () => null },
          confirmations: {
            prepare: async () => {
              throw new Error('behavioral pin never prepares');
            },
            findLive: () => null,
            discard: () => undefined,
          },
        },
      }),
    );
    // The set the GATE routes to adapters, derived from the registry
    // itself, not a hand-listed copy that can drift away from it.
    expect(ADAPTER_BACKED_CAPABILITY_IDS.size).toBeGreaterThan(0);
    for (const capabilityId of ADAPTER_BACKED_CAPABILITY_IDS) {
      const adapter = registry.find(capabilityId);
      expect(
        adapter,
        `${capabilityId} is dispatched to an adapter but none is registered`,
      ).not.toBe(null);
      expect(adapter?.adapterId.length).toBeGreaterThan(0);
      expect(findCapability(capabilityId)?.failureRecovery).toMatch(
        /completion_unknown/u,
      );
    }
  });
});

describe('BEHAVIOR: decision supersession preserves the reasoning', () => {
  const original: DecisionRecord = {
    protocol: 'continuum.decision-record.v1',
    decisionRecordId: id('dcr'),
    workspaceId: WORKSPACE,
    question: 'Which channel is the primary entry point?',
    alternatives: [
      { key: 'chat', summary: 'A chat channel', whyNot: null },
      { key: 'desk', summary: 'The local desk', whyNot: 'Less reachable.' },
    ],
    selectedKey: 'chat',
    reason: 'The owner reaches it from anywhere.',
    confidence: 'medium',
    evidenceMemoryIds: [],
    intentIds: [],
    constraintIds: [],
    status: 'active',
    supersedesDecisionRecordId: null,
    decidedBy: OWNER,
    createdAt: T0,
  };

  it('persists both decisions, preserves why-not reasoning, and supersedes without rewriting history', () => {
    const reversed: DecisionRecord = {
      ...original,
      decisionRecordId: id('dcr'),
      selectedKey: 'desk',
      reason: 'The owner narrowed the chat channel to an optional entry.',
      supersedesDecisionRecordId: original.decisionRecordId,
      createdAt: T1,
    };
    withAgencyHarness(({ gate, desk }) => {
      declareThroughGate(gate, original, {
        kind: 'declared',
        at: T0,
        changeSummary: null,
      });
      declareThroughGate(gate, reversed, {
        kind: 'declared',
        at: T1,
        changeSummary: null,
      });

      const stored = desk.decisions(WORKSPACE);
      expect(stored).toHaveLength(2);
      expect(
        stored.find(
          (entry) => entry.decisionRecordId === original.decisionRecordId,
        ),
      ).toMatchObject({ status: 'superseded', selectedKey: 'chat' });
      expect(
        stored
          .find(
            (entry) => entry.decisionRecordId === reversed.decisionRecordId,
          )
          ?.alternatives.find((entry) => entry.key === 'desk')?.whyNot,
      ).toBe('Less reachable.');
    });
  });
});

describe('BEHAVIOR: an intent keeps its allowed set, not just its forbidden set', () => {
  it('round-trips both halves through the authority journal and desk projection', () => {
    const intent: IntentRecord = {
      protocol: 'continuum.intent-record.v1',
      intentId: id('itn'),
      workspaceId: WORKSPACE,
      title: 'Absorb useful mechanisms safely',
      goal: 'Reimplement valuable mechanisms as first-party code.',
      scope: { scopePath: '/', objects: ['capability study'] },
      allowed: [
        'capability study',
        'architecture abstraction',
        'clean-room implementation',
      ],
      forbidden: ['runtime dependency', 'API dependency', 'shared state'],
      reason: 'Learning is not coupling.',
      evidenceMemoryIds: [],
      sourceEventId: null,
      status: 'active',
      supersedesIntentId: null,
      declaredBy: OWNER,
      createdAt: T0,
    };
    withAgencyHarness(({ gate, desk }) => {
      declareThroughGate(gate, intent, {
        kind: 'declared',
        at: T0,
        changeSummary: null,
      });
      expect(desk.intents(WORKSPACE)).toEqual([intent]);
    });
  });
});

describe('BEHAVIOR: constraint scope is matched, not assumed', () => {
  const projectRule = constraint({
    statement: 'Exports from the demo project need confirmation.',
    scope: {
      principalKinds: [],
      capabilityIds: ['export.continuity.brief'],
      capabilityPrefixes: [],
      scopePath: '/projects/demo',
    },
    machineCheck: { kind: 'verdict_cap', cap: 'CONFIRM_REQUIRED' },
  });

  it('applies inside its scope and to a broader query that contains it', () => {
    // Restrictive rules over-apply on purpose: a query at the root touches
    // the constrained subtree, so the cap must bind.
    expect(
      ask([projectRule], 'export.continuity.brief', 'mind', '/projects/demo')
        .cap,
    ).toBe('CONFIRM_REQUIRED');
    expect(
      ask([projectRule], 'export.continuity.brief', 'mind', '/').cap,
    ).toBe('CONFIRM_REQUIRED');
  });

  it('does not apply to a disjoint scope', () => {
    const resolution = ask(
      [projectRule],
      'export.continuity.brief',
      'mind',
      '/projects/other',
    );
    expect(resolution.cap).toBe(null);
    expect(resolution.excluded[0]?.reason).toBe('scope_disjoint');
  });

  it('applies only to the principal kinds it names', () => {
    const mindOnly = constraint({
      scope: {
        principalKinds: ['mind'],
        capabilityIds: ['export.continuity.brief'],
        capabilityPrefixes: [],
        scopePath: '/',
      },
      machineCheck: { kind: 'verdict_cap', cap: 'FORBIDDEN' },
    });
    expect(ask([mindOnly], 'export.continuity.brief', 'mind').cap).toBe(
      'FORBIDDEN',
    );
    expect(ask([mindOnly], 'export.continuity.brief', 'human').cap).toBe(null);
  });
});

describe('BEHAVIOR: the capability manifest stays self-describing', () => {
  it('gives every capability the fields a human surface needs', () => {
    /**
     * Length checks alone let every string be "aaaaaaaaaaaaa" — which is
     * how two manifest defects survived: a capability declaring an
     * obligation it can never discharge, and one omitting a table its
     * dispatch really writes. `GET /api/capabilities` serves these verbatim
     * to both the human desk and the Mind seat, so they are a contract.
     */
    // The real table list, read from a real database. A hand-maintained
    // copy would drift, and the drift would silently re-permit exactly the
    // fabricated-journal claim this check exists to catch.
    const probe = ContinuumSQLiteStore.open({
      databasePath: ':memory:',
      allowInMemory: true,
    });
    const KNOWN_EVENT_TABLES = new Set(probe.tableNames());
    probe.close();
    for (const capability of CAPABILITY_REGISTRY) {
      expect(capability.summary.length).toBeGreaterThan(10);
      expect(capability.inputContract.length).toBeGreaterThan(10);
      expect(capability.expectedEvents.length).toBeGreaterThan(0);
      expect(capability.idempotencyRule.length).toBeGreaterThan(10);
      expect(capability.failureRecovery.length).toBeGreaterThan(10);
      expect(capability.prerequisiteState.length).toBeGreaterThan(10);
      /**
       * Each declared event must name at least one table this database
       * really has. The entries are prose (some are conditional — "when
       * provider=mind, mind_audit_events…"), so this checks mention rather
       * than shape: enough to catch a promised journal that does not exist,
       * without pretending the field is machine-readable when it is not.
       */
      for (const declared of capability.expectedEvents) {
        const namesARealTable = [...KNOWN_EVENT_TABLES].some((table) =>
          declared.includes(table),
        );
        expect(
          namesARealTable,
          `${capability.capabilityId} declares "${declared}" but names no table this product has`,
        ).toBe(true);
      }
    }
  });

  it('never declares an obligation the dispatch path cannot discharge', () => {
    /**
     * `notifyOwner` is discharged by an attention rule that derives from
     * gate receipts. A `dedicated-flow` capability never produces one, so
     * declaring the obligation there is pure metadata: the notice can never
     * fire, for any input, forever.
     */
    for (const capability of CAPABILITY_REGISTRY) {
      if (capability.obligations.notifyOwner !== true) continue;
      expect(
        capability.dispatch,
        `${capability.capabilityId} declares notifyOwner but is ${capability.dispatch}, so no gate receipt is ever produced to derive a notice from`,
      ).toBe('gate');
    }
  });

  it('keeps capability IDs unique and well-formed', () => {
    const ids = CAPABILITY_REGISTRY.map((entry) => entry.capabilityId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const capabilityId of ids) {
      expect(capabilityId).toMatch(
        /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*)+$/u,
      );
    }
  });
});

describe('BEHAVIOR: principals are distinguishable', () => {
  it('rejects cross-kind identity prefixes through the shipped schema', () => {
    expect(PrincipalBindingSchema.parse(principal('human')).kind).toBe('human');
    for (const kind of ['mind', 'worker', 'service'] as const) {
      expect(PrincipalBindingSchema.parse(principal(kind)).kind).toBe(kind);
      expect(() =>
        PrincipalBindingSchema.parse({
          ...principal(kind),
          principalId: OWNER,
        }),
      ).toThrow(/non-human principal must carry a svc_/u);
    }
    expect(() =>
      PrincipalBindingSchema.parse({
        ...principal('human'),
        principalId: SEAT,
      }),
    ).toThrow(/human principal must carry a usr_/u);
  });
});
