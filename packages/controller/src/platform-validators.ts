/**
 * Deterministic, server-side checks for the creation platform contract that
 * leaves through a confirmed Minds task. These checks attest the outbound
 * request contract; they do not claim to validate a draft that does not yet
 * exist.
 */
import type { CreationPlatformContract } from './creation-context-template.js';

export interface PlatformValidatorRow {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: string;
}

const row = (
  id: string,
  ok: boolean,
  detail: string,
): PlatformValidatorRow => Object.freeze({ id, ok, detail });

const isContract = (value: unknown): value is CreationPlatformContract => {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<CreationPlatformContract>;
  return (
    typeof candidate.platform === 'string' &&
    typeof candidate.form === 'string' &&
    typeof candidate.lengthGuidance === 'string' &&
    Array.isArray(candidate.structure) &&
    candidate.structure.every((entry) => typeof entry === 'string') &&
    typeof candidate.tone === 'string'
  );
};

const includes = (value: string, fragment: string): boolean =>
  value.toLocaleLowerCase('en-US').includes(fragment);

const linkedinRows = (
  contract: CreationPlatformContract,
): readonly PlatformValidatorRow[] => [
  row(
    'linkedin.max_characters',
    includes(contract.lengthGuidance, 'at most 1,300 characters'),
    'LinkedIn contract limits the draft to 1,300 characters.',
  ),
  row(
    'linkedin.first_two_lines',
    includes(contract.lengthGuidance, 'first two lines must stand alone'),
    'LinkedIn contract keeps the first two lines standalone.',
  ),
  row(
    'linkedin.paragraph_count',
    contract.structure.some((entry) =>
      includes(entry, 'two to four short paragraphs'),
    ),
    'LinkedIn contract requires two to four short paragraphs.',
  ),
  row(
    'linkedin.hashtag_limit',
    contract.structure.some((entry) =>
      includes(entry, 'at most three hashtags'),
    ),
    'LinkedIn contract permits no more than three hashtags.',
  ),
  row(
    'linkedin.no_engagement_bait',
    includes(contract.tone, 'no engagement bait'),
    'LinkedIn contract prohibits engagement bait.',
  ),
];

const xRows = (
  contract: CreationPlatformContract,
): readonly PlatformValidatorRow[] => [
  row(
    'x.post_count',
    includes(contract.form, 'four to eight numbered posts'),
    'X contract requires four to eight posts.',
  ),
  row(
    'x.max_characters',
    includes(contract.lengthGuidance, 'at most 280 characters'),
    'X contract limits every post to 280 characters.',
  ),
  row(
    'x.one_idea_per_post',
    contract.structure.some((entry) => includes(entry, 'one idea per post')),
    'X contract keeps one idea in each post.',
  ),
  row(
    'x.no_clickbait',
    includes(contract.tone, 'no clickbait'),
    'X contract prohibits clickbait.',
  ),
];

const newsletterRows = (
  contract: CreationPlatformContract,
): readonly PlatformValidatorRow[] => [
  row(
    'newsletter.single_paragraph',
    includes(contract.form, 'one newsletter paragraph'),
    'Newsletter contract is exactly one paragraph.',
  ),
  row(
    'newsletter.length_guidance',
    includes(contract.lengthGuidance, 'about 300 characters'),
    'Newsletter contract keeps the paragraph near 300 characters.',
  ),
  row(
    'newsletter.verifiable_ending',
    contract.structure.some((entry) => includes(entry, 'one verifiable fact')),
    'Newsletter contract ends with one verifiable fact.',
  ),
  row(
    'newsletter.no_hype',
    includes(contract.tone, 'no hype'),
    'Newsletter contract prohibits hype.',
  ),
];

export const validateCreationPlatformContract = (
  value: unknown,
): readonly PlatformValidatorRow[] => {
  if (!isContract(value)) {
    return Object.freeze([
      row(
        'platform.contract_shape',
        false,
        'The creation platform contract is missing or malformed.',
      ),
    ]);
  }
  const rows =
    value.platform === 'linkedin_post'
      ? linkedinRows(value)
      : value.platform === 'x_thread'
        ? xRows(value)
        : value.platform === 'newsletter_post'
          ? newsletterRows(value)
          : [
            row(
              'platform.supported',
              false,
              'No deterministic Studio validator contract exists for this platform.',
            ),
          ];
  return Object.freeze(rows);
};

export const assertPlatformValidatorsPassing = (
  rows: readonly PlatformValidatorRow[],
): void => {
  const failed = rows.filter(({ ok }) => !ok).map(({ id }) => id);
  if (failed.length > 0) {
    throw new Error(`PREPARATION_VALIDATORS_FAILED: ${failed.join(',')}`);
  }
};

