export interface ClientValidatorRow {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: string;
}

export declare const failedValidators: (
  rows: readonly ClientValidatorRow[],
) => readonly ClientValidatorRow[];

export declare const allValidatorsPass: (
  rows: readonly ClientValidatorRow[],
) => boolean;

