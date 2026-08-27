import { el } from '../dom.js';
import { formatClock } from '../format.js';
import { button } from '../components/button.js';
import { createSheet } from '../components/sheet.js';

/** @param {{result:object,t:(key:string,params?:object)=>string,locale:string,onClose:()=>void,onProof:(source:HTMLElement)=>void}} options */
export const renderResult = ({ result, t, locale, onClose, onProof }) => {
  let receipt;
  receipt = button({
    label: t('result.receipt'),
    kind: 'quiet',
    onPress: () => onProof(receipt),
  });
  const lineageNames = ['source', 'memories', 'draft', 'confirm', 'receiptNode'];
  const lineage = el('ol', { className: 'result-lineage' }, lineageNames.map((name) =>
    el('li', { 'data-lineage': name }, [
      el('span', { className: 'result-lineage__node', 'aria-hidden': 'true' }),
      el('span', { text: name === 'memories'
        ? t('result.memoryCount', { count: result.memories.length })
        : t(`result.${name}`) }),
    ]),
  ));
  return createSheet({
    title: t('result.title'),
    closeLabel: t('common.close'),
    kind: 'result',
    onClose,
    children: [
      el('p', { className: 'secondary', text: t('result.intro') }),
      el('section', { className: 'result-draft' }, [
        el('h3', { text: t('result.mindDraft') }),
        el('strong', { text: result.draft.title }),
        el('p', { text: result.draft.description }),
      ]),
      el('section', { className: 'result-request' }, [
        el('h3', { text: t('result.confirmedRequest') }),
        el('div', { className: 'as-sent' }, [
          el('span', { className: 'secondary', text: t('result.asSent') }),
          el('pre', {
            text: JSON.stringify(result.outbound, null, 2),
            tabIndex: 0,
            role: 'region',
            'aria-label': t('result.asSent'),
          }),
        ]),
      ]),
      el('div', { className: 'result-meta' }, [
        el('time', {
          dateTime: result.when ?? undefined,
          text: t('result.sentAt', {
            time: result.when === null ? t('common.unknown') : formatClock(result.when, locale),
          }),
        }),
        receipt,
      ]),
      lineage,
    ],
  });
};
