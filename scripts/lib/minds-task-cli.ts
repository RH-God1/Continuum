/**
 * Interactive, loopback-only consent core for durable paid Minds tasks.
 *
 * Private task input enters through a bounded EOF-terminated JSON stream.
 * The bearer returned by Prepare remains in this stack frame, while the
 * operator sees the full presentation on a separate controlling terminal.
 * This module never opens the Store, Broker, Keychain, or a network socket;
 * those boundaries are supplied by the API adapter at the executable edge.
 */

export const MINDS_TASK_STDIN_LIMIT_BYTES = 1_048_576;

type JsonPrimitive = null | boolean | number | string;
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };
export type JsonObject = { readonly [key: string]: JsonValue };

export interface MindsTaskPreparationHttpPreview {
  readonly requestId: string;
  readonly confirmationToken: string;
  readonly confirmationExpiresAt: string;
  readonly prepareRequestSha256: string;
  readonly requestSha256: string;
  readonly payloadSha256: string;
  readonly renderedManifestSha256: string;
  readonly authorityHead: {
    readonly sequence: number;
    readonly digest: string;
  };
  readonly presentation: JsonValue;
}

export interface MindsTaskConfirmationHttpRequest {
  readonly confirmationToken: string;
  readonly requestId: string;
  readonly prepareRequestSha256: string;
  readonly requestSha256: string;
  readonly payloadSha256: string;
  readonly renderedManifestSha256: string;
  readonly authorityHead: {
    readonly sequence: number;
    readonly digest: string;
  };
}

export interface MindsTaskConfirmationResult {
  readonly taskId: string;
  readonly actionId: string;
  readonly state: 'authorized';
  readonly sendBy: string;
}

export interface MindsTaskApi {
  prepare(request: JsonObject): Promise<MindsTaskPreparationHttpPreview>;
  confirm(
    request: MindsTaskConfirmationHttpRequest,
  ): Promise<MindsTaskConfirmationResult>;
}

export interface ConfirmationTerminal {
  available: boolean;
  showPrivatePreview(preview: JsonValue): Promise<void>;
  readLine(prompt: string): Promise<string | null>;
}

export interface MindsTaskCliInput {
  readonly argv: readonly string[];
  readonly request: JsonObject;
  readonly terminal: ConfirmationTerminal;
  readonly api: MindsTaskApi;
}

export type MindsTaskCliOutcome =
  | {
      readonly exitCode: 0;
      readonly body: MindsTaskConfirmationResult & {
        readonly next: 'open Continuum Task Inbox';
      };
    }
  | {
      readonly exitCode: 2 | 3 | 4;
      readonly body: {
        readonly outcome: 'confirmation_required' | 'failed';
        readonly code: string;
      };
    };

const SHA256 = /^sha256:[0-9a-f]{64}$/u;
const FORBIDDEN_ARGUMENTS = new Set([
  'confirm-task',
  '--confirmation-token',
  '--question',
  '--brief',
  '--text',
  '--message',
  '--consent-cognition-spend',
  '--consent-memory-egress',
]);

const isJsonValue = (value: unknown): value is JsonValue => {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return true;
  }
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Object.values(value as Record<string, unknown>).every(isJsonValue);
};

const isJsonObject = (value: unknown): value is JsonObject =>
  isJsonValue(value) && value !== null && !Array.isArray(value) &&
  typeof value === 'object';

export const parseMindsTaskRequestStdin = (
  bytes: Uint8Array,
): JsonObject => {
  if (bytes.byteLength > MINDS_TASK_STDIN_LIMIT_BYTES) {
    throw new Error('MINDS_TASK_STDIN_TOO_LARGE');
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('MINDS_TASK_STDIN_INVALID');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('MINDS_TASK_STDIN_INVALID');
  }
  if (!isJsonObject(parsed)) throw new Error('MINDS_TASK_STDIN_INVALID');
  return Object.freeze(parsed);
};

export const confirmationPhraseForDigest = (digest: string): string => {
  if (!SHA256.test(digest)) {
    throw new Error('MINDS_TASK_PRESENTATION_DIGEST_INVALID');
  }
  return `SEND ${digest.slice(-12)}`;
};

/**
 * Stable short error codes only. A transport or API failure surfaces its
 * already-sanitized SCREAMING_SNAKE code (API unreachable, challenge gone,
 * migration required); everything else collapses to the stage's generic
 * code. Causes, stacks, and response bodies never reach stdout.
 */
const stableCliErrorCode = (error: unknown, fallback: string): string =>
  error instanceof Error && /^[A-Z][A-Z0-9_]{2,63}$/u.test(error.message)
    ? error.message
    : fallback;

const hasForbiddenPaidArgument = (argv: readonly string[]): boolean =>
  argv.some((argument) => {
    const name = argument.split('=', 1)[0] ?? argument;
    return FORBIDDEN_ARGUMENTS.has(name);
  });

const publicPreviewWithoutBearer = (
  preview: MindsTaskPreparationHttpPreview,
): JsonObject => ({
  requestId: preview.requestId,
  confirmationExpiresAt: preview.confirmationExpiresAt,
  prepareRequestSha256: preview.prepareRequestSha256,
  requestSha256: preview.requestSha256,
  payloadSha256: preview.payloadSha256,
  renderedManifestSha256: preview.renderedManifestSha256,
  authorityHead: preview.authorityHead,
  presentation: preview.presentation,
});

const confirmationRequestFromPreview = (
  preview: MindsTaskPreparationHttpPreview,
): MindsTaskConfirmationHttpRequest => ({
  confirmationToken: preview.confirmationToken,
  requestId: preview.requestId,
  prepareRequestSha256: preview.prepareRequestSha256,
  requestSha256: preview.requestSha256,
  payloadSha256: preview.payloadSha256,
  renderedManifestSha256: preview.renderedManifestSha256,
  authorityHead: preview.authorityHead,
});

const validatePreview = (
  preview: MindsTaskPreparationHttpPreview,
  request: JsonObject,
): void => {
  if (
    typeof request['requestId'] !== 'string' ||
    preview.requestId !== request['requestId'] ||
    typeof preview.confirmationToken !== 'string' ||
    preview.confirmationToken.length < 16 ||
    !SHA256.test(preview.prepareRequestSha256) ||
    !SHA256.test(preview.requestSha256) ||
    !SHA256.test(preview.payloadSha256) ||
    !SHA256.test(preview.renderedManifestSha256) ||
    !Number.isSafeInteger(preview.authorityHead.sequence) ||
    preview.authorityHead.sequence < 0 ||
    !SHA256.test(preview.authorityHead.digest) ||
    !isJsonValue(preview.presentation)
  ) {
    throw new Error('MINDS_TASK_PREVIEW_INVALID');
  }
};

export const runMindsTaskCli = async (
  input: MindsTaskCliInput,
): Promise<MindsTaskCliOutcome> => {
  if (
    hasForbiddenPaidArgument(input.argv) ||
    input.argv.length !== 1 ||
    input.argv[0] !== '--request-stdin'
  ) {
    return {
      exitCode: 2,
      body: {
        outcome: 'confirmation_required',
        code: 'NON_INTERACTIVE_PAID_CONFIRM_FORBIDDEN',
      },
    };
  }
  if (!input.terminal.available) {
    return {
      exitCode: 3,
      body: {
        outcome: 'confirmation_required',
        code: 'CONFIRMATION_REQUIRES_TTY',
      },
    };
  }

  let preview: MindsTaskPreparationHttpPreview;
  try {
    preview = await input.api.prepare(input.request);
    validatePreview(preview, input.request);
    await input.terminal.showPrivatePreview(publicPreviewWithoutBearer(preview));
  } catch (error) {
    return {
      exitCode: 4,
      body: {
        outcome: 'failed',
        code: stableCliErrorCode(error, 'MINDS_TASK_PREPARE_FAILED'),
      },
    };
  }

  const expected = confirmationPhraseForDigest(
    preview.renderedManifestSha256,
  );
  let typed: string | null;
  try {
    typed = await input.terminal.readLine(
      `Type ${expected} exactly to authorize the displayed task: `,
    );
  } catch {
    typed = null;
  }
  if (typed === null) {
    return {
      exitCode: 3,
      body: {
        outcome: 'confirmation_required',
        code: 'CONFIRMATION_INTERRUPTED',
      },
    };
  }
  if (typed !== expected) {
    return {
      exitCode: 3,
      body: {
        outcome: 'confirmation_required',
        code: 'CONFIRMATION_MISMATCH',
      },
    };
  }

  try {
    const confirmed = await input.api.confirm(
      confirmationRequestFromPreview(preview),
    );
    if (
      confirmed.state !== 'authorized' ||
      confirmed.taskId !== confirmed.actionId ||
      !/^acn_[0-9a-f-]{36}$/u.test(confirmed.actionId)
    ) {
      throw new Error('MINDS_TASK_CONFIRM_RESPONSE_INVALID');
    }
    return {
      exitCode: 0,
      body: {
        ...confirmed,
        next: 'open Continuum Task Inbox',
      },
    };
  } catch (error) {
    return {
      exitCode: 4,
      body: {
        outcome: 'failed',
        code: stableCliErrorCode(error, 'MINDS_TASK_CONFIRM_FAILED'),
      },
    };
  }
};
