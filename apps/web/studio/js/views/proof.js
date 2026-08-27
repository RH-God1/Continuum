import { el, replace } from '../dom.js';
import { button } from '../components/button.js';
import { createSheet } from '../components/sheet.js';

/** @param {{proof:object, raw:object, t:(key:string)=>string, onClose:()=>void, onCopied:(ok:boolean)=>void}} options */
export const renderProof = ({ proof, raw, t, onClose, onCopied }) => {
  const names = ['receipt', 'journal', 'anchor', 'raw'];
  const panel = el('div', {
    className: 'proof-panel',
    id: 'proof-panel',
    role: 'tabpanel',
  });
  const tabs = el('div', { className: 'proof-tabs', role: 'tablist' });
  const renderPanel = (name) => {
    const value = name === 'raw'
      ? {
          visible: JSON.stringify(raw?.display ?? raw ?? {}, null, 2),
          copy: raw?.copy ?? JSON.stringify(raw?.display ?? raw ?? {}, null, 2),
        }
      : proof?.[name] ?? { visible: '', copy: '' };
    const copy = button({
      label: t('proof.copy'),
      kind: 'quiet',
      disabled: value.copy.length === 0,
      onPress: async () => {
        try {
          await navigator.clipboard.writeText(value.copy);
          onCopied(true);
        } catch {
          onCopied(false);
        }
      },
    });
    replace(panel, [
      el(name === 'raw' ? 'pre' : 'code', {
        className: name === 'raw' ? 'proof-raw' : 'mono proof-value',
        text: value.visible || t('proof.empty'),
        // Proof values can scroll; keyboard users must be able to reach them.
        tabIndex: 0,
        role: 'region',
        'aria-label': t(`proof.${name}`),
      }),
      copy,
    ]);
    for (const tab of tabs.querySelectorAll('[role="tab"]')) {
      tab.setAttribute('aria-selected', String(tab.dataset.name === name));
    }
  };
  for (const name of names) {
    tabs.append(el('button', {
      type: 'button',
      role: 'tab',
      'aria-controls': 'proof-panel',
      'aria-selected': name === 'receipt' ? 'true' : 'false',
      'data-name': name,
      text: t(`proof.${name}`),
      onClick: () => renderPanel(name),
    }));
  }
  renderPanel('receipt');
  return createSheet({
    title: t('proof.title'),
    closeLabel: t('proof.close'),
    kind: 'drawer',
    onClose,
    children: [
      el('p', { className: 'proof-promise', text: t('proof.promise') }),
      tabs,
      panel,
    ],
  });
};
