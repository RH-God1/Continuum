import {
  AttentionCardIdSchema,
  AttentionEventIdSchema,
  ConflictIdSchema,
  EventIdSchema,
  GroundedContextReceiptIdSchema,
  MemoryIdSchema,
  OperationIdSchema,
  PolicyDecisionIdSchema,
  ProposalIdSchema,
  RequestIdSchema,
  SimulationIdSchema,
  SourceEventIdSchema,
} from '@continuum/contracts';
import {
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/diel-memory-kernel';

type DeterministicPrefix =
  | 'atc'
  | 'ate'
  | 'cfl'
  | 'evt'
  | 'gcr'
  | 'mem'
  | 'op'
  | 'pdc'
  | 'prp'
  | 'req'
  | 'sim'
  | 'src';

const ID_SCHEMAS = {
  atc: AttentionCardIdSchema,
  ate: AttentionEventIdSchema,
  cfl: ConflictIdSchema,
  evt: EventIdSchema,
  gcr: GroundedContextReceiptIdSchema,
  mem: MemoryIdSchema,
  op: OperationIdSchema,
  pdc: PolicyDecisionIdSchema,
  prp: ProposalIdSchema,
  req: RequestIdSchema,
  sim: SimulationIdSchema,
  src: SourceEventIdSchema,
} as const;

export const deterministicId = (
  prefix: DeterministicPrefix,
  namespace: string,
  parts: readonly JsonValue[],
): string => {
  if (namespace.length < 1 || namespace.length > 128) {
    throw new Error('deterministic ID namespace must contain 1 to 128 characters');
  }
  const hex = sha256CanonicalJson([namespace, ...parts]).slice('sha256:'.length);
  const body = [...hex.slice(0, 32)];
  body[12] = '4';
  body[16] = '8';
  const compact = body.join('');
  return ID_SCHEMAS[prefix].parse(
    `${prefix}_${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`,
  );
};
