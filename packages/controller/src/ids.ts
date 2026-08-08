import {
  AcquisitionCandidateIdSchema,
  ActionEventIdSchema,
  ActionIdSchema,
  AgencyEventIdSchema,
  AttentionCardIdSchema,
  AttentionEventIdSchema,
  ConflictIdSchema,
  ConstraintIdSchema,
  ContextPackageIdSchema,
  DecisionRecordIdSchema,
  DelegationGrantIdSchema,
  GoalIdSchema,
  CapabilityGapIdSchema,
  ImpactEdgeIdSchema,
  IntentIdSchema,
  OutcomeObservationIdSchema,
  PlanTaskIdSchema,
  RepairProposalIdSchema,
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
} from '@continuum/memory-kernel';

type DeterministicPrefix =
  | 'acq'
  | 'acn'
  | 'ace'
  | 'agy'
  | 'atc'
  | 'ate'
  | 'cfl'
  | 'evt'
  | 'gcr'
  | 'mem'
  | 'op'
  | 'pdc'
  | 'prp'
  | 'cgp'
  | 'cns'
  | 'ctx'
  | 'dcr'
  | 'dlg'
  | 'gol'
  | 'ime'
  | 'itn'
  | 'obs'
  | 'req'
  | 'rpr'
  | 'sim'
  | 'src'
  | 'tsk';

const ID_SCHEMAS = {
  acq: AcquisitionCandidateIdSchema,
  acn: ActionIdSchema,
  ace: ActionEventIdSchema,
  agy: AgencyEventIdSchema,
  atc: AttentionCardIdSchema,
  ate: AttentionEventIdSchema,
  cfl: ConflictIdSchema,
  evt: EventIdSchema,
  gcr: GroundedContextReceiptIdSchema,
  mem: MemoryIdSchema,
  op: OperationIdSchema,
  pdc: PolicyDecisionIdSchema,
  prp: ProposalIdSchema,
  cgp: CapabilityGapIdSchema,
  cns: ConstraintIdSchema,
  ctx: ContextPackageIdSchema,
  dcr: DecisionRecordIdSchema,
  dlg: DelegationGrantIdSchema,
  gol: GoalIdSchema,
  ime: ImpactEdgeIdSchema,
  itn: IntentIdSchema,
  obs: OutcomeObservationIdSchema,
  req: RequestIdSchema,
  rpr: RepairProposalIdSchema,
  sim: SimulationIdSchema,
  src: SourceEventIdSchema,
  tsk: PlanTaskIdSchema,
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
