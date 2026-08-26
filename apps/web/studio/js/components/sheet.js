import { el } from '../dom.js';

const focusableSelector = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const closeIcon = () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M5 5l10 10M15 5L5 15');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linecap', 'round');
  svg.append(path);
  return svg;
};

/** @param {{title:string, closeLabel:string, children:readonly Node[], onClose:()=>void, kind?:string}} options */
export const createSheet = ({ title, closeLabel, children, onClose, kind = 'airlock' }) => {
  const close = el('button', {
    type: 'button',
    className: 'icon-button sheet__close',
    'aria-label': closeLabel,
    onClick: onClose,
  }, [closeIcon()]);
  const panel = el('section', {
    className: 'sheet',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'sheet-title',
    'data-kind': kind,
  }, [
    el('header', { className: 'sheet__header' }, [
      el('h2', { id: 'sheet-title', text: title }),
      close,
    ]),
    el('div', { className: 'sheet__body' }, children),
  ]);
  const overlay = el('div', { className: 'sheet-backdrop' }, [panel]);
  const initialFocus = close;
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) onClose();
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const values = [...panel.querySelectorAll(focusableSelector)];
    const first = values[0];
    const last = values.at(-1);
    if (first === undefined || last === undefined) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  return Object.freeze({
    node: overlay,
    activate: () => initialFocus.focus(),
  });
};
