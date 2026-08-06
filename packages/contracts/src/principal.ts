import { z } from 'zod';

import {
  BoundedLabelSchema,
  PrincipalIdSchema,
  ServiceIdSchema,
  UserIdSchema,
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
    ruleId: z
      .string()
      .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u)
      .max(128)
      .nullable(),
    ruleVersion: z
      .string()
      .regex(/^v[0-9]+(?:\.[0-9]+)*$/u)
      .nullable(),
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

export type PrincipalKind = z.infer<typeof PrincipalKindSchema>;
export type PrincipalBinding = z.infer<typeof PrincipalBindingSchema>;
