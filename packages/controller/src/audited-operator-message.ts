import type {
  MindsClientPort,
  MindsEgressApproval,
  MindsMessage,
} from '@continuum/minds-adapter';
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
 * Closed legacy sender for the synchronous operator follow-up message.
 *
 * The old body wrote a STARTED audit and then performed a non-idempotent
 * `message.send` inside the caller's foreground wait — the exact shape the
 * durable Minds task protocol forbids. It now fails closed before any store
 * write, audit row, or transport call. The follow-up capability lives on as
 * the `followup.operator_message` task variant behind the Minds Task API
 * (Prepare → Confirm → API-owned Runner single send → Inbox).
 */
export const sendAuditedOperatorMessage = async (
  _options: AuditedOperatorMessageOptions,
): Promise<AuditedOperatorMessageResult> => {
  throw new AuditedOperatorMessageError(
    'PAID_PATH_MOVED',
    'the synchronous operator-message sender is permanently closed; prepare and confirm a followup.operator_message Minds task through the API (/minds-tasks/prepare then /minds-tasks/confirm) so the durable Runner performs the single at-most-once send',
  );
};
