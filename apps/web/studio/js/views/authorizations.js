import { el } from '../dom.js';
import { formatClock } from '../format.js';
import { button } from '../components/button.js';
import { chip } from '../components/chip.js';
import { createSheet } from '../components/sheet.js';

const option = (value, label) => el('option', { value, text: label });

/**
 * Authorizations (Phase G2 · AU2, INV-3): the explicit, separate grant
 * surface — scope, prepare-vs-send class, expiry, limits; the active list;
 * instant revoke. Nothing here touches boundaries.
 * @param {{continuity:object, scopes:readonly {value:string,label:string}[], t:(key:string,params?:object)=>string, locale:string, onGrant:(body:object,source:HTMLElement)=>void, onRevoke:(id:string,source:HTMLElement)=>void, onClose:()=>void}} options
 */
export const renderAuthorizations = ({ continuity, scopes, t, locale, onGrant, onRevoke, onClose }) => {
  const list = continuity?.authorizations ?? [];
  const active = list.filter((a) => a.status === 'active');
  const rows = list.length === 0
    ? [el('p', { className: 'secondary', text: t('auth.none') })]
    : list.map((auth) => {
      let revoke;
      revoke = button({ label: t('auth.revoke'), kind: 'quiet', disabled: auth.status !== 'active', onPress: () => onRevoke(auth.id, revoke) });
      const statusKey = auth.status === 'active' ? 'auth.active' : auth.status === 'revoked' ? 'auth.revoked' : 'auth.expired';
      return el('article', { className: 'memory-card auth-card', 'data-status': auth.status }, [
        el('div', { className: 'memory-card__heading' }, [
          el('h2', { text: t('auth.classLabel', { class: t(auth.class === 'prepare' ? 'auth.classPrepare' : 'auth.classSend'), time: formatClock(auth.expiresAt, locale) }) }),
          chip({ label: t(statusKey), hue: auth.status === 'active' ? 'settled' : 'refused' }),
        ]),
        el('div', { className: 'provenance' }, [
          chip({ label: `${t('auth.scope')}: ${auth.scope}` }),
          chip({ label: auth.key.visible }),
          ...(auth.maxPerDay === null ? [] : [chip({ label: `${t('auth.limit')}: ${String(auth.maxPerDay)}` })]),
        ]),
        revoke,
      ]);
    });
  const cls = el('select', { 'aria-label': t('auth.classPrepare') }, [option('prepare', t('auth.classPrepare')), option('send', t('auth.classSend'))]);
  const scope = el('select', { 'aria-label': t('auth.scope') }, scopes.map((entry) => option(entry.value, entry.label)));
  const expiry = el('select', { 'aria-label': t('auth.expiry') }, [option('1', '24h'), option('7', '7d'), option('30', '30d')]);
  const limit = el('select', { 'aria-label': t('auth.limit') }, [option('', '—'), option('1', '1/day'), option('3', '3/day'), option('10', '10/day')]);
  let grant;
  grant = button({ label: t('auth.grant'), kind: 'primary', disabled: scopes.length === 0, onPress: () => onGrant({
    scopePath: scope.value,
    class: cls.value,
    expiresAt: new Date(Date.now() + Number(expiry.value) * 86_400_000).toISOString(),
    maxPerDay: limit.value === '' ? null : Number(limit.value),
  }, grant) });
  const form = el('section', { className: 'remember' }, [
    el('h3', { text: t('auth.grantTitle') }),
    el('div', { className: 'memory-filters' }, [cls, scope]),
    el('div', { className: 'memory-filters' }, [expiry, limit]),
    grant,
  ]);
  return createSheet({
    title: t('auth.title'),
    closeLabel: t('common.close'),
    kind: 'drawer',
    onClose,
    children: [
      el('p', { className: 'secondary', text: t('auth.intro') }),
      el('p', { className: 'secondary', text: `${t('auth.active')}: ${String(active.length)}` }),
      el('div', { className: 'memory-list' }, rows),
      form,
    ],
  });
};
