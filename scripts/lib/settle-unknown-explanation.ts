/**
 * Settlement of a COMPLETION_UNKNOWN Personal Trust Lens explanation.
 *
 * A paid explanation invocation can end COMPLETION_UNKNOWN when the message
 * was dispatched but the reply wait failed at the transport level. The spend
 * may be real and the reply may exist server-side. This module adopts that
 * already-paid reply — read-only against Minds — under exactly the same
 * contracts as the live path:
 *
 *  - the outbound history row must canonicalize to the STARTED audit's
 *    `requestSha256` (proves it is the exact paid request);
 *  - the reply must be a fresh Mind message strictly newer than the outbound
 *    row, parse as one JSON object, satisfy the explanation schema, not echo
 *    the embedded correctExample, and pass the shared binding validator;
 *  - the COMPLETED audit and explanation record commit in ONE transaction via
 *    `commitPersonalTrustLensExplanation`, whose pairing checks are authority.
 *
 * Plan and commit are split so an operator CLI can render the plan, require
 * an exact `--confirm-presentation` digest, and only then commit. No path in
 * this module sends anything to Minds; callers fetch history themselves
 * through the read-only Broker channel.
 */
import {
  PersonalTrustLensContextSchema,
  PersonalTrustLensExplanationRecordSchema,
  PersonalTrustLensExplanationSchema,
  validatePersonalTrustLensExplanationBinding,
} from '../../packages/contracts/dist/src/index.js';
import {
  isMindReply,
  mindsReplyFingerprint,
  replyText,
} from '../../packages/minds-adapter/dist/src/adapter.js';
import { parseSingleJsonReply } from '../../packages/minds-adapter/dist/src/json.js';
import {
  MindsAuditRecordSchema,
  MindsInvocationReceiptSchema,
} from '../../packages/minds-adapter/dist/src/types.js';
import type { MindsMessage } from '../../packages/minds-adapter/dist/src/port.js';
import { deterministicId } from '../../packages/controller/dist/src/ids.js';
import {
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '../../packages/memory-kernel/dist/src/index.js';

/** Typed refusal: `code` is safe to print; the message never carries reply content. */
export class SettlementRefusedError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'SettlementRefusedError';
    this.code = code;
  }
}

const refuse = (code: string, message: string): never => {
  throw new SettlementRefusedError(code, message);
};

interface TaskEnvelope {
  readonly privateInput: unknown;
  readonly correctExample: unknown;
}

/** Local structural guard; the real contracts are enforced by the imported
 * package schemas on every field that reaches the commit. */
const asExplanationTaskEnvelope = (value: unknown): TaskEnvelope | null => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    record['protocol'] !== 'continuum.minds-task.v1' ||
    record['task'] !== 'explanation' ||
    !('privateInput' in record) ||
    !('correctExample' in record)
  ) {
    return null;
  }
  return { privateInput: record['privateInput'], correctExample: record['correctExample'] };
};

const AUDIT_PHASES = [
  'STARTED',
  'COMPLETED',
  'COMPLETION_UNKNOWN',
  'FAILED',
  'REJECTED',
] as const;

interface AuditRow {
  readonly interactionId: string;
  readonly phase: (typeof AUDIT_PHASES)[number];
  readonly task: string;
  readonly workspaceId: string;
  readonly alias: string;
  readonly requestSha256: string;
  readonly cognitionBalanceBefore: number | null;
  readonly occurredAt: string;
}

const asAuditRow = (value: unknown): AuditRow | null => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const phase = record['phase'];
  const balance = record['cognitionBalanceBefore'];
  if (
    record['protocol'] !== 'continuum.minds-audit.v1' ||
    typeof record['interactionId'] !== 'string' ||
    typeof phase !== 'string' ||
    !(AUDIT_PHASES as readonly string[]).includes(phase) ||
    typeof record['task'] !== 'string' ||
    typeof record['workspaceId'] !== 'string' ||
    typeof record['alias'] !== 'string' ||
    typeof record['requestSha256'] !== 'string' ||
    typeof record['occurredAt'] !== 'string' ||
    !(
      balance === null ||
      (typeof balance === 'number' && Number.isFinite(balance) && balance >= 0)
    )
  ) {
    return null;
  }
  return {
    interactionId: record['interactionId'],
    phase: phase as AuditRow['phase'],
    task: record['task'],
    workspaceId: record['workspaceId'],
    alias: record['alias'],
    requestSha256: record['requestSha256'],
    cognitionBalanceBefore: balance as number | null,
    occurredAt: record['occurredAt'],
  };
};

/** The four store capabilities settlement needs; structural so tests and the
 * dist-loaded live store both satisfy it. */
export interface SettlementStore {
  listMindsAuditRecords(workspaceId: string): readonly unknown[];
  getPersonalTrustLensExplanationByRequestId(
    workspaceId: string,
    requestId: string,
  ): unknown;
  getActiveWorkspaceOperatorBinding(
    workspaceId: string,
  ): { readonly operatorUserId: string } | null;
  commitPersonalTrustLensExplanation(input: {
    readonly audit: {
      readonly interactionId: string;
      readonly phase: 'COMPLETED';
      readonly task: 'explanation';
      readonly workspaceId: string;
      readonly replyFingerprint: string;
      readonly createdAt: string;
      readonly record: JsonValue;
    };
    readonly record: unknown;
  }): {
    readonly disposition: 'committed' | 'already_committed' | 'superseded_by_prior';
    readonly stored: unknown;
  };
}

export interface SettlementPlanInput {
  readonly store: SettlementStore;
  readonly history: readonly MindsMessage[];
  readonly mindId: string;
  readonly workspaceId: string;
  readonly interactionId: string;
  readonly requestId: string;
  readonly operatorUserId: string;
  /** Canonical ISO timestamp used as the settlement completion instant. */
  readonly settledAt: string;
}

export interface UnknownExplanationSettlementPlan {
  readonly disposition: 'planned';
  readonly presentation: JsonValue;
  readonly presentationSha256: string;
  readonly commitInput: Parameters<
    SettlementStore['commitPersonalTrustLensExplanation']
  >[0];
}

export interface AlreadySettledResult {
  readonly disposition: 'already_settled';
  readonly stored: unknown;
}

export const planUnknownExplanationSettlement = (
  input: SettlementPlanInput,
): UnknownExplanationSettlementPlan | AlreadySettledResult => {
  const binding = input.store.getActiveWorkspaceOperatorBinding(
    input.workspaceId,
  );
  if (binding === null || binding.operatorUserId !== input.operatorUserId) {
    refuse(
      'OPERATOR_BINDING_MISMATCH',
      'settlement requires the active Workspace operator binding to match the configured operator',
    );
  }
  const existing = input.store.getPersonalTrustLensExplanationByRequestId(
    input.workspaceId,
    input.requestId,
  );
  if (existing !== null) {
    return { disposition: 'already_settled', stored: existing };
  }

  const audits = input.store
    .listMindsAuditRecords(input.workspaceId)
    .flatMap((record) => {
      const parsed = asAuditRow(record);
      return parsed === null ? [] : [parsed];
    })
    .filter((record) => record.interactionId === input.interactionId);
  const started =
    audits.find((record) => record.phase === 'STARTED') ??
    refuse('INTERACTION_NOT_FOUND', 'no STARTED audit exists for this interaction');
  const terminal = audits.find(
    (record) =>
      record.phase === 'COMPLETED' ||
      record.phase === 'FAILED' ||
      record.phase === 'REJECTED',
  );
  if (terminal !== undefined) {
    refuse(
      'INTERACTION_ALREADY_TERMINAL',
      `interaction already carries a terminal ${terminal.phase} audit`,
    );
  }
  const unknown =
    audits.find((record) => record.phase === 'COMPLETION_UNKNOWN') ??
    refuse(
      'INTERACTION_NOT_UNKNOWN',
      'settlement only applies to COMPLETION_UNKNOWN interactions; a bare STARTED interaction must go through --acknowledge-dangling retry instead',
    );
  if (started.task !== 'explanation') {
    refuse(
      'TASK_NOT_EXPLANATION',
      `settlement currently supports the explanation task only, not ${started.task}`,
    );
  }

  const outbound = input.history.flatMap((row) => {
    const text = row.messageText;
    if (typeof text !== 'string' || text.trim().length === 0) return [];
    let parsed: unknown;
    try {
      parsed = parseSingleJsonReply(text);
    } catch {
      return [];
    }
    if (sha256CanonicalJson(parsed as JsonValue) !== started.requestSha256) {
      return [];
    }
    return [{ row, payload: parsed }];
  });
  if (outbound.length !== 1) {
    refuse(
      'OUTBOUND_MESSAGE_NOT_IDENTIFIED',
      `expected exactly one history row canonicalizing to the STARTED requestSha256, found ${String(outbound.length)}`,
    );
  }
  const outboundEntry =
    outbound[0] ??
    refuse('OUTBOUND_MESSAGE_NOT_IDENTIFIED', 'outbound history row is absent');
  const outboundRow = outboundEntry.row;
  const rawOutboundFingerprint = outboundRow.fingerprint;
  const outboundFingerprint =
    typeof rawOutboundFingerprint === 'string' &&
    rawOutboundFingerprint.length > 0
      ? rawOutboundFingerprint
      : refuse(
          'OUTBOUND_FINGERPRINT_MISSING',
          'the outbound history row carries no freshness fingerprint; replies cannot be safely attributed',
        );

  const envelope =
    asExplanationTaskEnvelope(outboundEntry.payload) ??
    refuse(
      'OUTBOUND_ENVELOPE_INVALID',
      'the outbound payload is not a continuum.minds-task.v1 explanation envelope',
    );
  const contextParse = PersonalTrustLensContextSchema.safeParse(
    envelope.privateInput,
  );
  const context = contextParse.success
    ? contextParse.data
    : refuse(
        'OUTBOUND_CONTEXT_INVALID',
        'the outbound privateInput does not satisfy the Personal Trust Lens context contract',
      );
  if (context.requestId !== input.requestId) {
    refuse(
      'REQUEST_ID_MISMATCH',
      'the outbound context carries a different requestId than the settlement request',
    );
  }
  if (context.workspaceId !== input.workspaceId) {
    refuse(
      'WORKSPACE_MISMATCH',
      'the outbound context belongs to a different Workspace',
    );
  }
  const exampleSha256 = sha256CanonicalJson(
    cloneAndFreezeJson(envelope.correctExample as JsonValue) as JsonValue,
  );

  const replies = input.history
    .filter((row) =>
      isMindReply(
        row,
        input.mindId,
        started.alias,
        outboundRow.messageText ?? '',
      ),
    )
    .filter((row) => {
      const fingerprint = row.fingerprint;
      return (
        typeof fingerprint === 'string' &&
        fingerprint.length > 0 &&
        fingerprint > (outboundFingerprint as string)
      );
    })
    .filter((row) => {
      const replyConversation = (row as { conversationId?: unknown })
        .conversationId;
      const outboundConversation = (
        outboundRow as { conversationId?: unknown }
      ).conversationId;
      return (
        typeof replyConversation !== 'string' ||
        typeof outboundConversation !== 'string' ||
        replyConversation === outboundConversation
      );
    })
    .sort((left, right) =>
      (left.fingerprint as string) < (right.fingerprint as string) ? -1 : 1,
    );
  const reply =
    replies[0] ??
    refuse(
      'REPLY_NOT_FOUND',
      'no Mind reply strictly newer than the outbound message exists in history; the outcome remains unknown',
    );

  const rawReply = replyText(reply);
  const replySha256 = `sha256:${sha256Utf8(rawReply)}`;
  const explanationCandidate = ((): unknown => {
    try {
      return parseSingleJsonReply(rawReply);
    } catch {
      return refuse(
        'REPLY_NOT_SINGLE_JSON',
        'the recovered reply is not exactly one JSON value',
      );
    }
  })();
  const explanationParse = PersonalTrustLensExplanationSchema.safeParse(
    explanationCandidate,
  );
  const explanation = explanationParse.success
    ? explanationParse.data
    : refuse(
        'REPLY_CONTRACT_INVALID',
        'the recovered reply does not satisfy the explanation output schema',
      );
  if (
    sha256CanonicalJson(cloneAndFreezeJson(explanation) as JsonValue) ===
    exampleSha256
  ) {
    refuse(
      'REPLY_ECHOES_EXAMPLE',
      'the recovered reply echoes the embedded correctExample verbatim',
    );
  }
  try {
    validatePersonalTrustLensExplanationBinding(context, explanation);
  } catch (error) {
    refuse(
      'REPLY_BINDING_INVALID',
      error instanceof Error
        ? error.message
        : 'the recovered reply is not bound to the approved context',
    );
  }

  const balanceBefore =
    unknown.cognitionBalanceBefore ??
    refuse(
      'BALANCE_BEFORE_MISSING',
      'the COMPLETION_UNKNOWN audit carries no pre-call Cognition balance; the invocation receipt cannot be reconstructed',
    );
  const replyFingerprint = mindsReplyFingerprint(
    started.alias,
    reply,
    replySha256 as never,
  );
  const invocationReceipt = MindsInvocationReceiptSchema.parse({
    protocol: 'continuum.minds-invocation-receipt.v1',
    interactionId: input.interactionId,
    task: 'explanation',
    alias: started.alias,
    requestSha256: started.requestSha256,
    replySha256,
    replyFingerprint,
    deliveryPath: 'history_recovery',
    historyFingerprintBefore: outboundFingerprint,
    cognitionBalanceBefore: balanceBefore,
    completedAt: input.settledAt,
  });
  const completedAudit = MindsAuditRecordSchema.parse({
    protocol: 'continuum.minds-audit.v1',
    interactionId: input.interactionId,
    phase: 'COMPLETED',
    task: 'explanation',
    workspaceId: input.workspaceId,
    alias: started.alias,
    requestSha256: started.requestSha256,
    replySha256,
    replyFingerprint,
    deliveryPath: 'history_recovery',
    cognitionBalanceBefore: balanceBefore,
    errorCode: null,
    occurredAt: input.settledAt,
  });
  const explanationId = deterministicId(
    'tle',
    'continuum.personal-trust-lens.explanation.v1',
    [input.workspaceId, input.requestId],
  );
  const contextSha256 = sha256CanonicalJson(
    cloneAndFreezeJson(context) as JsonValue,
  );
  const explanationSha256 = sha256CanonicalJson(
    cloneAndFreezeJson(explanation) as JsonValue,
  );
  const record = PersonalTrustLensExplanationRecordSchema.parse({
    protocol: 'continuum.personal-trust-lens-record.v1',
    context,
    explanation,
    invocationReceipt,
    receipt: {
      protocol: 'continuum.personal-trust-lens-receipt.v1',
      explanationId,
      requestId: input.requestId,
      workspaceId: input.workspaceId,
      candidateKind: context.candidate.kind,
      candidateId: context.candidate.id,
      candidateFingerprint: context.candidate.observableSurfaceFingerprint,
      reportSha256: context.reportSha256,
      contextSha256,
      explanationSha256,
      interactionId: input.interactionId,
      replyFingerprint,
      createdAt: input.settledAt,
    },
  });

  const presentation = cloneAndFreezeJson({
    protocol: 'continuum.trust-lens-settlement-presentation.v1',
    interactionId: input.interactionId,
    requestId: input.requestId,
    workspaceId: input.workspaceId,
    alias: started.alias,
    candidateId: context.candidate.id,
    candidateName: context.candidate.name,
    candidateFingerprint: context.candidate.observableSurfaceFingerprint,
    requestSha256: started.requestSha256,
    replySha256,
    replyFingerprint,
    upstreamReplyFingerprint: reply.fingerprint ?? null,
    deliveryPath: 'history_recovery',
    cognitionBalanceBefore: balanceBefore,
    explanationSummary: explanation.summary,
    fit: explanation.fit,
    recommendation: explanation.recommendation,
    uncertainty: explanation.uncertainty,
    effect:
      'append COMPLETED audit and commit the paired explanation record; no message is sent and no Cognition is spent',
  }) as JsonValue;

  return {
    disposition: 'planned',
    presentation,
    presentationSha256: sha256CanonicalJson(presentation),
    commitInput: {
      audit: {
        interactionId: input.interactionId,
        phase: 'COMPLETED',
        task: 'explanation',
        workspaceId: input.workspaceId,
        replyFingerprint,
        createdAt: input.settledAt,
        record: completedAudit as unknown as JsonValue,
      },
      record,
    },
  };
};
