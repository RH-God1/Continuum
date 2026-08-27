import { el } from '../dom.js';
import { formatClock } from '../format.js';
import { button } from '../components/button.js';
import { chip } from '../components/chip.js';
import { createSheet } from '../components/sheet.js';

/** `concept[2].description` → "draft 3": the machine locator becomes reader language (T2). */
const plainWhere = (where, t) => {
  const match = /concept\[(\d+)\]/u.exec(String(where));
  return match === null ? String(where) : t('result.draftIndex', { n: Number(match[1]) + 1 });
};

/** @param {{result:object,t:(key:string,params?:object)=>string,locale:string,onClose:()=>void,onProof:(source:HTMLElement)=>void,onBoundary?:(id:string)=>void}} options */
export const renderResult = ({ result, t, locale, onClose, onProof, onBoundary }) => {
  let receipt;
  receipt = button({ label: t('result.receipt'), kind: 'quiet', onPress: () => onProof(receipt) });
  // Phase G2 · INV-5: a blocked outcome is a designed refusal, never a draft.
  if (result.blocked) {
    return createSheet({
      title: t('result.blockedTitle'),
      closeLabel: t('common.close'),
      kind: 'refusal',
      onClose,
      children: [el('section', { className: 'refusal' }, [
        el('p', { text: t('result.blockedIntro') }),
        el('ul', { className: 'violations' }, result.violations.map((v) =>
          el('li', { text: t('result.blockedViolation', { key: v.key.visible, phrase: v.phrase, where: plainWhere(v.where, t) }) }),
        )),
        ...(result.regenerated > 0 ? [el('p', { className: 'secondary', text: t('result.blockedRegenerated') })] : []),
        receipt,
      ])],
    });
  }
  // Phase G2 · D5: provenance chips — which boundary shaped this output.
  const shaped = (result.shapedBy ?? []);
  const chips = el('div', { className: 'provenance' }, shaped.length === 0
    ? [chip({ label: t('result.shapedByNone') })]
    : shaped.map((entry) => {
      const label = entry.ordinal === null ? entry.statement : t('result.shapedBy', { ordinal: entry.ordinal });
      const node = el('button', { type: 'button', className: 'chip chip--link', 'data-hue': entry.class === 'hard' ? 'refused' : 'waiting', text: label, title: entry.statement, onClick: () => onBoundary?.(entry.id) });
      return node;
    }));
  const lineageNames = ['source', 'memories', 'draft', 'confirm', 'receiptNode'];
  const lineage = el('ol', { className: 'result-lineage' }, lineageNames.map((name) =>
    el('li', { 'data-lineage': name }, [
      el('span', { className: 'result-lineage__node', 'aria-hidden': 'true' }),
      el('span', { text: name === 'memories' ? t('result.memoryCount', { count: result.memories.length }) : t(`result.${name}`) }),
    ]),
  ));
  return createSheet({
    title: t('result.title'),
    closeLabel: t('common.close'),
    kind: 'result',
    onClose,
    children: [
      el('p', { className: 'secondary', text: t('result.intro') }),
      chips,
      el('section', { className: 'result-draft' }, [
        el('h3', { text: t('result.mindDraft') }),
        el('strong', { text: result.draft.title }),
        el('p', { text: result.draft.description }),
      ]),
      el('section', { className: 'result-request' }, [
        el('h3', { text: t('result.confirmedRequest') }),
        el('div', { className: 'as-sent' }, [
          el('span', { className: 'secondary', text: t('result.asSent') }),
          el('pre', { text: JSON.stringify(result.outbound, null, 2), tabIndex: 0, role: 'region', 'aria-label': t('result.asSent') }),
        ]),
      ]),
      el('div', { className: 'result-meta' }, [
        el('time', { dateTime: result.when ?? undefined, text: t('result.sentAt', { time: result.when === null ? t('common.unknown') : formatClock(result.when, locale) }) }),
        receipt,
      ]),
      lineage,
    ],
  });
};
