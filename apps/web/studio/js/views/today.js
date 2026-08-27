import { el } from '../dom.js';
import { formatClock } from '../format.js';
import { stateDisplay } from '../domain/state-display.js';
import { continuityCard } from '../components/card.js';
import { emptyState } from '../components/empty.js';

/** @param {{state:object, t:(key:string,params?:object)=>string, locale:string, onContinue:(card:object,source:HTMLElement)=>void, onRefresh:()=>void, onHelp:()=>void}} options */
export const renderToday = ({
  state,
  t,
  locale,
  onContinue,
  onRefresh,
  onHelp,
}) => {
  const content = [el('header', { className: 'view-heading' }, [
    el('h1', { id: 'view-title', text: t('today.title') }),
    el('p', { text: t('today.intro') }),
  ])];
  if (state.error !== null || state.cards.length === 0) {
    content.push(emptyState({
      sentence: t(state.error === null ? 'today.emptySentence' : 'today.error'),
      actionLabel: t('today.emptyAction'),
      helpLabel: t('today.emptyHelp'),
      onAction: onRefresh,
      onHelp,
    }));
  } else {
    const list = el('div', { className: 'continuity-list' },
      state.cards.slice(0, 5).map((card) => {
        const display = stateDisplay(card.state);
        const predecessor = card.predecessor === null ? null : {
          label: t('today.predecessor', { label: card.predecessor }),
          edgeLabel: t('lineage.edge', {
            source: card.predecessor,
            target: card.platform,
          }),
        };
        const reason = card.state === 'refused'
          ? t('narrative.refused')
          : card.state === 'waiting_on'
          ? t('today.waitingReason', { predecessor: card.predecessor })
          : card.advancedAt !== null && card.predecessor !== null
            ? t('today.reason', {
                predecessor: card.predecessor,
                time: formatClock(card.advancedAt, locale),
                title: card.title,
              })
            : t('today.readyReason');
        return continuityCard({
          title: card.title,
          stateLabel: t(display.labelKey),
          hue: display.hue,
          whyLabel: t('today.whyNext'),
          reason,
          actionLabel: t(card.state === 'settled' ? 'today.viewResult' :
            card.state === 'waiting_on' ? 'today.waitingAction' :
              card.state === 'refused' ? 'refusal.record' : 'today.continue'),
          actionDisabled: card.state === 'waiting_on',
          predecessor,
          onAction: (source) => onContinue(card, source),
        });
      }),
    );
    list.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const actions = [...list.querySelectorAll('.button--primary:not([disabled])')];
      const index = actions.indexOf(document.activeElement);
      if (index === -1) return;
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      actions[(index + delta + actions.length) % actions.length]?.focus();
    });
    content.push(list);
  }
  return el('section', { 'aria-labelledby': 'view-title' }, content);
};
