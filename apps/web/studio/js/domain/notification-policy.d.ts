export declare const NOTIFY_STORAGE_KEY: string;
export declare const transitionKind: (state: string) => 'settled' | 'refused' | 'progress';
export interface StudioTransition {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly kind: 'settled' | 'refused' | 'progress';
  readonly title: string;
}
export declare const detectTransitions: (
  previous: readonly { readonly key: { readonly copy: string }; readonly state: string; readonly title?: string }[],
  next: readonly { readonly key: { readonly copy: string }; readonly state: string; readonly title?: string }[],
) => readonly StudioTransition[];
export declare const shouldNotifyBrowser: (input: {
  readonly kind: string;
  readonly hidden: boolean;
  readonly permission: string;
  readonly enabled: boolean;
}) => boolean;
export declare const notifyPreferenceFromStorage: (stored: unknown) => boolean;
