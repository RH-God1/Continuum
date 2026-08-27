const PRIVATE_ID =
  /\b(?:wsp|usr|scr|acn|req|sim|mem|src|mtp|cns|dlg|prp|min|wob)_[A-Za-z0-9_-]+\b/gu;
const ALIAS = /\bctm-[A-Za-z0-9_-]+\b/gu;
const UUID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/giu;
const LOCAL_PATH = /\/Users\/[^\n\s"'<>]+/gu;
const FULL_DIGEST = /\b(?:sha256:)?[0-9a-f]{32,}\b/giu;
const BALANCE_DECIMAL = /\b-?\d+\.\d{4,}\b/gu;
const PROTECTED_AMOUNT_KEY =
  /balance|credit|cognition|amount|spend|cost|price|meter/iu;
const PROTECTED_ID_KEY =
  /workspaceId|userId|actionId|requestId|simulationId|scratchId|mindId|alias/iu;

/** @param {unknown} value */
export const redactText = (value) =>
  String(value ?? '')
    .replace(LOCAL_PATH, '[local path protected]')
    .replace(PRIVATE_ID, '[protected identifier]')
    .replace(ALIAS, '[protected alias]')
    .replace(UUID, '[protected identifier]')
    .replace(FULL_DIGEST, '[proof available]')
    .replace(BALANCE_DECIMAL, '[protected amount]');

/** @param {unknown} value @param {string} key */
export const redactValue = (value, key = '') => {
  if (PROTECTED_AMOUNT_KEY.test(key)) return '[protected amount]';
  if (PROTECTED_ID_KEY.test(key)) return '[protected identifier]';
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map((entry) => redactValue(entry));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([entryKey, entry]) => [
        entryKey,
        redactValue(entry, entryKey),
      ]),
    );
  }
  return value;
};

const visibleProof = (value) => {
  if (value.length <= 16) return redactText(value);
  const prefix = value.slice(0, 8).replaceAll('_', '·').replace('ctm-', 'ctm·');
  return `${prefix}…${value.slice(-4)}`;
};

/** @param {unknown} value */
export const proofValue = (value) => {
  const copy = String(value ?? '');
  return Object.freeze({ visible: visibleProof(copy), copy });
};
