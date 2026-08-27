export interface StudioCardView {
  readonly ref: string;
  readonly title: string;
  readonly platform: string;
  readonly state: string;
  readonly refusal: null | { readonly reasonKey: string; readonly [key: string]: unknown };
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
export interface StudioMemoryView {
  readonly ref: string;
  readonly sources: readonly { readonly visible: string; readonly copy: string }[];
  readonly proof: {
    readonly receipt: { readonly visible: string; readonly copy: string };
    readonly journal: { readonly visible: string; readonly copy: string };
    readonly anchor: { readonly visible: string; readonly copy: string };
    readonly raw: { readonly visible: string; readonly copy: string };
  };
  readonly [key: string]: unknown;
}
export interface StudioTaskView {
  readonly ref: string;
  readonly outbound: Record<string, unknown>;
  readonly [key: string]: unknown;
}
export interface StudioResultView {
  readonly draft: { readonly title: string; readonly description: string };
  readonly memories: readonly { readonly visible: string; readonly copy: string }[];
  readonly [key: string]: any;
}
export declare const createApi: (options?: {
  readonly baseUrl?: string;
  readonly fetcher?: typeof fetch;
}) => {
  readonly status: () => Promise<Record<string, unknown>>;
  readonly cards: () => Promise<readonly StudioCardView[]>;
  readonly memories: () => Promise<readonly StudioMemoryView[]>;
  readonly memoryProof: (ref: string) => Record<string, any>;
  readonly tasks: () => Promise<readonly StudioTaskView[]>;
  readonly result: (ref: string) => Promise<StudioResultView>;
  readonly prepareCard: (ref: string) => Promise<StudioPreparationView>;
  readonly discard: (ref: string) => Promise<{ readonly disposition: string }>;
  readonly confirm: (ref: string) => Promise<Record<string, unknown>>;
};
