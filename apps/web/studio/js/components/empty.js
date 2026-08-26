import { el } from '../dom.js';
import { button } from './button.js';

/** @param {{sentence:string, actionLabel:string, helpLabel:string, onAction:()=>void, onHelp:()=>void}} options */
export const emptyState = ({ sentence, actionLabel, helpLabel, onAction, onHelp }) =>
  el('section', { className: 'empty-state' }, [
    el('p', { text: sentence }),
    el('div', { className: 'empty-state__actions' }, [
      button({ label: actionLabel, kind: 'primary', onPress: onAction }),
      button({ label: helpLabel, kind: 'quiet', onPress: onHelp }),
    ]),
  ]);
