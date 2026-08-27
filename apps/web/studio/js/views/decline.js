import { el, replace } from '../dom.js';
import { button } from '../components/button.js';
import { createSheet } from '../components/sheet.js';

/**
 * Decline flow (Phase G2 · FB1): optional reason → the server returns a
 * candidate boundary → one tap confirms, edits, or dismisses. Only confirm
 * commits, and it commits a boundary — never a permission (INV-3).
 * @param {{proposal:object, t:(key:string,params?:object)=>string, onDecline:(reason:string|null)=>Promise<{candidate:object|null}>, onConfirmCandidate:(candidate:object)=>Promise<void>, onClose:()=>void}} options
 */
export const renderDecline = ({ proposal, t, onDecline, onConfirmCandidate, onClose }) => {
  const body = el('div', { className: 'decline-body' });
  const reason = el('textarea', { rows: 2, 'aria-label': t('proposal.declineReason') });
  let declineButton;
  const showCandidate = (candidate) => {
    if (candidate === null) { onClose(); return; }
    const statement = el('textarea', { rows: 2, 'aria-label': t('proposal.candidateEdit'), value: candidate.statement });
    statement.value = candidate.statement;
    let confirm;
    let dismiss;
    confirm = button({ label: t('proposal.candidateConfirm'), kind: 'primary', onPress: async () => {
      confirm.disabled = true;
      await onConfirmCandidate({ ...candidate, statement: statement.value.trim() || candidate.statement });
    } });
    dismiss = button({ label: t('proposal.candidateDismiss'), kind: 'quiet', onPress: onClose });
    replace(body, [
      el('h3', { text: t('proposal.candidateTitle') }),
      el('p', { className: 'secondary', text: t('proposal.candidateIntro') }),
      el('label', { className: 'field' }, [el('span', { text: t('proposal.candidateEdit') }), statement]),
      el('div', { className: 'airlock__actions' }, [dismiss, confirm]),
    ]);
    queueMicrotask(() => confirm.focus());
  };
  declineButton = button({ label: t('proposal.declineConfirm'), kind: 'primary', onPress: async () => {
    declineButton.disabled = true;
    const trimmed = reason.value.trim();
    const { candidate } = await onDecline(trimmed.length === 0 ? null : trimmed);
    showCandidate(candidate);
  } });
  replace(body, [
    el('p', { text: `${proposal.whyThis}` }),
    el('label', { className: 'field' }, [el('span', { text: t('proposal.declineReason') }), reason]),
    el('div', { className: 'airlock__actions' }, [button({ label: t('common.close'), onPress: onClose }), declineButton]),
  ]);
  return createSheet({
    title: `${t('proposal.decline')} · ${proposal.lane}`,
    closeLabel: t('common.close'),
    kind: 'refusal',
    onClose,
    children: [body],
  });
};
