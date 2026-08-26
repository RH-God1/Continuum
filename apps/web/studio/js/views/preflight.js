import { el } from '../dom.js';
import { createSheet } from '../components/sheet.js';

/** @param {{status:object, t:(key:string,params?:object)=>string, onClose:()=>void}} options */
export const renderPreflight = ({ status, t, onClose }) => {
  const demo = status?.mode !== 'live';
  const rows = [
    {
      label: t('preflight.mindsConnection'),
      ok: status?.connectionOk === true,
      meaning: t(demo ? 'preflight.demoConnection' : 'preflight.liveConnection'),
    },
    {
      label: t('preflight.mindBinding'),
      ok: status?.bindingOk === true,
      meaning: t(demo ? 'preflight.demoBinding' : 'preflight.liveBinding'),
    },
    {
      label: t('preflight.brokerHealth'),
      ok: status?.brokerOk === true,
      meaning: t(demo ? 'preflight.demoBroker' : 'preflight.liveBroker'),
    },
    {
      label: t('preflight.paidCap'),
      ok: status?.capOk === true,
      meaning: t('preflight.capMeaning', { cap: status?.cap ?? 0 }),
    },
    {
      label: t('preflight.mode'),
      ok: status?.modeOk === true,
      meaning: t(demo ? 'preflight.demoMeaning' : 'preflight.liveMeaning'),
    },
  ];
  const list = el('ul', { className: 'preflight-list' }, rows.map((row) =>
    el('li', {}, [
      el('span', {
        className: 'preflight-list__mark',
        'data-ok': row.ok,
        'aria-hidden': 'true',
        text: row.ok ? '✓' : '✗',
      }),
      el('div', {}, [
        el('strong', { text: row.label }),
        el('p', { className: 'secondary', text: row.meaning }),
      ]),
    ]),
  ));
  const setup = el('details', { className: 'preflight-setup' }, [
    el('summary', { text: t('preflight.setup') }),
    el('p', { text: t('preflight.setupCommand') }),
  ]);
  return createSheet({
    title: t('preflight.title'),
    closeLabel: t('preflight.close'),
    kind: 'preflight',
    onClose,
    children: [
      el('p', { className: 'secondary', text: t('preflight.intro') }),
      list,
      setup,
    ],
  });
};
