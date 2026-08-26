export interface StudioStore<T extends Record<string, unknown>> {
  readonly getState: () => Readonly<T>;
  readonly setState: (
    update: Partial<T> | ((current: Readonly<T>) => T),
  ) => Readonly<T>;
  readonly subscribe: (
    subscriber: (state: Readonly<T>) => void,
  ) => () => boolean;
}

export declare const createStore: <T extends Record<string, unknown>>(
  initialState: T,
) => Readonly<StudioStore<T>>;

