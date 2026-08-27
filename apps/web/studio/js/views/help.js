import { el } from '../dom.js';
import { createSheet } from '../components/sheet.js';

/** @param {{t:(key:string)=>string, onClose:()=>void}} options */
export const renderHelp = ({ t, onClose }) => {
  const names = ['demo', 'confirm', 'waiting', 'memory', 'proof'];
  const answers = el('dl', { className: 'help-list' }, names.map((name) =>
    el('div', {}, [
      el('dt', { text: t(`help.${name}Question`) }),
      el('dd', { text: t(`help.${name}Answer`) }),
    ]),
  ));
  return createSheet({
    title: t('help.title'),
    closeLabel: t('help.close'),
    kind: 'help',
    onClose,
    children: [answers],
  });
};
