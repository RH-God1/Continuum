import { el } from '../dom.js';
import { formatClock, formatElapsed, relativeTitle } from '../format.js';
import { chip } from './chip.js';

/** @param {{model:object, t:(key:string,params?:object)=>string, locale:string}} options */
export const timeline = ({ model, t, locale }) => {
  const edgeKeys = new Set(
    model.threadEdges.map(([source, target]) => `${source}:${target}`),
  );
  const rows = model.steps.map((step, index) => {
    const previous = model.steps[index - 1];
    const connected = previous !== undefined && edgeKeys.has(`${previous.id}:${step.id}`);
    const time = step.at === null ? t('common.unknown') : formatClock(step.at, locale);
    const timing = step.phase === 'current'
      ? t('working.elapsed', { elapsed: formatElapsed(step.elapsedMs, locale) })
      : t('working.atTime', { time });
    return el('li', {
      className: 'timeline__step',
      'data-phase': step.phase,
      'data-connected': connected,
      'data-pulse': step.pulse,
    }, [
      el('span', { className: 'timeline__node', 'aria-hidden': 'true' }),
      el('div', { className: 'timeline__content' }, [
        el('div', { className: 'timeline__heading' }, [
          chip({ label: t(step.labelKey), hue: step.hue }),
          el('time', {
            className: 'secondary',
            dateTime: step.at ?? undefined,
            title: step.at === null ? undefined : relativeTitle(step.at, locale),
            text: timing,
          }),
        ]),
        el('p', { text: t(step.narrativeKey) }),
      ]),
    ]);
  });
  return el('ol', { className: 'timeline' }, rows);
};
