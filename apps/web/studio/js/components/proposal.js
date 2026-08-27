import { el } from '../dom.js';
import { formatClock } from '../format.js';
import { button } from './button.js';
import { chip } from './chip.js';

/**
 * A proposal card (Phase G2 · C1/T1): the four worthiness fields, the
 * validator's verdict, and the two human decisions. Proposals never carry
 * an action of their own — approval requests a prepare, decline records a
 * decision (and may become a boundary through the decline sheet).
 * @param {{proposal:object, t:(key:string,params?:object)=>string, locale:string, onApprove:(source:HTMLElement)=>void, onDecline:(source:HTMLElement)=>void}} options
 */
export const proposalCard = ({ proposal, t, locale, onApprove, onDecline, onBoundary }) => {
  const pending = proposal.status === 'pending';
  const statusKey = proposal.status === 'approved'
    ? (proposal.authorization ? 'proposal.auto' : 'proposal.executed')
    : proposal.status === 'executed'
      ? 'proposal.executed'
      : proposal.status === 'declined'
        ? 'proposal.declined'
        : proposal.status === 'expired'
          ? 'proposal.expired'
          : 'proposal.needsYou';
  const statusText = statusKey === 'proposal.auto'
    ? t(statusKey, { id: proposal.authorization?.visible ?? '' })
    : t(statusKey);
  let approve;
  let decline;
  approve = button({ label: t('proposal.approve'), kind: 'primary', onPress: () => onApprove(approve) });
  decline = button({ label: t('proposal.decline'), kind: 'quiet', onPress: () => onDecline(decline) });
  // T2 plain language: machine timestamps become the reader's clock; the
  // validator's machine reason becomes one sentence a creator can act on.
  const plainTime = (text) => String(text).replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/gu, (iso) => formatClock(iso, locale));
  // Bilingual parity (B): the three "why" sentences are composed here from
  // the proposal's structured fields; the server's prose stays in the proof.
  const rows = [
    [t('proposal.whyThis'), t('proposal.whyThisText', { lane: proposal.lane, predecessor: proposal.predecessor })],
    [t('proposal.whyNow'), t('proposal.whyNowText', { predecessor: proposal.predecessor, time: formatClock(proposal.proposedTime, locale) })],
    [t('proposal.worth'), t('proposal.worthText')],
  ];
  const verdictText = /^no_authorization_object/u.test(proposal.verdictReason)
    ? t('proposal.needsYouReason')
    : plainTime(proposal.verdictReason);
  return el('article', { className: 'proposal-card', 'data-status': proposal.status }, [
    el('div', { className: 'continuity-card__heading' }, [
      el('h2', { text: `${t('proposal.title')} · ${proposal.lane}` }),
      chip({ label: pending ? t('state.ready') : statusText, hue: pending ? 'neutral' : proposal.status === 'declined' || proposal.status === 'expired' ? 'refused' : 'settled' }),
    ]),
    el('dl', { className: 'proposal-why' }, rows.flatMap(([label, value]) => [
      el('dt', { text: label }),
      el('dd', { text: value }),
    ])),
    // WS-8 P0: "Shaped by a remembered constraint" — visible on the card, one tap to the boundary.
    ...((proposal.governedBy ?? []).length === 0 ? [] : [el('div', { className: 'provenance' }, [
      el('span', { className: 'secondary', text: t('proposal.shapedBy') }),
      ...proposal.governedBy.map((entry) => el('button', { type: 'button', className: 'chip chip--link', 'data-hue': entry.class === 'hard' ? 'refused' : 'waiting', text: entry.ordinal === null ? entry.statement : t('proposal.shapedByOrdinal', { ordinal: entry.ordinal }), title: entry.statement, onClick: () => onBoundary?.(entry.id) })),
    ])]),
    el('p', { className: 'secondary', text: `${t('proposal.reliesOn', { count: proposal.reliesOn.length })} · ${formatClock(proposal.proposedTime, locale)} · ${verdictText}` }),
    pending
      ? el('div', { className: 'proposal-actions' }, [approve, decline])
      : el('p', { className: 'secondary', text: statusText }),
  ]);
};
