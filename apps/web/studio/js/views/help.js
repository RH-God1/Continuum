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
  // MD-1 option (b): the Console stays reachable from "Advanced".
  const advanced = el('section', { className: 'help-advanced' }, [
    el('h3', { text: t('help.advancedTitle') }),
    el('p', { className: 'secondary', text: t('help.advancedIntro') }),
    el('a', { className: 'button button--quiet', href: '/index.html', text: t('help.advancedConsole') }),
  ]);
  return createSheet({
    title: t('help.title'),
    closeLabel: t('help.close'),
    kind: 'help',
    onClose,
    children: [answers, advanced],
  });
};
