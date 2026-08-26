import type { MemoryRecord } from '@continuum/contracts';
import { describe, expect, it } from 'vitest';

import {
  deriveCreatorCards,
  type CreatorCardSimulationInput,
  type CreatorCardTaskInput,
} from '../src/creator-cards.js';

const WORKSPACE = 'wsp_00000000-0000-4000-8000-000000000001';
const id = (prefix: string, n: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const openTask = (
  n: number,
  subject: string,
  scopePath: string,
  createdAt = '2026-08-20T00:00:00.000Z',
): MemoryRecord => ({
  protocol: 'continuum.memory-record.v1',
  memoryId: id('mem', n),
  workspaceId: WORKSPACE,
  type: 'commitment',
  status: 'active',
  subject,
  canonicalClaim: `任务：${subject}`,
  conflictKey: subject,
  scopePath,
  epistemicMode: 'human_approved',
  validFrom: createdAt,
  supersedes: [],
  version: 1,
  createdAt,
  updatedAt: createdAt,
});

const LINKEDIN = openTask(
  1,
  'open-task:linkedin_post',
  '/creator/demo/tasks/linkedin_post',
  '2026-08-20T00:00:00.000Z',
);
const X_THREAD = openTask(
  2,
  'open-task:x_thread:after=linkedin_post',
  '/creator/demo/tasks/x_thread',
  '2026-08-20T00:00:01.000Z',
);

const task = (
  n: number,
  scopePath: string,
  actionState: string,
  resultRef: CreatorCardTaskInput['resultRef'] = null,
): CreatorCardTaskInput => ({
  actionId: id('acn', n),
  taskVariant: 'creation.continue_work',
  actionState,
  scopePath,
  resultRef,
});

const simulation = (
  n: number,
  scopePath: string,
  provider = 'mind',
  createdAt = '2026-08-20T01:00:00.000Z',
): CreatorCardSimulationInput => ({
  simulationId: id('sim', n),
  scopePath,
  provider,
  requestId: id('req', n),
  createdAt,
});

describe('creator card derivation (AFU as a derived view)', () => {
  it('starts with the dependency waiting and the independent card ready', () => {
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [],
      simulations: [],
    });
    expect(cards.map(({ platform, state }) => [platform, state])).toEqual([
      ['linkedin_post', 'ready'],
      ['x_thread', 'waiting_on'],
    ]);
    expect(cards[1]?.advancedBy).toBeNull();
  });

  it('marks a card running while its unsettled task is in flight and never flips the dependent', () => {
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [task(10, LINKEDIN.scopePath, 'completion_unknown')],
      simulations: [],
    });
    expect(cards[0]?.state).toBe('running');
    // No settlement -> no flip: an in-flight task is not a settlement, so
    // the dependent card must keep waiting.
    expect(cards[1]?.state).toBe('waiting_on');
  });

  it('a failed task without a settlement record is not a settlement: ready again, nothing flips', () => {
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [task(10, LINKEDIN.scopePath, 'settled_failed')],
      simulations: [],
    });
    expect(cards[0]?.state).toBe('ready');
    expect(cards[1]?.state).toBe('waiting_on');
  });

  it('flips the dependent card to ready on settlement with zero human input and records provenance', () => {
    const settled = simulation(30, LINKEDIN.scopePath, 'mind');
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [task(10, LINKEDIN.scopePath, 'settled_succeeded')],
      simulations: [settled],
    });
    expect(cards[0]?.state).toBe('settled');
    expect(cards[0]?.settlement?.simulationId).toBe(settled.simulationId);
    expect(cards[1]?.state).toBe('ready');
    expect(cards[1]?.advancedBy).toEqual({
      simulationId: settled.simulationId,
      provider: 'mind',
      settledAt: settled.createdAt,
    });
  });

  it('a labeled stub settlement advances the flow identically and stays labeled in provenance', () => {
    const settled = simulation(31, LINKEDIN.scopePath, 'stub');
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [],
      simulations: [settled],
    });
    expect(cards[0]?.state).toBe('settled');
    expect(cards[0]?.settlement?.provider).toBe('stub');
    expect(cards[1]?.state).toBe('ready');
    expect(cards[1]?.advancedBy?.provider).toBe('stub');
  });

  it('keeps single-settlement historical behavior byte-identical', () => {
    const settled = simulation(31, LINKEDIN.scopePath, 'stub');
    const withoutTaskLink = deriveCreatorCards({
      openTaskMemories: [LINKEDIN],
      tasks: [],
      simulations: [settled],
    });
    const withTaskLink = deriveCreatorCards({
      openTaskMemories: [LINKEDIN],
      tasks: [
        task(12, LINKEDIN.scopePath, 'settled_succeeded', {
          kind: 'simulation',
          id: settled.simulationId,
        }),
      ],
      simulations: [settled],
    });
    expect(withTaskLink[0]?.settlement).toEqual(withoutTaskLink[0]?.settlement);
  });

  it('uses the newest successful task-linked settlement instead of an unlinked orphan', () => {
    const first = simulation(
      40,
      LINKEDIN.scopePath,
      'mind',
      '2026-08-20T01:00:00.000Z',
    );
    const linked = simulation(
      41,
      LINKEDIN.scopePath,
      'mind',
      '2026-08-20T02:00:00.000Z',
    );
    const orphan = simulation(
      42,
      LINKEDIN.scopePath,
      'stub',
      '2026-08-20T03:00:00.000Z',
    );
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN],
      tasks: [
        task(20, LINKEDIN.scopePath, 'settled_succeeded', {
          kind: 'simulation',
          id: first.simulationId,
        }),
        task(21, LINKEDIN.scopePath, 'settled_succeeded', {
          kind: 'simulation',
          id: linked.simulationId,
        }),
      ],
      simulations: [orphan, first, linked],
    });
    expect(cards[0]?.settlement?.simulationId).toBe(linked.simulationId);
  });

  it('falls back to the latest successful scope settlement with deterministic ties', () => {
    const older = simulation(
      50,
      LINKEDIN.scopePath,
      'mind',
      '2026-08-20T01:00:00.000Z',
    );
    const tieA = simulation(
      51,
      LINKEDIN.scopePath,
      'mind',
      '2026-08-20T02:00:00.000Z',
    );
    const tieB = simulation(
      52,
      LINKEDIN.scopePath,
      'stub',
      '2026-08-20T02:00:00.000Z',
    );
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN],
      tasks: [],
      simulations: [tieA, older, tieB],
    });
    expect(cards[0]?.settlement?.simulationId).toBe(tieB.simulationId);
  });

  it('is idempotent across recomputation: the same authority derives byte-identical cards', () => {
    const inputs = {
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [task(11, X_THREAD.scopePath, 'started')],
      simulations: [simulation(30, LINKEDIN.scopePath, 'mind')],
    };
    const first = deriveCreatorCards(inputs);
    const second = deriveCreatorCards(inputs);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    // Exactly one card per open task, regardless of how many tasks exist.
    expect(first).toHaveLength(2);
    expect(first[1]?.state).toBe('running');
  });

  it('ignores memories that are not open-task commitments and inputs at other scopes', () => {
    const style: MemoryRecord = {
      ...openTask(3, 'voice.style', '/creator/demo'),
      type: 'preference',
    };
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, style],
      tasks: [
        {
          ...task(12, LINKEDIN.scopePath, 'settled_succeeded'),
          taskVariant: 'conversation.grounded_recall',
        },
      ],
      simulations: [simulation(33, '/somewhere/else/tasks/linkedin_post')],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]?.state).toBe('ready');
  });
});
