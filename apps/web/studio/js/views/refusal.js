import { el } from '../dom.js';
import { button } from '../components/button.js';
import { createSheet } from '../components/sheet.js';

/** @param {{refusal:object,t:(key:string,params?:object)=>string,onClose:()=>void,onProof:(source:HTMLElement)=>void}} options */
export const renderRefusal = ({ refusal, t, onClose, onProof }) => {
  let record;
  record = button({
    label: t('refusal.record'),
    kind: 'quiet',
    onPress: () => onProof(record),
  });
  return createSheet({
    title: t('refusal.title'),
    closeLabel: t('common.close'),
    kind: 'refusal',
    onClose,
    children: [el('section', { className: 'refusal' }, [
      el('p', {
        text: t('refusal.body', { reason: t(refusal.reasonKey) }),
      }),
      record,
    ])],
  });
};
