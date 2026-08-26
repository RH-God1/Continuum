const ORDER = Object.freeze([
  'prepared',
  'confirmed',
  'sent',
  'waiting',
  'recovering',
  'settled',
]);

const metadata = Object.freeze({
  prepared: ['state.prepared', 'narrative.prepared', 'neutral'],
  confirmed: ['state.confirmed', 'narrative.confirmed', 'neutral'],
  sent: ['state.sent', 'narrative.sent', 'neutral'],
  waiting: ['state.waiting', 'narrative.waitingHistory', 'waiting'],
  recovering: ['state.recovering', 'narrative.recovering', 'recovering'],
  settled: ['state.settled', 'narrative.settled', 'settled'],
});

const toMs = (value) => {
  const parsed = value === null ? Number.NaN : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const currentId = (task) => {
  if (task.state === 'authorized') return 'confirmed';
  if (task.state === 'reconciling') return 'recovering';
  if (task.state === 'settled_succeeded' || task.state === 'settled_failed') {
    return 'settled';
  }
  return 'waiting';
};

const observedIds = (task) => {
  const current = currentId(task);
  if (current === 'confirmed') return ORDER.slice(0, 2);
  if (current === 'recovering') return ORDER.slice(0, 5);
  if (current === 'settled') {
    return task.recovered ? ORDER : ORDER.filter((id) => id !== 'recovering');
  }
  return ORDER.slice(0, 4);
};

/**
 * Builds a display-only ladder. It never exposes raw backend tokens and only
 * draws thread edges between transitions proved by the durable projection.
 * @param {{state:string, confirmedAt:string|null, latestAt:string|null, recovered:boolean}} task
 * @param {string} now
 */
export const buildTimelineModel = (task, now) => {
  const current = currentId(task);
  const observed = observedIds(task);
  const observedSet = new Set(observed);
  const currentIndex = ORDER.indexOf(current);
  const currentAt = current === 'confirmed' ? task.confirmedAt : task.latestAt;
  const startMs = toMs(currentAt);
  const nowMs = toMs(now);
  const elapsedMs = startMs === null || nowMs === null
    ? 0
    : Math.max(0, nowMs - startMs);
  const failed = task.state === 'settled_failed';
  const steps = ORDER.map((id, index) => {
    const [labelKey, narrativeKey, hue] = metadata[id];
    const observedStep = observedSet.has(id);
    const at = id === 'prepared' || id === 'confirmed'
      ? task.confirmedAt
      : observedStep
        ? task.latestAt
        : null;
    return Object.freeze({
      id,
      labelKey: failed && id === 'settled' ? 'state.failed' : labelKey,
      narrativeKey: failed && id === 'settled' ? 'narrative.failed' : narrativeKey,
      hue: failed && id === 'settled' ? 'refused' : hue,
      phase: id === current ? 'current' : index < currentIndex && observedStep
        ? 'complete'
        : 'upcoming',
      at,
      elapsedMs: id === current ? elapsedMs : 0,
      pulse: id === current && id === 'waiting',
    });
  });
  const threadEdges = [];
  for (let index = 1; index < observed.length; index += 1) {
    threadEdges.push(Object.freeze([observed[index - 1], observed[index]]));
  }
  return Object.freeze({
    steps: Object.freeze(steps),
    threadEdges: Object.freeze(threadEdges),
    longWait: current === 'waiting' && elapsedMs >= 60_000,
  });
};
