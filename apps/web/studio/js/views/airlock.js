import { el } from '../dom.js';
import { formatNumber } from '../format.js';
import { allValidatorsPass, failedValidators } from '../domain/platform-validators.js';
import { button } from '../components/button.js';
import { checks } from '../components/checks.js';
import { createSheet } from '../components/sheet.js';

const platformIcon = () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M3.5 5.5h13v9h-13zM6.5 8.5h7M6.5 11.5h4');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linecap', 'round');
  svg.append(path);
  return svg;
};

/** @param {{preparation:object, t:(key:string,params?:object)=>string, locale:string, busy:boolean, onClose:()=>void, onConfirm:()=>void, onProof:()=>void}} options */
export const renderAirlock = ({
  preparation,
  t,
  locale,
  busy,
  onClose,
  onConfirm,
  onProof,
}) => {
  const passed = allValidatorsPass(preparation.validators);
  const failed = failedValidators(preparation.validators);
  const outboundText = JSON.stringify(preparation.outbound, null, 2);
  const cancel = button({ label: t('airlock.cancel'), onPress: onClose });
  const confirm = button({
    label: t('airlock.confirm'),
    kind: 'primary',
    disabled: !passed || busy,
    onPress: onConfirm,
  });
  confirm.classList.add('airlock__confirm');
  confirm.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.metaKey) event.preventDefault();
  });
  const sections = [
    el('section', { className: 'airlock__section' }, [
      el('h3', { text: t('airlock.whatLeaves') }),
      el('div', { className: 'as-sent__meta' }, [
        platformIcon(),
        el('span', { text: t('airlock.platform', { platform: preparation.platform }) }),
        el('span', {
          className: 'secondary',
          text: t('airlock.characters', {
            count: formatNumber([...outboundText].length, locale),
          }),
        }),
      ]),
      el('div', { className: 'as-sent' }, [
        el('span', { className: 'secondary', text: t('airlock.asSent') }),
        // A scrollable verbatim block must be reachable by keyboard.
        el('pre', {
          text: outboundText,
          tabIndex: 0,
          role: 'region',
          'aria-label': t('airlock.asSent'),
        }),
      ]),
    ]),
    el('section', { className: 'airlock__section' }, [
      el('h3', { text: t('airlock.checks') }),
      checks({ rows: preparation.validators, t }),
    ]),
  ];
  if (!passed) {
    sections.push(el('section', { className: 'refusal' }, [
      el('h3', { text: t('refusal.title') }),
      el('p', {
        text: t('refusal.body', { reason: failed[0]?.detail ?? t('error.refused') }),
      }),
      button({ label: t('refusal.record'), kind: 'quiet', onPress: onProof }),
    ]));
  }
  sections.push(
    el('section', { className: 'airlock__section' }, [
      el('h3', { text: t('airlock.whatNext') }),
      el('p', { text: t('airlock.consequence') }),
      el('p', { className: 'secondary', text: t('airlock.keyboard') }),
    ]),
    el('div', { className: 'airlock__actions' }, [cancel, confirm]),
  );
  const sheet = createSheet({
    title: t('airlock.title'),
    closeLabel: t('common.close'),
    children: sections,
    onClose,
  });
  sheet.node.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.metaKey) {
      event.preventDefault();
      if (passed && !busy) onConfirm();
    }
  });
  return sheet;
};
