import {
  ActionIdSchema,
  MindsAliasSchema,
  MindsTaskSafetyPolicySchema,
  type MindsTaskSafetyPolicy,
} from '@continuum/contracts';
import { z } from 'zod';

export interface MindsTaskSafetySnapshot {
  /**
   * One credential-wide rolling count for this Continuum instance. It is
   * deliberately not scoped by Workspace, Mind, or task variant.
   */
  readonly credentialWideAttemptedSendsInWindow: number;
  readonly requestedAlias: string;
  /** An override is an exact Action identity, never a caller-controlled flag. */
  readonly overrideForActionId: string | null;
  readonly policy: MindsTaskSafetyPolicy;
  readonly unresolved: readonly {
    readonly actionId: string;
    readonly alias: string;
    readonly ageMs: number;
    readonly responseConflict: boolean;
  }[];
}

export type MindsTaskSafetyDecision =
  | { readonly allowed: true; readonly overrideUsed: false }
  | {
      readonly allowed: true;
      readonly overrideUsed: true;
      readonly unresolvedActionId: string;
    }
  | {
      readonly allowed: false;
      readonly code:
        | 'PAID_MINDS_DISABLED'
        | 'ROLLING_ATTEMPT_CAP'
        | 'UNRESOLVED_TASK'
        | 'CIRCUIT_OPEN'
        | 'ALIAS_CONFLICT';
      readonly detail: string;
    };

const MindsTaskSafetySnapshotSchema = z
  .object({
    credentialWideAttemptedSendsInWindow: z.number().int().nonnegative(),
    requestedAlias: MindsAliasSchema,
    overrideForActionId: ActionIdSchema.nullable(),
    policy: MindsTaskSafetyPolicySchema,
    unresolved: z.array(
      z
        .object({
          actionId: ActionIdSchema,
          alias: MindsAliasSchema,
          ageMs: z.number().int().nonnegative(),
          responseConflict: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict();

/**
 * Evaluate local paid-execution admission in the fixed fail-closed order.
 *
 * This pure function grants no authority and performs no Provider operation.
 * The caller must derive the snapshot from durable server-owned state and must
 * re-evaluate it inside the later authorization/dispatch transaction.
 */
export const evaluateMindsTaskSafety = (
  input: MindsTaskSafetySnapshot,
): MindsTaskSafetyDecision => {
  const snapshot = MindsTaskSafetySnapshotSchema.parse(input);

  if (snapshot.policy.maxAttemptedSendsPerWindow === 0) {
    return Object.freeze({
      allowed: false,
      code: 'PAID_MINDS_DISABLED',
      detail: 'paid Minds execution is disabled by local policy',
    });
  }

  if (
    snapshot.credentialWideAttemptedSendsInWindow >=
    snapshot.policy.maxAttemptedSendsPerWindow
  ) {
    return Object.freeze({
      allowed: false,
      code: 'ROLLING_ATTEMPT_CAP',
      detail: 'rolling 24-hour attempted-send cap reached',
    });
  }

  if (
    snapshot.unresolved.some(
      (task) =>
        task.responseConflict ||
        task.ageMs >= snapshot.policy.circuitOpenAfterMs,
    )
  ) {
    return Object.freeze({
      allowed: false,
      code: 'CIRCUIT_OPEN',
      detail: 'an unresolved task opened the local spend circuit',
    });
  }

  if (
    snapshot.unresolved.some((task) => task.alias === snapshot.requestedAlias)
  ) {
    return Object.freeze({
      allowed: false,
      code: 'ALIAS_CONFLICT',
      detail: 'the requested alias already has unresolved work',
    });
  }

  if (snapshot.unresolved.length === 0) {
    return Object.freeze({ allowed: true, overrideUsed: false });
  }

  if (
    snapshot.unresolved.length === 1 &&
    snapshot.overrideForActionId === snapshot.unresolved[0]?.actionId
  ) {
    return Object.freeze({
      allowed: true,
      overrideUsed: true,
      unresolvedActionId: snapshot.unresolved[0].actionId,
    });
  }

  return Object.freeze({
    allowed: false,
    code: 'UNRESOLVED_TASK',
    detail: 'one unresolved task already occupies this Mind',
  });
};
