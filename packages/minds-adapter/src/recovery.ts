import {
  ActionIdSchema,
  CanonicalTimestampSchema,
  InteractionIdSchema,
  MindsAliasSchema,
  MindsTaskPreparationIdSchema,
  MindsTaskVariantSchema,
  MindsTransportTaskSchema,
  Sha256DigestSchema,
  WorkspaceIdSchema,
  transportTaskForVariant,
  type ActionId,
  type MindsTaskPreparationId,
  type MindsTaskVariant,
  type MindsTransportTask,
} from '@continuum/contracts';
import {
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
  type Sha256Digest,
} from '@continuum/memory-kernel';
import { z } from 'zod';

import { parseSingleJsonReply } from './json.js';
import type { MindsMessage, MindsRecoveryPort } from './port.js';

export const MINDS_HISTORY_PAGE_SIZE = 200;
export const MAX_RECOVERY_HISTORY_PAGES = 4;

const CursorSchema = z
  .string()
  .min(1)
  .refine((value) => new TextEncoder().encode(value).byteLength <= 256, {
    message: 'cursor must be at most 256 UTF-8 bytes',
  });
const ResponseNonceSchema = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/u);

export const MindsHistorySnapshotSchema = z
  .object({
    protocol: z.literal('continuum.minds-history-snapshot.v1'),
    capturedAt: CanonicalTimestampSchema,
    rowCount: z.number().int().min(0).max(MINDS_HISTORY_PAGE_SIZE),
    fingerprintDigests: z.array(Sha256DigestSchema).max(MINDS_HISTORY_PAGE_SIZE),
    firstCursor: CursorSchema.nullable(),
    lastCursor: CursorSchema.nullable(),
    windowMayBeTruncated: z.boolean(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.fingerprintDigests.length !== value.rowCount) {
      context.addIssue({
        code: 'custom',
        path: ['fingerprintDigests'],
        message: 'every snapshot row must contribute one fingerprint digest',
      });
    }
    if (new Set(value.fingerprintDigests).size !== value.fingerprintDigests.length) {
      context.addIssue({
        code: 'custom',
        path: ['fingerprintDigests'],
        message: 'snapshot fingerprint digests must be unique',
      });
    }
    const sortedDigests = [...value.fingerprintDigests].sort();
    if (
      sortedDigests.some(
        (digest, index) => digest !== value.fingerprintDigests[index],
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['fingerprintDigests'],
        message: 'snapshot fingerprint digests must be strictly sorted',
      });
    }
    const empty = value.rowCount === 0;
    const hasAnyCursor =
      value.firstCursor !== null || value.lastCursor !== null;
    const hasBothCursors =
      value.firstCursor !== null && value.lastCursor !== null;
    if ((empty && hasAnyCursor) || (!empty && !hasBothCursors)) {
      context.addIssue({
        code: 'custom',
        path: ['firstCursor'],
        message: 'empty snapshots have null cursors and non-empty snapshots have both cursors',
      });
    }
    if (!empty) {
      const digestSet = new Set(value.fingerprintDigests);
      for (const [path, cursor] of [
        ['firstCursor', value.firstCursor],
        ['lastCursor', value.lastCursor],
      ] as const) {
        if (
          cursor !== null &&
          !digestSet.has(`sha256:${sha256Utf8(cursor)}`)
        ) {
          context.addIssue({
            code: 'custom',
            path: [path],
            message: 'snapshot boundary cursor is not represented in the fingerprint digest set',
          });
        }
      }
    }
    if (value.windowMayBeTruncated !== (value.rowCount === MINDS_HISTORY_PAGE_SIZE)) {
      context.addIssue({
        code: 'custom',
        path: ['windowMayBeTruncated'],
        message: 'windowMayBeTruncated records only that the local page limit was filled',
      });
    }
  });

export type MindsHistorySnapshot = z.infer<typeof MindsHistorySnapshotSchema>;

export const buildMindsHistorySnapshot = (input: {
  readonly capturedAt: string;
  readonly rows: readonly MindsMessage[];
}): MindsHistorySnapshot => {
  if (input.rows.length > MINDS_HISTORY_PAGE_SIZE) {
    throw new Error('Minds history snapshot exceeds 200 rows');
  }
  const cursors = input.rows.map((row, index) => {
    const fingerprint = row.fingerprint;
    if (
      typeof fingerprint !== 'string' ||
      fingerprint.length === 0 ||
      new TextEncoder().encode(fingerprint).byteLength > 256
    ) {
      throw new Error(
        `Minds history snapshot row ${String(index)} has no usable fingerprint`,
      );
    }
    return fingerprint;
  });
  const digests = cursors
    .map(
      (fingerprint) => `sha256:${sha256Utf8(fingerprint)}` as Sha256Digest,
    )
    .sort();
  if (new Set(digests).size !== digests.length) {
    throw new Error('Minds history snapshot contains duplicate fingerprints');
  }
  return MindsHistorySnapshotSchema.parse({
    protocol: 'continuum.minds-history-snapshot.v1',
    capturedAt: input.capturedAt,
    rowCount: input.rows.length,
    fingerprintDigests: digests,
    firstCursor: cursors[0] ?? null,
    lastCursor: cursors.at(-1) ?? null,
    windowMayBeTruncated: input.rows.length === MINDS_HISTORY_PAGE_SIZE,
  });
};

export interface MindsRecoveryContext<Output = unknown> {
  readonly actionId: ActionId;
  readonly preparationId: MindsTaskPreparationId;
  readonly interactionId: string;
  readonly workspaceId: string;
  readonly mindId: string;
  readonly alias: string;
  readonly task: MindsTransportTask;
  readonly taskVariant: MindsTaskVariant;
  readonly responseNonce: string;
  readonly responseNonceSha256: Sha256Digest;
  readonly requestSha256: Sha256Digest;
  readonly historySnapshotBefore: MindsHistorySnapshot;
  readonly resultSchema: z.ZodType<Output>;
  readonly validateResult?: (output: Output) => void;
}

const validateContext = <Output>(
  context: MindsRecoveryContext<Output>,
): MindsRecoveryContext<Output> => {
  ActionIdSchema.parse(context.actionId);
  MindsTaskPreparationIdSchema.parse(context.preparationId);
  InteractionIdSchema.parse(context.interactionId);
  WorkspaceIdSchema.parse(context.workspaceId);
  z.string().uuid().parse(context.mindId);
  MindsAliasSchema.parse(context.alias);
  MindsTransportTaskSchema.parse(context.task);
  MindsTaskVariantSchema.parse(context.taskVariant);
  ResponseNonceSchema.parse(context.responseNonce);
  Sha256DigestSchema.parse(context.requestSha256);
  Sha256DigestSchema.parse(context.responseNonceSha256);
  MindsHistorySnapshotSchema.parse(context.historySnapshotBefore);
  if (`sha256:${sha256Utf8(context.responseNonce)}` !== context.responseNonceSha256) {
    throw new Error('Minds recovery response nonce digest does not match the nonce');
  }
  if (transportTaskForVariant(context.taskVariant) !== context.task) {
    throw new Error('Minds recovery transport task does not match task variant');
  }
  if (!context.alias.endsWith(`-${context.task}`)) {
    throw new Error('Minds recovery alias does not match transport task');
  }
  return context;
};

const OuterAttributedReplySchema = z
  .object({
    protocol: z.literal('continuum.minds-task-reply.v2'),
    taskVariant: MindsTaskVariantSchema,
    responseNonce: z.string(),
    result: z.unknown(),
  })
  .strict();

interface AttributedCandidate {
  readonly message: MindsMessage;
  readonly rawReply: string;
  readonly outer: z.infer<typeof OuterAttributedReplySchema>;
  readonly replySha256: Sha256Digest;
  readonly replyFingerprint: Sha256Digest;
}

const isTransportMindReply = <Output>(
  message: MindsMessage,
  context: MindsRecoveryContext<Output>,
): boolean => {
  if (message.alias !== undefined && message.alias !== context.alias) return false;
  if (message.senderType === 1) return false;
  const identifiedMind = message.senderId ?? message.mindId;
  if (identifiedMind !== undefined && identifiedMind !== context.mindId) return false;
  return (
    message.senderType === 0 ||
    message.senderType === 2 ||
    message.senderId === context.mindId ||
    message.mindId === context.mindId
  );
};

const attributedCandidate = <Output>(
  message: MindsMessage,
  context: MindsRecoveryContext<Output>,
  preexistingFingerprintDigests: ReadonlySet<string>,
): AttributedCandidate | null => {
  if (!isTransportMindReply(message, context)) return null;
  const fingerprint = message.fingerprint;
  const rawReply = message.messageText?.trim();
  if (
    typeof fingerprint !== 'string' ||
    fingerprint.length === 0 ||
    rawReply === undefined ||
    rawReply.length === 0
  ) {
    return null;
  }
  const fingerprintDigest = `sha256:${sha256Utf8(fingerprint)}`;
  if (preexistingFingerprintDigests.has(fingerprintDigest)) return null;
  let parsed: unknown;
  try {
    parsed = parseSingleJsonReply(rawReply);
  } catch {
    return null;
  }
  const outer = OuterAttributedReplySchema.safeParse(parsed);
  if (
    !outer.success ||
    outer.data.taskVariant !== context.taskVariant ||
    outer.data.responseNonce !== context.responseNonce
  ) {
    return null;
  }
  const replySha256 = `sha256:${sha256Utf8(rawReply)}` as Sha256Digest;
  return {
    message,
    rawReply,
    outer: outer.data,
    replySha256,
    replyFingerprint: sha256CanonicalJson({
      alias: context.alias,
      upstreamFingerprint: fingerprint,
      senderId: message.senderId ?? message.mindId ?? null,
      replySha256,
    }),
  };
};

export type MindsReplySelection<Output = unknown> =
  | {
      readonly disposition: 'selected';
      readonly message: MindsMessage;
      readonly parsed: Output;
      readonly replySha256: Sha256Digest;
      readonly replyFingerprint: Sha256Digest;
    }
  | { readonly disposition: 'not_found' }
  | {
      readonly disposition: 'ambiguous';
      readonly code: 'AMBIGUOUS_REPLY';
      readonly fingerprints: readonly string[];
    }
  | {
      readonly disposition: 'invalid';
      readonly code: 'PROTOCOL_INVALID';
      readonly replySha256: Sha256Digest;
      readonly replyFingerprint: Sha256Digest;
    };

export const selectMindsRecoveryReply = <Output>(
  rawContext: MindsRecoveryContext<Output>,
  messages: readonly MindsMessage[],
): MindsReplySelection<Output> => {
  const context = validateContext(rawContext);
  const preexisting = new Set(
    context.historySnapshotBefore.fingerprintDigests,
  );
  const candidatesByReply = new Map<string, AttributedCandidate>();
  for (const message of messages) {
    const candidate = attributedCandidate(message, context, preexisting);
    if (candidate !== null && !candidatesByReply.has(candidate.replySha256)) {
      candidatesByReply.set(candidate.replySha256, candidate);
    }
  }
  const candidates = [...candidatesByReply.values()];
  if (candidates.length === 0) return { disposition: 'not_found' };
  if (candidates.length > 1) {
    return Object.freeze({
      disposition: 'ambiguous',
      code: 'AMBIGUOUS_REPLY',
      fingerprints: Object.freeze(
        candidates.map((candidate) => candidate.replyFingerprint),
      ),
    });
  }
  const candidate = candidates[0] as AttributedCandidate;
  const parsed = context.resultSchema.safeParse(candidate.outer.result);
  if (!parsed.success) {
    return {
      disposition: 'invalid',
      code: 'PROTOCOL_INVALID',
      replySha256: candidate.replySha256,
      replyFingerprint: candidate.replyFingerprint,
    };
  }
  try {
    context.validateResult?.(parsed.data);
  } catch {
    return {
      disposition: 'invalid',
      code: 'PROTOCOL_INVALID',
      replySha256: candidate.replySha256,
      replyFingerprint: candidate.replyFingerprint,
    };
  }
  return Object.freeze({
    disposition: 'selected',
    message: candidate.message,
    parsed: cloneAndFreezeJson(parsed.data),
    replySha256: candidate.replySha256,
    replyFingerprint: candidate.replyFingerprint,
  });
};

export type MindsHistoryRecoveryResult<Output = unknown> =
  | ({ readonly disposition: 'candidate' } & Omit<
      Extract<MindsReplySelection<Output>, { disposition: 'selected' }>,
      'disposition'
    >)
  | Exclude<MindsReplySelection<Output>, { disposition: 'selected' }>
  | { readonly disposition: 'history_order_unproven' }
  | { readonly disposition: 'history_scan_limited' }
  | { readonly disposition: 'transient_failure'; readonly error: unknown };

const pageCursorCandidates = (
  page: readonly MindsMessage[],
): readonly string[] => {
  if (page.length === 0) return [];
  const first = page[0]?.fingerprint;
  const last = page.at(-1)?.fingerprint;
  return [...new Set([first, last])].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
};

export const recoverMindsTaskHistory = async <Output>(
  port: MindsRecoveryPort,
  rawContext: MindsRecoveryContext<Output>,
  signal?: AbortSignal,
): Promise<MindsHistoryRecoveryResult<Output>> => {
  const context = validateContext(rawContext);
  const seenPageDigests = new Set<string>();
  const seenFingerprints = new Set<string>();
  const attributedRows: MindsMessage[] = [];
  const queuedCursors: Array<string | undefined> = [undefined];
  const requestedCursors = new Set<string>();
  let madeProgress = false;

  for (let pageNumber = 0; pageNumber < MAX_RECOVERY_HISTORY_PAGES; pageNumber += 1) {
    const after = queuedCursors.shift();
    if (pageNumber > 0 && after === undefined) break;
    if (after !== undefined) requestedCursors.add(after);
    let page: readonly MindsMessage[];
    try {
      page = await port.getHistory(context.alias, {
        limit: MINDS_HISTORY_PAGE_SIZE,
        ...(after === undefined ? {} : { after }),
        ...(signal === undefined ? {} : { signal }),
      });
    } catch (error) {
      return { disposition: 'transient_failure', error };
    }
    if (page.length > MINDS_HISTORY_PAGE_SIZE) {
      return { disposition: 'history_order_unproven' };
    }
    const pageDigest = sha256CanonicalJson(page as unknown as JsonValue);
    if (seenPageDigests.has(pageDigest)) {
      continue;
    }
    seenPageDigests.add(pageDigest);

    let newRows = 0;
    const pageFingerprints = new Set<string>();
    for (const row of page) {
      const fingerprint = row.fingerprint;
      if (
        typeof fingerprint !== 'string' ||
        fingerprint.length === 0 ||
        new TextEncoder().encode(fingerprint).byteLength > 256 ||
        pageFingerprints.has(fingerprint)
      ) {
        return { disposition: 'history_order_unproven' };
      }
      pageFingerprints.add(fingerprint);
      if (!seenFingerprints.has(fingerprint)) newRows += 1;
    }
    if (pageNumber > 0 && newRows === 0) continue;
    for (const fingerprint of pageFingerprints) {
      seenFingerprints.add(fingerprint);
    }
    attributedRows.push(...page);
    madeProgress ||= newRows > 0;

    const selected = selectMindsRecoveryReply(context, attributedRows);
    if (selected.disposition === 'selected') {
      const {
        disposition: _selectedDisposition,
        ...candidate
      } = selected;
      return { disposition: 'candidate', ...candidate };
    }
    if (
      selected.disposition === 'invalid' ||
      selected.disposition === 'ambiguous'
    ) {
      return selected;
    }
    if (page.length < MINDS_HISTORY_PAGE_SIZE) {
      return selected;
    }

    for (const cursor of pageCursorCandidates(page)) {
      if (!requestedCursors.has(cursor) && !queuedCursors.includes(cursor)) {
        queuedCursors.push(cursor);
      }
    }
  }

  if (madeProgress && queuedCursors.length > 0) {
    return { disposition: 'history_scan_limited' };
  }
  return { disposition: 'history_order_unproven' };
};

export const mindsHistorySnapshotDigest = (
  snapshot: MindsHistorySnapshot,
): Sha256Digest => sha256CanonicalJson(MindsHistorySnapshotSchema.parse(snapshot));

export const canonicalMindsRecoveryReply = (value: unknown): string =>
  canonicalJson(value);
