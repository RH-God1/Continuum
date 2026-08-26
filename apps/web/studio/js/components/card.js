import { el } from '../dom.js';
import { button } from './button.js';
import { chip } from './chip.js';

/** @param {{title:string, stateLabel:string, hue:string, whyLabel:string, reason:string, actionLabel:string, actionDisabled:boolean, predecessor:null|{label:string,edgeLabel:string}, onAction:(source:HTMLElement)=>void}} options */
export const continuityCard = (options) => {
  let action;
  action = button({
    label: options.actionLabel,
    kind: 'primary',
    disabled: options.actionDisabled,
    onPress: () => options.onAction(action),
  });
  const children = [];
  if (options.predecessor !== null) {
    children.push(el('div', {
      className: 'continuity-card__predecessor',
      'data-lineage': 'dependency',
      'aria-label': options.predecessor.edgeLabel,
      text: options.predecessor.label,
    }));
  }
  children.push(
    el('div', { className: 'continuity-card__heading' }, [
      el('h2', { text: options.title }),
      chip({ label: options.stateLabel, hue: options.hue }),
    ]),
    el('p', { className: 'continuity-card__why', text: options.whyLabel }),
    el('p', { text: options.reason }),
    action,
  );
  return el('article', { className: 'continuity-card' }, children);
};
