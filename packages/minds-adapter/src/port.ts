import type { MindsEgressApproval, MindsTask } from './types.js';

export interface MindsConversation {
  readonly conversationId: string;
  readonly alias?: string | null;
  readonly mindId?: string;
}

export interface MindsMessage {
  readonly fingerprint?: string;
  readonly messageText?: string | null;
  readonly senderType?: number | null;
  readonly senderId?: string | null;
  readonly mindId?: string | null;
  readonly alias?: string;
}

export type MindsWaitOutcome =
  | { readonly timedOut: true }
  | { readonly timedOut: false; readonly reply: MindsMessage };

export interface MindsClientPort {
  getMind(
    mindId: string,
    signal?: AbortSignal,
  ): Promise<{ readonly mindId: string; readonly isEnabled?: boolean }>;

  getCognitionBalance(
    mindId: string,
    signal?: AbortSignal,
  ): Promise<{ readonly mindId: string; readonly cognition: number }>;

  ensureConversation(
    alias: string,
    mindId: string,
    signal?: AbortSignal,
  ): Promise<MindsConversation>;

  getLatestHistoryFingerprint(
    alias: string,
    signal?: AbortSignal,
  ): Promise<string | undefined>;

  sendMessage(input: {
    readonly alias: string;
    readonly messageText: string;
    readonly signal?: AbortSignal;
  }): Promise<Readonly<Record<string, unknown>>>;

  waitForReply(input: {
    readonly alias: string;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
    readonly sentMessageText?: string;
    readonly afterFingerprint?: string;
  }): Promise<MindsWaitOutcome>;

  getHistory(
    alias: string,
    options: {
      readonly limit: number;
      readonly after?: string;
      readonly signal?: AbortSignal;
    },
  ): Promise<readonly MindsMessage[]>;
}

/**
 * Context used to bind a metered native-Broker execution to the exact
 * Continuum invocation that already passed durable admission.
 */
export interface MindsInvocationTransportContext {
  readonly interactionId: string;
  readonly workspaceId: string;
  readonly task: MindsTask;
  readonly requestSha256: string;
  readonly egressApproval: MindsEgressApproval;
}

/**
 * Optional capability implemented by transports that need an immutable,
 * per-invocation authorization view (the Keychain Broker). Ordinary HTTP
 * clients remain plain MindsClientPort implementations.
 */
export interface MindsInvocationScopedClientPort extends MindsClientPort {
  forInvocation(context: MindsInvocationTransportContext): MindsClientPort;
}
