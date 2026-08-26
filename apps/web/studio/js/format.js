/** @param {string | number | Date} value @param {string} locale */
export const formatClock = (value, locale) =>
  new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value));

/** @param {number} elapsedMs @param {string} locale */
export const formatElapsed = (elapsedMs, locale) => {
  const seconds = Math.max(0, Math.floor(elapsedMs / 1000));
  if (seconds < 60) return new Intl.NumberFormat(locale).format(seconds) + 's';
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${new Intl.NumberFormat(locale).format(minutes)}m ${new Intl.NumberFormat(locale).format(remainder)}s`;
};

/** @param {number} value @param {string} locale */
export const formatNumber = (value, locale) =>
  new Intl.NumberFormat(locale).format(value);

/** @param {string | number | Date} value @param {string} locale */
export const relativeTitle = (value, locale) => {
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (Math.abs(seconds) < 60) return formatter.format(seconds, 'second');
  return formatter.format(Math.round(seconds / 60), 'minute');
};

