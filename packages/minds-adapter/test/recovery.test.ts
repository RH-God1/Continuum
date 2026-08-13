import { canonicalJson, sha256CanonicalJson, sha256Utf8 } from '@continuum/memory-kernel';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';

import {
  MindsAuditRecordSchema,
  MindsHistorySnapshotSchema,
  buildMindsHistorySnapshot,
  buildMindsTaskEnvelopeV2,
  OperatorMessageReplySchema,
  recoverMindsTaskHistory,
  selectMindsRecoveryReply,
  type MindsMessage,
  type MindsRecoveryContext,
  type MindsRecoveryPort,
} from '../src/index.js';

const WORKSPACE_ID = 'wsp_11111111-1111-4111-8111-111111111111';
const ACTION_ID = 'acn_22222222-2222-4222-8222-222222222222';
const PREPARATION_ID = 'mtp_33333333-3333-4333-8333-333333333333';
const INTERACTION_ID = 'min_44444444-4444-4444-8444-444444444444';
const MEMORY_ID = 'mem_55555555-5555-4555-8555-555555555555';
const MIND_ID = '66666666-6666-4666-8666-666666666666';
const ALIAS = 'ctm-0123456789abcdefabcd-conversation';
const TIME = '2026-08-12T12:00:00.000Z';
const NONCE = 'nonce_0123456789abcdefghijklmnop';
const DIGEST = `sha256:${'a'.repeat(64)}` as const;

const ResultSchema = z.object({ answer: z.string().min(1) }).strict();

const replyText = (
  nonce: string,
  result: unknown = { answer: 'bound answer' },
): string =>
  canonicalJson({
    protocol: 'continuum.minds-task-reply.v2',
    taskVariant: 'conversation.grounded_recall',
    responseNonce: nonce,
    result,
  });

const mindReply = (
  fingerprint: string,
  nonce = NONCE,
  result: unknown = { answer: 'bound answer' },
): MindsMessage => ({
  alias: ALIAS,
  fingerprint,
  messageText: replyText(nonce, result),
  senderType: 0,
  senderId: MIND_ID,
});

const snapshot = buildMindsHistorySnapshot({
  capturedAt: TIME,
  rows: [
    {
      alias: ALIAS,
      fingerprint: 'opaque-preexisting',
      messageText: 'earlier human turn',
      senderType: 1,
    },
  ],
});

const context = (nonce = NONCE): MindsRecoveryContext => ({
  actionId: ACTION_ID,
  preparationId: PREPARATION_ID,
  interactionId: INTERACTION_ID,
  workspaceId: WORKSPACE_ID,
  mindId: MIND_ID,
  alias: ALIAS,
  task: 'conversation',
  taskVariant: 'conversation.grounded_recall',
  responseNonce: nonce,
  responseNonceSha256: `sha256:${sha256Utf8(nonce)}`,
  requestSha256: DIGEST,
  historySnapshotBefore: snapshot,
  resultSchema: ResultSchema,
});

describe('v2 Minds task envelope', () => {
  it('binds task variant, nonce, allowed memory IDs and strict reply schema', () => {
    const built = buildMindsTaskEnvelopeV2({
      task: 'conversation',
      taskVariant: 'conversation.grounded_recall',
      responseNonce: NONCE,
      allowedMemoryIds: [MEMORY_ID, MEMORY_ID],
      privateInput: { question: 'What did we decide?' },
      resultSchema: ResultSchema,
    });

    expect(built.envelope.allowedMemoryIds).toEqual([MEMORY_ID]);
    expect(JSON.parse(built.prompt)).toEqual(built.envelope);
    expect(built.requestSha256).toBe(sha256CanonicalJson(built.envelope));
    expect(built.responseNonceSha256).toBe(`sha256:${sha256Utf8(NONCE)}`);
    expect(built.envelope.responseFormatExample).not.toEqual(
      expect.objectContaining({ responseNonce: NONCE }),
    );
  });

  it('keeps the operator-message v2 result contract structured and strict', () => {
    expect(
      OperatorMessageReplySchema.parse({
        protocol: 'continuum.operator-message-reply.v1',
        text: 'A bounded non-authoritative operator reply.',
      }).text,
    ).toContain('operator reply');
    expect(() =>
      OperatorMessageReplySchema.parse({
        protocol: 'continuum.operator-message-reply.v1',
        text: 'reply',
        authorityEffect: 'approved',
      }),
    ).toThrow();
  });

  it('rejects a task/variant mismatch and a prompt larger than one MiB', () => {
    expect(() =>
      buildMindsTaskEnvelopeV2({
        task: 'capture',
        taskVariant: 'conversation.grounded_recall',
        responseNonce: NONCE,
        allowedMemoryIds: [],
        privateInput: { question: 'mismatch' },
        resultSchema: ResultSchema,
      }),
    ).toThrow(/transport task|variant/iu);

    expect(() =>
      buildMindsTaskEnvelopeV2({
        task: 'conversation',
        taskVariant: 'conversation.grounded_recall',
        responseNonce: NONCE,
        allowedMemoryIds: [],
        privateInput: { question: 'x'.repeat(1_048_576) },
        resultSchema: ResultSchema,
      }),
    ).toThrow(/1048576-byte/iu);
  });
});

describe('Minds history snapshot and audit union', () => {
  it('sorts only fingerprint digests while preserving opaque cursor order', () => {
    const built = buildMindsHistorySnapshot({
      capturedAt: TIME,
      rows: [
        { fingerprint: 'z-old', messageText: 'old' },
        { fingerprint: 'a-new', messageText: 'new' },
      ],
    });
    expect(built.fingerprintDigests).toEqual(
      [
        `sha256:${sha256Utf8('z-old')}`,
        `sha256:${sha256Utf8('a-new')}`,
      ].sort(),
    );
    expect(built.firstCursor).toBe('z-old');
    expect(built.lastCursor).toBe('a-new');
    expect(MindsHistorySnapshotSchema.parse(built)).toEqual(built);
  });

  it('rejects persisted cursors over 256 UTF-8 bytes or outside the digest set', () => {
    const multibyteCursor = '界'.repeat(86);
    expect(
      MindsHistorySnapshotSchema.safeParse({
        protocol: 'continuum.minds-history-snapshot.v1',
        capturedAt: TIME,
        rowCount: 1,
        fingerprintDigests: [
          `sha256:${sha256Utf8(multibyteCursor)}`,
        ],
        firstCursor: multibyteCursor,
        lastCursor: multibyteCursor,
        windowMayBeTruncated: false,
      }).success,
    ).toBe(false);

    expect(
      MindsHistorySnapshotSchema.safeParse({
        ...snapshot,
        firstCursor: 'forged-cursor',
      }).success,
    ).toBe(false);
    expect(
      MindsHistorySnapshotSchema.safeParse({
        ...snapshot,
        firstCursor: null,
      }).success,
    ).toBe(false);
  });

  it('parses legacy v1 and strict action-bound v2 audit records', () => {
    expect(
      MindsAuditRecordSchema.parse({
        protocol: 'continuum.minds-audit.v1',
        interactionId: INTERACTION_ID,
        phase: 'COMPLETION_UNKNOWN',
        task: 'conversation',
        workspaceId: WORKSPACE_ID,
        alias: ALIAS,
        requestSha256: DIGEST,
        replySha256: null,
        replyFingerprint: null,
        deliveryPath: 'history_recovery',
        cognitionBalanceBefore: 10,
        errorCode: 'TIMEOUT',
        occurredAt: TIME,
      }).protocol,
    ).toBe('continuum.minds-audit.v1');

    expect(
      MindsAuditRecordSchema.parse({
        protocol: 'continuum.minds-audit.v2',
        interactionId: INTERACTION_ID,
        actionId: ACTION_ID,
        preparationId: PREPARATION_ID,
        phase: 'STARTED',
        task: 'conversation',
        taskVariant: 'conversation.grounded_recall',
        workspaceId: WORKSPACE_ID,
        alias: ALIAS,
        requestSha256: DIGEST,
        responseNonceSha256: `sha256:${sha256Utf8(NONCE)}`,
        historySnapshotBefore: snapshot,
        historySnapshotBeforeSha256: sha256CanonicalJson(snapshot),
        replySha256: null,
        replyFingerprint: null,
        deliveryPath: 'none',
        cognitionBalanceBefore: 10,
        errorCode: null,
        occurredAt: TIME,
      }).protocol,
    ).toBe('continuum.minds-audit.v2');
  });

  it('rejects an unbound STARTED audit snapshot and impossible STARTED reply fields', () => {
    const started = {
      protocol: 'continuum.minds-audit.v2',
      interactionId: INTERACTION_ID,
      actionId: ACTION_ID,
      preparationId: PREPARATION_ID,
      phase: 'STARTED',
      task: 'conversation',
      taskVariant: 'conversation.grounded_recall',
      workspaceId: WORKSPACE_ID,
      alias: ALIAS,
      requestSha256: DIGEST,
      responseNonceSha256: `sha256:${sha256Utf8(NONCE)}`,
      historySnapshotBefore: snapshot,
      historySnapshotBeforeSha256: sha256CanonicalJson(snapshot),
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: 'none',
      cognitionBalanceBefore: 10,
      errorCode: null,
      occurredAt: TIME,
    } as const;

    for (const invalid of [
      { ...started, historySnapshotBefore: null },
      { ...started, historySnapshotBeforeSha256: DIGEST },
      { ...started, replySha256: DIGEST, replyFingerprint: DIGEST },
      { ...started, deliveryPath: 'history_recovery' },
      { ...started, errorCode: 'IMPOSSIBLE' },
    ]) {
      expect(MindsAuditRecordSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('requires a completed v2 audit to carry one bound recovery reply pair', () => {
    const completed = {
      protocol: 'continuum.minds-audit.v2',
      interactionId: INTERACTION_ID,
      actionId: ACTION_ID,
      preparationId: PREPARATION_ID,
      phase: 'COMPLETED',
      task: 'conversation',
      taskVariant: 'conversation.grounded_recall',
      workspaceId: WORKSPACE_ID,
      alias: ALIAS,
      requestSha256: DIGEST,
      responseNonceSha256: `sha256:${sha256Utf8(NONCE)}`,
      historySnapshotBefore: null,
      historySnapshotBeforeSha256: sha256CanonicalJson(snapshot),
      replySha256: DIGEST,
      replyFingerprint: `sha256:${'b'.repeat(64)}`,
      deliveryPath: 'history_recovery',
      cognitionBalanceBefore: 10,
      errorCode: null,
      occurredAt: TIME,
    } as const;
    expect(MindsAuditRecordSchema.parse(completed).phase).toBe('COMPLETED');
    for (const invalid of [
      { ...completed, replySha256: null },
      { ...completed, replyFingerprint: null },
      { ...completed, deliveryPath: 'none' },
      { ...completed, errorCode: 'IMPOSSIBLE' },
      { ...completed, historySnapshotBefore: snapshot },
    ]) {
      expect(MindsAuditRecordSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('binds the v2 transport task and alias suffix to its task variant', () => {
    const base = {
      protocol: 'continuum.minds-audit.v2',
      interactionId: INTERACTION_ID,
      actionId: ACTION_ID,
      preparationId: PREPARATION_ID,
      phase: 'STARTED',
      task: 'conversation',
      taskVariant: 'conversation.grounded_recall',
      workspaceId: WORKSPACE_ID,
      alias: ALIAS,
      requestSha256: DIGEST,
      responseNonceSha256: `sha256:${sha256Utf8(NONCE)}`,
      historySnapshotBefore: snapshot,
      historySnapshotBeforeSha256: sha256CanonicalJson(snapshot),
      replySha256: null,
      replyFingerprint: null,
      deliveryPath: 'none',
      cognitionBalanceBefore: 10,
      errorCode: null,
      occurredAt: TIME,
    } as const;
    expect(
      MindsAuditRecordSchema.safeParse({ ...base, task: 'capture' }).success,
    ).toBe(false);
    expect(
      MindsAuditRecordSchema.safeParse({
        ...base,
        alias: 'ctm-0123456789abcdefabcd-capture',
      }).success,
    ).toBe(false);
  });
});

describe('strict v2 recovery reply selection', () => {
  it('does not attribute a late reply from the previous task', () => {
    expect(
      selectMindsRecoveryReply(context(), [
        mindReply('late-reply', 'nonce_old_0123456789abcdefghijklm'),
        {
          alias: ALIAS,
          fingerprint: 'user-echo',
          messageText: replyText(NONCE),
          senderType: 1,
        },
      ]),
    ).toEqual({ disposition: 'not_found' });
  });

  it('marks two distinct attributed replies as ambiguous', () => {
    expect(
      selectMindsRecoveryReply(context(), [
        mindReply('opaque-2', NONCE, { answer: 'A' }),
        mindReply('opaque-3', NONCE, { answer: 'B' }),
      ]),
    ).toMatchObject({ disposition: 'ambiguous', code: 'AMBIGUOUS_REPLY' });
  });

  it('does not choose between a valid and a schema-invalid attributed reply', () => {
    expect(
      selectMindsRecoveryReply(context(), [
        mindReply('opaque-2', NONCE, { answer: 'valid' }),
        mindReply('opaque-3', NONCE, { malformed: true }),
      ]),
    ).toMatchObject({ disposition: 'ambiguous' });
  });

  it('classifies one attributed schema-invalid reply deterministically', () => {
    expect(
      selectMindsRecoveryReply(context(), [
        mindReply('opaque-invalid', NONCE, { malformed: true }),
      ]),
    ).toMatchObject({ disposition: 'invalid', code: 'PROTOCOL_INVALID' });
  });

  it('ignores malformed, wrong-nonce, pre-send and cross-Mind traffic', () => {
    expect(
      selectMindsRecoveryReply(context(), [
        { ...mindReply('bad-json'), messageText: 'not json' },
        mindReply('wrong-nonce', 'nonce_old_0123456789abcdefghijklm'),
        mindReply('opaque-preexisting'),
        { ...mindReply('cross-mind'), senderId: 'other-mind' },
      ]),
    ).toEqual({ disposition: 'not_found' });
  });

  it('deduplicates identical attributed reply content and returns its fingerprint binding', () => {
    const selected = selectMindsRecoveryReply(context(), [
      mindReply('opaque-2'),
      mindReply('opaque-3'),
    ]);
    expect(selected).toMatchObject({ disposition: 'selected' });
    if (selected.disposition === 'selected') {
      expect(selected.replySha256).toBe(`sha256:${sha256Utf8(replyText(NONCE))}`);
      expect(selected.replyFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/u);
      expect(selected.parsed).toEqual({ answer: 'bound answer' });
    }
  });
});

class FakeRecoveryPort implements MindsRecoveryPort {
  readonly calls: Array<{ readonly alias: string; readonly after?: string }> = [];
  readonly #pages: ReadonlyMap<string, readonly MindsMessage[]>;

  constructor(pages: ReadonlyMap<string, readonly MindsMessage[]>) {
    this.#pages = pages;
  }

  async getMind(mindId: string) {
    return { mindId, isEnabled: true };
  }

  async getCognitionBalance(mindId: string) {
    return { mindId, cognition: 10 };
  }

  async getHistory(
    alias: string,
    options: { readonly limit: number; readonly after?: string },
  ) {
    this.calls.push({ alias, ...(options.after === undefined ? {} : { after: options.after }) });
    return this.#pages.get(options.after ?? '<first>') ?? [];
  }
}

describe('GET-only bounded recovery helper', () => {
  it('finds a non-monotonic fingerprint reply without exposing any POST method', async () => {
    const port = new FakeRecoveryPort(
      new Map([
        [
          '<first>',
          [
            { fingerprint: 'z-old', messageText: 'old', senderType: 1 },
            mindReply('a-new'),
          ],
        ],
      ]),
    );
    expect('sendMessage' in port).toBe(false);
    const result = await recoverMindsTaskHistory(port, context());
    expect(result).toMatchObject({ disposition: 'candidate' });
    expect(port.calls).toHaveLength(1);
  });

  it('bounds an unproductive opaque-cursor scan instead of ordering cursors', async () => {
    const repeated = Array.from({ length: 200 }, (_, index) => ({
      fingerprint: `opaque-${String(index)}`,
      messageText: 'history',
      senderType: 1,
    }));
    const port = new FakeRecoveryPort(
      new Map([
        ['<first>', repeated],
        ['opaque-0', repeated],
        ['opaque-199', repeated],
      ]),
    );
    const result = await recoverMindsTaskHistory(port, context());
    expect(result).toMatchObject({ disposition: 'history_order_unproven' });
    expect(port.calls.length).toBeLessThanOrEqual(4);
  });

  it('accepts a unique nonce-bound candidate without exhausting a full page', async () => {
    const firstPage = Array.from({ length: 200 }, (_, index) =>
      index === 50
        ? mindReply('first-page-valid', NONCE, { answer: 'A' })
        : {
            fingerprint: `first-${String(index)}`,
            messageText: 'history',
            senderType: 1,
          },
    );
    const port = new FakeRecoveryPort(
      new Map([
        ['<first>', firstPage],
      ]),
    );

    await expect(recoverMindsTaskHistory(port, context())).resolves.toMatchObject({
      disposition: 'candidate',
      parsed: { answer: 'A' },
    });
    expect(port.calls).toHaveLength(1);
  });

  it('returns an attributed invalid reply from a full progress page immediately', async () => {
    const firstPage = Array.from({ length: 200 }, (_, index) =>
      index === 50
        ? mindReply('first-page-invalid', NONCE, { malformed: true })
        : {
            fingerprint: `mixed-${String(index)}`,
            messageText: 'history',
            senderType: 1,
          },
    );
    const port = new FakeRecoveryPort(
      new Map([
        ['<first>', firstPage],
      ]),
    );

    await expect(recoverMindsTaskHistory(port, context())).resolves.toMatchObject({
      disposition: 'invalid',
      code: 'PROTOCOL_INVALID',
    });
    expect(port.calls).toHaveLength(1);
  });

  it('accepts a unique candidate in a full page before the four-page scan limit', async () => {
    const fullPage = (prefix: string, includeCandidate = false) =>
      Array.from({ length: 200 }, (_, index) =>
        includeCandidate && index === 50
          ? mindReply(`${prefix}-candidate`)
          : {
              fingerprint: `${prefix}-${String(index)}`,
              messageText: 'history',
              senderType: 1,
            },
      );
    const page1 = fullPage('page1', true);
    const port = new FakeRecoveryPort(
      new Map([
        ['<first>', page1],
      ]),
    );

    await expect(recoverMindsTaskHistory(port, context())).resolves.toMatchObject({
      disposition: 'candidate',
    });
    expect(port.calls).toHaveLength(1);
  });

  it('fails closed when a Provider page exceeds the requested limit', async () => {
    const oversized = Array.from({ length: 201 }, (_, index) => ({
      fingerprint: `oversized-${String(index)}`,
      messageText: 'history',
      senderType: 1,
    }));
    const port = new FakeRecoveryPort(new Map([['<first>', oversized]]));

    await expect(recoverMindsTaskHistory(port, context())).resolves.toEqual({
      disposition: 'history_order_unproven',
    });
  });

  it('returns scan-limited only when four full progress pages contain no attributed candidate', async () => {
    const fullPage = (prefix: string) =>
      Array.from({ length: 200 }, (_, index) => ({
        fingerprint: `${prefix}-${String(index)}`,
        messageText: 'history',
        senderType: 1,
      }));
    const page1 = fullPage('page1');
    const page2 = fullPage('page2');
    const page3 = fullPage('page3');
    const page4 = fullPage('page4');
    const port = new FakeRecoveryPort(
      new Map([
        ['<first>', page1],
        ['page1-0', page2],
        ['page1-199', page3],
        ['page2-0', page4],
      ]),
    );

    await expect(recoverMindsTaskHistory(port, context())).resolves.toEqual({
      disposition: 'history_scan_limited',
    });
    expect(port.calls).toHaveLength(4);
  });
});
