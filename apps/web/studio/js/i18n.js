const SUPPORTED_LOCALES = Object.freeze(['en', 'zh-Hans']);
const STORAGE_KEY = 'continuum.studio.locale';

/** @param {string | undefined} language */
export const resolveLocale = (language) =>
  typeof language === 'string' && language.toLowerCase().startsWith('zh')
    ? 'zh-Hans'
    : 'en';

/** @param {string} template @param {Record<string, string | number>} params */
export const interpolate = (template, params = {}) =>
  template.replace(/\{([a-zA-Z0-9_]+)\}/gu, (_match, key) => {
    if (!(key in params)) throw new Error(`Missing i18n parameter: ${key}`);
    return String(params[key]);
  });

const safeStoredLocale = (storage) => {
  try {
    const value = storage?.getItem(STORAGE_KEY);
    return SUPPORTED_LOCALES.includes(value) ? value : null;
  } catch {
    return null;
  }
};

const persistLocale = (storage, locale) => {
  try {
    storage?.setItem(STORAGE_KEY, locale);
  } catch {
    // Storage may be denied; the active in-memory locale still works.
  }
};

/**
 * @param {{fetcher?: typeof fetch, storage?: Storage, browserLanguage?: string}} options
 */
export const createI18n = (options = {}) => {
  const fetcher = options.fetcher ?? globalThis.fetch?.bind(globalThis);
  const storage = options.storage ?? globalThis.localStorage;
  const browserLanguage =
    options.browserLanguage ?? globalThis.navigator?.language;
  let locale = safeStoredLocale(storage) ?? resolveLocale(browserLanguage);
  /** @type {Readonly<Record<string, string>>} */
  let messages = Object.freeze({});

  const load = async (nextLocale) => {
    if (fetcher === undefined) throw new Error('Locale fetch is unavailable.');
    const response = await fetcher(
      new URL(`../i18n/${nextLocale}.json`, import.meta.url),
    );
    if (!response.ok) throw new Error(`Locale load failed: ${nextLocale}`);
    messages = Object.freeze(await response.json());
    locale = nextLocale;
    document.documentElement.lang = nextLocale;
    return locale;
  };

  return Object.freeze({
    init: () => load(locale),
    locale: () => locale,
    setLocale: async (nextLocale) => {
      if (!SUPPORTED_LOCALES.includes(nextLocale)) {
        throw new Error(`Unsupported locale: ${nextLocale}`);
      }
      await load(nextLocale);
      persistLocale(storage, nextLocale);
      return locale;
    },
    t: (key, params = {}) => {
      const template = messages[key];
      if (typeof template !== 'string') throw new Error(`Missing i18n key: ${key}`);
      return interpolate(template, params);
    },
  });
};

export const i18nStorageKey = STORAGE_KEY;

