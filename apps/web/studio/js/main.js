import { createApi } from './api.js';
import { replace, required } from './dom.js';
import { createI18n } from './i18n.js';
import { createStore } from './store.js';
import { createStudioFlows } from './flows.js';
import { applyHealthBanner, createContinuityFlows } from './continuity-flows.js';
import { createSurfaceHost } from './surfaces.js';
import {
  bindNotifyButton,
  bindTransitionNotices,
  readNotifyPreference,
} from './notifications.js';
import { renderAppView } from './views/app.js';
import { renderHelp } from './views/help.js';
import { renderProof } from './views/proof.js';
import { toast } from './components/toast.js';

const ROUTES = Object.freeze(['today', 'working', 'memory']);
const TAB_KEY = 'continuum.studio.tab';
const THEME_KEY = 'continuum.studio.theme';
const i18n = createI18n();
const api = createApi();
const main = required(document, '#studio-main');
const surfaceRoot = required(document, '#surface-root');
const toastRoot = required(document, '#toast-root');
const surfaceHost = createSurfaceHost(surfaceRoot);

const safeStorage = (operation, fallback = null) => {
  try {
    return operation(localStorage);
  } catch {
    return fallback;
  }
};

const storedTab = safeStorage((storage) => storage.getItem(TAB_KEY));
const routeFromHash = () => {
  const candidate = location.hash.slice(1);
  if (ROUTES.includes(candidate)) return candidate;
  return ROUTES.includes(storedTab) ? storedTab : 'today';
};

const storedTheme = safeStorage((storage) => storage.getItem(THEME_KEY));
const systemTheme = matchMedia('(prefers-color-scheme: dark)').matches
  ? 'dark'
  : 'light';

export const studioStore = createStore({
  route: routeFromHash(),
  theme: storedTheme === 'dark' || storedTheme === 'light'
    ? storedTheme
    : systemTheme,
  locale: 'en',
  mode: 'demo',
  status: null,
  cards: [],
  memories: [],
  tasks: [],
  memoryProject: 'all',
  memoryLane: 'all',
  // Browser notifications are OFF until the owner presses the bell.
  notify: readNotifyPreference(safeStorage),
  // Phase G2: boundaries, proposals, authorizations, outcomes; /api/health.
  continuity: null,
  health: null,
  error: null,
});

const translateShell = () => {
  document.title = i18n.t('app.title');
  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.textContent = i18n.t(element.dataset.i18n);
  }
  for (const element of document.querySelectorAll('[data-i18n-aria-label]')) {
    element.setAttribute('aria-label', i18n.t(element.dataset.i18nAriaLabel));
  }
};

const showToast = (message) => {
  const item = toast({ message });
  toastRoot.append(item);
  required(document, '#announcer').textContent = message;
  window.setTimeout(() => item.remove(), 3_000);
};

const openHelp = () => surfaceHost.push(
  renderHelp({ t: i18n.t, onClose: surfaceHost.close }),
  document.activeElement,
);

const openProof = (data, source) => surfaceHost.push(
  renderProof({
    ...data,
    t: i18n.t,
    onClose: surfaceHost.close,
    onCopied: (ok) => showToast(i18n.t(ok ? 'proof.copied' : 'toast.copyFailed')),
  }),
  source,
);

const renderView = (state) => {
  replace(main, [renderAppView({
    state,
    t: i18n.t,
    locale: i18n.locale(),
    onNavigate: navigate,
    onHelp: openHelp,
    onRefresh: () => void refresh(),
    onContinue: (card, source) => {
      if (card.state === 'settled') {
        // A settled card opens its own result; Working is the fallback only
        // when the projection does not list the task (no journey dead-end).
        const task = state.tasks.find(
          (entry) => card.task !== null && entry.key.copy === card.task.key.copy,
        );
        if (task !== undefined && task.resultAvailable) void flows.openResult(task, source);
        else navigate('working');
      } else if (card.state === 'refused') flows.openRefusal(card, source);
      else void flows.openCard(card.ref, source);
    },
    onFilter: (patch) => studioStore.setState(patch),
    onProof: (ref, source) => openProof(api.memoryProof(ref), source),
    onResult: (task, source) => void flows.openResult(task, source),
    onTaskProof: (task, source) => openProof(
      { proof: task.proof, raw: { display: task.outbound } },
      source,
    ),
    onApproveProposal: continuity.approveProposal,
    onDeclineProposal: continuity.declineProposal,
    onReviewPending: continuity.reviewPending,
    onRemember: continuity.remember,
    onRetract: continuity.retract,
    onSupersede: continuity.supersede,
  })]);
  main.setAttribute('aria-busy', 'false');
  for (const button of document.querySelectorAll('[data-route]')) {
    const current = button.dataset.route === state.route;
    button.toggleAttribute('aria-current', current);
    if (current) button.setAttribute('aria-current', 'page');
  }
};

const applyTheme = (theme) => {
  document.documentElement.dataset.theme = theme;
  const nextLabel = theme === 'dark' ? 'shell.lightTheme' : 'shell.darkTheme';
  required(document, '#theme-button').setAttribute('aria-label', i18n.t(nextLabel));
};

const applyMode = (mode) => {
  const strip = required(document, '#mode-strip');
  strip.dataset.mode = mode;
  const label = required(strip, 'strong');
  const sentence = required(strip, 'span');
  label.textContent = i18n.t(`mode.${mode}Label`);
  sentence.textContent = i18n.t(`mode.${mode}`);
};

const applyStatusSummary = (status) => {
  const values = status === null ? [] : [
    status.connectionOk,
    status.bindingOk,
    status.brokerOk,
    status.capOk,
    status.modeOk,
  ];
  required(document, '#status-button').textContent =
    `${String(values.filter(Boolean).length)}/${String(values.length || 5)}`;
};

const navigate = (route) => {
  if (!ROUTES.includes(route)) return;
  safeStorage((storage) => storage.setItem(TAB_KEY, route));
  if (location.hash !== `#${route}`) location.hash = route;
  studioStore.setState({ route });
};

const refresh = async () => {
  if (document.hidden) return;
  try {
    const status = await api.status();
    const [cards, memories, tasks, continuityState, health] = await Promise.all([
      api.cards(),
      api.memories(),
      api.tasks(),
      api.continuity().catch(() => null),
      api.health().catch(() => null),
    ]);
    studioStore.setState({
      status, cards, memories, tasks, continuity: continuityState, health, mode: status.mode, error: null,
    });
    // First successful load: views stop showing their loading heading.
    main.dataset.loaded = 'true';
  } catch (error) {
    studioStore.setState({ error });
  }
};

const flows = createStudioFlows({
  api,
  store: studioStore,
  t: i18n.t,
  locale: i18n.locale,
  surfaceHost,
  refresh,
  navigate,
  openProof,
});

const continuity = createContinuityFlows({
  api,
  store: studioStore,
  t: i18n.t,
  locale: i18n.locale,
  surfaceHost,
  refresh,
  navigate,
  showToast,
  openPrepared: flows.openPrepared,
});

const pollDelay = () =>
  studioStore.getState().tasks.some(({ state }) =>
    ['authorized', 'started', 'completion_unknown', 'reconciling'].includes(state),
  ) ? 2_000 : 10_000;

const poll = async () => {
  await refresh();
  window.setTimeout(poll, pollDelay());
};

const bindShell = () => {
  for (const button of document.querySelectorAll('[data-route]')) {
    button.addEventListener('click', () => navigate(button.dataset.route));
  }
  addEventListener('hashchange', () => navigate(routeFromHash()));
  addEventListener('keydown', (event) => {
    if (!event.metaKey || event.altKey || event.ctrlKey) return;
    const route = ROUTES[Number(event.key) - 1];
    if (route !== undefined) {
      event.preventDefault();
      navigate(route);
    }
  });
  required(document, '#theme-button').addEventListener('click', () => {
    const theme = studioStore.getState().theme === 'dark' ? 'light' : 'dark';
    safeStorage((storage) => storage.setItem(THEME_KEY, theme));
    studioStore.setState({ theme });
  });
  required(document, '#language-button').addEventListener('click', async () => {
    const locale = i18n.locale() === 'en' ? 'zh-Hans' : 'en';
    await i18n.setLocale(locale);
    studioStore.setState({ locale });
    translateShell();
    renderView(studioStore.getState());
  });
  const statusButton = required(document, '#status-button');
  statusButton.addEventListener('click', () => flows.openPreflight(statusButton));
  required(document, '#help-button').addEventListener('click', openHelp);
  const authButton = required(document, '#auth-button');
  authButton.addEventListener('click', () => continuity.openAuthorizations(authButton));
  bindNotifyButton({
    button: required(document, '#notify-button'),
    store: studioStore,
    t: i18n.t,
    showToast,
    safeStorage,
  });
};

const boot = async () => {
  await i18n.init();
  studioStore.setState({ locale: i18n.locale() });
  translateShell();
  bindShell();
  studioStore.subscribe((state) => {
    applyTheme(state.theme);
    applyMode(state.mode);
    applyStatusSummary(state.status);
    applyHealthBanner(required(document, '#health-banner'), state.health, i18n.t);
    renderView(state);
  });
  applyTheme(studioStore.getState().theme);
  applyMode(studioStore.getState().mode);
  navigate(studioStore.getState().route);
  renderView(studioStore.getState());
  // E1.2 — aria-live + toast on every transition; gated browser notification.
  bindTransitionNotices({ store: studioStore, t: i18n.t, showToast });
  window.setInterval(() => {
    if (!document.hidden && studioStore.getState().route === 'working') {
      renderView(studioStore.getState());
    }
  }, 500);
  void poll();
};

void boot().catch(() => {
  main.setAttribute('aria-busy', 'false');
  main.dataset.boot = 'failed';
});
