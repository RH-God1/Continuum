export type StudioLocale = 'en' | 'zh-Hans';

export declare const resolveLocale: (
  language: string | undefined,
) => StudioLocale;

export declare const interpolate: (
  template: string,
  params?: Readonly<Record<string, string | number>>,
) => string;

export declare const createI18n: (options?: {
  readonly fetcher?: typeof fetch;
  readonly storage?: Storage;
  readonly browserLanguage?: string;
}) => Readonly<{
  init: () => Promise<StudioLocale>;
  locale: () => StudioLocale;
  setLocale: (locale: StudioLocale) => Promise<StudioLocale>;
  t: (
    key: string,
    params?: Readonly<Record<string, string | number>>,
  ) => string;
}>;

export declare const i18nStorageKey: string;

