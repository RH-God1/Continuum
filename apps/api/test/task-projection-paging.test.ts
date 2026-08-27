import { describe, expect, it } from 'vitest';

import {
  TASK_PROJECTION_MAX_PAGES,
  TASK_PROJECTION_PAGE_LIMIT,
  collectAllTaskProjections,
  type ProjectionCursor,
} from '../src/task-projection-paging.js';

const id = (n: number): string =>
  `acn_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A store-shaped page function over `total` tasks, newest first, `limit` per page. */
const pagedStore = (total: number, limit = TASK_PROJECTION_PAGE_LIMIT) => {
  const all = Array.from({ length: total }, (_, index) => ({
    actionId: id(total - index),
    createdAt: `2026-08-27T00:00:${String(total - index).padStart(2, '0')}.000Z`,
  }));
  const calls: (ProjectionCursor | null)[] = [];
  const listPage = (before: ProjectionCursor | null) => {
    calls.push(before);
    const start = before === null ? 0 : all.findIndex((t) => t.actionId === before.actionId) + 1;
    const slice = all.slice(start, start + limit);
    const last = slice.at(-1);
    return {
      tasks: slice,
      nextBefore:
        start + limit < all.length && last !== undefined
          ? { createdAt: last.createdAt, actionId: last.actionId }
          : null,
    };
  };
  return { listPage, calls, all };
};

describe('task projection paging (E1.3.1 — beyond the 100-task page)', () => {
  it('returns one page unchanged when everything fits (behaviour-identical below the cap)', () => {
    const store = pagedStore(7);
    const result = collectAllTaskProjections(store.listPage);
    expect(result.pages).toBe(1);
    expect(result.tasks).toEqual(store.all);
    expect(store.calls).toEqual([null]);
  });

  it('follows the cursor across pages and keeps every task in order', () => {
    const store = pagedStore(45, 10);
    const result = collectAllTaskProjections(store.listPage);
    expect(result.pages).toBe(5);
    expect(result.tasks.map((t) => t.actionId)).toEqual(store.all.map((t) => t.actionId));
    expect(store.calls[1]).toEqual({ createdAt: store.all[9]?.createdAt, actionId: store.all[9]?.actionId });
  });

  it('sees the 101st task that a single page would have dropped', () => {
    const store = pagedStore(101);
    const result = collectAllTaskProjections(store.listPage);
    expect(result.pages).toBe(2);
    expect(result.tasks).toHaveLength(101);
    expect(result.tasks.at(-1)?.actionId).toBe(id(1));
  });

  it('fails closed on a cursor that does not advance', () => {
    const stuck = { createdAt: '2026-08-27T00:00:00.000Z', actionId: id(1) };
    expect(() =>
      collectAllTaskProjections(() => ({ tasks: [{ actionId: id(1) }], nextBefore: stuck })),
    ).toThrow(/did not advance/u);
  });

  it('fails closed instead of silently truncating past the page ceiling', () => {
    let n = 0;
    const endless = () => {
      n += 1;
      return {
        tasks: [{ actionId: id(n) }],
        nextBefore: { createdAt: `2026-08-27T00:00:00.${String(n).padStart(3, '0')}Z`, actionId: id(n) },
      };
    };
    expect(() => collectAllTaskProjections(endless, { maxPages: 3 })).toThrow(/exceeded 3 pages/u);
    expect(TASK_PROJECTION_MAX_PAGES).toBeGreaterThanOrEqual(100);
  });
});
