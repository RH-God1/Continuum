import {
  CanonicalTimestampSchema,
  InteractionIdSchema,
  WorkspaceIdSchema,
} from '@continuum/contracts';
import {
  MindsEgressApprovalSchema,
  MindsAuditRecordSchema,
  conversationAlias,
  type MindsAuditRecord,
  type MindsClientPort,
  type MindsEgressApproval,
  type MindsInvocationScopedClientPort,
  type MindsMessage,
} from '@continuum/minds-adapter';
import { sha256CanonicalJson, sha256Utf8 } from '@continuum/memory-kernel';
import type { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

export class AuditedOperatorMessageError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuditedOperatorMessageError';
    this.code = code;
  }
}

export interface AuditedOperatorMessageOptions {
  readonly store: ContinuumSQLiteStore;
  readonly client: MindsClientPort;
  readonly mindId: string;
  readonly workspaceId: string;
  readonly messageText: string;
  readonly egressApproval: MindsEgressApproval;
  readonly minimumCognitionBalance: number;
  readonly timeoutMs: number;
  readonly interactionIdFactory: () => string;
  readonly now: () => string;
}

export interface AuditedOperatorMessageResult {
  readonly interactionId: string;
  readonly alias: string;
  readonly reply: MindsMessage;
  readonly replyText: string;
  readonly cognitionBalanceBefore: number;
}

/**
 * Sends the fixed operator onboarding/follow-up message through the same
 * durable STARTED → COMPLETED/FAILED accounting boundary as structured work.
 * The function does not perform consent or daily-cap policy; callers must run
 * live preflight first. A dangling STARTED row intentionally blocks later
 * spending if even failure auditing cannot be persisted.
 */
export const sendAuditedOperatorMessage = async (
  options: AuditedOperatorMessageOptions,
): Promise<AuditedOperatorMessageResult> => {
  const workspaceId = WorkspaceIdSchema.parse(options.workspaceId);
  const interactionId = InteractionIdSchema.parse(
    options.interactionIdFactory(),
  );
  const alias = conversationAlias(workspaceId, 'followup');
  const requestSha256 = `sha256:${sha256Utf8(options.messageText)}`;
  const approval = MindsEgressApprovalSchema.parse(options.egressApproval);
  let started = false;
  let completed = false;
  let remoteSubmissionAttempted = false;
  let cognitionBalanceBefore: number | null = null;
  let observedReplySha256: string | null = null;

  const append = (
    phase: MindsAuditRecord['phase'],
    fields: {
      readonly occurredAt: string;
      readonly replySha256?: string;
      readonly replyFingerprint?: string;
      readonly deliveryPath?: 'wait_for_reply';
      readonly errorCode?: string;
    },
  ) => {
    const occurredAt = CanonicalTimestampSchema.parse(fields.occurredAt);
    const record = MindsAuditRecordSchema.parse({
      protocol: 'continuum.minds-audit.v1',
      interactionId,
      phase,
      task: 'followup',
      workspaceId,
      alias,
      requestSha256,
      replySha256: fields.replySha256 ?? null,
      replyFingerprint: fields.replyFingerprint ?? null,
      deliveryPath:
        fields.deliveryPath ?? (phase === 'STARTED' ? 'none' : null),
      cognitionBalanceBefore,
      errorCode: fields.errorCode ?? null,
      occurredAt,
    });
    return options.store.appendMindsAuditRecord({
      interactionId,
      phase,
      task: 'followup',
      workspaceId,
      replyFingerprint: record.replyFingerprint,
      createdAt: occurredAt,
      record,
    });
  };

  try {
    const startedAt = CanonicalTimestampSchema.parse(options.now());
    if (
      approval.workspaceId !== workspaceId ||
      approval.task !== 'followup' ||
      approval.payloadSha256 !== sha256CanonicalJson(options.messageText) ||
      approval.approvedAt > startedAt ||
      approval.expiresAt <= startedAt
    ) {
      throw new AuditedOperatorMessageError(
        'EGRESS_APPROVAL_INVALID',
        'operator-message egress approval is absent, expired, or not bound to the exact message',
      );
    }
    append('STARTED', { occurredAt: startedAt });
    started = true;
    const candidate = options.client as Partial<MindsInvocationScopedClientPort>;
    const client =
      typeof candidate.forInvocation === 'function'
        ? candidate.forInvocation({
            interactionId,
            workspaceId,
            task: 'followup',
            requestSha256,
            egressApproval: approval,
          })
        : options.client;
    const mind = await client.getMind(options.mindId);
    if (mind.mindId !== options.mindId || mind.isEnabled !== true) {
      throw new AuditedOperatorMessageError(
        'MIND_DISABLED',
        'configured Mind is absent, mismatched, or disabled',
      );
    }
    const balance = await client.getCognitionBalance(options.mindId);
    if (
      balance.mindId !== options.mindId ||
      !Number.isFinite(balance.cognition) ||
      balance.cognition < options.minimumCognitionBalance
    ) {
      throw new AuditedOperatorMessageError(
        'COGNITION_BUDGET',
        'Cognition balance is invalid or below the configured floor',
      );
    }
    cognitionBalanceBefore = balance.cognition;
    const conversation = await client.ensureConversation(
      alias,
      options.mindId,
    );
    if (
      conversation.mindId !== undefined &&
      conversation.mindId !== options.mindId
    ) {
      throw new AuditedOperatorMessageError(
        'PROTOCOL_INVALID',
        'conversation alias is bound to a different Mind',
      );
    }
    const before = await client.getLatestHistoryFingerprint(alias);
    remoteSubmissionAttempted = true;
    await client.sendMessage({
      alias,
      messageText: options.messageText,
    });
    const wait = await client.waitForReply({
      alias,
      timeoutMs: options.timeoutMs,
      sentMessageText: options.messageText,
      ...(before === undefined ? {} : { afterFingerprint: before }),
    });
    if (wait.timedOut) {
      throw new AuditedOperatorMessageError(
        'TIMEOUT',
        'operator message produced no reply before timeout',
      );
    }
    const replyText = wait.reply.messageText ?? '';
    if (replyText.length === 0 || replyText === options.messageText) {
      throw new AuditedOperatorMessageError(
        'PROTOCOL_INVALID',
        'operator-message reply is empty or echoes the sent message',
      );
    }
    observedReplySha256 = `sha256:${sha256Utf8(replyText)}`;
    const replyFingerprint = sha256CanonicalJson({
      alias,
      upstreamFingerprint: wait.reply.fingerprint ?? null,
      senderId: wait.reply.senderId ?? wait.reply.mindId ?? null,
      replySha256: observedReplySha256,
    });
    const audit = append('COMPLETED', {
      occurredAt: options.now(),
      replySha256: observedReplySha256,
      replyFingerprint,
      deliveryPath: 'wait_for_reply',
    });
    if (audit.disposition === 'duplicate') {
      throw new AuditedOperatorMessageError(
        'DUPLICATE_REPLY',
        'reply was already attributed to another follow-up interaction',
      );
    }
    completed = true;
    return Object.freeze({
      interactionId,
      alias,
      reply: wait.reply,
      replyText,
      cognitionBalanceBefore,
    });
  } catch (rawError) {
    if (started && !completed) {
      const code =
        rawError instanceof AuditedOperatorMessageError
          ? rawError.code
          : 'OPERATOR_MESSAGE_FAILED';
      try {
        append(remoteSubmissionAttempted ? 'COMPLETION_UNKNOWN' : 'FAILED', {
          occurredAt: options.now(),
          ...(observedReplySha256 === null
            ? {}
            : { replySha256: observedReplySha256 }),
          errorCode: code,
        });
      } catch (auditError) {
        throw new AuditedOperatorMessageError(
          'AUDIT_FAILURE',
          `operator-message failure could not be audited: ${
            auditError instanceof Error ? auditError.message : String(auditError)
          }`,
        );
      }
    }
    throw rawError;
  }
};
