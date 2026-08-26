import { el } from '../dom.js';

/** @param {{rows:readonly object[], t:(key:string)=>string}} options */
export const checks = ({ rows, t }) => el('ul', { className: 'checks' },
  rows.map((row) => {
    const summary = el('summary', { className: 'checks__summary' }, [
      el('span', {
        className: 'checks__mark',
        'data-ok': row.ok,
        'aria-hidden': 'true',
        text: row.ok ? '✓' : '✗',
      }),
      el('span', { text: t(`check.${row.id}`) }),
      el('span', {
        className: 'chip',
        'data-hue': row.ok ? 'settled' : 'refused',
        text: t(row.ok ? 'check.pass' : 'check.fail'),
      }),
    ]);
    return el('li', {}, [
      el('details', {}, [
        summary,
        el('p', { className: 'checks__detail secondary', text: row.detail }),
      ]),
    ]);
  }),
);
