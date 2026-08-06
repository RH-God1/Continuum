import {
  SimulationProposalSchema,
  type SimulationProposal,
} from '@continuum/contracts';

/**
 * The one citation rule for simulation concepts, shared by the Minds adapter
 * (validating a live reply) and the ContinueWork controller (validating any
 * provider, including the stub principal): a concept may cite only memory
 * IDs that were actually in the creative context it was generated from.
 * Declared once here so the two enforcement points cannot drift apart.
 */
export const verifySimulationConcepts = (
  rawConcepts: readonly SimulationProposal[],
  knownMemoryIds: Iterable<string>,
): void => {
  const known = new Set(knownMemoryIds);
  for (const rawConcept of rawConcepts) {
    const concept = SimulationProposalSchema.parse(rawConcept);
    for (const memoryId of [
      ...concept.respectsMemoryIds,
      ...concept.challengesMemoryIds,
    ]) {
      if (!known.has(memoryId)) {
        throw new Error('simulation cites an unknown Memory ID');
      }
    }
  }
};
