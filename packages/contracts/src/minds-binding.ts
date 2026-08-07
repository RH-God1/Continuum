import { z } from 'zod';

import {
  CanonicalTimestampSchema,
  InteractionIdSchema,
  MindsBindingIdSchema,
  Sha256DigestSchema,
  UserIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';
import {
  CONTINUUM_POLICY_VERSION,
  CONTINUUM_PROTOCOL_VERSION,
} from './proposal.js';

/**
 * MindsPrincipalBinding: the persisted, append-only record of WHICH Mind is
 * bound to WHICH workspace under WHOSE authority, through WHICH task aliases,
 * on the strength of WHICH introduce authorization, and with WHAT outbound
 * scope. The first live contact (2026-08-06) demonstrated that a persistent
 * Mind is not a stateless function: without an introduction and standing
 * authorization it may reasonably refuse contractual payloads. This record
 * makes that standing relationship a verifiable local fact instead of chat
 * folklore. It never contains credentials.
 *
 * Corrections append a new version that supersedes the previous binding;
 * rows are never updated or deleted (storage enforces this).
 */

/** The outbound task lanes a Mind seat can be scoped to. */
export const MindsOutboundTaskSchema = z.enum([
  'capture',
  'conversation',
  'creation',
  'explanation',
  'followup',
  'probe',
]);

const TaskAliasSchema = z
  .string()
  .regex(
    /^ctm-[0-9a-f]{20}-(?:capture|conversation|creation|explanation|followup|probe)$/u,
  );

export const MindsPrincipalBindingSchema = z
  .object({
    protocol: z.literal('continuum.minds-principal-binding.v1'),
    bindingId: MindsBindingIdSchema,
    /** 1-based; each correction appends version + 1. */
    bindingVersion: z.number().int().positive().max(1_000_000),
    workspaceId: WorkspaceIdSchema,
    mindId: z.string().uuid(),
    operatorUserId: UserIdSchema,
    /** Deterministic per-workspace conversation aliases, one per task lane. */
    taskAliases: z
      .object({
        capture: TaskAliasSchema,
        conversation: TaskAliasSchema,
        creation: TaskAliasSchema,
        explanation: TaskAliasSchema,
        followup: TaskAliasSchema,
        probe: TaskAliasSchema,
      })
      .strict(),
    /** Egress lanes the operator has authorized for this seat. */
    permittedOutboundTasks: z
      .array(MindsOutboundTaskSchema)
      .min(1)
      .max(6),
    /**
     * The standing instruction this binding rests on: what was sent (exact
     * tenet hash), when the Mind acknowledged it, and the evidence class.
     * `audited_interaction` references a durable mind_audit_events pair;
     * `operator_attested` is for the pre-audit-era founding introduce
     * (2026-08-06), which is real — the Mind's refusals stopped immediately
     * after — but has no audit row, and pretending otherwise would fabricate
     * evidence. Continuum can prove what was asked; it cannot locally prove
     * the remote tenet remains in force (probes observe drift).
     */
    introduceAuthorization: z
      .object({
        evidenceClass: z.enum(['audited_interaction', 'operator_attested']),
        interactionId: InteractionIdSchema.nullable(),
        acknowledgedAt: CanonicalTimestampSchema,
        tenetSha256: Sha256DigestSchema,
        tenetSummary: z.string().min(1).max(2_000),
      })
      .strict(),
    protocolVersion: z.literal(CONTINUUM_PROTOCOL_VERSION),
    policyVersion: z.literal(CONTINUUM_POLICY_VERSION),
    capabilityManifestVersion: z.string().min(1).max(128),
    supersedesBindingId: MindsBindingIdSchema.nullable(),
    boundAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      (value.introduceAuthorization.evidenceClass === 'audited_interaction') !==
      (value.introduceAuthorization.interactionId !== null)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['introduceAuthorization'],
        message:
          'audited_interaction requires an interactionId and operator_attested forbids one',
      });
    }
    if (
      new Set(value.permittedOutboundTasks).size !==
      value.permittedOutboundTasks.length
    ) {
      context.addIssue({
        code: 'custom',
        path: ['permittedOutboundTasks'],
        message: 'permitted outbound tasks must be unique',
      });
    }
    if (value.supersedesBindingId === value.bindingId) {
      context.addIssue({
        code: 'custom',
        path: ['supersedesBindingId'],
        message: 'a binding cannot supersede itself',
      });
    }
    if (value.bindingVersion === 1 && value.supersedesBindingId !== null) {
      context.addIssue({
        code: 'custom',
        path: ['supersedesBindingId'],
        message: 'the first binding version cannot supersede anything',
      });
    }
    if (value.bindingVersion > 1 && value.supersedesBindingId === null) {
      context.addIssue({
        code: 'custom',
        path: ['supersedesBindingId'],
        message: 'a corrected binding must name the version it supersedes',
      });
    }
  });

export type MindsOutboundTask = z.infer<typeof MindsOutboundTaskSchema>;
export type MindsPrincipalBinding = z.infer<
  typeof MindsPrincipalBindingSchema
>;
