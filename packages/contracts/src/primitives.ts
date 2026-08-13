import { z } from 'zod';

const UUID_V4_BODY =
  '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

const prefixedUuid = (prefix: string): z.ZodString =>
  z.string().regex(new RegExp(`^${prefix}_${UUID_V4_BODY}$`, 'u'));

export const WorkspaceIdSchema = prefixedUuid('wsp');
export const SourceEventIdSchema = prefixedUuid('src');
export const MemoryIdSchema = prefixedUuid('mem');
export const EventIdSchema = prefixedUuid('evt');
export const OperationIdSchema = prefixedUuid('op');
export const ConflictIdSchema = prefixedUuid('cfl');
export const InteractionIdSchema = prefixedUuid('min');
export const ProposalIdSchema = prefixedUuid('prp');
export const PolicyDecisionIdSchema = prefixedUuid('pdc');
export const JobIdSchema = prefixedUuid('job');
export const GroundedContextReceiptIdSchema = prefixedUuid('gcr');
export const RequestIdSchema = prefixedUuid('req');
export const UserIdSchema = prefixedUuid('usr');
export const ServiceIdSchema = prefixedUuid('svc');
export const PrincipalIdSchema = z.union([UserIdSchema, ServiceIdSchema]);
export const SimulationIdSchema = prefixedUuid('sim');
export const MindsBindingIdSchema = prefixedUuid('mpb');
export const WorkspaceOperatorBindingIdSchema = prefixedUuid('wob');
export const AttentionCardIdSchema = prefixedUuid('atc');
export const AttentionEventIdSchema = prefixedUuid('ate');
export const IntentIdSchema = prefixedUuid('itn');
export const ConstraintIdSchema = prefixedUuid('cns');
export const DecisionRecordIdSchema = prefixedUuid('dcr');
export const GoalIdSchema = prefixedUuid('gol');
export const PlanTaskIdSchema = prefixedUuid('tsk');
export const ActionIdSchema = prefixedUuid('acn');
export const ActionEventIdSchema = prefixedUuid('ace');
export const OutcomeObservationIdSchema = prefixedUuid('obs');
export const ImpactEdgeIdSchema = prefixedUuid('ime');
export const RepairProposalIdSchema = prefixedUuid('rpr');
export const CapabilityGapIdSchema = prefixedUuid('cgp');
export const AcquisitionCandidateIdSchema = prefixedUuid('acq');
export const DelegationGrantIdSchema = prefixedUuid('dlg');
export const AgencyEventIdSchema = prefixedUuid('agy');
export const ContextPackageIdSchema = prefixedUuid('ctx');
export const TrustLensExplanationIdSchema = prefixedUuid('tle');
export const ColophonProjectIdSchema = prefixedUuid('clp');
export const ColophonArtifactIdSchema = prefixedUuid('art');
export const ContributionCapsuleIdSchema = prefixedUuid('cpc');
export const ObservedContributionIdSchema = prefixedUuid('ctr');
export const DisclosureReceiptIdSchema = prefixedUuid('dsr');
export const ArtifactDerivationIdSchema = prefixedUuid('drv');
export const LineageDisputeIdSchema = prefixedUuid('lnd');
export const ContributionRecallIdSchema = prefixedUuid('clr');
export const MindsTaskPreparationIdSchema = prefixedUuid('mtp');
export const MindsTaskControlEventIdSchema = prefixedUuid('mtc');
export const MindsTaskNotificationEventIdSchema = prefixedUuid('mtn');
export const MindsOperationalResultIdSchema = prefixedUuid('mor');

/** Registered deterministic worker rule identity (ADR-002). */
export const RuleIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u)
  .max(128);
export const RuleVersionSchema = z
  .string()
  .regex(/^v[0-9]+(?:\.[0-9]+)*$/u);

export const Sha256DigestSchema = z
  .string()
  .regex(/^sha256:[0-9a-f]{64}$/u);

export const CanonicalTimestampSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u,
    'timestamp must use a four-digit year and canonical UTC milliseconds',
  )
  .refine((value) => {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
  }, 'timestamp must be canonical UTC ISO-8601 with milliseconds');

export const MemoryScopePathSchema = z
  .string()
  .min(1)
  .max(512)
  .regex(/^\/(?:[a-z0-9][a-z0-9._~-]*(?:\/[a-z0-9][a-z0-9._~-]*)*)?$/u);

export const ConflictKeySchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u);

export const BoundedLabelSchema = z.string().trim().min(1).max(256);
export const BoundedTextSchema = z.string().min(1).max(8_000);
export const NullableRationaleSchema = z.string().min(1).max(8_000).nullable();

export type WorkspaceId = z.infer<typeof WorkspaceIdSchema>;
export type SourceEventId = z.infer<typeof SourceEventIdSchema>;
export type MemoryId = z.infer<typeof MemoryIdSchema>;
export type ActionId = z.infer<typeof ActionIdSchema>;
export type RequestId = z.infer<typeof RequestIdSchema>;
export type PrincipalId = z.infer<typeof PrincipalIdSchema>;
export type UserId = z.infer<typeof UserIdSchema>;
export type ServiceId = z.infer<typeof ServiceIdSchema>;
export type Sha256Digest = z.infer<typeof Sha256DigestSchema>;
export type CanonicalTimestamp = z.infer<typeof CanonicalTimestampSchema>;
export type MindsTaskPreparationId = z.infer<
  typeof MindsTaskPreparationIdSchema
>;
export type MindsTaskControlEventId = z.infer<
  typeof MindsTaskControlEventIdSchema
>;
export type MindsTaskNotificationEventId = z.infer<
  typeof MindsTaskNotificationEventIdSchema
>;
export type MindsOperationalResultId = z.infer<
  typeof MindsOperationalResultIdSchema
>;
export type ColophonProjectId = z.infer<typeof ColophonProjectIdSchema>;
export type ColophonArtifactId = z.infer<typeof ColophonArtifactIdSchema>;
export type ContributionCapsuleId = z.infer<
  typeof ContributionCapsuleIdSchema
>;
export type ObservedContributionId = z.infer<
  typeof ObservedContributionIdSchema
>;
