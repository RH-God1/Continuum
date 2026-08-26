export const BACKEND_STATES = Object.freeze([
  'prepared',
  'requested',
  'authorized',
  'started',
  'completion_unknown',
  'reconciling',
  'settled_succeeded',
  'settled_failed',
  'compensation_started',
  'compensated',
  'cancelled',
  'ready',
  'waiting_on',
  'running',
  'settled',
  'recovering',
  'refused',
  'failed',
]);

const entries = {
  prepared: ['state.prepared', 'neutral', 'narrative.prepared'],
  requested: ['state.requested', 'neutral', 'narrative.prepared'],
  authorized: ['state.confirmed', 'neutral', 'narrative.confirmed'],
  started: ['state.sent', 'waiting', 'narrative.sent'],
  completion_unknown: ['state.waiting', 'waiting', 'narrative.waitingHistory'],
  reconciling: ['state.recovering', 'recovering', 'narrative.recovering'],
  settled_succeeded: ['state.settled', 'settled', 'narrative.settled'],
  settled_failed: ['state.failed', 'refused', 'narrative.failed'],
  compensation_started: ['state.recovering', 'recovering', 'narrative.recovering'],
  compensated: ['state.settled', 'settled', 'narrative.settled'],
  cancelled: ['state.cancelled', 'neutral', 'narrative.cancelled'],
  ready: ['state.ready', 'neutral', 'narrative.ready'],
  waiting_on: ['state.waiting', 'waiting', 'narrative.waitingDependency'],
  running: ['state.working', 'waiting', 'narrative.waitingHistory'],
  settled: ['state.settled', 'settled', 'narrative.settled'],
  recovering: ['state.recovering', 'recovering', 'narrative.recovering'],
  refused: ['state.refused', 'refused', 'narrative.refused'],
  failed: ['state.failed', 'refused', 'narrative.failed'],
};

const map = Object.freeze(
  Object.fromEntries(
    Object.entries(entries).map(([state, [labelKey, hue, narrativeKey]]) => [
      state,
      Object.freeze({ labelKey, hue, narrativeKey }),
    ]),
  ),
);

const fallback = Object.freeze({
  labelKey: 'state.unknown',
  hue: 'neutral',
  narrativeKey: 'narrative.unknown',
});

/** @param {string} state */
export const stateDisplay = (state) => map[state] ?? fallback;

