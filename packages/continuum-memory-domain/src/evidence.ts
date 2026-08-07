import {
  EvidenceBindingSchema,
  MemoryCandidateSchema,
  MemoryRecordSchema,
  SourceEventSchema,
  type EvidenceBinding,
  type MemoryCandidate,
  type MemoryRecord,
  type SourceEvent,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256Utf8,
} from '@continuum/memory-kernel';

const fail = (message: string): never => {
  throw new Error(message);
};

/**
 * Evidence text must be well-formed UTF-16 before it is hashed. Unpaired
 * surrogates all encode to U+FFFD, so an ill-formed quote would share its
 * digest with other strings — the one thing an evidence digest exists to rule
 * out. The named failure comes from here so callers see an evidence problem
 * instead of a kernel-level hashing error, and a quote whose offsets split an
 * astral character is refused rather than silently blessed.
 */
const assertWellFormedEvidenceText = (value: string, label: string): void => {
  if (!value.isWellFormed()) {
    fail(
      `${label} contains unpaired UTF-16 surrogates and cannot be evidence-bound`,
    );
  }
};

const utf8Digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;

export const verifySourceEventIntegrity = (rawSource: unknown): true => {
  const source = SourceEventSchema.parse(rawSource);
  assertWellFormedEvidenceText(
    source.rawText,
    `source event ${source.sourceEventId} raw text`,
  );
  if (source.rawTextSha256 !== utf8Digest(source.rawText)) {
    fail(`source event ${source.sourceEventId} raw text digest mismatch`);
  }
  return true;
};

export const buildEvidenceBinding = (
  rawSource: SourceEvent,
  rawMemory: MemoryRecord,
  rawCandidate: MemoryCandidate,
): EvidenceBinding => {
  const source = SourceEventSchema.parse(rawSource);
  const memory = MemoryRecordSchema.parse(rawMemory);
  const candidate = MemoryCandidateSchema.parse(rawCandidate);
  verifySourceEventIntegrity(source);
  if (source.workspaceId !== memory.workspaceId) {
    fail('source and memory cross workspace boundary');
  }
  const candidateIdentityMatches =
    candidate.type === memory.type &&
    candidate.subject === memory.subject &&
    candidate.canonicalClaim === memory.canonicalClaim &&
    candidate.conflictKey === memory.conflictKey &&
    candidate.scopePath === memory.scopePath &&
    candidate.epistemicMode === memory.epistemicMode;
  if (!candidateIdentityMatches) {
    fail('evidence candidate does not match the materialized memory');
  }
  const exactQuote = source.rawText.slice(
    candidate.startOffset,
    candidate.endOffset,
  );
  if (exactQuote !== candidate.quote) {
    fail('candidate quote and offsets do not match source bytes');
  }
  assertWellFormedEvidenceText(candidate.quote, 'candidate quote');
  return cloneAndFreezeJson(
    EvidenceBindingSchema.parse({
      protocol: 'continuum.evidence-binding.v1',
      memoryId: memory.memoryId,
      sourceEventId: source.sourceEventId,
      quote: candidate.quote,
      startOffset: candidate.startOffset,
      endOffset: candidate.endOffset,
      offsetUnit: 'utf16_code_unit',
      quoteSha256: utf8Digest(candidate.quote),
      sourceSha256: source.rawTextSha256,
    }),
  );
};

export const verifyEvidenceBinding = (
  rawSource: unknown,
  rawMemory: unknown,
  rawBinding: unknown,
): true => {
  const source = SourceEventSchema.parse(rawSource);
  const memory = MemoryRecordSchema.parse(rawMemory);
  const binding = EvidenceBindingSchema.parse(rawBinding);
  verifySourceEventIntegrity(source);
  if (source.workspaceId !== memory.workspaceId) {
    fail('source and memory cross workspace boundary');
  }
  if (binding.memoryId !== memory.memoryId) {
    fail('evidence binding names a different memory');
  }
  if (binding.sourceEventId !== source.sourceEventId) {
    fail('evidence binding names a different source event');
  }
  if (binding.sourceSha256 !== source.rawTextSha256) {
    fail('evidence binding source digest mismatch');
  }
  assertWellFormedEvidenceText(binding.quote, 'evidence binding quote');
  if (binding.quoteSha256 !== utf8Digest(binding.quote)) {
    fail('evidence binding quote digest mismatch');
  }
  if (
    source.rawText.slice(binding.startOffset, binding.endOffset) !==
    binding.quote
  ) {
    fail('evidence quote and offsets do not match the source');
  }
  return true;
};
