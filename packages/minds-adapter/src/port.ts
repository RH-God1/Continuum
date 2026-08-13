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

export interface MindsHistoryOptions {
  readonly limit: number;
  readonly after?: string;
  readonly signal?: AbortSignal;
}

export interface MindsUsageOptions {
  readonly interval?: string;
  readonly startTime?: string;
  readonly endTime?: string;
  readonly signal?: AbortSignal;
}

export interface MindsMind {
  readonly mindId: string;
  readonly isEnabled?: boolean;
}

export interface MindsBalance {
  readonly mindId: string;
  readonly cognition: number;
}

/**
 * Post-STARTED recovery receives this deliberately read-only capability view.
 * Keeping send/ensure/create out of the type surface prevents recovery code
 * from accidentally manufacturing a second paid task-body POST.
 */
export interface MindsRecoveryPort {
  getMind(mindId: string, signal?: AbortSignal): Promise<MindsMind>;
  getCognitionBalance(
    mindId: string,
    signal?: AbortSignal,
  ): Promise<MindsBalance>;
  getHistory(
    alias: string,
    options: MindsHistoryOptions,
  ): Promise<readonly MindsMessage[]>;
  getCognitionUsage?(
    mindId: string,
    options?: MindsUsageOptions,
  ): Promise<unknown>;
}

export type MindsWaitOutcome =
  | { readonly timedOut: true }
  | { readonly timedOut: false; readonly reply: MindsMessage };

export interface MindsClientPort {
  getMind(mindId: string, signal?: AbortSignal): Promise<MindsMind>;

  getCognitionBalance(
    mindId: string,
    signal?: AbortSignal,
  ): Promise<MindsBalance>;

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
    options: MindsHistoryOptions,
  ): Promise<readonly MindsMessage[]>;
}

/**
 * Context used to bind a metered native-Broker execution to the exact
 * Continuum invocation that already passed durable admission.
 */
export interface MindsInvocationTransportContext {
  /** Durable Action identity; absent only on legacy read/test call paths. */
  readonly actionId?: string;
  /** Immutable confirmed Preparation paired with actionId. */
  readonly preparationId?: string;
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
