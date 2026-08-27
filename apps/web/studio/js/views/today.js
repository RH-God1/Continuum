import { el } from '../dom.js';
import { formatClock } from '../format.js';
import { stateDisplay } from '../domain/state-display.js';
import { button } from '../components/button.js';
import { continuityCard } from '../components/card.js';
import { chip } from '../components/chip.js';
import { emptyState } from '../components/empty.js';
import { proposalCard } from '../components/proposal.js';

const BUDGET = 3;

const laneCard = (card, { t, locale, onContinue }) => {
  const display = stateDisplay(card.state);
  const predecessor = card.predecessor === null ? null : {
    label: t('today.predecessor', { label: card.predecessor }),
    edgeLabel: t('lineage.edge', { source: card.predecessor, target: card.platform }),
  };
  const reason = card.state === 'refused'
    ? t('narrative.refused')
    : card.state === 'waiting_on'
      ? t('today.waitingReason', { predecessor: card.predecessor })
      : card.advancedAt !== null && card.predecessor !== null
        ? t('today.reason', { predecessor: card.predecessor, time: formatClock(card.advancedAt, locale), title: card.title })
        : t('today.readyReason');
  return continuityCard({
    title: card.title,
    stateLabel: t(display.labelKey),
    hue: display.hue,
    whyLabel: t('today.whyNext'),
    reason,
    actionLabel: t(card.state === 'settled' ? 'today.viewResult' : card.state === 'waiting_on' ? 'today.waitingAction' : card.state === 'refused' ? 'refusal.record' : 'today.continue'),
    actionDisabled: card.state === 'waiting_on',
    predecessor,
    onAction: (source) => onContinue(card, source),
  });
};

/**
 * Today (Phase G2 · T1): the minimum set worth attention now. Budget = 3
 * items; every pending confirmation is ONE card; each pending proposal is
 * one item; everything else sits behind a demoted fold or below it.
 * @param {{state:object, t:(key:string,params?:object)=>string, locale:string, onContinue:(card:object,source:HTMLElement)=>void, onRefresh:()=>void, onHelp:()=>void, onApproveProposal:(proposal:object,source:HTMLElement)=>void, onDeclineProposal:(proposal:object,source:HTMLElement)=>void, onReviewPending:(cards:object[],source:HTMLElement)=>void}} options
 */
export const renderToday = (options) => {
  const { state, t, locale, onContinue, onRefresh, onHelp } = options;
  const sample = state.status?.workspaceLabel ? state.status.workspaceLabel : '';
  const heading = el('header', { className: 'view-heading' }, [
    el('div', { className: 'view-heading__row' }, [
      el('h1', { id: 'view-title', text: t('today.title') }),
      ...(sample ? [chip({ label: `${t('today.sampleBadge')} · ${sample}`, hue: 'waiting' })] : []),
    ]),
    el('p', { text: t('today.intro') }),
  ]);
  // Before the first load there is nothing honest to say yet: no calm, no cards.
  if (state.status === null && state.error === null) {
    return el('section', { 'aria-labelledby': 'view-title', 'aria-busy': 'true' }, [heading]);
  }
  if (state.error !== null) {
    return el('section', { 'aria-labelledby': 'view-title' }, [heading, emptyState({
      sentence: t('today.error'), actionLabel: t('today.emptyAction'), helpLabel: t('today.emptyHelp'), onAction: onRefresh, onHelp,
    })]);
  }
  const cards = state.cards;
  const proposals = (state.continuity?.proposals ?? []).filter((p) => p.status === 'pending');
  const pendingCards = cards.filter((card) => card.prepared !== null);
  const actionable = cards.filter((card) => card.prepared === null && (card.state === 'ready' || card.state === 'refused'));
  const waiting = cards.filter((card) => card.state === 'waiting_on');
  const settled = cards.filter((card) => card.state === 'settled');
  const items = [];
  if (pendingCards.length > 0) {
    let review;
    review = button({ label: t('today.reviewPending'), kind: 'primary', onPress: () => options.onReviewPending(pendingCards, review) });
    items.push(el('article', { className: 'continuity-card pending-card' }, [
      el('div', { className: 'continuity-card__heading' }, [
        el('h2', { text: pendingCards.length === 1 ? t('today.pendingOne') : t('today.pendingCard', { count: pendingCards.length }) }),
        chip({ label: t('state.prepared'), hue: 'waiting' }),
      ]),
      el('p', { text: t('today.pendingIntro') }),
      el('ul', { className: 'pending-list' }, pendingCards.map((card) => el('li', { text: card.title }))),
      review,
    ]));
  }
  for (const proposal of proposals) {
    items.push(proposalCard({ proposal, t, locale, onApprove: (source) => options.onApproveProposal(proposal, source), onDecline: (source) => options.onDeclineProposal(proposal, source), onBoundary: options.onBoundary }));
  }
  for (const card of actionable) items.push(laneCard(card, { t, locale, onContinue }));
  const shown = items.slice(0, BUDGET);
  const overflow = items.slice(BUDGET);
  const content = [heading];
  if (cards.length === 0 && proposals.length === 0) {
    content.push(emptyState({
      sentence: t(sample ? 'today.calm' : 'today.calmReal'), actionLabel: t('today.emptyAction'), helpLabel: t('today.emptyHelp'), onAction: onRefresh, onHelp,
    }));
    return el('section', { 'aria-labelledby': 'view-title' }, content);
  }
  // WS-2 P0 slice — "Where you left off / What changed / What's next", derived
  // only from settled outcomes, remembered boundaries and the shown items.
  const lastOutcome = (state.continuity?.outcomes ?? [])[0] ?? null;
  const boundaries = (state.continuity?.constraints ?? []).filter((c) => c.status === 'active').length;
  if (lastOutcome !== null || boundaries > 0) {
    content.push(el('dl', { className: 'left-off' }, [
      el('dt', { text: t('today.leftOff') }),
      el('dd', { text: lastOutcome === null ? t('today.leftOffNone') : t('today.leftOffOutcome', { lane: lastOutcome.lane, time: formatClock(lastOutcome.settledAt, locale) }) }),
      el('dt', { text: t('today.changed') }),
      el('dd', { text: t('today.changedBoundaries', { count: boundaries }) }),
      el('dt', { text: t('today.next') }),
      el('dd', { text: shown.length === 0 ? t('today.nextNone') : proposals.length > 0 ? t('today.nextProposal', { lane: proposals[0].lane }) : t('today.nextCards', { count: shown.length }) }),
    ]));
  }
  content.push(el('p', { className: 'secondary attention-meter', text: t('today.attention', { count: shown.length, budget: BUDGET }) }));
  if (shown.length === 0) content.push(el('p', { className: 'calm', text: t('today.calm') }));
  else content.push(el('div', { className: 'continuity-list', 'data-attention': String(shown.length) }, shown));
  if (overflow.length > 0) {
    content.push(el('details', { className: 'fold' }, [el('summary', { text: t('today.foldMore') }), el('div', { className: 'continuity-list' }, overflow)]));
  }
  if (waiting.length > 0) {
    content.push(el('details', { className: 'fold' }, [el('summary', { text: t('today.upcoming') }), el('div', { className: 'continuity-list' }, waiting.map((card) => laneCard(card, { t, locale, onContinue })))]));
  }
  if (settled.length > 0) {
    content.push(el('details', { className: 'fold fold--quiet' }, [el('summary', { text: t('today.recentOutcomes') }), el('div', { className: 'continuity-list' }, settled.map((card) => laneCard(card, { t, locale, onContinue })))]));
  }
  const list = content.find((node) => node.classList?.contains('continuity-list'));
  list?.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const actions = [...list.querySelectorAll('.button--primary:not([disabled])')];
    const index = actions.indexOf(document.activeElement);
    if (index === -1) return;
    event.preventDefault();
    actions[(index + (event.key === 'ArrowDown' ? 1 : -1) + actions.length) % actions.length]?.focus();
  });
  return el('section', { 'aria-labelledby': 'view-title' }, content);
};
