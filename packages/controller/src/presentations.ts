import type {
  AgencyRecord,
  AttentionCard,
  MemoryConflict,
  MemoryRecord,
  SimulationRecord,
} from '@continuum/contracts';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  type JsonValue,
} from '@continuum/memory-kernel';

export type ConfirmationPresentation = Readonly<Record<string, JsonValue>>;

const presentation = (
  value: Readonly<Record<string, unknown>>,
): ConfirmationPresentation =>
  cloneAndFreezeJson(value as unknown as JsonValue) as ConfirmationPresentation;

export type ReviewAction = 'APPROVE' | 'REJECT' | 'RETRACT';

export const reviewPresentation = (
  memory: MemoryRecord,
  action: ReviewAction,
  rationale: string | null,
): ConfirmationPresentation =>
  presentation({
    protocol: 'continuum.review-presentation.v1',
    memoryId: memory.memoryId,
    version: memory.version,
    status: memory.status,
    type: memory.type,
    subject: memory.subject,
    canonicalClaim: memory.canonicalClaim,
    scopePath: memory.scopePath,
    action,
    rationale,
  });

export const reviewPresentationSha256 = (
  memory: MemoryRecord,
  action: ReviewAction,
  rationale: string | null,
): string => sha256CanonicalJson(reviewPresentation(memory, action, rationale));

export const conflictResolutionPresentation = (parts: {
  readonly memory: MemoryRecord;
  readonly conflicts: readonly MemoryConflict[];
  readonly existingMemories: readonly MemoryRecord[];
  readonly expectedVersion: number;
  readonly action: string;
  readonly rationale: string | null;
  readonly correction: JsonValue | null;
}): ConfirmationPresentation =>
  presentation({
    protocol: 'continuum.conflict-resolution-presentation.v1',
    memory: parts.memory,
    conflicts: parts.conflicts,
    existingMemories: parts.existingMemories,
    expectedVersion: parts.expectedVersion,
    action: parts.action,
    rationale: parts.rationale,
    correction: parts.correction,
  });

export const agencyDeclarationPresentation = (
  record: AgencyRecord,
  kind: 'declared' | 'updated',
  changeSummary: string | null,
): ConfirmationPresentation =>
  presentation({
    protocol: 'continuum.agency-declaration-presentation.v1',
    kind,
    changeSummary,
    record,
  });

export const actionRequestPresentation = (
  capabilityId: string,
  params: Readonly<Record<string, unknown>>,
  goalId: string | null,
  taskId: string | null,
): ConfirmationPresentation =>
  presentation({
    protocol: 'continuum.action-request-presentation.v1',
    capabilityId,
    params,
    goalId,
    taskId,
  });

export interface ActionPresentationState {
  readonly actionId: string;
  readonly capabilityId: string;
  readonly effectKey: string;
  readonly state: string;
  readonly attemptNumber: number;
  readonly request: JsonValue;
}

export const actionExecutionPresentation = (
  state: ActionPresentationState,
  operation: 'execute' | 'reconcile' | 'compensate' | 'cancel',
): ConfirmationPresentation =>
  presentation({
    protocol: 'continuum.action-operation-presentation.v1',
    operation,
    actionId: state.actionId,
    capabilityId: state.capabilityId,
    effectKey: state.effectKey,
    state: state.state,
    attemptNumber: state.attemptNumber,
    request: state.request,
  });

export const attentionActionPresentation = (
  card: AttentionCard,
  action: {
    readonly action: 'viewed' | 'dismissed' | 'snoozed' | 'acted';
    readonly snoozedUntil: string | null;
  },
): ConfirmationPresentation =>
  presentation({
    protocol: 'continuum.attention-action-presentation.v1',
    card,
    action: action.action,
    snoozedUntil: action.snoozedUntil,
  });

export const simulationPromotionPresentation = (
  simulation: SimulationRecord,
  conceptIndex: number,
): ConfirmationPresentation =>
  presentation({
    protocol: 'continuum.simulation-promotion-presentation.v1',
    simulation,
    conceptIndex,
  });

export interface NotePresentationInput {
  readonly claim: string;
  readonly subject: string;
  readonly type: string;
  readonly scopePath: string;
  readonly note: string | null;
}

export const noteCapturePresentation = (
  note: NotePresentationInput,
): ConfirmationPresentation =>
  presentation({
    kind: 'note.capture',
    claim: note.claim,
    subject: note.subject,
    type: note.type,
    scopePath: note.scopePath,
    note: note.note,
  });
