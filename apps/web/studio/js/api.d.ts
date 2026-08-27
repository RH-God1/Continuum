export interface StudioCardView {
  readonly ref: string;
  readonly title: string;
  readonly platform: string;
  readonly state: string;
  readonly [key: string]: unknown;
}
export interface StudioPreparationView {
  readonly ref: string;
  readonly validators: readonly {
    readonly id: string;
    readonly ok: boolean;
    readonly detail: string;
  }[];
  readonly [key: string]: unknown;
}
export declare const createApi: (options?: {
  readonly baseUrl?: string;
  readonly fetcher?: typeof fetch;
}) => {
  readonly status: () => Promise<Record<string, unknown>>;
  readonly cards: () => Promise<readonly StudioCardView[]>;
  readonly prepareCard: (ref: string) => Promise<StudioPreparationView>;
  readonly confirm: (ref: string) => Promise<Record<string, unknown>>;
};
