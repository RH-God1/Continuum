/**
 * Crash/restart operational smoke for the durable Minds task path.
 *
 * Proves, against the real built API entry (`apps/api/dist/src/main.js`) and
 * the real Broker wire protocol on a disposable database pair:
 *
 *   build → start → Prepare → Confirm(202 taskId) → durable STARTED →
 *   exactly one `message.send` on a fake Broker → SIGKILL before any result
 *   commit → restart → GET-only recovery, zero resend → settled_succeeded →
 *   clean restart → still one send, state preserved → store reopens with
 *   verified authority integrity → zero private bytes in process logs →
 *   zero real Minds calls (every byte terminated at the fake socket).
 *
 * The fake Broker below speaks `continuum.secret-channel.v2` exactly; it is
 * the outermost boundary this smoke permits, so realMindsCalls is zero by
 * construction and the count it reports is the ground truth for sends.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer as createNetServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Built-dist imports on purpose: the smoke drives the same artifacts the
// operator runs (`apps/api/dist`), so its helpers must come from the same
// build generation rather than a divergent source-graph load.
import { CAPABILITY_MANIFEST_VERSION } from '../packages/controller/dist/src/index.js';
import { conversationAlias } from '../packages/minds-adapter/dist/src/index.js';
import { ContinuumSQLiteStore } from '../packages/storage-sqlite/dist/src/index.js';
import { canonicalJson } from '../packages/memory-kernel/dist/src/index.js';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const WORKSPACE_ID = 'wsp_00000000-0000-4000-8000-0000000000aa';
const OPERATOR_ID = 'usr_00000000-0000-4000-8000-0000000000ab';
const MIND_ID = '11111111-1111-4111-8111-1111111111aa';
const NOW = new Date().toISOString();
const QUESTION =
  'Smoke probe question: what does the Mind retain with no injected memory?';
const TASKS = [
  'capture',
  'conversation',
  'creation',
  'explanation',
  'followup',
  'probe',
] as const;

interface BrokerLine {
  readonly protocol: string;
  readonly requestId: string;
  readonly operation: string;
  readonly parameters: Record<string, unknown>;
}

interface FakeBrokerJournalEntry {
  readonly action: string;
  readonly operationId: string;
  readonly hadAuthorization: boolean;
}

class FakeMindsBroker {
  readonly journal: FakeBrokerJournalEntry[] = [];
  readonly sendAuthorizations: Record<string, unknown>[] = [];
  sentMessageText: string | null = null;
  #sendObservedResolve: (() => void) | null = null;
  readonly sendObserved = new Promise<void>((resolveSend) => {
    this.#sendObservedResolve = resolveSend;
  });
  /** After the crash, history serves the nonce-bound reply. */
  serveReply = false;
  /** Until ensureConversation lands, history 404s exactly like the provider. */
  conversationCreated = false;
  readonly #server = createNetServer((socket) => this.#connection(socket));

  get sendCount(): number {
    return this.journal.filter((entry) => entry.operationId === 'message.send')
      .length;
  }

  listen(socketPath: string): Promise<void> {
    return new Promise((resolveListen, rejectListen) => {
      this.#server.once('error', rejectListen);
      this.#server.listen(socketPath, () => resolveListen());
    });
  }

  close(): Promise<void> {
    return new Promise((resolveClose) => {
      this.#server.close(() => resolveClose());
    });
  }

  #connection(socket: Socket): void {
    let buffered = '';
    socket.on('data', (chunk) => {
      buffered += chunk.toString('utf8');
      const newline = buffered.indexOf('\n');
      if (newline === -1) return;
      const line = buffered.slice(0, newline);
      buffered = buffered.slice(newline + 1);
      let request: BrokerLine;
      try {
        request = JSON.parse(line) as BrokerLine;
      } catch {
        socket.destroy();
        return;
      }
      const response = this.#respond(request);
      socket.write(`${JSON.stringify(response)}\n`);
    });
  }

  #minds(
    request: BrokerLine,
    operationId: string,
    effect: 'read_only' | 'state_changing' | 'metered',
    data: unknown,
  ): Record<string, unknown> {
    return {
      protocol: request.protocol,
      requestId: request.requestId,
      operation: request.operation,
      outcome: 'ok',
      keychainAccessed: false,
      keyExposed: false,
      statusCode: 200,
      errorCode: null,
      result: { provider: 'minds', operation: operationId, effect, data },
    };
  }

  #respond(request: BrokerLine): Record<string, unknown> {
    const operationId = String(request.parameters['operationId'] ?? '');
    const rawArguments = request.parameters['arguments'];
    const callArguments =
      typeof rawArguments === 'object' && rawArguments !== null
        ? (rawArguments as Record<string, unknown>)
        : {};
    this.journal.push({
      action: request.operation,
      operationId,
      hadAuthorization: request.parameters['authorization'] !== undefined,
    });
    if (operationId === 'get') {
      return this.#minds(request, operationId, 'read_only', {
        mindId: MIND_ID,
        isEnabled: true,
      });
    }
    if (operationId === 'balance') {
      return this.#minds(request, operationId, 'read_only', {
        mindId: MIND_ID,
        swarm: 40,
      });
    }
    if (operationId === 'conversation.create') {
      this.conversationCreated = true;
      return this.#minds(request, operationId, 'state_changing', {
        conversationId: 'cnv_smoke_1',
        alias: callArguments['alias'],
        mindId: MIND_ID,
      });
    }
    if (operationId === 'message.send') {
      const authorization = request.parameters['authorization'];
      if (
        typeof authorization !== 'object' ||
        authorization === null ||
        request.operation !== 'channel.execute'
      ) {
        return {
          protocol: request.protocol,
          requestId: request.requestId,
          operation: request.operation,
          outcome: 'blocked',
          keychainAccessed: false,
          keyExposed: false,
          statusCode: 403,
          errorCode: 'BROKER_AUTHORIZATION_MISSING',
          result: null,
        };
      }
      this.sendAuthorizations.push(authorization as Record<string, unknown>);
      this.sentMessageText = String(callArguments['messageText'] ?? '');
      const response = this.#minds(request, operationId, 'metered', {
        accepted: true,
      });
      queueMicrotask(() => this.#sendObservedResolve?.());
      return response;
    }
    if (operationId === 'history') {
      if (!this.conversationCreated && !this.serveReply) {
        // Faithful first-contact shape: the real provider answers 404 for a
        // conversation that does not exist yet, and the real Broker relays
        // it only as UPSTREAM_HTTP_404 with the body discarded. The kinder
        // `ok []` this fake used to return hid the exact contract split that
        // expired the first live canary (2026-08-14).
        return {
          protocol: request.protocol,
          requestId: request.requestId,
          operation: request.operation,
          outcome: 'failed',
          keychainAccessed: true,
          keyExposed: false,
          statusCode: 404,
          errorCode: 'UPSTREAM_HTTP_404',
          result: {},
        };
      }
      if (!this.serveReply || this.sentMessageText === null) {
        return this.#minds(request, operationId, 'read_only', []);
      }
      const sent = JSON.parse(this.sentMessageText) as {
        readonly responseNonce: string;
        readonly taskVariant: string;
      };
      const reply = canonicalJson({
        protocol: 'continuum.minds-task-reply.v2',
        taskVariant: sent.taskVariant,
        responseNonce: sent.responseNonce,
        result: {
          protocol: 'continuum.native-recall-probe-result.v1',
          observedText:
            'Nothing beyond public introductions is natively retained.',
          abstained: false,
        },
      });
      return this.#minds(request, operationId, 'read_only', [
        {
          alias: callArguments['alias'],
          fingerprint: 'fp-smoke-sent-0001',
          messageText: this.sentMessageText,
          senderType: 1,
          senderId: OPERATOR_ID,
        },
        {
          alias: callArguments['alias'],
          fingerprint: 'fp-smoke-reply-0001',
          messageText: reply,
          senderType: 0,
          senderId: MIND_ID,
        },
      ]);
    }
    return {
      protocol: request.protocol,
      requestId: request.requestId,
      operation: request.operation,
      outcome: 'failed',
      keychainAccessed: false,
      keyExposed: false,
      statusCode: 500,
      errorCode: 'FAKE_BROKER_UNEXPECTED_OPERATION',
      result: null,
    };
  }
}

interface ApiChild {
  readonly child: ChildProcess;
  readonly port: number;
  readonly logs: string[];
  readonly exited: Promise<number | null>;
}

const startApi = async (
  environment: Record<string, string>,
  port: number,
): Promise<ApiChild> => {
  const child = spawn(
    process.execPath,
    [join(projectRoot, 'apps/api/dist/src/main.js')],
    {
      env: {
        PATH: process.env['PATH'] ?? '',
        HOME: process.env['HOME'] ?? '',
        ...environment,
        CONTINUUM_API_PORT: String(port),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const logs: string[] = [];
  const exited = new Promise<number | null>((resolveExit) => {
    child.once('exit', (code) => resolveExit(code));
  });
  const listening = new Promise<void>((resolveListening, rejectListening) => {
    const timer = setTimeout(
      () => rejectListening(new Error('API did not report listening in time')),
      20_000,
    );
    const inspect = (chunk: Buffer): void => {
      const text = chunk.toString('utf8');
      logs.push(text);
      if (text.includes('"outcome":"listening"')) {
        clearTimeout(timer);
        resolveListening();
      }
      if (
        text.includes('"outcome":"failed_to_start"') ||
        text.includes('"outcome":"not_configured"')
      ) {
        clearTimeout(timer);
        rejectListening(new Error(`API refused to start: ${text}`));
      }
    };
    child.stdout?.on('data', inspect);
    child.stderr?.on('data', inspect);
  });
  await listening;
  return { child, port, logs, exited };
};

const httpJson = async (
  port: number,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<{ readonly status: number; readonly payload: any }> => {
  const base = `http://127.0.0.1:${String(port)}`;
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body === undefined
        ? {}
        : { 'content-type': 'application/json', origin: base }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, payload: await response.json() };
};

const pollTaskState = async (
  port: number,
  taskId: string,
  accept: readonly string[],
  timeoutMs: number,
): Promise<string> => {
  const deadline = Date.now() + timeoutMs;
  let lastState = 'unknown';
  while (Date.now() < deadline) {
    const detail = await httpJson(
      port,
      'GET',
      `/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}/minds-tasks/${encodeURIComponent(taskId)}`,
    );
    if (detail.status === 200) {
      lastState = String(detail.payload.task.actionState);
      if (accept.includes(lastState)) return lastState;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error(
    `task ${taskId} never reached ${accept.join('/')} (last: ${lastState})`,
  );
};

const freePort = (): Promise<number> =>
  new Promise((resolvePort, rejectPort) => {
    const probe = createNetServer();
    probe.once('error', rejectPort);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      if (address === null || typeof address === 'string') {
        rejectPort(new Error('no port assigned'));
        return;
      }
      probe.close(() => resolvePort(address.port));
    });
  });

const main = async (): Promise<void> => {
  // macOS tmpdir is a symlink (/var → /private/var); the Store fails closed
  // on non-canonical authority paths, so canonicalize before anything else.
  const workDirectory = realpathSync(
    mkdtempSync(join(tmpdir(), 'continuum-minds-smoke-')),
  );
  mkdirSync(join(workDirectory, 'db'));
  mkdirSync(join(workDirectory, 'anchor'));
  const databasePath = join(workDirectory, 'db', 'continuum.sqlite');
  const journalAnchorPath = join(
    workDirectory,
    'anchor',
    'continuum-anchor.sqlite',
  );
  const socketPath = join(workDirectory, 'fake-broker.sock');

  // Seed a disposable authority pair: workspace operator + Mind seat.
  const seedStore = ContinuumSQLiteStore.open({
    databasePath,
    journalAnchorPath,
    allowJournalAnchorBootstrap: true,
  });
  seedStore.recordWorkspaceOperatorBinding({
    protocol: 'continuum.workspace-operator-binding.v1',
    bindingId: 'wob_00000000-0000-4000-8000-0000000000ac',
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    operatorUserId: OPERATOR_ID,
    supersedesBindingId: null,
    boundAt: NOW,
    reason: 'minds task crash/restart smoke operator',
  });
  seedStore.recordMindsPrincipalBinding({
    protocol: 'continuum.minds-principal-binding.v1',
    bindingId: 'mpb_00000000-0000-4000-8000-0000000000ad',
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    mindId: MIND_ID,
    operatorUserId: OPERATOR_ID,
    taskAliases: Object.fromEntries(
      TASKS.map((task) => [task, conversationAlias(WORKSPACE_ID, task)]),
    ),
    permittedOutboundTasks: [...TASKS],
    introduceAuthorization: {
      evidenceClass: 'operator_attested',
      interactionId: null,
      acknowledgedAt: NOW,
      tenetSha256: `sha256:${'a'.repeat(64)}`,
      tenetSummary: 'smoke standing instruction',
    },
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    capabilityManifestVersion: CAPABILITY_MANIFEST_VERSION,
    supersedesBindingId: null,
    boundAt: NOW,
  });
  seedStore.close();

  const broker = new FakeMindsBroker();
  await broker.listen(socketPath);

  const environment = {
    CONTINUUM_DB_PATH: databasePath,
    CONTINUUM_JOURNAL_ANCHOR_PATH: journalAnchorPath,
    CONTINUUM_OPERATOR_USER_ID: OPERATOR_ID,
    CONTINUUM_WORKSPACE_ID: WORKSPACE_ID,
    CONTINUUM_MIND_ID: MIND_ID,
    CONTINUUM_SECRET_BROKER_SOCKET: socketPath,
    CONTINUUM_MINDS_PAID_ATTEMPT_CAP: '8',
  };
  const port = await freePort();

  // Life 1: prepare, confirm, observe the single send, then crash hard
  // before any settlement can commit (history still serves nothing).
  const life1 = await startApi(environment, port);
  const requestId = 'req_00000000-0000-4000-8000-0000000000ae';
  const prepared = await httpJson(
    port,
    'POST',
    `/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}/minds-tasks/prepare`,
    {
      taskVariant: 'probe.native_recall',
      requestId,
      question: QUESTION,
      isolationMode: 'NO_VERIFIED_MEMORY_INJECTED',
    },
  );
  if (prepared.status !== 200) {
    throw new Error(`prepare failed: ${JSON.stringify(prepared)}`);
  }
  if (
    prepared.payload.providerMessagePostsPerformed !== 0 ||
    prepared.payload.authorityWritesPerformed !== 0
  ) {
    throw new Error('prepare claimed zero-write but reported effects');
  }
  const confirmed = await httpJson(
    port,
    'POST',
    `/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}/minds-tasks/confirm`,
    {
      confirmationToken: prepared.payload.confirmationToken,
      requestId,
      prepareRequestSha256: prepared.payload.prepareRequestSha256,
      requestSha256: prepared.payload.requestSha256,
      payloadSha256: prepared.payload.payloadSha256,
      renderedManifestSha256: prepared.payload.renderedManifestSha256,
      authorityHead: prepared.payload.authorityHead,
    },
  );
  if (confirmed.status !== 202 || confirmed.payload.disposition !== 'committed') {
    throw new Error(`confirm failed: ${JSON.stringify(confirmed)}`);
  }
  const taskId = String(confirmed.payload.taskId);

  await Promise.race([
    broker.sendObserved,
    new Promise((_, rejectWait) =>
      setTimeout(
        () => rejectWait(new Error('runner never dispatched the single send')),
        30_000,
      ),
    ),
  ]);
  if (broker.sendCount !== 1) {
    throw new Error(`expected exactly one send, saw ${String(broker.sendCount)}`);
  }
  // Hard crash inside the crash window: send happened, no settlement yet.
  life1.child.kill('SIGKILL');
  await life1.exited;

  // Life 2: recovery only. History now serves the nonce-bound reply.
  broker.serveReply = true;
  const life2 = await startApi(environment, port);
  const settledState = await pollTaskState(
    port,
    taskId,
    ['settled_succeeded'],
    30_000,
  );
  if (broker.sendCount !== 1) {
    throw new Error(
      `recovery resent: ${String(broker.sendCount)} total message.send calls`,
    );
  }
  const detailAfterRecovery = await httpJson(
    port,
    'GET',
    `/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}/minds-tasks/${encodeURIComponent(taskId)}`,
  );
  await new Promise<void>((resolveStop) => {
    life2.child.once('exit', () => resolveStop());
    life2.child.kill('SIGTERM');
  });

  // Life 3: idempotent restart — settled stays settled, still one send.
  const life3 = await startApi(environment, port);
  await pollTaskState(port, taskId, ['settled_succeeded'], 10_000);
  await new Promise((resolveWait) => setTimeout(resolveWait, 1_500));
  if (broker.sendCount !== 1) {
    throw new Error(
      `restart resent: ${String(broker.sendCount)} total message.send calls`,
    );
  }
  await new Promise<void>((resolveStop) => {
    life3.child.once('exit', () => resolveStop());
    life3.child.kill('SIGTERM');
  });
  await broker.close();

  // Authority verification on the released pair.
  const inspect = ContinuumSQLiteStore.open({
    databasePath,
    journalAnchorPath,
    inspectOnly: true,
  });
  const inspection = inspect.status();
  const integrity = inspection.authorityIntegrity;
  const issues = [...inspection.issues];
  inspect.close();
  if (integrity !== 'verified') {
    throw new Error(
      `post-smoke authority integrity ${integrity}: ${issues.join('; ')}`,
    );
  }

  // Leak scan: private bytes must never reach process logs. The question,
  // the response nonce, and the reply text all stay off stdout/stderr.
  const sent = broker.sentMessageText;
  if (sent === null) throw new Error('fake broker never saw the request');
  const nonce = (JSON.parse(sent) as { responseNonce: string }).responseNonce;
  const allLogs = [...life1.logs, ...life2.logs, ...life3.logs].join('');
  const leaks: string[] = [];
  if (allLogs.includes(QUESTION)) leaks.push('question_text_in_logs');
  if (allLogs.includes(nonce)) leaks.push('response_nonce_in_logs');
  if (allLogs.includes('observedText')) leaks.push('reply_body_in_logs');
  if (
    broker.sendAuthorizations.length !== 1 ||
    broker.sendAuthorizations[0]?.['protocol'] === undefined
  ) {
    throw new Error('the single send did not carry a bound authorization envelope');
  }
  if (leaks.length > 0) {
    throw new Error(`private bytes leaked into logs: ${leaks.join(', ')}`);
  }

  const verdict = {
    outcome: 'PASS',
    taskId,
    settledState,
    messageSendCalls: broker.sendCount,
    apiLives: 3,
    crashKind: 'SIGKILL_after_send_before_settlement',
    recoveredVia: 'GET_only_history_recovery',
    unreadAfterSettlement: detailAfterRecovery.payload.task.unread === true,
    authorityIntegrity: integrity,
    privateLeakFindings: leaks.length,
    realMindsCalls: 0,
    fakeBrokerJournalOperations: broker.journal.map(
      (entry) => `${entry.action}:${entry.operationId}`,
    ),
    workDirectory,
  };
  console.log(JSON.stringify(verdict, null, 2));
  rmSync(workDirectory, { recursive: true, force: true });
};

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      outcome: 'FAIL',
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exit(1);
});
