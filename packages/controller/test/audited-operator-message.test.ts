import { describe, expect, it } from 'vitest';

import type { MindsClientPort } from '@continuum/minds-adapter';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import {
  runLivePreflight,
  sendAuditedOperatorMessage,
} from '../src/index.js';

const WORKSPACE_ID = 'wsp_00000000-0000-4000-8000-000000000001';
const INTERACTION_ID = 'min_00000000-0000-4000-8000-000000000001';
const OPERATOR_ID = 'usr_00000000-0000-4000-8000-000000000001';
const MIND_ID = '11111111-1111-4111-8111-111111111111';
const T0 = '2026-08-06T10:00:00.000Z';
const T1 = '2026-08-06T10:00:01.000Z';

const client = (timedOut = false): MindsClientPort => ({
  async getMind() {
    return { mindId: MIND_ID, isEnabled: true };
  },
  async getCognitionBalance() {
    return { mindId: MIND_ID, cognition: 10 };
  },
  async ensureConversation(alias) {
    return { conversationId: 'conversation-1', alias, mindId: MIND_ID };
  },
  async getLatestHistoryFingerprint() {
    return 'before';
  },
  async sendMessage() {
    return {};
  },
  async waitForReply() {
    return timedOut
      ? { timedOut: true as const }
      : {
          timedOut: false as const,
          reply: {
            fingerprint: 'after',
            messageText: '已确认并记录。',
            mindId: MIND_ID,
          },
        };
  },
  async getHistory() {
    return [];
  },
});

const store = (): ContinuumSQLiteStore =>
  ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });

describe('audited operator messages', () => {
  it('counts onboarding as a durable completed live call', async () => {
    const database = store();
    const times = [T0, T1];
    const result = await sendAuditedOperatorMessage({
      store: database,
      client: client(),
      mindId: MIND_ID,
      workspaceId: WORKSPACE_ID,
      messageText: '固定的操作者介绍消息',
      minimumCognitionBalance: 1,
      timeoutMs: 1_000,
      interactionIdFactory: () => INTERACTION_ID,
      now: () => times.shift() ?? T1,
    });
    expect(result.replyText).toBe('已确认并记录。');
    expect(
      database
        .listMindsAuditRecords(WORKSPACE_ID)
        .map((record) => (record as Record<string, unknown>)['phase']),
    ).toEqual(['STARTED', 'COMPLETED']);
    const preflight = runLivePreflight(
      database,
      {
        mindId: MIND_ID,
        databasePath: '/tmp/continuum.sqlite',
        journalAnchorPath: '/tmp/continuum-anchor/continuum-anchor.sqlite',
        operatorUserId: OPERATOR_ID,
        minimumCognitionBalance: 1,
        maxCompletedCallsPerDay: 1,
      },
      T0,
      [],
    );
    expect(preflight.blocked).toBe(true);
    expect(preflight.completedInWindow).toBe(1);
    database.close();
  });

  it('records FAILED after a timeout and leaves no dangling STARTED call', async () => {
    const database = store();
    const times = [T0, T1];
    await expect(
      sendAuditedOperatorMessage({
        store: database,
        client: client(true),
        mindId: MIND_ID,
        workspaceId: WORKSPACE_ID,
        messageText: '固定的操作者介绍消息',
        minimumCognitionBalance: 1,
        timeoutMs: 1_000,
        interactionIdFactory: () => INTERACTION_ID,
        now: () => times.shift() ?? T1,
      }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(
      database
        .listMindsAuditRecords(WORKSPACE_ID)
        .map((record) => (record as Record<string, unknown>)['phase']),
    ).toEqual(['STARTED', 'FAILED']);
    expect(database.listDanglingMindsInteractions()).toEqual([]);
    database.close();
  });
});
