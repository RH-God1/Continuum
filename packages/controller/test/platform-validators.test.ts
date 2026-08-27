import { describe, expect, it } from 'vitest';

import {
  assertPlatformValidatorsPassing,
  validateCreationPlatformContract,
} from '../src/platform-validators.js';
import {
  creationPlatformContract,
  type CreationPlatformContract,
} from '../src/creation-context-template.js';

const mutable = (
  contract: CreationPlatformContract,
): {
  platform: string;
  form: string;
  lengthGuidance: string;
  structure: string[];
  tone: string;
} => ({
  ...contract,
  structure: [...contract.structure],
});

describe('server-side creation platform validators', () => {
  it.each([
    ['linkedin_post', 5],
    ['x_thread', 4],
    ['newsletter_post', 4],
  ] as const)('accepts the complete %s contract in stable row order', (platform, count) => {
    const first = validateCreationPlatformContract(
      creationPlatformContract(platform),
    );
    const second = validateCreationPlatformContract(
      creationPlatformContract(platform),
    );
    expect(first).toEqual(second);
    expect(first).toHaveLength(count);
    expect(first.every(({ ok }) => ok)).toBe(true);
    expect(() => assertPlatformValidatorsPassing(first)).not.toThrow();
  });

  it.each([
    ['linkedin.max_characters', (value: ReturnType<typeof mutable>) => {
      value.lengthGuidance =
        'at most 1,299 characters; the first two lines must stand alone before the fold';
    }],
    ['linkedin.first_two_lines', (value: ReturnType<typeof mutable>) => {
      value.lengthGuidance = 'at most 1,300 characters';
    }],
    ['linkedin.paragraph_count', (value: ReturnType<typeof mutable>) => {
      value.structure = value.structure.filter((line) => !line.includes('two to four'));
    }],
    ['linkedin.hashtag_limit', (value: ReturnType<typeof mutable>) => {
      value.structure = value.structure.filter((line) => !line.includes('three hashtags'));
    }],
    ['linkedin.no_engagement_bait', (value: ReturnType<typeof mutable>) => {
      value.tone = 'professional, first person, concrete';
    }],
  ] as const)('fails only the mutated LinkedIn property %s', (expectedId, mutate) => {
    const contract = mutable(creationPlatformContract('linkedin_post'));
    mutate(contract);
    const failed = validateCreationPlatformContract(contract).filter(
      ({ ok }) => !ok,
    );
    expect(failed.map(({ id }) => id)).toEqual([expectedId]);
    expect(() => assertPlatformValidatorsPassing(failed)).toThrow(
      /PREPARATION_VALIDATORS_FAILED/u,
    );
  });

  it.each([
    ['x.post_count', (value: ReturnType<typeof mutable>) => {
      value.form = 'one X thread';
    }],
    ['x.max_characters', (value: ReturnType<typeof mutable>) => {
      value.lengthGuidance = 'keep every post short';
    }],
    ['x.one_idea_per_post', (value: ReturnType<typeof mutable>) => {
      value.structure = value.structure.filter((line) => !line.includes('one idea per post'));
    }],
    ['x.no_clickbait', (value: ReturnType<typeof mutable>) => {
      value.tone = 'crisp and direct';
    }],
  ] as const)('fails only the mutated X property %s', (expectedId, mutate) => {
    const contract = mutable(creationPlatformContract('x_thread'));
    mutate(contract);
    const failed = validateCreationPlatformContract(contract).filter(
      ({ ok }) => !ok,
    );
    expect(failed.map(({ id }) => id)).toEqual([expectedId]);
  });

  it.each([
    ['newsletter.single_paragraph', (value: ReturnType<typeof mutable>) => {
      value.form = 'one newsletter issue';
    }],
    ['newsletter.length_guidance', (value: ReturnType<typeof mutable>) => {
      value.lengthGuidance = 'one paragraph, no headings';
    }],
    ['newsletter.verifiable_ending', (value: ReturnType<typeof mutable>) => {
      value.structure = value.structure.filter((line) => !line.includes('one verifiable fact'));
    }],
    ['newsletter.no_hype', (value: ReturnType<typeof mutable>) => {
      value.tone = 'calm and specific';
    }],
  ] as const)('fails only the mutated newsletter property %s', (expectedId, mutate) => {
    const contract = mutable(creationPlatformContract('newsletter_post'));
    mutate(contract);
    const failed = validateCreationPlatformContract(contract).filter(
      ({ ok }) => !ok,
    );
    expect(failed.map(({ id }) => id)).toEqual([expectedId]);
  });

  it('fails closed for an unsupported platform contract', () => {
    expect(
      validateCreationPlatformContract(creationPlatformContract('newsletter')),
    ).toEqual([
      {
        id: 'platform.supported',
        ok: false,
        detail: 'No deterministic Studio validator contract exists for this platform.',
      },
    ]);
  });
});
