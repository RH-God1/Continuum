/**
 * Closure proofs for the legacy synchronous operator-message sender.
 *
 * `sendAuditedOperatorMessage` is permanently closed: it throws
 * `PAID_PATH_MOVED` at entry, before any store write, audit row, or client
 * call. The follow-up capability lives on solely as the
 * `followup.operator_message` Minds task variant behind the Minds Task API.
 * The four engine tests that used to live here (durable completed live call,
 * COMPLETION_UNKNOWN after post-send timeout, STARTED-before-Broker-scope,
 * and pre-audit egress rejection) are each converted below into the
 * corresponding zero-side-effect closure assertion.
 */
import { describe, expect, it } from 'vitest';

import {
  createMindsEgressApproval,
  type MindsClientPort,
  type MindsInvocationTransportContext,
} from '@continuum/minds-adapter';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import {
  AuditedOperatorMessageError,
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

/**
 * The historical fixture wrapped so every port method — including the Broker
 * invocation-scope factory — records itself. The closed sender must leave
 * every one of them untouched.
 */
const instrumentedClient = (timedOut = false) => {
  const calls: string[] = [];
  const base = client(timedOut);
  const port: MindsClientPort & {
    forInvocation(context: MindsInvocationTransportContext): MindsClientPort;
  } = {
    async getMind(mindId, signal) {
      calls.push('getMind');
      return base.getMind(mindId, signal);
    },
    async getCognitionBalance(mindId, signal) {
      calls.push('getCognitionBalance');
      return base.getCognitionBalance(mindId, signal);
    },
    async ensureConversation(alias, mindId, signal) {
      calls.push('ensureConversation');
      return base.ensureConversation(alias, mindId, signal);
    },
    async getLatestHistoryFingerprint(alias, signal) {
      calls.push('getLatestHistoryFingerprint');
      return base.getLatestHistoryFingerprint(alias, signal);
    },
    async sendMessage(input) {
      calls.push('sendMessage');
      return base.sendMessage(input);
    },
    async waitForReply(input) {
      calls.push('waitForReply');
      return base.waitForReply(input);
    },
    async getHistory(alias, options) {
      calls.push('getHistory');
      return base.getHistory(alias, options);
    },
    forInvocation() {
      calls.push('forInvocation');
      return port;
    },
  };
  return { port, calls };
};

const store = (): ContinuumSQLiteStore =>
  ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });

const validOptions = (
  database: ContinuumSQLiteStore,
  port: MindsClientPort,
) => {
  const times = [T0, T1];
  return {
    store: database,
    client: port,
    mindId: MIND_ID,
    workspaceId: WORKSPACE_ID,
    messageText: '固定的操作者介绍消息',
    egressApproval: approval(),
    minimumCognitionBalance: 1,
    timeoutMs: 1_000,
    interactionIdFactory: () => INTERACTION_ID,
    now: () => times.shift() ?? T1,
  };
};

describe('audited operator messages are permanently closed', () => {
  it('rejects a fully valid send with PAID_PATH_MOVED and routes to the durable follow-up task', async () => {
    const database = store();
    const { port, calls } = instrumentedClient();

    const rejection = await sendAuditedOperatorMessage(
      validOptions(database, port),
    ).then(
      () => {
        throw new Error('expected the closed sender to reject');
      },
      (error: unknown) => error,
    );

    expect(rejection).toBeInstanceOf(AuditedOperatorMessageError);
    const failure = rejection as AuditedOperatorMessageError;
    expect(failure.code).toBe('PAID_PATH_MOVED');
    // The message names the surviving task variant and the live paid path.
    expect(failure.message).toContain('followup.operator_message');
    expect(failure.message).toContain('minds-tasks/prepare');
    expect(failure.message).toContain('minds-tasks/confirm');
    // Zero side effects: no store write, no audit row, no client traffic.
    expect(calls).toEqual([]);
    expect(database.listMindsAuditRecords(WORKSPACE_ID)).toEqual([]);
    expect(database.status().mindsAuditCount).toBe(0);
    database.close();
  });

  it('can no longer wedge COMPLETION_UNKNOWN state or dangling interactions', async () => {
    // Converted from 'records COMPLETION_UNKNOWN after a post-send timeout':
    // the timeout scenario cannot begin because the send is rejected before
    // STARTED exists, so no interaction can dangle and no replay is blocked.
    const database = store();
    const { port, calls } = instrumentedClient(true);

    await expect(
      sendAuditedOperatorMessage(validOptions(database, port)),
    ).rejects.toMatchObject({
      name: 'AuditedOperatorMessageError',
      code: 'PAID_PATH_MOVED',
    });
    expect(calls).toEqual([]);
    expect(database.listDanglingMindsInteractions()).toHaveLength(0);
    expect(database.listMindsAuditRecords(WORKSPACE_ID)).toEqual([]);
    database.close();
  });

  it('never advances the durable completed-call accounting used by live preflight', async () => {
    // Converted from 'counts onboarding as a durable completed live call':
    // no completed audit can ever be produced here, so the daily live-call
    // window stays empty and preflight keeps its full headroom.
    const database = store();
    const { port } = instrumentedClient();

    await expect(
      sendAuditedOperatorMessage(validOptions(database, port)),
    ).rejects.toMatchObject({ code: 'PAID_PATH_MOVED' });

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
    expect(preflight.blocked).toBe(false);
    expect(preflight.completedInWindow).toBe(0);
    expect(preflight.danglingInteractions).toHaveLength(0);
    expect(database.status().mindsAuditCount).toBe(0);
    database.close();
  });

  it('rejects at entry even when the egress approval covers different bytes', async () => {
    // Converted from 'rejects an approval for different bytes before audit or
    // client work': the closure precedes egress validation, so the mismatch
    // now surfaces as PAID_PATH_MOVED — still with zero audit or client work.
    const database = store();
    const { port, calls } = instrumentedClient();

    await expect(
      sendAuditedOperatorMessage({
        ...validOptions(database, port),
        egressApproval: createMindsEgressApproval({
          workspaceId: WORKSPACE_ID,
          task: 'followup',
          privateInput: '不同的字节',
          approvedBy: OPERATOR_ID,
          approvedAt: T0,
          expiresAt: T2,
        }),
      }),
    ).rejects.toMatchObject({
      name: 'AuditedOperatorMessageError',
      code: 'PAID_PATH_MOVED',
    });
    expect(calls).toEqual([]);
    expect(database.listMindsAuditRecords(WORKSPACE_ID)).toEqual([]);
    expect(database.status().mindsAuditCount).toBe(0);
    database.close();
  });
});
