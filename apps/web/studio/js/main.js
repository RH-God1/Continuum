import { createApi } from './api.js';
import { el, replace, required } from './dom.js';
import { createI18n } from './i18n.js';
import { createStore } from './store.js';
import { createSurfaceHost } from './surfaces.js';
import { stateDisplay } from './domain/state-display.js';
import { renderAirlock } from './views/airlock.js';
import { renderToday } from './views/today.js';
import { renderWorking } from './views/working.js';
import { renderPreflight } from './views/preflight.js';

const ROUTES = Object.freeze(['today', 'working', 'memory']);
const TAB_KEY = 'continuum.studio.tab';
const THEME_KEY = 'continuum.studio.theme';
const i18n = createI18n();
const api = createApi();
const main = required(document, '#studio-main');
const surfaceRoot = required(document, '#surface-root');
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

const renderFoundation = (state) => {
  const key = `${state.route}.title`;
  replace(main, [
    el('section', { 'aria-labelledby': 'view-title' }, [
      el('h1', { id: 'view-title', text: i18n.t(key) }),
      el('p', {
        className: 'boot-message',
        text: i18n.t(`${state.route}.intro`),
      }),
    ]),
  ]);
  main.setAttribute('aria-busy', 'false');
  for (const button of document.querySelectorAll('[data-route]')) {
    const current = button.dataset.route === state.route;
    button.toggleAttribute('aria-current', current);
    if (current) button.setAttribute('aria-current', 'page');
  }
};

const openHelp = () => dispatchEvent(new CustomEvent('studio:help'));

const openPreflight = (invoker) => surfaceHost.mount(
  renderPreflight({
    status: studioStore.getState().status,
    t: i18n.t,
    onClose: surfaceHost.close,
  }),
  invoker,
);

const renderView = (state) => {
  if (state.route === 'memory') return renderFoundation(state);
  const shared = { state, t: i18n.t, locale: i18n.locale(), onHelp: openHelp };
  const view = state.route === 'today'
    ? renderToday({
        ...shared,
        onContinue: (card, source) => {
          if (card.state === 'settled') navigate('working');
          else void openCard(card.ref, source);
        },
        onRefresh: () => void refresh(),
      })
    : renderWorking({ ...shared, onNavigate: navigate });
  replace(main, [view]);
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
    const [cards, memories, tasks] = await Promise.all([
      api.cards(),
      api.memories(),
      api.tasks(),
    ]);
    studioStore.setState({ status, cards, memories, tasks, mode: status.mode, error: null });
  } catch (error) {
    studioStore.setState({ error });
  }
};

const showAirlock = (preparation, invoker, busy = false) => surfaceHost.mount(
  renderAirlock({
    preparation,
    t: i18n.t,
    locale: i18n.locale(),
    busy,
    onClose: surfaceHost.close,
    onConfirm: () => void confirmPreparation(preparation, invoker),
    onProof: () => dispatchEvent(new CustomEvent('studio:proof', {
      detail: { preparation },
    })),
  }),
  invoker,
);

const confirmPreparation = async (preparation, invoker) => {
  showAirlock(preparation, invoker, true);
  try {
    await api.confirm(preparation.ref);
    surfaceHost.close();
    await refresh();
    navigate('working');
  } catch (error) {
    surfaceHost.close();
    studioStore.setState({ error });
  }
};

const openCard = async (ref, source) => {
  source.disabled = true;
  source.setAttribute('aria-busy', 'true');
  try {
    showAirlock(await api.prepareCard(ref), source);
  } catch (error) {
    studioStore.setState({ error });
  } finally {
    source.disabled = false;
    source.removeAttribute('aria-busy');
  }
};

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
  statusButton.addEventListener('click', () => openPreflight(statusButton));
  required(document, '#help-button').addEventListener('click', openHelp);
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
    renderView(state);
  });
  applyTheme(studioStore.getState().theme);
  applyMode(studioStore.getState().mode);
  navigate(studioStore.getState().route);
  renderView(studioStore.getState());
  let previousTaskState = null;
  studioStore.subscribe((state) => {
    const next = state.tasks[0]?.state ?? null;
    if (next !== null && next !== previousTaskState) {
      required(document, '#announcer').textContent = i18n.t(
        stateDisplay(next).narrativeKey,
      );
    }
    previousTaskState = next;
  });
  window.setInterval(() => {
    if (!document.hidden && studioStore.getState().route === 'working') {
      renderView(studioStore.getState());
    }
  }, 1_000);
  void poll();
};

void boot().catch(() => {
  main.setAttribute('aria-busy', 'false');
  main.dataset.boot = 'failed';
});
