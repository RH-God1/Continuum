import { describe, expect, it } from 'vitest';

import {
  createMindsEgressApproval,
  type MindsClientPort,
  type MindsInvocationTransportContext,
} from '@continuum/minds-adapter';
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
const T2 = '2026-08-06T10:10:00.000Z';

const approval = () =>
  createMindsEgressApproval({
    workspaceId: WORKSPACE_ID,
    task: 'followup',
    privateInput: '固定的操作者介绍消息',
    approvedBy: OPERATOR_ID,
    approvedAt: T0,
    expiresAt: T2,
  });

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
      egressApproval: approval(),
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

  it('records COMPLETION_UNKNOWN after a post-send timeout and blocks unsafe replay', async () => {
    const database = store();
    const times = [T0, T1];
    await expect(
      sendAuditedOperatorMessage({
        store: database,
        client: client(true),
        mindId: MIND_ID,
        workspaceId: WORKSPACE_ID,
        messageText: '固定的操作者介绍消息',
        egressApproval: approval(),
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
    ).toEqual(['STARTED', 'COMPLETION_UNKNOWN']);
    expect(database.listDanglingMindsInteractions()).toHaveLength(1);
    database.close();
  });

  it('creates an exact follow-up Broker scope only after STARTED is durable', async () => {
    const database = store();
    const times = [T0, T1];
    const base = client();
    const observed: MindsInvocationTransportContext[] = [];
    const scoped = Object.assign(base, {
      forInvocation(context: MindsInvocationTransportContext): MindsClientPort {
        expect(
          database
            .listMindsAuditRecords(WORKSPACE_ID)
            .map((record) => (record as Record<string, unknown>)['phase']),
        ).toEqual(['STARTED']);
        observed.push(context);
        return base;
      },
    });

    await sendAuditedOperatorMessage({
      store: database,
      client: scoped,
      mindId: MIND_ID,
      workspaceId: WORKSPACE_ID,
      messageText: '固定的操作者介绍消息',
      egressApproval: approval(),
      minimumCognitionBalance: 1,
      timeoutMs: 1_000,
      interactionIdFactory: () => INTERACTION_ID,
      now: () => times.shift() ?? T1,
    });

    expect(observed).toHaveLength(1);
    expect(observed[0]).toMatchObject({
      interactionId: INTERACTION_ID,
      workspaceId: WORKSPACE_ID,
      task: 'followup',
      egressApproval: approval(),
    });
    expect(observed[0]?.requestSha256).toMatch(/^sha256:[0-9a-f]{64}$/u);
    database.close();
  });

  it('rejects an approval for different bytes before audit or client work', async () => {
    const database = store();
    let clientCalls = 0;
    const guarded = {
      ...client(),
      async getMind() {
        clientCalls += 1;
        return { mindId: MIND_ID, isEnabled: true };
      },
    } satisfies MindsClientPort;

    await expect(
      sendAuditedOperatorMessage({
        store: database,
        client: guarded,
        mindId: MIND_ID,
        workspaceId: WORKSPACE_ID,
        messageText: '固定的操作者介绍消息',
        egressApproval: createMindsEgressApproval({
          workspaceId: WORKSPACE_ID,
          task: 'followup',
          privateInput: '不同的字节',
          approvedBy: OPERATOR_ID,
          approvedAt: T0,
          expiresAt: T2,
        }),
        minimumCognitionBalance: 1,
        timeoutMs: 1_000,
        interactionIdFactory: () => INTERACTION_ID,
        now: () => T1,
      }),
    ).rejects.toMatchObject({ code: 'EGRESS_APPROVAL_INVALID' });
    expect(clientCalls).toBe(0);
    expect(database.listMindsAuditRecords(WORKSPACE_ID)).toEqual([]);
    database.close();
  });
});
