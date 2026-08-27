/**
 * Creation context-assembly template (W3.5) — the designed artifact that
 * builds the grounded projection a Mind receives for
 * `creation.continue_work`.
 *
 * The template is versioned; its rendered output IS the task's
 * `privateInput`, so `payloadSha256` — already part of the confirmed egress
 * manifest and the confirmation presentation — hashes exactly this
 * rendering. Nothing enters it except the owner-selected memory records and
 * the request's own fields; category grouping is data-driven from the
 * existing `MemoryRecord.type` vocabulary (no schema change):
 *
 *   preference     → voiceAndStyle        (how it should sound)
 *   constraint     → hardConstraints      (MUST rules)
 *   mistake        → prohibitedPatterns   (MUST-NOT rules: rejected patterns
 *                                          and human corrections)
 *   project_state  → projectFacts         (what is true about the project)
 *   commitment     → openTasks            (open platform tasks as data)
 *   anything else  → additionalContext
 *
 * The platform-specific output contract is derived from the task scope path
 * (`…/tasks/<platform>` carries the platform as data — a deliberate reuse of
 * an existing field; no `targetChannel` field was needed). Unknown platforms
 * get the generic contract rather than failing: the contract shapes tone and
 * structure, while correctness constraints ride in hardConstraints.
 */
import type { MemoryRecord } from '@continuum/contracts';
import type { CanonicalJsonObject } from '@continuum/contracts';

export const CREATION_CONTEXT_TEMPLATE_PROTOCOL =
  'continuum.creation-context.v1';
export const CREATION_CONTEXT_TEMPLATE_VERSION = 1;

export interface CreationPlatformContract {
  readonly platform: string;
  readonly form: string;
  readonly lengthGuidance: string;
  readonly structure: readonly string[];
  readonly tone: string;
}

const GENERIC_CONTRACT: CreationPlatformContract = Object.freeze({
  platform: 'unspecified',
  form: 'prose continuation of the brief',
  lengthGuidance: 'match the brief; do not pad',
  structure: Object.freeze(['follow the brief', 'one clear through-line']),
  tone: 'match the voiceAndStyle entries exactly',
});

const PLATFORM_CONTRACTS: ReadonlyMap<string, CreationPlatformContract> =
  new Map<string, CreationPlatformContract>([
    [
      'linkedin_post',
      Object.freeze({
        platform: 'linkedin_post',
        form: 'one LinkedIn post',
        lengthGuidance:
          'at most 1,300 characters; the first two lines must stand alone before the fold',
        structure: Object.freeze([
          'first line is a concrete hook, no throat-clearing',
          'two to four short paragraphs, one idea each',
          'close with one grounded takeaway; at most three hashtags, or none',
        ]),
        tone: 'professional, first person, concrete; no engagement bait',
      }),
    ],
    [
      'x_thread',
      Object.freeze({
        platform: 'x_thread',
        form: 'one X thread of four to eight numbered posts',
        lengthGuidance: 'each post at most 280 characters including numbering',
        structure: Object.freeze([
          'post 1 hooks with the sharpest concrete detail',
          'one idea per post; each post must survive being read alone',
          'the last post closes the loop and points back to the source work',
        ]),
        tone: 'crisp and direct; no clickbait, no artificial cliffhangers',
      }),
    ],
    [
      // Phase G2: the third repurposing lane the Sample chain lands on.
      'newsletter_post',
      Object.freeze({
        platform: 'newsletter_post',
        form: 'one newsletter paragraph',
        lengthGuidance: 'about 300 characters; one paragraph, no headings',
        structure: Object.freeze([
          'open with the single strongest concrete fact',
          'one paragraph, one through-line',
          'end with one verifiable fact the reader can check',
        ]),
        tone: 'calm and specific; no hype, no exclamation stacks',
      }),
    ],
  ]);

/** `…/tasks/<platform>` → `<platform>`; anything else → null. */
export const deriveCreationPlatform = (scopePath: string): string | null => {
  const match = /\/tasks\/([a-z0-9_-]+)\/?$/u.exec(scopePath);
  return match?.[1] ?? null;
};

export const creationPlatformContract = (
  platform: string | null,
): CreationPlatformContract =>
  (platform === null ? undefined : PLATFORM_CONTRACTS.get(platform)) ??
  GENERIC_CONTRACT;

const memoryEntry = (record: MemoryRecord): CanonicalJsonObject => ({
  memoryId: record.memoryId,
  version: record.version,
  type: record.type,
  subject: record.subject,
  claim: record.canonicalClaim,
  scopePath: record.scopePath,
});

export interface BuildCreationContextInput {
  readonly workspaceId: string;
  readonly brief: string;
  readonly scopePath: string;
  readonly selectedRecords: readonly MemoryRecord[];
}

/** Pure and deterministic: same inputs render byte-identical context. */
export const buildCreationContext = (
  input: BuildCreationContextInput,
): CanonicalJsonObject => {
  const byType = (type: MemoryRecord['type']): readonly CanonicalJsonObject[] =>
    input.selectedRecords
      .filter((record) => record.type === type)
      .map(memoryEntry);
  const known = new Set([
    'preference',
    'constraint',
    'mistake',
    'project_state',
    'commitment',
  ]);
  const platform = deriveCreationPlatform(input.scopePath);
  return {
    protocol: CREATION_CONTEXT_TEMPLATE_PROTOCOL,
    templateVersion: CREATION_CONTEXT_TEMPLATE_VERSION,
    platform: platform ?? 'unspecified',
    platformContract: creationPlatformContract(
      platform,
    ) as unknown as CanonicalJsonObject,
    brief: input.brief,
    scopePath: input.scopePath,
    voiceAndStyle: byType('preference'),
    hardConstraints: {
      framing:
        'Every entry below is a hard constraint. The draft MUST satisfy all of them; a draft that violates any entry is wrong even if better prose.',
      entries: byType('constraint'),
    },
    prohibitedPatterns: {
      framing:
        'Every entry below is prohibited. The draft MUST NOT contain these patterns, claims, or phrasings; these include patterns the owner has explicitly rejected or corrected.',
      entries: byType('mistake'),
    },
    projectFacts: byType('project_state'),
    openTasks: byType('commitment'),
    additionalContext: input.selectedRecords
      .filter((record) => !known.has(record.type))
      .map(memoryEntry),
    outputContract: {
      concepts: 3,
      instruction:
        'Produce exactly three distinct concepts obeying the platformContract shape; each concept respects every hard constraint and avoids every prohibited pattern; cite respected/challenged memory IDs honestly.',
    },
  };
};
