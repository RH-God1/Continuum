/** @typedef {{id: string, ok: boolean, detail: string}} ValidatorRow */

/** @param {readonly ValidatorRow[]} rows */
export const failedValidators = (rows) => rows.filter(({ ok }) => !ok);

/** @param {readonly ValidatorRow[]} rows */
export const allValidatorsPass = (rows) =>
  rows.length > 0 && failedValidators(rows).length === 0;

