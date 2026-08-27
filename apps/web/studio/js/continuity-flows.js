import { el } from './dom.js';
import { button } from './components/button.js';
import { createSheet } from './components/sheet.js';
import { renderAuthorizations } from './views/authorizations.js';
import { renderDecline } from './views/decline.js';

/**
 * Phase G2 flows — proposals (C1–C4), boundaries (D4/FB1–FB3) and
 * authorizations (AU2). Every handler is a thin, honest bridge: the server
 * decides; Studio refreshes and shows the consequence.
 * @param {{api:object,store:object,t:(key:string,params?:object)=>string,locale:()=>string,surfaceHost:object,refresh:()=>Promise<void>,navigate:(route:string)=>void,showToast:(message:string)=>void,openPrepared:(ref:string,source:HTMLElement)=>Promise<void>}} options
 */
export const createContinuityFlows = (options) => {
  const { api, store, t, surfaceHost } = options;
  const busy = async (source, work) => {
    if (source) { source.disabled = true; source.setAttribute('aria-busy', 'true'); }
    try {
      await work();
      await options.refresh();
    } catch (error) {
      store.setState({ error });
    } finally {
      if (source) { source.disabled = false; source.removeAttribute('aria-busy'); }
    }
  };
  const approveProposal = (proposal, source) => busy(source, async () => {
    await api.approveProposal(proposal.id);
    options.showToast(t('proposal.approved'));
  });
  const declineProposal = (proposal, source) => surfaceHost.mount(renderDecline({
    proposal,
    t,
    onDecline: async (reason) => {
      try {
        const response = await api.declineProposal(proposal.id, reason);
        await options.refresh();
        return { candidate: response.candidateConstraint ?? null };
      } catch (error) {
        store.setState({ error });
        return { candidate: null };
      }
    },
    onConfirmCandidate: async (candidate) => {
      await busy(null, async () => {
        await api.remember({ statement: candidate.statement, class: candidate.class, scopePath: candidate.scopePath, source: candidate.source, subject: candidate.subject });
        options.showToast(t('memory.remembered'));
      });
      surfaceHost.close();
    },
    onClose: surfaceHost.close,
  }), source);
  const remember = (body, source) => busy(source, async () => {
    await api.remember(body);
    options.showToast(t('memory.remembered'));
  });
  const retract = (constraint, source) => busy(source, async () => {
    await api.retractConstraint(constraint.id);
    options.showToast(t('memory.retracted'));
  });
  const supersede = (constraint, source) => {
    const statement = el('textarea', { rows: 2, 'aria-label': t('memory.supersede') });
    statement.value = constraint.statement;
    let submit;
    submit = button({ label: t('memory.supersede'), kind: 'primary', onPress: () => {
      const next = statement.value.trim();
      if (next.length === 0) return;
      surfaceHost.close();
      void busy(source, async () => {
        await api.supersedeConstraint(constraint.id, { statement: next });
        options.showToast(t('memory.remembered'));
      });
    } });
    surfaceHost.mount(createSheet({
      title: t('memory.supersede'),
      closeLabel: t('common.close'),
      kind: 'drawer',
      onClose: surfaceHost.close,
      children: [el('label', { className: 'field' }, [el('span', { text: t('memory.rememberStatement') }), statement]), el('div', { className: 'airlock__actions' }, [submit])],
    }), source);
  };
  // Lane scopes come from the continuity snapshot (one resolution per lane);
  // cards stay free of server paths (Studio API boundary).
  const scopesOf = () => Array.from(
    new Map((store.getState().continuity?.resolutions ?? []).map((r) => [r.scope, r.lane])),
    ([value, label]) => ({ value, label }),
  );
  const openAuthorizations = (source) => {
    const render = () => renderAuthorizations({
      continuity: store.getState().continuity,
      scopes: scopesOf(),
      t,
      locale: options.locale(),
      onGrant: (body, invoker) => void busy(invoker, async () => {
        await api.grantAuthorization(body);
        options.showToast(t('auth.granted'));
      }).then(() => surfaceHost.replaceTop(render(), invoker)),
      onRevoke: (id, invoker) => void busy(invoker, async () => {
        await api.revokeAuthorization(id);
        options.showToast(t('auth.revokedToast'));
      }).then(() => surfaceHost.replaceTop(render(), invoker)),
      onClose: surfaceHost.close,
    });
    surfaceHost.mount(render(), source);
  };
  // T1: the ONE pending card opens the first held confirmation in the airlock.
  const reviewPending = (cards, source) => {
    const first = cards.find((card) => card.prepared !== null);
    if (first !== undefined) void options.openPrepared(first.ref, source);
  };
  const boundary = () => options.navigate('memory');
  return Object.freeze({ approveProposal, declineProposal, remember, retract, supersede, openAuthorizations, reviewPending, boundary });
};

/** E1 — a calm banner when /api/health is not `ok`; hidden otherwise. */
export const applyHealthBanner = (banner, health, t) => {
  if (health === null || health.state === 'ok') { banner.hidden = true; banner.textContent = ''; return; }
  banner.hidden = false;
  banner.textContent = health.state === 'recovering' ? t('health.recovering') : t('health.degraded', { detail: health.detail ?? health.engine ?? '' });
};
