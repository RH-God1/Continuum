/**
 * Notification policy (Phase E1.2) — pure decisions only.
 *
 * Every task transition becomes an aria-live sentence and an in-page toast.
 * A browser Notification is additionally allowed only when ALL hold:
 *   - the owner turned notifications on (default OFF, never auto-requested);
 *   - the browser granted permission;
 *   - the tab is hidden (a visible tab already shows the toast);
 *   - the transition is terminal: `settled` or `refused`.
 * Nothing here touches the DOM or the Notification API; `main.js` does.
 */
const SETTLED = new Set(['settled_succeeded', 'compensated', 'settled']);
const REFUSED = new Set(['settled_failed', 'refused', 'failed', 'rejected_forbidden']);

export const NOTIFY_STORAGE_KEY = 'continuum.studio.notify';

/** @param {string} state */
export const transitionKind = (state) =>
  SETTLED.has(state) ? 'settled' : REFUSED.has(state) ? 'refused' : 'progress';

/**
 * Transitions between two snapshots, keyed by opaque item key. Items that
 * appear for the first time are NOT transitions (a reload must not replay
 * the whole history as toasts); only a changed state on a known item is.
 * @param {readonly {key:{copy:string}, state:string, title?:string}[]} previous
 * @param {readonly {key:{copy:string}, state:string, title?:string}[]} next
 */
export const detectTransitions = (previous, next) => {
  const before = new Map(previous.map((item) => [item.key.copy, item]));
  const transitions = [];
  for (const item of next) {
    const prior = before.get(item.key.copy);
    if (prior === undefined || prior.state === item.state) continue;
    transitions.push(Object.freeze({
      key: item.key.copy,
      from: prior.state,
      to: item.state,
      kind: transitionKind(item.state),
      title: item.title ?? '',
    }));
  }
  return Object.freeze(transitions);
};

/**
 * @param {{kind:string, hidden:boolean, permission:string, enabled:boolean}} input
 */
export const shouldNotifyBrowser = ({ kind, hidden, permission, enabled }) =>
  enabled === true &&
  permission === 'granted' &&
  hidden === true &&
  (kind === 'settled' || kind === 'refused');

/** @param {unknown} stored */
export const notifyPreferenceFromStorage = (stored) => stored === 'on';
