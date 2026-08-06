import {
  MemoryProposalSchema,
  SourceEventSchema,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/diel-memory-kernel';

import { verifySourceEventIntegrity } from './evidence.js';

const fail = (message: string): never => {
  throw new Error(message);
};

/**
 * Full capture-proposal validation against the originating SourceEvent.
 * This is the single deep gate a Minds capture reply must pass before any
 * completion audit may be recorded: a reply failing here must surface as a
 * FAILED invocation, never as a COMPLETED one.
 */
export const verifyCaptureProposal = (
  rawSource: unknown,
  rawProposal: unknown,
): true => {
  const source = SourceEventSchema.parse(rawSource);
  const proposal = MemoryProposalSchema.parse(rawProposal);
  verifySourceEventIntegrity(source);
  if (proposal.sourceEventId !== source.sourceEventId) {
    fail('Minds proposal names a different SourceEvent');
  }
  const candidateDigests = new Set<string>();
  for (const candidate of proposal.candidates) {
    if (
      candidate.type === 'simulation' ||
      candidate.epistemicMode === 'simulation'
    ) {
      fail('capture flow cannot promote a simulation candidate');
    }
    if (
      source.rawText.slice(candidate.startOffset, candidate.endOffset) !==
      candidate.quote
    ) {
      fail('candidate quote and offsets do not match source text');
    }
    const digest = sha256CanonicalJson(
      cloneAndFreezeJson(candidate) as JsonValue,
    );
    if (candidateDigests.has(digest)) {
      fail('Minds proposal contains a duplicate memory candidate');
    }
    candidateDigests.add(digest);
  }
  return true;
};
