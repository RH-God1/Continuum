import { createApi } from './api.js';
import { el, replace, required } from './dom.js';
import { createI18n } from './i18n.js';
import { createStore } from './store.js';

const ROUTES = Object.freeze(['today', 'working', 'memory']);
const TAB_KEY = 'continuum.studio.tab';
const THEME_KEY = 'continuum.studio.theme';
const i18n = createI18n();
const api = createApi();
const main = required(document, '#studio-main');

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
    renderFoundation(studioStore.getState());
  });
  for (const id of ['status-button', 'help-button']) {
    required(document, `#${id}`).addEventListener('click', () =>
      dispatchEvent(new CustomEvent(`studio:${id.replace('-button', '')}`)),
    );
  }
};

const boot = async () => {
  await i18n.init();
  studioStore.setState({ locale: i18n.locale() });
  translateShell();
  bindShell();
  studioStore.subscribe((state) => {
    applyTheme(state.theme);
    applyMode(state.mode);
    renderFoundation(state);
  });
  applyTheme(studioStore.getState().theme);
  applyMode(studioStore.getState().mode);
  navigate(studioStore.getState().route);
  renderFoundation(studioStore.getState());
  void poll();
};

void boot().catch(() => {
  main.setAttribute('aria-busy', 'false');
  main.dataset.boot = 'failed';
});
