import { el } from '../dom.js';
import { buildTimelineModel } from '../domain/timeline-model.js';
import { emptyState } from '../components/empty.js';
import { timeline } from '../components/timeline.js';

/** @param {{state:object, t:(key:string,params?:object)=>string, locale:string, onNavigate:(route:string)=>void, onHelp:()=>void}} options */
export const renderWorking = ({ state, t, locale, onNavigate, onHelp }) => {
  const content = [
    el('header', { className: 'view-heading' }, [
      el('h1', { id: 'view-title', text: t('working.title') }),
      el('p', { className: 'secondary', text: t('working.intro') }),
    ]),
  ];
  if (state.error !== null) {
    content.push(emptyState({
      sentence: t('working.error'),
      actionLabel: t('working.emptyAction'),
      helpLabel: t('working.emptyHelp'),
      onAction: () => onNavigate('today'),
      onHelp,
    }));
  } else if (state.tasks.length === 0) {
    content.push(emptyState({
      sentence: t('working.emptySentence'),
      actionLabel: t('working.emptyAction'),
      helpLabel: t('working.emptyHelp'),
      onAction: () => onNavigate('today'),
      onHelp,
    }));
  } else {
    const task = state.tasks[0];
    const model = buildTimelineModel(task, new Date().toISOString());
    content.push(
      el('p', { className: 'working-context', text: t('working.context') }),
      timeline({ model, t, locale }),
    );
    if (model.longWait) {
      content.push(el('p', { className: 'secondary', text: t('working.longWait') }));
    }
  }
  return el('section', { 'aria-labelledby': 'view-title' }, content);
};
