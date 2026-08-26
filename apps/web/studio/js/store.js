/**
 * One shallowly immutable store for Studio state. Components receive state;
 * they never retain a second server-state copy.
 * @template {Record<string, unknown>} T
 * @param {T} initialState
 */
export const createStore = (initialState) => {
  /** @type {Readonly<T>} */
  let state = Object.freeze({ ...initialState });
  /** @type {Set<(state: Readonly<T>) => void>} */
  const subscribers = new Set();

  return Object.freeze({
    getState: () => state,
    /** @param {Partial<T> | ((current: Readonly<T>) => T)} update */
    setState: (update) => {
      const next =
        typeof update === 'function'
          ? update(state)
          : { ...state, ...update };
      if (next === state) return state;
      state = Object.freeze({ ...next });
      for (const subscriber of subscribers) subscriber(state);
      return state;
    },
    /** @param {(state: Readonly<T>) => void} subscriber */
    subscribe: (subscriber) => {
      subscribers.add(subscriber);
      return () => subscribers.delete(subscriber);
    },
  });
};

