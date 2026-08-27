/**
 * E1.2 — transition notices and the browser-notification bell.
 *
 * Every task/card transition is announced through the polite live region and
 * an in-page toast. A browser Notification fires only for settled/refused
 * while the tab is hidden, and only after the owner pressed the bell and the
 * browser granted permission (OFF by default; permission is requested from
 * the bell's own click handler and nowhere else).
 */
import {
  NOTIFY_STORAGE_KEY,
  detectTransitions,
  notifyPreferenceFromStorage,
  shouldNotifyBrowser,
} from './domain/notification-policy.js';
import { stateDisplay } from './domain/state-display.js';

/** @param {(operation:(storage:Storage)=>unknown, fallback?:unknown)=>unknown} safeStorage */
export const readNotifyPreference = (safeStorage) =>
  notifyPreferenceFromStorage(safeStorage((storage) => storage.getItem(NOTIFY_STORAGE_KEY)));

/** @param {{store:object, t:(key:string,params?:object)=>string, showToast:(message:string)=>void}} options */
export const bindTransitionNotices = ({ store, t, showToast }) => {
  let previousTasks = null;
  let previousCards = null;
  return store.subscribe((state) => {
    const transitions = previousTasks === null ? [] : [
      ...detectTransitions(previousTasks, state.tasks),
      ...detectTransitions(previousCards ?? [], state.cards).filter(
        (transition) => transition.kind === 'refused',
      ),
    ];
    previousTasks = state.tasks;
    previousCards = state.cards;
    for (const transition of transitions) {
      const display = stateDisplay(transition.to);
      const sentence = t(display.narrativeKey);
      const message = transition.kind === 'progress'
        ? t('toast.progress', { sentence })
        : t(`toast.${transition.kind}`, { title: transition.title || t(display.labelKey) });
      showToast(message);
      if (shouldNotifyBrowser({
        kind: transition.kind,
        hidden: document.hidden,
        permission: globalThis.Notification?.permission ?? 'unsupported',
        enabled: state.notify,
      })) {
        try {
          new Notification(t('notify.title'), { body: message, tag: transition.key });
        } catch {
          // A blocked constructor must never break the page.
        }
      }
    }
  });
};

/** @param {{button:HTMLElement, store:object, t:(key:string)=>string, showToast:(message:string)=>void, safeStorage:(operation:(storage:Storage)=>unknown)=>unknown}} options */
export const bindNotifyButton = ({ button, store, t, showToast, safeStorage }) => {
  const reflect = (enabled) => {
    button.setAttribute('aria-pressed', String(enabled));
    button.setAttribute('aria-label', t(enabled ? 'notify.disableLabel' : 'notify.enableLabel'));
  };
  reflect(store.getState().notify);
  store.subscribe((state) => reflect(state.notify));
  button.addEventListener('click', async () => {
    if (store.getState().notify) {
      safeStorage((storage) => storage.setItem(NOTIFY_STORAGE_KEY, 'off'));
      store.setState({ notify: false });
      showToast(t('notify.disabled'));
      return;
    }
    if (typeof globalThis.Notification !== 'function') {
      showToast(t('notify.unsupported'));
      return;
    }
    // Permission is requested only here, from the owner's own gesture.
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      showToast(t('notify.denied'));
      return;
    }
    safeStorage((storage) => storage.setItem(NOTIFY_STORAGE_KEY, 'on'));
    store.setState({ notify: true });
    showToast(t('notify.enabled'));
  });
};
