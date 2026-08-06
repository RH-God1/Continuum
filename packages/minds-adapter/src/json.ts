const fail = (message: string): never => {
  throw new Error(message);
};

const JSON_FENCE = /^```(?:json)?[\t ]*\r?\n([\s\S]*?)\r?\n```$/iu;
const LOOKS_LIKE_HTML = /^\s*<(?:p|div|pre|code|section|article|span)\b/iu;

/**
 * The Minds platform delivers replies as HTML fragments (observed live:
 * `<p>…</p>` paragraphs with entity-encoded quotes). A compliant Mind whose
 * only content is one JSON object still arrives wrapped, so the wrapper is
 * treated as transport framing and removed before the strict single-JSON
 * rule applies. Prose around the JSON — HTML or not — still fails: after
 * unwrapping, the entire remaining text must parse as exactly one JSON value.
 */
const htmlFragmentToText = (html: string): string =>
  html
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(?:p|div|pre|li|section|article|h[1-6])>/giu, '\n')
    .replace(/<[^>]+>/gu, '')
    .replace(/&nbsp;/giu, ' ')
    .replace(/&quot;/giu, '"')
    .replace(/&#0*39;|&apos;/giu, "'")
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&amp;/giu, '&');

const tryParseCandidate = (text: string): unknown | typeof PARSE_FAILED => {
  const fenced = JSON_FENCE.exec(text);
  const candidate = (fenced?.[1] ?? text).trim();
  if (candidate.length === 0) return PARSE_FAILED;
  try {
    return JSON.parse(candidate) as unknown;
  } catch {
    return PARSE_FAILED;
  }
};

const PARSE_FAILED = Symbol('minds-reply-parse-failed');

export const parseSingleJsonReply = (rawReply: string): unknown => {
  const trimmed = rawReply.trim();
  if (trimmed.length === 0) return fail('Minds reply is empty');
  const direct = tryParseCandidate(trimmed);
  if (direct !== PARSE_FAILED) return direct;
  if (LOOKS_LIKE_HTML.test(trimmed)) {
    const unwrapped = htmlFragmentToText(trimmed).trim();
    const fromHtml = tryParseCandidate(unwrapped);
    if (fromHtml !== PARSE_FAILED) return fromHtml;
  }
  return fail('Minds reply must be exactly one JSON value');
};
