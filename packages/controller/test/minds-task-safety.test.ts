import type { MindsTaskSafetyPolicy } from '@continuum/contracts';
import { describe, expect, it } from 'vitest';

import { evaluateMindsTaskSafety } from '../src/index.js';

const POLICY = Object.freeze({
  protocol: 'continuum.minds-task-safety-policy.v1',
  baseUnresolvedPerMind: 1,
  maxDifferentAliasOverrides: 1,
  attentionAfterMs: 300_000,
  circuitOpenAfterMs: 900_000,
  attemptWindowMs: 86_400_000,
  automaticRecoveryHorizonMs: 86_400_000,
  attemptBudgetScope: 'continuum_instance_minds_credential',
  preflightRetryMs: 30_000,
  minimumCognitionBalance: 1,
  maxAttemptedSendsPerWindow: 8,
  maxSendDelayMs: 600_000,
  allowOneDifferentAliasOverride: true,
}) satisfies MindsTaskSafetyPolicy;

const FIRST_ALIAS = 'ctm-11111111111111111111-capture';
const SECOND_ALIAS = 'ctm-22222222222222222222-conversation';
const THIRD_ALIAS = 'ctm-33333333333333333333-creation';
const FIRST_ACTION = 'acn_11111111-1111-4111-8111-111111111111';
const SECOND_ACTION = 'acn_22222222-2222-4222-8222-222222222222';

const unresolved = (
  overrides: Partial<{
    readonly actionId: string;
    readonly alias: string;
    readonly ageMs: number;
    readonly responseConflict: boolean;
  }> = {},
) => ({
  actionId: FIRST_ACTION,
  alias: FIRST_ALIAS,
  ageMs: 0,
  responseConflict: false,
  ...overrides,
});

const snapshot = (
  overrides: Partial<Parameters<typeof evaluateMindsTaskSafety>[0]> = {},
): Parameters<typeof evaluateMindsTaskSafety>[0] => ({
  credentialWideAttemptedSendsInWindow: 0,
  requestedAlias: SECOND_ALIAS,
  overrideForActionId: null,
  policy: POLICY,
  unresolved: [],
  ...overrides,
});

describe('Minds task local spend and unresolved safety policy', () => {
  it('applies disabled, rolling-cap, circuit, and alias checks in fail-closed priority order', () => {
    expect(
      evaluateMindsTaskSafety(
        snapshot({
          policy: { ...POLICY, maxAttemptedSendsPerWindow: 0 },
          credentialWideAttemptedSendsInWindow: 99,
          requestedAlias: FIRST_ALIAS,
          unresolved: [unresolved({ responseConflict: true })],
        }),
      ),
    ).toMatchObject({ allowed: false, code: 'PAID_MINDS_DISABLED' });

    expect(
      evaluateMindsTaskSafety(
        snapshot({
          credentialWideAttemptedSendsInWindow: 8,
          requestedAlias: FIRST_ALIAS,
          unresolved: [unresolved({ responseConflict: true })],
        }),
      ),
    ).toMatchObject({ allowed: false, code: 'ROLLING_ATTEMPT_CAP' });

    expect(
      evaluateMindsTaskSafety(
        snapshot({
          requestedAlias: FIRST_ALIAS,
          unresolved: [unresolved({ responseConflict: true })],
        }),
      ),
    ).toMatchObject({ allowed: false, code: 'CIRCUIT_OPEN' });

    expect(
      evaluateMindsTaskSafety(
        snapshot({
          requestedAlias: FIRST_ALIAS,
          unresolved: [unresolved({ ageMs: 899_999 })],
        }),
      ),
    ).toMatchObject({ allowed: false, code: 'ALIAS_CONFLICT' });
  });

  it('opens the local circuit at exactly fifteen minutes, never one millisecond early', () => {
    expect(
      evaluateMindsTaskSafety(
        snapshot({
          unresolved: [unresolved({ ageMs: 899_999 })],
        }),
      ),
    ).toMatchObject({ allowed: false, code: 'UNRESOLVED_TASK' });
    expect(
      evaluateMindsTaskSafety(
        snapshot({
          unresolved: [unresolved({ ageMs: 900_000 })],
        }),
      ),
    ).toMatchObject({ allowed: false, code: 'CIRCUIT_OPEN' });
  });

  it('allows an empty slot and requires an action-bound override for one different alias', () => {
    expect(evaluateMindsTaskSafety(snapshot())).toEqual({
      allowed: true,
      overrideUsed: false,
    });

    const occupied = [unresolved()];
    expect(
      evaluateMindsTaskSafety(snapshot({ unresolved: occupied })),
    ).toMatchObject({ allowed: false, code: 'UNRESOLVED_TASK' });
    expect(
      evaluateMindsTaskSafety(
        snapshot({ unresolved: occupied, overrideForActionId: SECOND_ACTION }),
      ),
    ).toMatchObject({ allowed: false, code: 'UNRESOLVED_TASK' });
    expect(
      evaluateMindsTaskSafety(
        snapshot({ unresolved: occupied, overrideForActionId: FIRST_ACTION }),
      ),
    ).toEqual({
      allowed: true,
      overrideUsed: true,
      unresolvedActionId: FIRST_ACTION,
    });
  });

  it('never lets one override admit a third unresolved task', () => {
    expect(
      evaluateMindsTaskSafety(
        snapshot({
          requestedAlias: THIRD_ALIAS,
          overrideForActionId: FIRST_ACTION,
          unresolved: [
            unresolved(),
            unresolved({ actionId: SECOND_ACTION, alias: SECOND_ALIAS }),
          ],
        }),
      ),
    ).toMatchObject({ allowed: false, code: 'UNRESOLVED_TASK' });
  });

  it('treats the attempted-send cap as inclusive at the exact boundary', () => {
    expect(
      evaluateMindsTaskSafety(
        snapshot({ credentialWideAttemptedSendsInWindow: 7 }),
      ),
    ).toEqual({ allowed: true, overrideUsed: false });
    expect(
      evaluateMindsTaskSafety(
        snapshot({ credentialWideAttemptedSendsInWindow: 8 }),
      ),
    ).toMatchObject({ allowed: false, code: 'ROLLING_ATTEMPT_CAP' });
  });
});
