import { z } from 'zod';

import { PrincipalBindingSchema } from './principal.js';
import {
  CanonicalTimestampSchema,
  ConstraintIdSchema,
  DelegationGrantIdSchema,
  EventIdSchema,
  MemoryIdSchema,
  PolicyDecisionIdSchema,
  ProposalIdSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  SourceEventIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';
import { ProvenanceLabelSchema } from './source.js';

export const CONTINUUM_PROTOCOL_VERSION = 'continuum.protocol.v1' as const;
export const CONTINUUM_POLICY_VERSION = 'continuum.policy.v1' as const;

export const CapabilityIdSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*)+$/u,
  )
  .max(128);

export const ProjectionCursorSchema = z
  .object({
    workspaceId: WorkspaceIdSchema,
    sequence: z.number().int().nonnegative(),
    digest: Sha256DigestSchema,
  })
  .strict();

// A creative slice carries at most 128 active + 64 rejected memories. The
// envelope must be able to bind every valid citation returned from that slice
// instead of failing only after a paid provider reply has been received.
const uniqueProposalEvidenceMemoryIds = z
  .array(MemoryIdSchema)
  .max(192)
  .superRefine((values, context) => {
    if (new Set(values).size !== values.length) {
      context.addIssue({
        code: 'custom',
        message: 'proposal evidence memory IDs must be unique',
      });
    }
  });

/**
 * The one envelope every principal submits (ADR-002). A button click in the
 * human UI compiles to exactly this; so does a Mind intent and a worker
 * emission. requestId is the idempotency key; basedOnProjectionCursor plus
 * sliceSha256 are the CAS freshness claim the gate re-checks at execution.
 */
export const ProposalEnvelopeSchema = z
  .object({
    protocol: z.literal('continuum.proposal.v1'),
    proposalId: ProposalIdSchema,
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    capabilityId: CapabilityIdSchema,
    principal: PrincipalBindingSchema,
    inputSha256: Sha256DigestSchema,
    evidenceMemoryIds: uniqueProposalEvidenceMemoryIds,
    evidenceSourceIds: z.array(SourceEventIdSchema).max(1_024),
    evidenceTaint: ProvenanceLabelSchema,
    basedOnProjectionCursor: ProjectionCursorSchema,
    sliceSha256: Sha256DigestSchema,
    protocolVersion: z.literal(CONTINUUM_PROTOCOL_VERSION),
    policyVersion: z.literal(CONTINUUM_POLICY_VERSION),
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (value.principal.workspaceId !== value.workspaceId) {
      issue('proposal principal crosses the workspace boundary');
    }
    if (value.basedOnProjectionCursor.workspaceId !== value.workspaceId) {
      issue('proposal cursor crosses the workspace boundary');
    }
    if (
      new Set(value.evidenceSourceIds).size !== value.evidenceSourceIds.length
    ) {
      issue('evidence source IDs must be unique');
    }
  });

export const PolicyVerdictSchema = z.enum([
  'ALLOW',
  'CONFIRM_REQUIRED',
  'SIMULATION_ONLY',
  'FORBIDDEN',
]);

export const EffectDomainSchema = z.enum([
  'memory_authority',
  'external_egress',
  'simulation',
  'attention',
  /** Declarations that govern future agent behaviour (intents, constraints, plans…). */
  'agency_authority',
  /** Creator-approved, append-only Colophon contribution and boundary lineage. */
  'lineage_authority',
  /** Real effects on this machine outside the database (e.g. file export) — no third party. */
  'local_effect',
  /**
   * In-process, zero-spend, expiring preparation of a governed step (e.g. a
   * confirm-time Prepare challenge): no authority write, no file, no third
   * party, no cognition. The only domain a delegated internal service may
   * self-execute (A11: autonomy of initiative, never of spend).
   */
  'preparation',
]);

export const ReversibilitySchema = z.enum([
  'reversible',
  'compensable',
  'irreversible',
]);

export const RequiredApproverSchema = z.enum(['none', 'owner_human']);

export const PolicyObligationsSchema = z
  .object({
    decisionTtlMs: z.number().int().positive().max(86_400_000),
    rateLimitPerDay: z.number().int().positive().max(10_000).nullable(),
    notifyOwner: z.boolean(),
    requireRenderedContextHash: z.boolean(),
  })
  .strict();

/**
 * The stored-state inputs a policy decision weighed beyond the proposal
 * itself: active constraint verdict caps and (for non-human principals on
 * gated capabilities) the delegation grant that admitted the proposal.
 * The slice hash lets execution void a decision when that stored context
 * moved between decide and execute — the same CAS discipline the gate
 * applies to projection slices.
 */
export const PolicyStoredContextSchema = z
  .object({
    sliceSha256: Sha256DigestSchema,
    appliedConstraintIds: z.array(ConstraintIdSchema).max(64),
    delegationGrantId: DelegationGrantIdSchema.nullable(),
  })
  .strict();

/**
 * Deterministic policy output: same proposal + same policy version + same
 * decidedAt + same stored policy context always yields the identical
 * decision, which is what lets the gate re-derive and verify a decision
 * instead of trusting the caller.
 */
export const PolicyDecisionSchema = z
  .object({
    protocol: z.literal('continuum.policy-decision.v1'),
    decisionId: PolicyDecisionIdSchema,
    proposalId: ProposalIdSchema,
    /**
     * Full ProposalEnvelope digest weighed by policy. Legacy v3 rows parse as
     * null; every newly derived decision must carry a non-null binding.
     */
    proposalSha256: Sha256DigestSchema.nullable().default(null),
    verdict: PolicyVerdictSchema,
    axes: z
      .object({
        effectDomain: EffectDomainSchema,
        reversibility: ReversibilitySchema,
        requiredApprover: RequiredApproverSchema,
      })
      .strict(),
    evidenceTaint: ProvenanceLabelSchema,
    reasons: z.array(z.string().min(1).max(512)).min(1).max(16),
    obligations: PolicyObligationsSchema,
    /**
     * Stored-state policy inputs (constraints, delegation). Rows decided
     * before the agency layer parse as null; every newly derived decision
     * carries a non-null binding.
     */
    policyContext: PolicyStoredContextSchema.nullable().default(null),
    policyVersion: z.literal(CONTINUUM_POLICY_VERSION),
    decidedAt: CanonicalTimestampSchema,
    expiresAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.expiresAt <= value.decidedAt) {
      context.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'a decision must expire strictly after it is made',
      });
    }
  });

export const ExecutionOutcomeSchema = z.enum([
  'executed',
  'confirmed_executed',
  'simulated',
  'rejected_forbidden',
  'void_stale',
  'void_expired',
  'failed',
]);

export const ExecutionReceiptSchema = z
  .object({
    protocol: z.literal('continuum.execution-receipt.v1'),
    proposalId: ProposalIdSchema,
    decisionId: PolicyDecisionIdSchema,
    outcome: ExecutionOutcomeSchema,
    /**
     * Digest of the exact execution input persisted beside this receipt.
     * Legacy v3 rows parse as null; new Gate executions always bind it.
     */
    executionInputSha256: Sha256DigestSchema.nullable().default(null),
    cursorAtExecution: ProjectionCursorSchema,
    /** What was on screen when a human confirmed; obligation-gated. */
    renderedContextSha256: Sha256DigestSchema.nullable(),
    eventIds: z.array(EventIdSchema).max(256),
    detail: z.string().min(1).max(1_024).nullable(),
    completedAt: CanonicalTimestampSchema,
  })
  .strict();

export type ProjectionCursor = z.infer<typeof ProjectionCursorSchema>;
export type ProposalEnvelope = z.infer<typeof ProposalEnvelopeSchema>;
export type PolicyVerdict = z.infer<typeof PolicyVerdictSchema>;
export type EffectDomain = z.infer<typeof EffectDomainSchema>;
export type Reversibility = z.infer<typeof ReversibilitySchema>;
export type RequiredApprover = z.infer<typeof RequiredApproverSchema>;
export type PolicyObligations = z.infer<typeof PolicyObligationsSchema>;
export type PolicyStoredContext = z.infer<typeof PolicyStoredContextSchema>;
export type PolicyDecision = z.infer<typeof PolicyDecisionSchema>;
export type ExecutionOutcome = z.infer<typeof ExecutionOutcomeSchema>;
export type ExecutionReceipt = z.infer<typeof ExecutionReceiptSchema>;

/**
 * The receipt `detail` for a manual candidate is a WIRE FORMAT, not prose.
 *
 * The storage layer's open-time authority verification parses it to
 * re-identify the memory a receipt claims to have produced, and refuses to
 * open a database whose receipt it cannot read. Committed rows carry these
 * exact tokens, so changing one orphans real receipts — a refactor that
 * reworded the promotion detail turned a healthy database into
 * READ_ONLY_INTEGRITY_FAILURE while the whole suite stayed green, because no
 * in-memory test reopens a file. It lives here because the gate writes it and
 * the store reads it, and a second copy is how the two would drift apart.
 */
export const MANUAL_CANDIDATE_RECEIPT_VERBS: Readonly<
  Record<string, { readonly fresh: string; readonly replayed: string }>
> = Object.freeze({
  'simulation.promote': Object.freeze({
    fresh: 'promoted',
    replayed: 'replayed promotion',
  }),
  'memory.note.capture': Object.freeze({
    fresh: 'captured note',
    replayed: 'replayed note',
  }),
});
