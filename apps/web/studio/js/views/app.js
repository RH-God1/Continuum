import { el } from '../dom.js';
import { renderMemory } from './memory.js';
import { renderToday } from './today.js';
import { renderWorking } from './working.js';

/** @param {{state:object,t:(key:string,params?:object)=>string,locale:string,onNavigate:(route:string)=>void,onHelp:()=>void,onRefresh:()=>void,onContinue:(card:object,source:HTMLElement)=>void,onFilter:(patch:object)=>void,onProof:(ref:string,source:HTMLElement)=>void,onResult:(task:object,source:HTMLElement)=>void,onTaskProof:(task:object,source:HTMLElement)=>void}} options */
export const renderAppView = (options) => {
  const { state, t, locale } = options;
  if (state.route === 'today') {
    return renderToday({
      state,
      t,
      locale,
      onContinue: options.onContinue,
      onRefresh: options.onRefresh,
      onHelp: options.onHelp,
      onApproveProposal: options.onApproveProposal,
      onDeclineProposal: options.onDeclineProposal,
      onReviewPending: options.onReviewPending,
      onBoundary: options.onBoundary,
    });
  }
  if (state.route === 'working') {
    return renderWorking({
      state,
      t,
      locale,
      onNavigate: options.onNavigate,
      onHelp: options.onHelp,
      onResult: options.onResult,
      onProof: options.onTaskProof,
    });
  }
  if (state.route === 'memory') {
    return renderMemory({
      state,
      t,
      locale,
      onFilter: options.onFilter,
      onProof: options.onProof,
      onRefresh: options.onRefresh,
      onHelp: options.onHelp,
      onRemember: options.onRemember,
      onRetract: options.onRetract,
      onSupersede: options.onSupersede,
    });
  }
  return el('section', { 'aria-labelledby': 'view-title' }, [
    el('h1', { id: 'view-title', text: t('app.loadError') }),
  ]);
};
