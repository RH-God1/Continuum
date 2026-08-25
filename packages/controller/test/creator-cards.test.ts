import type { MemoryRecord } from '@continuum/contracts';
import { describe, expect, it } from 'vitest';

import {
  deriveCreatorCards,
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
  settledAt: string | null = null,
): CreatorCardTaskInput => ({
  actionId: id('acn', n),
  taskVariant: 'creation.continue_work',
  actionState,
  scopePath,
  settledAt,
  resultRef:
    actionState === 'settled_succeeded'
      ? { kind: 'simulation', id: id('sim', n) }
      : null,
});

describe('creator card derivation (AFU as a derived view)', () => {
  it('starts with the dependency waiting and the independent card ready', () => {
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [],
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
    });
    expect(cards[0]?.state).toBe('running');
    // No settlement -> no flip: an in-flight or even failed task is not a
    // settlement, so the dependent card must keep waiting.
    expect(cards[1]?.state).toBe('waiting_on');
  });

  it('a failed settlement is not a settlement: the card returns to ready and nothing flips', () => {
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [task(10, LINKEDIN.scopePath, 'settled_failed')],
    });
    expect(cards[0]?.state).toBe('ready');
    expect(cards[1]?.state).toBe('waiting_on');
  });

  it('flips the dependent card to ready on settlement with zero human input and records provenance', () => {
    const settlement = task(
      10,
      LINKEDIN.scopePath,
      'settled_succeeded',
      '2026-08-20T01:00:00.000Z',
    );
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [settlement],
    });
    expect(cards[0]?.state).toBe('settled');
    expect(cards[0]?.latestTask?.resultRef?.kind).toBe('simulation');
    expect(cards[1]?.state).toBe('ready');
    expect(cards[1]?.advancedBy).toEqual({
      actionId: settlement.actionId,
      settledAt: '2026-08-20T01:00:00.000Z',
    });
  });

  it('is idempotent across recomputation: the same authority derives byte-identical cards', () => {
    const inputs = {
      openTaskMemories: [LINKEDIN, X_THREAD],
      tasks: [
        task(10, LINKEDIN.scopePath, 'settled_succeeded', '2026-08-20T01:00:00.000Z'),
        task(11, X_THREAD.scopePath, 'started'),
      ],
    };
    const first = deriveCreatorCards(inputs);
    const second = deriveCreatorCards(inputs);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    // Exactly one card per open task, regardless of how many tasks exist.
    expect(first).toHaveLength(2);
  });

  it('ignores memories that are not open-task commitments and tasks of other variants or scopes', () => {
    const style: MemoryRecord = {
      ...openTask(3, 'voice.style', '/creator/demo'),
      type: 'preference',
    };
    const cards = deriveCreatorCards({
      openTaskMemories: [LINKEDIN, style],
      tasks: [
        {
          ...task(12, LINKEDIN.scopePath, 'settled_succeeded', '2026-08-20T01:00:00.000Z'),
          taskVariant: 'conversation.grounded_recall',
        },
        task(13, '/somewhere/else/tasks/linkedin_post', 'settled_succeeded', '2026-08-20T01:00:00.000Z'),
      ],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]?.state).toBe('ready');
  });
});
