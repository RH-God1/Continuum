import { z } from 'zod';

import {
  BoundedLabelSchema,
  CanonicalTimestampSchema,
  PrincipalIdSchema,
  RuleIdSchema,
  RuleVersionSchema,
  ServiceIdSchema,
  UserIdSchema,
  WorkspaceOperatorBindingIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';

/**
 * ADR-002: one principal model for every actor. Humans, Minds, deterministic
 * workers, and internal services submit the same Proposal envelope; only
 * their policy profiles differ. A Minds-specific proposal type must never
 * reappear — new agent kinds are configuration, not architecture.
 */
export const PrincipalKindSchema = z.enum([
  'human',
  'mind',
  'worker',
  'service',
]);

export const PrincipalBindingSchema = z
  .object({
    protocol: z.literal('continuum.principal-binding.v1'),
    principalId: PrincipalIdSchema,
    kind: PrincipalKindSchema,
    displayName: BoundedLabelSchema,
    workspaceId: WorkspaceIdSchema,
    /** Platform Mind bound to this principal; exactly for kind 'mind'. */
    mindId: z.string().uuid().nullable(),
    /** Registered deterministic rule; exactly for kind 'worker'. */
    ruleId: RuleIdSchema.nullable(),
    ruleVersion: RuleVersionSchema.nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (
      value.kind === 'human' &&
      !UserIdSchema.safeParse(value.principalId).success
    ) {
      issue('a human principal must carry a usr_ identity');
    }
    if (
      value.kind !== 'human' &&
      !ServiceIdSchema.safeParse(value.principalId).success
    ) {
      issue('a non-human principal must carry a svc_ identity');
    }
    if ((value.kind === 'mind') !== (value.mindId !== null)) {
      issue('exactly the mind kind binds a platform mindId');
    }
    const isWorker = value.kind === 'worker';
    if (isWorker !== (value.ruleId !== null) || isWorker !== (value.ruleVersion !== null)) {
      issue('exactly the worker kind binds ruleId and ruleVersion');
    }
  });

/**
 * The human who owns confirmations for one Continuum Workspace.
 *
 * This authority is deliberately independent of any Minds seat. A remote
 * seat may be replaced, disabled, or absent without changing who can approve
 * an action. Corrections append a contiguous version that names the binding
 * it supersedes; storage rejects updates and deletes.
 */
export const WorkspaceOperatorBindingSchema = z
  .object({
    protocol: z.literal('continuum.workspace-operator-binding.v1'),
    bindingId: WorkspaceOperatorBindingIdSchema,
    bindingVersion: z.number().int().positive().max(1_000_000),
    workspaceId: WorkspaceIdSchema,
    operatorUserId: UserIdSchema,
    supersedesBindingId: WorkspaceOperatorBindingIdSchema.nullable(),
    boundAt: CanonicalTimestampSchema,
    reason: BoundedLabelSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.supersedesBindingId === value.bindingId) {
      context.addIssue({
        code: 'custom',
        path: ['supersedesBindingId'],
        message: 'an operator binding cannot supersede itself',
      });
    }
    if (value.bindingVersion === 1 && value.supersedesBindingId !== null) {
      context.addIssue({
        code: 'custom',
        path: ['supersedesBindingId'],
        message: 'the first operator binding cannot supersede anything',
      });
    }
    if (value.bindingVersion > 1 && value.supersedesBindingId === null) {
      context.addIssue({
        code: 'custom',
        path: ['supersedesBindingId'],
        message: 'a corrected operator binding must name the version it supersedes',
      });
    }
  });

export type PrincipalKind = z.infer<typeof PrincipalKindSchema>;
export type PrincipalBinding = z.infer<typeof PrincipalBindingSchema>;
export type WorkspaceOperatorBinding = z.infer<
  typeof WorkspaceOperatorBindingSchema
>;
