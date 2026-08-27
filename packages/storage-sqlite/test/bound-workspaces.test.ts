import { afterEach, describe, expect, it } from 'vitest';

import { ContinuumSQLiteStore } from '../src/index.js';

/**
 * E1.3.2 — `listBoundWorkspaceIds()` enumerates every workspace with an
 * operator binding, in first-bound order, read-only. It feeds the follow-up
 * pass only when the owner widens the scan scope by feature flag.
 */
const id = (prefix: string, n: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const stores: ContinuumSQLiteStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

const open = (): ContinuumSQLiteStore => {
  const store = ContinuumSQLiteStore.open({ databasePath: ':memory:', allowInMemory: true });
  stores.push(store);
  return store;
};

const bind = (
  store: ContinuumSQLiteStore,
  workspace: number,
  binding: number,
  at: string,
  chain: { readonly version: number; readonly supersedes: number | null } = { version: 1, supersedes: null },
): void => {
  store.recordWorkspaceOperatorBinding({
    protocol: 'continuum.workspace-operator-binding.v1',
    bindingId: id('wob', binding),
    bindingVersion: chain.version,
    workspaceId: id('wsp', workspace),
    operatorUserId: id('usr', 7),
    supersedesBindingId: chain.supersedes === null ? null : id('wob', chain.supersedes),
    boundAt: at,
    reason: 'bound-workspaces test fixture',
  });
};

describe('listBoundWorkspaceIds (E1.3.2)', () => {
  it('is empty on a fresh authority', () => {
    expect(open().listBoundWorkspaceIds()).toEqual([]);
  });

  it('lists each bound workspace once, in first-bound order, regardless of later bindings', () => {
    const store = open();
    bind(store, 2, 1, '2026-08-27T08:00:00.000Z');
    bind(store, 1, 2, '2026-08-27T08:01:00.000Z');
    bind(store, 2, 3, '2026-08-27T08:02:00.000Z', { version: 2, supersedes: 1 });
    const ids = store.listBoundWorkspaceIds();
    expect(ids).toEqual([id('wsp', 2), id('wsp', 1)]);
    expect(Object.isFrozen(ids)).toBe(true);
  });

  it('does not count workspaces that only have memory events but no operator binding', () => {
    const store = open();
    bind(store, 3, 4, '2026-08-27T08:03:00.000Z');
    expect(store.workspaceHasAuthority(id('wsp', 3))).toBe(true);
    expect(store.workspaceHasAuthority(id('wsp', 4))).toBe(false);
    expect(store.listBoundWorkspaceIds()).toEqual([id('wsp', 3)]);
  });
});
