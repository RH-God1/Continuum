export type StudioStateHue =
  | 'waiting'
  | 'recovering'
  | 'settled'
  | 'refused'
  | 'neutral';

export interface StateDisplay {
  readonly labelKey: string;
  readonly hue: StudioStateHue;
  readonly narrativeKey: string;
}

export declare const BACKEND_STATES: readonly string[];
export declare const stateDisplay: (state: string) => StateDisplay;

